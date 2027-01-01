import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";

const appPort = 3684;
const base = `http://127.0.0.1:${appPort}`;
const emails = [];
const mailServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  emails.push(message);
  res.writeHead(message.to[0] === "failure@atlasiq.test" ? 503 : 200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(message.to[0] === "failure@atlasiq.test" ? { error: "unavailable" } : { id: "email-test" }));
});
mailServer.listen(0, "127.0.0.1");
await once(mailServer, "listening");
const mailPort = mailServer.address().port;
const app = spawn(process.execPath, ["backend/server.mjs"], {
  env: {
    ...process.env,
    NODE_ENV: "test",
    PORT: String(appPort),
    HOST: "127.0.0.1",
    SESSION_SECRET: "password-reset-test-secret",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    GEMINI_API_KEY: "",
    RESEND_API_KEY: "test-only-resend-key",
    RESEND_FROM: "AtlasIQ <noreply@atlasiq.test>",
    RESEND_API_URL: `http://127.0.0.1:${mailPort}/emails`,
    PUBLIC_APP_URL: base,
  },
  stdio: ["ignore", "ignore", "inherit"],
});

async function request(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "X-Requested-With": "AtlasIQ",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, json: await response.json() };
}

async function waitReady() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch { /* Retry only while the test server starts. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Password recovery test server failed to start.");
}

try {
  await waitReady();
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.password_recovery, "configured");

  const registration = await request("/api/auth/register", {
    method: "POST",
    body: {
      name: "Recovery Owner",
      email: "owner@atlasiq.test",
      password: "OriginalPassword123!",
      workspace_name: "Recovery Workspace",
    },
  });
  assert.equal(registration.response.status, 201);
  const originalCookie = registration.response.headers.get("set-cookie").split(";")[0];

  const unknown = await request("/api/auth/password-reset/request", {
    method: "POST",
    body: { email: "unknown@atlasiq.test" },
  });
  const known = await request("/api/auth/password-reset/request", {
    method: "POST",
    body: { email: "owner@atlasiq.test" },
  });
  assert.equal(unknown.response.status, 202);
  assert.equal(known.response.status, 202);
  assert.deepEqual(unknown.json, known.json, "Known and unknown email addresses receive the same API response.");
  assert.equal(emails.length, 2);
  assert.doesNotMatch(emails[0].text, /reset_token=/);
  const resetLink = emails[1].text.match(/https?:\/\/\S+/)?.[0];
  assert.ok(resetLink, "Recovery email contains the reset link.");
  const token = new URL(resetLink).searchParams.get("reset_token");
  assert.ok(token);
  assert.equal(JSON.stringify(known.json).includes(token), false, "The raw token is never returned by the API.");

  const deliveryFailure = await request("/api/auth/password-reset/request", {
    method: "POST",
    body: { email: "failure@atlasiq.test" },
  });
  assert.equal(deliveryFailure.response.status, 502);
  assert.equal(deliveryFailure.json.error.code, "PASSWORD_RECOVERY_DELIVERY_FAILED");

  const shortPassword = await request("/api/auth/password-reset/complete", {
    method: "POST",
    body: { token, new_password: "short" },
  });
  assert.equal(shortPassword.response.status, 400);
  const completed = await request("/api/auth/password-reset/complete", {
    method: "POST",
    body: { token, new_password: "ReplacedPassword123!" },
  });
  assert.equal(completed.response.status, 200);
  assert.equal((await request("/api/auth/me", { cookie: originalCookie })).response.status, 401);
  assert.equal((await request("/api/auth/login", {
    method: "POST",
    body: { email: "owner@atlasiq.test", password: "OriginalPassword123!" },
  })).response.status, 401);
  assert.equal((await request("/api/auth/login", {
    method: "POST",
    body: { email: "owner@atlasiq.test", password: "ReplacedPassword123!" },
  })).response.status, 200);
  const replay = await request("/api/auth/password-reset/complete", {
    method: "POST",
    body: { token, new_password: "ThirdPassword123!" },
  });
  assert.equal(replay.response.status, 400);

  console.log("PASS password recovery email privacy, delivery failure, token single use, and session revocation");
} finally {
  if (app.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
  mailServer.close();
}
