import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import heicConvert from "heic-convert";
import { config } from "../../config.js";

export const MAX_HEALTH_RECORD_BYTES = 20 * 1024 * 1024; // 20 MB

export type AllowedRecordMime =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/heic"
  | "text/plain";

export interface ValidatedFileResult {
  mimeType: AllowedRecordMime;
  ext: string;
  sanitizedOriginalName: string;
  storedRelativePath: string;
  previewRelativePath: string | null;
  sizeBytes: number;
  pageCount: number;
  extractedTextSnippet: string | null;
}

const EXT_TO_MIME: Record<string, AllowedRecordMime> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".heic": "image/heic",
  ".heif": "image/heic",
  ".txt": "text/plain",
};

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heif"]);

/**
 * Sanitizes a user-provided filename to prevent path traversal, control chars, or empty names.
 */
export function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName || "health-record").replace(/[\u0000-\u001F\u007F]/g, "");
  const cleaned = base
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  const safe = cleaned.replace(/^\.+/, "") || "health-record";
  return safe.slice(0, 120);
}

/**
 * Inspects magic bytes of the uploaded buffer to determine true file type.
 * Returns null if the bytes do not match PDF, JPG, PNG, HEIC, or valid UTF-8 TXT.
 */
export function detectMimeFromMagicBytes(
  buf: Buffer,
  originalName: string
): AllowedRecordMime | null {
  if (!buf || buf.length === 0) return null;

  // PDF: %PDF-
  if (
    buf.length >= 5 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return "application/pdf";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  // HEIC/HEIF: ISO BMFF 'ftyp' box at bytes 4..7 + brand at 8..11
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(buf.toString("ascii", 8, 12).toLowerCase())
  ) {
    return "image/heic";
  }

  // TXT: Only allowed when extension is .txt (or no binary extension) and content is valid text without null bytes
  const ext = path.extname(originalName || "").toLowerCase();
  if (ext === ".txt") {
    // Reject binary data (null bytes or high ratio of non-printable ASCII control characters)
    const sample = buf.subarray(0, Math.min(buf.length, 8192));
    let controlCount = 0;
    for (let i = 0; i < sample.length; i++) {
      const b = sample[i];
      if (b === 0x00) return null;
      if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
        controlCount++;
      }
    }
    if (controlCount / sample.length > 0.05) return null;
    // Reject HTML/script disguised as .txt if clearly markup? Plain text with < is still text, X-Content-Type-Options: nosniff protects browser.
    return "text/plain";
  }

  return null;
}

/**
 * Estimates PDF page count cleanly without external native dependencies.
 */
export function estimatePdfPageCount(buf: Buffer): number {
  const str = buf.toString("latin1");
  const matches = str.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches && matches.length > 0 ? matches.length : 1;
}

/**
 * Resolves a relative storage key inside config.healthRecordsStoragePath safely.
 */
export function resolveSafeStoragePath(relativePath: string): string {
  if (!relativePath || relativePath.includes("..") || path.isAbsolute(relativePath)) {
    throw new Error("Invalid storage path");
  }
  const base = path.resolve(config.healthRecordsStoragePath);
  const resolved = path.resolve(base, relativePath);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error("Path traversal rejected");
  }
  return resolved;
}

/**
 * Validates, optimizes, and stores an uploaded health record outside the public web root.
 */
