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

function readStateRow(rows) {
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Supabase returned an invalid state response.");
  if (!rows.length) return { payload: null, revision: 0 };
  const row = rows[0];
  if (!Number.isSafeInteger(row?.revision) || row.revision < 0) {
    throw new Error("Supabase returned an invalid state revision.");
  }
  return row;
}

export async function loadState() {
  if (!CONFIG.SUPABASE_URL) return { payload: null, revision: 0 };
  const url = `${endpoint()}?id=eq.${STATE_ROW_ID}&select=payload,revision&limit=1`;
  const response = await checkedFetch(url, { headers: headers() });
  return readStateRow(await response.json());
}

export async function loadStateRevision() {
  if (!CONFIG.SUPABASE_URL) return 0;
  const response = await checkedFetch(`${endpoint()}?id=eq.${STATE_ROW_ID}&select=revision&limit=1`, { headers: headers() });
  return readStateRow(await response.json()).revision;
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

