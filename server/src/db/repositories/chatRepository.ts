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
  status: "PENDING" | "APPROVED" | "REJECTED";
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
    const info = db.prepare(`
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
