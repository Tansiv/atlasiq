import { CONFIG } from "../config.mjs";

const STATE_ROW_ID = "atlasiq";

function endpoint() {
  return `${CONFIG.SUPABASE_URL}/rest/v1/app_state`;
}

function headers(extra = {}) {
  return {
    apikey: CONFIG.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${CONFIG.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function checkedFetch(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    // Do not log response bodies: PostgREST errors can contain submitted row data.
    throw new Error(`Supabase request failed with HTTP ${response.status}.`);
  }
  return response;
}

export async function loadState() {
  if (!CONFIG.SUPABASE_URL) return { payload: null, revision: 0 };
  const url = `${endpoint()}?id=eq.${STATE_ROW_ID}&select=payload,revision&limit=1`;
  const response = await checkedFetch(url, { headers: headers() });
  const rows = await response.json();
  return Array.isArray(rows) && rows.length
    ? { payload: rows[0].payload, revision: Number(rows[0].revision) }
    : { payload: null, revision: 0 };
}

export async function loadStateRevision() {
  if (!CONFIG.SUPABASE_URL) return 0;
  const response = await checkedFetch(`${endpoint()}?id=eq.${STATE_ROW_ID}&select=revision&limit=1`, { headers: headers() });
  const rows = await response.json();
  return Array.isArray(rows) && rows.length ? Number(rows[0].revision) : 0;
}

export async function saveState(payload, expectedRevision) {
  if (!CONFIG.SUPABASE_URL) return expectedRevision;
  const response = await checkedFetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/commit_app_state`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ next_payload: payload, expected_revision: expectedRevision }),
  });
  const result = await response.json();
  if (result?.conflict === true) {
    const error = new Error("Workspace state changed on another API process.");
    error.code = "STATE_REVISION_CONFLICT";
    throw error;
  }
  if (!Number.isSafeInteger(result?.revision) || result.revision <= expectedRevision) {
    throw new Error("Supabase state commit returned an invalid revision.");
  }
  return result.revision;
}

export async function checkConnection() {
  if (!CONFIG.SUPABASE_URL) return "memory";
  await loadState();
  return "supabase";
}
