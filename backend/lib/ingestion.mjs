import { createRequire } from "node:module";

import { createReadStream, createWriteStream } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import * as XLSX from "@e965/xlsx";
import { tableFromIPC } from "apache-arrow";
import Busboy from "busboy";
import { XMLParser } from "fast-xml-parser";
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import YAML from "yaml";
import yauzl from "yauzl";

import { parseCsv } from "./analytics.mjs";

const require = createRequire(import.meta.url);
const initSqlJs = require("sql.js");
const MAX_ROWS = 300_000;
const MAX_COLUMNS = 1000;
const MAX_ARCHIVE_FILES = 25;
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ARCHIVE_RATIO = 100;
const TEXT_EXTENSIONS = new Set([".csv", ".tsv", ".json", ".jsonl", ".ndjson", ".xml", ".yaml", ".yml", ".txt", ".log", ".md"]);
const SUPPORTED_EXTENSIONS = new Set([
  ...TEXT_EXTENSIONS, ".xlsx", ".xls", ".ods", ".parquet", ".feather", ".sqlite", ".db", ".pdf", ".zip",
]);
const MIME_TYPES = {
  ".csv": new Set(["text/csv", "application/csv", "text/plain", "application/octet-stream"]),
  ".tsv": new Set(["text/tab-separated-values", "text/plain", "application/octet-stream"]),
  ".json": new Set(["application/json", "text/json", "text/plain", "application/octet-stream"]),
  ".jsonl": new Set(["application/json", "application/x-ndjson", "text/plain", "application/octet-stream"]),
  ".ndjson": new Set(["application/x-ndjson", "application/json", "text/plain", "application/octet-stream"]),
  ".xml": new Set(["application/xml", "text/xml", "text/plain", "application/octet-stream"]),
  ".yaml": new Set(["application/yaml", "application/x-yaml", "text/yaml", "text/plain", "application/octet-stream"]),
  ".yml": new Set(["application/yaml", "application/x-yaml", "text/yaml", "text/plain", "application/octet-stream"]),
  ".txt": new Set(["text/plain", "application/octet-stream"]),
  ".log": new Set(["text/plain", "application/octet-stream"]),
  ".md": new Set(["text/markdown", "text/plain", "application/octet-stream"]),
  ".xlsx": new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"]),
  ".xls": new Set(["application/vnd.ms-excel", "application/octet-stream"]),
  ".ods": new Set(["application/vnd.oasis.opendocument.spreadsheet", "application/octet-stream"]),
  ".parquet": new Set(["application/vnd.apache.parquet", "application/octet-stream"]),
  ".feather": new Set(["application/vnd.apache.arrow.file", "application/octet-stream"]),
  ".sqlite": new Set(["application/vnd.sqlite3", "application/x-sqlite3", "application/octet-stream"]),
  ".db": new Set(["application/vnd.sqlite3", "application/x-sqlite3", "application/octet-stream"]),
  ".pdf": new Set(["application/pdf", "application/octet-stream"]),
  ".zip": new Set(["application/zip", "application/x-zip-compressed", "application/octet-stream"]),
};

function fail(status, code, message) {
  throw { status, code, message };
}

function decodeText(buffer) {
  if (buffer.includes(0)) fail(400, "INVALID_TEXT_ENCODING", "Text uploads cannot contain binary null bytes.");
  let decoded;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    decoded = new TextDecoder("windows-1252").decode(buffer);
  }
  return decoded.replace(/^\uFEFF/, "");
}

function flattenRows(value) {
  const records = Array.isArray(value) ? value : [value];
  return records.map((record) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) return { value: record };
    const row = Object.create(null);
    const visit = (item, prefix) => {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        for (const [key, nested] of Object.entries(item)) visit(nested, prefix ? `${prefix}.${key}` : key);
      } else {
        row[prefix] = Array.isArray(item) ? JSON.stringify(item) : item;
      }
    };
    for (const [key, item] of Object.entries(record)) visit(item, key);
    return row;
  });
}

