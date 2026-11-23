import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AssistantOrchestrator } from "../services/assistant/orchestrator.js";
import { checkEmergency } from "../services/emergencyDetector.js";
import { chatRepository, type ChatMessage } from "../db/repositories/chatRepository.js";
import { db } from "../db/schema.js";
import { DISCLAIMER } from "../services/aiEngine.js";
import type { LLMProvider } from "../services/llm/types.js";
import type { AssistantMessage, TrustLabel } from "../services/assistant/types.js";

const askSchema = z
  .object({
    message: z.string().trim().min(1).max(2000).optional(),
    question: z.string().trim().min(1).max(2000).optional(),
    conversationId: z.string().max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasMessage = data.message !== undefined && data.message.length > 0;
    const hasQuestion = data.question !== undefined && data.question.length > 0;
    if (hasMessage && hasQuestion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either 'message' or 'question', not both",
      });
    } else if (!hasMessage && !hasQuestion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Must provide either 'message' or 'question'",
      });
    }
  });

export interface AssistantRouterOptions {
  provider?: LLMProvider;
  rateLimitMax?: number;
  emergencyRateLimitMax?: number;
  windowMs?: number;
}

export function createAssistantRouter(options: AssistantRouterOptions = {}): Router {
  const router = Router();
  const orchestrator = new AssistantOrchestrator(options.provider);
  const rateLimitMax = options.rateLimitMax ?? 10;
  const emergencyRateLimitMax = options.emergencyRateLimitMax ?? 30;
  const windowMs = options.windowMs ?? 60 * 1000;

  // In-memory rate limiting per user ID
  const rateLimitBuckets = new Map<string, number[]>();
  const emergencyRateLimitBuckets = new Map<string, number[]>();

  function isRateLimited(userId: string): boolean {
    const now = Date.now();
    const windowStart = now - windowMs;
    let timestamps = rateLimitBuckets.get(userId) || [];
    timestamps = timestamps.filter(t => t > windowStart);
    if (timestamps.length >= rateLimitMax) {
      rateLimitBuckets.set(userId, timestamps);
      return true;
    }
    timestamps.push(now);
    rateLimitBuckets.set(userId, timestamps);
    return false;
  }

  function isEmergencyRateLimited(userId: string): boolean {
    const now = Date.now();
    const windowStart = now - windowMs;
    let timestamps = emergencyRateLimitBuckets.get(userId) || [];
    timestamps = timestamps.filter(t => t > windowStart);
    if (timestamps.length >= emergencyRateLimitMax) {
      emergencyRateLimitBuckets.set(userId, timestamps);
      return true;
    }
    timestamps.push(now);
    emergencyRateLimitBuckets.set(userId, timestamps);
    return false;
  }

  router.post("/ask", async (req: Request, res: Response) => {
    try {
      // 1. Strict schema validation
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
      }

      const message = (parsed.data.message ?? parsed.data.question)!;
      const requestedConvId = parsed.data.conversationId;
      const userId = req.user!.id;

      // 2. Deterministic emergency check runs BEFORE rate limiting
      const emergency = checkEmergency(message);
      const isEmergency = emergency.isEmergency;

      // 3. Rate limiting (emergency has its own generous ceiling; when exceeded, still returns deterministic guidance with NO DB writes)
      if (isEmergency) {
        if (isEmergencyRateLimited(userId)) {
          // Emergency overflow: Deterministic guidance returned with NO DB writes and NO provider call
          const replyText = emergency.emergencyGuidance || "Please seek immediate medical emergency care.";
          return res.json({
            reply: replyText,
            answer: replyText,
            verificationStatus: "PENDING",
            food: null,
            conversationId: requestedConvId || null,
            trustLabel: null,
            tags: ["Safety guidance"],
            offlineGuidance: true,
            requiresDoctorReview: false,
            intent: "high_risk_medical",
            language: emergency.language,
            replyKind: "EMERGENCY",
          });
        }
      } else {
        if (isRateLimited(userId)) {
          return res.status(429).json({ error: "Rate limit exceeded. Please try again later." });
        }
      }

      // 4. Conversation verification / creation
      let conversationId = requestedConvId;
      if (conversationId) {
        const conv = chatRepository.getConversation(conversationId, userId);
        if (!conv) {
          return res.status(404).json({ error: "Conversation not found" });
        }
      } else {
        conversationId = chatRepository.createConversation(userId);
      }

      // 5. Load server-side history from messages for this conversation (last 10 turns / 4000 chars)
      const existingMessages = chatRepository.getConversationMessages(conversationId, userId);
      const history: AssistantMessage[] = [];
      let totalChars = 0;
      const MAX_TURNS = 10;
      const MAX_CHARS = 4000;
      const recent = existingMessages.slice(-MAX_TURNS);
      for (let i = recent.length - 1; i >= 0; i--) {
        const m = recent[i];
        if (totalChars + m.content.length > MAX_CHARS) break;
        history.unshift({
          role: m.role,
          content: m.content,
        });
        totalChars += m.content.length;
      }

      // 6. Persist user message
      const userMsgId = chatRepository.addMessage({
        conversationId,
        userId,
        role: "user",
        content: message,
      });

      // 7. Run orchestrator
      const startTime = Date.now();
      const response = await orchestrator.processMessage({
        userId,
        message,
        history,
        provider: options.provider,
      });
      const latencyMs = Date.now() - startTime;

      // Invariant: route never returns or writes 'Doctor approved' and never writes status 'VERIFIED'
      let safeTrustLabel: TrustLabel = response.trustLabel;
      if ((safeTrustLabel as string | null) === "Doctor approved") {
        safeTrustLabel = "Needs review";
      }

      // 8. Persist assistant message
      const assistantMsgId = chatRepository.addMessage({
        conversationId,
        userId,
        role: "assistant",
        content: response.replyText,
        intent: response.intent,
        trustLabel: safeTrustLabel,
        isOfflineGuidance: response.offlineGuidance,
        replyKind: response.replyKind,
        escalationStatus: "NONE",
      });

      // 9. Enqueue doctor review if required (single row per message with joined reasons)
      if (response.requiresDoctorReview && response.reviewReasons && response.reviewReasons.length > 0) {
        const assignedDoctorId = chatRepository.getAssignedDoctorId(userId);
        chatRepository.enqueueMessageReview({
          userId,
          conversationId,
          messageId: assistantMsgId,
          questionMessageId: userMsgId,
          reviewReasons: response.reviewReasons,
          assignedDoctorId,
        });
      }

      // 10. Content-free audit and safety logs
      chatRepository.logAiUsage({
        userId,
        model: options.provider ? "fake-provider" : "offline-engine",
        intent: response.intent,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs,
        status: response.executionStatus || (options.provider ? "SUCCESS" : "FALLBACK_OFFLINE"),
      });

      if (
        response.replyKind === "EMERGENCY" ||
        response.intent === "high_risk_medical" ||
        response.tags.includes("Safety guidance")
      ) {
        const realRuleId =
          response.safetyRuleId ||
          (isEmergency ? (emergency.ruleId || emergency.category) : null) ||
          response.replyKind ||
          "EMERGENCY";

        chatRepository.recordSafetyEvent(
          userId,
          response.replyKind || "EMERGENCY",
          response.language,
          realRuleId
        );
      }

      return res.json({
        reply: response.replyText,
        // Client contract compatibility fields for legacy Assistant.tsx
        answer: response.replyText,
        verificationStatus: "PENDING",
        food: null,
        conversationId,
        trustLabel: safeTrustLabel,
        tags: response.tags,
        offlineGuidance: response.offlineGuidance,
        requiresDoctorReview: response.requiresDoctorReview,
        intent: response.intent,
        language: response.language,
        replyKind: response.replyKind,
      });
    } catch (err) {
      console.error("[ASSISTANT_ROUTE_ERROR] Processing failed (content-free status 500)");
      return res.status(500).json({ error: "Assistant unavailable" });
    }
  });

  // Minimal legacy history adapter (<40 lines): maps legacy chat and new messages
  // Invariant: NEVER emits status 'VERIFIED'
  router.get("/history", (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;

      const checkLegacyApproval = db.prepare(
        "SELECT 1 FROM doctor_approvals WHERE target_type = 'LEGACY_CHAT' AND target_id = ? LIMIT 1"
      );
      const checkLegacyQueue = db.prepare(
        "SELECT status FROM review_queue WHERE item_type = 'CHAT' AND item_id = ? ORDER BY id DESC LIMIT 1"
      );

      const checkMessageApproval = db.prepare(
        "SELECT 1 FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ? LIMIT 1"
      );
      const checkMessageQueue = db.prepare(
        "SELECT status FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ? ORDER BY id DESC LIMIT 1"
      );

      const legacyRows = (db.prepare("SELECT id, question, answer, status FROM chat WHERE user_id = ? ORDER BY id ASC").all(userId) as any[])
        .map(r => {
          const hasApproval = Boolean(checkLegacyApproval.get(String(r.id)));
          const queueItem = checkLegacyQueue.get(String(r.id)) as any;

          let reviewState: "NONE" | "PENDING" | "APPROVED" | "REVOKED" = "NONE";
          if (hasApproval) {
            reviewState = "APPROVED";
          } else if (queueItem) {
            if (queueItem.status === "PENDING") reviewState = "PENDING";
            else if (queueItem.status === "APPROVED") reviewState = "APPROVED";
            else if (queueItem.status === "REJECTED") reviewState = "REVOKED";
          }

          const trustLabel = hasApproval ? "Doctor approved" : null;
          const requiresDoctorReview = reviewState === "PENDING";

          return {
            id: `legacy-${r.id}`,
            question: r.question,
            answer: r.answer,
            status: r.status === "VERIFIED" ? "PENDING" : r.status,
            trustLabel,
            tags: [] as string[],
            replyKind: null,
            offlineGuidance: false,
            reviewState,
            requiresDoctorReview,
          };
        });

      const messages = db.prepare(`
        SELECT id, role, content, intent, trust_label, is_offline_guidance, reply_kind, escalation_status 
        FROM messages WHERE user_id = ? ORDER BY id ASC
      `).all(userId) as any[];

      const paired: any[] = [];
      for (let i = 0; i < messages.length; i++) {
        if (messages[i].role === "user" && messages[i + 1]?.role === "assistant") {
          const u = messages[i];
          const a = messages[i + 1];

          const hasApproval = Boolean(checkMessageApproval.get(String(a.id)));
          const queueItem = checkMessageQueue.get(String(a.id)) as any;

          let reviewState: "NONE" | "PENDING" | "APPROVED" | "REVOKED" = "NONE";
          if (hasApproval) {
            reviewState = "APPROVED";
          } else if (queueItem) {
            if (queueItem.status === "PENDING") reviewState = "PENDING";
            else if (queueItem.status === "APPROVED") reviewState = "APPROVED";
            else if (queueItem.status === "REJECTED") reviewState = "REVOKED";
          }

          const trustLabel = hasApproval ? "Doctor approved" : (a.trust_label ?? null);
          const requiresDoctorReview = reviewState === "PENDING";

          const tags: string[] = [];
          if (Boolean(a.is_offline_guidance)) {
            tags.push("Offline guidance");
          }
          if (a.reply_kind === "EMERGENCY" || a.intent === "high_risk_medical") {
            tags.push("Safety guidance");
          }

          paired.push({
            id: `msg-${a.id}`,
            question: u.content,
            answer: a.content,
            status: a.trust_label === "Needs review" ? "NEEDS_REVIEW" : "PENDING",
            trustLabel,
            tags,
            replyKind: a.reply_kind ?? null,
            offlineGuidance: Boolean(a.is_offline_guidance),
            reviewState,
            requiresDoctorReview,
          });
          i++;
        }
      }

      res.json({
        messages: [...legacyRows, ...paired],
        disclaimer: DISCLAIMER,
      });
    } catch (err) {
      console.error("[ASSISTANT_ROUTE_ERROR] History failed (content-free status 500)");
      return res.status(500).json({ error: "Assistant history unavailable" });
    }
  });

  return router;
}
