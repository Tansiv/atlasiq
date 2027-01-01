import crypto from "node:crypto";
import { CONFIG } from "../config.mjs";

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  const [salt, keyHex] = String(stored).split(":");
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function signSessionId(sid) {
  const sig = crypto.createHmac("sha256", CONFIG.SESSION_SECRET).update(sid).digest("hex");
  return `${sid}.${sig}`;
}

export function verifySignedToken(token) {
  if (!token || typeof token !== "string") return null;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const sid = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac("sha256", CONFIG.SESSION_SECRET).update(sid).digest("hex");
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0) return null;
  return crypto.timingSafeEqual(a, b) ? sid : null;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    try {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      continue;
    }
  }
  return out;
}

export function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:",
    ...extra,
  };
}

export function sha256Hex(input) {
  return crypto.createHash("sha256").update(String(input)).digest("hex");
}

export function sanitizeCsvCell(raw) {
  if (raw === null || raw === undefined) return "";
  let text = String(raw);
  if (/^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function checkCsrf(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method ?? "GET")) return true;
  if (req.headers["x-requested-with"] === "AtlasIQ") return true;
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const attempts = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, attempt] of attempts) if (attempt.expiresAt <= now) attempts.delete(key);
}, 60_000).unref();
export function checkRateLimit(key, max = 15, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const list = (attempts.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return false;
  list.push(now);
  attempts.set(key, { times: list, expiresAt: now + windowMs });
  return true;
}
