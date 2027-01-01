import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/executiveDashboardModel.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { buildExecutiveModel, formatDashboardNumber } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

const insight = {
  charts: {
    monthly_series: [
      ...Array.from({ length: 10 }, (_, index) => ({ label: `2026-${String(index + 1).padStart(2, "0")}`, value: 10 })),
      { label: "2026-11", value: 100 },
    ],
    category_series: [
      { label: "Enterprise", value: 80 },
      { label: "Mid-market", value: 15 },
      { label: "Small business", value: 5 },
    ],
  },
  exploratory: {
    grouped_summary: [
      { label: "Enterprise", count: 8, mean: 80, median: 70, iqr: 20, standard_deviation: 12 },
      { label: "Mid-market", count: 4, mean: 60, median: 55, iqr: 12, standard_deviation: 8 },
    ],
    correlation_matrix: [
      { name: "revenue", values: [{ column: "revenue", value: 1 }, { column: "orders", value: 0.75 }] },
      { name: "orders", values: [{ column: "revenue", value: 0.75 }, { column: "orders", value: 1 }] },
    ],
  },
};

const model = buildExecutiveModel(insight, { start: "", end: "", query: "", segment: "" });
assert.equal(model.total, 200);
assert.equal(model.periodDelta, 90);
assert.equal(model.periodDeltaPct, 900);
assert.equal(model.concentrationCount, 1);
assert.deepEqual(model.anomalies.map(point => point.label), ["2026-11"]);
assert.deepEqual(model.scatter.map(point => [point.x, point.y]), [[8, 80], [4, 60]]);
assert.equal(model.medianX, 6);
assert.equal(model.medianY, 70);
assert.deepEqual([model.correlation.left, model.correlation.right, model.correlation.value], ["revenue", "orders", 0.75]);

const filtered = buildExecutiveModel(insight, { start: "2026-10", end: "", query: "market", segment: "" });
assert.deepEqual(filtered.monthly.map(point => point.label), ["2026-10", "2026-11"]);
assert.deepEqual(filtered.categories.map(point => point.label), ["Mid-market"]);
assert.equal(filtered.concentrationCount, 1);
const crossFiltered = buildExecutiveModel(insight, { start: "", end: "", query: "", segment: "Mid-market" });
assert.equal(crossFiltered.concentrationCount, null);
assert.equal(formatDashboardNumber(null), "—");
console.log("PASS executive summary filters, PoP, concentration, anomalies, quadrant medians, and unavailable values");
