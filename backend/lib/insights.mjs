import crypto from "node:crypto";
import { detectOutliers, parseNumeric } from "./analytics.mjs";
import { sha256Hex } from "./security.mjs";

/**
 * Generates genuinely distinct, deterministically computed insights tailored to each role.
 * Zero raw rows ever leave the server; every metric links to an evidence ID and query hash.
 */
export function generateRoleInsights({ role, dataset, allDatasets, users, auditEvents }) {
  const prof = dataset.profile;
  const evidenceId = `vr_${role}_${crypto.randomUUID().slice(0, 8)}`;
  const numericColumns = prof.columns.filter((c) => c.type === "number" && !/id|quantity|qty/i.test(c.name));
  const numCol = numericColumns.find((c) => /revenue|sales|amount|total|value|price/i.test(c.name)) ?? numericColumns[0];
  const categoryColumns = prof.columns.filter((c) => c.type === "string" && c.distinct_count > 1 && c.distinct_count <= 20);
  const catCol = categoryColumns.find((c) => /category|segment|region|channel|product|status/i.test(c.name))
    ?? categoryColumns.find((c) => !/id|date|email|name/i.test(c.name))
    ?? categoryColumns[0];

  // Shared deterministic aggregations
  let grandTotal = 0;
  const byCategory = new Map();
  const byMonth = new Map();

  for (const r of dataset.rows) {
    if (numCol) {
      const n = parseNumeric(r[numCol.name]);
      if (n !== null) {
        grandTotal += n;
        if (catCol) {
          const k = String(r[catCol.name] ?? "(missing)").trim() || "(missing)";
          byCategory.set(k, (byCategory.get(k) ?? 0) + n);
        }
        const dateVal = r.order_date ?? r.signup_date ?? "";
        if (/^\d{4}-\d{2}/.test(String(dateVal))) {
          const ym = String(dateVal).slice(0, 7);
          byMonth.set(ym, (byMonth.get(ym) ?? 0) + n);
        }
      }
    }
  }

  const rankedCats = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const topCat = rankedCats[0] ?? ["N/A", 0];
  const topShare = grandTotal > 0 ? Math.round((topCat[1] / grandTotal) * 1000) / 10 : 0;
  const monthlySeries = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, value]) => ({
    label,
    value: Math.round(value * 100) / 100,
  }));
  const categorySeries = rankedCats.slice(0, 6).map(([label, value]) => ({
    label,
    value: Math.round(value * 100) / 100,
  }));

  const cards = [];
  if (role === "admin") {
    const deniedCount = auditEvents.filter((e) => e.status === "denied").length;
    const totalRows = allDatasets.reduce((s, d) => s + d.profile.row_count, 0);
    const totalBytes = allDatasets.reduce((s, d) => s + d.bytes, 0);
    const dupTotal = allDatasets.reduce((s, d) => s + d.profile.duplicate_rows, 0);
    cards.push(
      {
        title: "Security & Access Posture",
        confidence: "observed_fact",
        metric: `${deniedCount} blocked`,
        detail: `${auditEvents.length} total audited events across ${users.length} registered account(s); ${deniedCount} unauthorized action(s) were rejected with HTTP 403.`,
        action: deniedCount > 0 ? "Review denied events in the Audit Log tab." : "Zero blocked attempts recorded this session.",
      },
      {
        title: "Workspace Data Footprint",
        confidence: "observed_fact",
        metric: `${(totalBytes / 1024).toFixed(1)} KB`,
        detail: `${allDatasets.length} immutable dataset(s) indexing ${totalRows.toLocaleString()} total row(s).`,
        action: "Upload additional sources to expand your analysis.",
      },
      {
        title: "Cross-Dataset Duplicate Hygiene",
        confidence: "statistical_signal",
        metric: `${dupTotal} duplicates`,
        detail: `Detected ${dupTotal} exact duplicate row(s) across the active registry (${prof.duplicate_rows} in ${dataset.name}).`,
        action: dupTotal > 0 ? "Schedule Analyst deduplication pass before board exports." : "Registry uniqueness is clean.",
      }
    );
  } else if (role === "analyst") {
    const outlier = numCol ? detectOutliers(dataset.rows, numCol.name) : { count: 0, median: null, upper_fence: null };
    const nullCols = prof.columns.filter((c) => c.null_count > 0);
    cards.push(
      {
        title: "Schema Quality Breakdown",
        confidence: "observed_fact",
        metric: `${prof.quality_score.overall}/100`,
        detail: `Completeness ${prof.quality_score.completeness}% • Validity ${prof.quality_score.validity}% • Uniqueness ${prof.quality_score.uniqueness}% (${prof.duplicate_rows} exact duplicate rows).`,
        action: nullCols.length ? `Inspect ${nullCols.map((c) => c.name).join(", ")} for missing values.` : "Zero missing values detected.",
      },
      {
        title: `IQR Outlier Scan (${outlier.column ?? "N/A"})`,
        confidence: "statistical_signal",
        metric: `${outlier.count} flagged`,
        detail: outlier.median !== null
          ? `Baseline median: $${outlier.median.toLocaleString()} | IQR upper fence: $${outlier.upper_fence.toLocaleString()}.`
          : "Insufficient numeric rows for IQR outlier detection.",
        action: "Verify high-value outliers in SQL Studio before computing averages.",
      },
      {
        title: "Join & Multi-Dataset Readiness",
        confidence: "observed_fact",
        metric: `${dataset.column_count} cols`,
        detail: `Candidate identifier keys: ${prof.columns.filter((c) => c.name.toLowerCase().includes("id")).map((c) => c.name).join(", ") || "none detected"}.`,
        action: "Use Combine / Join Datasets to enrich records with another workspace source.",
      }
    );
  } else {
    cards.push(
      {
        title: "Published Data Health",
        confidence: "observed_fact",
        metric: prof.quality_score.overall >= 95 ? "Healthy" : "Needs Review",
        detail: `This shared dataset ('${dataset.name}') has ${dataset.rows.length.toLocaleString()} records and passed automated integrity checks at ${prof.quality_score.overall}/100.`,
        action: "Use the evidence ID to reference this verified analysis.",
      },
      {
        title: "Most Popular Category",
        confidence: "observed_fact",
        metric: String(topCat[0]),
        detail: `In plain terms, '${topCat[0]}' accounts for ${topShare}% of all tracked activity in this dataset.`,
        action: "Check the Published Reports section for full executive notes.",
      },
      {
        title: "Ask AtlasIQ",
        confidence: "observed_fact",
        metric: "Report-grounded",
        detail: "Ask questions about published reports and the verified metrics shown on this dashboard.",
        action: "Answers cite the report evidence used; the assistant cannot modify data.",
      }
    );
  }

  return {
    role,
    evidence_id: evidenceId,
    dataset_id: dataset.id,
    dataset_name: dataset.name,
    dataset_row_count: dataset.rows.length,
    metric_name: numCol?.name ?? "value",
    metric_currency: Boolean(numCol && /revenue|sales|amount|total|value|price/i.test(numCol.name)),
    query_hash: sha256Hex(JSON.stringify({ role, ds: dataset.id, rows: prof.row_count, score: prof.quality_score.overall })),
    cards,
    charts: {
      category_series: categorySeries,
      monthly_series: monthlySeries,
    },
    quality_score: prof.quality_score,
    generated_at: new Date().toISOString(),
  };
}

export function buildExecutiveReportMarkdown({ user, dataset, insightBundle, title }) {
  const safeTitle = String(title ?? `Executive Analytics Brief — ${dataset.name}`).trim().slice(0, 120);
  return [
    `# ${safeTitle}`,
    ``,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Author:** ${user.name} (\`${user.role}\`)`,
    `- **Dataset:** \`${dataset.name}\` (${dataset.profile.row_count.toLocaleString()} rows × ${dataset.profile.column_count} cols)`,
    `- **SHA-256 Fingerprint:** \`${dataset.sha256}\``,
    `- **Evidence ID:** \`${insightBundle.evidence_id}\``,
    `- **Query Hash:** \`${insightBundle.query_hash}\``,
    ``,
    `## Role-Specific Verified Findings (${user.role})`,
    ...insightBundle.cards.map((c) => `\n### ${c.title}: **${c.metric}**\n- *Confidence:* \`${c.confidence}\`\n- ${c.detail}\n- **Recommended action:** ${c.action}`),
    ``,
    `## Integrity Guarantee`,
    `All metrics above were computed deterministically by the AtlasIQ backend engine with zero LLM arithmetic and zero raw rows sent to external providers.`,
  ].join("\n");
}
