import type { Express } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db/schema.js";
import { auth, roles } from "./middleware/auth.js";
import { chatRepository } from "./db/repositories/chatRepository.js";
import { escapeCsvCell } from "./utils/csv.js";
import {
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

  app.use("/api/admin", auth, roles("ADMIN"));
  app.get("/api/admin/stats", (_req, res) =>
    res.json({
      activePatients: get(
        "SELECT COUNT(*) n FROM users WHERE role='PATIENT' AND active=1",
      ).n,
      activeDoctors: get(
        "SELECT COUNT(*) n FROM users WHERE role='DOCTOR' AND active=1",
      ).n,
      sosThisWeek: get(
        "SELECT COUNT(*) n FROM sos WHERE created_at>=datetime('now','-7 days')",
      ).n,
      verificationRate: Math.round(
        (get("SELECT COUNT(*) n FROM chat WHERE status='VERIFIED'").n /
          Math.max(1, get("SELECT COUNT(*) n FROM chat").n)) *
          100,
      ),
      logs: all(
        "SELECT date,AVG(adherence) adherence FROM logs GROUP BY date ORDER BY date DESC LIMIT 14",
      ),
    }),
  );

  app.get("/api/admin/users", (req, res) => {
    const search = String(req.query.search || "").toLowerCase(),
      role = String(req.query.role || "ALL");
    const users = all(
      "SELECT id,email,name,role,age,active FROM users ORDER BY role,name",
    ).filter(
      (u: any) =>
        (role === "ALL" || u.role === role) &&
        (!search || `${u.name} ${u.email}`.toLowerCase().includes(search)),
    );
    const doctors = all("SELECT id,name,email FROM users WHERE role='DOCTOR' AND active=1 ORDER BY name");
    const assignments = all("SELECT doctor_id,patient_id FROM doctor_patient_assignments");
    res.json({ users, doctors, assignments });
  });

  app.post("/api/admin/users", (req, res) => {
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
    change(
      "INSERT INTO users(id,email,password,name,role,conditions,auth_provider,google_id) VALUES(?,?,?,?,?,'[]','firebase',?)",
      id, email, passwordHash, name, role, googleId
    );
    void upsertStaffUserToSupabase({
      id,
      email,
      password: passwordHash,
      name,
      role,
      googleId,
    });
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)",
      req.user!.id, "staff_provisioned", "user", id, JSON.stringify({ email, role, googleLinked: Boolean(googleId) })
    );
    res.status(201).json({ ok: true, user: { id, email, name, role, active: 1, google_id: googleId }, message: "Staff account provisioned." });
  });

  app.patch("/api/admin/users/:id", (req, res) => {
    const hasActive = req.body.active !== undefined;
    const hasGoogleId = req.body.googleId !== undefined;
    if (!hasActive && !hasGoogleId) {
      return res.status(400).json({ error: "Provide active and/or googleId to update" });
    }
    if (hasActive && typeof req.body.active !== "boolean") {
      return res.status(400).json({ error: "active must be a boolean" });
    }
    if (hasActive && req.params.id === req.user!.id && !req.body.active) {
      return res.status(400).json({ error: "You cannot deactivate your own administrator account" });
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

    const target = get("SELECT id, email FROM users WHERE id=?", req.params.id);
    if (!target) return res.status(404).json({ error: "Account not found" });

    if (hasGoogleId && normalizedGoogleId !== null) {
      const duplicate = get("SELECT id FROM users WHERE google_id=? AND id<>?", normalizedGoogleId, req.params.id);
      if (duplicate) {
        return res.status(409).json({ error: "Google subject ID is already linked to another user" });
      }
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
    res.json({ ok: true });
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
    const verified = get("SELECT COUNT(*) n FROM chat WHERE status='VERIFIED'");
    const pending = get("SELECT COUNT(*) n FROM chat WHERE status='PENDING'");
    const rejected = get("SELECT COUNT(*) n FROM chat WHERE status='REJECTED'");
    const audit = all(
      "SELECT a.id,a.actor_id,u.name actor_name,a.action,a.entity_type,a.entity_id,a.details,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 30"
    );
    const deletionRequests = all(
      "SELECT d.id,d.user_id,u.email,u.name,d.created_at FROM deletion_requests d JOIN users u ON u.id=d.user_id WHERE d.status='PENDING' ORDER BY d.created_at"
    );
    res.json({
      config: Object.fromEntries(config.map((r: any) => [r.key, r.value])),
      verified: verified?.n || 0,
      pending: pending?.n || 0,
      rejected: rejected?.n || 0,
      audit,
      deletionRequests,
    });
  });

  app.put("/api/admin/config", (req, res) => {
    const allowed = new Set(["aiEngineEnabled", "externalApisEnabled", "autoVerifyGuidelineMatches", "sosCountdownSeconds", "maintenanceBanner"]);
    for (const [key, value] of Object.entries(req.body)) {
      if (allowed.has(key)) {
        change(
          "INSERT OR REPLACE INTO config(key,value) VALUES(?,?)",
          key,
          String(value),
        );
      }
    }
    change(
      "INSERT INTO audit_logs(actor_id,action,entity_type,details) VALUES(?,?,?,?)",
      req.user!.id,
      "system_config_changed",
      "config",
      JSON.stringify(Object.keys(req.body)),
    );
    res.json({ ok: true });
  });
}
