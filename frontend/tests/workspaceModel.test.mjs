import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/workspaceModel.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { reportAuthorCounts, workspacePriorities } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

// Regression: the Admin slice used to show one even with zero Admin reports.
assert.deepEqual(reportAuthorCounts([]).map((item) => item.value), [0, 0, 0]);
assert.deepEqual(reportAuthorCounts([{ author_role: "analyst" }, { author_role: "analyst" }, { author_role: "stakeholder" }]).map((item) => item.value), [0, 2, 1]);
assert.deepEqual(reportAuthorCounts([{ author_role: "admin" }, { author_role: "admin" }]).map((item) => item.value), [2, 0, 0]);
assert.deepEqual(workspacePriorities.admin, ["overview", "team", "audit"]);
assert.deepEqual(workspacePriorities.analyst, ["overview", "catalog", "sql"]);
assert.deepEqual(workspacePriorities.stakeholder, ["overview", "reports", "assistant"]);
console.log("PASS report authorship counts and role workflow priorities");
