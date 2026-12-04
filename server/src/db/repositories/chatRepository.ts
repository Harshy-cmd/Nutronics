import { randomUUID } from "node:crypto";
import { db } from "../schema.js";

export type TrustLabel = "AI-generated" | "Needs review" | "Doctor approved";

export interface ChatMessage {
  id: number;
  conversationId: string;
  userId: string;
  role: "user" | "assistant" | "system";
  content: string;
  intent: string | null;
  trustLabel: TrustLabel | null;
  isOfflineGuidance: boolean;
  replyKind?: string | null;
  relatedPlanId: string | null;
  escalationStatus: string;
  createdAt: string;
}

export type ApprovalTargetType = "LEGACY_CHAT" | "MESSAGE" | "DIET_PLAN";

export interface ReviewItem {
  id: number;
  itemType: "CHAT" | "DIET_PLAN";
  itemId: string;
  userId: string;
  patientName: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP";
  reason: string | null;
  doctorNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export const chatRepository = {
  createConversation(userId: string, title = "Nutrition Guidance"): string {
    const id = `conv-${randomUUID()}`;
    db.prepare(`
      INSERT INTO conversations(id, user_id, title)
      VALUES(?, ?, ?)
    `).run(id, userId, title);
    return id;
  },

  getOrCreateActiveConversation(userId: string): string {
    const row = db.prepare(`
      SELECT id FROM conversations 
      WHERE user_id = ? 
      ORDER BY updated_at DESC LIMIT 1
    `).get(userId) as any;
    if (row) return row.id;
    return this.createConversation(userId);
  },

  getConversation(conversationId: string, userId: string): { id: string; userId: string; title: string; createdAt: string; updatedAt: string } | null {
    const row = db.prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?").get(conversationId, userId) as any;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  },

  conversationExists(conversationId: string): boolean {
    const row = db.prepare("SELECT 1 FROM conversations WHERE id = ?").get(conversationId);
    return Boolean(row);
  },

  getConversationMessages(conversationId: string, userId: string): ChatMessage[] {
    const rows = db.prepare(`
      SELECT m.* 
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = ? AND c.user_id = ?
      ORDER BY m.id ASC
    `).all(conversationId, userId) as any[];

    return rows.map(r => ({
      id: r.id,
      conversationId: r.conversation_id,
      userId: r.user_id,
      role: r.role,
      content: r.content,
      intent: r.intent || null,
      trustLabel: r.trust_label as TrustLabel | null,
      isOfflineGuidance: Boolean(r.is_offline_guidance),
      replyKind: r.reply_kind || null,
      relatedPlanId: r.related_plan_id || null,
      escalationStatus: r.escalation_status,
      createdAt: r.created_at,
    }));
  },

  addMessage(params: {
    conversationId: string;
    userId: string;
    role: "user" | "assistant" | "system";
    content: string;
    intent?: string | null;
    trustLabel?: TrustLabel | null;
    isOfflineGuidance?: boolean;
    replyKind?: string | null;
    relatedPlanId?: string | null;
    escalationStatus?: string;
  }): number {
    const hasOriginalTrustLabel = (db.prepare("PRAGMA table_info(messages)").all() as { name: string }[])
      .some(c => c.name === "original_trust_label");

    let info: { lastInsertRowid: number | bigint };
    if (hasOriginalTrustLabel) {
      info = db.prepare(`
        INSERT INTO messages(
          conversation_id, user_id, role, content, 
          intent, trust_label, original_trust_label, is_offline_guidance, reply_kind,
          related_plan_id, escalation_status
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        params.conversationId,
        params.userId,
        params.role,
        params.content,
        params.intent ?? null,
        params.trustLabel ?? null,
        params.trustLabel ?? null,
        params.isOfflineGuidance ? 1 : 0,
        params.replyKind ?? null,
        params.relatedPlanId ?? null,
        params.escalationStatus ?? "NONE"
      );
    } else {
      info = db.prepare(`
        INSERT INTO messages(
          conversation_id, user_id, role, content, 
          intent, trust_label, is_offline_guidance, reply_kind,
          related_plan_id, escalation_status
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        params.conversationId,
        params.userId,
        params.role,
        params.content,
        params.intent ?? null,
        params.trustLabel ?? null,
        params.isOfflineGuidance ? 1 : 0,
        params.replyKind ?? null,
        params.relatedPlanId ?? null,
        params.escalationStatus ?? "NONE"
      );
    }

    db.prepare(`
      UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(params.conversationId);

    return Number(info.lastInsertRowid);
  },

  getAssignedDoctorId(patientId: string): string | null {
    const rows = db.prepare(`
      SELECT doctor_id FROM doctor_patient_assignments WHERE patient_id = ?
    `).all(patientId) as { doctor_id: string }[];
    if (rows.length === 1) {
      return rows[0].doctor_id;
    }
    return null;
  },

  enqueueReview(params: {
    userId: string;
    conversationId?: string | null;
    itemType: "CHAT" | "DIET_PLAN" | "MESSAGE";
    itemId: string;
    questionMessageId?: number | null;
    reasonCode: string;
    flaggedReason?: string | null;
    assignedDoctorId?: string | null;
  }): boolean {
    // If a MESSAGE review_queue row already exists and was resolved (not PENDING), update it back to PENDING (re-flagging)
    if (params.itemType === "MESSAGE") {
      const existing = db.prepare(`
        SELECT id, status FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ?
      `).get(params.itemId) as any;

      if (existing && existing.status !== "PENDING") {
        db.prepare(`
          UPDATE review_queue 
          SET status = 'PENDING',
              resolved_at = NULL,
              doctor_notes = NULL,
              reason_code = ?,
              reason = ?,
              assigned_doctor_id = COALESCE(?, assigned_doctor_id)
          WHERE id = ?
        `).run(params.reasonCode, params.flaggedReason ?? null, params.assignedDoctorId ?? null, existing.id);

        db.prepare(`
          UPDATE messages 
          SET trust_label = 'Needs review' 
          WHERE id = ? AND trust_label = 'Doctor approved'
        `).run(Number(params.itemId));

        return true;
      }
    }

    const hasQuestionMsgCol = (db.prepare("PRAGMA table_info(review_queue)").all() as { name: string }[])
      .some(c => c.name === "question_message_id");

    if (hasQuestionMsgCol) {
      const res = db.prepare(`
        INSERT OR IGNORE INTO review_queue(
          user_id, conversation_id, item_type, item_id, 
          question_message_id,
          status, reason_code, reason, assigned_doctor_id
        ) VALUES(?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
      `).run(
        params.userId,
        params.conversationId ?? null,
        params.itemType,
        params.itemId,
        params.questionMessageId ?? null,
        params.reasonCode,
        params.flaggedReason ?? null,
        params.assignedDoctorId ?? null
      );
      return res.changes > 0;
    }

    const res = db.prepare(`
      INSERT OR IGNORE INTO review_queue(
        user_id, conversation_id, item_type, item_id, 
        status, reason_code, reason, assigned_doctor_id
      ) VALUES(?, ?, ?, ?, 'PENDING', ?, ?, ?)
    `).run(
      params.userId,
      params.conversationId ?? null,
      params.itemType,
      params.itemId,
      params.reasonCode,
      params.flaggedReason ?? null,
      params.assignedDoctorId ?? null
    );
    return res.changes > 0;
  },

  enqueueMessageReview(params: {
    userId: string;
    conversationId?: string | null;
    messageId: string | number;
    questionMessageId?: number | null;
    reviewReasons: string[];
    assignedDoctorId?: string | null;
  }): boolean {
    if (!params.reviewReasons || params.reviewReasons.length === 0) {
      return false;
    }
    // Write exactly ONE review_queue row per message with primary reason code
    // and all unique reasons joined in flaggedReason
    const uniqueReasons = Array.from(new Set(params.reviewReasons));
    const primaryReason = uniqueReasons[0];
    const joinedReasons = uniqueReasons.join(", ");

    return this.enqueueReview({
      userId: params.userId,
      conversationId: params.conversationId,
      itemType: "MESSAGE",
      itemId: String(params.messageId),
      questionMessageId: params.questionMessageId,
      reasonCode: primaryReason,
      flaggedReason: joinedReasons,
      assignedDoctorId: params.assignedDoctorId,
    });
  },

  addToReviewQueue(params: {
    itemType: "CHAT" | "DIET_PLAN";
    itemId: string;
    userId: string;
    reason?: string;
  }): number {
    const info = db.prepare(`
      INSERT INTO review_queue(item_type, item_id, user_id, status, reason)
      VALUES(?, ?, ?, 'PENDING', ?)
    `).run(params.itemType, params.itemId, params.userId, params.reason ?? null);
    return Number(info.lastInsertRowid);
  },

  getReviewQueue(doctorId: string): ReviewItem[] {
    const rows = db.prepare(`
      SELECT rq.*, u.name as patient_name
      FROM review_queue rq
      JOIN users u ON u.id = rq.user_id
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = rq.user_id
      WHERE dpa.doctor_id = ? AND rq.status = 'PENDING'
      ORDER BY rq.created_at DESC
    `).all(doctorId) as any[];

    return rows.map(r => ({
      id: r.id,
      itemType: r.item_type,
      itemId: r.item_id,
      userId: r.user_id,
      patientName: r.patient_name,
      status: r.status,
      reason: r.reason,
      doctorNotes: r.doctor_notes,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }));
  },

  recordDoctorApproval(params: {
    doctorId?: string | null;
    targetType: ApprovalTargetType;
    targetId: string;
    clinicalNotes?: string;
  }): void {
    // Prevent duplicate approvals for the same target
    const existing = db.prepare(`
      SELECT id FROM doctor_approvals WHERE target_type = ? AND target_id = ?
    `).get(params.targetType, params.targetId) as any;

    if (existing) {
      db.prepare(`
        UPDATE doctor_approvals 
        SET doctor_id = ?, approved_at = CURRENT_TIMESTAMP, clinical_notes = ?
        WHERE id = ?
      `).run(params.doctorId ?? null, params.clinicalNotes ?? null, existing.id);
    } else {
      db.prepare(`
        INSERT INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes)
        VALUES(?, ?, ?, ?)
      `).run(
        params.doctorId ?? null,
        params.targetType,
        params.targetId,
        params.clinicalNotes ?? null
      );
    }

    // If target is chat message, update message trust label to 'Doctor approved'
    if (params.targetType === "MESSAGE") {
      db.prepare(`
        UPDATE messages SET trust_label = 'Doctor approved' WHERE id = ?
      `).run(Number(params.targetId));
    } else if (params.targetType === "LEGACY_CHAT") {
      db.prepare(`
        UPDATE chat SET status = 'VERIFIED' WHERE id = ?
      `).run(Number(params.targetId));
    }

    // Resolve review queue item if pending
    const queueItemType = params.targetType === "DIET_PLAN" ? "DIET_PLAN" : "CHAT";
    db.prepare(`
      UPDATE review_queue 
      SET status = 'APPROVED', doctor_notes = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE item_type = ? AND item_id = ? AND status = 'PENDING'
    `).run(params.clinicalNotes ?? null, queueItemType, params.targetId);
  },

  revokeDoctorApproval(targetType: ApprovalTargetType, targetId: string): void {
    db.prepare(`
      DELETE FROM doctor_approvals WHERE target_type = ? AND target_id = ?
    `).run(targetType, targetId);

    if (targetType === "MESSAGE") {
      db.prepare(`
        UPDATE messages SET trust_label = 'Needs review' WHERE id = ?
      `).run(Number(targetId));
    } else if (targetType === "LEGACY_CHAT") {
      db.prepare(`
        UPDATE chat SET status = 'REJECTED' WHERE id = ?
      `).run(Number(targetId));
    }

    const queueItemType = targetType === "DIET_PLAN" ? "DIET_PLAN" : "CHAT";
    db.prepare(`
      UPDATE review_queue 
      SET status = 'REJECTED', resolved_at = CURRENT_TIMESTAMP
      WHERE item_type = ? AND item_id = ? AND status = 'PENDING'
    `).run(queueItemType, targetId);
  },

  isDoctorApproved(targetType: ApprovalTargetType, targetId: string): boolean {
    const row = db.prepare(`
      SELECT 1 FROM doctor_approvals WHERE target_type = ? AND target_id = ?
    `).get(targetType, targetId);
    return Boolean(row);
  },

  getDoctorReviews(doctorId: string, statusFilter = "PENDING"): any[] {
    let statusClause = "";
    const params: any[] = [doctorId];
    const upperFilter = statusFilter.toUpperCase();
    if (upperFilter !== "ALL") {
      statusClause = "AND rq.status = ?";
      params.push(upperFilter);
    }

    const rows = db.prepare(`
      SELECT 
        MIN(rq.id) as id,
        CAST(rq.item_id AS INTEGER) as message_id,
        rq.user_id as patient_id,
        u.name as patient_name,
        u.conditions as patient_conditions,
        rq.conversation_id,
        rq.question_message_id,
        rq.reason_code as primary_reason,
        rq.reason as joined_reasons,
        rq.status,
        MIN(rq.created_at) as created_at
      FROM review_queue rq
      JOIN users u ON u.id = rq.user_id
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = rq.user_id
      WHERE dpa.doctor_id = ? AND rq.item_type = 'MESSAGE' ${statusClause}
      GROUP BY rq.item_id
      ORDER BY MIN(rq.created_at) DESC
    `).all(...params) as any[];

    return rows.map(r => {
      const aRow = db.prepare("SELECT content, is_offline_guidance FROM messages WHERE id = ?").get(r.message_id) as any;
      const answer = aRow?.content || "";
      const isOfflineGuidance = Boolean(aRow?.is_offline_guidance);

      let question = "";
      if (r.question_message_id) {
        const qRow = db.prepare("SELECT content FROM messages WHERE id = ?").get(r.question_message_id) as any;
        if (qRow?.content) question = qRow.content;
      }
      if (!question && r.conversation_id) {
        const fbRow = db.prepare(`
          SELECT content FROM messages 
          WHERE conversation_id = ? AND role = 'user' AND id < ?
          ORDER BY id DESC LIMIT 1
        `).get(r.conversation_id, r.message_id) as any;
        if (fbRow?.content) question = fbRow.content;
      }

      const latestEventRow = db.prepare(`
        SELECT id, action, note, created_at 
        FROM review_events 
        WHERE message_id = ? 
        ORDER BY id DESC LIMIT 1
      `).get(r.message_id) as any;

      const latestEvent = latestEventRow ? {
        id: latestEventRow.id,
        action: latestEventRow.action,
        note: latestEventRow.note,
        createdAt: latestEventRow.created_at,
      } : null;

      let patientConditions: string[] = [];
      try {
        const parsedConds = JSON.parse(r.patient_conditions || "[]");
        if (Array.isArray(parsedConds)) patientConditions = parsedConds;
      } catch {}

      return {
        id: r.id,
        messageId: r.message_id,
        patientId: r.patient_id,
        patientName: r.patient_name,
        patientConditions,
        question,
        answer,
        primaryReason: r.primary_reason,
        joinedReasons: r.joined_reasons,
        status: r.status,
        createdAt: r.created_at,
        latestEvent,
        isOfflineGuidance,
      };
    });
  },

  getDoctorReviewCounts(doctorId: string): Record<"PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP", number> {
    const counts = { PENDING: 0, APPROVED: 0, REJECTED: 0, FOLLOWED_UP: 0 };
    const rows = db.prepare(`
      SELECT rq.status, COUNT(DISTINCT rq.item_id) AS n
      FROM review_queue rq
      JOIN users u ON u.id = rq.user_id
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = rq.user_id
      WHERE dpa.doctor_id = ? AND rq.item_type = 'MESSAGE'
      GROUP BY rq.status
    `).all(doctorId) as Array<{ status: string; n: number }>;

    for (const row of rows) {
      const key = String(row.status || "").toUpperCase();
      if (key in counts) {
        counts[key as keyof typeof counts] = Number(row.n || 0);
      }
    }
    return counts;
  },

  /**
   * Counts distinct pending MESSAGE review_queue items for patients assigned to doctorId
   * (matching getDoctorReviews(doctorId, 'PENDING') grouping by item_id).
   */
  getDoctorPendingReviewCount(doctorId: string): number {
    const row = db.prepare(`
      SELECT COUNT(DISTINCT rq.item_id) AS n
      FROM review_queue rq
      JOIN users u ON u.id = rq.user_id
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = rq.user_id
      WHERE dpa.doctor_id = ? AND rq.item_type = 'MESSAGE' AND rq.status = 'PENDING'
    `).get(doctorId) as { n?: number } | undefined;
    return row?.n ?? 0;
  },

  approveDoctorReview(params: {
    doctorId: string;
    targetId: string | number;
    note?: string;
  }): { ok: boolean; status: "APPROVED"; idempotent?: boolean } {
    if (params.note && params.note.length > 1000) {
      const err = new Error("Clinical note exceeds 1000 characters maximum") as any;
      err.status = 400;
      throw err;
    }
    const cleanNote = params.note ? params.note.replace(/<[^>]*>/g, "").trim() : null;

    const targetRows = db.prepare(`
      SELECT * FROM review_queue 
      WHERE item_type = 'MESSAGE' AND (id = ? OR item_id = ?)
    `).all(Number(params.targetId) || -1, String(params.targetId)) as any[];

    let primaryRow = targetRows[0];
    let messageId: number;
    let patientId: string;

    if (!primaryRow) {
      const msgRow = db.prepare(`
        SELECT id, user_id, conversation_id FROM messages WHERE id = ?
      `).get(Number(params.targetId) || -1) as any;

      if (!msgRow) {
        const err = new Error("Review item not found") as any;
        err.status = 404;
        throw err;
      }

      messageId = msgRow.id;
      patientId = msgRow.user_id;

      const queueInsert = db.prepare(`
        INSERT INTO review_queue(
          user_id, conversation_id, item_type, item_id, status, reason_code, reason
        ) VALUES(?, ?, 'MESSAGE', ?, 'PENDING', 'LEGACY', 'Legacy message review')
      `).run(patientId, msgRow.conversation_id, String(messageId));

      primaryRow = {
        id: queueInsert.lastInsertRowid,
        user_id: patientId,
        conversation_id: msgRow.conversation_id,
        item_type: "MESSAGE",
        item_id: String(messageId),
        status: "PENDING",
      };
    } else {
      messageId = Number(primaryRow.item_id);
      patientId = primaryRow.user_id;
    }

    const assignment = db.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?
    `).get(params.doctorId, patientId);

    if (!assignment) {
      const err = new Error("Doctor is not assigned to this patient") as any;
      err.status = 403;
      throw err;
    }

    const targetMsg = db.prepare(`SELECT is_offline_guidance FROM messages WHERE id = ?`).get(messageId) as any;
    if (targetMsg && Boolean(targetMsg.is_offline_guidance)) {
      const err = new Error("Cannot approve an offline guidance message; patient requires direct clinical follow-up") as any;
      err.status = 409;
      throw err;
    }

    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const latestEvent = db.prepare(`
        SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
      `).get(messageId) as any;

      if (latestEvent?.action === "APPROVE") {
        db.exec("COMMIT;");
        return { ok: true, status: "APPROVED", idempotent: true };
      }

      if (latestEvent?.action === "REJECT" || primaryRow.status === "REJECTED") {
        const err = new Error("Item is rejected. Revoke rejection before approving.") as any;
        err.status = 409;
        throw err;
      }

      db.prepare(`
        INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
        VALUES(?, ?, ?, ?, 'APPROVE', ?)
      `).run(primaryRow.id, messageId, patientId, params.doctorId, cleanNote);

      db.prepare(`
        UPDATE review_queue 
        SET status = 'APPROVED', resolved_at = CURRENT_TIMESTAMP, doctor_notes = ?
        WHERE item_type = 'MESSAGE' AND item_id = ?
      `).run(cleanNote, String(messageId));

      const hasOriginalTrustLabel = (db.prepare("PRAGMA table_info(messages)").all() as { name: string }[])
        .some(c => c.name === "original_trust_label");
      if (hasOriginalTrustLabel) {
        db.prepare(`
          UPDATE messages 
          SET original_trust_label = trust_label 
          WHERE id = ? AND original_trust_label IS NULL AND (trust_label IS NULL OR trust_label != 'Doctor approved')
        `).run(messageId);
      }

      db.prepare(`
        UPDATE messages SET trust_label = 'Doctor approved' WHERE id = ?
      `).run(messageId);

      const existingApproval = db.prepare(`
        SELECT id FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?
      `).get(String(messageId)) as any;

      if (existingApproval) {
        db.prepare(`
          UPDATE doctor_approvals 
          SET doctor_id = ?, approved_at = CURRENT_TIMESTAMP, clinical_notes = ?
          WHERE id = ?
        `).run(params.doctorId, cleanNote, existingApproval.id);
      } else {
        db.prepare(`
          INSERT INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes)
          VALUES(?, 'MESSAGE', ?, ?)
        `).run(params.doctorId, String(messageId), cleanNote);
      }

      db.exec("COMMIT;");
      return { ok: true, status: "APPROVED" };
    } catch (e) {
      db.exec("ROLLBACK;");
      throw e;
    }
  },

  rejectDoctorReview(params: {
    doctorId: string;
    targetId: string | number;
    note: string;
  }): { ok: boolean; status: "REJECTED"; idempotent?: boolean } {
    if (!params.note || typeof params.note !== "string" || params.note.trim().length === 0) {
      const err = new Error("Clinical note is required for rejection") as any;
      err.status = 400;
      throw err;
    }
    if (params.note.length > 1000) {
      const err = new Error("Clinical note exceeds 1000 characters maximum") as any;
      err.status = 400;
      throw err;
    }
    const cleanNote = params.note.replace(/<[^>]*>/g, "").trim();
    if (cleanNote.length === 0) {
      const err = new Error("Clinical note is required for rejection") as any;
      err.status = 400;
      throw err;
    }

    const targetRows = db.prepare(`
      SELECT * FROM review_queue 
      WHERE item_type = 'MESSAGE' AND (id = ? OR item_id = ?)
    `).all(Number(params.targetId) || -1, String(params.targetId)) as any[];

    let primaryRow = targetRows[0];
    let messageId: number;
    let patientId: string;

    if (!primaryRow) {
      const msgRow = db.prepare(`
        SELECT id, user_id, conversation_id FROM messages WHERE id = ?
      `).get(Number(params.targetId) || -1) as any;

      if (!msgRow) {
        const err = new Error("Review item not found") as any;
        err.status = 404;
        throw err;
      }

      messageId = msgRow.id;
      patientId = msgRow.user_id;

      const queueInsert = db.prepare(`
        INSERT INTO review_queue(
          user_id, conversation_id, item_type, item_id, status, reason_code, reason
        ) VALUES(?, ?, 'MESSAGE', ?, 'PENDING', 'LEGACY', 'Legacy message review')
      `).run(patientId, msgRow.conversation_id, String(messageId));

      primaryRow = {
        id: queueInsert.lastInsertRowid,
        user_id: patientId,
        conversation_id: msgRow.conversation_id,
        item_type: "MESSAGE",
        item_id: String(messageId),
        status: "PENDING",
      };
    } else {
      messageId = Number(primaryRow.item_id);
      patientId = primaryRow.user_id;
    }

    const assignment = db.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?
    `).get(params.doctorId, patientId);

    if (!assignment) {
      const err = new Error("Doctor is not assigned to this patient") as any;
      err.status = 403;
      throw err;
    }

    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const latestEvent = db.prepare(`
        SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
      `).get(messageId) as any;

      if (latestEvent?.action === "REJECT") {
        db.exec("COMMIT;");
        return { ok: true, status: "REJECTED", idempotent: true };
      }

      if (latestEvent?.action === "APPROVE" || primaryRow.status === "APPROVED") {
        const err = new Error("Cannot reject an approved item; revoke approval first.") as any;
        err.status = 409;
        throw err;
      }

      db.prepare(`
        INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
        VALUES(?, ?, ?, ?, 'REJECT', ?)
      `).run(primaryRow.id, messageId, patientId, params.doctorId, cleanNote);

      db.prepare(`
        UPDATE review_queue 
        SET status = 'REJECTED', resolved_at = CURRENT_TIMESTAMP, doctor_notes = ?
        WHERE item_type = 'MESSAGE' AND item_id = ?
      `).run(cleanNote, String(messageId));

      db.prepare(`
        UPDATE messages SET trust_label = 'Needs review' WHERE id = ?
      `).run(messageId);

      db.exec("COMMIT;");
      return { ok: true, status: "REJECTED" };
    } catch (e) {
      db.exec("ROLLBACK;");
      throw e;
    }
  },

  revokeDoctorReview(params: {
    doctorId: string;
    targetId: string | number;
    note?: string;
  }): { ok: boolean; status: "PENDING" } {
    if (params.note && params.note.length > 1000) {
      const err = new Error("Clinical note exceeds 1000 characters maximum") as any;
      err.status = 400;
      throw err;
    }
    const cleanNote = params.note ? params.note.replace(/<[^>]*>/g, "").trim() : null;

    const targetRows = db.prepare(`
      SELECT * FROM review_queue 
      WHERE item_type = 'MESSAGE' AND (id = ? OR item_id = ?)
    `).all(Number(params.targetId) || -1, String(params.targetId)) as any[];

    let primaryRow = targetRows[0];
    let messageId: number;
    let patientId: string;

    if (!primaryRow) {
      const msgRow = db.prepare(`
        SELECT id, user_id, conversation_id FROM messages WHERE id = ?
      `).get(Number(params.targetId) || -1) as any;

      if (!msgRow) {
        const err = new Error("Review item not found") as any;
        err.status = 404;
        throw err;
      }

      messageId = msgRow.id;
      patientId = msgRow.user_id;

      const queueInsert = db.prepare(`
        INSERT INTO review_queue(
          user_id, conversation_id, item_type, item_id, status, reason_code, reason
        ) VALUES(?, ?, 'MESSAGE', ?, 'PENDING', 'LEGACY', 'Legacy message review')
      `).run(patientId, msgRow.conversation_id, String(messageId));

      primaryRow = {
        id: queueInsert.lastInsertRowid,
        user_id: patientId,
        conversation_id: msgRow.conversation_id,
        item_type: "MESSAGE",
        item_id: String(messageId),
        status: "PENDING",
      };
    } else {
      messageId = Number(primaryRow.item_id);
      patientId = primaryRow.user_id;
    }

    const assignment = db.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?
    `).get(params.doctorId, patientId);

    if (!assignment) {
      const err = new Error("Doctor is not assigned to this patient") as any;
      err.status = 403;
      throw err;
    }

    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const latestEvent = db.prepare(`
        SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
      `).get(messageId) as any;

      const hasLegacyApproval = db.prepare(`
        SELECT * FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?
      `).get(String(messageId)) as any;

      const isPending = (latestEvent?.action === "REVOKE" || (!latestEvent && primaryRow.status === "PENDING")) && !hasLegacyApproval;

      if (isPending) {
        const err = new Error("Item is already pending review.") as any;
        err.status = 409;
        throw err;
      }

      // If legacy approval exists without any prior APPROVE event, record an APPROVE event first
      const hasApproveEvent = db.prepare(`
        SELECT 1 FROM review_events WHERE message_id = ? AND action = 'APPROVE' LIMIT 1
      `).get(messageId);

      if (hasLegacyApproval && !hasApproveEvent) {
        db.prepare(`
          INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
          VALUES(?, ?, ?, ?, 'APPROVE', ?)
        `).run(
          primaryRow?.id ?? null,
          messageId,
          patientId,
          hasLegacyApproval.doctor_id || params.doctorId,
          hasLegacyApproval.clinical_notes || "Legacy doctor approval"
        );
      }

      db.prepare(`
        INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
        VALUES(?, ?, ?, ?, 'REVOKE', ?)
      `).run(primaryRow.id, messageId, patientId, params.doctorId, cleanNote);

      db.prepare(`
        UPDATE review_queue 
        SET status = 'PENDING', resolved_at = NULL, doctor_notes = NULL
        WHERE item_type = 'MESSAGE' AND item_id = ?
      `).run(String(messageId));

      const hasOriginalTrustLabel = (db.prepare("PRAGMA table_info(messages)").all() as { name: string }[])
        .some(c => c.name === "original_trust_label");

      let restoredLabel: string | null = null;
      let isUnknown = false;

      if (hasOriginalTrustLabel) {
        const msgRow = db.prepare(`
          SELECT original_trust_label, is_offline_guidance, trust_label FROM messages WHERE id = ?
        `).get(messageId) as any;
        if (msgRow?.original_trust_label === "UNKNOWN" || (msgRow?.original_trust_label === null && msgRow?.trust_label === "Doctor approved" && !hasApproveEvent)) {
          isUnknown = true;
        } else {
          restoredLabel = msgRow?.original_trust_label ?? null;
        }
      } else {
        isUnknown = true;
      }

      // Safe default for messages approved before original_trust_label existed:
      // Restores 'Needs review' so clinical review is required; never produces 'Doctor approved' or 'AI-generated'
      if (isUnknown) {
        restoredLabel = "Needs review";
      }

      // Clinical safety invariant: Revoking an approval can NEVER produce 'Doctor approved' or 'AI-generated'
      if (restoredLabel === "Doctor approved" || restoredLabel === "AI-generated") {
        restoredLabel = "Needs review";
      }

      db.prepare(`
        UPDATE messages SET trust_label = ? WHERE id = ?
      `).run(restoredLabel, messageId);

      db.prepare(`
        DELETE FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?
      `).run(String(messageId));

      db.exec("COMMIT;");
      return { ok: true, status: "PENDING" };
    } catch (e) {
      db.exec("ROLLBACK;");
      throw e;
    }
  },

