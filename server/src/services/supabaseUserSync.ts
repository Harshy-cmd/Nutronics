import path from "node:path";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { db } from "../db/schema.js";

const LEGACY_DEMO_EMAILS = new Set([
  "patient@nutronics.org",
  "meera@nutronics.org",
  "kabir@nutronics.org",
  "doctor@nutronics.org",
  "admin@nutronics.org",
]);

const RESERVED_DEMO_IDS = new Set([
  "patient-1",
  "patient-2",
  "patient-3",
  "doctor-1",
  "admin-1",
]);

export interface SupabaseUserRow {
  id: string;
  email: string;
  password: string;
  name: string;
  role: string;
  age?: number | null;
  conditions?: string | null;
  active?: number | boolean | null;
  settings?: string | null;
  google_id?: string | null;
  auth_provider?: string | null;
}

const SELECT_USER_COLUMNS =
  "id,email,password,name,role,age,conditions,active,settings,google_id,auth_provider";

function getSupabaseCredentials(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url: url.replace(/\/+$/, ""), key };
}

export function isSupabaseUserSyncEnabled(): boolean {
  if (!getSupabaseCredentials()) return false;
  if (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) return false;
  if (process.env.DISABLE_SUPABASE_SYNC === "true") return false;
  const dbBase = path.basename(config.databasePath);
  if (/_test_|nutronics_test/i.test(dbBase)) return false;
  return true;
}

const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$.{53}$/;

function ensureBcryptPassword(raw: unknown): string {
  if (typeof raw === "string" && BCRYPT_HASH_RE.test(raw)) {
    return raw;
  }
  // Never store plaintext passwords from external sync in SQLite
  if (typeof raw === "string" && raw.length > 0 && raw !== "!disabled!") {
    return bcrypt.hashSync(raw, 10);
  }
  return "!disabled!";
}

function normalizeJsonText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value;
  if (value !== null && value !== undefined && typeof value === "object") {
    return JSON.stringify(value);
  }
  return fallback;
}

function normalizeActive(value: number | boolean | null | undefined): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value ? 1 : 0;
  return 1;
}

function upsertRowIntoSqlite(row: SupabaseUserRow): void {
  const emailLower = String(row.email || "").trim().toLowerCase();
  if (!emailLower || !row.id) return;

  const active = normalizeActive(row.active);
  const authProvider = row.auth_provider || "local";
  const googleId = row.google_id ? String(row.google_id).trim() || null : null;
  const conditions = normalizeJsonText(row.conditions, "[]");
  const settings = normalizeJsonText(row.settings, "{}");
  const age = typeof row.age === "number" ? row.age : null;

  // Skip legacy demo rows from Supabase when current demo IDs are already seeded locally
  if (LEGACY_DEMO_EMAILS.has(emailLower) && RESERVED_DEMO_IDS.has(row.id)) {
    const existingDemo = db
      .prepare("SELECT email FROM users WHERE id=?")
      .get(row.id) as { email?: string } | undefined;
    if (existingDemo?.email && existingDemo.email !== emailLower) {
      return;
    }
  }

  const existingByEmail = db
    .prepare("SELECT id, google_id, password FROM users WHERE email=?")
    .get(emailLower) as { id: string; google_id: string | null; password: string } | undefined;

  const normalizedPassword = ensureBcryptPassword(row.password);

  if (existingByEmail) {
    // Preserve local primary key (avoids breaking SQLite FKs) and keep any already-linked google_id
    const resolvedGoogleId = googleId ?? existingByEmail.google_id ?? null;
    const resolvedPassword =
      BCRYPT_HASH_RE.test(existingByEmail.password || "") &&
      !BCRYPT_HASH_RE.test(row.password || "")
        ? existingByEmail.password
        : BCRYPT_HASH_RE.test(normalizedPassword)
          ? normalizedPassword
          : existingByEmail.password;
    if (
      resolvedGoogleId &&
      db
        .prepare("SELECT id FROM users WHERE google_id=? AND id<>?")
        .get(resolvedGoogleId, existingByEmail.id)
    ) {
      db.prepare(
        "UPDATE users SET name=?, role=?, active=?, auth_provider=?, password=? WHERE id=?"
      ).run(
        row.name || emailLower,
        row.role || "PATIENT",
        active,
        authProvider,
        resolvedPassword,
        existingByEmail.id
      );
    } else {
      db.prepare(
        "UPDATE users SET name=?, role=?, active=?, auth_provider=?, google_id=?, password=? WHERE id=?"
      ).run(
        row.name || emailLower,
        row.role || "PATIENT",
        active,
        authProvider,
        resolvedGoogleId,
        resolvedPassword,
        existingByEmail.id
      );
    }
    return;
  }

  const existingById = db
    .prepare("SELECT id FROM users WHERE id=?")
    .get(row.id) as { id: string } | undefined;
  let targetId = existingById ? `sb-${row.id}` : row.id;
  if (
    existingById &&
    db.prepare("SELECT id FROM users WHERE id=?").get(targetId)
  ) {
    targetId = `sb-${row.id}-${Date.now()}`;
  }

  const safeGoogleId =
    googleId && !db.prepare("SELECT id FROM users WHERE google_id=?").get(googleId)
      ? googleId
      : null;

  db.prepare(
    `INSERT INTO users(id, email, password, name, role, age, conditions, active, settings, google_id, auth_provider)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    targetId,
    emailLower,
    normalizedPassword,
    row.name || emailLower.split("@")[0],
    row.role || "PATIENT",
    age,
    conditions,
    active,
    settings,
    safeGoogleId,
    authProvider
  );
}

async function fetchSupabaseUsers(querySuffix: string): Promise<SupabaseUserRow[] | null> {
  if (!isSupabaseUserSyncEnabled()) return null;
  const creds = getSupabaseCredentials();
  if (!creds) return null;

  const response = await fetch(`${creds.url}/rest/v1/users?${querySuffix}`, {
    headers: {
      apikey: creds.key,
      Authorization: `Bearer ${creds.key}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`Supabase user query failed (${response.status})`);
  }
  const data = (await response.json()) as unknown;
  return Array.isArray(data) ? (data as SupabaseUserRow[]) : [];
}