function structuredTables(value, baseName) {
  let tableName = baseName;
  let records = Array.isArray(value) ? value : [value];
  if (!Array.isArray(value) && value && typeof value === "object") {
    const rootEntry = Object.entries(value).find(([name]) => /^(records?|rows?|items?|data)$/i.test(name));
    if (rootEntry) {
      tableName = rootEntry[0];
      const payload = rootEntry[1];
      if (Array.isArray(payload)) records = payload;
      else if (payload && typeof payload === "object") {
        const nestedRecord = Object.entries(payload).find(([name]) => /^(record|row|item)$/i.test(name));
        records = nestedRecord ? (Array.isArray(nestedRecord[1]) ? nestedRecord[1] : [nestedRecord[1]]) : [payload];
      }
    }
  }
  if (records.length > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
  const childTables = new Map();
  const flattenRecord = (record, parentIndex, prefix = "") => {
    const row = Object.create(null);
    const visit = (item, key) => {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        for (const [nestedKey, nestedValue] of Object.entries(item)) visit(nestedValue, key ? `${key}.${nestedKey}` : nestedKey);
      } else if (Array.isArray(item) && item.some((entry) => entry && typeof entry === "object" && !Array.isArray(entry))) {
        const childName = `${tableName}_${key.replace(/\./g, "_")}`;
        if (!childTables.has(childName)) childTables.set(childName, []);
        item.filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry)).forEach((entry, childIndex) => {
          const childRow = Object.assign(Object.create(null), { parent_row: parentIndex + 1 }, flattenRecord(entry, childIndex));
          childTables.get(childName).push(childRow);
        });
        row[key] = JSON.stringify(item);
      } else {
        row[key] = Array.isArray(item) ? JSON.stringify(item) : item;
      }
    };
    if (!record || typeof record !== "object" || Array.isArray(record)) return { value: record };
    for (const [key, item] of Object.entries(record)) visit(item, prefix ? `${prefix}.${key}` : key);
    return row;
  };
  const rows = records.map((record, index) => flattenRecord(record, index));
  const main = { tableName, ...asTable(rows) };
  const children = [...childTables.entries()].map(([name, childRows]) => ({ tableName: name, ...asTable(childRows) }));
  return [main, ...children];
}

function textRows(text, format) {
  const rows = [];
  let start = 0;
  for (let cursor = 0; cursor <= text.length; cursor++) {
    if (cursor !== text.length && text[cursor] !== "\n") continue;
    const line = text.slice(start, cursor).replace(/\r$/, "");
    start = cursor + 1;
    if (!line.trim()) continue;
    if (rows.length >= MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
    rows.push({
      line_number: rows.length + 1,
      text: line,
      word_count: (line.match(/\b[\p{L}\p{N}_'-]+\b/gu) ?? []).length,
      source_format: format,
    });
  }
  return rows;
}

function assertTable(columns, rows) {
  if (!columns.length || columns.length > MAX_COLUMNS) {
    fail(400, "INVALID_DATASET_COLUMNS", `Uploads need 1 to ${MAX_COLUMNS} columns.`);
  }
  if (rows.length > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
  const normalizedColumns = normalizeHeaders(columns);
  const normalizedRows = rows.map((row) => {
    const result = Object.create(null);
    columns.forEach((column, index) => {
      result[normalizedColumns[index]] = row[column] ?? null;
    });
    return result;
  });
  return { columns: normalizedColumns, rows: normalizedRows };
}

function normalizeHeaders(headers) {
  const used = new Set();
  return headers.map((header, index) => {
    const normalized = String(header ?? "").trim().split(".").map((part) => {
      const snake = part.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
      return snake || `column_${index + 1}`;
    }).join(".");
    let unique = normalized;
    let suffix = 2;
    while (used.has(unique)) unique = `${normalized}_${suffix++}`;
    used.add(unique);
    return unique;
  });
}

async function detectTextEncoding(filePath) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of createReadStream(filePath)) {
      if (chunk.includes(0)) fail(400, "INVALID_TEXT_ENCODING", "Text uploads cannot contain binary null bytes.");
      decoder.decode(chunk, { stream: true });
    }
    decoder.decode();
    return "utf-8";
  } catch (error) {
    if (typeof error?.status === "number") throw error;
    return "windows-1252";
  }
}

async function* decodedChunks(filePath, encoding) {
  const decoder = new TextDecoder(encoding);
  for await (const chunk of createReadStream(filePath)) {
    if (chunk.includes(0)) fail(400, "INVALID_TEXT_ENCODING", "Text uploads cannot contain binary null bytes.");
    const text = decoder.decode(chunk, { stream: true });
    if (text) yield text;
  }
  const final = decoder.decode();
  if (final) yield final;
}

async function* fileLines(filePath, encoding) {
  let pending = "";
  let first = true;
  for await (let chunk of decodedChunks(filePath, encoding)) {
    if (first) {
      chunk = chunk.replace(/^\uFEFF/, "");
      first = false;
    }
    pending += chunk;
    let newline;
    while ((newline = pending.indexOf("\n")) !== -1) {
      yield pending.slice(0, newline).replace(/\r$/, "");
      pending = pending.slice(newline + 1);
    }
  }
  if (pending) yield pending.replace(/\r$/, "");
}

async function parseDelimitedFile(filePath, delimiter) {
  const encoding = await detectTextEncoding(filePath);
  let columns = null;
  const rows = [];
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
      if (!columns) {
        if (record.length > MAX_COLUMNS) fail(400, "INVALID_DATASET_COLUMNS", `Uploads can contain at most ${MAX_COLUMNS} columns.`);
        columns = normalizeHeaders(record);
      } else {
        if (record.length > columns.length) {
          fail(400, "INVALID_CSV_ROW", "A delimited row has more fields than the header. Check the row and separator.");
        }
        if (rows.length >= MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
        const row = Object.create(null);
        columns.forEach((column, index) => {
          const value = record[index] ?? "";
          row[column] = value === "" ? null : value;
        });
        rows.push(row);
      }
    }
    record = [];
    touched = false;
  };
  const consume = (text) => {
    for (let index = 0; index < text.length; index++) {
      const character = text[index];
      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          field += '"';
          index++;
        } else if (character === '"') {
          quoted = false;
          closedQuote = true;
        } else {
          field += character;
        }
        touched = true;
        continue;
      }
      if (closedQuote && character !== delimiter && character !== "\r" && character !== "\n" && character !== " " && character !== "\t") {
        fail(400, "INVALID_CSV", "Unexpected characters after a quoted delimited field.");
      }
      if (character === '"') {
        if (field.length !== 0 || closedQuote) fail(400, "INVALID_CSV", "Quotes must wrap a complete delimited field.");
        quoted = true;
        touched = true;
      } else if (character === delimiter) {
        endField();
        touched = true;
      } else if (character === "\r" || character === "\n") {
        endRecord();
        if (character === "\r" && text[index + 1] === "\n") index++;
      } else if (!closedQuote) {
        field += character;
        if (character !== " " && character !== "\t") touched = true;
      }
    }
  };

  let carry = "";
  for await (const chunk of decodedChunks(filePath, encoding)) {
    const text = carry + chunk;
    carry = text.slice(-1);
    consume(text.slice(0, -1));
  }
  if (carry) consume(carry);
  if (quoted) fail(400, "INVALID_CSV", "Delimited upload contains an unclosed quoted field.");
  if (touched || record.length > 0 || field.length > 0 || closedQuote) endRecord();
  if (!columns) fail(400, "INVALID_CSV_HEADER", "Delimited uploads need a header row with at least one named column.");
  return assertTable(columns, rows);
}

