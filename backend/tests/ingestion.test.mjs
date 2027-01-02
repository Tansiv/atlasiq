import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { once } from "node:events";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import * as XLSX from "@e965/xlsx";
import { tableFromArrays, tableToIPC } from "apache-arrow";
import { PDFDocument } from "pdfkit";
import { parquetWriteBuffer } from "hyparquet-writer";
import yazl from "yazl";

import { cleanupMultipartUpload, parseUpload, parseUploadFile, readMultipartUpload } from "../lib/ingestion.mjs";
import { profileRows } from "../lib/analytics.mjs";
import { generateRoleInsights } from "../lib/insights.mjs";

const require = createRequire(import.meta.url);
const initSqlJs = require("sql.js");
const utf8 = (text) => Buffer.from(text, "utf8");

async function makePdf() {
  const document = new PDFDocument({ autoFirstPage: false });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  document.addPage({ size: "LETTER" }).fontSize(12).text("Quarterly report revenue increased 18 percent.");
  document.end();
  await once(document, "end");
  return Buffer.concat(chunks);
}

async function makeZip() {
  const zip = new yazl.ZipFile();
  zip.addBuffer(utf8("id,total\n1,12\n"), "ledger.csv");
  zip.addBuffer(utf8('{"id":2,"total":18}\n'), "events.jsonl");
  const chunks = [];
  zip.outputStream.on("data", (chunk) => chunks.push(chunk));
  zip.end();
  await once(zip.outputStream, "end");
  return Buffer.concat(chunks);
}

async function makeZipEntry(name, content) {
  const zip = new yazl.ZipFile();
  zip.addBuffer(content, name);
  const chunks = [];
  zip.outputStream.on("data", (chunk) => chunks.push(chunk));
  zip.end();
  await once(zip.outputStream, "end");
  return Buffer.concat(chunks);
}

async function makePathTraversalZip() {
  const zip = await makeZipEntry("folder/aa/outside.csv", utf8("id\n1\n"));
  const safeName = Buffer.from("folder/aa/outside.csv");
  let offset = 0;
  while ((offset = zip.indexOf(safeName, offset)) >= 0) {
    zip.write("..", offset + Buffer.byteLength("folder/"), "ascii");
    offset += safeName.length;
  }
  return zip;
}

const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["order_id", "amount"], ["o-1", 42]]), "Orders");
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["customer_id", "city"], ["c-1", "Oslo"]]), "Customers");
const formulaSheet = XLSX.utils.aoa_to_sheet([["calculation"], [2]]);
formulaSheet.A2.f = "1+1";
XLSX.utils.book_append_sheet(workbook, formulaSheet, "Formula");
const xlsx = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
const ods = XLSX.write(workbook, { bookType: "ods", type: "buffer" });
const emptyWorkbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(emptyWorkbook, XLSX.utils.aoa_to_sheet([]), "Empty");
const emptyXlsx = XLSX.write(emptyWorkbook, { bookType: "xlsx", type: "buffer" });
const legacyWorkbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(legacyWorkbook, XLSX.utils.aoa_to_sheet([["name"], ["legacy"]]), "Sheet1");
const xls = XLSX.write(legacyWorkbook, { bookType: "biff8", type: "buffer" });
const arrowBytes = Buffer.from(tableToIPC(tableFromArrays({ id: [1, 2], value: [1.5, 2.5] }), "file"));
const parquetBytes = Buffer.from(parquetWriteBuffer({
  columnData: [{ name: "id", data: [1, 2], type: "INT32" }, { name: "label", data: ["a", "b"], type: "STRING" }],
}));
const SQL = await initSqlJs({ locateFile: (filename) => require.resolve(`sql.js/dist/${filename}`) });
const db = new SQL.Database();
db.run("CREATE TABLE accounts (account_id INTEGER, amount REAL); INSERT INTO accounts VALUES (1, 15.5), (2, 20.25)");
const sqliteBytes = Buffer.from(db.export());
db.close();

const fixtures = [
  ["sales.csv", utf8('user_id,amount,note\nu-1,12,"quoted, field"\n'), { row_count: 1 }],
  ["sales.tsv", utf8("id\tamount\n1\t12\n"), { row_count: 1 }],
  ["records.json", utf8('[{"id":1,"customer":{"name":"Ari","city":"Oslo"},"tags":["new","vip"]}]'), { columns: ["id", "customer.name", "customer.city", "tags"] }],
  ["records.jsonl", utf8('{"id":1,"message":"created"}\n{"id":2,"message":"updated"}\n'), { row_count: 2 }],
  ["records.xml", utf8("<records><record><id>1</id><customer><city>Oslo</city></customer></record></records>"), { columns: ["id", "customer.city"] }],
  ["records.yaml", utf8("records:\n  - id: 1\n    customer:\n      city: Oslo\n"), { columns: ["id", "customer.city"] }],
  ["notes.txt", utf8("First line\nSecond line"), { row_count: 2 }],
  ["events.log", utf8("started\nfinished"), { row_count: 2 }],
  ["readme.md", utf8("# Report\nA short summary."), { row_count: 2 }],
  ["workbook.xlsx", xlsx, { tables: 3 }],
  ["workbook.ods", ods, { tables: 3 }],
  ["legacy.xls", xls, { row_count: 1 }],
  ["metrics.parquet", parquetBytes, { row_count: 2 }],
  ["metrics.feather", arrowBytes, { row_count: 2 }],
  ["accounts.sqlite", sqliteBytes, { tables: 1 }],
  ["accounts.db", sqliteBytes, { tables: 1 }],
  ["report.pdf", await makePdf(), { row_count: 1 }],
  ["bundle.zip", await makeZip(), { tables: 2 }],
];