export async function processAndStoreHealthRecordFile(params: {
  userId: string;
  buffer: Buffer;
  originalName: string;
  declaredMime?: string;
  pageCountOverride?: number;
}): Promise<ValidatedFileResult> {
  const { userId, buffer, originalName, pageCountOverride } = params;

  if (!buffer || buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (buffer.length > MAX_HEALTH_RECORD_BYTES) {
    throw new Error("File exceeds the 20 MB maximum size limit.");
  }

  const sanitizedOriginalName = sanitizeFileName(originalName);
  const ext = path.extname(sanitizedOriginalName).toLowerCase();
  const expectedFromExt = EXT_TO_MIME[ext];

  if (!expectedFromExt) {
    throw new Error("Unsupported file type. Allowed formats: PDF, JPG, PNG, HEIC, TXT.");
  }

  const detectedMime = detectMimeFromMagicBytes(buffer, sanitizedOriginalName);
  if (!detectedMime) {
    throw new Error("File content could not be verified as a valid PDF, JPG, PNG, HEIC, or TXT file.");
  }

  // Enforce consistency between extension and detected magic bytes (allow .jpg/.jpeg interchangeably, .heic/.heif interchangeably)
  if (detectedMime !== expectedFromExt) {
    throw new Error(
      `File extension (${ext}) does not match the actual file content (${detectedMime}).`
    );
  }

  const safeUserDir = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const storageRoot = path.resolve(config.healthRecordsStoragePath);
  const userDir = path.join(storageRoot, safeUserDir);
  fs.mkdirSync(userDir, { recursive: true });

  const fileUuid = crypto.randomUUID();
  let finalBuffer: Buffer = buffer;
  let finalExt = ext === ".jpeg" ? ".jpg" : ext === ".heif" ? ".heic" : ext;
  let previewRelativePath: string | null = null;
  let pageCount = 1;
  let extractedTextSnippet: string | null = null;

  if (detectedMime === "application/pdf") {
    pageCount = pageCountOverride && pageCountOverride > 0
      ? pageCountOverride
      : estimatePdfPageCount(buffer);
    // Extract readable ASCII/UTF-8 chunks for assistive lab value extraction
    const textChunks = buffer
      .toString("latin1")
      .replace(/[^\x20-\x7E\r\n]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    extractedTextSnippet = textChunks.slice(0, 12000) || null;
  } else if (detectedMime === "text/plain") {
    extractedTextSnippet = buffer.toString("utf8").slice(0, 12000);
  } else if (detectedMime === "image/jpeg" || detectedMime === "image/png") {
    // Compress / downscale large photos while preserving clarity and auto-rotating EXIF
    try {
      const img = sharp(buffer).rotate();
      const meta = await img.metadata();
      const needsResize =
        (meta.width && meta.width > 2200) || (meta.height && meta.height > 2200);
      const needsCompress = buffer.length > 1.2 * 1024 * 1024;

      if (needsResize || needsCompress) {
        const pipeline = needsResize
          ? img.resize({ width: 2200, height: 2200, fit: "inside", withoutEnlargement: true })
          : img;
        if (detectedMime === "image/jpeg") {
          finalBuffer = await pipeline.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
        } else {
          finalBuffer = await pipeline.png({ compressionLevel: 8, palette: true }).toBuffer();
        }
      }
    } catch {
      // If sharp fails on an unusual valid header, keep original validated bytes
      finalBuffer = buffer;
    }
  } else if (detectedMime === "image/heic") {
    // Store original HEIC for download and convert to compressed JPEG for browser preview
    try {
      const converted = await heicConvert({
        buffer,
        format: "JPEG",
        quality: 0.85,
      });
      const previewJpeg = await sharp(Buffer.from(converted))
        .rotate()
        .resize({ width: 2200, height: 2200, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();

      const previewName = `${fileUuid}-preview.jpg`;
      previewRelativePath = path.posix.join(safeUserDir, previewName);
      fs.writeFileSync(resolveSafeStoragePath(previewRelativePath), previewJpeg);
    } catch {
      previewRelativePath = null;
    }
  }

  const storedName = `${fileUuid}${finalExt}`;
  const storedRelativePath = path.posix.join(safeUserDir, storedName);
  fs.writeFileSync(resolveSafeStoragePath(storedRelativePath), finalBuffer);

  return {
    mimeType: detectedMime,
    ext: finalExt,
    sanitizedOriginalName,
    storedRelativePath,
    previewRelativePath,
    sizeBytes: finalBuffer.length,
    pageCount,
    extractedTextSnippet,
  };
}

/**
 * Deletes stored files for a health record safely without throwing if already missing.
 */
export function deleteStoredHealthRecordFiles(
  filePath: string | null | undefined,
  previewPath: string | null | undefined
) {
  for (const rel of [filePath, previewPath]) {
    if (!rel) continue;
    try {
      const full = resolveSafeStoragePath(rel);
      fs.rmSync(full, { force: true });
    } catch {
      // Ignore missing or legacy paths handled separately
    }
  }
}

/**
 * Reads a stored health record file (or legacy uploadsPath fallback for migrated sample records).
 */
export function readHealthRecordBytes(params: {
  relativePath: string;
  isLegacy?: boolean;
}): Buffer {
  if (params.isLegacy) {
    const clean = path.basename(params.relativePath);
    const legacyFull = path.resolve(config.uploadsPath, clean);
    if (!fs.existsSync(legacyFull)) {
      throw new Error("Record file not found");
    }
    return fs.readFileSync(legacyFull);
  }
  const full = resolveSafeStoragePath(params.relativePath);
  if (!fs.existsSync(full)) {
    throw new Error("Record file not found");
  }
  return fs.readFileSync(full);
}