async function parseJsonLinesFile(filePath, filename) {
  const encoding = await detectTextEncoding(filePath);
  const values = [];
  try {
    for await (const line of fileLines(filePath, encoding)) {
      if (!line.trim()) continue;
      if (values.length >= MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
      const value = JSON.parse(line);
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        fail(400, "INVALID_JSONL_SHAPE", "JSONL uploads must contain one object per non-empty line.");
      }
      values.push(value);
    }
  } catch (error) {
    if (typeof error?.status === "number") throw error;
    fail(400, "INVALID_JSONL", `Could not parse a JSON record in ${filename}. Check line-delimited JSON syntax.`);
  }
  if (!values.length) fail(400, "INVALID_JSONL_SHAPE", "JSONL uploads must contain at least one object record.");
  return values;
}

function asTable(inputRows) {
  const rows = flattenRows(inputRows);
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return assertTable(columns, rows);
}

function verifySignature(extension, bytes) {
  const starts = (ascii) => bytes.subarray(0, Buffer.byteLength(ascii)).equals(Buffer.from(ascii));
  const hasZipMagic = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && [0x03, 0x05, 0x07].includes(bytes[2]) && [0x04, 0x06, 0x08].includes(bytes[3]);
  const hasOleMagic = bytes.subarray(0, 8).equals(Buffer.from("D0CF11E0A1B11AE1", "hex"));
  const end = bytes.subarray(Math.max(0, bytes.length - 6)).toString("ascii");
  const valid = extension === ".xlsx" || extension === ".ods" ? hasZipMagic
    : extension === ".xls" ? hasOleMagic
    : extension === ".parquet" ? starts("PAR1") && end.includes("PAR1")
    : extension === ".feather" ? starts("ARROW1") && end.includes("ARROW1")
    : extension === ".sqlite" || extension === ".db" ? starts("SQLite format 3\u0000")
    : extension === ".pdf" ? starts("%PDF-")
    : extension === ".zip" ? hasZipMagic
    : true;
  if (!valid) fail(400, "INVALID_FILE_SIGNATURE", "The file content does not match the selected file format.");
}

