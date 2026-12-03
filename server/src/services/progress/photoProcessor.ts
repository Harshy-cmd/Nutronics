import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import heicConvert from "heic-convert";
import { config } from "../../config.js";

export const MAX_PROGRESS_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MB

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heif"]);

export type DetectedPhotoMime = "image/jpeg" | "image/png" | "image/heic";

export function detectPhotoMimeFromMagicBytes(buf: Buffer): DetectedPhotoMime | null {
  if (!buf || buf.length < 4) return null;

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

  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buf.length >= 12 &&
    buf.toString("ascii", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(buf.toString("ascii", 8, 12).toLowerCase())
  ) {
    return "image/heic";
  }

  return null;
}

export function resolveSafeProgressPhotoPath(relativePath: string): string {
  if (!relativePath || relativePath.includes("..") || path.isAbsolute(relativePath)) {
    throw new Error("Invalid photo path");
  }
  const base = path.resolve(config.progressPhotosStoragePath);
  const resolved = path.resolve(base, relativePath);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error("Path traversal rejected");
  }
  return resolved;
}

/**
 * Validates photo magic bytes (JPG, PNG, HEIC), converts HEIC to JPEG,
 * auto-rotates & resizes to <=1600px, strips EXIF location metadata,
 * and stores privately outside the public web root.
 */
export async function processAndStoreProgressPhoto(params: {
  userId: string;
  buffer: Buffer;
  originalName: string;
}): Promise<{
  storedRelativePath: string;
  mimeType: "image/jpeg";
  sizeBytes: number;
}> {
  const { userId, buffer, originalName } = params;
  if (!buffer || buffer.length === 0) {
    throw new Error("Uploaded photo is empty.");
  }
  if (buffer.length > MAX_PROGRESS_PHOTO_BYTES) {
    throw new Error("Photo exceeds the 15 MB maximum limit.");
  }

  const ext = path.extname(originalName || "").toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".heic", ".heif"].includes(ext)) {
    throw new Error("Unsupported photo format. Please upload a JPG, PNG, or HEIC image.");
  }

  const detected = detectPhotoMimeFromMagicBytes(buffer);
  if (!detected) {
    throw new Error("File content could not be verified as a valid JPG, PNG, or HEIC image.");
  }

  let workingBuffer = buffer;
  if (detected === "image/heic") {
    try {
      const converted = await heicConvert({
        buffer,
        format: "JPEG",
        quality: 0.88,
      });
      workingBuffer = Buffer.from(converted);
    } catch {
      throw new Error("Could not decode HEIC image. Please convert to JPG or PNG and try again.");
    }
  }

  // sharp().rotate() applies EXIF orientation and strips all EXIF/GPS metadata when re-encoding without .withMetadata()
  let outBuffer: Buffer;
  try {
    outBuffer = await sharp(workingBuffer)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new Error("Could not process image file. Please choose another photo.");
  }

  const safeUserDir = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const storageRoot = path.resolve(config.progressPhotosStoragePath);
  fs.mkdirSync(path.join(storageRoot, safeUserDir), { recursive: true });

  const relPath = path.posix.join(safeUserDir, `${crypto.randomUUID()}.jpg`);
  fs.writeFileSync(resolveSafeProgressPhotoPath(relPath), outBuffer);

  return {
    storedRelativePath: relPath,
    mimeType: "image/jpeg",
    sizeBytes: outBuffer.length,
  };
}

export function readProgressPhotoBytes(relativePath: string): Buffer {
  const full = resolveSafeProgressPhotoPath(relativePath);
  if (!fs.existsSync(full)) {
    throw new Error("Photo file not found");
  }
  return fs.readFileSync(full);
}

export function deleteProgressPhotoFile(relativePath: string | null | undefined) {
  if (!relativePath) return;
  try {
    const full = resolveSafeProgressPhotoPath(relativePath);
    fs.rmSync(full, { force: true });
  } catch {
    // Ignore missing files
  }
}
