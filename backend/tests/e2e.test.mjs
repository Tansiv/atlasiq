#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = 3678;
const BASE = `http://127.0.0.1:${PORT}`;
const cookieOf = (response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

async function req(path, { method = "GET", cookie = "", body, csrf = true } = {}) {
  const headers = {};
  if (csrf) headers["X-Requested-With"] = "AtlasIQ";
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV and HTML responses are not JSON. */ }
  return { status: response.status, headers: response.headers, json, text };
}

async function waitReady() {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch { /* The process may still be starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Server failed to start");
}

const processHandle = spawn("node", ["backend/server.mjs"], {
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: "127.0.0.1",
    SESSION_SECRET: "test-only-session-secret-not-for-use",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    GEMINI_API_KEY: "",
  },
  stdio: "pipe",
});
let passed = 0;
let adminCookie = "";
let adminUserId = "";
let analystCookie = "";
let analystUserId = "";
let stakeholderCookie = "";
let ledgerDatasetId = "";
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
};

try {
  await waitReady();
  console.log("Running AtlasIQ E2E tests...");

  await test("Serves the compiled React application and hashed assets", async () => {
    const page = await fetch(`${BASE}/`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /Decision intelligence/i);
    assert.equal(page.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"), true);
    const script = html.match(/src="([^"]+\.js)"/);
    assert.ok(script, "Vite JavaScript bundle is present");
    assert.equal((await fetch(new URL(script[1], BASE))).status, 200);
  });

  await test("Requires authentication and enforces CSRF on writes", async () => {
    assert.equal((await req("/api/datasets")).status, 401);
    assert.equal((await req("/api/reports")).status, 401);
    assert.equal((await req("/api/auth/login", { method: "POST", csrf: false, body: { email: "x", password: "y" } })).status, 403);
  });

  await test("Starts without demo accounts or datasets and creates a real workspace", async () => {
    const formerDemoAccounts = [
      ["admin@atlasiq.local", "Admin!Atlas2026"],
      ["analyst@atlasiq.local", "Analyst!Atlas2026"],
      ["stakeholder@atlasiq.local", "View!Atlas2026"],
    ];
    for (const [email, password] of formerDemoAccounts) {
      const response = await req("/api/auth/login", { method: "POST", body: { email, password } });
      assert.equal(response.status, 401);
    }

    const registration = await req("/api/auth/register", {
      method: "POST",
      body: {
        name: "Workspace Owner",
        email: "owner@northstar.test",
        password: "WorkspaceSecure123!",
        workspace_name: "Northstar Analytics",
        role: "stakeholder",
      },
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.json.user.role, "admin");
    assert.equal(registration.json.user.workspace.name, "Northstar Analytics");
    adminCookie = cookieOf(registration);
    adminUserId = registration.json.user.id;

    const datasets = await req("/api/datasets", { cookie: adminCookie });
    assert.equal(datasets.status, 200);
    assert.deepEqual(datasets.json.datasets, []);
    const members = await req("/api/admin/users", { cookie: adminCookie });
    assert.deepEqual(members.json.users.map((user) => user.email), ["owner@northstar.test"]);
    const noInsights = await req("/api/insights/role-view", { cookie: adminCookie });
    assert.equal(noInsights.status, 404);
    assert.equal(noInsights.json.error.code, "DATASET_NOT_FOUND");

    const login = await req("/api/auth/login", {
      method: "POST",
      body: { email: "owner@northstar.test", password: "WorkspaceSecure123!" },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.id, adminUserId);
  });

  await test("Analysts can upload, combine, and query only workspace-provided data", async () => {
    const csv = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: {
        filename: "ledger.csv",
        content: "id,category,revenue,status,order_date\n1,Research,100,completed,2026-01-15\n2,Services,200,completed,2026-02-15\n3,Services,50,pending,2026-02-20\n",
      },
    });
    const json = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "segments.json", content: JSON.stringify([{ id: "1", segment: "enterprise" }, { id: "2", segment: "growth" }]) },
    });
    assert.equal(csv.status, 201);
    assert.equal(json.status, 201);
    ledgerDatasetId = csv.json.dataset.id;

    const invitation = await req("/api/admin/invitations", {
      method: "POST",
      cookie: adminCookie,
      body: { email: "analyst@northstar.test", role: "analyst" },
    });
    assert.equal(invitation.status, 201);
    const analyst = await req("/api/auth/invitations/accept", {
      method: "POST",
      body: { token: invitation.json.invitation.token, name: "Workspace Analyst", password: "AnalystSecure123!" },
    });
    assert.equal(analyst.status, 201);
    assert.equal(analyst.json.user.role, "analyst");
    analystCookie = cookieOf(analyst);
    analystUserId = analyst.json.user.id;

    const insight = await req("/api/insights/role-view", { cookie: analystCookie });
    assert.equal(insight.status, 200);
    assert.equal(insight.json.metric_name, "revenue");
    assert.ok(insight.json.charts.category_series.some((entry) => entry.label === "Services"));

    const joined = await req("/api/datasets/combine", {
      method: "POST",
      cookie: analystCookie,
      body: {
        left_id: csv.json.dataset.id,
        right_id: json.json.dataset.id,
        mode: "inner",
        left_key: "id",
        right_key: "id",
        output_name: "ledger_segments.csv",
      },
    });
    assert.equal(joined.status, 201);
    assert.equal(joined.json.dataset.row_count, 2);

    const sql = await req("/api/query/sql", {
      method: "POST",
      cookie: analystCookie,
      body: { sql: "SELECT category, COUNT(*) AS records FROM ledger GROUP BY category LIMIT 5" },
    });
    assert.equal(sql.status, 200);
    assert.equal(sql.json.result.query_hash.length, 64);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie: analystCookie, body: { sql: "DROP TABLE ledger" } })).status, 403);
    assert.equal((await req("/api/datasets/upload", { method: "POST", cookie: analystCookie, body: { filename: "bad.xlsm", content: "macro" } })).status, 400);
  });

  await test("Stakeholders access shared reports but not raw workspace data", async () => {
    const report = await req("/api/reports/generate", {
      method: "POST",
      cookie: adminCookie,
      body: { dataset_id: ledgerDatasetId },
    });
    assert.equal(report.status, 201);

    const invitation = await req("/api/admin/invitations", {
      method: "POST",
      cookie: adminCookie,
      body: { email: "stakeholder@northstar.test", role: "stakeholder" },
    });
    assert.equal(invitation.status, 201);
    const token = invitation.json.invitation.token;
    const details = await req(`/api/auth/invitations/${token}`);
    assert.equal(details.status, 200);
    assert.equal(details.json.invitation.workspace, "Northstar Analytics");

    const stakeholder = await req("/api/auth/invitations/accept", {
      method: "POST",
      body: { token, name: "Workspace Stakeholder", password: "StakeholderSecure123!" },
    });
    assert.equal(stakeholder.status, 201);
    assert.equal(stakeholder.json.user.role, "stakeholder");
    assert.equal(stakeholder.json.user.workspace_id, report.json.report.workspace_id);
    stakeholderCookie = cookieOf(stakeholder);
    assert.equal((await req("/api/auth/invitations/accept", { method: "POST", body: { token, name: "Second Use", password: "SecurePass123!" } })).status, 400);

    const reports = await req("/api/reports", { cookie: stakeholderCookie });
    assert.equal(reports.status, 200);
    assert.equal(reports.json.reports.length, 1);
    assert.equal((await req("/api/datasets", { cookie: stakeholderCookie })).status, 403);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}`, { cookie: stakeholderCookie })).status, 403);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie: stakeholderCookie, body: { sql: "SELECT * FROM ledger" } })).status, 403);
    const answer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: stakeholderCookie,
      body: { question: "What is the data health?", dataset_id: ledgerDatasetId },
    });
    assert.equal(answer.status, 200);
    assert.match(answer.json.answer, /verified findings/i);
    assert.equal(answer.json.mode, "evidence-summary");
  });

  await test("Admins manage workspace roles and CSV exports neutralize formulas", async () => {
    const roleChange = await req(`/api/admin/users/${analystUserId}/role`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { role: "stakeholder" },
    });
    assert.equal(roleChange.status, 200);
    assert.equal(roleChange.json.user.role, "stakeholder");
    assert.equal((await req(`/api/admin/users/${adminUserId}/role`, { method: "PATCH", cookie: adminCookie, body: { role: "analyst" } })).status, 400);

    const exported = await req("/api/export/csv", {
      method: "POST",
      cookie: adminCookie,
      body: { columns: ["formula"], rows: [{ formula: "=1+1" }] },
    });
    assert.equal(exported.status, 200);
    assert.match(exported.text, /'=1\+1/);
    await req("/api/auth/logout", { method: "POST", cookie: adminCookie });
    assert.equal((await req("/api/auth/me", { cookie: adminCookie })).status, 401);
    assert.equal((await req("/api/auth/me", { cookie: analystCookie })).status, 200);
    assert.equal((await req("/api/auth/me", { cookie: stakeholderCookie })).status, 200);
  });

  console.log(`\nALL ${passed} E2E TESTS PASSED`);
} finally {
  processHandle.kill("SIGTERM");
}