function validateMime(extension, mimeType = "") {
  const normalized = String(mimeType).split(";")[0].trim().toLowerCase();
  if (normalized && !MIME_TYPES[extension].has(normalized)) {
    fail(415, "INVALID_MIME_TYPE", "The declared file MIME type does not match its extension.");
  }
}

function sheetTables(buffer, selectedSheets) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellFormula: true, cellDates: true, WTF: true, bookVBA: false });
  const names = selectedSheets?.length ? selectedSheets : workbook.SheetNames;
  const unknown = names.filter((name) => !workbook.SheetNames.includes(name));
  if (unknown.length) fail(400, "INVALID_SHEET_SELECTION", `Unknown worksheet: ${unknown[0]}.`);
  return names.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: null, blankrows: true });
    if (data.length - 1 > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Worksheet '${sheetName}' exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
    const origin = XLSX.utils.decode_range(sheet["!ref"] ?? "A1").s;
    const rawHeader = (data.shift() ?? []).map((value) => String(value ?? "").trim());
    if (!rawHeader.some(Boolean)) fail(422, "EMPTY_WORKSHEET", `Worksheet '${sheetName}' has no usable header row.`);
    const header = normalizeHeaders(rawHeader);
    const rows = data.flatMap((cells, rowIndex) => {
      if (!cells.some((value) => value !== null && value !== undefined)) return [];
      const row = Object.create(null);
      header.forEach((column, index) => {
        const address = XLSX.utils.encode_cell({ r: origin.r + rowIndex + 1, c: origin.c + index });
        const cell = sheet[address];
        row[column] = cell?.f ? null : (cells[index] ?? null);
      });
      return [row];
    });
    return { name: sheetName, ...assertTable(header, rows) };
  });
}

