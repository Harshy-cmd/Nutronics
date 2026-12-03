import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import {
  PROGRESS_PHOTO_CATEGORIES,
  progressRepository,
  type ProgressPhotoCategory,
} from "../db/repositories/progressRepository.js";
import {
  MAX_PROGRESS_PHOTO_BYTES,
  processAndStoreProgressPhoto,
  readProgressPhotoBytes,
} from "../services/progress/photoProcessor.js";

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PROGRESS_PHOTO_BYTES,
    files: 1,
  },
});

function handlePhotoUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve) => {
    photoUpload.single("file")(req, res, (err: any) => {
      if (!err) return resolve();
      if (err?.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({
          error: "Photo exceeds the 15 MB maximum limit.",
          code: "FILE_TOO_LARGE",
        });
        return resolve();
      }
      res.status(400).json({
        error: err?.message || "Invalid photo upload.",
        code: "UPLOAD_ERROR",
      });
      return resolve();
    });
  });
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  if (parsed.toISOString().slice(0, 10) !== dateStr) return false;
  // Reject dates before 1900 or more than 1 day in the future (timezone tolerance)
  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  return dateStr >= "1900-01-01" && dateStr <= tomorrow;
}

const entryPayloadSchema = z
  .object({
    date: z
      .string()
      .refine(isValidIsoDate, "Date must be a valid YYYY-MM-DD (not in the future)")
      .optional(),
    weight: z
      .number({ invalid_type_error: "Weight must be a number" })
      .min(20, "Weight must be between 20 and 350 kg")
      .max(350, "Weight must be between 20 and 350 kg")
      .nullable()
      .optional(),
    water: z
      .number({ invalid_type_error: "Water must be a number" })
      .min(0, "Water must be between 0 and 10,000 ml")
      .max(10000, "Water must be between 0 and 10,000 ml")
      .nullable()
      .optional(),
    calories: z
      .number({ invalid_type_error: "Calories must be a number" })
      .min(0, "Calories must be between 0 and 10,000 kcal")
      .max(10000, "Calories must be between 0 and 10,000 kcal")
      .nullable()
      .optional(),
    systolic: z
      .number({ invalid_type_error: "Systolic BP must be a number" })
      .min(50, "Systolic BP must be between 50 and 260 mmHg")
      .max(260, "Systolic BP must be between 50 and 260 mmHg")
      .nullable()
      .optional(),
    diastolic: z
      .number({ invalid_type_error: "Diastolic BP must be a number" })
      .min(30, "Diastolic BP must be between 30 and 160 mmHg")
      .max(160, "Diastolic BP must be between 30 and 160 mmHg")
      .nullable()
      .optional(),
    glucose: z
      .number({ invalid_type_error: "Fasting glucose must be a number" })
      .min(20, "Fasting glucose must be between 20 and 600 mg/dL")
      .max(600, "Fasting glucose must be between 20 and 600 mg/dL")
      .nullable()
      .optional(),
    meals: z.number().int().min(0).max(20).nullable().optional(),
    adherence: z.number().min(0).max(100).nullable().optional(),
    symptomChips: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    notes: z.string().trim().max(1000, "Notes must be 1000 characters or fewer").optional(),
    symptoms: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      typeof data.systolic === "number" &&
      typeof data.diastolic === "number" &&
      data.diastolic >= data.systolic
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["diastolic"],
        message: "Diastolic BP must be lower than systolic BP",
      });
    }
  });

const goalsSchema = z
  .object({
    weightTargetKg: z.number().min(20).max(350).optional(),
    weightMinKg: z.number().min(20).max(350).optional(),
    weightMaxKg: z.number().min(20).max(350).optional(),
    waterTargetMl: z.number().int().min(250).max(10000).optional(),
    caloriesTarget: z.number().int().min(500).max(8000).optional(),
    caloriesMin: z.number().int().min(500).max(8000).optional(),
    caloriesMax: z.number().int().min(500).max(8000).optional(),
    systolicMax: z.number().int().min(80).max(220).optional(),
    diastolicMax: z.number().int().min(40).max(140).optional(),
    glucoseMin: z.number().min(40).max(300).optional(),
    glucoseMax: z.number().min(60).max(400).optional(),
  })
  .strict();

