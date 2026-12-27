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
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1" },
  stdio: "pipe",
});
let passed = 0;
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

  await test("Business account creation assigns Admin and creates an isolated workspace", async () => {
    const registration = await req("/api/auth/register", {
      method: "POST",
      body: {
        name: "Portfolio Reviewer",
        email: "reviewer@atlasiq.local",
        password: "Password123!",
        workspace_name: "Northstar Analytics",
        role: "stakeholder",
      },
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.json.user.role, "admin");
    assert.equal(registration.json.user.workspace.name, "Northstar Analytics");
    const cookie = cookieOf(registration);
    const datasets = await req("/api/datasets", { cookie });
    assert.equal(datasets.status, 200);
    assert.ok(datasets.json.datasets.some((dataset) => dataset.name === "orders.csv"));
    const demoLogin = await req("/api/auth/login", {
      method: "POST",
      body: { email: "admin@atlasiq.local", password: "Admin!Atlas2026" },
    });
    const demoDataset = (await req("/api/datasets", { cookie: cookieOf(demoLogin) })).json.datasets[0];
    assert.equal((await req(`/api/datasets/${demoDataset.id}`, { cookie })).status, 404);
    const workspaceMembers = await req("/api/admin/users", { cookie });
    assert.equal(workspaceMembers.status, 200);
    assert.equal(workspaceMembers.json.users.length, 1);
    assert.equal((await req("/api/auth/role", { method: "POST", cookie, body: { role: "stakeholder" } })).status, 404);
  });

  await test("Analysts retain upload, join, SQL, and report authoring capabilities", async () => {
    const login = await req("/api/auth/login", {
      method: "POST",
      body: { email: "analyst@atlasiq.local", password: "Analyst!Atlas2026" },
    });
    assert.equal(login.status, 200);
    const cookie = cookieOf(login);
    const insight = await req("/api/insights/role-view", { cookie });
    assert.equal(insight.json.metric_name, "revenue");
    assert.ok(insight.json.charts.category_series.some((entry) => entry.label === "Electronics"));
    const csv = await req("/api/datasets/upload", {
      method: "POST",
      cookie,
      body: { filename: "extra.csv", content: "id,val\n1,100\n2,200\n" },
    });
    const json = await req("/api/datasets/upload", {
      method: "POST",
      cookie,
      body: { filename: "meta.json", content: JSON.stringify([{ id: "1", note: "A" }, { id: "2", note: "B" }]) },
    });
    assert.equal(csv.status, 201);
    assert.equal(json.status, 201);
    const joined = await req("/api/datasets/combine", {
      method: "POST",
      cookie,
      body: {
        left_id: csv.json.dataset.id,
        right_id: json.json.dataset.id,
        mode: "inner",
        left_key: "id",
        right_key: "id",
        output_name: "merged.csv",
      },
    });
    assert.equal(joined.status, 201);
    assert.equal(joined.json.dataset.row_count, 2);
    const sql = await req("/api/query/sql", {
      method: "POST",
      cookie,
      body: { sql: "SELECT category, COUNT(*) AS orders FROM orders GROUP BY category LIMIT 5" },
    });
    assert.equal(sql.status, 200);
    assert.equal(sql.json.result.query_hash.length, 64);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie, body: { sql: "DROP TABLE orders" } })).status, 403);
    assert.equal((await req("/api/datasets/upload", { method: "POST", cookie, body: { filename: "bad.xlsm", content: "macro" } })).status, 400);
  });

  await test("Stakeholders can read published reports and ask questions, but not inspect raw datasets", async () => {
    const adminLogin = await req("/api/auth/login", {
      method: "POST",
      body: { email: "admin@atlasiq.local", password: "Admin!Atlas2026" },
    });
    const adminCookie = cookieOf(adminLogin);
    const report = await req("/api/reports/generate", { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(report.status, 201);

    const invitation = await req("/api/admin/invitations", {
      method: "POST",
      cookie: adminCookie,
      body: { email: "invited@atlasiq.local", role: "stakeholder" },
    });
    assert.equal(invitation.status, 201);
    const token = invitation.json.invitation.token;
    const inviteDetails = await req(`/api/auth/invitations/${token}`);
    assert.equal(inviteDetails.status, 200);
    assert.equal(inviteDetails.json.invitation.workspace, "AtlasIQ Demo Workspace");
    const accepted = await req("/api/auth/invitations/accept", {
      method: "POST",
      body: { token, name: "Invited Teammate", password: "SecurePass123!" },
    });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.json.user.role, "stakeholder");
    assert.equal(accepted.json.user.workspace_id, adminLogin.json.user.workspace_id);
    assert.equal((await req("/api/auth/invitations/accept", { method: "POST", body: { token, name: "Second Use", password: "SecurePass123!" } })).status, 400);

    const stakeholderLogin = await req("/api/auth/login", {
      method: "POST",
      body: { email: "stakeholder@atlasiq.local", password: "View!Atlas2026" },
    });
    const cookie = cookieOf(stakeholderLogin);
    assert.equal((await req("/api/reports", { cookie })).status, 200);
    assert.equal((await req("/api/datasets", { cookie })).status, 403);
    assert.equal((await req("/api/datasets/orders", { cookie })).status, 403);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie, body: { sql: "SELECT * FROM orders" } })).status, 403);
    const answer = await req("/api/assistant/ask", {
      method: "POST",
      cookie,
      body: { question: "What is the data health?", dataset_id: "missing" },
    });
    assert.equal(answer.status, 200);
    assert.match(answer.json.answer, /verified findings/i);
    assert.equal(answer.json.mode, "evidence-summary");
  });

  await test("Admins manage assigned roles and CSV exports neutralize formulas", async () => {
    const login = await req("/api/auth/login", {
      method: "POST",
      body: { email: "admin@atlasiq.local", password: "Admin!Atlas2026" },
    });
    const cookie = cookieOf(login);
    const roleChange = await req("/api/admin/users/u_analyst/role", {
      method: "PATCH",
      cookie,
      body: { role: "stakeholder" },
    });
    assert.equal(roleChange.status, 200);
    assert.equal(roleChange.json.user.role, "stakeholder");
    assert.equal((await req("/api/admin/users/u_admin/role", { method: "PATCH", cookie, body: { role: "analyst" } })).status, 400);
    const exported = await req("/api/export/csv", {
      method: "POST",
      cookie,
      body: { columns: ["formula"], rows: [{ formula: "=1+1" }] },
    });
    assert.equal(exported.status, 200);
    assert.match(exported.text, /'=1\+1/);
    await req("/api/auth/logout", { method: "POST", cookie });
    assert.equal((await req("/api/auth/me", { cookie })).status, 401);
  });

  console.log(`\nALL ${passed} E2E TESTS PASSED`);
} finally {
  processHandle.kill("SIGTERM");
}
