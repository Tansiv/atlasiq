const MAX_AVATAR_BYTES = 512 * 1024;
const DATA_URL_PATTERN = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function invalid(message = "Avatar must be a complete PNG, JPEG, or WebP image.") {
  return { error: { code: "INVALID_AVATAR", message } };
}

function sanitizeJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const kept = [bytes.subarray(0, 2)];
  let offset = 2;
  let hasFrame = false;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const markerStart = offset;
    while (bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];

    if (marker === 0xd9 || marker === 0xda) {
      if (marker === 0xda) {
        if (offset + 2 > bytes.length) return null;
        const segmentLength = bytes.readUInt16BE(offset);
        if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
        if (!hasFrame || bytes.length < 2 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null;
        kept.push(bytes.subarray(markerStart));
        return Buffer.concat(kept);
      }
      return null;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > bytes.length) return null;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) hasFrame = true;
    if (marker !== 0xe1 && marker !== 0xfe) kept.push(bytes.subarray(markerStart, offset + segmentLength));
    offset += segmentLength;
  }
  return null;
}

function sanitizePng(bytes) {
  if (bytes.length < PNG_SIGNATURE.length || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  const kept = [PNG_SIGNATURE];
  let offset = 8;
  let hasHeader = false;
  let hasData = false;
  let hasEnd = false;

  while (offset + 12 <= bytes.length) {
    const chunkStart = offset;
    const size = bytes.readUInt32BE(offset);
    offset += 4;
    const type = bytes.toString("ascii", offset, offset + 4);
    offset += 4;
    if (size > bytes.length - offset - 4) return null;
    const chunkEnd = offset + size + 4;
    if (!hasHeader && (type !== "IHDR" || size !== 13)) return null;
    if (type === "IHDR") hasHeader = true;
    if (type === "IDAT") hasData = true;
    if (type === "IEND") {
      if (size !== 0 || chunkEnd !== bytes.length) return null;
      hasEnd = true;
    }
    if (!["eXIf", "tEXt", "zTXt", "iTXt"].includes(type)) kept.push(bytes.subarray(chunkStart, chunkEnd));
    offset = chunkEnd;
    if (hasEnd) break;
  }
  return hasHeader && hasData && hasEnd ? Buffer.concat(kept) : null;
}

function sanitizeWebp(bytes) {
  if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF"
    || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) return null;
  const chunks = [];
  let offset = 12;
  let hasImage = false;

  while (offset + 8 <= bytes.length) {
    const start = offset;
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    offset += 8;
    const paddedSize = size + (size % 2);
    if (paddedSize > bytes.length - offset) return null;
    const end = offset + paddedSize;
    if (["VP8 ", "VP8L", "VP8X"].includes(type)) hasImage = true;
    if (!["EXIF", "XMP ", "ICCP"].includes(type)) chunks.push(bytes.subarray(start, end));
    offset = end;
  }
  if (offset !== bytes.length || !hasImage) return null;

  const sanitized = Buffer.concat([bytes.subarray(0, 12), ...chunks]);
  sanitized.writeUInt32LE(sanitized.length - 8, 4);
  return sanitized;
}

export function normalizeAvatarUrl(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return { url: "" };
  const match = trimmed.match(DATA_URL_PATTERN);
  if (!match) return invalid("Avatar must be a PNG, JPEG, or WebP image data URL.");

  const [, mimeType, encoded] = match;
  if (encoded.length > Math.ceil(MAX_AVATAR_BYTES / 3) * 4) {
    return { error: { code: "AVATAR_TOO_LARGE", message: "Avatar image is larger than the 512 KB limit." } };
  }
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > MAX_AVATAR_BYTES || bytes.toString("base64") !== encoded) {
    return invalid(bytes.length > MAX_AVATAR_BYTES
      ? "Avatar image is larger than the 512 KB limit."
      : "Avatar image data is invalid.");
  }

  const sanitized = mimeType === "image/png" ? sanitizePng(bytes)
    : mimeType === "image/jpeg" ? sanitizeJpeg(bytes)
      : sanitizeWebp(bytes);
  if (!sanitized) return invalid();
  return { url: `data:${mimeType};base64,${sanitized.toString("base64")}` };
}