  followUpDoctorReview(params: {
    doctorId: string;
    targetId?: string | number;
    messageId?: string | number;
    note?: string;
  }): { ok: boolean; status: "FOLLOWED_UP"; idempotent?: boolean } {
    const rawId = params.messageId ?? params.targetId;
    const messageId = Number(rawId);
    if (!messageId || isNaN(messageId)) {
      const err = new Error("Invalid message ID") as any;
      err.status = 400;
      throw err;
    }

    if (params.note && params.note.length > 1000) {
      const err = new Error("Clinical note exceeds 1000 characters maximum") as any;
      err.status = 400;
      throw err;
    }
    // Store note as plain text; rely on client-side output escaping
    const plainTextNote = params.note ? params.note.trim() : null;

    // (b) Find existing queue row by message ID only. Never create new queue rows from follow-up.
    const queueRow = db.prepare(`
      SELECT * FROM review_queue 
      WHERE item_type = 'MESSAGE' AND item_id = ?
      ORDER BY id DESC LIMIT 1
    `).get(String(messageId)) as any;

    if (!queueRow) {
      const err = new Error("Review queue item not found for message") as any;
      err.status = 404;
      throw err;
    }

    const patientId = queueRow.user_id;

    // Assignment check FIRST before executing review event
    const assignment = db.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?
    `).get(params.doctorId, patientId);

    if (!assignment) {
      const err = new Error("Doctor is not assigned to this patient") as any;
      err.status = 403;
      throw err;
    }

    const targetMsg = db.prepare(`SELECT is_offline_guidance FROM messages WHERE id = ?`).get(messageId) as any;
    if (!targetMsg || !Boolean(targetMsg.is_offline_guidance)) {
      const err = new Error("Follow-up action is only permitted on offline guidance items") as any;
      err.status = 409;
      throw err;
    }

    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const latestEvent = db.prepare(`
        SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
      `).get(messageId) as any;

      if (latestEvent?.action === "FOLLOW_UP") {
        db.exec("COMMIT;");
        return { ok: true, status: "FOLLOWED_UP", idempotent: true };
      }

      db.prepare(`
        INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
        VALUES(?, ?, ?, ?, 'FOLLOW_UP', ?)
      `).run(queueRow.id, messageId, patientId, params.doctorId, plainTextNote);

      db.prepare(`
        UPDATE review_queue 
        SET status = 'FOLLOWED_UP', resolved_at = CURRENT_TIMESTAMP, doctor_notes = ?
        WHERE item_type = 'MESSAGE' AND item_id = ?
      `).run(plainTextNote, String(messageId));

      db.exec("COMMIT;");
      return { ok: true, status: "FOLLOWED_UP" };
    } catch (e) {
      db.exec("ROLLBACK;");
      throw e;
    }
  },

  isMessageDoctorApproved(messageId: number): boolean {
    const queueRow = db.prepare(`
      SELECT status FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ? ORDER BY id DESC LIMIT 1
    `).get(String(messageId)) as any;
    if (queueRow && queueRow.status === "PENDING") {
      return false;
    }

    const latestEvent = db.prepare(`
      SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
    `).get(messageId) as any;

    if (latestEvent) {
      return latestEvent.action === "APPROVE";
    }

    const approval = db.prepare(`
      SELECT 1 FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?
    `).get(String(messageId));
    return Boolean(approval);
  },

  getMessageReviewState(messageId: number): "NONE" | "PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP" {
    const queueRow = db.prepare(`
      SELECT status FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ? ORDER BY id DESC LIMIT 1
    `).get(String(messageId)) as any;

    if (queueRow && queueRow.status === "PENDING") {
      return "PENDING";
    }

    const latestEvent = db.prepare(`
      SELECT action FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
    `).get(messageId) as any;

    if (latestEvent) {
      if (latestEvent.action === "APPROVE") return "APPROVED";
      if (latestEvent.action === "REJECT") return "REJECTED";
      if (latestEvent.action === "REVOKE") return "PENDING";
      if (latestEvent.action === "FOLLOW_UP") return "FOLLOWED_UP";
    }

    const hasApproval = db.prepare(`
      SELECT 1 FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?
    `).get(String(messageId));
    if (hasApproval) {
      return "APPROVED";
    }

    if (queueRow) {
      if (queueRow.status === "APPROVED") return "APPROVED";
      if (queueRow.status === "REJECTED") return "REJECTED";
      if (queueRow.status === "FOLLOWED_UP") return "FOLLOWED_UP";
    }

    return "NONE";
  },

  recordSafetyEvent(userId: string, eventType: string, language: string, ruleId: string): void {
    db.prepare(`
      INSERT INTO safety_events(user_id, event_type, language, rule_id)
      VALUES(?, ?, ?, ?)
    `).run(userId, eventType, language, ruleId);
  },

  logAiUsage(params: {
    userId: string;
    model: string;
    intent?: string | null;
    tokensIn?: number;
    tokensOut?: number;
    latencyMs?: number;
    status: string;
  }): void {
    db.prepare(`
      INSERT INTO ai_usage_logs(user_id, model, intent, tokens_in, tokens_out, latency_ms, status)
      VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.userId,
      params.model,
      params.intent ?? null,
      params.tokensIn ?? 0,
      params.tokensOut ?? 0,
      params.latencyMs ?? 0,
      params.status
    );
  }
};
