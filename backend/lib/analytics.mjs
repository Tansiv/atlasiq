export function parseNumeric(val) {
  if (val === null || val === undefined || typeof val === "boolean") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const cleaned = String(val).trim().replace(/^[$\u20ac\u00a3\u09f3]\s*/, "").replace(/,/g, "");
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseCsv(text, maxRows = 25000, delimiter = ",") {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let touched = false;

  const endField = () => {
    record.push(field);
    field = "";
    closedQuote = false;
  };
  const endRecord = () => {
    endField();
    if (record.some((cell) => cell.trim() !== "")) {
      records.push(record);
      if (records.length > maxRows + 1) {
        throw { status: 413, code: "ROW_LIMIT_EXCEEDED", message: `Dataset exceeds the ${maxRows.toLocaleString()} row limit.` };
      }
    }
    record = [];
    touched = false;
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += ch;
      }
      touched = true;
      continue;
    }

    if (closedQuote && ch !== delimiter && ch !== "\r" && ch !== "\n" && ch !== " " && ch !== "\t") {
      throw { status: 400, code: "INVALID_CSV", message: "Unexpected characters after a quoted CSV field." };
    }
    if (ch === '"') {
      if (field.length !== 0 || closedQuote) {
        throw { status: 400, code: "INVALID_CSV", message: "Quotes must wrap a complete CSV field." };
      }
      quoted = true;
      touched = true;
    } else if (ch === delimiter) {
      endField();
      touched = true;
    } else if (ch === "\r" || ch === "\n") {
      endRecord();
      if (ch === "\r" && source[i + 1] === "\n") i++;
    } else if (!closedQuote) {
      field += ch;
      if (ch !== " " && ch !== "\t") touched = true;
    }
  }

  if (quoted) throw { status: 400, code: "INVALID_CSV", message: "CSV contains an unclosed quoted field." };
  if (touched || record.length > 0 || field.length > 0 || closedQuote) endRecord();
  if (records.length === 0) return { columns: [], rows: [] };

  const columns = records[0].map((cell) => cell.trim());
  if (columns.some((column) => !column) || new Set(columns).size !== columns.length) {
    throw { status: 400, code: "INVALID_CSV_HEADER", message: "CSV column names must be non-empty and unique." };
  }
  if (records.length - 1 > maxRows) {
    throw { status: 413, code: "ROW_LIMIT_EXCEEDED", message: `Dataset exceeds the ${maxRows.toLocaleString()} row limit.` };
  }

  const rows = [];
  for (const cells of records.slice(1, Math.max(1, maxRows + 1))) {
    if (cells.length > columns.length) {
      throw { status: 400, code: "INVALID_CSV_ROW", message: "A CSV row has more fields than the header." };
    }
    const row = Object.create(null);
    for (let i = 0; i < columns.length; i++) {
      const value = cells[i] ?? "";
      row[columns[i]] = value === "" ? null : value;
    }
    rows.push(row);
  }
  return { columns, rows };
}

