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
  relatedPlanId: string | null;
  escalationStatus: string;
  createdAt: string;
}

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
    relatedPlanId?: string | null;
    escalationStatus?: string;
  }): number {
    const info = db.prepare(`
      INSERT INTO messages(
        conversation_id, user_id, role, content, 
        intent, trust_label, is_offline_guidance, 
        related_plan_id, escalation_status
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.conversationId,
      params.userId,
      params.role,
      params.content,
      params.intent ?? null,
      params.trustLabel ?? null,
      params.isOfflineGuidance ? 1 : 0,
      params.relatedPlanId ?? null,
      params.escalationStatus ?? "NONE"
    );

    db.prepare(`
      UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(params.conversationId);

    return Number(info.lastInsertRowid);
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
    doctorId: string;
    targetType: "CHAT_MESSAGE" | "DIET_PLAN";
    targetId: string;
    clinicalNotes?: string;
  }): void {
    db.prepare(`
      INSERT INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes)
      VALUES(?, ?, ?, ?)
    `).run(
      params.doctorId,
      params.targetType,
      params.targetId,
      params.clinicalNotes ?? null
    );

    // If target is chat message, update message trust label to 'Doctor approved'
    if (params.targetType === "CHAT_MESSAGE") {
      db.prepare(`
        UPDATE messages SET trust_label = 'Doctor approved' WHERE id = ?
      `).run(Number(params.targetId));
    }

    // Resolve review queue item if pending
    db.prepare(`
      UPDATE review_queue 
      SET status = 'APPROVED', doctor_notes = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE item_type = ? AND item_id = ? AND status = 'PENDING'
    `).run(params.clinicalNotes ?? null, params.targetType === "CHAT_MESSAGE" ? "CHAT" : "DIET_PLAN", params.targetId);
  },

  isDoctorApproved(targetType: "CHAT_MESSAGE" | "DIET_PLAN", targetId: string): boolean {
    const row = db.prepare(`
      SELECT 1 FROM doctor_approvals WHERE target_type = ? AND target_id = ?
    `).get(targetType, targetId);
    return Boolean(row);
  },

  recordSafetyEvent(userId: string, eventType: string, language: string, triggerPhrase: string): void {
    db.prepare(`
      INSERT INTO safety_events(user_id, event_type, language, trigger_phrase)
      VALUES(?, ?, ?, ?)
    `).run(userId, eventType, language, triggerPhrase);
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
