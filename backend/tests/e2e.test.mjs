#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = 3678;
const BASE = `http://127.0.0.1:${PORT}`;
const GEMINI_PORT = 3679;
const GEMINI_BASE = `http://127.0.0.1:${GEMINI_PORT}`;
const cookieOf = (response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

function jpegFixture() {
  const segment = (marker, payload) => Buffer.concat([
    Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]),
    payload,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF")),
    segment(0xc0, Buffer.alloc(9)),
    segment(0xda, Buffer.alloc(6)),
    Buffer.from([0x11, 0x22, 0xff, 0xd9]),
  ]);
}

function pngFixture() {
  const chunk = (type, payload) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(payload.length, 0);
    header.write(type, 4, 4, "ascii");
    return Buffer.concat([header, payload, Buffer.alloc(4)]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    chunk("IDAT", Buffer.from([1])),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function webpFixture() {
  const imageChunk = Buffer.alloc(10);
  imageChunk.write("VP8 ", 0, 4, "ascii");
  imageChunk.writeUInt32LE(2, 4);
  imageChunk[8] = 1;
  imageChunk[9] = 2;
  const body = Buffer.concat([Buffer.from("WEBP"), imageChunk]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, 4, "ascii");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

async function requestAt(base, path, { method = "GET", cookie = "", body, csrf = true } = {}) {
  const headers = {};
  if (csrf) headers["X-Requested-With"] = "AtlasIQ";
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV and HTML responses are not JSON. */ }
  return { status: response.status, headers: response.headers, json, text };
}

const req = (path, options) => requestAt(BASE, path, options);
const reqGemini = (path, options) => requestAt(GEMINI_BASE, path, options);
async function multipart(path, cookie, fields, file) {
  const form = new FormData();
  form.append("file", new Blob([file.content], { type: file.mimeType }), file.filename);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "X-Requested-With": "AtlasIQ", Cookie: cookie },
    body: form,
  });
  const json = await response.json();
  return { status: response.status, json };
}