export function profileRows(columns, rows, typeOverrides = {}) {
  const rowCount = rows.length;
  let totalNullRatio = 0;
  let totalValidRatio = 0;
  const colProfiles = columns.map((col) => {
    let nulls = 0;
    let numCount = 0;
    let dateCount = 0;
    const distinct = new Set();
    const numbers = [];
    let minNum = Infinity;
    let maxNum = -Infinity;
    let minTxt = null;
    let maxTxt = null;
    let totalTextLength = 0;

    for (const r of rows) {
      const v = r[col];
      if (v === null || v === undefined || String(v).trim() === "") {
        nulls++;
        continue;
      }
      const s = String(v);
      distinct.add(s);
      const n = parseNumeric(v);
      if (n !== null) {
        numCount++;
        numbers.push(n);
        if (n < minNum) minNum = n;
        if (n > maxNum) maxNum = n;
      }
      if ((/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(s) || /^\d{2}\/\d{2}\/\d{4}$/.test(s)) && Number.isFinite(Date.parse(s))) dateCount++;
      totalTextLength += s.length;
      if (minTxt === null || s < minTxt) minTxt = s;
      if (maxTxt === null || s > maxTxt) maxTxt = s;
    }

    const nonNull = rowCount - nulls;
    const numRatio = nonNull > 0 ? numCount / nonNull : 0;
    const dateRatio = nonNull > 0 ? dateCount / nonNull : 0;
    let type = "string";
    let parseOk = 1;
    if (nonNull > 0 && numRatio >= 0.8) {
      type = "number";
      parseOk = numRatio;
    } else if (nonNull > 0 && dateRatio >= 0.8) {
      type = "date";
      parseOk = dateRatio;
    }

    const distinctRatio = nonNull ? distinct.size / nonNull : 0;
    const columnName = col.toLowerCase();
    const geoType = /(^|_)(lat|latitude|lon|lng|longitude)(_|$)/.test(columnName) ? "coordinate"
      : /country|city|state|province|postal|postcode|zipcode|zip_code/.test(columnName) ? "place" : null;
    const isIdentifier = /(^id$|_id$|uuid|guid|(^|_)key$)/i.test(col)
      || (nonNull >= 20 && distinctRatio >= 0.9);
    const averageTextLength = nonNull ? totalTextLength / nonNull : 0;
    let semanticType = "categorical";
    let subtype = "nominal";
    if (geoType) {
      semanticType = "geospatial";
      subtype = geoType;
    } else if (isIdentifier) {
      semanticType = "identifier";
      subtype = distinctRatio >= 0.9 ? "high-cardinality-key" : "key";
    } else if (type === "date") {
      semanticType = "temporal";
      subtype = "datetime";
    } else if (type === "number") {
      semanticType = "numerical";
      subtype = numbers.every(Number.isInteger) ? "discrete" : "continuous";
      if (distinct.size <= 2 && numbers.length > 0 && numbers.every((value) => value === 0 || value === 1)) {
        semanticType = "categorical";
        subtype = "binary";
      }
    } else if ((type === "string" && /(^|_)(text|content|message|body|description|comment|notes?|log|review|summary|transcript)$/i.test(col))
      || averageTextLength > 80 || (distinctRatio > 0.8 && averageTextLength > 30)) {
      semanticType = "text";
      subtype = "free-text";
    } else if (distinct.size <= 2) {
      subtype = "binary";
    } else if (/priority|rating|rank|grade|level|severity/.test(columnName)) {
      subtype = "ordinal";
    }

    const override = typeOverrides[col];
    const overrideTypes = new Set(["numerical", "categorical", "temporal", "identifier", "text", "geospatial"]);
    if (overrideTypes.has(override)) {
      semanticType = override;
      subtype = override === "numerical" ? (numbers.every(Number.isInteger) ? "discrete" : "continuous")
        : override === "categorical" ? (distinct.size <= 2 ? "binary" : "nominal")
          : override === "temporal" ? "datetime"
            : override === "identifier" ? "high-cardinality-key"
              : override === "geospatial" ? "place" : "free-text";
      if (override === "numerical") type = "number";
      if (override === "temporal") type = "date";
      if (["categorical", "identifier", "text", "geospatial"].includes(override)) type = "string";
    }

    const mean = numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null;
    const standardDeviation = numbers.length > 1
      ? Math.sqrt(numbers.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / numbers.length)
      : 0;
    const sortedNumbers = [...numbers].sort((a, b) => a - b);
    const quantile = (ratio) => sortedNumbers.length ? sortedNumbers[Math.floor((sortedNumbers.length - 1) * ratio)] : null;
    const q1 = type === "number" ? quantile(0.25) : null;
    const q3 = type === "number" ? quantile(0.75) : null;
    const iqr = q1 === null || q3 === null ? null : q3 - q1;
    const lowerFence = iqr === null ? null : q1 - 1.5 * iqr;
    const upperFence = iqr === null ? null : q3 + 1.5 * iqr;
    let outlierCount = 0;
    const outlierExamples = [];
    if (type === "number" && numbers.length >= 8) {
      for (let index = 0; index < rows.length; index++) {
        const n = parseNumeric(rows[index][col]);
        if (n !== null && (n < lowerFence || n > upperFence)) {
          outlierCount++;
          if (outlierExamples.length < 10) outlierExamples.push({ row: index + 1, value: Math.round(n * 100) / 100, direction: n > upperFence ? "high" : "low" });
        }
      }
    }
    const zScoreOutliers = standardDeviation > 0 ? numbers.filter((value) => Math.abs((value - mean) / standardDeviation) > 3).length : 0;
    const nullPct = rowCount > 0 ? Math.round((nulls / rowCount) * 1000) / 10 : 0;
    totalNullRatio += rowCount > 0 ? nulls / rowCount : 0;
    totalValidRatio += parseOk;

    return {
      name: col,
      type,
      semantic_type: semanticType,
      subtype,
      aggregation_excluded: semanticType === "identifier",
      type_override: overrideTypes.has(override),
      null_count: nulls,
      null_pct: nullPct,
      distinct_count: distinct.size,
      parse_ok_pct: Math.round(parseOk * 1000) / 10,
      min: type === "number" && Number.isFinite(minNum) ? Math.round(minNum * 100) / 100 : minTxt,
      max: type === "number" && Number.isFinite(maxNum) ? Math.round(maxNum * 100) / 100 : maxTxt,
      mean: mean === null ? null : Math.round(mean * 100) / 100,
      median: type === "number" ? quantile(0.5) : null,
      iqr: iqr === null ? null : Math.round(iqr * 100) / 100,
      standard_deviation: standardDeviation ? Math.round(standardDeviation * 100) / 100 : 0,
      outlier_count: outlierCount,
      outlier_examples: outlierExamples,
      z_score_outlier_count: zScoreOutliers,
      schema_anomaly: nonNull > 0 && parseOk < 1,
    };
  });

  const seen = new Set();
  let duplicates = 0;
  for (const r of rows) {
    const key = columns.map((c) => String(r[c] ?? "")).join("\x1f");
    if (seen.has(key)) duplicates++;
    else seen.add(key);
  }

  const completeness = columns.length ? Math.round((1 - totalNullRatio / columns.length) * 1000) / 10 : 100;
  const validity = columns.length ? Math.round((totalValidRatio / columns.length) * 1000) / 10 : 100;
  const uniqueness = rowCount ? Math.round(Math.max(0, 100 - (duplicates / rowCount) * 200) * 10) / 10 : 100;
  const overall = Math.round((completeness * 0.4 + validity * 0.35 + uniqueness * 0.25) * 10) / 10;
  const temporalColumns = colProfiles.filter((column) => column.semantic_type === "temporal");
  const eventColumn = columns.some((column) => /event|action|message|log|event_type/i.test(column));
  const textColumns = colProfiles.filter((column) => column.semantic_type === "text");
  const hasTextCorpusField = columns.some((column) => /(^|_)(text|content|message|body|description|comment|notes?|review|transcript)$/i.test(column));
  const hasMeasureColumns = colProfiles.some((column) => column.semantic_type === "numerical" && !/^(word_count|line_number|page)$/i.test(column.name));
  const hasMultipleCategories = colProfiles.some((column) => column.semantic_type === "categorical"
    && column.distinct_count > 2 && !/^source_format$/i.test(column.name));
  const archetype = eventColumn && temporalColumns.length ? "Event / Log Stream"
    : textColumns.length && hasTextCorpusField && !temporalColumns.length && !hasMeasureColumns && !hasMultipleCategories ? "Unstructured Text Corpus"
      : temporalColumns.length ? "Time-Series / Temporal"
        : "Cross-Sectional / Tabular";
  const recommendations = [];
  const numericColumns = colProfiles.filter((column) => column.semantic_type === "numerical");
  const categoricalColumns = colProfiles.filter((column) => column.semantic_type === "categorical");
  if (numericColumns.length) recommendations.push("distribution-histogram", "box-plot");
  if (numericColumns.length > 1) recommendations.push("scatter-plot", "correlation-heatmap", "regression-trendline");
  if (numericColumns.length && categoricalColumns.length) recommendations.push("grouped-bar", "pareto", "cohort-summary", "anova-summary");
  if (temporalColumns.length && numericColumns.length) recommendations.push("time-series-line", "time-series-area", "rolling-average", "period-growth", "anomaly-markers");
  if (textColumns.length) recommendations.push("word-frequency", "ngrams", "tf-idf-keyphrases", "sentiment-distribution");
  if (duplicates) recommendations.push("deduplicate");

  return {
    row_count: rowCount,
    column_count: columns.length,
    duplicate_rows: duplicates,
    archetype,
    schema_anomaly_count: colProfiles.filter((column) => column.schema_anomaly).length,
    recommendations: [...new Set(recommendations)],
    quality_score: { overall, completeness, validity, uniqueness },
    columns: colProfiles,
  };
}

