import { z } from "zod";
import { db } from "../schema.js";

// Zod schemas for JSON-in-TEXT columns
export const UserConditionsSchema = z.array(z.string());
export const UserAllergiesSchema = z.array(z.string());
export const UserRestrictionsSchema = z.array(z.string());
export const UserPreferencesSchema = z.array(z.string());
export const ClinicalLimitsSchema = z.record(z.string(), z.number());
export const UserSettingsSchema = z.record(z.string(), z.any());

export interface ParsedUser {
  id: string;
  email: string;
  name: string;
  role: "PATIENT" | "DOCTOR" | "ADMIN";
  age: number | null;
  conditions: string[];
  allergies: string[];
  dietaryRestrictions: string[];
  preferences: string[];
  clinicalLimits: Record<string, number>;
  settings: Record<string, any>;
  active: boolean;
  googleId: string | null;
  authProvider: string;
  createdAt: string;
}

function parseJsonStrict<T>(raw: string | null | undefined, schema: z.ZodType<T>, fieldName: string, fallbackIfNull: T): T {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return fallbackIfNull;
  }
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const result = schema.safeParse(parsed);
    if (!result.success) {
      throw new Error(`Data Integrity Error: Invalid schema for ${fieldName} (${result.error.message})`);
    }
    return result.data;
  } catch (err: any) {
    if (err.message.startsWith("Data Integrity Error")) throw err;
    throw new Error(`Data Integrity Error: Malformed JSON in ${fieldName}: ${err.message}`);
  }
}

export function toParsedUser(row: any): ParsedUser | null {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    age: row.age ?? null,
    conditions: parseJsonStrict(row.conditions, UserConditionsSchema, "conditions", []),
    allergies: parseJsonStrict(row.allergies, UserAllergiesSchema, "allergies", []),
    dietaryRestrictions: parseJsonStrict(row.dietary_restrictions, UserRestrictionsSchema, "dietary_restrictions", []),
    preferences: parseJsonStrict(row.preferences, UserPreferencesSchema, "preferences", []),
    clinicalLimits: parseJsonStrict(row.clinical_limits, ClinicalLimitsSchema, "clinical_limits", {}),
    settings: parseJsonStrict(row.settings, UserSettingsSchema, "settings", {}),
    active: Boolean(row.active),
    googleId: row.google_id || null,
    authProvider: row.auth_provider || "local",
    createdAt: row.created_at,
  };
}

export const CURRENT_CONSENT_VERSION = "1.0";

export interface ConsentRecord {
  consented: boolean;
  version: string;
  consentedAt: string | null;
  revokedAt: string | null;
  isValid: boolean;
}

export const userRepository = {
  getById(id: string): ParsedUser | null {
    const row = db.prepare("SELECT * FROM users WHERE id=?").get(id);
    return toParsedUser(row);
  },

  getByEmail(email: string): ParsedUser | null {
    const row = db.prepare("SELECT * FROM users WHERE email=?").get(email.toLowerCase().trim());
    return toParsedUser(row);
  },

  getAssignedPatients(doctorId: string): ParsedUser[] {
    const rows = db.prepare(`
      SELECT u.*
      FROM users u
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = u.id
      WHERE dpa.doctor_id = ? AND u.role = 'PATIENT' AND u.active = 1
      ORDER BY u.name ASC
    `).all(doctorId) as any[];
    return rows.map(toParsedUser).filter((u): u is ParsedUser => u !== null);
  },

  isPatientAssignedToDoctor(doctorId: string, patientId: string): boolean {
    const row = db.prepare(`
      SELECT 1 FROM doctor_patient_assignments
      WHERE doctor_id = ? AND patient_id = ?
    `).get(doctorId, patientId);
    return Boolean(row);
  },

  assignPatientToDoctor(doctorId: string, patientId: string): void {
    db.prepare(`
      INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id)
      VALUES (?, ?)
    `).run(doctorId, patientId);
  },

  getConsent(userId: string): ConsentRecord | null {
    const row = db.prepare(`
      SELECT consented, version, consented_at, revoked_at
      FROM patient_consent
      WHERE user_id = ?
      ORDER BY id DESC LIMIT 1
    `).get(userId) as any;
    if (!row) return null;
    const isValid = row.consented === 1 && row.revoked_at === null && row.version === CURRENT_CONSENT_VERSION;
    return {
      consented: Boolean(row.consented),
      version: row.version,
      consentedAt: row.consented_at,
      revokedAt: row.revoked_at,
      isValid,
    };
  },

  hasValidConsent(userId: string): boolean {
    const consent = this.getConsent(userId);
    return Boolean(consent?.isValid);
  },

  setConsent(userId: string, consented: boolean, version = CURRENT_CONSENT_VERSION): void {
    db.prepare(`
      INSERT INTO patient_consent(user_id, consented, version, consented_at, revoked_at)
      VALUES (?, ?, ?, CASE WHEN ?=1 THEN datetime('now') ELSE NULL END, CASE WHEN ?=0 THEN datetime('now') ELSE NULL END)
    `).run(userId, consented ? 1 : 0, version, consented ? 1 : 0, consented ? 1 : 0);
  },

  updateProfile(id: string, updates: {
    name?: string;
    age?: number | null;
    conditions?: string[];
    allergies?: string[];
    dietaryRestrictions?: string[];
    preferences?: string[];
    settings?: Record<string, any>;
  }): ParsedUser | null {
    const user = this.getById(id);
    if (!user) return null;

    db.prepare(`
      UPDATE users SET
        name = COALESCE(?, name),
        age = COALESCE(?, age),
        conditions = COALESCE(?, conditions),
        allergies = COALESCE(?, allergies),
        dietary_restrictions = COALESCE(?, dietary_restrictions),
        preferences = COALESCE(?, preferences),
        settings = COALESCE(?, settings)
      WHERE id = ?
    `).run(
      updates.name ?? null,
      updates.age ?? null,
      updates.conditions ? JSON.stringify(updates.conditions) : null,
      updates.allergies ? JSON.stringify(updates.allergies) : null,
      updates.dietaryRestrictions ? JSON.stringify(updates.dietaryRestrictions) : null,
      updates.preferences ? JSON.stringify(updates.preferences) : null,
      updates.settings ? JSON.stringify(updates.settings) : null,
      id
    );

    return this.getById(id);
  },

  updateClinicalLimits(patientId: string, limits: Record<string, number>): boolean {
    const validated = ClinicalLimitsSchema.parse(limits);
    const res = db.prepare(`
      UPDATE users SET clinical_limits = ? WHERE id = ? AND role = 'PATIENT'
    `).run(JSON.stringify(validated), patientId);
    return res.changes > 0;
  }
};