for (const [filename, bytes, expected] of fixtures) {
  const tables = await parseUpload({ filename, bytes });
  if (expected.tables) assert.equal(tables.length, expected.tables, filename);
  if (expected.row_count) assert.equal(tables[0].rows.length, expected.row_count, filename);
  if (expected.columns) assert.deepEqual(tables[0].columns, expected.columns, filename);
}

const selectedSheet = await parseUpload({ filename: "workbook.xlsx", bytes: xlsx, selectedSheets: ["Customers"] });
assert.equal(selectedSheet.length, 1);
assert.deepEqual(selectedSheet[0].columns, ["customer_id", "city"]);
const formulaWorkbook = await parseUpload({ filename: "formula.xlsx", bytes: xlsx, selectedSheets: ["Formula"] });
assert.equal(formulaWorkbook[0].rows[0].calculation, null);
await assert.rejects(
  parseUpload({ filename: "empty.xlsx", bytes: emptyXlsx }),
  (error) => error.code === "EMPTY_WORKSHEET" && error.status === 422,
);

const nestedTables = await parseUpload({
  filename: "nested.json",
  bytes: utf8('[{"id":7,"orders":[{"order_id":"o-1","total":25},{"order_id":"o-2","total":40}]}]'),
});
assert.equal(nestedTables.length, 2);
assert.deepEqual(nestedTables[1].columns, ["parent_row", "order_id", "total"]);
assert.equal(nestedTables[1].rows[0].parent_row, 1);
const latinText = await parseUpload({ filename: "legacy.txt", bytes: Buffer.from([0x63, 0x61, 0x66, 0xe9]) });
assert.equal(latinText[0].rows[0].text, "café");

await assert.rejects(
  parseUpload({ filename: "spoofed.xlsx", bytes: utf8("not a workbook") }),
  (error) => error.code === "INVALID_FILE_SIGNATURE",
);
await assert.rejects(
  parseUpload({ filename: "wrong.csv", bytes: utf8("id\n1\n"), mimeType: "application/pdf" }),
  (error) => error.code === "INVALID_MIME_TYPE" && error.status === 415,
);
await assert.rejects(
  parseUpload({ filename: "unknown.exe", bytes: utf8("binary") }),
  (error) => error.code === "UNSUPPORTED_FILE_TYPE" && error.status === 415,
);
await assert.rejects(
  parseUpload({ filename: "traversal.zip", bytes: await makePathTraversalZip() }),
  (error) => error.status === 400,
);
await assert.rejects(
  parseUpload({ filename: "expanded.zip", bytes: await makeZipEntry("expanded.csv", Buffer.alloc(100_000, 97)) }),
  (error) => error.code === "ARCHIVE_EXPANSION_LIMIT",
);
await assert.rejects(
  parseUpload({ filename: "large.csv", bytes: utf8(`id\n${"1\n".repeat(300_001)}`) }),
  (error) => error.code === "ROW_LIMIT_EXCEEDED",
);
await assert.rejects(
  parseUpload({
    filename: "wide.csv",
    bytes: utf8(`${Array.from({ length: 1001 }, (_, index) => `column_${index}`).join(",")}\n${Array(1001).fill("value").join(",")}\n`),
  }),
  (error) => error.code === "INVALID_DATASET_COLUMNS",
);