async function waitReady(base = BASE) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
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
    MAX_UPLOAD_MB: "1",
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
let privateDatasetId = "";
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
    assert.match(page.headers.get("content-security-policy") ?? "", /img-src[^;]*\bblob:/);
    assert.doesNotMatch(page.headers.get("content-security-policy") ?? "", /img-src[^;]*https?:/);
    const script = html.match(/src="([^"]+\.js)"/);
    assert.ok(script, "Vite JavaScript bundle is present");
    assert.equal((await fetch(new URL(script[1], BASE))).status, 200);
  });

  await test("Requires authentication and enforces CSRF on writes", async () => {
    assert.equal((await req("/api/datasets")).status, 401);
    assert.equal((await req("/api/reports")).status, 401);
    assert.equal((await req("/api/auth/login", { method: "POST", csrf: false, body: { email: "x", password: "y" } })).status, 403);
    const oversized = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "X-Requested-With": "AtlasIQ", "Content-Type": "application/json" },
      body: JSON.stringify({ payload: "x".repeat(12 * 1024 * 1024) }),
    });
    assert.equal(oversized.status, 413);
    assert.equal((await oversized.json()).error.code, "PAYLOAD_TOO_LARGE");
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
    const invalidEmail = await req("/api/auth/register", {
      method: "POST",
      body: { name: "Invalid Email", email: "not-an-email", password: "WorkspaceSecure123!", workspace_name: "Invalid Workspace" },
    });
    assert.equal(invalidEmail.status, 400);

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
    assert.ok(registration.json.user.capabilities.includes("dataset:delete"));
    assert.ok(registration.json.user.capabilities.includes("assistant:manage_knowledge"));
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
    const otherSession = cookieOf(login);

    const profileUpdate = await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: "Workspace Lead" },
    });
    assert.equal(profileUpdate.status, 200);
    assert.equal(profileUpdate.json.user.name, "Workspace Lead");
    assert.equal((await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: "Workspace Lead", new_password: "short" },
    })).status, 400);
    const passwordUpdate = await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: "Workspace Lead", current_password: "WorkspaceSecure123!", new_password: "WorkspaceSecure456!" },
    });
    assert.equal(passwordUpdate.status, 200);
    assert.equal((await req("/api/auth/login", { method: "POST", body: { email: "owner@northstar.test", password: "WorkspaceSecure123!" } })).status, 401);
    assert.equal((await req("/api/auth/me", { cookie: otherSession })).status, 401);
    const updatedLogin = await req("/api/auth/login", { method: "POST", body: { email: "owner@northstar.test", password: "WorkspaceSecure456!" } });
    assert.equal(updatedLogin.status, 200);
    adminCookie = cookieOf(updatedLogin);
  });

  await test("Rejects invalid request bodies, assignment dates, and unavailable report sources", async () => {
    assert.equal((await req("/api/auth/login", { method: "POST", body: null })).status, 400);
    assert.equal((await req("/api/reports/generate", { method: "POST", cookie: adminCookie, body: { dataset_id: "missing" } })).status, 404);
    assert.equal((await req("/api/datasets/upload", { method: "POST", cookie: adminCookie, body: {
      filename: "invalid.csv", content: "value\n10\n", type_overrides: { value: "invalid" },
    } })).status, 400);
    const invitation = await req("/api/admin/invitations", { method: "POST", cookie: adminCookie, body: { email: "assignment@northstar.test", role: "analyst" } });
    const assignee = await req("/api/auth/invitations/accept", { method: "POST", body: {
      token: invitation.json.invitation.token, name: "Assignment Analyst", password: "AssignmentTest123!",
    } });
    const assignment = { assignee_id: assignee.json.user.id, title: "Review", due_date: "2027-02-30" };
    assert.equal((await req("/api/assignments", { method: "POST", cookie: adminCookie, body: assignment })).status, 400);
    const created = await req("/api/assignments", { method: "POST", cookie: adminCookie, body: { ...assignment, due_date: "2027-02-28" } });
    assert.equal(created.status, 201);
    assert.equal((await req(`/api/admin/users/${assignment.assignee_id}/role`, { method: "PATCH", cookie: adminCookie, body: { role: "stakeholder" } })).status, 200);
    assert.deepEqual((await req("/api/assignments", { cookie: cookieOf(assignee) })).json.assignments, []);
    assert.equal((await req(`/api/assignments/${created.json.assignment.id}`, { method: "PATCH", cookie: cookieOf(assignee), body: { status: "in_progress" } })).status, 404);
  });

  await test("Profile avatars validate, persist, replace, and remove atomically", async () => {
    const pngBytes = pngFixture();
    const jpegBytes = jpegFixture();
    const webpBytes = webpFixture();
    const png = `data:image/png;base64,${pngBytes.toString("base64")}`;
    const jpeg = `data:image/jpeg;base64,${jpegBytes.toString("base64")}`;
    const webp = `data:image/webp;base64,${webpBytes.toString("base64")}`;
    const me = async () => (await req("/api/auth/me", { cookie: adminCookie })).json.user;
    const auditActions = async () => (await req("/api/audit", { cookie: adminCookie })).json.events
      .filter((event) => event.actor_email === "owner@northstar.test")
      .map((event) => event.action);

    const current = await me();
    assert.equal(current.avatar_url, "");

    const avatarOnly = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: png } });
    assert.equal(avatarOnly.status, 200);
    assert.equal(avatarOnly.json.user.avatar_url, png);
    assert.equal((await me()).avatar_url, png);
    let beforeAvatarAudit = await auditActions();
    const avatarAudit = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: jpeg } });
    assert.equal(avatarAudit.status, 200);
    assert.equal((await me()).avatar_url, jpeg);
    const afterAvatarAudit = await auditActions();
    assert.equal(afterAvatarAudit.filter((action) => action === "auth.avatar_updated").length, beforeAvatarAudit.filter((action) => action === "auth.avatar_updated").length + 1);
    assert.equal(afterAvatarAudit.filter((action) => action === "auth.profile_updated").length, beforeAvatarAudit.filter((action) => action === "auth.profile_updated").length);
    assert.equal((await me()).avatar_url, jpeg);

    const remove = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: "" } });
    assert.equal(remove.status, 200);
    assert.equal((await me()).avatar_url, "");

    const gif = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } });
    assert.equal(gif.status, 400);
    assert.equal(gif.json.error.code, "INVALID_AVATAR");
    const mimeMismatch = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: `data:image/png;base64,${jpegBytes.toString("base64")}` } });
    assert.equal(mimeMismatch.status, 400);
    assert.equal(mimeMismatch.json.error.code, "INVALID_AVATAR");
    const nonDataUrl = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: current.name, avatar_url: "https://example.com/avatar.png" } });
    assert.equal(nonDataUrl.status, 400);
    assert.equal(nonDataUrl.json.error.code, "INVALID_AVATAR");
    const oversized = await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: current.name, avatar_url: `data:image/png;base64,${Buffer.concat([pngBytes, Buffer.alloc(600 * 1024, 0x20)]).toString("base64")}` },
    });
    assert.equal(oversized.status, 400);
    assert.equal(oversized.json.error.code, "AVATAR_TOO_LARGE");

    const rejected = await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: "Must Not Apply", avatar_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
    });
    assert.equal(rejected.status, 400);
    const afterRejection = await me();
    assert.equal(afterRejection.name, current.name);
    assert.equal(afterRejection.avatar_url, "");

    const noNameAvatar = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { avatar_url: png } });
    assert.equal(noNameAvatar.status, 200);
    const noNameMe = await me();
    assert.equal(noNameMe.name, current.name);
    assert.equal(noNameMe.avatar_url, png);

    const combined = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: "Avatar Combined", avatar_url: webp } });
    assert.equal(combined.status, 200);
    assert.equal((await me()).name, "Avatar Combined");
    assert.equal((await me()).avatar_url, webp);
    beforeAvatarAudit = await auditActions();
    const combinedAudit = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { name: "Avatar Combined Two", avatar_url: png } });
    assert.equal(combinedAudit.status, 200);
    const afterCombinedAudit = await auditActions();
    assert.equal(afterCombinedAudit.filter((action) => action === "auth.profile_updated").length, beforeAvatarAudit.filter((action) => action === "auth.profile_updated").length + 1);
    assert.equal(afterCombinedAudit.filter((action) => action === "auth.avatar_updated").length, beforeAvatarAudit.filter((action) => action === "auth.avatar_updated").length);
  });

  await test("Profile updates are session-scoped and persist plain-text bio", async () => {
    const victim = await req("/api/auth/register", {
      method: "POST",
      body: { name: "Separate User", email: "separate@other.test", password: "WorkspaceSecure456!", workspace_name: "Separate Workspace" },
    });
    assert.equal(victim.status, 201);
    const victimCookie = cookieOf(victim);
    const victimId = victim.json.user.id;

    const before = (await req("/api/auth/me", { cookie: victimCookie })).json.user;
    const updated = await req("/api/auth/profile", {
      method: "PATCH",
      cookie: adminCookie,
      body: { user_id: victimId, name: "Workspace\u0000 Lead", bio: "Analytics & <script>alert(1)</script>" },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.user.id, adminUserId);
    assert.equal(updated.json.user.name, "Workspace Lead");
    assert.equal(updated.json.user.bio, "Analytics & <script>alert(1)</script>");
    assert.equal((await req("/api/auth/me", { cookie: victimCookie })).json.user.name, before.name);
    assert.equal((await req("/api/auth/me", { cookie: victimCookie })).json.user.bio, "");
    assert.equal((await req("/api/auth/profile", { method: "PATCH", body: { name: "No session" } })).status, 401);

    const tooLongBio = await req("/api/auth/profile", { method: "PATCH", cookie: adminCookie, body: { bio: "x".repeat(281) } });
    assert.equal(tooLongBio.status, 400);
    assert.equal(tooLongBio.json.error.code, "INVALID_PROFILE_BIO");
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
    const analysis = await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', cookie: adminCookie, body: { metric: 'revenue', filters: { category: 'Services' } } });
    assert.equal(analysis.status, 200);
    assert.equal(analysis.json.analysis.rowCount, 2);
    assert.equal(analysis.json.analysis.stats.sum, 250);
    const chart = await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', cookie: adminCookie, body: { metric: 'revenue', filters: { category: 'Services' }, builder: { type: 'bar', x: 'category', y: 'revenue', aggregation: 'AVG' } } });
    assert.equal(chart.status, 200);
    assert.deepEqual(chart.json.analysis.customChart.data, [{ label: 'Services', value: 125, count: 2 }]);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', cookie: adminCookie, body: { metric: 'unknown' } })).status, 400);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', body: {} })).status, 401);
    const analystMonitor = await req(`/api/insights/role-view?dataset_id=${encodeURIComponent(ledgerDatasetId)}&view_as=analyst`, { cookie: adminCookie });
    assert.equal(analystMonitor.status, 200);
    assert.equal(analystMonitor.json.role, "analyst");
    assert.equal(analystMonitor.json.cards[0].title, "Schema Quality Breakdown");

    const multiline = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "notes.csv", content: 'id,note\n1,"first line\r\nsecond line"\n' },
    });
    assert.equal(multiline.status, 201);
    const multilineDetail = await req(`/api/datasets/${multiline.json.dataset.id}`, { cookie: adminCookie });
    assert.equal(multilineDetail.json.sample_rows[0].note, "first line\r\nsecond line");

    const invalidJsonl = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "invalid.jsonl", content: '"not an object"' },
    });
    assert.equal(invalidJsonl.status, 400);
    assert.equal(invalidJsonl.json.error.code, "INVALID_JSONL_SHAPE");
    const invalidCsv = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "invalid.csv", content: 'id,note\n1,"unclosed' },
    });
    assert.equal(invalidCsv.status, 400);
    assert.equal(invalidCsv.json.error.code, "INVALID_CSV");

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
    assert.ok(analyst.json.user.capabilities.includes("dataset:delete"));
    analystCookie = cookieOf(analyst);
    analystUserId = analyst.json.user.id;

    const insight = await req("/api/insights/role-view", { cookie: analystCookie });
    assert.equal(insight.status, 200);
    assert.equal(insight.json.metric_name, "revenue");
    assert.ok(insight.json.charts.category_series.some((entry) => entry.label === "Services"));
    const anonymous = await req("/api/assistant", { method: "POST", body: { question: "Which category?" } });
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.headers.get("cache-control"), "no-store");
    assert.equal(anonymous.headers.get("x-content-type-options"), "nosniff");
    assert.ok(anonymous.headers.get("x-request-id"));
    assert.equal((await req("/api/assistant", { cookie: analystCookie })).status, 403);
    assert.equal((await req("/api/assistant/ask", {
      method: "POST", cookie: analystCookie, body: { question: "Which category?", workspace_id: "other" },
    })).status, 400);
    const categoryAnswer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: adminCookie,
      body: { question: "Which category is leading?", dataset_id: ledgerDatasetId },
    });
    assert.equal(categoryAnswer.status, 200);
    assert.match(categoryAnswer.json.answer, /Workspace oversight summary/);
    assert.match(categoryAnswer.json.answer, /Leading category by revenue: Services \(\$250\)/);
    const analystAnswer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: analystCookie,
      body: { question: "Which category is leading?", dataset_id: ledgerDatasetId },
    });
    assert.equal(analystAnswer.status, 200);
    assert.match(analystAnswer.json.answer, /Data analysis summary/);
    assert.equal((await req("/api/assistant/ask", {
      method: "POST",
      cookie: analystCookie,
      body: { question: "Which category is leading?", dataset_id: "not-a-workspace-dataset" },
    })).status, 404);
    const deniedMonitor = await req(`/api/insights/role-view?dataset_id=${encodeURIComponent(ledgerDatasetId)}&view_as=stakeholder`, { cookie: analystCookie });
    assert.equal(deniedMonitor.status, 403);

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
    assert.equal((await req("/api/query/sql", { method: "POST", cookie: analystCookie, body: { sql: "SELECT category, COUNT(*) AS records FROM ledger" } })).status, 400);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie: analystCookie, body: { sql: "DROP TABLE ledger" } })).status, 403);
    const macroUpload = await req("/api/datasets/upload", { method: "POST", cookie: analystCookie, body: { filename: "bad.xlsm", content: "macro" } });
    assert.equal(macroUpload.status, 415);
    assert.equal(macroUpload.json.error.code, "MACROS_NOT_ALLOWED");
  });

  await test("Stakeholders access shared reports but not raw workspace data", async () => {
    const report = await req("/api/reports/generate", {
      method: "POST",
      cookie: adminCookie,
      body: { dataset_id: ledgerDatasetId },
    });
    assert.equal(report.status, 201);
    assert.equal(report.json.report.version, 1);
    assert.equal(report.json.report.versions.length, 1);

    const draft = await req("/api/reports/generate", {
      method: "POST",
      cookie: adminCookie,
      body: { dataset_id: ledgerDatasetId, status: "draft", title: "Working brief" },
    });
    assert.equal(draft.status, 201);
    assert.equal(draft.json.report.status, "draft");
    assert.equal(draft.json.report.version, 0);
    const draftEdit = await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { title: "Quarterly working brief", markdown: "# Draft findings\n\nReviewed evidence." },
    });
    assert.equal(draftEdit.status, 200);
    assert.equal(draftEdit.json.report.versions.length, 0);
    const publishedDraft = await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "published" },
    });
    assert.equal(publishedDraft.status, 200);
    assert.equal(publishedDraft.json.report.version, 1);
    assert.equal(publishedDraft.json.report.versions[0].markdown, "# Draft findings\n\nReviewed evidence.");
    assert.equal((await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { title: "Attempted published edit" },
    })).status, 409);
    assert.equal((await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: analystCookie,
      body: { status: "archived" },
    })).status, 404);
    const nextVersion = await req(`/api/reports/${draft.json.report.id}/versions`, {
      method: "POST",
      cookie: adminCookie,
      body: {},
    });
    assert.equal(nextVersion.status, 201);
    assert.equal(nextVersion.json.report.version, 2);
    assert.equal(nextVersion.json.report.versions.length, 2);
    assert.equal(nextVersion.json.report.versions[0].markdown, "# Draft findings\n\nReviewed evidence.");
    const archived = await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "archived" },
    });
    assert.equal(archived.json.report.status, "archived");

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
    const stakeholderMonitor = await req(`/api/insights/role-view?dataset_id=${encodeURIComponent(ledgerDatasetId)}&view_as=stakeholder`, { cookie: adminCookie });
    assert.equal(stakeholderMonitor.status, 200);
    assert.equal(stakeholderMonitor.json.role, "stakeholder");
    assert.equal(stakeholderMonitor.json.cards[0].title, "Published Data Health");
    assert.equal((await req("/api/auth/invitations/accept", { method: "POST", body: { token, name: "Second Use", password: "SecurePass123!" } })).status, 400);

    const reports = await req("/api/reports", { cookie: stakeholderCookie });
    assert.equal(reports.status, 200);
    assert.equal(reports.json.reports.length, 1);
    assert.equal(reports.json.reports[0].id, report.json.report.id);
    const restored = await req(`/api/reports/${draft.json.report.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "published" },
    });
    assert.equal(restored.json.report.status, "published");
    assert.equal((await req("/api/reports", { cookie: stakeholderCookie })).json.reports.length, 2);
    assert.equal((await req("/api/datasets", { cookie: stakeholderCookie })).status, 403);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}`, { cookie: stakeholderCookie })).status, 403);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', cookie: stakeholderCookie, body: {} })).status, 403);
    assert.equal((await req("/api/query/sql", { method: "POST", cookie: stakeholderCookie, body: { sql: "SELECT * FROM ledger" } })).status, 403);
    const answer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: stakeholderCookie,
      body: { question: "What is the data health?", dataset_id: ledgerDatasetId },
    });
    assert.equal(answer.status, 200);
    assert.match(answer.json.answer, /Decision-ready summary/);
    assert.doesNotMatch(answer.json.answer, /Records analyzed:/);
    assert.equal(answer.json.mode, "evidence-summary");
    assert.ok(answer.json.sources.some((source) => source.type === "dataset" && source.id === ledgerDatasetId));
    assert.ok(answer.json.sources.some((source) => source.type === "report" && source.title));
  });

  await test("Workspace knowledge RAG is scoped and falls back without provider keys", async () => {
    const document = await req("/api/knowledge", {
      method: "POST",
      cookie: adminCookie,
      body: { title: "Revenue policy", source: "Quarterly policy", content: "Revenue recognition occurs after a completed service delivery and must be recorded in the month of delivery." },
    });
    assert.equal(document.status, 201);
    assert.equal(document.json.document.mode, "keyword-retrieval");
    const knowledge = await req("/api/knowledge", { cookie: stakeholderCookie });
    assert.equal(knowledge.status, 200);
    assert.equal(knowledge.json.documents.length, 1);
    const answer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: stakeholderCookie,
      body: { question: "When is revenue recognition recorded?", dataset_id: ledgerDatasetId },
    });
    assert.equal(answer.status, 200);
    assert.equal(answer.json.mode, "keyword-retrieval");
    assert.match(answer.json.answer, /Relevant workspace knowledge/);
    assert.match(answer.json.answer, /Revenue policy \(Quarterly policy\)/);
    assert.match(answer.json.answer, /recorded in the month of delivery/);
    assert.ok(answer.json.sources.some((source) => source.type === "knowledge" && source.title === "Revenue policy" && source.chunk_id));

    const otherWorkspace = await req("/api/auth/register", {
      method: "POST",
      body: { name: "Other Owner", email: "other@northstar.test", password: "OtherWorkspace123!", workspace_name: "Other Workspace" },
    });
    assert.equal(otherWorkspace.status, 201);
    const otherCookie = cookieOf(otherWorkspace);
    assert.equal((await req(`/api/datasets/${ledgerDatasetId}/analysis`, { method: 'POST', cookie: otherCookie, body: {} })).status, 404);
    assert.deepEqual((await req("/api/knowledge", { cookie: otherCookie })).json.documents, []);
    const privateDocument = await req("/api/knowledge", {
      method: "POST",
      cookie: otherCookie,
      body: { title: "Private workspace policy", source: "Confidential", content: "Confidential information belongs only to this workspace." },
    });
    assert.equal(privateDocument.status, 201);
    const scopedAnswer = await req("/api/assistant/ask", {
      method: "POST",
      cookie: stakeholderCookie,
      body: { question: "When is revenue recognition recorded?", dataset_id: ledgerDatasetId },
    });
    assert.equal(scopedAnswer.status, 200);
    assert.ok(scopedAnswer.json.sources.every((source) => source.title !== "Private workspace policy"));
    assert.equal((await req(`/api/knowledge/${document.json.document.id}`, { method: "DELETE", cookie: otherCookie })).status, 404);

    assert.equal((await req(`/api/knowledge/${document.json.document.id}`, { method: "DELETE", cookie: analystCookie })).status, 200);
    assert.equal((await req(`/api/knowledge/${document.json.document.id}`, { method: "DELETE", cookie: adminCookie })).status, 404);
  });

  await test("Gemini retrieval, provider retry, and answer generation work", async () => {
    const geminiProcess = spawn("node", ["--import", "./backend/tests/mockGemini.mjs", "backend/server.mjs"], {
      env: {
        ...process.env,
        PORT: String(GEMINI_PORT),
        HOST: "127.0.0.1",
        SESSION_SECRET: "test-only-gemini-session-secret",
        SUPABASE_URL: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        GEMINI_API_KEY: "test-only-gemini-key",
      },
      stdio: "pipe",
    });

    try {
      await waitReady(GEMINI_BASE);
      const registration = await reqGemini("/api/auth/register", {
        method: "POST",
        body: { name: "Gemini Tester", email: "gemini@test.local", password: "GeminiTest123!", workspace_name: "Gemini Test Workspace" },
      });
      assert.equal(registration.status, 201);
      const cookie = cookieOf(registration);
      const upload = await reqGemini("/api/datasets/upload", {
        method: "POST",
        cookie,
        body: { filename: "ledger.csv", content: "revenue\n100\n200\n" },
      });
      assert.equal(upload.status, 201);

      const document = await reqGemini("/api/knowledge", {
        method: "POST",
        cookie,
        body: { title: "Revenue policy", source: "Policy handbook", content: "Record recognized revenue in the month the completed service is delivered to the customer." },
      });
      assert.equal(document.status, 201);
      assert.equal(document.json.document.mode, "live-rag");

      const answer = await reqGemini("/api/assistant/ask", {
        method: "POST",
        cookie,
        body: { question: "When is recognized revenue recorded?" },
      });
      assert.equal(answer.status, 200);
      assert.equal(answer.json.mode, "gemini-generate-content");
      assert.match(answer.json.answer, /Revenue policy/);
      assert.match(answer.json.answer, /month the completed service is delivered/);
      assert.match(answer.json.answer, /generation attempt 2/);
    } finally {
      geminiProcess.kill("SIGTERM");
    }
  });

  await test("Previews and imports multipart files with schema overrides, cleaning, and join suggestions", async () => {
    const policy = await req("/api/datasets/upload-policy", { cookie: analystCookie });
    assert.equal(policy.status, 200);
    assert.equal(policy.json.max_file_mb, 1);
    const oversizedUpload = await multipart("/api/datasets/upload", analystCookie, {}, {
      filename: "over-limit.csv", mimeType: "text/csv", content: Buffer.alloc(1024 * 1024 + 1, 97),
    });
    assert.equal(oversizedUpload.status, 413, JSON.stringify(oversizedUpload.json));
    assert.equal(oversizedUpload.json.error.code, "UPLOAD_TOO_LARGE");
    const profileCsv = "user_id,amount,status\nu-10, 25 ,active\nu-10,25,active\nu-11,50,inactive\n";
    const preview = await multipart("/api/datasets/upload?preview=1", analystCookie, {}, {
      filename: "upload_profile.csv", mimeType: "text/csv", content: profileCsv,
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.datasets[0].profile.row_count, 3);
    assert.equal(preview.json.datasets[0].profile.columns.find((column) => column.name === "user_id").semantic_type, "identifier");
    assert.equal(preview.json.datasets[0].overview.schema_summary.row_count, 3);
    assert.ok(Array.isArray(preview.json.datasets[0].overview.starter_charts));
    const imported = await multipart("/api/datasets/upload", analystCookie, {
      type_overrides: JSON.stringify({ upload_profile: { status: "categorical" } }),
    }, { filename: "upload_profile.csv", mimeType: "text/csv", content: profileCsv });
    assert.equal(imported.status, 201);
    const detail = await req(`/api/datasets/${imported.json.dataset.id}`, { cookie: analystCookie });
    assert.equal(detail.json.dataset.profile.columns.find((column) => column.name === "status").type_override, true);
    assert.equal(detail.json.dataset.profile.columns.find((column) => column.name === "status").semantic_type, "categorical");
    const cleaned = await req(`/api/datasets/${imported.json.dataset.id}/clean`, { method: "POST", cookie: analystCookie });
    assert.equal(cleaned.status, 200);
    assert.equal(cleaned.json.removed_rows, 1);
    assert.equal(cleaned.json.dataset.row_count, 2);
    const cleanedDetail = await req(`/api/datasets/${imported.json.dataset.id}`, { cookie: analystCookie });
    assert.equal(cleanedDetail.json.dataset.profile.columns.find((column) => column.name === "status").type_override, true);
    assert.equal(cleanedDetail.json.dataset.profile.columns.find((column) => column.name === "status").semantic_type, "categorical");
    const ledgerBeforeClean = await req(`/api/datasets/${ledgerDatasetId}`, { cookie: analystCookie });
    assert.equal(ledgerBeforeClean.json.dataset.profile.archetype, "Relational Multi-Table");
    await req(`/api/datasets/${ledgerDatasetId}/clean`, { method: "POST", cookie: analystCookie });
    const ledgerAfterClean = await req(`/api/datasets/${ledgerDatasetId}`, { cookie: analystCookie });
    assert.equal(ledgerAfterClean.json.dataset.profile.archetype, "Relational Multi-Table");

    const privateCsv = "email,notes,formula\nalice@example.com,ghp_abcdefghijklmnopqrstuvwxyz,\"=SUM(1,2)\"\n";
    const privatePreview = await multipart("/api/datasets/upload?preview=1", analystCookie, {}, {
      filename: "private_fields.csv", mimeType: "text/csv", content: privateCsv,
    });
    assert.equal(privatePreview.status, 200);
    assert.equal(privatePreview.json.datasets[0].profile.columns.some((column) => column.name === "email"), false);
    assert.equal(privatePreview.json.datasets[0].sample_rows[0].email, "[redacted]");
    assert.equal(privatePreview.json.datasets[0].sample_rows[0].notes, "[redacted]");
    assert.equal(privatePreview.json.datasets[0].sample_rows[0].formula, "'=SUM(1,2)");
    assert.equal(privatePreview.json.datasets[0].overview.recommended_kpis.some((kpi) => kpi.column === "email"), false);
    const privateImport = await multipart("/api/datasets/upload", analystCookie, {}, {
      filename: "private_fields.csv", mimeType: "text/csv", content: privateCsv,
    });
    assert.equal(privateImport.status, 201);
    privateDatasetId = privateImport.json.dataset.id;
    const privateDetail = await req(`/api/datasets/${privateDatasetId}`, { cookie: analystCookie });
    assert.equal(privateDetail.json.dataset.profile.columns.some((column) => column.name === "email"), false);
    assert.equal(privateDetail.json.sample_rows[0].email, "[redacted]");
    assert.equal(privateDetail.json.sample_rows[0].formula, "'=SUM(1,2)");
    const badMime = await multipart("/api/datasets/upload", analystCookie, {}, {
      filename: "wrong.csv", mimeType: "application/pdf", content: "id\n1\n",
    });
    assert.equal(badMime.status, 415);
    assert.equal(badMime.json.error.code, "INVALID_MIME_TYPE");
    const unsupported = await multipart("/api/datasets/upload", analystCookie, {}, {
      filename: "wrong.exe", mimeType: "application/octet-stream", content: "binary",
    });
    assert.equal(unsupported.status, 415);
    assert.equal(unsupported.json.error.code, "UNSUPPORTED_FILE_TYPE");
    const uploadAudit = await req("/api/audit", { cookie: adminCookie });
    assert.ok(uploadAudit.json.events.some((event) => event.action === "dataset.uploaded" && Number(event.bytes_processed) > 0 && Number(event.rows_ingested) > 0));
    assert.ok(uploadAudit.json.events.some((event) => event.action === "dataset.previewed" && Number(event.bytes_processed) > 0 && Number(event.rows_ingested) > 0));
    assert.ok(uploadAudit.json.events.some((event) => event.action === "dataset.upload_rejected" && event.rejection_code === "INVALID_MIME_TYPE"));
    assert.ok(uploadAudit.json.events.some((event) => event.action === "dataset.upload_rejected" && event.rejection_code === "UNSUPPORTED_FILE_TYPE"));
    assert.ok(uploadAudit.json.events.some((event) => event.action === "dataset.upload_rejected" && event.rejection_code === "UPLOAD_TOO_LARGE"));
    const relations = await req("/api/datasets/relationships", { cookie: analystCookie });
    assert.equal(relations.status, 200);
    assert.ok(relations.json.relationships.some((relation) => relation.left_key === "id" && relation.right_key === "id"));
  });

  await test("Accepts repeated same-name and different dataset uploads without a cumulative count cap", async () => {
    const uploads = [];
    for (const filename of ["repeat.csv", "repeat.csv", "another.csv"]) {
      uploads.push(await multipart("/api/datasets/upload", analystCookie, {}, {
        filename,
        mimeType: "text/csv",
        content: "id,value\n1,10\n",
      }));
    }
    assert.deepEqual(uploads.map((upload) => upload.status), [201, 201, 201]);
    const ids = uploads.map((upload) => upload.json.dataset.id);
    assert.equal(new Set(ids).size, ids.length);
    const catalog = await req("/api/datasets", { cookie: analystCookie });
    for (const id of ids) assert.ok(catalog.json.datasets.some((dataset) => dataset.id === id));
  });

  await test("Dataset deletion supports soft delete, restore, and permanent removal", async () => {
    const upload = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "deletable.csv", content: "id,label\n1,alpha\n2,beta\n" },
    });
    assert.equal(upload.status, 201);
    const datasetId = upload.json.dataset.id;

    assert.equal((await req(`/api/datasets/${datasetId}`, { method: "DELETE", cookie: stakeholderCookie })).status, 403);

    const analystUpload = await req("/api/datasets/upload", {
      method: "POST",
      cookie: analystCookie,
      body: { filename: "analyst-deletable.csv", content: "id,label\n1,alpha\n" },
    });
    assert.equal(analystUpload.status, 201);
    const analystDatasetId = analystUpload.json.dataset.id;
    const analystDelete = await req(`/api/datasets/${analystDatasetId}`, { method: "DELETE", cookie: analystCookie });
    assert.equal(analystDelete.status, 200);
    assert.equal(analystDelete.json.trashed, true);
    const analystPurge = await req(`/api/datasets/trash/${analystDatasetId}`, { method: "DELETE", cookie: analystCookie });
    assert.equal(analystPurge.status, 200);
    assert.equal(analystPurge.json.permanent, true);

    // Soft delete moves the dataset to trash instead of destroying it.
    const softDelete = await req(`/api/datasets/${datasetId}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(softDelete.status, 200);
    assert.equal(softDelete.json.trashed, true);
    assert.equal(softDelete.json.permanent, false);
    assert.equal((await req(`/api/datasets/${datasetId}`, { cookie: adminCookie })).status, 404);
    const listed = await req("/api/datasets", { cookie: adminCookie });
    assert.equal(listed.json.datasets.some((entry) => entry.id === datasetId), false);

    const trashList = await req("/api/datasets/trash", { cookie: adminCookie });
    assert.equal(trashList.status, 200);
    const trashedEntry = trashList.json.datasets.find((entry) => entry.id === datasetId);
    assert.ok(trashedEntry, "Trashed dataset is listed");
    assert.equal(trashedEntry.name, "deletable.csv");
    assert.equal(trashedEntry.row_count, 2);
    assert.ok(trashedEntry.trashed_at);
    assert.equal(trashedEntry.deleted_by, "owner@northstar.test");

    // Trash is scoped to the owning workspace.
    const outsider = await req("/api/auth/register", {
      method: "POST",
      body: { name: "Outsider Owner", email: "outsider@northstar.test", password: "OutsiderSecure123!", workspace_name: "Outsider Workspace" },
    });
    const outsiderCookie = cookieOf(outsider);
    assert.equal((await req(`/api/datasets/${privateDatasetId}`, { cookie: outsiderCookie })).status, 404);
    assert.deepEqual((await req("/api/datasets/trash", { cookie: outsiderCookie })).json.datasets, []);
    assert.equal((await req(`/api/datasets/${datasetId}/restore`, { method: "POST", cookie: outsiderCookie })).status, 404);
    assert.equal((await req(`/api/datasets/trash/${datasetId}`, { method: "DELETE", cookie: outsiderCookie })).status, 404);

    // Analysts can read and purge workspace trash, but cannot restore datasets.
    const analystTrash = await req("/api/datasets/trash", { cookie: analystCookie });
    assert.equal(analystTrash.status, 200);
    assert.ok(analystTrash.json.datasets.some((entry) => entry.id === datasetId));
    assert.equal((await req(`/api/datasets/${datasetId}/restore`, { method: "POST", cookie: analystCookie })).status, 403);

    // Restore returns the dataset to the catalog with its data intact.
    const restore = await req(`/api/datasets/${datasetId}/restore`, { method: "POST", cookie: adminCookie });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.dataset.name, "deletable.csv");
    assert.equal(restore.json.dataset.row_count, 2);
    const afterRestore = await req(`/api/datasets/${datasetId}`, { cookie: adminCookie });
    assert.equal(afterRestore.status, 200);
    assert.equal(afterRestore.json.dataset.row_count, 2);
    assert.equal((await req("/api/datasets/trash", { cookie: adminCookie })).json.datasets.some((entry) => entry.id === datasetId), false);
    assert.equal((await req(`/api/datasets/${datasetId}/restore`, { method: "POST", cookie: adminCookie })).status, 404);

    // Hard delete straight from the catalog skips trash entirely.
    const hardDelete = await req(`/api/datasets/${datasetId}?permanent=1`, { method: "DELETE", cookie: adminCookie });
    assert.equal(hardDelete.status, 200);
    assert.equal(hardDelete.json.permanent, true);
    assert.equal((await req("/api/datasets/trash", { cookie: adminCookie })).json.datasets.some((entry) => entry.id === datasetId), false);
    assert.equal((await req(`/api/datasets/${datasetId}`, { cookie: adminCookie })).status, 404);

    // Purging from trash removes the item permanently.
    const second = await req("/api/datasets/upload", {
      method: "POST",
      cookie: adminCookie,
      body: { filename: "purge_me.csv", content: "id,value\n1,10\n" },
    });
    assert.equal(second.status, 201);
    assert.equal((await req(`/api/datasets/${second.json.dataset.id}`, { method: "DELETE", cookie: adminCookie })).status, 200);
    const purge = await req(`/api/datasets/trash/${second.json.dataset.id}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(purge.status, 200);
    assert.equal(purge.json.permanent, true);
    assert.equal((await req("/api/datasets/trash", { cookie: adminCookie })).json.datasets.some((entry) => entry.id === second.json.dataset.id), false);
    assert.equal((await req(`/api/datasets/${second.json.dataset.id}/restore`, { method: "POST", cookie: adminCookie })).status, 404);

    // Every deletion stage is recorded in the append-only audit trail.
    const audit = await req("/api/audit", { cookie: adminCookie });
    assert.ok(audit.json.events.some((event) => event.action === "dataset.soft_deleted" && event.entity_id === datasetId));
    assert.ok(audit.json.events.some((event) => event.action === "dataset.restored" && event.entity_id === datasetId));
    assert.ok(audit.json.events.some((event) => event.action === "dataset.permanently_deleted" && event.entity_id === datasetId));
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
