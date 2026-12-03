import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import {
  HEALTH_RECORD_CATEGORIES,
  healthRecordRepository,
  type HealthRecordCategory,
} from "../db/repositories/healthRecordRepository.js";
import {
  MAX_HEALTH_RECORD_BYTES,
  processAndStoreHealthRecordFile,
  readHealthRecordBytes,
  sanitizeFileName,
} from "../services/healthRecords/fileProcessor.js";
import {
  extractLabKeyValuesAssistive,
  type ExtractedKeyValue,
} from "../services/healthRecords/keyValueExtractor.js";

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_HEALTH_RECORD_BYTES,
    files: 1,
  },
});

function handleSingleUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    memoryUpload.single("file")(req, res, (err: any) => {
      if (!err) return resolve();
      if (err?.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({
          error: "File exceeds the 20 MB maximum size limit.",
          code: "FILE_TOO_LARGE",
        });
        return resolve();
      }
      res.status(400).json({
        error: err?.message || "Invalid file upload.",
        code: "UPLOAD_ERROR",
      });
      return resolve();
    });
  });
}

const extractedValueSchema = z.object({
  name: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(40),
  unit: z.string().trim().max(24).optional(),
  status: z.enum(["normal", "high", "low", "unknown"]).optional(),
  verified: z.boolean().optional(),
});

const updateMetadataSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    category: z.enum(HEALTH_RECORD_CATEGORIES).optional(),
    recordDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format")
      .optional(),
    doctorName: z.string().trim().max(120).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    notes: z.string().trim().max(4000).optional(),
    extractedValues: z.array(extractedValueSchema).max(20).nullable().optional(),
  })
  .strict();

