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
  phone?: string | null;
  conditions?: string | null;
  active?: number | boolean | null;
  settings?: string | null;
  google_id?: string | null;
  auth_provider?: string | null;
}

const SELECT_USER_COLUMNS =
  "id,email,password,name,role,age,phone,conditions,active,settings,google_id,auth_provider";
const LEGACY_USER_COLUMNS = "id,email,password,name,role,age,conditions,active,settings";
const LIVE_SYNC_USER_COLUMNS =
  "id,email,name,role,age,phone,conditions,active,settings,google_id,auth_provider";
const LEGACY_LIVE_SYNC_USER_COLUMNS = "id,email,name,role,age,conditions,active,settings";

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

function hasLocalUserReferences(userId: string): boolean {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
  for (const { name } of tables) {
    if (name === "users" || name.startsWith("sqlite_")) continue;
    const safeTable = name.replaceAll('"', '""');
    const foreignKeys = db.prepare(`PRAGMA foreign_key_list("${safeTable}")`).all() as { table: string; from: string }[];
    for (const fk of foreignKeys) {
      if (fk.table !== "users") continue;
      const safeColumn = fk.from.replaceAll('"', '""');
      if (db.prepare(`SELECT 1 FROM "${safeTable}" WHERE "${safeColumn}"=? LIMIT 1`).get(userId)) {
        return true;
      }
    }
  }
  return false;
}

