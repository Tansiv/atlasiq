import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const mode = process.argv[2];
if (mode) {
  const fetchLocal = globalThis.fetch;
  let revision = 1;
  let payload = {};
  let conflictCreated = false;
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith(process.env.SUPABASE_URL)) return fetchLocal(url, options);
    if (!options.method) {
      process.send("read");
      if (mode === "degraded") throw new Error("Simulated load failure");
      return Response.json([{ payload, revision: mode === "invalid-revision" ? null : revision }]);
    }
    process.send("save");
    if (mode === "failed-save") return new Response(null, { status: 503 });
    const body = JSON.parse(options.body);
    if (mode === "conflict-save" && !conflictCreated) {
      conflictCreated = true;
      revision++;
      payload = {
        users: [{ id: "external-user", email: "external@fixture.test", name: "External", role: "admin", workspace_id: "org_external", password_hash: "invalid" }],
        workspaces: [{ id: "org_external", name: "External workspace" }],
      };
      return Response.json({ conflict: true });
    }
    if (body.expected_revision !== revision) return Response.json({ conflict: true });
    revision++;
    return Response.json({ revision });
  };
  await import("../server.mjs");
} else {
  for (const [index, scenario] of ["degraded", "failed-save", "saved", "conflict-save", "invalid-revision"].entries()) {
    const unavailable = scenario === "degraded" || scenario === "invalid-revision";
    const port = 20_000 + (process.pid % 10_000) * 3 + index;
    const base = `http://127.0.0.1:${port}`;
    const child = fork(fileURLToPath(import.meta.url), [scenario], {
      env: { ...process.env, NODE_ENV: "test", PORT: String(port), HOST: "127.0.0.1",
        SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "fixture-only",
        PERSISTENCE_REQUIRED: "false", GEMINI_API_KEY: "", MAX_WORKSPACE_DATASET_BYTES: "40" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    let writes = 0;
    let reads = 0;
    child.on("message", (message) => {
      if (message === "read") reads++;
      if (message === "save") writes++;
    });
    try {
      let health;
      for (let i = 0; i < 150; i++) {
        health = await fetch(base + "/health").catch(() => null);
        if (health?.ok) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(health?.ok, "Local API must start");
      assert.equal(health.headers.get("referrer-policy"), "same-origin");
      if (scenario === "saved") {
        const html = await (await fetch(base)).text();
        const script = html.match(/src="(\/assets\/[^"]+\.js)"/);
        assert.ok(script, "The production build must provide a hashed script.");
        const checkReads = reads;
        const asset = await fetch(base + script[1]);
        await asset.text();
        assert.equal(asset.status, 200);
        assert.match(asset.headers.get("content-type"), /javascript/);
        assert.equal(reads, checkReads, "Asset requests bypass the snapshot store.");
        const invalid = await fetch(base + "/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "AtlasIQ" },
          body: JSON.stringify({ email: "invalid@fixture.test", name: ["Fixture Owner"], workspace_name: "Fixture", password: "FixturePassword123!" }),
        });
        assert.equal(invalid.status, 400);
        assert.equal((await invalid.json()).error.code, "INVALID_REGISTRATION");
      }
      const response = await fetch(base + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "AtlasIQ" },
        body: JSON.stringify({ email: "owner@fixture.test", name: "Fixture Owner", workspace_name: "Fixture", password: "FixturePassword123!" }),
      });
      assert.equal(response.status, scenario === "failed-save" ? 503 : scenario === "conflict-save" ? 409 : 201);
      assert.equal(Boolean(response.headers.get("set-cookie")), !["failed-save", "conflict-save"].includes(scenario));
      assert.equal((await fetch(base + "/ready")).status, scenario === "saved" || scenario === "conflict-save" ? 200 : 503);
      assert.equal(writes, unavailable ? 0 : 1);
      if (scenario === "conflict-save") {
        const duplicate = await fetch(base + "/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "AtlasIQ" },
          body: JSON.stringify({ email: "external@fixture.test", name: "External", workspace_name: "Another", password: "FixturePassword123!" }),
        });
        assert.equal(duplicate.status, 409, "A stale instance reloads the committed snapshot after a write conflict.");
        continue;
      }
      if (scenario === "saved") {
        const headers = { "Content-Type": "application/json", "X-Requested-With": "AtlasIQ",
          Cookie: response.headers.get("set-cookie").split(";")[0] };
        const upload = await fetch(base + "/api/datasets/upload", { method: "POST", headers,
          body: JSON.stringify({ filename: "quota.csv", content: "value\n" + "x".repeat(100) + "\n" }) });
        assert.equal(upload.status, 413);
        assert.equal((await upload.json()).error.code, "WORKSPACE_DATASET_QUOTA");
        assert.deepEqual(await (await fetch(base + "/api/datasets", { headers })).json(), { datasets: [] });
        assert.equal(writes, 2, "The rejected upload's audit event is persisted.");
        const imported = await fetch(base + "/api/datasets/upload", { method: "POST", headers,
          body: JSON.stringify({ filename: "small.csv", content: "value\n10\n20\n" }) });
        assert.equal(imported.status, 201);
        const { dataset } = await imported.json();
        const endpoint = base + `/api/datasets/${dataset.id}/saved-analysis`;
        const options = { bins: 5 };
        const save = (revision) => fetch(endpoint, { method: "PUT", headers, body: JSON.stringify({ revision, options }) });
        assert.equal((await save("stale")).status, 409);
        assert.equal((await save(dataset.sha256)).status, 200);
        assert.deepEqual((await (await fetch(endpoint, { headers })).json()).saved.options, options);
        assert.equal((await fetch(endpoint)).status, 401);
        assert.ok((await (await fetch(base + "/api/audit?limit=1", { headers })).json()).next_cursor);

      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
    }
  }
  console.log("PASS snapshot saves, rejected commits, and safe degraded startup");
}
