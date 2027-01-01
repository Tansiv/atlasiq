import assert from "node:assert/strict";
import * as XLSX from "@e965/xlsx";
import { combineDatasets, profileRows } from "../lib/analytics.mjs";
import { analyzeDataset } from "../lib/enterpriseAnalytics.mjs";
import { parseUpload } from "../lib/ingestion.mjs";
import { generateRoleInsights } from "../lib/insights.mjs";
import { executeSafeSql } from "../lib/sqlEngine.mjs";

const dataset = (columns, rows) => ({ id: "sample", name: "sample", table_name: "sample", columns, rows });
const left = dataset(["id", "value", "right_value"], [{ id: 1, value: 10, right_value: 99 }]);
const right = dataset(["id", "value"], [{ id: 1, value: 20 }, { id: 1, value: 30 }]);
const joined = combineDatasets(left, right, "inner", "id", "id");
assert.deepEqual(joined.columns, ["id", "value", "right_value", "right_right_value"]);
assert.deepEqual(joined.rows.map((row) => [row.right_value, row.right_right_value]), [[99, 20], [99, 30]]);
assert.throws(() => combineDatasets({ ...left, rows: Array(25_000).fill(left.rows[0]) }, right, "union"), { code: "COMBINE_ROW_LIMIT" });

const large = dataset(["revenue"], Array.from({ length: 150_000 }, (_, i) => ({ revenue: i % 10 })));
large.profile = profileRows(large.columns, large.rows);
const query = (sql, data = large) => executeSafeSql(sql, new Map([[data.id, data]]));
assert.deepEqual(Object.values(query("SELECT MIN(revenue), MAX(revenue) FROM sample").rows[0]), [0, 9]);
assert.equal(query("SELECT * FROM sample LIMIT 0").row_count, 0);
const nullable = dataset(["label"], [{ label: null }, { label: "(null)" }]);
assert.equal(query("SELECT label, COUNT(*) FROM sample GROUP BY label", nullable).row_count, 2);
assert.ok(generateRoleInsights({ role: "analyst", dataset: large, allDatasets: [large], users: [], auditEvents: [] }).evidence_id);

const overridden = dataset(["revenue"], [{ revenue: 10 }, { revenue: 20 }, { revenue: 30 }]);
overridden.profile = profileRows(overridden.columns, overridden.rows, { revenue: "identifier" });
assert.equal(analyzeDataset(overridden).mapping.metric, null);

const sheet = XLSX.utils.aoa_to_sheet([["revenue"], [10], [], [30]]);
sheet.A4 = { t: "n", f: "10+20", v: 30 };
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
const tables = await parseUpload({ filename: "blank-row.xlsx", bytes: XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) });
assert.deepEqual(tables[0].rows.map((row) => row.revenue), ["10", null]);
console.log("PASS join cardinality, SQL boundaries, large insights, overrides, and Excel formula exclusion");
