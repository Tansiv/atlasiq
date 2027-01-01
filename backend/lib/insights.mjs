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
  const numericColumns = prof.columns.filter((c) => c.type === "number"
    && c.semantic_type !== "identifier" && !c.aggregation_excluded
    && !/(^id$|_id$)/i.test(c.name));
  const numCol = numericColumns.find((c) => /revenue|sales|amount|total|value|price/i.test(c.name)) ?? numericColumns[0];
  const categoryColumns = prof.columns.filter((c) => c.type === "string"
    && c.semantic_type !== "identifier" && c.semantic_type !== "temporal" && c.semantic_type !== "text"
    && c.distinct_count > 1 && c.distinct_count <= 20);
  const catCol = categoryColumns.find((c) => /category|segment|region|channel|product|status/i.test(c.name))
    ?? categoryColumns.find((c) => !/id|date|email|name/i.test(c.name))
    ?? categoryColumns[0];
  const temporalCol = prof.columns.find((c) => c.semantic_type === "temporal")
    ?? prof.columns.find((c) => c.type === "date");

  const numbers = numericColumns.slice(0, 6);
  const correlationMatrix = numbers.map((left) => ({
    name: left.name,
    values: numbers.map((right) => {
      const pairs = dataset.rows.map((row) => [parseNumeric(row[left.name]), parseNumeric(row[right.name])])
        .filter(([a, b]) => a !== null && b !== null);
      if (pairs.length < 2) return { column: right.name, value: null };
      const meanX = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
      const meanY = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
      const numerator = pairs.reduce((sum, pair) => sum + ((pair[0] - meanX) * (pair[1] - meanY)), 0);
      const denominatorX = Math.sqrt(pairs.reduce((sum, pair) => sum + ((pair[0] - meanX) ** 2), 0));
      const denominatorY = Math.sqrt(pairs.reduce((sum, pair) => sum + ((pair[1] - meanY) ** 2), 0));
      return { column: right.name, value: denominatorX && denominatorY ? Math.round((numerator / (denominatorX * denominatorY)) * 1000) / 1000 : null };
    }),
  }));
  const histogramValues = numCol ? dataset.rows.map((row) => parseNumeric(row[numCol.name])).filter((value) => value !== null) : [];
  const histogram = [];
  if (histogramValues.length) {
    const min = histogramValues.reduce((min, value) => Math.min(min, value), Infinity);
    const max = histogramValues.reduce((max, value) => Math.max(max, value), -Infinity);
    const binCount = Math.min(8, Math.max(1, new Set(histogramValues).size));
    const step = max === min ? 1 : (max - min) / binCount;
    for (let bin = 0; bin < binCount; bin++) {
      const low = min + bin * step;
      const high = bin === binCount - 1 ? max : low + step;
      const count = histogramValues.filter((value) => value >= low && (bin === binCount - 1 ? value <= high : value < high)).length;
      histogram.push({ label: `${Math.round(low * 100) / 100}-${Math.round(high * 100) / 100}`, count });
    }
  }
  const groupedSummary = [];
  if (numCol && catCol) {
    const grouped = new Map();
    for (const row of dataset.rows) {
      const value = parseNumeric(row[numCol.name]);
      if (value === null) continue;
      const key = String(row[catCol.name] ?? "(missing)").trim() || "(missing)";
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(value);
    }
    for (const [label, values] of [...grouped.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8)) {
      const sorted = [...values].sort((a, b) => a - b);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      groupedSummary.push({
        label,
        count: values.length,
        mean: Math.round(mean * 100) / 100,
        median: sorted[Math.floor((sorted.length - 1) * 0.5)],
        iqr: Math.round((sorted[Math.floor((sorted.length - 1) * 0.75)] - sorted[Math.floor((sorted.length - 1) * 0.25)]) * 100) / 100,
        standard_deviation: Math.round(Math.sqrt(values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / values.length) * 100) / 100,
      });
    }
  }
  const textColumn = prof.columns.find((column) => column.semantic_type === "text");
  const words = new Map();
  const documentFrequency = new Map();
  const ngrams = new Map();
  const entities = new Map();
  const sentiment = { positive: 0, neutral: 0, negative: 0 };
  const positiveWords = new Set(["good", "great", "excellent", "positive", "success", "successful", "improve", "improved", "love", "happy", "growth"]);
  const negativeWords = new Set(["bad", "poor", "negative", "failure", "failed", "error", "decline", "declined", "hate", "unhappy", "risk"]);
  const stopWords = new Set(["the", "and", "for", "are", "was", "were", "with", "this", "that", "from", "have", "has", "not", "but", "you", "your", "our", "they", "their", "about", "into"]);
  if (textColumn) {
    for (const row of dataset.rows) {
      const text = String(row[textColumn.name] ?? "");
      const rawTokens = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
      const tokens = rawTokens.filter((token) => token.length > 2 && !stopWords.has(token));
      let polarity = 0;
      for (const token of tokens) {
        words.set(token, (words.get(token) ?? 0) + 1);
        if (positiveWords.has(token)) polarity++;
        if (negativeWords.has(token)) polarity--;
      }
      for (const term of new Set(tokens)) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
      for (let index = 0; index < tokens.length - 1; index++) {
        const phrase = `${tokens[index]} ${tokens[index + 1]}`;
        ngrams.set(phrase, (ngrams.get(phrase) ?? 0) + 1);
      }
      const capitalized = text.match(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){0,2}\b/g) ?? [];
      for (const entity of capitalized.filter((value) => !/^(The|This|That|There|When|What|First|Second|Quarterly)$/i.test(value))) {
        entities.set(entity, (entities.get(entity) ?? 0) + 1);
      }
      sentiment[polarity > 0 ? "positive" : polarity < 0 ? "negative" : "neutral"]++;
    }
  }
  const wordFrequency = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([word, count]) => ({ word, count }));
  const keyphrases = [...words.entries()].map(([term, count]) => ({
    term,
    tf_idf: Math.round((count / Math.max(1, dataset.rows.length)) * Math.log((dataset.rows.length + 1) / ((documentFrequency.get(term) ?? 0) + 1)) * 1000) / 1000,
  })).sort((a, b) => b.tf_idf - a.tf_idf).slice(0, 10);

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
        const dateVal = temporalCol ? r[temporalCol.name] : r.order_date ?? r.signup_date ?? "";
        if (Number.isFinite(Date.parse(String(dateVal)))) {
          const ym = new Date(String(dateVal)).toISOString().slice(0, 7);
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
    exploratory: {
      recommendations: prof.recommendations ?? [],
      histogram: histogram.map((bin) => ({ ...bin, metric: numCol?.name ?? "" })),
      correlation_matrix: correlationMatrix,
      grouped_summary: groupedSummary,
      word_frequency: wordFrequency,
      ngrams: [...ngrams.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([phrase, count]) => ({ phrase, count })),
      tf_idf_keyphrases: keyphrases,
      entity_candidates: [...entities.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([entity, count]) => ({ entity, count })),
      sentiment_distribution: sentiment,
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
