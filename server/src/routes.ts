import type { Express } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db/schema.js";
import { auth, roles } from "./middleware/auth.js";
import { chatRepository } from "./db/repositories/chatRepository.js";
import { escapeCsvCell } from "./utils/csv.js";
import {
  deleteUserFromSupabase,
  patchUserDetailsInSupabase,
  syncUsersFromSupabase,
  syncGoogleIdToSupabase,
  upsertStaffUserToSupabase,
} from "./services/supabaseUserSync.js";

const all = (sql: string, ...args: any[]) => db.prepare(sql).all(...args);
const get = (sql: string, ...args: any[]) =>
  db.prepare(sql).get(...args) as any;
const change = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

export function attachRoutes(app: Express) {
  app.use("/api/doctor", auth, roles("DOCTOR"));
  app.get("/api/doctor/dashboard", (req, res) => {
    const doctorId = req.user?.id;
    const patients = all(
      `SELECT u.id, u.name, u.age, u.conditions 
       FROM users u 
       JOIN doctor_patient_assignments dpa ON dpa.patient_id = u.id 
       WHERE dpa.doctor_id = ? AND u.role = 'PATIENT' AND u.active = 1`,
      doctorId,
    ).map((p: any) => {
      const recentLogs = all(
        "SELECT adherence FROM logs WHERE user_id=? AND adherence IS NOT NULL ORDER BY date DESC LIMIT 14",
        p.id,
      ) as Array<{ adherence: number }>;
      let adherenceTrend: number | null = null;
      if (recentLogs.length >= 14) {
        const current7 = recentLogs.slice(0, 7).reduce((sum, r) => sum + Number(r.adherence || 0), 0) / 7;
        const prev7 = recentLogs.slice(7, 14).reduce((sum, r) => sum + Number(r.adherence || 0), 0) / 7;
        adherenceTrend = Math.round(current7 - prev7);
      }
      return {
        ...p,
        conditions: JSON.parse(p.conditions || "[]"),
        adherence: recentLogs[0]?.adherence ?? 0,
        adherenceTrend,
        lastActive: get("SELECT MAX(date) d FROM logs WHERE user_id=?", p.id)?.d,
        sos: !!get(
          "SELECT id FROM sos WHERE user_id=? AND created_at>=datetime('now','-7 days')",
          p.id,
        ),
      };
    });
    const sosRow = get(
      `SELECT COUNT(*) AS n
       FROM sos s
       JOIN doctor_patient_assignments dpa ON dpa.patient_id = s.user_id
       JOIN users u ON u.id = s.user_id
       WHERE dpa.doctor_id = ? AND u.role = 'PATIENT' AND u.active = 1 AND s.created_at >= datetime('now','-7 days')`,
      doctorId,
    );
    res.json({
      patients,
      sosCount: Number(sosRow?.n || 0),
      queue: doctorId ? chatRepository.getDoctorPendingReviewCount(doctorId) : 0,
    });
  });

  app.get("/api/doctor/patients/:id", (req, res) => {
    const doctorId = req.user?.id;
    const assignment = get(
      "SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?",
      doctorId,
      req.params.id,
    );
    if (!assignment) {
      return res.status(403).json({ error: "Doctor is not assigned to this patient" });
    }

    const patient = get(
      "SELECT id,name,email,age,conditions,allergies FROM users WHERE id=? AND role='PATIENT'",
      req.params.id,
    );
    if (!patient) return res.status(404).json({ error: "Patient not found" });
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id) VALUES(?,?,?,?)",
      req.user!.id,
      "patient_dossier_read",
      "patient",
      patient.id,
    );
    patient.conditions = JSON.parse(patient.conditions || "[]");
    try {
      patient.allergies = JSON.parse(patient.allergies || "[]");
    } catch {
      patient.allergies = [];
    }

    const meals = all(
      "SELECT * FROM meals WHERE user_id=? ORDER BY day",
      patient.id,
    );

    const dayBuckets = Array.from({ length: 7 }, (_, day) => ({
      day,
      calories: 0,
      sugarG: 0,
      sodiumMg: 0,
      mealCount: 0,
    }));

    let mealNutritionRows: Array<{ day: number; calories: number; sugarG: number; sodiumMg: number }> = [];
    try {
      mealNutritionRows = all(
        `SELECT mi.day,
                COALESCE(f.calories, 0) * COALESCE(mi.quantity, 1) AS calories,
                COALESCE(f.sugarG, 0) * COALESCE(mi.quantity, 1) AS sugarG,
                COALESCE(f.sodiumMg, 0) * COALESCE(mi.quantity, 1) AS sodiumMg
         FROM meal_items mi
         LEFT JOIN foods f ON f.id = mi.food_id
         WHERE mi.user_id = ?`,
        patient.id,
      ) as Array<{ day: number; calories: number; sugarG: number; sodiumMg: number }>;
    } catch {
      mealNutritionRows = [];
    }

    if (mealNutritionRows.length === 0 && meals.length > 0) {
      mealNutritionRows = all(
        `SELECT m.day,
                COALESCE(f.calories, 0) AS calories,
                COALESCE(f.sugarG, 0) AS sugarG,
                COALESCE(f.sodiumMg, 0) AS sodiumMg
         FROM meals m
         LEFT JOIN foods f ON f.id = m.food_id
         WHERE m.user_id = ?`,
        patient.id,
      ) as Array<{ day: number; calories: number; sugarG: number; sodiumMg: number }>;
    }

    for (const row of mealNutritionRows) {
      const idx = Number(row.day);
      if (idx >= 0 && idx < 7) {
        dayBuckets[idx].calories += Number(row.calories || 0);
        dayBuckets[idx].sugarG += Number(row.sugarG || 0);
        dayBuckets[idx].sodiumMg += Number(row.sodiumMg || 0);
        dayBuckets[idx].mealCount += 1;
      }
    }

    const weeklyNutrition = dayBuckets.map((d) => ({
      day: d.day,
      calories: Math.round(d.calories),
      sugarG: Math.round(d.sugarG * 10) / 10,
      sodiumMg: Math.round(d.sodiumMg),
      mealCount: d.mealCount,
    }));

    res.json({
      patient,
      logs: all("SELECT * FROM logs WHERE user_id=? ORDER BY date", patient.id),
      meals,
      weeklyNutrition,
      records: all(
        "SELECT id,name,category,created_at FROM records WHERE user_id=?",
        patient.id,
      ),
      sos: all(
        "SELECT * FROM sos WHERE user_id=? ORDER BY id DESC LIMIT 10",
        patient.id,
      ),
    });
  });

  app.get("/api/doctor/patients/:id/export.csv", (req, res) => {
    const doctorId = req.user?.id;
    const assignment = get(
      "SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?",
      doctorId,
      req.params.id,
    );
    if (!assignment) return res.status(403).json({ error: "Doctor is not assigned to this patient" });
    const patient = get("SELECT id,name,email,age,conditions FROM users WHERE id=? AND role='PATIENT'", req.params.id);
    if (!patient) return res.status(404).json({ error: "Patient not found" });
    const [logs, meals, records, sos] = [
      all("SELECT * FROM logs WHERE user_id=? ORDER BY date", patient.id),
      all("SELECT * FROM meals WHERE user_id=? ORDER BY day", patient.id),
      all("SELECT id,name,category,created_at FROM records WHERE user_id=?", patient.id),
      all("SELECT * FROM sos WHERE user_id=? ORDER BY id DESC LIMIT 10", patient.id),
    ];
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id) VALUES(?,?,?,?)",
      req.user!.id,
      "patient_dossier_exported_csv",
      "patient",
      patient.id,
    );
    const lines = ['section,record_json'];
    lines.push(`${escapeCsvCell("patient")},${escapeCsvCell(JSON.stringify(patient))}`);
    for (const l of logs) lines.push(`${escapeCsvCell("log")},${escapeCsvCell(JSON.stringify(l))}`);
    for (const m of meals) lines.push(`${escapeCsvCell("meal")},${escapeCsvCell(JSON.stringify(m))}`);
    for (const r of records) lines.push(`${escapeCsvCell("record")},${escapeCsvCell(JSON.stringify(r))}`);
    for (const s of sos) lines.push(`${escapeCsvCell("sos")},${escapeCsvCell(JSON.stringify(s))}`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="patient-${patient.id}-export.csv"`);
    res.send(lines.join('\r\n'));
  });

  app.get("/api/doctor/verification-queue", (req, res) => {
    const doctorId = req.user?.id;
    res.json({
      items: all(
        `SELECT c.*, u.name patient_name 
         FROM chat c 
         JOIN users u ON u.id = c.user_id 
         JOIN doctor_patient_assignments dpa ON dpa.patient_id = c.user_id 
         WHERE dpa.doctor_id = ? AND c.status = 'PENDING' 
         ORDER BY c.id DESC`,
        doctorId,
      ),
      pendingReviewCount: doctorId ? chatRepository.getDoctorPendingReviewCount(doctorId) : 0,
    });
  });

  app.patch("/api/doctor/verification-queue/:id", (req, res) => {
    const status = req.body.status;
    if (!["VERIFIED", "REJECTED"].includes(status)) {
      return res.status(400).json({ error: "Invalid review decision" });
    }

    const chatItem = get("SELECT * FROM chat WHERE id = ?", Number(req.params.id));
    if (!chatItem) {
      return res.status(404).json({ error: "Verification item not found" });
    }

    if (chatItem.status !== "PENDING") {
      return res.status(409).json({ error: "Item has already been reviewed" });
    }

    // Verify doctor is assigned to this patient
    const assignment = get(
      "SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?",
      req.user!.id,
      chatItem.user_id
    );
    if (!assignment) {
      return res.status(403).json({ error: "Doctor is not assigned to this patient" });
    }

    change(
      "UPDATE chat SET status=?, answer=COALESCE(?, answer), doctor_note=? WHERE id=?",
      status,
      req.body.answer || null,
      req.body.doctorNote || "",
      Number(req.params.id),
    );

    if (status === "VERIFIED") {
      chatRepository.recordDoctorApproval({
        doctorId: req.user!.id,
        targetType: "LEGACY_CHAT",
        targetId: String(req.params.id),
        clinicalNotes: req.body.doctorNote || "",
      });
    } else if (status === "REJECTED") {
      chatRepository.revokeDoctorApproval("LEGACY_CHAT", String(req.params.id));
    }

    try {
      change(
        "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
        req.user!.id,
        status === "VERIFIED" ? "ai_answer_verified" : "ai_answer_rejected",
        "answer",
        String(req.params.id),
        JSON.stringify({ source: "legacy_chat" }),
      );
    } catch {}

    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // Step 6 Assistant Message Reviews (/api/doctor/reviews)
  // --------------------------------------------------------------------------
  app.get("/api/doctor/reviews", (req, res) => {
    const doctorId = req.user?.id;
    if (!doctorId) return res.status(401).json({ error: "Authentication required" });
    const status = typeof req.query.status === "string" ? req.query.status : "PENDING";
    const items = chatRepository.getDoctorReviews(doctorId, status);
    const counts = chatRepository.getDoctorReviewCounts(doctorId);
    res.json({ items, counts });
  });

  app.post("/api/doctor/reviews/:id/approve", (req, res) => {
    const doctorId = req.user?.id;
    if (!doctorId) return res.status(401).json({ error: "Authentication required" });
    try {
      const result = chatRepository.approveDoctorReview({
        doctorId,
        targetId: req.params.id,
        note: req.body?.note,
      });
      try {
        change(
          "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
          doctorId,
          "ai_answer_verified",
          "answer",
          String(req.params.id),
          JSON.stringify({ source: "review_queue" }),
        );
      } catch {}
      res.json(result);
    } catch (err: any) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "Failed to approve review" });
    }
  });

  app.post("/api/doctor/reviews/:id/reject", (req, res) => {
    const doctorId = req.user?.id;
    if (!doctorId) return res.status(401).json({ error: "Authentication required" });
    try {
      const result = chatRepository.rejectDoctorReview({
        doctorId,
        targetId: req.params.id,
        note: req.body?.note,
      });
      try {
        change(
          "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
          doctorId,
          "ai_answer_rejected",
          "answer",
          String(req.params.id),
          JSON.stringify({ source: "review_queue" }),
        );
      } catch {}
      res.json(result);
    } catch (err: any) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "Failed to reject review" });
    }
  });

  app.post("/api/doctor/reviews/:id/revoke", (req, res) => {
    const doctorId = req.user?.id;
    if (!doctorId) return res.status(401).json({ error: "Authentication required" });
    try {
      const result = chatRepository.revokeDoctorReview({
        doctorId,
        targetId: req.params.id,
        note: req.body?.note,
      });
      res.json(result);
    } catch (err: any) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "Failed to revoke review" });
    }
  });

  app.post("/api/doctor/reviews/:id/follow-up", (req, res) => {
    const doctorId = req.user?.id;
    if (!doctorId) return res.status(401).json({ error: "Authentication required" });
    try {
      const result = chatRepository.followUpDoctorReview({
        doctorId,
        targetId: req.params.id,
        note: req.body?.note,
      });
      res.json(result);
    } catch (err: any) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "Failed to mark follow-up" });
    }
  });

  app.get("/api/doctor/guidelines", (_req, res) =>
    res.json({
      guidelines: all("SELECT * FROM guidelines").map((g: any) =>
        JSON.parse(g.data),
      ),
    }),
  );

  app.put("/api/doctor/guidelines/:condition", (req, res) => {
    const condition = String(req.params.condition).toUpperCase();
    const existingRow = get("SELECT data FROM guidelines WHERE condition=?", condition);
    let existing: Record<string, any> = {};
    if (existingRow?.data) {
      try {
        existing = JSON.parse(existingRow.data);
      } catch {
        existing = {};
      }
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const pickNonNeg = (nextVal: unknown, prevVal: unknown) => {
      if (typeof nextVal === "number" && Number.isFinite(nextVal) && nextVal >= 0) {
        return nextVal;
      }
      return prevVal;
    };
    const data: Record<string, any> = {
      ...existing,
      ...body,
      condition,
      maxSugarGPerMeal: pickNonNeg(body.maxSugarGPerMeal, existing.maxSugarGPerMeal),
      maxSodiumMgPerDay: pickNonNeg(body.maxSodiumMgPerDay, existing.maxSodiumMgPerDay),
      maxCaloriesPerDay: pickNonNeg(body.maxCaloriesPerDay, existing.maxCaloriesPerDay),
      minFiberGPerDay: pickNonNeg(body.minFiberGPerDay, existing.minFiberGPerDay),
      allowedFoodsNote:
        typeof body.allowedFoodsNote === "string"
          ? body.allowedFoodsNote
          : typeof existing.allowedFoodsNote === "string"
            ? existing.allowedFoodsNote
            : "",
      avoidFoodsNote:
        typeof body.avoidFoodsNote === "string"
          ? body.avoidFoodsNote
          : typeof existing.avoidFoodsNote === "string"
            ? existing.avoidFoodsNote
            : "",
      rulesList: Array.isArray(body.rulesList)
        ? body.rulesList
            .filter((r: unknown): r is string => typeof r === "string" && r.trim().length > 0)
            .map((r: string) => r.trim())
        : Array.isArray(existing.rulesList)
          ? existing.rulesList
          : [],
    };
    change(
      "INSERT OR REPLACE INTO guidelines(condition,data) VALUES(?,?)",
      condition,
      JSON.stringify(data),
    );
    res.json({ ok: true, guideline: data });
  });

  app.get("/api/maintenance-banner", (_req, res) => {
    const row = get("SELECT value FROM config WHERE key='maintenanceBanner'");
    res.json({ maintenanceBanner: String(row?.value || "") });
  });

  app.use("/api/admin", auth, roles("ADMIN"));

  const getUnassignedPatientsCount = (): number => {
    const row = get(
      `SELECT COUNT(*) n
       FROM users u
       WHERE u.role='PATIENT' AND u.active=1
         AND NOT EXISTS (
           SELECT 1
           FROM doctor_patient_assignments dpa
           JOIN users doc ON doc.id = dpa.doctor_id
           WHERE dpa.patient_id = u.id AND doc.role='DOCTOR' AND doc.active=1
         )`,
    );
    return Number(row?.n || 0);
  };

  const getAiReviewSummary = (days?: number) => {
    const hasWindow = typeof days === "number" && Number.isFinite(days) && days > 0;
    const windowParam = hasWindow ? `-${Math.floor(days!)} days` : null;

    const chatRows = (
      windowParam
        ? all(
            "SELECT status, COUNT(*) n FROM chat WHERE created_at >= datetime('now', ?) GROUP BY status",
            windowParam,
          )
        : all("SELECT status, COUNT(*) n FROM chat GROUP BY status")
    ) as Array<{ status: string; n: number }>;

    let verified = 0;
    let pending = 0;
    let rejected = 0;
    let unreviewed = 0;

    for (const r of chatRows) {
      const count = Number(r.n || 0);
      if (r.status === "VERIFIED") verified += count;
      else if (r.status === "PENDING") pending += count;
      else if (r.status === "REJECTED") rejected += count;
      else unreviewed += count;
    }

    try {
      const msgRows = (
        windowParam
          ? all(
              `SELECT m.id, m.trust_label,
                      (SELECT rq.status FROM review_queue rq WHERE rq.item_type='MESSAGE' AND rq.item_id=CAST(m.id AS TEXT) ORDER BY rq.id DESC LIMIT 1) AS rq_status
               FROM messages m
               WHERE m.role='assistant' AND m.created_at >= datetime('now', ?)`,
              windowParam,
            )
          : all(
              `SELECT m.id, m.trust_label,
                      (SELECT rq.status FROM review_queue rq WHERE rq.item_type='MESSAGE' AND rq.item_id=CAST(m.id AS TEXT) ORDER BY rq.id DESC LIMIT 1) AS rq_status
               FROM messages m
               WHERE m.role='assistant'`,
            )
      ) as Array<{ id: number; trust_label: string | null; rq_status: string | null }>;

      for (const m of msgRows) {
        if (m.trust_label === "Doctor approved" || m.rq_status === "APPROVED") {
          verified += 1;
        } else if (m.rq_status === "PENDING") {
          pending += 1;
        } else if (m.rq_status === "REJECTED") {
          rejected += 1;
        } else {
          unreviewed += 1;
        }
      }
    } catch {}

    const total = verified + pending + rejected + unreviewed;
    const rate = total > 0 ? Math.round((verified / total) * 100) : 0;
    return { verified, pending, rejected, unreviewed, total, rate };
  };

  const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

  const getInitials = (name: string) =>
    String(name || "")
      .replace(/^dr\.?\s+/i, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?";

  app.get("/api/admin/stats", (req, res) => {
    const rawDays = Number(req.query.days || 14);
    const days = rawDays === 7 || rawDays === 14 || rawDays === 30 ? rawDays : 14;
    const patientId = String(req.query.patientId || "ALL");

    const activePatients = Number(
      get("SELECT COUNT(*) n FROM users WHERE role='PATIENT' AND active=1")?.n || 0,
    );
    const totalPatients = Number(
      get("SELECT COUNT(*) n FROM users WHERE role='PATIENT'")?.n || 0,
    );
    const unassignedPatients = getUnassignedPatientsCount();

    const activeDoctorRows = all(
      "SELECT id, name FROM users WHERE role='DOCTOR' AND active=1 ORDER BY name",
    ) as Array<{ id: string; name: string }>;
    const totalDoctors = Number(
      get("SELECT COUNT(*) n FROM users WHERE role='DOCTOR'")?.n || 0,
    );
    const doctorAvatars = activeDoctorRows.map((d) => ({
      id: d.id,
      name: d.name,
      initials: getInitials(d.name),
    }));

    const sosThisWeek = Number(
      get("SELECT COUNT(*) n FROM sos WHERE created_at>=datetime('now','-7 days')")?.n || 0,
    );
    const sosLastWeek = Number(
      get(
        "SELECT COUNT(*) n FROM sos WHERE created_at>=datetime('now','-14 days') AND created_at<datetime('now','-7 days')",
      )?.n || 0,
    );

    const sosWeeklySeries = Array.from({ length: 5 }, (_, idx) => {
      const weeksAgo = 4 - idx;
      const startDate = new Date();
      startDate.setUTCHours(0, 0, 0, 0);
      startDate.setUTCDate(startDate.getUTCDate() - weeksAgo * 7 - 6);
      const endDate = new Date(startDate);
      endDate.setUTCDate(endDate.getUTCDate() + 7);
      const count = Number(
        get(
          "SELECT COUNT(*) n FROM sos WHERE created_at >= ? AND created_at < ?",
          startDate.toISOString(),
          endDate.toISOString(),
        )?.n || 0,
      );
      const label = `${startDate.getUTCMonth() + 1}/${startDate.getUTCDate()}`;
      return { weekStart: label, count };
    });

    const reviewSummary = getAiReviewSummary(days);

    const patients = all(
      "SELECT id, name FROM users WHERE role='PATIENT' AND active=1 ORDER BY name",
    ) as Array<{ id: string; name: string }>;

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const buildWindowDates = (offsetDays: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const d = new Date(today);
        d.setUTCDate(today.getUTCDate() - (offsetDays + (count - 1 - i)));
        return toIsoDate(d);
      });

    const currentDates = buildWindowDates(0, days);
    const priorDates = buildWindowDates(days, days);
    const currentStart = currentDates[0];
    const currentEnd = currentDates[currentDates.length - 1];
    const priorStart = priorDates[0];
    const priorEnd = priorDates[priorDates.length - 1];

    const isSinglePatient = patientId !== "ALL";
    const dailyRowsCurrent = (
      isSinglePatient
        ? all(
            "SELECT date, AVG(adherence) adherence, COUNT(*) cnt FROM logs WHERE user_id=? AND date>=? AND date<=? AND adherence IS NOT NULL GROUP BY date ORDER BY date ASC",
            patientId,
            currentStart,
            currentEnd,
          )
        : all(
            `SELECT l.date, AVG(l.adherence) adherence, COUNT(*) cnt
             FROM logs l
             JOIN users u ON u.id = l.user_id
             WHERE u.role='PATIENT' AND u.active=1 AND l.date>=? AND l.date<=? AND l.adherence IS NOT NULL
             GROUP BY l.date ORDER BY l.date ASC`,
            currentStart,
            currentEnd,
          )
    ) as Array<{ date: string; adherence: number; cnt: number }>;

    const dailyRowsPrior = (
      isSinglePatient
        ? all(
            "SELECT date, AVG(adherence) adherence, COUNT(*) cnt FROM logs WHERE user_id=? AND date>=? AND date<=? AND adherence IS NOT NULL GROUP BY date ORDER BY date ASC",
            patientId,
            priorStart,
            priorEnd,
          )
        : all(
            `SELECT l.date, AVG(l.adherence) adherence, COUNT(*) cnt
             FROM logs l
             JOIN users u ON u.id = l.user_id
             WHERE u.role='PATIENT' AND u.active=1 AND l.date>=? AND l.date<=? AND l.adherence IS NOT NULL
             GROUP BY l.date ORDER BY l.date ASC`,
            priorStart,
            priorEnd,
          )
    ) as Array<{ date: string; adherence: number; cnt: number }>;

    const currentMap = new Map(dailyRowsCurrent.map((r) => [r.date, r]));
    const priorMap = new Map(dailyRowsPrior.map((r) => [r.date, r]));

    const dailySeries = currentDates.map((date) => {
      const row = currentMap.get(date);
      return {
        date,
        adherence: row ? Number(Number(row.adherence).toFixed(1)) : null,
        count: row ? Number(row.cnt) : 0,
      };
    });

    const priorSeries = priorDates.map((date) => {
      const row = priorMap.get(date);
      return {
        date,
        adherence: row ? Number(Number(row.adherence).toFixed(1)) : null,
      };
    });

    const currentStatsRow = isSinglePatient
      ? get(
          "SELECT AVG(adherence) avg_adh, COUNT(*) cnt FROM logs WHERE user_id=? AND date>=? AND date<=? AND adherence IS NOT NULL",
          patientId,
          currentStart,
          currentEnd,
        )
      : get(
          `SELECT AVG(l.adherence) avg_adh, COUNT(*) cnt
           FROM logs l
           JOIN users u ON u.id = l.user_id
           WHERE u.role='PATIENT' AND u.active=1 AND l.date>=? AND l.date<=? AND l.adherence IS NOT NULL`,
          currentStart,
          currentEnd,
        );

    const priorStatsRow = isSinglePatient
      ? get(
          "SELECT AVG(adherence) avg_adh, COUNT(*) cnt FROM logs WHERE user_id=? AND date>=? AND date<=? AND adherence IS NOT NULL",
          patientId,
          priorStart,
          priorEnd,
        )
      : get(
          `SELECT AVG(l.adherence) avg_adh, COUNT(*) cnt
           FROM logs l
           JOIN users u ON u.id = l.user_id
           WHERE u.role='PATIENT' AND u.active=1 AND l.date>=? AND l.date<=? AND l.adherence IS NOT NULL`,
          priorStart,
          priorEnd,
        );

    const logsReceived = Number(currentStatsRow?.cnt || 0);
    const periodAverage =
      logsReceived > 0 && currentStatsRow?.avg_adh !== null
        ? Number(Number(currentStatsRow.avg_adh).toFixed(1))
        : 0;
    const priorCount = Number(priorStatsRow?.cnt || 0);
    const priorAverage =
      priorCount > 0 && priorStatsRow?.avg_adh !== null
        ? Number(Number(priorStatsRow.avg_adh).toFixed(1))
        : null;
    const deltaPts =
      logsReceived > 0
        ? Number((periodAverage - (priorAverage ?? 0)).toFixed(1))
        : 0;

    let bestDay: { date: string; adherence: number } | null = null;
    for (const row of dailyRowsCurrent) {
      const val = Math.round(Number(row.adherence));
      if (!bestDay || val > bestDay.adherence) {
        bestDay = { date: row.date, adherence: val };
      }
    }

    const expectedLogs = days * (isSinglePatient ? 1 : Math.max(1, activePatients));

    const cfgRows = all(
      "SELECT key, value FROM config WHERE key IN ('aiEngineEnabled', 'autoVerifyGuidelineMatches')",
    ) as Array<{ key: string; value: string }>;
    const cfgMap = Object.fromEntries(cfgRows.map((r) => [r.key, r.value]));
    const pendingDeletionRequests = Number(
      get("SELECT COUNT(*) n FROM deletion_requests WHERE status='PENDING'")?.n || 0,
    );

    res.json({
      activePatients,
      totalPatients,
      unassignedPatients,
      activeDoctors: activeDoctorRows.length,
      totalDoctors,
      doctorAvatars,
      sosThisWeek,
      sosLastWeek,
      sosWeeklySeries,
      verificationRate: reviewSummary.rate,
      reviewSummary,
      logs: all(
        "SELECT date,AVG(adherence) adherence FROM logs GROUP BY date ORDER BY date DESC LIMIT 14",
      ),
      careActivity: {
        days,
        patientId,
        patients,
        periodAverage,
        priorAverage,
        deltaPts,
        bestDay,
        logsReceived,
        expectedLogs,
        dailySeries,
        priorSeries,
      },
      configFlags: {
        aiEngineEnabled: cfgMap.aiEngineEnabled !== "false",
        autoVerifyGuidelineMatches: cfgMap.autoVerifyGuidelineMatches !== "false",
      },
      pendingDeletionRequests,
    });
  });

  app.get("/api/admin/users", async (req, res) => {
    const search = String(req.query.search || "").toLowerCase(),
      role = String(req.query.role || "ALL");
    let remoteEmails: string[] | null;
    try {
      remoteEmails = await syncUsersFromSupabase();
    } catch (error) {
      console.warn("[supabaseUserSync] Admin directory refresh failed:", (error as Error).message);
      return res.status(502).json({ error: "Could not refresh the Supabase user directory. Please retry." });
    }
    const allUsers = all(
      "SELECT id,email,name,role,age,phone,conditions,active,created_at FROM users ORDER BY role,name",
    ).map((user: any) => ({
      ...user,
      conditions: (() => { try { return JSON.parse(user.conditions || "[]"); } catch { return []; } })(),
    }));
    const directoryUsers = remoteEmails === null
      ? allUsers
      : allUsers.filter((u: any) => remoteEmails.includes(String(u.email || "").trim().toLowerCase()));
    const directoryIds = new Set(directoryUsers.map((u: any) => String(u.id)));
    const users = directoryUsers.filter(
      (u: any) =>
        (role === "ALL" || u.role === role) &&
        (!search || `${u.name} ${u.email}`.toLowerCase().includes(search)),
    );
    const doctors = all("SELECT id,name,email FROM users WHERE role='DOCTOR' AND active=1 ORDER BY name")
      .filter((doctor: any) => directoryIds.has(String(doctor.id)));
    const assignments = all("SELECT doctor_id,patient_id FROM doctor_patient_assignments")
      .filter((assignment: any) => directoryIds.has(String(assignment.doctor_id)) && directoryIds.has(String(assignment.patient_id)));
    const summary = {
      total: directoryUsers.length,
      active: directoryUsers.filter((u: any) => Boolean(u.active)).length,
      patientsTotal: directoryUsers.filter((u: any) => u.role === "PATIENT").length,
      patientsActive: directoryUsers.filter((u: any) => u.role === "PATIENT" && Boolean(u.active)).length,
      doctorsTotal: directoryUsers.filter((u: any) => u.role === "DOCTOR").length,
      doctorsActive: directoryUsers.filter((u: any) => u.role === "DOCTOR" && Boolean(u.active)).length,
      adminsTotal: directoryUsers.filter((u: any) => u.role === "ADMIN").length,
      adminsActive: directoryUsers.filter((u: any) => u.role === "ADMIN" && Boolean(u.active)).length,
      unassignedPatients: getUnassignedPatientsCount(),
    };
    res.json({ users, doctors, assignments, summary });
  });

  app.post("/api/admin/users", async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const name = String(req.body.name || "").trim();
    const role = String(req.body.role || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length > 120 || !["DOCTOR", "ADMIN"].includes(role)) {
      return res.status(400).json({ error: "Provide a valid email, name, and DOCTOR or ADMIN role" });
    }
    let googleId: string | null = null;
    if (req.body.googleId !== undefined && req.body.googleId !== null && req.body.googleId !== "") {
      if (typeof req.body.googleId !== "string") {
        return res.status(400).json({ error: "googleId must be a string" });
      }
      const trimmedGoogleId = req.body.googleId.trim();
      if (!trimmedGoogleId || trimmedGoogleId.length > 128) {
        return res.status(400).json({ error: "googleId must be a non-empty string up to 128 characters" });
      }
      if (get("SELECT id FROM users WHERE google_id=?", trimmedGoogleId)) {
        return res.status(409).json({ error: "Google subject ID is already linked to another user" });
      }
      googleId = trimmedGoogleId;
    }
    if (get("SELECT id FROM users WHERE email=?", email)) {
      return res.status(409).json({ error: "An account already exists for this email" });
    }
    const id = `staff-${randomUUID()}`;
    const passwordHash = bcrypt.hashSync(randomUUID(), 10);
    try {
      await upsertStaffUserToSupabase({
        id,
        email,
        password: passwordHash,
        name,
        role,
        googleId,
      });
    } catch (error) {
      console.warn("[supabaseUserSync] Staff account provisioning failed:", (error as Error).message);
      return res.status(502).json({ error: "Could not create the account in Supabase. No local account was created." });
    }
    change(
      "INSERT INTO users(id,email,password,name,role,conditions,auth_provider,google_id) VALUES(?,?,?,?,?,'[]','firebase',?)",
      id, email, passwordHash, name, role, googleId
    );
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
      req.user!.id, "staff_provisioned", "user", id, JSON.stringify({ email, role, googleLinked: Boolean(googleId) })
    );
    res.status(201).json({ ok: true, user: { id, email, name, role, active: 1, google_id: googleId }, message: "Staff account provisioned." });
  });

  app.patch("/api/admin/users/:id", async (req, res) => {
    const hasActive = req.body.active !== undefined;
    const hasGoogleId = req.body.googleId !== undefined;
    const hasName = req.body.name !== undefined;
    const hasEmail = req.body.email !== undefined;
    const hasRole = req.body.role !== undefined;
    const hasAge = req.body.age !== undefined;
    const hasPhone = req.body.phone !== undefined;
    const hasConditions = req.body.conditions !== undefined;
    const hasProfile = hasName || hasEmail || hasRole || hasAge || hasPhone || hasConditions;
    if (!hasActive && !hasGoogleId && !hasProfile) {
      return res.status(400).json({ error: "Provide account details, active status, or googleId to update" });
    }
    if (hasActive && typeof req.body.active !== "boolean") {
      return res.status(400).json({ error: "active must be a boolean" });
    }
    if (hasActive && req.params.id === req.user!.id && !req.body.active) {
      return res.status(400).json({ error: "You cannot deactivate your own administrator account" });
    }

    let normalizedName: string | undefined;
    if (hasName) {
      if (typeof req.body.name !== "string" || !req.body.name.trim() || req.body.name.trim().length > 120) {
        return res.status(400).json({ error: "name must be a non-empty string up to 120 characters" });
      }
      normalizedName = req.body.name.trim();
    }
    let normalizedEmail: string | undefined;
    if (hasEmail) {
      if (typeof req.body.email !== "string") return res.status(400).json({ error: "email must be a valid email address" });
      const candidateEmail = req.body.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
        return res.status(400).json({ error: "email must be a valid email address" });
      }
      normalizedEmail = candidateEmail;
    }
    let normalizedRole: string | undefined;
    if (hasRole) {
      if (typeof req.body.role !== "string" || !["PATIENT", "DOCTOR", "ADMIN"].includes(req.body.role)) {
        return res.status(400).json({ error: "role must be PATIENT, DOCTOR, or ADMIN" });
      }
      normalizedRole = req.body.role;
      if (req.params.id === req.user!.id && normalizedRole !== "ADMIN") {
        return res.status(400).json({ error: "You cannot remove your own administrator access" });
      }
    }
    let normalizedAge: number | null | undefined;
    if (hasAge) {
      if (req.body.age !== null && (!Number.isInteger(req.body.age) || req.body.age < 1 || req.body.age > 120)) {
        return res.status(400).json({ error: "age must be an integer from 1 to 120, or null" });
      }
      normalizedAge = req.body.age;
    }
    let normalizedPhone: string | null | undefined;
    if (hasPhone) {
      if (req.body.phone !== null && (typeof req.body.phone !== "string" || req.body.phone.trim().length > 40)) {
        return res.status(400).json({ error: "phone must be at most 40 characters, or null" });
      }
      normalizedPhone = typeof req.body.phone === "string" ? req.body.phone.trim() || null : null;
    }
    let normalizedConditions: string[] | undefined;
    if (hasConditions) {
      if (!Array.isArray(req.body.conditions) || req.body.conditions.length > 20 ||
        req.body.conditions.some((condition: unknown) => typeof condition !== "string" || !condition.trim() || condition.trim().length > 80)) {
        return res.status(400).json({ error: "conditions must be a list of up to 20 non-empty strings, each up to 80 characters" });
      }
      normalizedConditions = req.body.conditions.map((condition: string) => condition.trim().toUpperCase());
    }

    let normalizedGoogleId: string | null = null;
    if (hasGoogleId) {
      if (req.body.googleId === null) {
        normalizedGoogleId = null;
      } else if (typeof req.body.googleId === "string") {
        const trimmed = req.body.googleId.trim();
        if (!trimmed || trimmed.length > 128) {
          return res.status(400).json({ error: "googleId must be a non-empty string up to 128 characters or null" });
        }
        normalizedGoogleId = trimmed;
      } else {
        return res.status(400).json({ error: "googleId must be a string or null" });
      }
    }

    const target = get("SELECT id, email, name, role, age, phone, conditions, active FROM users WHERE id=?", req.params.id);
    if (!target) return res.status(404).json({ error: "Account not found" });

    if (normalizedEmail && normalizedEmail !== String(target.email).toLowerCase()) {
      const duplicate = get("SELECT id FROM users WHERE email=? AND id<>?", normalizedEmail, req.params.id);
      if (duplicate) return res.status(409).json({ error: "An account already exists for this email" });
    }

    const isRemovingActiveAdmin = target.role === "ADMIN" && Boolean(target.active) &&
      ((hasActive && req.body.active === false) || (hasRole && normalizedRole !== "ADMIN"));
    if (isRemovingActiveAdmin) {
      const activeAdminCount = Number(get("SELECT COUNT(*) AS count FROM users WHERE role='ADMIN' AND active=1")?.count || 0);
      if (activeAdminCount <= 1) return res.status(400).json({ error: "At least one active administrator must remain" });
    }

    if (hasGoogleId && normalizedGoogleId !== null) {
      const duplicate = get("SELECT id FROM users WHERE google_id=? AND id<>?", normalizedGoogleId, req.params.id);
      if (duplicate) {
        return res.status(409).json({ error: "Google subject ID is already linked to another user" });
      }
    }

    const supabasePatch: { name?: string; email?: string; role?: string; active?: boolean; age?: number | null; phone?: string | null; conditions?: string[] } = {};
    if (hasName) supabasePatch.name = normalizedName;
    if (hasEmail) supabasePatch.email = normalizedEmail;
    if (hasRole) supabasePatch.role = normalizedRole;
    if (hasActive) supabasePatch.active = req.body.active;
    if (hasAge) supabasePatch.age = normalizedAge;
    if (hasPhone) supabasePatch.phone = normalizedPhone;
    if (hasConditions) supabasePatch.conditions = normalizedConditions;
    let supabaseUpdated = false;
    if (Object.keys(supabasePatch).length) {
      try {
        supabaseUpdated = await patchUserDetailsInSupabase(String(target.email).toLowerCase(), supabasePatch);
      } catch (error) {
        console.warn("[supabaseUserSync] Admin account update failed:", (error as Error).message);
        return res.status(502).json({ error: "Could not update the Supabase account. No local changes were applied." });
      }
    }

    if (hasProfile) {
      change(
        "UPDATE users SET name=?, email=?, role=?, age=?, phone=?, conditions=? WHERE id=?",
        normalizedName ?? target.name,
        normalizedEmail ?? String(target.email).toLowerCase(),
        normalizedRole ?? target.role,
        normalizedAge === undefined ? target.age : normalizedAge,
        normalizedPhone === undefined ? target.phone : normalizedPhone,
        normalizedConditions === undefined ? target.conditions : JSON.stringify(normalizedConditions),
        req.params.id,
      );
      change(
        "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
        req.user!.id,
        "user_details_updated",
        "user",
        String(req.params.id),
        JSON.stringify({
          name: normalizedName ?? target.name,
          email: normalizedEmail ?? target.email,
          role: normalizedRole ?? target.role,
          age: normalizedAge === undefined ? target.age : normalizedAge,
          phone: normalizedPhone === undefined ? target.phone : normalizedPhone,
          conditions: normalizedConditions ?? JSON.parse(target.conditions || "[]"),
        }),
      );
    }

    if (hasActive) {
      change("UPDATE users SET active=? WHERE id=?", req.body.active ? 1 : 0, req.params.id);
      change(
        "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
        req.user!.id,
        "account_activation_changed",
        "user",
        String(req.params.id),
        JSON.stringify({ active: req.body.active }),
      );
    }
    if (hasGoogleId) {
      change("UPDATE users SET google_id=? WHERE id=?", normalizedGoogleId, req.params.id);
      void syncGoogleIdToSupabase(String(target.email || "").toLowerCase(), normalizedGoogleId);
      change(
        "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
        req.user!.id,
        "staff_google_id_updated",
        "user",
        String(req.params.id),
        JSON.stringify({ googleLinked: normalizedGoogleId !== null }),
      );
    }
    res.json({ ok: true, supabaseUpdated });
  });

  app.delete("/api/admin/users/:id", async (req, res) => {
    const target = get("SELECT id,email,role,active FROM users WHERE id=?", req.params.id);
    if (!target) return res.status(404).json({ error: "Account not found" });
    if (String(target.id) === req.user!.id) {
      return res.status(400).json({ error: "You cannot delete your own administrator account" });
    }
    if (target.role === "ADMIN" && Boolean(target.active)) {
      const activeAdminCount = Number(get("SELECT COUNT(*) AS count FROM users WHERE role='ADMIN' AND active=1")?.count || 0);
      if (activeAdminCount <= 1) return res.status(400).json({ error: "At least one active administrator must remain" });
    }

    // Refuse deletion when legacy SQLite relations would be orphaned. Newer
    // tables with ON DELETE CASCADE are left to SQLite's declared FK behavior.
    const references = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
    for (const { name } of references) {
      if (name === "users" || name.startsWith("sqlite_")) continue;
      const foreignKeys = db.prepare(`PRAGMA foreign_key_list("${name.replaceAll('"', '""')}")`).all() as { table: string; from: string }[];
      for (const fk of foreignKeys) {
        if (fk.table !== "users") continue;
        const linked = get(`SELECT 1 AS linked FROM "${name.replaceAll('"', '""')}" WHERE "${fk.from.replaceAll('"', '""')}"=? LIMIT 1`, target.id);
        if (linked) return res.status(409).json({ error: "This account has linked records. Deactivate it to preserve those records." });
      }
    }

    try {
      await deleteUserFromSupabase(String(target.email).toLowerCase());
      change("DELETE FROM users WHERE id=?", target.id);
      change(
        "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
        req.user!.id, "user_deleted", "user", String(target.id), JSON.stringify({ email: target.email, role: target.role })
      );
      res.json({ ok: true });
    } catch (error) {
      console.warn("[supabaseUserSync] Admin account deletion failed:", (error as Error).message);
      res.status(502).json({ error: "Could not delete the Supabase account. The local account was kept." });
    }
  });

  app.put("/api/admin/assignments/:patientId", (req, res) => {
    const patientId = String(req.params.patientId);
    const patient = get("SELECT id FROM users WHERE id=? AND role='PATIENT'", patientId);
    if (!patient) {
      return res.status(400).json({ error: "Invalid patient ID: patient does not exist or does not have role PATIENT" });
    }

    if (!Array.isArray(req.body.doctorIds)) {
      return res.status(400).json({ error: "doctorIds must be an array" });
    }
    const doctorIds: string[] = req.body.doctorIds;
    for (const docId of doctorIds) {
      const doctor = get("SELECT id FROM users WHERE id=? AND role='DOCTOR' AND active=1", String(docId));
      if (!doctor) {
        return res.status(400).json({ error: `Invalid doctor ID: ${docId} does not exist with role DOCTOR or is not active` });
      }
    }

    change("DELETE FROM doctor_patient_assignments WHERE patient_id=?", patientId);
    for (const docId of doctorIds) {
      change("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id,patient_id) VALUES(?,?)", String(docId), patientId);
    }
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
      req.user!.id,
      "assignments_updated",
      "patient",
      patientId,
      JSON.stringify({ doctorIds }),
    );
    res.json({ ok: true });
  });

  app.get("/api/admin/config", (_req, res) => {
    const config = all("SELECT key,value FROM config");
    const reviewSummary = getAiReviewSummary();
    const audit = all(
      "SELECT a.id,a.actor_id,u.name actor_name,a.action,a.entity_type,a.entity_id,a.details,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 50",
    );
    const deletionRequests = all(
      "SELECT d.id,d.user_id,u.email,u.name,d.created_at FROM deletion_requests d JOIN users u ON u.id=d.user_id WHERE d.status='PENDING' ORDER BY d.created_at",
    );
    res.json({
      config: Object.fromEntries(config.map((r: any) => [r.key, r.value])),
      verified: reviewSummary.verified,
      pending: reviewSummary.pending,
      rejected: reviewSummary.rejected,
      unreviewed: reviewSummary.unreviewed,
      unassignedPatients: getUnassignedPatientsCount(),
      audit,
      deletionRequests,
    });
  });

  app.put("/api/admin/config", (req, res) => {
    const allowed = new Set(["aiEngineEnabled", "externalApisEnabled", "autoVerifyGuidelineMatches", "sosCountdownSeconds", "maintenanceBanner"]);
    const updatedKeys: string[] = [];
    for (const [key, value] of Object.entries(req.body || {})) {
      if (!allowed.has(key)) continue;
      let normalized = String(value ?? "");
      if (key === "sosCountdownSeconds") {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 120) {
          return res.status(400).json({ error: "sosCountdownSeconds must be between 0 and 120" });
        }
        normalized = String(Math.round(parsed));
      } else if (key === "aiEngineEnabled" || key === "externalApisEnabled" || key === "autoVerifyGuidelineMatches") {
        normalized = value === true || value === "true" ? "true" : "false";
      } else if (key === "maintenanceBanner") {
        normalized = normalized.slice(0, 240);
      }
      change(
        "INSERT OR REPLACE INTO config(key,value) VALUES(?,?)",
        key,
        normalized,
      );
      updatedKeys.push(key);
    }
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,details) VALUES(?,?,?,?)",
      req.user!.id,
      "system_config_changed",
      "config",
      JSON.stringify(updatedKeys),
    );
    res.json({ ok: true });
  });

  app.get("/api/admin/notifications", (_req, res) => {
    const reviewSummary = getAiReviewSummary();
    const audit = all(
      "SELECT a.id,a.actor_id,u.name actor_name,a.action,a.entity_type,a.entity_id,a.details,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 20",
    );
    const pendingDeletionRequests = Number(
      get("SELECT COUNT(*) n FROM deletion_requests WHERE status='PENDING'")?.n || 0,
    );
    res.json({
      notifications: audit,
      unassignedPatients: getUnassignedPatientsCount(),
      pendingReviews: reviewSummary.pending,
      pendingDeletionRequests,
    });
  });

  app.post("/api/admin/reset-demo", (req, res) => {
    const defaults: Array<[string, string]> = [
      ["aiEngineEnabled", "true"],
      ["externalApisEnabled", "false"],
      ["autoVerifyGuidelineMatches", "true"],
      ["sosCountdownSeconds", "5"],
      ["maintenanceBanner", ""],
    ];
    for (const [key, value] of defaults) {
      change("INSERT OR REPLACE INTO config(key,value) VALUES(?,?)", key, value);
    }
    const demoDoc = get("SELECT id FROM users WHERE id='doctor-1' AND role='DOCTOR' AND active=1");
    if (demoDoc) {
      for (const pid of ["patient-1", "patient-2", "patient-3"]) {
        const p = get("SELECT id FROM users WHERE id=? AND role='PATIENT'", pid);
        if (p) {
          change("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id,patient_id) VALUES(?,?)", "doctor-1", pid);
        }
      }
    }
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,details) VALUES(?,?,?,?)",
      req.user!.id,
      "demo_data_reset",
      "config",
      JSON.stringify({ resetKeys: defaults.map(([k]) => k) }),
    );
    res.json({ ok: true, message: "Demo configuration and care-team defaults restored." });
  });

  app.post("/api/admin/deletion-requests/:id/resolve", (req, res) => {
    const id = Number(req.params.id);
    const nextStatus = req.body?.status === "DISMISSED" ? "DISMISSED" : "RESOLVED";
    const existing = get("SELECT id, user_id, status FROM deletion_requests WHERE id=?", id);
    if (!existing) {
      return res.status(404).json({ error: "Deletion request not found" });
    }
    change("UPDATE deletion_requests SET status=? WHERE id=?", nextStatus, id);
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
      req.user!.id,
      "deletion_request_resolved",
      "user",
      existing.user_id,
      JSON.stringify({ requestId: id, status: nextStatus }),
    );
    res.json({ ok: true });
  });
}
