import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../schema.js";
import { config } from "../../config.js";
import {
  deleteStoredHealthRecordFiles,
  sanitizeFileName,
} from "../../services/healthRecords/fileProcessor.js";
import type { ExtractedKeyValue } from "../../services/healthRecords/keyValueExtractor.js";

export const HEALTH_RECORD_CATEGORIES = [
  "lab_report",
  "prescription",
  "imaging",
  "vaccine",
  "insurance",
  "other",
] as const;

export type HealthRecordCategory = (typeof HEALTH_RECORD_CATEGORIES)[number];

export interface HealthRecordDTO {
  id: number;
  title: string;
  category: HealthRecordCategory;
  recordDate: string;
  doctorName: string;
  tags: string[];
  notes: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  starred: boolean;
  extractedValues: ExtractedKeyValue[] | null;
  hasPreview: boolean;
  isLegacy: boolean;
  deletedAt: string | null;
  restoreExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeSharesCount: number;
}

export interface HealthRecordShareDTO {
  id: string;
  recordId: number;
  recipientLabel: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isActive: boolean;
  accessCount: number;
  lastAccessedAt: string | null;
  logs: Array<{
    id: number;
    accessedAt: string;
    action: string;
    ipAddress: string | null;
    userAgent: string | null;
  }>;
}

export interface ListHealthRecordsQuery {
  search?: string;
  category?: string;
  from?: string;
  to?: string;
  doctor?: string;
  starred?: boolean;
  deleted?: "exclude" | "only";
  sort?: "date_desc" | "date_asc" | "name_asc" | "created_desc";
  page?: number;
  limit?: number;
}

function mapLegacyCategory(raw: string): HealthRecordCategory {
  const s = (raw || "").toLowerCase();
  if (s.includes("lab")) return "lab_report";
  if (s.includes("prescrip") || s.includes("rx") || s.includes("med")) return "prescription";
  if (s.includes("imag") || s.includes("x-ray") || s.includes("xray") || s.includes("scan") || s.includes("mri") || s.includes("ct")) return "imaging";
  if (s.includes("vaccin") || s.includes("immuni")) return "vaccine";
  if (s.includes("insur") || s.includes("card") || s.includes("policy")) return "insurance";
  return "other";
}

function inferMimeFromFilename(nameOrPath: string): string {
  const ext = path.extname(nameOrPath || "").toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".heic" || ext === ".heif") return "image/heic";
  return "text/plain";
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function addDaysIso(isoOrNow: string | null, days: number): string {
  const base = isoOrNow ? new Date(isoOrNow) : new Date();
  const valid = Number.isNaN(base.getTime()) ? new Date() : base;
  return new Date(valid.getTime() + days * 86400_000).toISOString();
}

