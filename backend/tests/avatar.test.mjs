#!/usr/bin/env node
import assert from "node:assert/strict";
import { normalizeAvatarUrl } from "../lib/avatar.mjs";

function jpegWithExif() {
  const segment = (marker, payload) => Buffer.concat([
    Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]),
    payload,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF")),
    segment(0xe1, Buffer.from("Exif\0\0sensitive-metadata")),
    segment(0xc0, Buffer.alloc(9)),
    segment(0xda, Buffer.alloc(6)),
    Buffer.from([0x11, 0x22, 0xff, 0xd9]),
  ]);
}

function pngWithExif() {
  const chunk = (type, payload) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(payload.length, 0);
    header.write(type, 4, 4, "ascii");
    return Buffer.concat([header, payload, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", Buffer.from([1])),
    chunk("eXIf", Buffer.from("EXIF metadata")),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function webpWithExif() {
  const chunk = (type, payload) => {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, "ascii");
    header.writeUInt32LE(payload.length, 4);
    return Buffer.concat([header, payload, payload.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const body = Buffer.concat([Buffer.from("WEBP"), chunk("VP8 ", Buffer.from([1, 2])), chunk("EXIF", Buffer.from("metadata"))]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, 4, "ascii");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function test(name, fn) {
  fn();
  console.log(`  PASS  ${name}`);
}

test("validates complete image structures and strips JPEG EXIF metadata", () => {
  const bytes = jpegWithExif();
  const result = normalizeAvatarUrl(`data:image/jpeg;base64,${bytes.toString("base64")}`);
  assert.ok(result.url);
  const stored = Buffer.from(result.url.split(",")[1], "base64");
  assert.equal(stored.includes(Buffer.from("sensitive-metadata")), false);
  assert.equal(stored.includes(Buffer.from([0xff, 0xe1])), false);
});

test("strips PNG text and EXIF metadata chunks", () => {
  const bytes = pngWithExif();
  const result = normalizeAvatarUrl(`data:image/png;base64,${bytes.toString("base64")}`);
  assert.ok(result.url);
  assert.equal(Buffer.from(result.url.split(",")[1], "base64").includes(Buffer.from("EXIF metadata")), false);
});

test("strips WebP EXIF metadata and updates the RIFF size", () => {
  const bytes = webpWithExif();
  const result = normalizeAvatarUrl(`data:image/webp;base64,${bytes.toString("base64")}`);
  assert.ok(result.url);
  const stored = Buffer.from(result.url.split(",")[1], "base64");
  assert.equal(stored.includes(Buffer.from("metadata")), false);
  assert.equal(stored.readUInt32LE(4), stored.length - 8);
});

test("rejects truncated images, MIME mismatches, and non-canonical base64", () => {
  assert.equal(normalizeAvatarUrl("data:image/png;base64,iVBORw0KGgo=").error.code, "INVALID_AVATAR");
  assert.equal(normalizeAvatarUrl(`data:image/png;base64,${jpegWithExif().toString("base64")}`).error.code, "INVALID_AVATAR");
  assert.equal(normalizeAvatarUrl("data:image/jpeg;base64,AAAA====").error.code, "INVALID_AVATAR");
});

test("allows removing an existing avatar", () => {
  assert.deepEqual(normalizeAvatarUrl(""), { url: "" });
});
