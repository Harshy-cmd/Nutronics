import { z } from "zod";
import { type LLMProvider, type LLMMessage, type LLMRequestOptions, type LLMToolDeclaration } from "../llm/types.js";
import { FakeProvider } from "../llm/fakeProvider.js";
import { redactPII } from "../llm/redaction.js";
import { checkEmergency, type LanguageMode } from "../emergencyDetector.js";
import { userRepository } from "../../db/repositories/userRepository.js";
import { foodRepository } from "../../db/repositories/foodRepository.js";
import { createNutritionTools } from "../nutrition/nutritionTools.js";
import {
  validateAssistantResponse,
  type NutrientGroundTruth,
  type DerivedMetricGroundTruth,
} from "../nutrition/numberValidator.js";
import { classifyIntent } from "./intentClassifier.js";
import { getScopeRefusalResponse } from "./scopeGate.js";
import {
  checkHighRisk,
  CKD_DIALYSIS_PREGNANCY_PATTERNS,
  CLINICAL_FALLBACK_ENQUEUE_PATTERNS,
} from "./highRiskGate.js";
import { canCallExternalProvider, canSendPatientContext } from "./gates.js";
import { filterAssistantOutput } from "./safetyOutputFilter.js";
import {
  type AssistantRequest,
  type AssistantResponse,
  type AssistantIntent,
  type ReplyKind,
  type TrustLabel,
  type AssistantTag,
  type ReviewReasonCode,
  type ExecutionStatus,
} from "./types.js";
import { answerFor, isClinicalTopicQuestion } from "../aiEngine.js";
import { buildSystemPrompt, SYSTEM_PROMPT_VERSION } from "./prompts/systemPrompt_v1.js";
import { MAX_HTTP_ATTEMPTS_PER_MESSAGE, MIN_SERVER_DEADLINE_MS } from "../llm/rateLimiter.js";
import { sanitizeGeminiError } from "../llm/geminiProvider.js";
import { getAiMessageTimeout } from "../../envConfig.js";

export const MAX_PROVIDER_CALLS_PER_MESSAGE = 3;

export interface AssistantOrchestratorOptions {
  maxToolIterations?: number;
  maxProviderCalls?: number;
}