const createShareSchema = z
  .object({
    recipientLabel: z.string().trim().min(1).max(80).optional(),
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

function parseIdParam(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseTagsInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((t) => String(t).trim())
            .filter(Boolean)
            .slice(0, 20);
        }
      } catch {
        // fall through to comma split
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function parseExtractedValuesInput(raw: unknown): ExtractedKeyValue[] | null {
  if (!raw) return null;
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = z.array(extractedValueSchema).max(20).safeParse(arr);
  return parsed.success ? parsed.data : null;
}

export function createPatientHealthRecordsRouter(): Router {
  const router = Router();

  // GET /api/patient/health-records
  router.get("/", (req: Request, res: Response) => {
    const userId = req.user!.id;
    const q = req.query;
    const result = healthRecordRepository.listRecords(userId, {
      search: typeof q.search === "string" ? q.search : undefined,
      category: typeof q.category === "string" ? q.category : undefined,
      from: typeof q.from === "string" ? q.from : undefined,
      to: typeof q.to === "string" ? q.to : undefined,
      doctor: typeof q.doctor === "string" ? q.doctor : undefined,
      starred: q.starred === "true" || q.starred === "1",
      deleted: q.deleted === "only" ? "only" : "exclude",
      sort:
        q.sort === "date_asc" ||
        q.sort === "name_asc" ||
        q.sort === "created_desc" ||
        q.sort === "date_desc"
          ? q.sort
          : "date_desc",
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 25,
    });
    res.json(result);
  });

  // GET /api/patient/health-records/insights
  router.get("/insights", (req: Request, res: Response) => {
    const insights = healthRecordRepository.getInsights(req.user!.id);
    res.json(insights);
  });

  // POST /api/patient/health-records/extract (assistive lab value extraction before saving)
  router.post("/extract", async (req: Request, res: Response) => {
    await handleSingleUpload(req, res);
    if (res.headersSent) return;

    if (!req.file) {
      return res.status(400).json({ error: "No file provided for extraction" });
    }

    const text =
      req.file.mimetype === "text/plain"
        ? req.file.buffer.toString("utf8")
        : req.file.mimetype === "application/pdf"
          ? req.file.buffer
              .toString("latin1")
              .replace(/[^\x20-\x7E\r\n]/g, " ")
              .replace(/\s+/g, " ")
              .trim()
          : "";

    const result = await extractLabKeyValuesAssistive({
      text,
      imageBytes: req.file.mimetype.startsWith("image/") ? req.file.buffer : undefined,
      mimeType: req.file.mimetype,
      title: typeof req.body?.title === "string" ? req.body.title : req.file.originalname,
    });
    res.json(result);
  });

  // GET /api/patient/health-records/:id
  router.get("/:id", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const record = healthRecordRepository.getRecord(req.user!.id, recordId);
    if (!record) return res.status(404).json({ error: "Health record not found" });

    const shares = healthRecordRepository.listSharesForRecord(req.user!.id, recordId);
    res.json({ record, shares });
  });

  // POST /api/patient/health-records (multipart upload)
  router.post("/", async (req: Request, res: Response) => {
    await handleSingleUpload(req, res);
    if (res.headersSent) return;

    if (!req.file) {
      return res.status(400).json({
        error: "Please select a PDF, JPG, PNG, HEIC, or TXT file (max 20 MB).",
        code: "MISSING_FILE",
      });
    }

    try {
      const pageCountRaw = Number(req.body?.pageCount);
      const processed = await processAndStoreHealthRecordFile({
        userId: req.user!.id,
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        declaredMime: req.file.mimetype,
        pageCountOverride: Number.isFinite(pageCountRaw) && pageCountRaw > 0 ? pageCountRaw : undefined,
      });

      const rawCategory = String(req.body?.category || "other").trim();
      const category: HealthRecordCategory = HEALTH_RECORD_CATEGORIES.includes(
        rawCategory as HealthRecordCategory
      )
        ? (rawCategory as HealthRecordCategory)
        : "other";

      const rawDate = String(req.body?.recordDate || "").trim();
      const recordDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Date().toISOString().slice(0, 10);

      const title =
        String(req.body?.title || "").trim() ||
        processed.sanitizedOriginalName.replace(/\.[^.]+$/, "") ||
        "Health record";

      const doctorName = String(req.body?.doctorName || "").trim().slice(0, 120);
      const notes = String(req.body?.notes || "").trim().slice(0, 4000);
      const tags = parseTagsInput(req.body?.tags);
      let extractedValues = parseExtractedValuesInput(req.body?.extractedValues);

      // Optional assistive extraction on upload when requested and no user-reviewed values were sent
      let extractionNotice: string | null = null;
      if (
        !extractedValues &&
        req.body?.autoExtract === "true" &&
        category === "lab_report"
      ) {
        const extraction = await extractLabKeyValuesAssistive({
          text: processed.extractedTextSnippet,
          title,
        });
        if (extraction.candidates.length > 0) {
          extractedValues = extraction.candidates;
          extractionNotice = extraction.notice;
        }
      }

      const created = healthRecordRepository.createRecord({
        userId: req.user!.id,
        title: title.slice(0, 160),
        category,
        recordDate,
        doctorName,
        tags,
        notes,
        filePath: processed.storedRelativePath,
        previewPath: processed.previewRelativePath,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        pageCount: processed.pageCount,
        starred: req.body?.starred === "true" || req.body?.starred === true,
        extractedValues,
      });

      res.status(201).json({
        record: created,
        extractionNotice,
      });
    } catch (err: any) {
      res.status(400).json({
        error: err?.message || "Could not process uploaded file.",
        code: "INVALID_FILE",
      });
    }
  });

  // PATCH /api/patient/health-records/:id (update metadata)
  router.patch("/:id", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const parsed = updateMetadataSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid metadata update",
        details: parsed.error.issues,
      });
    }

    const updated = healthRecordRepository.updateRecord(
      req.user!.id,
      recordId,
      parsed.data
    );
    if (!updated) return res.status(404).json({ error: "Health record not found" });

    res.json({ record: updated });
  });

  // PATCH /api/patient/health-records/:id/star
  router.patch("/:id/star", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const existing = healthRecordRepository.getRecord(req.user!.id, recordId);
    if (!existing) return res.status(404).json({ error: "Health record not found" });

    const nextStarred =
      typeof req.body?.starred === "boolean" ? req.body.starred : !existing.starred;

    const updated = healthRecordRepository.setStarred(
      req.user!.id,
      recordId,
      nextStarred
    );
    res.json({ record: updated });
  });

  // DELETE /api/patient/health-records/:id (soft delete with 30-day undo)
  router.delete("/:id", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const deleted = healthRecordRepository.softDeleteRecord(req.user!.id, recordId);
    if (!deleted) return res.status(404).json({ error: "Health record not found" });

    res.json({
      ok: true,
      record: deleted,
      undoDays: 30,
    });
  });

  // POST /api/patient/health-records/:id/restore
  router.post("/:id/restore", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const restored = healthRecordRepository.restoreRecord(req.user!.id, recordId);
    if (!restored) {
      return res.status(404).json({
        error: "Deleted record not found or 30-day restore window has expired.",
      });
    }

    res.json({ ok: true, record: restored });
  });

  // GET /api/patient/health-records/:id/download
  router.get("/:id/download", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const row = healthRecordRepository.getRecordRow(req.user!.id, recordId, false);
    if (!row) return res.status(404).json({ error: "Health record not found" });

    try {
      const bytes = readHealthRecordBytes({
        relativePath: row.file_path,
        isLegacy: row.legacy_record_id != null,
      });
      const extByMime: Record<string, string> = {
        "application/pdf": ".pdf",
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/heic": ".heic",
        "text/plain": ".txt",
      };
      const baseName = sanitizeFileName(String(row.title || "health-record"));
      const ext = extByMime[String(row.mime_type)] || "";
      const fileName = baseName.toLowerCase().endsWith(ext) ? baseName : `${baseName}${ext}`;

      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", row.mime_type || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
      );
      res.send(bytes);
    } catch {
      res.status(404).json({ error: "Record file could not be read." });
    }
  });

  // GET /api/patient/health-records/:id/preview
  router.get("/:id/preview", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const row = healthRecordRepository.getRecordRow(req.user!.id, recordId, false);
    if (!row) return res.status(404).json({ error: "Health record not found" });

    try {
      const usePreview = Boolean(row.preview_path);
      const bytes = readHealthRecordBytes({
        relativePath: usePreview ? row.preview_path : row.file_path,
        isLegacy: !usePreview && row.legacy_record_id != null,
      });
      const contentType = usePreview
        ? "image/jpeg"
        : row.mime_type || "application/octet-stream";

      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Disposition", "inline");
      res.send(bytes);
    } catch {
      res.status(404).json({ error: "Preview is unavailable for this record." });
    }
  });

  // GET /api/patient/health-records/:id/shares
  router.get("/:id/shares", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const record = healthRecordRepository.getRecord(req.user!.id, recordId);
    if (!record) return res.status(404).json({ error: "Health record not found" });

    const shares = healthRecordRepository.listSharesForRecord(req.user!.id, recordId);
    res.json({ shares });
  });

  // POST /api/patient/health-records/:id/shares
  router.post("/:id/shares", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const parsed = createShareSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid share link options",
        details: parsed.error.issues,
      });
    }

    const created = healthRecordRepository.createShareLink({
      userId: req.user!.id,
      recordId,
      recipientLabel: parsed.data.recipientLabel,
      expiresInDays: parsed.data.expiresInDays ?? 7,
    });
    if (!created) return res.status(404).json({ error: "Health record not found" });

    res.status(201).json({
      share: created.share,
      token: created.rawToken,
      shareUrl: `/api/shared/health-records/${created.rawToken}/view`,
    });
  });

  // DELETE /api/patient/health-records/:id/shares/:shareId
  router.delete("/:id/shares/:shareId", (req: Request, res: Response) => {
    const recordId = parseIdParam(String(req.params.id));
    if (!recordId) return res.status(400).json({ error: "Invalid record ID" });

    const shareId = String(req.params.shareId || "").trim();
    if (!shareId) return res.status(400).json({ error: "Invalid share ID" });

    const ok = healthRecordRepository.revokeShareLink(req.user!.id, recordId, shareId);
    if (!ok) return res.status(404).json({ error: "Active share link not found" });

    res.json({ ok: true });
  });

  return router;
}