/**
 * Pulls provisioned accounts from Supabase `users` into the local SQLite database.
 * Safe no-op in test environments or when Supabase credentials are not configured.
 */
export async function syncUsersFromSupabase(): Promise<number> {
  const rows = await fetchSupabaseUsers(`select=${SELECT_USER_COLUMNS}`);
  if (!rows) return 0;
  for (const row of rows) {
    upsertRowIntoSqlite(row);
  }
  return rows.length;
}

/**
 * On-demand sync for a single email when an account is not yet present in SQLite.
 */
export async function syncUserFromSupabaseByEmail(emailLower: string): Promise<boolean> {
  if (!isSupabaseUserSyncEnabled()) return false;
  try {
    const rows = await fetchSupabaseUsers(
      `select=${SELECT_USER_COLUMNS}&email=eq.${encodeURIComponent(emailLower)}&limit=1`
    );
    if (!rows || rows.length === 0) return false;
    upsertRowIntoSqlite(rows[0]);
    return true;
  } catch (err) {
    console.warn("[supabaseUserSync] On-demand email sync failed:", (err as Error).message);
    return false;
  }
}

/**
 * Best-effort write-back of `google_id` to Supabase so linked staff identities survive ephemeral SQLite restarts.
 */
export async function syncGoogleIdToSupabase(
  emailLower: string,
  googleId: string | null
): Promise<void> {
  if (!isSupabaseUserSyncEnabled()) return;
  const creds = getSupabaseCredentials();
  if (!creds) return;
  try {
    const response = await fetch(
      `${creds.url}/rest/v1/users?email=eq.${encodeURIComponent(emailLower)}`,
      {
        method: "PATCH",
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${creds.key}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({ google_id: googleId }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!response.ok) {
      console.warn(`[supabaseUserSync] Failed to sync google_id for ${emailLower} (${response.status})`);
    }
  } catch (err) {
    console.warn("[supabaseUserSync] google_id write-back failed:", (err as Error).message);
  }
}

/**
 * Best-effort sync of a newly provisioned staff account to Supabase `users`.
 */
export async function upsertStaffUserToSupabase(user: {
  id: string;
  email: string;
  password: string;
  name: string;
  role: string;
  googleId: string | null;
}): Promise<void> {
  if (!isSupabaseUserSyncEnabled()) return;
  const creds = getSupabaseCredentials();
  if (!creds) return;
  try {
    const response = await fetch(`${creds.url}/rest/v1/users`, {
      method: "POST",
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify({
        id: user.id,
        email: user.email,
        password: user.password,
        name: user.name,
        role: user.role,
        conditions: "[]",
        active: 1,
        settings: "{}",
        auth_provider: "firebase",
        google_id: user.googleId,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.warn(`[supabaseUserSync] Failed to mirror provisioned staff ${user.email} (${response.status})`);
    }
  } catch (err) {
    console.warn("[supabaseUserSync] Staff mirror failed:", (err as Error).message);
  }
}