function readZip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, decodeStrings: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(error);
      const files = [];
      let totalBytes = 0;
      zip.on("error", reject);
      zip.on("end", () => resolve(files));
      zip.on("entry", (entry) => {
        if (entry.fileName.endsWith("/")) return zip.readEntry();
        if (files.length >= MAX_ARCHIVE_FILES) {
          zip.close();
          return reject({ status: 413, code: "ARCHIVE_FILE_LIMIT", message: `ZIP archives can contain at most ${MAX_ARCHIVE_FILES} files.` });
        }
        const normalizedName = entry.fileName.replace(/\\/g, "/");
        if (normalizedName.startsWith("/") || normalizedName.split("/").includes("..")) {
          zip.close();
          return reject({ status: 400, code: "UNSAFE_ARCHIVE_PATH", message: "ZIP archives cannot contain paths outside the archive root." });
        }
        totalBytes += entry.uncompressedSize;
        if (totalBytes > MAX_ARCHIVE_BYTES || (entry.compressedSize > 0 && entry.uncompressedSize / entry.compressedSize > MAX_ARCHIVE_RATIO)) {
          zip.close();
          return reject({ status: 413, code: "ARCHIVE_EXPANSION_LIMIT", message: "ZIP archive exceeds the expanded size or compression-ratio limit." });
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return reject(streamError);
          const chunks = [];
          let size = 0;
          stream.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_ARCHIVE_BYTES) stream.destroy({ status: 413, code: "ARCHIVE_EXPANSION_LIMIT", message: "ZIP archive entry exceeds its size limit." });
            else chunks.push(chunk);
          });
          stream.on("error", reject);
          stream.on("end", () => {
            files.push({ name: normalizedName, bytes: Buffer.concat(chunks) });
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

function validateZipLimits(buffer, maxFiles = 500, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, decodeStrings: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(error);
      let fileCount = 0;
      let uncompressedBytes = 0;
      zip.on("error", reject);
      zip.on("end", resolve);
      zip.on("entry", (entry) => {
        if (!entry.fileName.endsWith("/")) {
          fileCount++;
          uncompressedBytes += entry.uncompressedSize;
          if (fileCount > maxFiles || uncompressedBytes > maxBytes
            || (entry.compressedSize > 0 && entry.uncompressedSize / entry.compressedSize > MAX_ARCHIVE_RATIO)) {
            zip.close();
            return reject({ status: 413, code: "WORKBOOK_EXPANSION_LIMIT", message: "Excel workbook exceeds safe archive limits." });
          }
        }
        zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

async function sqliteTables(buffer) {
  const SQL = await initSqlJs({ locateFile: (filename) => require.resolve(`sql.js/dist/${filename}`) });
  const db = new SQL.Database(new Uint8Array(buffer));
  try {
    const tableRows = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values ?? [];
    if (tableRows.length > 50) fail(413, "SQLITE_TABLE_LIMIT", "SQLite uploads can contain at most 50 tables.");
    return tableRows.map(([name]) => {
      const escapedName = String(name).replace(/"/g, '""');
      const result = db.exec(`SELECT * FROM "${escapedName}" LIMIT ${MAX_ROWS + 1}`)[0];
      if (!result) return { name, columns: [], rows: [] };
      if (result.values.length > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `SQLite table '${name}' exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
      return { name, ...assertTable(result.columns, result.values.slice(0, MAX_ROWS).map((values) => Object.fromEntries(result.columns.map((column, index) => [column, values[index] ?? null])))) };
    }).filter((table) => table.columns.length);
  } finally {
    db.close();
  }
}

async function pdfRows(buffer) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  if (doc.numPages > MAX_ROWS) {
    await doc.destroy();
    fail(413, "ROW_LIMIT_EXCEEDED", `PDF exceeds the ${MAX_ROWS.toLocaleString()} page limit.`);
  }
  const rows = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages && rows.length < MAX_ROWS; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items.map((item) => item.str ?? "").join(" ").trim();
    if (text) rows.push({ page: pageNumber, text, word_count: (text.match(/\b[\p{L}\p{N}_'-]+\b/gu) ?? []).length, source_format: "pdf", metadata_title: doc.metadata?.info?.Title ?? null });
  }
  await doc.destroy();
  return rows;
}

function normalizeValues(rows, columns) {
  return rows.map((row) => {
    const clean = Object.create(null);
    for (const column of columns) {
      const value = row[column];
      clean[column] = typeof value === "bigint" ? value.toString()
        : value instanceof Date ? value.toISOString()
        : Buffer.isBuffer(value) || value instanceof Uint8Array ? Buffer.from(value).toString("base64")
        : value && typeof value === "object" ? JSON.stringify(value)
        : value ?? null;
    }
    return clean;
  });
}

async function parseOne({ filename, bytes, mimeType = "", selectedSheets = [] }) {
  const safeName = filename.split(/[\\/]/).pop().trim();
  const extension = safeName.slice(safeName.lastIndexOf(".")).toLowerCase();
  if (!safeName || !SUPPORTED_EXTENSIONS.has(extension)) fail(415, "UNSUPPORTED_FILE_TYPE", "Supported formats: CSV, TSV, XLS/XLSX/ODS, Parquet, Feather, SQLite, JSON/JSONL/NDJSON, XML, YAML, text, PDF, and ZIP.");
  if (!bytes.length) fail(400, "INVALID_UPLOAD", "The uploaded file is empty.");
  validateMime(extension, mimeType);
  verifySignature(extension, bytes);

  if (extension === ".zip") {
    const archiveFiles = await readZip(bytes);
    const nested = [];
    for (const file of archiveFiles) {
      const nestedExt = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
      if (nestedExt === ".zip") fail(400, "NESTED_ARCHIVE_NOT_ALLOWED", "Nested ZIP archives are not supported.");
      if (!SUPPORTED_EXTENSIONS.has(nestedExt)) continue;
      nested.push(...await parseOne({ filename: file.name, bytes: file.bytes, mimeType: "" }));
    }
    if (!nested.length) fail(400, "EMPTY_ARCHIVE", "ZIP archive contains no supported tabular or text files.");
    return nested;
  }

  if (extension === ".xlsx" || extension === ".xls" || extension === ".ods") {
    if (extension === ".xlsx" || extension === ".ods") await validateZipLimits(bytes);
    return sheetTables(bytes, selectedSheets).map((table) => ({
      ...table,
      name: table.name ? `${safeName} · ${table.name}` : safeName,
      tableName: table.name ?? safeName.slice(0, -extension.length),
      format: extension.slice(1),
    }));
  }
  if (extension === ".sqlite" || extension === ".db") {
    const tables = await sqliteTables(bytes);
    if (!tables.length) fail(400, "SQLITE_NO_TABLES", "SQLite database contains no importable tables.");
    return tables.map((table) => ({ name: `${safeName} · ${table.name}`, tableName: table.name, format: "sqlite", ...table }));
  }
  if (extension === ".parquet") {
    const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "atlasiq-parquet-"));
    const filePath = join(dir, "upload.parquet");
    try {
      await writeFile(filePath, bytes, { flag: "wx" });
      const parquetFile = await asyncBufferFromFile(filePath);
      const metadata = await parquetMetadataAsync(parquetFile);
      if (Number(metadata.num_rows) > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Parquet data exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
      const rows = await parquetReadObjects({ file: parquetFile, rowStart: 0, rowEnd: MAX_ROWS });
      return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format: "parquet", ...asTable(normalizeValues(rows, [...new Set(rows.flatMap((row) => Object.keys(row)))])) }];
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  if (extension === ".feather") {
    const table = tableFromIPC(bytes);
    if (table.numRows > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Feather data exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
    const columns = table.schema.fields.map((field) => field.name);
    const rows = table.slice(0, MAX_ROWS).toArray().map((entry) => entry.toJSON());
    return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format: "feather", ...assertTable(columns, normalizeValues(rows, columns)) }];
  }
  if (extension === ".pdf") {
    const rows = await pdfRows(bytes);
    return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format: "pdf", ...asTable(rows) }];
  }

  const text = decodeText(bytes);
  let rows;
  let format = extension.slice(1);
  if (extension === ".csv" || extension === ".tsv") {
    const parsed = parseCsv(text, MAX_ROWS, extension === ".tsv" ? "\t" : ",");
    return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format, ...assertTable(parsed.columns, parsed.rows) }];
  }
  if (extension === ".json" || extension === ".jsonl" || extension === ".ndjson") {
    let values;
    try {
      if (extension === ".json") {
        values = JSON.parse(text);
      } else {
        values = [];
        let start = 0;
        for (let cursor = 0; cursor <= text.length; cursor++) {
          if (cursor !== text.length && text[cursor] !== "\n") continue;
          const line = text.slice(start, cursor).replace(/\r$/, "");
          start = cursor + 1;
          if (!line.trim()) continue;
          if (values.length >= MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
          values.push(JSON.parse(line));
        }
      }
    } catch (error) {
      if (typeof error?.status === "number") throw error;
      fail(400, extension === ".json" ? "INVALID_JSON_UPLOAD" : "INVALID_JSONL", "Upload contains invalid JSON.");
    }
    if (extension === ".json" && !Array.isArray(values)) values = [values];
    if (values.length > MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
    if (!Array.isArray(values) || values.some((value) => !value || typeof value !== "object")) {
      fail(400, extension === ".json" ? "INVALID_JSON_SHAPE" : "INVALID_JSONL_SHAPE", "JSON uploads must contain objects or arrays of objects.");
    }
    return structuredTables(values, safeName.slice(0, -extension.length)).map((table) => ({
      name: table.tableName === safeName.slice(0, -extension.length) ? safeName : `${safeName} · ${table.tableName}`,
      ...table,
      format,
    }));
  } else if (extension === ".yaml" || extension === ".yml") {
    try {
      return structuredTables(YAML.parse(text, { customTags: [] }), safeName.slice(0, -extension.length)).map((table) => ({
        name: table.tableName === safeName.slice(0, -extension.length) ? safeName : `${safeName} · ${table.tableName}`,
        ...table,
        format,
      }));
    } catch (error) {
      if (typeof error?.status === "number") throw error;
      fail(400, "INVALID_YAML", "YAML upload must contain valid YAML.");
    }
  } else if (extension === ".xml") {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail(400, "UNSAFE_XML_DECLARATION", "XML document type and entity declarations are not supported.");
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", parseTagValue: false, trimValues: true, processEntities: false });
    try {
      return structuredTables(parser.parse(text), safeName.slice(0, -extension.length)).map((table) => ({
        name: table.tableName === safeName.slice(0, -extension.length) ? safeName : `${safeName} · ${table.tableName}`,
        ...table,
        format,
      }));
    } catch (error) {
      if (typeof error?.status === "number") throw error;
      fail(400, "INVALID_XML", "XML upload must contain valid XML.");
    }
  } else {
    rows = textRows(text, format);
  }
  const table = asTable(rows);
  return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format, ...table }];
}

export async function parseUpload({ filename, bytes, mimeType = "", selectedSheets = [] }) {
  try {
    return await parseOne({ filename, bytes: Buffer.from(bytes), mimeType, selectedSheets });
  } catch (error) {
    if (typeof error?.status === "number") throw error;
    throw { status: 400, code: "INVALID_FILE_CONTENT", message: `Could not parse ${filename} as the declared file format.` };
  }
}

export async function parseUploadFile({ filename, filePath, mimeType = "", selectedSheets = [] }) {
  try {
    const safeName = String(filename ?? "").split(/[\\/]/).pop().trim();
    const extension = safeName.slice(safeName.lastIndexOf(".")).toLowerCase();
    if (!safeName || !SUPPORTED_EXTENSIONS.has(extension)) {
      fail(415, "UNSUPPORTED_FILE_TYPE", "Choose CSV, TSV, XLS/XLSX/ODS, Parquet, Feather, SQLite, JSON/JSONL/NDJSON, XML, YAML, text/log/Markdown, PDF, or ZIP.");
    }
    validateMime(extension, mimeType);
    if (extension === ".csv" || extension === ".tsv") {
      const table = await parseDelimitedFile(filePath, extension === ".tsv" ? "\t" : ",");
      return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format: extension.slice(1), ...table }];
    }
    if (extension === ".jsonl" || extension === ".ndjson") {
      const values = await parseJsonLinesFile(filePath, safeName);
      return structuredTables(values, safeName.slice(0, -extension.length)).map((table) => ({
        name: table.tableName === safeName.slice(0, -extension.length) ? safeName : `${safeName} · ${table.tableName}`,
        ...table,
        format: extension.slice(1),
      }));
    }
    if ([".txt", ".log", ".md"].includes(extension)) {
      const encoding = await detectTextEncoding(filePath);
      const rows = [];
      for await (const line of fileLines(filePath, encoding)) {
        if (!line.trim()) continue;
        if (rows.length >= MAX_ROWS) fail(413, "ROW_LIMIT_EXCEEDED", `Dataset exceeds the ${MAX_ROWS.toLocaleString()} row limit.`);
        rows.push({
          line_number: rows.length + 1,
          text: line,
          word_count: (line.match(/\b[\p{L}\p{N}_'-]+\b/gu) ?? []).length,
          source_format: extension.slice(1),
        });
      }
      if (!rows.length) fail(400, "INVALID_UPLOAD", "Text uploads must contain at least one non-empty line.");
      return [{ name: safeName, tableName: safeName.slice(0, -extension.length), format: extension.slice(1), ...asTable(rows) }];
    }
    const { readFile } = await import("node:fs/promises");
    const bytes = await readFile(filePath);
    return parseUpload({ filename: safeName, bytes, mimeType, selectedSheets });
  } catch (error) {
    if (typeof error?.status === "number") throw error;
    throw { status: 400, code: "INVALID_FILE_CONTENT", message: `Could not parse ${filename} as the declared file format.` };
  }
}

export async function cleanupMultipartUpload(directory) {
  if (!directory) return;
  const { rm } = await import("node:fs/promises");
  await rm(directory, { recursive: true, force: true });
}

export function readMultipartUpload(req, maxBytes, { spoolToDisk = false, maxRequestBytes = maxBytes } = {}) {
  return new Promise((resolve, reject) => {
    const tempDirectory = spoolToDisk ? mkdtempSync(join(tmpdir(), "atlasiq-upload-")) : null;
    let parser;
    try {
      parser = Busboy({ headers: req.headers, limits: { fileSize: maxBytes, fields: 10, fieldSize: 64 * 1024 } });
    } catch {
      if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
      reject({ status: 400, code: "INVALID_MULTIPART", message: "Upload must use a valid multipart/form-data request." });
      return;
    }
    const files = [];
    const pendingFiles = [];
    const writers = [];
    const fields = Object.create(null);
    let requestBytes = 0;
    let requestTooLarge = false;
    let fileTooLarge = false;
    let multipartError;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on("data", (chunk) => {
      requestBytes += chunk.length;
      if (!requestTooLarge && requestBytes > maxRequestBytes) {
        requestTooLarge = true;
        files.length = 0;
        writers.forEach((writer) => writer.destroy());
      }
    });
    req.once("aborted", () => {
      files.length = 0;
      writers.forEach((writer) => writer.destroy());
      if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
      fail({ status: 400, code: "UPLOAD_ABORTED", message: "Upload was interrupted before it completed. Retry the upload." });
      parser.destroy();
    });
    parser.on("file", (field, stream, info) => {
      const chunks = [];
      let fileBytes = 0;
      const filePath = tempDirectory ? join(tempDirectory, `file-${pendingFiles.length}-${randomUUID()}`) : null;
      const writer = filePath ? createWriteStream(filePath, { flags: "wx" }) : null;
      if (writer) {
        writers.push(writer);
        writer.on("error", () => {
          if (requestTooLarge || fileTooLarge) return;
          multipartError = { status: 400, code: "UPLOAD_IO_FAILED", message: "Could not safely stage the uploaded file. Retry the upload." };
        });
      }
      stream.on("data", (chunk) => {
        if (requestTooLarge || fileTooLarge) return;
        fileBytes += chunk.length;
        if (writer) return;
        chunks.push(chunk);
      });
      stream.on("error", (error) => {
        multipartError = typeof error?.status === "number"
          ? error
          : { status: 400, code: "INVALID_MULTIPART", message: "Upload request could not be parsed." };
      });
      stream.on("limit", () => {
        fileTooLarge = true;
        chunks.length = 0;
        files.length = 0;
        writers.forEach((entry) => entry.destroy());
      });
      stream.on("end", () => {
        if (requestTooLarge || fileTooLarge || stream.truncated) return;
        const file = { filename: info.filename, mimeType: info.mimeType };
        if (writer) {
          pendingFiles.push(finished(writer).then(() => ({ ...file, path: filePath, size: fileBytes })));
        } else files.push({ ...file, bytes: Buffer.concat(chunks), size: fileBytes });
      });
      if (writer) stream.pipe(writer);
      else stream.pipe(new Writable({ write(_chunk, _encoding, callback) { callback(); } }));
    });
    parser.on("field", (name, value) => { fields[name] = value; });
    parser.on("error", (error) => {
      multipartError = typeof error?.status === "number"
        ? error
        : { status: 400, code: "INVALID_MULTIPART", message: "Upload request could not be parsed." };
    });
    parser.on("close", async () => {
      if (settled) return;
      if (multipartError) {
        if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
        fail(multipartError);
        return;
      }
      if (requestTooLarge) {
        if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
        fail({ status: 413, code: "PAYLOAD_TOO_LARGE", message: "Request body exceeds the upload limit." });
        return;
      }
      if (fileTooLarge) {
        if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
        fail({ status: 413, code: "UPLOAD_TOO_LARGE", message: `Each upload cannot exceed ${Math.ceil(maxBytes / (1024 * 1024))} MiB.` });
        return;
      }
      try {
        files.push(...await Promise.all(pendingFiles));
      } catch {
        if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
        fail({ status: 400, code: "UPLOAD_IO_FAILED", message: "Could not safely stage the uploaded file. Retry the upload." });
        return;
      }
      if (!files.length) {
        if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
        fail({ status: 400, code: "INVALID_UPLOAD", message: "At least one file is required." });
        return;
      }
      settled = true;
      resolve({ files, fields, tempDirectory });
    });
    req.on("aborted", () => {
      if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
      fail({ status: 400, code: "UPLOAD_ABORTED", message: "Upload request was interrupted." });
    });
    req.on("error", () => {
      if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
      fail({ status: 400, code: "UPLOAD_ABORTED", message: "Upload request was interrupted." });
    });
    req.pipe(parser);
  });
}

export function detectRelationships(datasets) {
  const relations = [];
  for (let i = 0; i < datasets.length; i++) {
    for (let j = i + 1; j < datasets.length; j++) {
      const left = datasets[i];
      const right = datasets[j];
      for (const leftColumn of left.columns) {
        for (const rightColumn of right.columns) {
          const normalized = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
          const a = normalized(leftColumn);
          const b = normalized(rightColumn);
          const matchingKey = a === b && /(^id$|_id$|id$)/i.test(leftColumn);
          if (!matchingKey) continue;
          const rightValues = new Set(right.rows.map((row) => String(row[rightColumn] ?? "").trim()).filter(Boolean));
          const leftValues = left.rows.map((row) => String(row[leftColumn] ?? "").trim()).filter(Boolean);
          const overlap = leftValues.filter((value) => rightValues.has(value)).length;
          if (!leftValues.length || !rightValues.size || !overlap) continue;
          relations.push({
            left_dataset_id: left.id,
            left_dataset_name: left.name,
            left_key: leftColumn,
            right_dataset_id: right.id,
            right_dataset_name: right.name,
            right_key: rightColumn,
            overlap_pct: Math.round(overlap / leftValues.length * 1000) / 10,
          });
        }
      }
    }
  }
  return relations;
}

export function isSupportedUploadExtension(filename) {
  return SUPPORTED_EXTENSIONS.has(filename.slice(filename.lastIndexOf(".")).toLowerCase());
}
