#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testDir, "..", "..");
const sourcePath = path.join(root, "frontend", "src", "profileValidation.ts");
const source = readFileSync(sourcePath, "utf8");

const outputPath = path.join(mkdtempSync(path.join(tmpdir(), "atlasiq-profile-")), "profileValidation.mjs");
writeFileSync(outputPath, ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText);

const { validateProfileChanges } = await import(pathToFileURL(outputPath).href);

const base = {
  name: "Workspace Lead",
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

await test("Rejects mismatched new passwords without accepting the form", () => {
  const result = validateProfileChanges({ ...base, newPassword: "WorkspaceSecure456!", confirmPassword: "WorkspaceSecure789!" });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.message, "New passwords do not match.");
});

await test("Accepts a valid name and unchanged password", () => {
  assert.deepEqual(validateProfileChanges(base), { ok: true });
});

await test("Rejects a name shorter than two characters", () => {
  const result = validateProfileChanges({ ...base, name: " X " });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.message, "Your name must contain 2 to 80 characters.");
});

await test("Rejects oversized names and bios", () => {
  const nameResult = validateProfileChanges({ ...base, name: "x".repeat(81) });
  assert.equal(nameResult.ok, false);
  const bioResult = validateProfileChanges({ ...base, bio: "x".repeat(281) });
  assert.equal(bioResult.ok, false);
  assert.equal(bioResult.ok === false && bioResult.message, "Your bio must be 280 characters or fewer.");
});

await test("Rejects a new password shorter than eight characters", () => {
  const result = validateProfileChanges({ ...base, newPassword: "short", confirmPassword: "short" });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.message, "New password must be at least 8 characters.");
});

await test("Allows a password change when both fields match", () => {
  const result = validateProfileChanges({ ...base, newPassword: "WorkspaceSecure456!", confirmPassword: "WorkspaceSecure456!" });
  assert.deepEqual(result, { ok: true });
});

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (error) {
    console.error(`  FAIL  ${name}`);
    throw error;
  }
}