function upsertRowIntoSqlite(row: SupabaseUserRow): void {
  const emailLower = String(row.email || "").trim().toLowerCase();
  if (!emailLower || !row.id) return;

  const active = normalizeActive(row.active);
  const authProvider = row.auth_provider || "supabase";
  const googleId = row.google_id ? String(row.google_id).trim() || null : null;
  const conditions = normalizeJsonText(row.conditions, "[]");
  const settings = normalizeJsonText(row.settings, "{}");
  const age = typeof row.age === "number" ? row.age : null;
  const phone = row.phone === undefined ? undefined : row.phone;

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
    .prepare("SELECT id, email, auth_provider, google_id, password, age, conditions, settings FROM users WHERE email=?")
    .get(emailLower) as {
      id: string;
      email: string;
      auth_provider: string | null;
      google_id: string | null;
      password: string;
      age: number | null;
      conditions: string | null;
      settings: string | null;
    } | undefined;
  const existingByRemoteId = db
    .prepare("SELECT id, email, auth_provider, google_id, password, age, conditions, settings FROM users WHERE id=?")
    .get(row.id) as typeof existingByEmail;
  // Match a previously imported Supabase account by its stable remote ID when
  // an administrator changes its email in the source table.
  const existing = existingByEmail ||
    (existingByRemoteId?.auth_provider === "supabase" ? existingByRemoteId : undefined);

  const normalizedPassword = ensureBcryptPassword(row.password);

  if (existing) {
    // Preserve local primary key (avoids breaking SQLite FKs) and keep any already-linked google_id
    const resolvedGoogleId = googleId ?? existing.google_id ?? null;
    const resolvedPassword =
      BCRYPT_HASH_RE.test(existing.password || "") &&
      !BCRYPT_HASH_RE.test(row.password || "")
        ? existing.password
        : BCRYPT_HASH_RE.test(normalizedPassword)
          ? normalizedPassword
          : existing.password;
    const resolvedAge = row.age === undefined ? existing.age : age;
    const resolvedConditions = row.conditions === undefined
      ? existing.conditions || "[]"
      : normalizeJsonText(row.conditions, existing.conditions || "[]");
    const resolvedSettings = row.settings === undefined
      ? existing.settings || "{}"
      : normalizeJsonText(row.settings, existing.settings || "{}");
    if (
      resolvedGoogleId &&
      db
        .prepare("SELECT id FROM users WHERE google_id=? AND id<>?")
        .get(resolvedGoogleId, existing.id)
    ) {
      db.prepare(
        "UPDATE users SET email=?, name=?, role=?, age=?, phone=COALESCE(?,phone), conditions=?, active=?, settings=?, auth_provider=?, password=? WHERE id=?"
      ).run(
        emailLower,
        row.name || emailLower,
        row.role || "PATIENT",
        resolvedAge,
        phone ?? null,
        resolvedConditions,
        active,
        resolvedSettings,
        authProvider,
        resolvedPassword,
        existing.id
      );
    } else {
      db.prepare(
        "UPDATE users SET email=?, name=?, role=?, age=?, phone=COALESCE(?,phone), conditions=?, active=?, settings=?, auth_provider=?, google_id=?, password=? WHERE id=?"
      ).run(
        emailLower,
        row.name || emailLower,
        row.role || "PATIENT",
        resolvedAge,
        phone ?? null,
        resolvedConditions,
        active,
        resolvedSettings,
        authProvider,
        resolvedGoogleId,
        resolvedPassword,
        existing.id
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
    `INSERT INTO users(id, email, password, name, role, age, phone, conditions, active, settings, google_id, auth_provider)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    targetId,
    emailLower,
    normalizedPassword,
    row.name || emailLower.split("@")[0],
    row.role || "PATIENT",
    age,
    phone ?? null,
    conditions,
    active,
    settings,
    safeGoogleId,
    authProvider
  );
}

async function fetchSupabaseUsers(
  querySuffix: string,
  fallbackColumns = LEGACY_USER_COLUMNS
): Promise<SupabaseUserRow[] | null> {
  if (!isSupabaseUserSyncEnabled()) return null;
  const creds = getSupabaseCredentials();
  if (!creds) return null;

  const params = new URLSearchParams(querySuffix);
  const headers = {
    apikey: creds.key,
    Authorization: `Bearer ${creds.key}`,
    Accept: "application/json",
  };
  let response = await fetch(`${creds.url}/rest/v1/users?${params}`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  // Older `users` tables may not have the optional Google/Firebase metadata
  // columns. Retry using the established core schema rather than failing all
  // account sync and login checks with a PostgREST missing-column error.
  if (response.status === 400) {
    params.set("select", fallbackColumns);
    response = await fetch(`${creds.url}/rest/v1/users?${params}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
  }
  if (!response.ok) throw new Error(`Supabase user query failed (${response.status})`);
  const data = (await response.json()) as unknown;
  return Array.isArray(data) ? (data as SupabaseUserRow[]) : [];
}

/**
 * Pulls accounts from Supabase `users` into the local SQLite cache. When Supabase
 * is configured, it is authoritative: removed accounts are deactivated locally
 * and their refresh tokens are revoked, while their clinical records are kept.
 * Returns the live email directory, or null when sync is intentionally disabled.
 */
export async function syncUsersFromSupabase(): Promise<string[] | null> {
  // Periodic refreshes don't need credential hashes; only the just-in-time
  // login lookup fetches password for password verification.
  const rows = await fetchSupabaseUsers(
    `select=${LIVE_SYNC_USER_COLUMNS}`,
    LEGACY_LIVE_SYNC_USER_COLUMNS
  );
  if (!rows) return null;
  const remoteEmails = new Set<string>();
  const recordSyncedUser = db.prepare(
    "INSERT INTO supabase_user_sync_state(user_id,email,last_seen_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,last_seen_at=excluded.last_seen_at"
  );
  for (const row of rows) {
    upsertRowIntoSqlite(row);
    const email = String(row.email || "").trim().toLowerCase();
    if (email) {
      remoteEmails.add(email);
      recordSyncedUser.run(String(row.id), email);
    }
  }

  // Supabase is the configured account directory. Remove a cached account
  // deleted there only when this cache has no linked records; otherwise disable
  // it and keep the clinical history intact.
  const cachedUsers = db.prepare("SELECT id,email,active FROM users").all() as
    Array<{ id: string; email: string; active: number | boolean }>;
  const deactivate = db.prepare("UPDATE users SET active=0 WHERE id=?");
  const revokeRefreshTokens = db.prepare(
    "UPDATE refresh_tokens SET revoked=1, revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP) WHERE user_id=?"
  );
  for (const user of cachedUsers) {
    const email = String(user.email || "").trim().toLowerCase();
    if (remoteEmails.has(email)) continue;
    const wasSyncedFromSupabase = db.prepare(
      "SELECT 1 FROM supabase_user_sync_state WHERE user_id=? OR email=? LIMIT 1"
    ).get(user.id, email);
    if (wasSyncedFromSupabase && !hasLocalUserReferences(user.id)) {
      db.prepare("DELETE FROM users WHERE id=?").run(user.id);
      continue;
    }
    if (Boolean(user.active)) {
      deactivate.run(user.id);
      revokeRefreshTokens.run(user.id);
    }
  }
  return [...remoteEmails];
}

/**
 * Refreshes the current row before authentication so newly added or edited
 * Supabase accounts take effect without waiting for an API restart.
 */
export type SupabaseUserLookup = "found" | "missing" | "unavailable" | "disabled";

export async function syncUserFromSupabaseByEmail(emailLower: string): Promise<SupabaseUserLookup> {
  if (!isSupabaseUserSyncEnabled()) return "disabled";
  try {
    const rows = await fetchSupabaseUsers(
      `select=${SELECT_USER_COLUMNS}&email=eq.${encodeURIComponent(emailLower)}&limit=1`
    );
    if (!rows) return "disabled";
    if (rows.length === 0) return "missing";
    upsertRowIntoSqlite(rows[0]);
    return "found";
  } catch (err) {
    console.warn("[supabaseUserSync] On-demand email sync failed:", (err as Error).message);
    return "unavailable";
  }
}

/**
 * Update the editable account details in Supabase when the account is present
 * there. Returns false when Supabase is not configured or the account is local-only.
 */
export async function patchUserDetailsInSupabase(
  emailLower: string,
  patch: {
    name?: string;
    email?: string;
    role?: string;
    active?: boolean;
    age?: number | null;
    phone?: string | null;
    conditions?: string[];
  }
): Promise<boolean> {
  if (!isSupabaseUserSyncEnabled()) return false;
  const creds = getSupabaseCredentials();
  if (!creds) return false;
  const body: Record<string, unknown> = {
    ...patch,
    ...(patch.active === undefined ? {} : { active: patch.active ? 1 : 0 }),
    ...(patch.conditions === undefined ? {} : { conditions: JSON.stringify(patch.conditions) }),
  };
  const request = (payload: Record<string, unknown>) => fetch(
    `${creds.url}/rest/v1/users?email=eq.${encodeURIComponent(emailLower)}`,
    {
      method: "PATCH",
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    }
  );
  let response = await request(body);
  if (response.status === 400 && patch.phone !== undefined) {
    const { phone: _phone, ...schemaWithoutPhone } = body;
    response = await request(schemaWithoutPhone);
  }
  if (!response.ok) throw new Error(`Supabase user update failed (${response.status})`);
  const data = (await response.json().catch(() => [])) as unknown;
  return Array.isArray(data) && data.length > 0;
}

/** Permanently remove an account row from Supabase when it exists there. */
export async function deleteUserFromSupabase(emailLower: string): Promise<boolean> {
  if (!isSupabaseUserSyncEnabled()) return false;
  const creds = getSupabaseCredentials();
  if (!creds) return false;
  const response = await fetch(
    `${creds.url}/rest/v1/users?email=eq.${encodeURIComponent(emailLower)}`,
    {
      method: "DELETE",
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        Prefer: "return=representation",
      },
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) throw new Error(`Supabase user deletion failed (${response.status})`);
  const data = (await response.json().catch(() => [])) as unknown;
  return Array.isArray(data) && data.length > 0;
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
export async function upsertUserToSupabase(user: {
  id: string;
  email: string;
  password: string;
  name: string;
  role: string;
  age?: number | null;
  conditions?: string;
  settings?: string;
  authProvider?: string;
  googleId?: string | null;
}): Promise<boolean> {
  if (!isSupabaseUserSyncEnabled()) return false;
  const creds = getSupabaseCredentials();
  if (!creds) return false;
  const request = async (body: Record<string, unknown>) => fetch(`${creds.url}/rest/v1/users`, {
      method: "POST",
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  const coreBody = {
    id: user.id,
    email: user.email.trim().toLowerCase(),
    password: user.password,
    name: user.name,
    role: user.role,
    age: user.age ?? null,
    conditions: user.conditions ?? "[]",
    active: 1,
    settings: user.settings ?? "{}",
  };
  let response = await request({
    ...coreBody,
    auth_provider: user.authProvider ?? "local",
    google_id: user.googleId ?? null,
  });
  if (response.status === 400) {
    // Compatibility with older users tables that lack optional auth metadata.
    response = await request(coreBody);
  }
  if (!response.ok) {
    throw new Error(`Supabase user upsert failed (${response.status})`);
  }
  return true;
}

export async function upsertStaffUserToSupabase(user: {
  id: string;
  email: string;
  password: string;
  name: string;
  role: string;
  googleId: string | null;
}): Promise<void> {
  await upsertUserToSupabase({
    ...user,
    authProvider: "firebase",
    conditions: "[]",
    settings: "{}",
  });
}

/** Mirror editable profile fields to an existing Supabase directory row. */
export async function syncFullUserProfileToSupabase(user: Record<string, any>): Promise<void> {
  if (!isSupabaseUserSyncEnabled() || !user?.email) return;
  const creds = getSupabaseCredentials();
  if (!creds) return;
  const headers = {
    apikey: creds.key,
    Authorization: `Bearer ${creds.key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };
  const fields = {
    name: user.name,
    age: user.age ?? null,
    conditions: user.conditions ?? "[]",
    settings: user.settings ?? "{}",
    phone: user.phone ?? null,
    allergies: user.allergies ?? "[]",
    avatar_url: user.avatar_url ?? null,
    profile_data: user.profile_data ?? "{}",
  };
  let response = await fetch(
    `${creds.url}/rest/v1/users?email=eq.${encodeURIComponent(String(user.email).trim().toLowerCase())}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify(fields),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (response.status === 400) {
    // Older deployments may not have the optional profile columns.
    const { phone: _phone, allergies: _allergies, avatar_url: _avatar, profile_data: _profile, ...core } = fields;
    response = await fetch(
      `${creds.url}/rest/v1/users?email=eq.${encodeURIComponent(String(user.email).trim().toLowerCase())}`,
      { method: "PATCH", headers, body: JSON.stringify(core), signal: AbortSignal.timeout(8000) }
    );
  }
  if (!response.ok) throw new Error(`Supabase profile sync failed (${response.status})`);
}