function escapeHtml(input: string): string {
  return String(input || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function createSharedHealthRecordsRouter(): Router {
  const router = Router();

  function handleShareError(status: "not_found" | "revoked" | "expired", res: Response) {
    if (status === "revoked") {
      return res.status(410).json({ error: "This share link has been revoked by the patient." });
    }
    if (status === "expired") {
      return res.status(410).json({ error: "This share link has expired." });
    }
    return res.status(404).json({ error: "Shared record not found." });
  }

  router.get("/:token/view", (req: Request, res: Response) => {
    const token = String(req.params.token || "").trim();
    const resolved = healthRecordRepository.resolveShareToken(token, {
      ipAddress: req.ip || null,
      userAgent: req.get("user-agent") || null,
      action: "view",
    });

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (resolved.status !== "ok" || !resolved.record || !resolved.share) {
      const statusCode = resolved.status === "not_found" ? 404 : 410;
      const msg =
        resolved.status === "revoked"
          ? "This share link has been revoked by the patient."
          : resolved.status === "expired"
            ? "This share link has expired."
            : "Shared health record not found.";
      return res.status(statusCode).send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nutronics Shared Record</title>
<style>body{font-family:system-ui,sans-serif;background:#F9FBF9;color:#173E39;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px}
.card{max-width:460px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:28px;text-align:center}</style>
</head><body><div class="card"><h2>Link unavailable</h2><p>${escapeHtml(msg)}</p></div></body></html>`);
    }

    const r = resolved.record;
    const s = resolved.share;
    const safeToken = encodeURIComponent(token);
    const valuesHtml =
      r.extractedValues && r.extractedValues.length > 0
        ? `<div class="box"><strong>Key lab values</strong><p>${escapeHtml(
            r.extractedValues.map((v) => `${v.name}: ${v.value}${v.unit ? ` ${v.unit}` : ""}`).join(" · ")
          )}</p></div>`
        : "";
    const notesHtml = r.notes ? `<div class="box"><strong>Patient notes</strong><p>${escapeHtml(r.notes)}</p></div>` : "";
    const previewHtml = r.mimeType.startsWith("image/")
      ? `<img src="/api/shared/health-records/${safeToken}/preview" alt="${escapeHtml(r.title)}" style="max-width:100%;border-radius:12px;border:1px solid #E2E8F0" />`
      : r.mimeType === "application/pdf"
        ? `<iframe src="/api/shared/health-records/${safeToken}/preview" title="Shared document preview" style="width:100%;height:520px;border:1px solid #E2E8F0;border-radius:12px"></iframe>`
        : `<p><a class="btn" href="/api/shared/health-records/${safeToken}/preview">Open preview</a></p>`;

    res.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(r.title)} · Nutronics Shared Record</title>
<style>body{font-family:system-ui,sans-serif;background:#F9FBF9;color:#173E39;margin:0;padding:24px}
.wrap{max-width:780px;margin:0 auto;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px}
.pill{display:inline-block;background:#EBF7F2;color:#0F5D4B;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px}
.meta{color:#64748B;font-size:13px;margin:8px 0 16px}.box{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:12px;margin:12px 0;font-size:13px}
.btn{display:inline-block;background:#0F5D4B;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;font-size:13px;margin-top:12px}</style>
</head><body><div class="wrap">
<span class="pill">Shared with ${escapeHtml(s.recipientLabel)} · Expires ${escapeHtml(s.expiresAt.slice(0, 10))}</span>
<h1 style="margin:12px 0 4px;font-size:22px">${escapeHtml(r.title)}</h1>
<div class="meta">Patient: ${escapeHtml(s.patientFirstName)} · Date: ${escapeHtml(r.recordDate)}${r.doctorName ? ` · Doctor: ${escapeHtml(r.doctorName)}` : ""}</div>
${valuesHtml}${notesHtml}${previewHtml}
<div><a class="btn" href="/api/shared/health-records/${safeToken}/download">Download original file</a></div>
</div></body></html>`);
  });

  router.get("/:token", (req: Request, res: Response) => {
    const token = String(req.params.token || "").trim();
    if (!token) return res.status(400).json({ error: "Invalid share token" });

    const resolved = healthRecordRepository.resolveShareToken(token, {
      ipAddress: req.ip || null,
      userAgent: req.get("user-agent") || null,
      action: "view",
    });

    if (resolved.status !== "ok" || !resolved.record || !resolved.share) {
      return handleShareError(
        resolved.status === "ok" ? "not_found" : resolved.status,
        res
      );
    }

    res.json({
      share: resolved.share,
      record: {
        id: resolved.record.id,
        title: resolved.record.title,
        category: resolved.record.category,
        recordDate: resolved.record.recordDate,
        doctorName: resolved.record.doctorName,
        tags: resolved.record.tags,
        notes: resolved.record.notes,
        mimeType: resolved.record.mimeType,
        sizeBytes: resolved.record.sizeBytes,
        pageCount: resolved.record.pageCount,
        extractedValues: resolved.record.extractedValues,
        hasPreview: resolved.record.hasPreview,
      },
    });
  });

  router.get("/:token/preview", (req: Request, res: Response) => {
    const token = String(req.params.token || "").trim();
    const resolved = healthRecordRepository.resolveShareToken(token, {
      ipAddress: req.ip || null,
      userAgent: req.get("user-agent") || null,
      action: "preview",
    });
    if (resolved.status !== "ok" || !resolved.recordRow) {
      return handleShareError(
        resolved.status === "ok" ? "not_found" : resolved.status,
        res
      );
    }

    try {
      const row = resolved.recordRow;
      const usePreview = Boolean(row.preview_path);
      const bytes = readHealthRecordBytes({
        relativePath: usePreview ? row.preview_path : row.file_path,
        isLegacy: !usePreview && row.legacy_record_id != null,
      });
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", usePreview ? "image/jpeg" : row.mime_type);
      res.setHeader("Content-Disposition", "inline");
      res.send(bytes);
    } catch {
      res.status(404).json({ error: "Preview unavailable." });
    }
  });

  router.get("/:token/download", (req: Request, res: Response) => {
    const token = String(req.params.token || "").trim();
    const resolved = healthRecordRepository.resolveShareToken(token, {
      ipAddress: req.ip || null,
      userAgent: req.get("user-agent") || null,
      action: "download",
    });
    if (resolved.status !== "ok" || !resolved.recordRow) {
      return handleShareError(
        resolved.status === "ok" ? "not_found" : resolved.status,
        res
      );
    }

    try {
      const row = resolved.recordRow;
      const bytes = readHealthRecordBytes({
        relativePath: row.file_path,
        isLegacy: row.legacy_record_id != null,
      });
      const baseName = sanitizeFileName(String(row.title || "shared-record"));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", row.mime_type || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(baseName)}`
      );
      res.send(bytes);
    } catch {
      res.status(404).json({ error: "File unavailable." });
    }
  });

  return router;
}
