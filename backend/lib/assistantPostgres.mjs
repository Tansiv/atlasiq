import { currentAudit, sensitive, redact, recordQuery } from "./assistantSecurity.mjs";
import pg from "pg";
import { CONFIG } from "../config.mjs";

const ROW_LIMIT = 100;
const BLOCKED = new Set("insert update delete merge copy create alter drop truncate grant revoke comment vacuum analyze refresh reindex cluster call do execute prepare deallocate explain into lock share set reset show discard listen notify unlisten load begin commit rollback savepoint security operator collate uescape".split(" "));
const CALLS = new Set(("select from join using as in exists over filter where having and or not when then else on all any some distinct union intersect except values by between within " +
  "count sum avg min max stddev stddev_pop stddev_samp variance var_pop var_samp percentile_cont percentile_disc mode grouping rollup cube sets " +
  "row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value " +
  "abs round ceil ceiling floor power sqrt ln log lower upper trim btrim length substring replace date_trunc date_part extract nullif coalesce greatest least cast").split(" "));

export class AssistantError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

export function validateAssistantSql(raw, context) {
  const reject = () => { throw new AssistantError(422, "SQL_BLOCKED", "Use a single read-only SELECT or WITH query with supported PostgreSQL functions and no comments."); };
  if (typeof raw !== "string" || raw.length > 4000 || raw.includes("\0")) reject();
  const sql = raw.trim().replace(/;$/, "").trimEnd();
  // Tokenize quoted text separately so it cannot be mistaken for SQL syntax.
  const lexer = /\s+|'(?:[^'\\]|'')*'|"(?:[^"\\]|"")*"|[a-z_][a-z_0-9]*|\d+(?:\.\d+)?|[-+*/%=<>!~^|&(),.]/giy;
  const tokens = [];
  const positions = [];
  for (let index = 0; index < sql.length;) {
    lexer.lastIndex = index;
    const match = lexer.exec(sql);
    if (!match || sql.startsWith("--", index) || sql.startsWith("/*", index)) reject();
    const token = match[0];
    if (!/^\s/.test(token)) {
      positions.push(match.index);
      tokens.push(token.startsWith('"') ? token : token.toLowerCase());
    }
    index = lexer.lastIndex;
  }
  if (!["select", "with"].includes(tokens[0])) reject();
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    if (token === "(") depth++;
    if (token === ")" && --depth < 0) reject();
    if (BLOCKED.has(token) || token === "recursive" || /^"?pg_|^"?information_schema"?$/.test(token)) reject();
    if (tokens[index + 1] === "(" && /^[a-z_"]/.test(token)
      && (!CALLS.has(token) || tokens[index - 1] === ".")) reject();
  }
  if (depth !== 0) reject();
  if (!context) return sql;
  if (redact(sql) !== sql || sql.includes("[redacted]")) reject();
  // Replace each base relation with a projection of inspected, permitted columns.
  // Reject implicit joins and unsupported relation syntax instead of guessing scope.
  const identifier = (token) => token?.startsWith('"') ? token.slice(1, -1).replaceAll('""', '"') : token;
  const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
  const sources = new Set();
  const ctes = new Set();
  const edits = [];
  const clauses = new Set(["where", "group", "order", "limit", "having", "union", "except", "intersect", "window", "offset", "fetch", "join", "left", "right", "inner", "outer", "full", "cross", "on", "using"]);
  for (const [i, token] of tokens.entries()) {
    if (token === "(") depth++;
    if (token === ")") sources.delete(depth--);
    if (["where", "group", "order", "limit", "having", "union", "except", "intersect"].includes(token)) sources.delete(depth);
    if (token === "," && sources.has(depth)) reject();
    if (["table", "tablesample", "only", "recursive", "uescape"].includes(token)) reject();
    if (token === "with" || token === ",") {
      if (tokens[i + 2] === "as" && tokens[i + 3] === "(" && ["select", "with"].includes(tokens[i + 4])) ctes.add(tokens[i + 1]);
    }
    if (/^[a-z_"]/i.test(token) && sensitive(identifier(token))) reject();
    if (token !== "from" && token !== "join") continue;
    sources.add(depth);
    if (tokens[i + 1] === "(" && ["select", "with"].includes(tokens[i + 2])) continue;
    if (ctes.has(tokens[i + 1]) && tokens[i + 2] !== ".") continue;
    if (identifier(tokens[i + 1]) !== context.schema || tokens[i + 2] !== ".") reject();
    const table = context.tables.find((entry) => entry.name === identifier(tokens[i + 3]));
    if (!table?.columns.length || [".", "(", "*"].includes(tokens[i + 4])) reject();
    const next = tokens[i + 4];
    const alias = !next || clauses.has(next) || next === ")" ? " AS " + quote(table.name) : "";
    const columns = table.columns.map(({ name }) => quote(name)).join(", ");
    const relation = quote(context.schema) + "." + quote(table.name);
    edits.push({ table: table.name, start: positions[i + 1], end: positions[i + 3] + tokens[i + 3].length,
      text: "(SELECT " + columns + " FROM " + relation + ")" + alias });

  }
  if (!edits.length) reject();
  currentAudit()?.tablesAccessed.push(...edits.map((edit) => edit.table));
  const scoped = edits.reverse().reduce((query, edit) => query.slice(0, edit.start) + edit.text + query.slice(edit.end), sql);
  if (scoped.length > 32000) reject();
  return scoped;
}

let pool;
function readPool() {
  if (pool) return pool;
  pool = new pg.Pool({
    connectionString: CONFIG.ASSISTANT_DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 2500,
    query_timeout: 4000,
  });
  pool.on("error", () => console.error("Reporting database connection lost."));
  return pool;
}

async function readOnly(user, operation) {
  if (!user?.workspace_id || user.workspace_id !== CONFIG.ASSISTANT_WORKSPACE_ID || !["admin", "analyst"].includes(user.role)) {
    throw new AssistantError(403, "ASSISTANT_SCOPE", "Reporting access denied.");
  }
  const client = await readPool().connect();
  let failure;
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '2500ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '4500ms'");
    await client.query("SET LOCAL search_path = pg_catalog");
    await client.query("SET LOCAL standard_conforming_strings = on");
    return await operation(client);
  } finally {
    try {
      await client.query("ROLLBACK");
    } catch (error) {
      failure = error;
    } finally {
      client.release(failure);
    }
  }
}

export async function inspectAssistantSchema(user) {
  try {
    return await readOnly(user, async (client) => {
      const { rows } = await client.query(`
        SELECT c.relname AS name, CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint END AS estimate,
          a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'm')
          AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
        ORDER BY c.relname COLLATE "C", a.attnum
        LIMIT 1001`, [CONFIG.ASSISTANT_DATABASE_SCHEMA]);
      return rows.filter(({ name, column, type }) => !sensitive(name) && !sensitive(column)
        && [name, column, type].every((value) => redact(value) === value)
        && /^(?:text|character(?: varying)?|numeric|decimal|integer|smallint|bigint|real|double precision|boolean|date|timestamp|time|interval)(?:\(\d+(?:,\d+)?\))?(?: with(?:out)? time zone)?$/.test(type));
    });
  } catch {
    throw new AssistantError(503, "ASSISTANT_DB_UNAVAILABLE", "The reporting database could not be inspected. Check the reporting connection and grants.");
  }
}

export async function executeAssistantSql(raw, context, user) {
  recordQuery(raw);
  if (!context || context.schema !== CONFIG.ASSISTANT_DATABASE_SCHEMA) throw new AssistantError(403, "ASSISTANT_SCOPE", "Reporting access denied.");
  const sql = validateAssistantSql(raw, context);
  return readOnly(user, async (client) => {
    const { rows } = await client.query({
      text: `SELECT CASE WHEN octet_length(to_jsonb(result)::text) <= 4096 THEN to_jsonb(result) END AS data
             FROM (${sql}) AS result LIMIT ${ROW_LIMIT + 1}`,
      queryMode: "extended",
    });
    return {
      sql,
      rows: rows.slice(0, ROW_LIMIT).filter(({ data }) => data !== null).map(({ data }) => data),
      truncated: rows.length > ROW_LIMIT || rows.some(({ data }) => data === null),
      empty: rows.length === 0,
    };
  });
}