function mapRowToDTO(row: any, activeSharesCount = 0): HealthRecordDTO {
  return {
    id: Number(row.id),
    title: String(row.title),
    category: HEALTH_RECORD_CATEGORIES.includes(row.category)
      ? row.category
      : "other",
    recordDate: String(row.record_date),
    doctorName: String(row.doctor_name || ""),
    tags: parseJsonSafe<string[]>(row.tags, []),
    notes: String(row.notes || ""),
    mimeType: String(row.mime_type || "application/octet-stream"),
    sizeBytes: Number(row.size_bytes || 0),
    pageCount: Number(row.page_count || 1),
    starred: Boolean(row.starred),
    extractedValues: row.extracted_values
      ? parseJsonSafe<ExtractedKeyValue[] | null>(row.extracted_values, null)
      : null,
    hasPreview:
      Boolean(row.preview_path) ||
      ["application/pdf", "image/jpeg", "image/png", "text/plain"].includes(
        String(row.mime_type)
      ),
    isLegacy: row.legacy_record_id != null,
    deletedAt: row.deleted_at ?? null,
    restoreExpiresAt: row.deleted_at ? addDaysIso(row.deleted_at, 30) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at || row.created_at),
    activeSharesCount,
  };
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export const healthRecordRepository = {
  /**
   * Non-destructively mirrors existing legacy `records` rows for this user into `health_records`
   * so existing sample records appear immediately without breaking legacy `records` table checks.
   */
  syncLegacyRecordsForUser(userId: string) {
    const legacyRows = db
      .prepare(
        `SELECT r.id, r.name, r.category, r.file_path, r.created_at
         FROM records r
         WHERE r.user_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM health_records hr
             WHERE hr.user_id = r.user_id AND hr.legacy_record_id = r.id
           )`
      )
      .all(userId) as any[];

    if (legacyRows.length === 0) return;

    const insert = db.prepare(
      `INSERT OR IGNORE INTO health_records
       (user_id, title, category, record_date, doctor_name, tags, notes, file_path, mime_type, size_bytes, page_count, starred, legacy_record_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', '[]', '', ?, ?, ?, 1, 0, ?, ?, ?)`
    );

    for (const r of legacyRows) {
      const created = String(r.created_at || new Date().toISOString());
      const recordDate = created.slice(0, 10);
      const mimeType = inferMimeFromFilename(r.file_path || r.name);
      let sizeBytes = 0;
      try {
        const clean = path.basename(String(r.file_path || ""));
        const full = path.resolve(config.uploadsPath, clean);
        if (clean && fs.existsSync(full)) {
          sizeBytes = fs.statSync(full).size;
        }
      } catch {
        sizeBytes = 0;
      }

      insert.run(
        userId,
        sanitizeFileName(String(r.name || "Sample Health Record")),
        mapLegacyCategory(String(r.category || "")),
        recordDate,
        String(r.file_path || ""),
        mimeType,
        sizeBytes,
        Number(r.id),
        created,
        created
      );
    }
  },

  /**
   * Purges soft-deleted records whose 30-day undo window has expired.
   */
  purgeExpiredDeletedRecords(userId?: string) {
    const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
    const expired = userId
      ? (db
          .prepare(
            `SELECT id, file_path, preview_path, legacy_record_id
             FROM health_records
             WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?`
          )
          .all(userId, cutoff) as any[])
      : (db
          .prepare(
            `SELECT id, file_path, preview_path, legacy_record_id
             FROM health_records
             WHERE deleted_at IS NOT NULL AND deleted_at <= ?`
          )
          .all(cutoff) as any[]);

    for (const row of expired) {
      if (row.legacy_record_id == null) {
        deleteStoredHealthRecordFiles(row.file_path, row.preview_path);
      }
      db.prepare("DELETE FROM health_records WHERE id = ?").run(row.id);
    }
    return expired.length;
  },

  listRecords(userId: string, query: ListHealthRecordsQuery = {}) {
    this.syncLegacyRecordsForUser(userId);
    this.purgeExpiredDeletedRecords(userId);

    const where: string[] = ["hr.user_id = ?"];
    const params: any[] = [userId];

    if (query.deleted === "only") {
      where.push("hr.deleted_at IS NOT NULL");
    } else {
      where.push("hr.deleted_at IS NULL");
    }

    if (
      query.category &&
      query.category !== "all" &&
      HEALTH_RECORD_CATEGORIES.includes(query.category as HealthRecordCategory)
    ) {
      where.push("hr.category = ?");
      params.push(query.category);
    }

    if (query.starred) {
      where.push("hr.starred = 1");
    }

    if (query.doctor && query.doctor.trim()) {
      where.push("LOWER(hr.doctor_name) LIKE ?");
      params.push(`%${query.doctor.trim().toLowerCase()}%`);
    }

    if (query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from)) {
      where.push("hr.record_date >= ?");
      params.push(query.from);
    }

    if (query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to)) {
      where.push("hr.record_date <= ?");
      params.push(query.to);
    }

    if (query.search && query.search.trim()) {
      const q = `%${query.search.trim().toLowerCase()}%`;
      where.push(
        `(LOWER(hr.title) LIKE ? OR LOWER(hr.doctor_name) LIKE ? OR LOWER(hr.tags) LIKE ? OR LOWER(hr.notes) LIKE ? OR LOWER(COALESCE(hr.extracted_values, '')) LIKE ?)`
      );
      params.push(q, q, q, q, q);
    }

    const orderBy =
      query.sort === "date_asc"
        ? "hr.record_date ASC, hr.id ASC"
        : query.sort === "name_asc"
          ? "LOWER(hr.title) ASC, hr.id DESC"
          : query.sort === "created_desc"
            ? "hr.created_at DESC, hr.id DESC"
            : "hr.record_date DESC, hr.id DESC";

    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));
    const offset = (page - 1) * limit;

    const whereSql = where.join(" AND ");
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM health_records hr WHERE ${whereSql}`)
      .get(...params) as { cnt: number };
    const total = Number(totalRow?.cnt || 0);

    const rows = db
      .prepare(
        `SELECT hr.*,
                (SELECT COUNT(*) FROM health_record_shares s
                 WHERE s.record_id = hr.id AND s.revoked_at IS NULL AND s.expires_at > datetime('now')) AS active_shares_count
         FROM health_records hr
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as any[];

    // Category & status summary counts across non-deleted records for this user
    const catRows = db
      .prepare(
        `SELECT category, COUNT(*) AS cnt
         FROM health_records
         WHERE user_id = ? AND deleted_at IS NULL
         GROUP BY category`
      )
      .all(userId) as Array<{ category: string; cnt: number }>;

    const counts: Record<string, number> = {
      all: 0,
      lab_report: 0,
      prescription: 0,
      imaging: 0,
      vaccine: 0,
      insurance: 0,
      other: 0,
      starred: 0,
      deleted: 0,
    };

    for (const c of catRows) {
      if (c.category in counts) {
        counts[c.category] = Number(c.cnt);
      }
      counts.all += Number(c.cnt);
    }

    counts.starred = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM health_records WHERE user_id = ? AND deleted_at IS NULL AND starred = 1"
          )
          .get(userId) as any
      )?.cnt || 0
    );

    counts.deleted = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM health_records WHERE user_id = ? AND deleted_at IS NOT NULL"
          )
          .get(userId) as any
      )?.cnt || 0
    );

    const doctors = (
      db
        .prepare(
          `SELECT DISTINCT doctor_name
           FROM health_records
           WHERE user_id = ? AND deleted_at IS NULL AND TRIM(doctor_name) != ''
           ORDER BY LOWER(doctor_name) ASC`
        )
        .all(userId) as Array<{ doctor_name: string }>
    ).map((d) => d.doctor_name);

    const activeShareSummary = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM health_record_shares s
         JOIN health_records hr ON hr.id = s.record_id
         WHERE s.user_id = ? AND hr.deleted_at IS NULL AND s.revoked_at IS NULL AND s.expires_at > datetime('now')`
      )
      .get(userId) as { cnt: number };

    return {
      records: rows.map((r) => mapRowToDTO(r, Number(r.active_shares_count || 0))),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      counts,
      doctors,
      activeShareCount: Number(activeShareSummary?.cnt || 0),
    };
  },

  getRecordRow(userId: string, recordId: number, includeDeleted = false): any | null {
    this.syncLegacyRecordsForUser(userId);
    const sql = includeDeleted
      ? `SELECT hr.*,
                (SELECT COUNT(*) FROM health_record_shares s
                 WHERE s.record_id = hr.id AND s.revoked_at IS NULL AND s.expires_at > datetime('now')) AS active_shares_count
         FROM health_records hr
         WHERE hr.id = ? AND hr.user_id = ?`
      : `SELECT hr.*,
                (SELECT COUNT(*) FROM health_record_shares s
                 WHERE s.record_id = hr.id AND s.revoked_at IS NULL AND s.expires_at > datetime('now')) AS active_shares_count
         FROM health_records hr
         WHERE hr.id = ? AND hr.user_id = ? AND hr.deleted_at IS NULL`;
    return (db.prepare(sql).get(recordId, userId) as any) || null;
  },

  getRecord(userId: string, recordId: number, includeDeleted = false): HealthRecordDTO | null {
    const row = this.getRecordRow(userId, recordId, includeDeleted);
    if (!row) return null;
    return mapRowToDTO(row, Number(row.active_shares_count || 0));
  },

  createRecord(params: {
    userId: string;
    title: string;
    category: HealthRecordCategory;
    recordDate: string;
    doctorName?: string;
    tags?: string[];
    notes?: string;
    filePath: string;
    previewPath: string | null;
    mimeType: string;
    sizeBytes: number;
    pageCount?: number;
    starred?: boolean;
    extractedValues?: ExtractedKeyValue[] | null;
  }): HealthRecordDTO {
    const res = db
      .prepare(
        `INSERT INTO health_records
         (user_id, title, category, record_date, doctor_name, tags, notes, file_path, preview_path, mime_type, size_bytes, page_count, starred, extracted_values)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.userId,
        params.title.trim(),
        params.category,
        params.recordDate,
        (params.doctorName || "").trim(),
        JSON.stringify(params.tags || []),
        (params.notes || "").trim(),
        params.filePath,
        params.previewPath,
        params.mimeType,
        params.sizeBytes,
        params.pageCount ?? 1,
        params.starred ? 1 : 0,
        params.extractedValues ? JSON.stringify(params.extractedValues) : null
      );

    return this.getRecord(params.userId, Number(res.lastInsertRowid))!;
  },

  updateRecord(
    userId: string,
    recordId: number,
    patch: {
      title?: string;
      category?: HealthRecordCategory;
      recordDate?: string;
      doctorName?: string;
      tags?: string[];
      notes?: string;
      extractedValues?: ExtractedKeyValue[] | null;
    }
  ): HealthRecordDTO | null {
    const existing = this.getRecordRow(userId, recordId, false);
    if (!existing) return null;

    const title = patch.title !== undefined ? patch.title.trim() : existing.title;
    const category = patch.category ?? existing.category;
    const recordDate = patch.recordDate ?? existing.record_date;
    const doctorName =
      patch.doctorName !== undefined ? patch.doctorName.trim() : existing.doctor_name;
    const tags =
      patch.tags !== undefined ? JSON.stringify(patch.tags) : existing.tags;
    const notes = patch.notes !== undefined ? patch.notes.trim() : existing.notes;
    const extractedValues =
      patch.extractedValues !== undefined
        ? patch.extractedValues === null
          ? null
          : JSON.stringify(patch.extractedValues)
        : existing.extracted_values;

    db.prepare(
      `UPDATE health_records
       SET title = ?, category = ?, record_date = ?, doctor_name = ?, tags = ?, notes = ?, extracted_values = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`
    ).run(
      title,
      category,
      recordDate,
      doctorName,
      tags,
      notes,
      extractedValues,
      recordId,
      userId
    );

    return this.getRecord(userId, recordId);
  },

  setStarred(userId: string, recordId: number, starred: boolean): HealthRecordDTO | null {
    const res = db
      .prepare(
        `UPDATE health_records
         SET starred = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`
      )
      .run(starred ? 1 : 0, recordId, userId);

    if (res.changes === 0) return null;
    return this.getRecord(userId, recordId);
  },

  softDeleteRecord(userId: string, recordId: number): HealthRecordDTO | null {
    const existing = this.getRecordRow(userId, recordId, false);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE health_records
       SET deleted_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ?`
    ).run(nowIso, recordId, userId);

    return this.getRecord(userId, recordId, true);
  },

  restoreRecord(userId: string, recordId: number): HealthRecordDTO | null {
    this.purgeExpiredDeletedRecords(userId);
    const existing = this.getRecordRow(userId, recordId, true);
    if (!existing || !existing.deleted_at) return null;

    db.prepare(
      `UPDATE health_records
       SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ?`
    ).run(recordId, userId);

    return this.getRecord(userId, recordId, false);
  },

  purgeRecordPermanently(userId: string, recordId: number): boolean {
    const existing = this.getRecordRow(userId, recordId, true);
    if (!existing) return false;
    if (existing.legacy_record_id == null) {
      deleteStoredHealthRecordFiles(existing.file_path, existing.preview_path);
    }
    const res = db
      .prepare("DELETE FROM health_records WHERE id = ? AND user_id = ?")
      .run(recordId, userId);
    return res.changes > 0;
  },

  createShareLink(params: {
    userId: string;
    recordId: number;
    recipientLabel?: string;
    expiresInDays?: number;
  }): { share: HealthRecordShareDTO; rawToken: string } | null {
    const record = this.getRecordRow(params.userId, params.recordId, false);
    if (!record) return null;

    const days = Math.min(30, Math.max(1, Number(params.expiresInDays || 7)));
    const rawToken = crypto.randomBytes(24).toString("base64url");
    const tokenHash = hashToken(rawToken);
    const shareId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + days * 86400_000).toISOString();
    const recipientLabel = (params.recipientLabel || "Doctor").trim().slice(0, 80) || "Doctor";

    db.prepare(
      `INSERT INTO health_record_shares (id, record_id, user_id, token_hash, recipient_label, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(shareId, params.recordId, params.userId, tokenHash, recipientLabel, expiresAt);

    const shares = this.listSharesForRecord(params.userId, params.recordId);
    const created = shares.find((s) => s.id === shareId)!;
    return { share: created, rawToken };
  },

  listSharesForRecord(userId: string, recordId: number): HealthRecordShareDTO[] {
    const shares = db
      .prepare(
        `SELECT s.*
         FROM health_record_shares s
         JOIN health_records hr ON hr.id = s.record_id
         WHERE s.record_id = ? AND s.user_id = ? AND hr.deleted_at IS NULL
         ORDER BY s.created_at DESC`
      )
      .all(recordId, userId) as any[];

    const nowMs = Date.now();

    return shares.map((s) => {
      const logs = db
        .prepare(
          `SELECT id, accessed_at, action, ip_address, user_agent
           FROM health_record_share_logs
           WHERE share_id = ?
           ORDER BY accessed_at DESC, id DESC
           LIMIT 25`
        )
        .all(s.id) as any[];

      const isActive =
        !s.revoked_at && new Date(s.expires_at).getTime() > nowMs;

      return {
        id: String(s.id),
        recordId: Number(s.record_id),
        recipientLabel: String(s.recipient_label),
        expiresAt: String(s.expires_at),
        revokedAt: s.revoked_at ?? null,
        createdAt: String(s.created_at),
        isActive,
        accessCount: logs.length,
        lastAccessedAt: logs[0]?.accessed_at ?? null,
        logs: logs.map((l) => ({
          id: Number(l.id),
          accessedAt: String(l.accessed_at),
          action: String(l.action),
          ipAddress: l.ip_address ?? null,
          userAgent: l.user_agent ?? null,
        })),
      };
    });
  },

  revokeShareLink(userId: string, recordId: number, shareId: string): boolean {
    const res = db
      .prepare(
        `UPDATE health_record_shares
         SET revoked_at = CURRENT_TIMESTAMP
         WHERE id = ? AND record_id = ? AND user_id = ? AND revoked_at IS NULL`
      )
      .run(shareId, recordId, userId);
    return res.changes > 0;
  },

  resolveShareToken(
    rawToken: string,
    meta: { ipAddress?: string | null; userAgent?: string | null; action: string }
  ): {
    status: "ok" | "not_found" | "revoked" | "expired";
    record?: HealthRecordDTO;
    recordRow?: any;
    share?: {
      id: string;
      recipientLabel: string;
      expiresAt: string;
      patientFirstName: string;
    };
  } {
    const tokenHash = hashToken(rawToken);
    const share = db
      .prepare(
        `SELECT s.*, u.name AS patient_name
         FROM health_record_shares s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as any;

    if (!share) return { status: "not_found" };
    if (share.revoked_at) return { status: "revoked" };
    if (new Date(share.expires_at).getTime() <= Date.now()) {
      return { status: "expired" };
    }

    const recordRow = db
      .prepare(
        "SELECT * FROM health_records WHERE id = ? AND user_id = ? AND deleted_at IS NULL"
      )
      .get(share.record_id, share.user_id) as any;

    if (!recordRow) return { status: "not_found" };

    db.prepare(
      `INSERT INTO health_record_share_logs (share_id, record_id, ip_address, user_agent, action)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      share.id,
      recordRow.id,
      meta.ipAddress || null,
      meta.userAgent ? meta.userAgent.slice(0, 200) : null,
      meta.action
    );

    const firstName =
      String(share.patient_name || "Patient").trim().split(/\s+/)[0] || "Patient";

    return {
      status: "ok",
      record: mapRowToDTO(recordRow, 1),
      recordRow,
      share: {
        id: String(share.id),
        recipientLabel: String(share.recipient_label),
        expiresAt: String(share.expires_at),
        patientFirstName: firstName,
      },
    };
  },

  getInsights(userId: string) {
    this.syncLegacyRecordsForUser(userId);

    const labRows = db
      .prepare(
        `SELECT id, title, record_date, extracted_values
         FROM health_records
         WHERE user_id = ? AND deleted_at IS NULL AND category = 'lab_report'
         ORDER BY record_date ASC, id ASC`
      )
      .all(userId) as any[];

    const seriesMap = new Map<
      string,
      Array<{ recordId: number; date: string; value: number; unit: string; title: string }>
    >();

    for (const row of labRows) {
      const values = parseJsonSafe<ExtractedKeyValue[]>(row.extracted_values, []);
      if (!Array.isArray(values)) continue;
      for (const item of values) {
        const num = Number.parseFloat(String(item.value).replace(/[^\d.-]/g, ""));
        if (!Number.isFinite(num)) continue;
        const key = String(item.name || "").trim();
        if (!key) continue;
        const arr = seriesMap.get(key) || [];
        arr.push({
          recordId: Number(row.id),
          date: String(row.record_date),
          value: num,
          unit: String(item.unit || ""),
          title: String(row.title),
        });
        seriesMap.set(key, arr);
      }
    }

    const trends = Array.from(seriesMap.entries())
      .filter(([, points]) => points.length >= 2)
      .map(([metric, points]) => ({
        metric,
        unit: points[points.length - 1]?.unit || "",
        points: points.slice(-6),
      }));

    // Needs attention: check if HbA1c or Lipid or general lab report is older than 90/180 days
    const needsAttention: Array<{
      id: string;
      title: string;
      message: string;
      daysAgo: number;
    }> = [];

    const nowMs = Date.now();
    const latestLab = labRows[labRows.length - 1];
    if (latestLab) {
      const ageDays = Math.floor(
        (nowMs - new Date(latestLab.record_date).getTime()) / 86400_000
      );
      if (Number.isFinite(ageDays) && ageDays >= 90) {
        needsAttention.push({
          id: "routine-lab-check",
          title: "Routine lab follow-up",
          message: `Your latest lab report (${latestLab.title}) was ${ageDays} days ago. Ask your doctor if a repeat panel is due.`,
          daysAgo: ageDays,
        });
      }
    }

    // Emergency summary built from user's profile, contacts, and reminders
    const user = db
      .prepare(
        "SELECT id, name, age, conditions, allergies, dietary_restrictions, settings FROM users WHERE id = ?"
      )
      .get(userId) as any;

    const contacts = db
      .prepare("SELECT name, phone, relationship FROM contacts WHERE user_id = ?")
      .all(userId) as Array<{ name: string; phone: string; relationship: string }>;

    const medReminders = db
      .prepare(
        "SELECT label, time FROM reminders WHERE user_id = ? AND kind = 'Medicine' ORDER BY time"
      )
      .all(userId) as Array<{ label: string; time: string }>;

    const settings = parseJsonSafe<Record<string, any>>(user?.settings, {});

    const emergencySummary = {
      patientName: String(user?.name || "Patient"),
      age: user?.age ?? null,
      bloodGroup: typeof settings?.bloodGroup === "string" ? settings.bloodGroup : "Not recorded",
      allergies: parseJsonSafe<string[]>(user?.allergies, []),
      conditions: parseJsonSafe<string[]>(user?.conditions, []),
      medicines: medReminders.map((m) => `${m.label} (${m.time})`),
      emergencyContact: contacts[0] || null,
    };

    return {
      trends,
      needsAttention,
      emergencySummary,
    };
  },
};
