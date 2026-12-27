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
  if (!CONFIG.SUPABASE_URL) return null;
  const url = `${endpoint()}?id=eq.${STATE_ROW_ID}&select=payload&limit=1`;
  const response = await checkedFetch(url, { headers: headers() });
  const rows = await response.json();
  return Array.isArray(rows) && rows.length ? rows[0].payload : null;
}

export async function saveState(payload) {
  if (!CONFIG.SUPABASE_URL) return;
  await checkedFetch(`${endpoint()}?on_conflict=id`, {
    method: "POST",
    headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify([{ id: STATE_ROW_ID, payload, updated_at: new Date().toISOString() }]),
  });
}

export async function checkConnection() {
  if (!CONFIG.SUPABASE_URL) return "memory";
  await loadState();
  return "supabase";
}
