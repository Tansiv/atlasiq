export function parseNumeric(val) {
  if (val === null || val === undefined || typeof val === "boolean") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const cleaned = String(val).trim().replace(/^[$\u20ac\u00a3\u09f3]\s*/, "").replace(/,/g, "");
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseCsvLine(line) {
  const cells = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

export function parseCsv(text, maxRows = 25000) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { columns: [], rows: [] };
  const columns = parseCsvLine(lines[0]).map((c) => c.trim());
  const rows = [];
  const cap = Math.min(lines.length - 1, maxRows);
  for (let i = 1; i <= cap; i++) {
    const vals = parseCsvLine(lines[i]);
    const obj = {};
    for (let j = 0; j < columns.length; j++) {
      const v = vals[j] ?? "";
      obj[columns[j]] = v === "" ? null : v;
    }
    rows.push(obj);
  }
  return { columns, rows };
}

export function profileRows(columns, rows) {
  const rowCount = rows.length;
  let totalNullRatio = 0;
  let totalValidRatio = 0;
  const colProfiles = columns.map((col) => {
    let nulls = 0;
    let numCount = 0;
    let dateCount = 0;
    const distinct = new Set();
    let minNum = Infinity;
    let maxNum = -Infinity;
    let minTxt = null;
    let maxTxt = null;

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
        if (n < minNum) minNum = n;
        if (n > maxNum) maxNum = n;
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{2}\/\d{2}\/\d{4}$/.test(s)) dateCount++;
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

    const nullPct = rowCount > 0 ? Math.round((nulls / rowCount) * 1000) / 10 : 0;
    totalNullRatio += rowCount > 0 ? nulls / rowCount : 0;
    totalValidRatio += parseOk;

    return {
      name: col,
      type,
      null_count: nulls,
      null_pct: nullPct,
      distinct_count: distinct.size,
      parse_ok_pct: Math.round(parseOk * 1000) / 10,
      min: type === "number" && Number.isFinite(minNum) ? Math.round(minNum * 100) / 100 : minTxt,
      max: type === "number" && Number.isFinite(maxNum) ? Math.round(maxNum * 100) / 100 : maxTxt,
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

  return {
    row_count: rowCount,
    column_count: columns.length,
    duplicate_rows: duplicates,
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
    const outRows = [...left.rows, ...right.rows].slice(0, 25000).map((r) => {
      const obj = {};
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
    if (k && !rIndex.has(k)) rIndex.set(k, r);
  }
  const rightSrc = right.columns.filter((c) => c !== rightKey);
  const rightOut = rightSrc.map((c) => (left.columns.includes(c) ? `right_${c}` : c));
  const outCols = [...left.columns, ...rightOut];
  const outRows = [];
  for (const lr of left.rows) {
    const k = String(lr[leftKey] ?? "").trim().toLowerCase();
    const rr = k ? rIndex.get(k) : null;
    if (!rr && mode === "inner") continue;
    const merged = { ...lr };
    for (let i = 0; i < rightSrc.length; i++) merged[rightOut[i]] = rr ? rr[rightSrc[i]] ?? null : null;
    outRows.push(merged);
    if (outRows.length >= 25000) break;
  }
  return { columns: outCols, rows: outRows };
}
