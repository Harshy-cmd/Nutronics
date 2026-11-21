import path from "node:path";
import os from "node:os";

/**
 * Asserts that process.env.DATABASE_PATH is set and points strictly inside os.tmpdir().
 * If DATABASE_PATH is not set or resolves outside os.tmpdir(), throws an Error immediately,
 * preventing any unintended connection or write to server/data/nutronics.sqlite.
 */
export function assertScratchDbOnly(): void {
  const dbPath = process.env.DATABASE_PATH;
  if (!dbPath || typeof dbPath !== "string" || dbPath.trim() === "") {
    throw new Error(
      "[SCRATCH GUARD FATAL] process.env.DATABASE_PATH is not set! Tests and scripts must strictly point to a temporary scratch DB in os.tmpdir() before importing DB modules."
    );
  }

  const resolved = path.resolve(dbPath);
  const resolvedTmp = path.resolve(os.tmpdir());
  const resolvedDevDb = path.resolve("server/data/nutronics.sqlite");

  if (resolved === resolvedDevDb) {
    throw new Error(
      `[SCRATCH GUARD FATAL] DATABASE_PATH points directly to dev DB (${resolved})! Refusing execution.`
    );
  }

  if (!resolved.startsWith(resolvedTmp + path.sep) && resolved !== resolvedTmp) {
    throw new Error(
      `[SCRATCH GUARD FATAL] DATABASE_PATH "${resolved}" is NOT inside os.tmpdir() ("${resolvedTmp}")! Refusing to load database modules to protect dev DB.`
    );
  }
}

/**
 * Initializes a unique scratch database path under os.tmpdir() if not already configured.
 */
export function initScratchDb(prefix = "nutronics_scratch_"): string {
  if (
    !process.env.DATABASE_PATH ||
    !path.resolve(process.env.DATABASE_PATH).startsWith(path.resolve(os.tmpdir()) + path.sep)
  ) {
    process.env.DATABASE_PATH = path.join(
      os.tmpdir(),
      `${prefix}${Date.now()}_${Math.random().toString(36).slice(2, 10)}.sqlite`
    );
  }
  assertScratchDbOnly();
  return process.env.DATABASE_PATH;
}
