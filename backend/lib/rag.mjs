import { recordUsage, redact } from "./assistantSecurity.mjs";
import crypto from "node:crypto";
import { CONFIG } from "../config.mjs";

const MAX_CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 160;
const MAX_DOCUMENT_CHARS = 100_000;

function normalized(text) {
  return String(text ?? "").replaceAll("\0", "").replace(/\s+/g, " ").trim();
}

export function chunkText(input) {
  const text = normalized(input).slice(0, MAX_DOCUMENT_CHARS);
  const chunks = [];
  for (let start = 0; start < text.length; start += MAX_CHUNK_CHARS - CHUNK_OVERLAP) {
    const chunk = text.slice(start, start + MAX_CHUNK_CHARS).trim();
    if (chunk.length >= 40) chunks.push(chunk);
  }
  return chunks;
}

async function geminiRequest(model, body, signal) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "x-goog-api-key": CONFIG.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Embedding provider returned HTTP ${response.status}.`);
  const payload = await response.json();
  recordUsage(payload);
  const vector = payload.embedding?.values;
  if (!Array.isArray(vector) || vector.length < 8 || vector.length > 8192 || vector.some((value) => !Number.isFinite(value))) {
    throw new Error("Embedding provider returned an invalid vector.");
  }
  return vector;
}

export async function embedText(text, taskType, signal = AbortSignal.timeout(CONFIG.AI_TIMEOUT_MS)) {
  if (!CONFIG.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is required for live RAG embeddings.");
  return geminiRequest(CONFIG.GEMINI_EMBEDDING_MODEL, {
    model: `models/${CONFIG.GEMINI_EMBEDDING_MODEL}`,
    content: { parts: [{ text: redact(normalized(text)).slice(0, MAX_CHUNK_CHARS) }] },
    taskType,
  }, signal);
}

export function makeKnowledgeDocument({ workspaceId, ownerId, title, source, chunks }) {
  return {
    id: `kn_${crypto.randomUUID().slice(0, 12)}`,
    workspace_id: workspaceId,
    owner_id: ownerId,
    title: normalized(title).slice(0, 120),
    source: normalized(source).slice(0, 160),
    created_at: new Date().toISOString(),
    chunks: chunks.map((text) => ({ id: `kc_${crypto.randomUUID().slice(0, 12)}`, text, embedding: null })),
  };
}

export function normalizeVector(vector) {
  if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    return null;
  }
  let normSq = 0;
  for (let i = 0; i < vector.length; i++) normSq += vector[i] ** 2;
  const norm = Math.sqrt(normSq);
  if (!norm) return null;
  return vector.map((value) => value / norm);
}

export async function indexDocument(document) {
  const chunks = [];
  const deadline = AbortSignal.timeout(CONFIG.AI_TIMEOUT_MS);
  let embeddingDimensions = null;
  for (const chunk of document.chunks) {
    const raw = await embedText(chunk.text, "RETRIEVAL_DOCUMENT", deadline);
    const embedding = normalizeVector(raw) ?? raw;
    if (embeddingDimensions === null) embeddingDimensions = embedding.length;
    chunks.push({ ...chunk, embedding });
  }
  return {
    ...document,
    embedding_model: CONFIG.GEMINI_EMBEDDING_MODEL,
    ...(embeddingDimensions !== null ? { embedding_dimensions: embeddingDimensions } : {}),
    chunks,
  };
}

export function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length || left.length === 0) return -1;
  if (left.some((value) => !Number.isFinite(value)) || right.some((value) => !Number.isFinite(value))) return -1;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < left.length; i++) {
    dot += left[i] * right[i];
    leftNorm += left[i] ** 2;
    rightNorm += right[i] ** 2;
  }
  return leftNorm && rightNorm ? dot / Math.sqrt(leftNorm * rightNorm) : -1;
}

export async function retrieveKnowledge(documents, workspaceId, query, limit = 5) {
  const vector = await embedText(query, "RETRIEVAL_QUERY");
  return rankKnowledge(documents, workspaceId, vector, limit);
}

export function rankKnowledge(documents, workspaceId, vector, limit = 5) {
  return documents
    .filter((document) => document.workspace_id === workspaceId &&
      (!document.embedding_model || document.embedding_model === CONFIG.GEMINI_EMBEDDING_MODEL))
    .flatMap((document) => document.chunks.map((chunk) => ({
      document_id: document.id,
      title: document.title,
      source: document.source,
      chunk_id: chunk.id,
      text: chunk.text,
      score: cosineSimilarity(vector, chunk.embedding),
    })))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
