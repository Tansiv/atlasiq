import crypto from "node:crypto";
import { CONFIG } from "../config.mjs";
import { parseNumeric } from "./analytics.mjs";
import { sha256Hex } from "./security.mjs";

const FORBIDDEN_SQL_RE = /\b(DROP|DELETE|INSERT|UPDATE|ALTER|CREATE|TRUNCATE|ATTACH|DETACH|COPY|PRAGMA|EXEC|EXECUTE|GRANT|REVOKE|UNION)\b/i;

export function executeSafeSql(rawSql, datasetMap) {
  const start = performance.now();
  const sql = String(rawSql ?? "").trim();
  if (!sql) throw { status: 400, code: "EMPTY_SQL", message: "SQL query cannot be empty." };
  if (sql.length > 10_000) throw { status: 413, code: "SQL_TOO_LONG", message: "SQL queries are limited to 10,000 characters." };
  if (sql.includes(";") || sql.includes("--") || sql.includes("/*") || sql.includes("*/")) {
    throw { status: 400, code: "UNSAFE_SQL", message: "Multi-statement queries and SQL comments are blocked." };
  }
  if (FORBIDDEN_SQL_RE.test(sql)) {
    throw { status: 403, code: "DISALLOWED_SQL", message: "Only read-only SELECT queries are permitted." };
  }

  const m = sql.match(
    /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z0-9_.\-]+)(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i
  );
  if (!m) {
    throw {
      status: 400,
      code: "SQL_SYNTAX_UNSUPPORTED",
      message: "Supported: SELECT <cols|agg> FROM <dataset> [WHERE <cond>] [GROUP BY <cols>] [ORDER BY <col> ASC|DESC] [LIMIT N].",
    };
  }

  const [, selectPart, tableRaw, wherePart, groupPart, orderPart, limitRaw] = m;
  const dataset =
    datasetMap.get(tableRaw) ??
    [...datasetMap.values()].find(
      (d) => d.table_name.toLowerCase() === tableRaw.toLowerCase() || d.name.toLowerCase() === tableRaw.toLowerCase()
    );
  if (!dataset) {
    throw { status: 404, code: "DATASET_NOT_FOUND", message: `Unknown dataset table '${tableRaw}'.` };
  }

  const validCols = new Set(dataset.columns);
  let rows = dataset.rows;

  if (wherePart) {
    const predicates = wherePart.split(/\s+AND\s+/i).map((clause) => {
      const cm = clause.trim().match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=|!=|<>|>=|<=|>|<|LIKE)\s*(?:'([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?))$/i);
      if (!cm) throw { status: 400, code: "INVALID_WHERE", message: `Unsupported WHERE clause: '${clause.trim()}'.` };
      const [, col, opRaw, sq, dq, numLit] = cm;
      if (!validCols.has(col)) throw { status: 400, code: "UNKNOWN_COLUMN", message: `Unknown column '${col}' in WHERE.` };
      const op = opRaw.toUpperCase();
      const target = sq ?? dq ?? (numLit !== undefined ? Number(numLit) : "");
      return (row) => {
        const val = row[col];
        if (val === null || val === undefined) return false;
        if (op === "LIKE") {
          const pat = String(target).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
          return new RegExp(`^${pat}$`, "i").test(String(val));
        }
        const nv = parseNumeric(val);
        const nt = parseNumeric(target);
        if (op === "=") return nv !== null && nt !== null ? nv === nt : String(val).toLowerCase() === String(target).toLowerCase();
        if (op === "!=" || op === "<>") return nv !== null && nt !== null ? nv !== nt : String(val).toLowerCase() !== String(target).toLowerCase();
        if (nv !== null && nt !== null) {
          if (op === ">") return nv > nt;
          if (op === ">=") return nv >= nt;
          if (op === "<") return nv < nt;
          if (op === "<=") return nv <= nt;
        }
        const sv = String(val);
        const st = String(target);
        return op === ">" ? sv > st : op === ">=" ? sv >= st : op === "<" ? sv < st : op === "<=" ? sv <= st : false;
      };
    });
    rows = rows.filter((r) => predicates.every((fn) => fn(r)));
  }

  const selectTokens = selectPart.trim() === "*"
    ? dataset.columns.map((c) => ({ alias: c, col: c, agg: null }))
    : selectPart.split(",").map((tok) => {
        const t = tok.trim();
        const am = t.match(/^(COUNT|SUM|AVG|MIN|MAX)\(\s*(\*|[a-zA-Z_][a-zA-Z0-9_]*)\s*\)(?:\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/i);
        if (am) {
          const agg = am[1].toUpperCase();
          const col = am[2];
          if (col !== "*" && !validCols.has(col)) throw { status: 400, code: "UNKNOWN_COLUMN", message: `Unknown column '${col}' in ${agg}().` };
          return { alias: am[3] ?? `${agg.toLowerCase()}_${col === "*" ? "all" : col}`, col, agg };
        }
        const cm = t.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/i);
        if (!cm) throw { status: 400, code: "INVALID_SELECT", message: `Unsupported SELECT expression: '${t}'.` };
        if (!validCols.has(cm[1])) throw { status: 400, code: "UNKNOWN_COLUMN", message: `Unknown column '${cm[1]}' in SELECT.` };
        return { alias: cm[2] ?? cm[1], col: cm[1], agg: null };
      });

  const hasAgg = selectTokens.some((s) => s.agg !== null);
  if (selectTokens.length === 0 || new Set(selectTokens.map((token) => token.alias.toLowerCase())).size !== selectTokens.length) {
    throw { status: 400, code: "INVALID_SELECT", message: "SELECT fields must have unique output names." };
  }
  const groupCols = groupPart
    ? groupPart.split(",").map((g) => {
        const col = g.trim();
        if (!validCols.has(col)) throw { status: 400, code: "UNKNOWN_COLUMN", message: `Unknown column '${col}' in GROUP BY.` };
        return col;
      })
    : [];
  if ((hasAgg || groupCols.length > 0) && selectTokens.some((token) => token.agg === null && !groupCols.includes(token.col))) {
    throw { status: 400, code: "INVALID_GROUPING", message: "Selected columns without an aggregate must appear in GROUP BY." };
  }

  const computeAgg = (groupRows, expr) => {
    if (!expr.agg) return groupRows[0]?.[expr.col] ?? null;
    if (expr.agg === "COUNT") {
      return expr.col === "*"
        ? groupRows.length
        : groupRows.filter((r) => r[expr.col] !== null && r[expr.col] !== undefined && String(r[expr.col]) !== "").length;
    }
    const nums = groupRows.map((r) => parseNumeric(r[expr.col])).filter((n) => n !== null);
    if (nums.length === 0) return null;
    if (expr.agg === "SUM") return Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
    if (expr.agg === "AVG") return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
    if (expr.agg === "MIN") return Math.round(nums.reduce((min, value) => Math.min(min, value), Infinity) * 100) / 100;
    if (expr.agg === "MAX") return Math.round(nums.reduce((max, value) => Math.max(max, value), -Infinity) * 100) / 100;
    return null;
  };

  let output = [];
  if (hasAgg || groupCols.length > 0) {
    const groups = new Map();
    if (groupCols.length > 0) {
      for (const r of rows) {
        const key = JSON.stringify(groupCols.map((c) => r[c] ?? null));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
    } else {
      groups.set("__all__", rows);
    }
    for (const gRows of groups.values()) {
      const outRow = Object.create(null);
      for (const expr of selectTokens) outRow[expr.alias] = computeAgg(gRows, expr);
      output.push(outRow);
    }
  } else {
    output = rows.map((r) => {
      const outRow = Object.create(null);
      for (const expr of selectTokens) outRow[expr.alias] = r[expr.col] ?? null;
      return outRow;
    });
  }

  if (orderPart) {
    const om = orderPart.trim().match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?$/i);
    if (!om) throw { status: 400, code: "INVALID_ORDER_BY", message: "Unsupported ORDER BY clause." };
    const [, field, dirRaw] = om;
    if (!selectTokens.some((token) => token.alias === field)) {
      throw { status: 400, code: "UNKNOWN_ORDER_COLUMN", message: `Unknown output column '${field}' in ORDER BY.` };
    }
    const dir = (dirRaw ?? "ASC").toUpperCase() === "DESC" ? -1 : 1;
    output.sort((a, b) => {
      const av = a[field];
      const bv = b[field];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const an = parseNumeric(av);
      const bn = parseNumeric(bv);
      if (an !== null && bn !== null) return (an - bn) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }

  const limit = Math.min(Number(limitRaw ?? 100), CONFIG.MAX_SQL_LIMIT);
  const truncated = output.length > limit;
  output = output.slice(0, limit);
  const elapsedMs = Math.round((performance.now() - start) * 100) / 100;

  return {
    id: `vr_${crypto.randomUUID().slice(0, 12)}`,
    dataset_id: dataset.id,
    dataset_name: dataset.name,
    columns: selectTokens.map((s) => s.alias),
    rows: output,
    row_count: output.length,
    source_rows_scanned: dataset.rows.length,
    truncated,
    elapsed_ms: elapsedMs,
    query_hash: sha256Hex(JSON.stringify({ sql, dataset_id: dataset.id, rows: dataset.rows.length })),
    method: "readonly_sql_engine_v2",
    compiled_sql: sql,
  };
}