const boundary = "atlas-size-limit";
const multipartPart = (filename, contents) => Buffer.concat([
  utf8(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${filename}"\r\nContent-Type: text/csv\r\n\r\n`),
  contents,
  utf8("\r\n"),
]);
const assertMultipartRejected = async (body, maxBytes, code, maxRequestBytes = maxBytes) => {
  const request = new PassThrough();
  request.headers = { "content-type": `multipart/form-data; boundary=${boundary}` };
  const upload = assert.rejects(
    readMultipartUpload(request, maxBytes, { maxRequestBytes }),
    (error) => error.code === code && error.status === 413,
  );
  for (let offset = 0; offset < body.length; offset += 64 * 1024) {
    request.write(body.subarray(offset, offset + 64 * 1024));
    await new Promise((resolve) => setImmediate(resolve));
  }
  request.end();
  await upload;
};
const multipartEnd = utf8(`--${boundary}--\r\n`);
await assertMultipartRejected(Buffer.concat([
  multipartPart("too-large.csv", Buffer.alloc(1_000_001, 97)),
  multipartEnd,
]), 1_000_000, "UPLOAD_TOO_LARGE", 2_000_000);
await assertMultipartRejected(Buffer.concat([
  multipartPart("first.csv", Buffer.alloc(800_000, 97)),
  multipartPart("second.csv", Buffer.alloc(800_000, 97)),
  multipartEnd,
]), 1_000_000, "PAYLOAD_TOO_LARGE");
const manyFilesRequest = new PassThrough();
manyFilesRequest.headers = { "content-type": `multipart/form-data; boundary=${boundary}` };
const manyFilesBody = Buffer.concat([
  ...Array.from({ length: 30 }, (_, index) => multipartPart(`file-${index}.csv`, utf8(`id,value\n${index},${index}\n`))),
  multipartEnd,
]);
const manyFilesUpload = readMultipartUpload(manyFilesRequest, 1_000_000);
manyFilesRequest.end(manyFilesBody);
assert.equal((await manyFilesUpload).files.length, 30);

const stagedRequest = new PassThrough();
stagedRequest.headers = { "content-type": `multipart/form-data; boundary=${boundary}` };
stagedRequest.end(Buffer.concat([multipartPart("staged.csv", utf8("id,value\n1,42\n")), multipartEnd]));
const stagedUpload = await readMultipartUpload(stagedRequest, 1_000_000, { spoolToDisk: true, maxRequestBytes: 2_000_000 });
try {
  const parsedStaged = await parseUploadFile({
    filename: stagedUpload.files[0].filename,
    filePath: stagedUpload.files[0].path,
    mimeType: stagedUpload.files[0].mimeType,
  });
  assert.equal(parsedStaged[0].rows[0].value, "42");
} finally {
  await cleanupMultipartUpload(stagedUpload.tempDirectory);
}
await assert.rejects(access(stagedUpload.files[0].path));

const streamingDirectory = await mkdtemp(join(tmpdir(), "atlasiq-stream-test-"));
try {
  const csvPath = join(streamingDirectory, "duplicate-headers.csv");
  await writeFile(csvPath, `Order ID,Amount Value,amount value\n${Array.from({ length: 10_000 }, (_, index) => `${index},${index + 1},${index + 2}`).join("\n")}\n`);
  const streamedCsv = await parseUploadFile({ filename: "duplicate-headers.csv", filePath: csvPath, mimeType: "text/csv" });
  assert.deepEqual(streamedCsv[0].columns, ["order_id", "amount_value", "amount_value_2"]);
  assert.equal(streamedCsv[0].rows.length, 10_000);
  assert.equal(streamedCsv[0].rows[0].amount_value_2, "2");
  const jsonlPath = join(streamingDirectory, "events.ndjson");
  await writeFile(jsonlPath, '{"event_id":1,"status":"ok"}\n{"event_id":2,"status":"done"}\n');
  const streamedJsonl = await parseUploadFile({ filename: "events.ndjson", filePath: jsonlPath, mimeType: "application/x-ndjson" });
  assert.equal(streamedJsonl[0].rows.length, 2);
} finally {
  await rm(streamingDirectory, { recursive: true, force: true });
}

const profile = profileRows(["user_id", "created_at", "amount", "description"], [
  { user_id: "u1", created_at: "2026-01-02T03:04:00Z", amount: "10", description: "A few words." },
  { user_id: "u2", created_at: "2026-01-03T03:04:00Z", amount: "25", description: "More data." },
]);
assert.equal(profile.archetype, "Time-Series / Temporal");
assert.equal(profile.columns.find((column) => column.name === "user_id").semantic_type, "identifier");
assert.equal(profile.columns.find((column) => column.name === "created_at").semantic_type, "temporal");
assert.equal(profile.columns.find((column) => column.name === "amount").semantic_type, "numerical");
assert.equal(profileRows(["flag"], [{ flag: "0" }, { flag: "1" }]).columns[0].subtype, "binary");
assert.equal(profileRows(["amount"], [{ amount: "10" }], { amount: "categorical" }).columns[0].semantic_type, "categorical");
assert.equal(profileRows(["text", "word_count"], [
  { text: "Data quality looks good", word_count: 4 },
  { text: "Data quality improved", word_count: 3 },
]).archetype, "Unstructured Text Corpus");
const textRows = [{ text: "Data quality improved and looks good", score: "10" }, { text: "Data quality had a poor decline", score: "5" }];
const textProfile = profileRows(["text", "score"], textRows);
const textInsights = generateRoleInsights({
  role: "analyst",
  dataset: { id: "text", name: "notes", rows: textRows, columns: ["text", "score"], profile: textProfile },
  allDatasets: [],
  users: [],
  auditEvents: [],
});
assert.ok(textInsights.exploratory.word_frequency.some((entry) => entry.word === "quality"));
assert.deepEqual(textInsights.exploratory.sentiment_distribution, { positive: 1, neutral: 0, negative: 1 });
assert.equal(textInsights.exploratory.histogram.length, 2);

console.log(`PASS all ${fixtures.length} ingestion formats, validation, sheet selection, and profiling`);