export function createProgressRouter(): Router {
  const router = Router();

  // GET /api/patient/progress (backward-compatible { logs } + summary + goals)
  router.get("/", (req: Request, res: Response) => {
    const userId = req.user!.id;
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const logs = progressRepository.listEntries(userId, { from, to });
    const summary = progressRepository.getSummary(userId, { from, to });
    const goals = summary.goals;
    res.json({ logs, summary, goals });
  });

  // POST /api/patient/progress (backward-compatible check-in endpoint)
  router.post("/", (req: Request, res: Response) => {
    const parsed = entryPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid progress values",
        details: parsed.error.issues,
      });
    }
    const targetDate = parsed.data.date || new Date().toISOString().slice(0, 10);
    const existing = progressRepository.getEntry(req.user!.id, targetDate);
    const mergedSys = parsed.data.systolic !== undefined ? parsed.data.systolic : existing?.systolic;
    const mergedDia = parsed.data.diastolic !== undefined ? parsed.data.diastolic : existing?.diastolic;
    if (typeof mergedSys === "number" && typeof mergedDia === "number" && mergedDia >= mergedSys) {
      return res.status(400).json({ error: "Diastolic BP must be lower than systolic BP" });
    }

    const log = progressRepository.upsertEntry(req.user!.id, targetDate, parsed.data, {
      partial: true,
    });
    res.json({ log });
  });

  // GET /api/patient/progress/entries
  router.get("/entries", (req: Request, res: Response) => {
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    if (from && !isValidIsoDate(from)) {
      return res.status(400).json({ error: "Invalid 'from' date" });
    }
    if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return res.status(400).json({ error: "Invalid 'to' date" });
    }
    const entries = progressRepository.listEntries(req.user!.id, { from, to });
    res.json({ entries });
  });

  // PUT /api/patient/progress/entries/:date (full upsert / backfill)
  router.put("/entries/:date", (req: Request, res: Response) => {
    const date = String(req.params.date || "");
    if (!isValidIsoDate(date)) {
      return res.status(400).json({ error: "Date must be a valid YYYY-MM-DD (not in the future)" });
    }
    const parsed = entryPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid progress values",
        details: parsed.error.issues,
      });
    }
    const entry = progressRepository.upsertEntry(req.user!.id, date, parsed.data, {
      partial: false,
    });
    res.json({ entry });
  });

  // PATCH /api/patient/progress/entries/:date (partial update for quick tiles)
  router.patch("/entries/:date", (req: Request, res: Response) => {
    const date = String(req.params.date || "");
    if (!isValidIsoDate(date)) {
      return res.status(400).json({ error: "Date must be a valid YYYY-MM-DD (not in the future)" });
    }
    const parsed = entryPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid progress values",
        details: parsed.error.issues,
      });
    }
    const existing = progressRepository.getEntry(req.user!.id, date);
    const mergedSys = parsed.data.systolic !== undefined ? parsed.data.systolic : existing?.systolic;
    const mergedDia = parsed.data.diastolic !== undefined ? parsed.data.diastolic : existing?.diastolic;
    if (typeof mergedSys === "number" && typeof mergedDia === "number" && mergedDia >= mergedSys) {
      return res.status(400).json({ error: "Diastolic BP must be lower than systolic BP" });
    }
    const entry = progressRepository.upsertEntry(req.user!.id, date, parsed.data, {
      partial: true,
    });
    res.json({ entry });
  });

  // DELETE /api/patient/progress/entries/:date
  router.delete("/entries/:date", (req: Request, res: Response) => {
    const date = String(req.params.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: "Invalid date format" });
    }
    const deleted = progressRepository.deleteEntry(req.user!.id, date);
    if (!deleted) return res.status(404).json({ error: "Entry not found for that date" });
    res.json({ ok: true });
  });

  // GET /api/patient/progress/summary
  router.get("/summary", (req: Request, res: Response) => {
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const summary = progressRepository.getSummary(req.user!.id, { from, to });
    res.json(summary);
  });

  // GET /api/patient/progress/goals
  router.get("/goals", (req: Request, res: Response) => {
    const goals = progressRepository.getGoals(req.user!.id);
    res.json({ goals });
  });

  // PUT /api/patient/progress/goals
  router.put("/goals", (req: Request, res: Response) => {
    const parsed = goalsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid goal settings",
        details: parsed.error.issues,
      });
    }
    const goals = progressRepository.upsertGoals(req.user!.id, parsed.data);
    res.json({ goals });
  });

  // GET /api/patient/progress/photos
  router.get("/photos", (req: Request, res: Response) => {
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const photos = progressRepository.listPhotos(req.user!.id, category);
    res.json({ photos });
  });

  // POST /api/patient/progress/photos
  router.post("/photos", async (req: Request, res: Response) => {
    await handlePhotoUpload(req, res);
    if (res.headersSent) return;

    if (!req.file) {
      return res.status(400).json({ error: "Please choose a JPG, PNG, or HEIC photo (max 15 MB)." });
    }

    const rawDate = String(req.body?.photoDate || new Date().toISOString().slice(0, 10)).trim();
    if (!isValidIsoDate(rawDate)) {
      return res.status(400).json({ error: "Photo date must be YYYY-MM-DD (not in the future)." });
    }

    const rawCat = String(req.body?.category || "front").trim();
    const category: ProgressPhotoCategory = PROGRESS_PHOTO_CATEGORIES.includes(
      rawCat as ProgressPhotoCategory
    )
      ? (rawCat as ProgressPhotoCategory)
      : "front";

    try {
      const processed = await processAndStoreProgressPhoto({
        userId: req.user!.id,
        buffer: req.file.buffer,
        originalName: req.file.originalname,
      });

      const photo = progressRepository.createPhoto({
        userId: req.user!.id,
        photoDate: rawDate,
        category,
        note: typeof req.body?.note === "string" ? req.body.note : "",
        filePath: processed.storedRelativePath,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
      });

      res.status(201).json({ photo });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Could not process uploaded photo." });
    }
  });

  // GET /api/patient/progress/photos/:id/file (authenticated private image stream)
  router.get("/photos/:id/file", (req: Request, res: Response) => {
    const rawId = String(req.params.id || "");
    if (!/^\d+$/.test(rawId)) return res.status(400).json({ error: "Invalid photo ID" });
    const row = progressRepository.getPhotoRow(req.user!.id, Number(rawId));
    if (!row) return res.status(404).json({ error: "Photo not found" });

    try {
      const bytes = readProgressPhotoBytes(row.file_path);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("Content-Type", row.mime_type || "image/jpeg");
      res.setHeader("Content-Disposition", "inline");
      res.send(bytes);
    } catch {
      res.status(404).json({ error: "Photo file not found" });
    }
  });

  // DELETE /api/patient/progress/photos/:id
  router.delete("/photos/:id", (req: Request, res: Response) => {
    const rawId = String(req.params.id || "");
    if (!/^\d+$/.test(rawId)) return res.status(400).json({ error: "Invalid photo ID" });
    const ok = progressRepository.deletePhoto(req.user!.id, Number(rawId));
    if (!ok) return res.status(404).json({ error: "Photo not found" });
    res.json({ ok: true });
  });

  // DELETE /api/patient/progress/photos (delete all photos for logged-in user)
  router.delete("/photos", (req: Request, res: Response) => {
    const deletedCount = progressRepository.deleteAllPhotos(req.user!.id);
    res.json({ ok: true, deletedCount });
  });

  return router;
}