export function detectOutliers(rows, columnName) {
  const nums = rows.map((r) => parseNumeric(r[columnName])).filter((n) => n !== null);
  if (nums.length < 8) return { column: columnName, count: 0, median: null, upper_fence: null, items: [] };
  const sorted = [...nums].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const q1 = sorted[Math.floor(sorted.length * 0.25)];
  const q3 = sorted[Math.floor(sorted.length * 0.75)];
  const iqr = q3 - q1;
  const upperFence = q3 + 1.5 * iqr;
  const lowerFence = q1 - 1.5 * iqr;
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const n = parseNumeric(rows[i][columnName]);
    if (n !== null && (n > upperFence || n < lowerFence)) {
      items.push({ row: i + 1, value: Math.round(n * 100) / 100, direction: n > upperFence ? "high" : "low" });
    }
  }
  return {
    column: columnName,
    count: items.length,
    median: Math.round(median * 100) / 100,
    upper_fence: Math.round(upperFence * 100) / 100,
    items: items.slice(0, 10),
  };
}

export function combineDatasets(left, right, mode, leftKey, rightKey) {
  if (mode === "union") {
    const outCols = [...new Set([...left.columns, ...right.columns])];
    if (left.rows.length + right.rows.length > 25_000) throw { status: 413, code: "COMBINE_ROW_LIMIT", message: "Combined datasets are limited to 25,000 rows." };
    const outRows = [...left.rows, ...right.rows].map((r) => {
      const obj = Object.create(null);
      for (const c of outCols) obj[c] = r[c] ?? null;
      return obj;
    });
    return { columns: outCols, rows: outRows };
  }
  if (mode !== "inner" && mode !== "left") {
    throw { status: 400, code: "INVALID_COMBINE_MODE", message: "Mode must be inner, left, or union." };
  }
  if (!left.columns.includes(leftKey) || !right.columns.includes(rightKey)) {
    throw { status: 400, code: "INVALID_JOIN_KEY", message: "Join keys must exist in their respective datasets." };
  }
  const rIndex = new Map();
  for (const r of right.rows) {
    const k = String(r[rightKey] ?? "").trim().toLowerCase();
    if (!k) continue;
    if (!rIndex.has(k)) rIndex.set(k, []);
    rIndex.get(k).push(r);
  }
  const rightSrc = right.columns.filter((c) => c !== rightKey);
  const usedColumns = new Set(left.columns);
  const rightOut = rightSrc.map((column) => {
    let name = column;
    while (usedColumns.has(name)) name = `right_${name}`;
    usedColumns.add(name);
    return name;
  });
  const outCols = [...left.columns, ...rightOut];
  const outRows = [];
  for (const lr of left.rows) {
    const k = String(lr[leftKey] ?? "").trim().toLowerCase();
    const matches = rIndex.get(k) ?? (mode === "left" ? [null] : []);
    for (const rr of matches) {
      if (outRows.length === 25_000) throw { status: 413, code: "COMBINE_ROW_LIMIT", message: "Combined datasets are limited to 25,000 rows." };
      const merged = Object.assign(Object.create(null), lr);
      for (let i = 0; i < rightSrc.length; i++) merged[rightOut[i]] = rr?.[rightSrc[i]] ?? null;
      outRows.push(merged);
    }
  }
  return { columns: outCols, rows: outRows };
}
