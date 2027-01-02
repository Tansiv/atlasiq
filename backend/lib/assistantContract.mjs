import { z } from "zod";

export const roles = ["analyst", "scientist", "mentor"];
const text = (max) => z.string().min(1).max(max);
const identifier = text(63);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const list = z.array(text(600)).max(8);
export const assistantInput = z.strictObject({
  question: z.string().trim().min(2).max(1000),
  role: z.enum(["auto", ...roles]).default("auto"),
  table: identifier.optional(),
  activeFilters: z.array(z.strictObject({ column: identifier, value: text(1000) })).max(100).default([]),
});

const chart = z.strictObject({
  type: z.enum(["bar", "line", "area", "composed", "scatter"]),
  title: text(120),
  queryIndex: z.number().int().min(0).max(2),
  xKey: key,
  seriesKeys: z.array(key).min(1).max(4),
  seriesLabels: z.array(text(80)).min(1).max(4),
});

export const assistantOutput = z.strictObject({
  executiveSummary: text(1600),
  roleUsed: z.enum(roles),
  assumptions: list,
  caveats: list,
  findings: list,
  sqlQueries: z.array(z.strictObject({ title: text(120), sql: text(4000) })).max(3),
  pythonSnippets: z.array(z.strictObject({ title: text(120), code: text(3000) })).max(3),
  chartSpecs: z.array(chart).max(4),
  nextSteps: list,
}).superRefine((output, ctx) => {
  output.chartSpecs.forEach((spec, index) => {
    if (spec.queryIndex >= output.sqlQueries.length || spec.seriesKeys.length !== spec.seriesLabels.length
      || new Set(spec.seriesKeys).size !== spec.seriesKeys.length || spec.seriesKeys.includes(spec.xKey)) {
      ctx.addIssue({ code: "custom", path: ["chartSpecs", index], message: "Chart requires an existing query and distinct keys with matching labels." });
    }
  });
});

export const geminiSchema = z.toJSONSchema(assistantOutput, { io: "input" });
delete geminiSchema.$schema;
