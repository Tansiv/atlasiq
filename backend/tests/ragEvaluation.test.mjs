import assert from "node:assert/strict";
import { chunkText, rankKnowledge } from "../lib/rag.mjs";

const documents = [
  { id: "shipping", workspace_id: "a", chunks: [{ id: "shipping-1", text: "Priority orders leave within two working days.", embedding: [0, 1, 0] }] },
  { id: "refunds", workspace_id: "a", chunks: [{ id: "refunds-1", text: "Refunds are reviewed within ten working days.", embedding: [1, 0, 0] }] },
  { id: "other-tenant", workspace_id: "b", chunks: [{ id: "private-1", text: "Private policy from another workspace.", embedding: [1, 1, 0] }] },
  { id: "old-embedding", workspace_id: "a", embedding_model: "fixture-incompatible-model", chunks: [{ id: "old-1", embedding: [1, 1, 0] }] },
];
const cases = [
  { vector: [1, 0, 0], expected: "refunds-1" },
  { vector: [0, 1, 0], expected: "shipping-1" },
  { vector: [0, 0, 1], expected: undefined },
];
let correct = 0;
for (const { vector, expected } of cases) {
  const results = rankKnowledge(documents, "a", vector);
  assert.ok(results.every(result => result.document_id === "shipping" || result.document_id === "refunds"));
  if (results[0]?.chunk_id === expected) correct++;
}
assert.equal(correct, cases.length);
assert.deepEqual(chunkText("Too short"), []);
const chunks = chunkText("word ".repeat(600));
assert.ok(chunks.length > 1 && chunks.every(chunk => chunk.length <= 1200));
console.log(`RAG fixture ranking and abstention: ${correct}/${cases.length}`);