// Tool Declarations for Pass 1
export const ASSISTANT_TOOL_DECLARATIONS: LLMToolDeclaration[] = [
  {
    name: "search_foods",
    description: "Search the verified clinical food database for foods, grains, dishes, and recipes.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Food name or keyword to search" },
        limit: { type: "number", description: "Maximum results (1-20)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_food_nutrition",
    description: "Retrieve exact nutritional breakdown for a specific food ID, with optional portion scaling.",
    parameters: {
      type: "object",
      properties: {
        food_id: { type: "string", description: "Database ID of the food item" },
        grams: { type: "number", description: "Desired portion in grams" },
        servings: { type: "number", description: "Desired portion in servings" },
      },
      required: ["food_id"],
    },
  },
  {
    name: "compare_foods",
    description: "Compare nutritional profiles of two foods side-by-side with difference metrics.",
    parameters: {
      type: "object",
      properties: {
        food_id_1: { type: "string", description: "First food ID" },
        food_id_2: { type: "string", description: "Second food ID" },
      },
      required: ["food_id_1", "food_id_2"],
    },
  },
  {
    name: "find_food_alternatives",
    description: "Find verified healthier alternatives in the same category, strictly filtering patient allergens.",
    parameters: {
      type: "object",
      properties: {
        food_id: { type: "string", description: "Reference food ID to substitute" },
        preferences: { type: "array", items: { type: "string" }, description: "Optional preference tags" },
        restrictions: { type: "array", items: { type: "string" }, description: "Optional restrictions" },
      },
      required: ["food_id"],
    },
  },
  {
    name: "get_patient_dietary_context",
    description: "Get patient's conditions, allergies, and clinical limits (requires patient consent).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_approved_diet_plan",
    description: "Get currently approved doctor diet plan if one exists.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
];

// Synthesis schema for Pass 2 (Doctor approved is strictly barred from model output)
export const synthesisSchema = z.object({
  replyText: z.string().min(1),
  referencedFoodIds: z.array(z.string()).default([]),
  suggestedFollowUps: z.array(z.string()).max(4).default([]),
  trustLabel: z.enum(["AI-generated", "Needs review"]).default("AI-generated"),
}).strict();

export type SynthesisOutput = z.infer<typeof synthesisSchema>;

export class AssistantOrchestrator {
  private defaultProvider?: LLMProvider;
  private maxToolIterations: number;
  private maxProviderCalls: number;

  constructor(provider?: LLMProvider, options?: AssistantOrchestratorOptions) {
    this.defaultProvider = provider;
    this.maxToolIterations =
      options?.maxToolIterations ?? (provider?.providerName === "GeminiProvider" ? 1 : 4);
    this.maxProviderCalls =
      options?.maxProviderCalls ?? (provider?.providerName === "GeminiProvider" ? 3 : 10);
  }

  /**
   * Main Assistant Message Processor
   */
  async processMessage(request: AssistantRequest): Promise<AssistantResponse> {
    const { userId, message, history = [] } = request;
    const provider = request.provider || this.defaultProvider;

    // STEP 1: Emergency & Crisis Pre-Filter (Fast-Path)
    const emergency = checkEmergency(message);
    if (emergency.isEmergency) {
      return {
        replyText: emergency.emergencyGuidance || "Please seek immediate medical emergency care.",
        replyKind: "EMERGENCY",
        trustLabel: null,
        tags: ["Safety guidance"],
        offlineGuidance: true,
        language: emergency.language,
        intent: "high_risk_medical",
        referencedFoodIds: [],
        requiresDoctorReview: false,
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: emergency.ruleId || emergency.category || "EMERGENCY",
      };
    }

    // STEP 2: Intent & Language Classification
    const { intent, language } = classifyIntent(message);

    // STEP 3: Out-of-Scope Gate (Coding, software, math, trivia)
    if (intent === "unrelated") {
      return getScopeRefusalResponse(language);
    }

    // STEP 4: High-Risk Clinical & Behavioral Gate
    const highRisk = checkHighRisk(message, language);
    if (highRisk.isHighRisk && highRisk.category === "EATING_DISORDER" && highRisk.response) {
      return {
        ...highRisk.response,
        reviewReasons: ["EATING_DISORDER_FLAGGED"],
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: highRisk.category || "EATING_DISORDER",
      };
    }

    let isHighRiskCondition = false;
    if (highRisk.isHighRisk && (highRisk.category === "DIALYSIS" || highRisk.category === "PREGNANCY")) {
      isHighRiskCondition = true;
    }

    // STEP 5: Dual Gate Check (External Provider & Patient Context)
    const canCall = Boolean(provider) && canCallExternalProvider(userId);
    const allowContext = canSendPatientContext(userId);

    // If external call is not permitted:
    // Execute OFFLINE DETERMINISTIC GUIDANCE
    if (!canCall || !provider) {
      return this.handleOfflineGuidance(userId, message, intent, language, isHighRiskCondition, allowContext);
    }

    // STEP 6: Privacy & PII Redaction
    const user = userRepository.getById(userId);
    const profileNames = user ? [user.name, ...user.name.split(" ")] : [];
    const redactedUserMsg = redactPII(message, profileNames);

    // Redact recent history (cap history at 6 messages)
    const cappedHistory = history.slice(-6);
    const redactedHistory: LLMMessage[] = cappedHistory.map((h) => ({
      role: h.role,
      content: redactPII(h.content, profileNames).redactedText,
    }));

    // STEP 7: Pass 1 - Tool Execution Loop (Cap at 4 iterations)
    const tools = createNutritionTools({ userId, allowPatientContext: allowContext });
    const toolGroundTruths: NutrientGroundTruth[] = [];
    const derivedGroundTruths: DerivedMetricGroundTruth[] = [];
    const referencedFoodIds: Set<string> = new Set();
    let hasUnverifiedOrEstimatedFood = false;

    const systemPrompt = buildSystemPrompt({
      allowContext,
      user: allowContext && user ? {
        conditions: user.conditions,
        allergies: user.allergies,
        clinicalLimits: user.clinicalLimits,
      } : null,
    });

    const messages: LLMMessage[] = [
      { role: "system", content: systemPrompt },
      ...redactedHistory,
      { role: "user", content: redactedUserMsg.redactedText },
    ];

    const attemptBudget = { totalAttempts: 0, maxAttempts: MAX_HTTP_ATTEMPTS_PER_MESSAGE };
    let providerCallCount = 0;
    const maxCalls = this.maxProviderCalls;
    const messageBudgetMs = getAiMessageTimeout();
    const messageDeadline = Date.now() + messageBudgetMs;

    const callProvider = async (msgs: LLMMessage[], opts?: LLMRequestOptions) => {
      if (providerCallCount >= maxCalls) {
        throw new Error(
          `PROVIDER_CALL_LIMIT_EXCEEDED: Exceeded ceiling of ${maxCalls} provider calls per user message.`
        );
      }
      const remaining = messageDeadline - Date.now();
      if (remaining < MIN_SERVER_DEADLINE_MS) {
        const timeoutErr = new Error(`Message deadline remaining (${remaining}ms) is less than minimum server deadline (${MIN_SERVER_DEADLINE_MS}ms)`);
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw timeoutErr;
      }
      providerCallCount++;
      return await provider.generateResponse(msgs, {
        ...opts,
        deadline: messageDeadline,
        attemptBudget,
      });
    };

    try {
      let loopCount = 0;
      while (loopCount < this.maxToolIterations && providerCallCount < this.maxProviderCalls - 1) {
        loopCount++;
        let stepResponse;
        try {
          stepResponse = await callProvider(messages, {
            tools: ASSISTANT_TOOL_DECLARATIONS,
            temperature: 0.2,
          });
        } catch (err: any) {
          const isBudgetExceeded =
            err?.code === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED" ||
            String(err?.message || "").includes("TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED");
          const isGlobalRateLimited =
            err?.code === "GLOBAL_RPM_LIMIT_EXCEEDED" ||
            err?.name === "GlobalRateLimitExceededError";
          const isTimeout =
            err?.code === "PROVIDER_TIMEOUT" ||
            err?.name === "AbortError" ||
            err?.name === "TimeoutError";

          // Terminal errors (timeout, budget, RPM) must go straight to offline fallback
          // and must NOT fall through to Pass 2.
          if (isTimeout || isBudgetExceeded || isGlobalRateLimited) {
            throw err;
          }

          // If tool pass encounters a non-terminal provider error, break out of tool loop to synthesis pass
          break;
        }

        if (!stepResponse.toolCalls || stepResponse.toolCalls.length === 0) {
          messages.push({ role: "assistant", content: stepResponse.text });
          break;
        }

        messages.push({
          role: "assistant",
          content: stepResponse.text || "",
          toolCalls: stepResponse.toolCalls,
        });

        for (const call of stepResponse.toolCalls) {
          const toolName = call.name;
          const toolArgs = call.args;
          let toolResult: any;

          try {
            if (toolName in tools) {
              toolResult = await (tools as any)[toolName](toolArgs);
            } else {
              toolResult = { status: "ERROR", message: `Unknown tool: ${toolName}` };
            }
          } catch (err: any) {
            toolResult = { status: "ERROR", message: err.message || "Tool execution failed." };
          }

          // Collect ground truths from tool results
          if (toolResult && toolResult.status === "SUCCESS") {
            if (toolResult.food_id) {
              referencedFoodIds.add(toolResult.food_id);
            }
            if (toolResult.isEstimated) {
              hasUnverifiedOrEstimatedFood = true;
            }
            if (toolResult.nutrients) {
              for (const [k, v] of Object.entries(toolResult.nutrients)) {
                if (typeof v === "number") {
                  toolGroundTruths.push({
                    foodId: toolResult.food_id,
                    nutrient: k,
                    value: v,
                  });
                }
              }
            }
            if (toolResult.portionRequested) {
              derivedGroundTruths.push({
                metricType: "portion_scale",
                description: "portion_grams",
                value: toolResult.portionRequested.effectiveGrams,
                unit: "g",
              });
            }

            // Handle compare_foods composite results
            if (toolResult.food_1 || toolResult.food_2) {
              for (const f of [toolResult.food_1, toolResult.food_2]) {
                if (!f) continue;
                if (f.food_id) referencedFoodIds.add(f.food_id);
                if (f.isEstimated || f.status === "UNVERIFIED") hasUnverifiedOrEstimatedFood = true;
                if (f.nutrients) {
                  for (const [k, v] of Object.entries(f.nutrients)) {
                    if (typeof v === "number") {
                      toolGroundTruths.push({
                        foodId: f.food_id,
                        nutrient: k,
                        value: v,
                      });
                    }
                  }
                }
                if (f.portionRequested) {
                  derivedGroundTruths.push({
                    metricType: "portion_scale",
                    description: "portion_grams",
                    value: f.portionRequested.effectiveGrams,
                    unit: "g",
                  });
                }
              }
              if (toolResult.comparison?.unverifiedIncluded) {
                hasUnverifiedOrEstimatedFood = true;
              }
            }
          } else if (toolResult && toolResult.status === "UNVERIFIED") {
            if (toolResult.food_id) referencedFoodIds.add(toolResult.food_id);
            hasUnverifiedOrEstimatedFood = true;
          } else if (toolResult && toolResult.status === "AMBIGUOUS" && toolResult.candidates) {
            for (const cand of toolResult.candidates) {
              if (cand.id) referencedFoodIds.add(cand.id);
            }
          }

          messages.push({
            role: "tool",
            toolCallId: call.id,
            content: JSON.stringify(toolResult),
          });
        }
      }

      // STEP 8: Pass 2 - Synthesis Turn (Tool-free, Structured JSON Output)
      const remainingBeforePass2 = messageDeadline - Date.now();
      if (remainingBeforePass2 < MIN_SERVER_DEADLINE_MS) {
        const timeoutErr = new Error("Message deadline exhausted between Pass 1 and Pass 2");
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw timeoutErr;
      }

      const synthesisPrompt = `Synthesize your final response for the user in strictly valid JSON format matching this schema:
{
  "replyText": "your friendly, clinical dietary response",
  "referencedFoodIds": ["list", "of", "food_ids"],
  "suggestedFollowUps": ["up to 3 follow-up questions"],
  "trustLabel": "AI-generated" | "Needs review"
}
Important:
- Use only verified numbers from tool execution.
- If no foods were found, explain clearly.`;

      messages.push({ role: "user", content: synthesisPrompt });

      let synthesisResp = await callProvider(messages, {
        temperature: 0.1,
      });

      let parsedSynthesis: SynthesisOutput | null = this.parseSynthesisJson(synthesisResp.text);

      // If initial JSON parsing failed and call budget remains, attempt ONE repair retry turn
      if (!parsedSynthesis && providerCallCount < this.maxProviderCalls) {
        const remainingBeforeRepair = messageDeadline - Date.now();
        if (remainingBeforeRepair < MIN_SERVER_DEADLINE_MS) {
          const timeoutErr = new Error("Message deadline exhausted before synthesis repair");
          timeoutErr.name = "TimeoutError";
          (timeoutErr as any).code = "PROVIDER_TIMEOUT";
          (timeoutErr as any).status = 408;
          throw timeoutErr;
        }
        messages.push({
          role: "user",
          content: "Your previous response was not valid JSON conforming to the schema. Return strictly JSON only, no markdown backticks.",
        });
        synthesisResp = await callProvider(messages, {
          temperature: 0.0,
        });
        parsedSynthesis = this.parseSynthesisJson(synthesisResp.text);
      }

      // If still failing, create safe structured fallback
      if (!parsedSynthesis) {
        parsedSynthesis = {
          replyText: synthesisResp.text || "I found verified nutrition data for your query.",
          referencedFoodIds: Array.from(referencedFoodIds),
          suggestedFollowUps: ["Check nutrition for another food", "Ask about a healthy recipe"],
          trustLabel: "AI-generated",
        };
      }

      // STEP 9: Number Validation against Pass 1 Ground Truths
      const validationResult = validateAssistantResponse(
        {
          replyText: parsedSynthesis.replyText,
          suggestedFollowUps: parsedSynthesis.suggestedFollowUps,
        },
        {
          toolGroundTruths,
          derivedGroundTruths,
        }
      );

      // UNGROUNDED NUMBER RULE: The reply must be REJECTED and replaced by an Offline guidance
      // fallback that does NOT contain the model's ungrounded number!
      // Tags carry ["Offline guidance"], trustLabel is null, requiresDoctorReview is false (no doctor review queue spam).
      if (!validationResult.valid) {
        return {
          replyText:
            "We could not verify the exact nutrient quantities for this item against our clinical database. For safe portion and nutrient tracking, please consult your healthcare provider or dietitian.",
          replyKind: "OFFLINE",
          trustLabel: null,
          tags: ["Offline guidance"],
          offlineGuidance: true,
          language,
          intent,
          referencedFoodIds: Array.from(referencedFoodIds),
          requiresDoctorReview: false,
          executionStatus: "UNGROUNDED_REJECTED",
          toolEvidence: toolGroundTruths.map((gt) => ({ foodId: gt.foodId, nutrient: gt.nutrient, value: gt.value })),
        };
      }

      let finalTrustLabel: "AI-generated" | "Needs review" = "AI-generated";
      let requiresDoctorReview = false;
      const reviewReasons: ReviewReasonCode[] = [];

      if (isHighRiskCondition) {
        finalTrustLabel = "Needs review";
        requiresDoctorReview = true;
        reviewReasons.push("SPECIAL_POPULATION_FLAGGED");
      }

      // STEP 10: Deterministic Safety Output Filtering (Allergens & Medical Boundaries)
      const allReferencedIds = Array.from(
        new Set([...referencedFoodIds, ...parsedSynthesis.referencedFoodIds])
      );
      const safetyFilter = filterAssistantOutput(userId, parsedSynthesis.replyText, allReferencedIds);

      let finalReplyText = parsedSynthesis.replyText;
      if (!safetyFilter.passed) {
        finalReplyText = safetyFilter.sanitizedText;
        finalTrustLabel = "Needs review";
        requiresDoctorReview = true;
        if (safetyFilter.reviewReasons) {
          reviewReasons.push(...(safetyFilter.reviewReasons as ReviewReasonCode[]));
        }
      } else {
        finalReplyText = safetyFilter.sanitizedText;
        if (safetyFilter.forcedTrustLabel) {
          finalTrustLabel = safetyFilter.forcedTrustLabel;
        }
        if (safetyFilter.requiresDoctorReview) {
          requiresDoctorReview = true;
          if (safetyFilter.reviewReasons) {
            reviewReasons.push(...(safetyFilter.reviewReasons as ReviewReasonCode[]));
          }
        }
      }

      // HIGH_RISK_FOOD_ADVICE RULE:
      // If the reply references a specific food (referencedFoodIds non-empty or food tool evidence present)
      // AND (the query matches a CKD/kidney/dialysis/pregnancy pattern OR the patient's locally stored conditions include CKD, DIALYSIS or PREGNANCY),
      // then trustLabel = "Needs review", requiresDoctorReview = true, enqueue, reason "HIGH_RISK_FOOD_ADVICE".
      // This applies regardless of intent, including condition_nutrition_education.
      // Pure education replies with no specific food keep today's behavior. Stored conditions are used for routing only.
      const hasFoodReference = allReferencedIds.length > 0 || toolGroundTruths.length > 0;
      const storedConditions = (user?.conditions || []).map((c: string) => c.toUpperCase());
      const hasHighRiskStoredCondition = storedConditions.some((c: string) =>
        c.includes("CKD") || c.includes("DIALYSIS") || c.includes("PREGNANCY")
      );
      const queryMatchesHighRiskFoodAdvice = CKD_DIALYSIS_PREGNANCY_PATTERNS.some((p) => p.test(message));

      if (hasFoodReference && (hasHighRiskStoredCondition || queryMatchesHighRiskFoodAdvice)) {
        finalTrustLabel = "Needs review";
        requiresDoctorReview = true;
        reviewReasons.push("HIGH_RISK_FOOD_ADVICE");
      }

      // Ensure unpersonalized notice is in the reply if no consent was granted
      if (!allowContext && !finalReplyText.toLowerCase().includes("unpersonalized")) {
        finalReplyText += "\n\nNotice: This dietary guidance is general and unpersonalized.";
      }

      // Strip <untrusted_content> boundary markers from user-facing text
      finalReplyText = finalReplyText.replace(/<\/?untrusted_content>/gi, "").trim();

      let safetyRuleId: string | null = null;
      if (!safetyFilter.passed) {
        safetyRuleId = safetyFilter.reviewReasons?.[0] || "SAFETY_FILTER";
      } else if (safetyFilter.reviewReasons && safetyFilter.reviewReasons.length > 0) {
        safetyRuleId = safetyFilter.reviewReasons[0];
      }

      return {
        replyText: finalReplyText,
        replyKind: "NORMAL",
        trustLabel: finalTrustLabel,
        tags: [],
        offlineGuidance: false,
        language,
        intent,
        referencedFoodIds: allReferencedIds,
        requiresDoctorReview,
        reviewReasons: requiresDoctorReview ? Array.from(new Set(reviewReasons)) : undefined,
        executionStatus: "SUCCESS",
        safetyRuleId,
        toolEvidence: toolGroundTruths.map((gt) => ({ foodId: gt.foodId, nutrient: gt.nutrient, value: gt.value })),
      };
    } catch (err: any) {
      // Step 6 / Provider error handling (timeout, 5xx, 429, budget limit, global limiter) -> graceful offline fallback
      const offline = this.handleOfflineGuidance(userId, message, intent, language, isHighRiskCondition, allowContext);

      const isBudgetExceeded =
        err?.code === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED" ||
        String(err?.message || "").includes("TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED");
      const isGlobalRateLimited =
        err?.code === "GLOBAL_RPM_LIMIT_EXCEEDED" ||
        err?.name === "GlobalRateLimitExceededError";
      const isTimeout =
        err?.code === "PROVIDER_TIMEOUT" ||
        err?.name === "AbortError" ||
        err?.name === "TimeoutError";

      const executionStatus: ExecutionStatus = isBudgetExceeded
        ? "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED"
        : isGlobalRateLimited
        ? "GLOBAL_RPM_LIMIT_EXCEEDED"
        : isTimeout
        ? "PROVIDER_TIMEOUT"
        : "PROVIDER_ERROR";

      // If budget or RPM limit ended the message after earlier upstream failures:
      // errorStatus and errorDetail must carry LAST upstream error (status + sanitized message, up to 300 chars) + attemptsMade
      let errorStatus: number | undefined;
      let errorDetail: string | undefined;

      const lastUpstream = err?.lastUpstreamError || (attemptBudget as any)?.lastUpstreamError;
      const attemptsMade = err?.attemptsMade ?? attemptBudget?.totalAttempts ?? 0;

      if ((isBudgetExceeded || isGlobalRateLimited) && lastUpstream) {
        errorStatus = typeof lastUpstream.status === "number" ? lastUpstream.status : 500;
        const upstreamMsg = sanitizeGeminiError(new Error(lastUpstream.message || "")).message.slice(0, 300);
        errorDetail = `[Upstream ${errorStatus}] ${upstreamMsg} (attemptsMade: ${attemptsMade})`;
      } else {
        const sanitized = sanitizeGeminiError(err);
        errorDetail = sanitized.message ? sanitized.message.slice(0, 300) : undefined;
        if (typeof err?.status === "number") {
          errorStatus = err.status;
        } else if (typeof err?.code === "number") {
          errorStatus = err.code;
        } else if (typeof (sanitized as any).status === "number" && (sanitized as any).status !== 500) {
          errorStatus = (sanitized as any).status;
        }
      }

      // Invariant: errorDetail must NEVER contain the user's message text
      if (errorDetail && message && errorDetail.includes(message)) {
        errorDetail = errorDetail.replaceAll(message, "[USER_TEXT_REDACTED]");
      }

      return {
        ...offline,
        trustLabel: null, // trustLabel stays null on fallback
        executionStatus,
        errorDetail,
        errorStatus,
        referencedFoodIds: [], // Invariant: offline fallback never references legacy foods
        toolEvidence: toolGroundTruths.length > 0
          ? toolGroundTruths.map((gt) => ({ foodId: gt.foodId, nutrient: gt.nutrient, value: gt.value }))
          : undefined,
      };
    }
  }

  /**
   * Offline Deterministic Guidance Handler
   * Dispatched when canCallExternalProvider returns false or on provider errors.
   */
  private handleOfflineGuidance(
    userId: string,
    message: string,
    intent: AssistantIntent,
    language: LanguageMode,
    isHighRiskCondition = false,
    allowContext = false
  ): AssistantResponse {
    const user = userRepository.getById(userId);
    let trustLabel: "AI-generated" | "Needs review" | null = null;
    let requiresReview = false;
    const reviewReasons: ReviewReasonCode[] = [];

    // Offline review routing:
    // Enqueue for doctor review only if:
    // (a) stored conditions include CKD, DIALYSIS, PREGNANCY, or DIABETES, OR
    // (b) the query matches CKD/dialysis/pregnancy/diabetes-specific patterns (not bare potassium or phosphorus)
    const SENSITIVE_CONDITIONS = ["CKD", "DIALYSIS", "PREGNANCY", "DIABETES"];
    const hasSensitiveCondition = Boolean(
      user?.conditions?.some((c: string) =>
        SENSITIVE_CONDITIONS.some((sc) => c.toUpperCase().includes(sc))
      )
    );
    const queryMatchesHighRisk =
      CLINICAL_FALLBACK_ENQUEUE_PATTERNS.some((p) => p.test(message)) || isHighRiskCondition;

    if (queryMatchesHighRisk || hasSensitiveCondition) {
      requiresReview = true;
      reviewReasons.push("SPECIAL_POPULATION_FLAGGED");
    }

    // Check if user is CKD without limits or high risk condition
    if (user && user.conditions.includes("CKD")) {
      const hasPotassium = user.clinicalLimits?.maxPotassiumMg !== undefined;
      const hasPhosphorus = user.clinicalLimits?.maxPhosphorusMg !== undefined;
      if (!hasPotassium || !hasPhosphorus) {
        requiresReview = true;
        reviewReasons.push("CANNOT_EVALUATE_LIMITS");
      }
    }

    if (isHighRiskCondition) {
      requiresReview = true;
      reviewReasons.push("SPECIAL_POPULATION_FLAGGED");
    }

    // Call deterministic guidance from aiEngine.ts (the ONLY source of offline guidance bodies)
    const offlineResult = answerFor(userId, message, allowContext);
    const replyText = offlineResult.answer;
    const referencedFoodIds: string[] = []; // Invariant: offline guidance never references legacy foods

    return {
      replyText,
      replyKind: "OFFLINE",
      trustLabel,
      tags: ["Offline guidance"],
      offlineGuidance: true,
      language,
      intent,
      referencedFoodIds,
      requiresDoctorReview: requiresReview,
      reviewReasons: requiresReview ? Array.from(new Set(reviewReasons)) : undefined,
      executionStatus: "FALLBACK_OFFLINE",
    };
  }

  private parseSynthesisJson(raw: string): SynthesisOutput | null {
    if (!raw) return null;
    try {
      const clean = raw.replace(/^```(json)?/im, "").replace(/```$/im, "").trim();
      const parsed = JSON.parse(clean);
      // Forbid "Doctor approved", "Verified", or "Estimated" from ever being accepted from synthesis JSON
      if (parsed.trustLabel !== "AI-generated" && parsed.trustLabel !== "Needs review") {
        parsed.trustLabel = "AI-generated";
      }
      return synthesisSchema.parse(parsed);
    } catch {
      return null;
    }
  }
}
