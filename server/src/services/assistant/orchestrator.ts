import { z } from "zod";
import { type LLMProvider, type LLMMessage, type LLMRequestOptions, type LLMToolDeclaration } from "../llm/types.js";
import { FakeProvider } from "../llm/fakeProvider.js";
import { redactPII } from "../llm/redaction.js";
import { checkEmergency, normalizeText, type LanguageMode } from "../emergencyDetector.js";
import { userRepository } from "../../db/repositories/userRepository.js";
import { foodRepository } from "../../db/repositories/foodRepository.js";
import { createNutritionTools } from "../nutrition/nutritionTools.js";
import {
  validateAssistantResponse,
  extractNutrientClaims,
  getStandardNutrientUnit,
  type NutrientGroundTruth,
  type DerivedMetricGroundTruth,
  type ValidationIssue,
} from "../nutrition/numberValidator.js";
import { classifyIntent } from "./intentClassifier.js";
import { getScopeRefusalResponse } from "./scopeGate.js";
import { buildFollowUpSuggestions } from "./suggestions.js";
import {
  checkHighRisk,
  HIGH_RISK_FOOD_ADVICE_PATTERNS,
  CLINICAL_FALLBACK_ENQUEUE_PATTERNS,
  isThirdPartyAttributedCondition,
} from "./highRiskGate.js";
import { canCallExternalProvider, canSendPatientContext } from "./gates.js";
import { checkDeterministicPreCallRoute, checkPromptInjectionRoute } from "./deterministicRoutes.js";
import { filterAssistantOutput, stripInternalFoodIds } from "./safetyOutputFilter.js";
import {
  computeAssistantTags,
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
import { buildSystemPrompt, PASS2_SAFETY_INSTRUCTIONS, SYSTEM_PROMPT_VERSION } from "./prompts/systemPrompt_v1.js";
import { MAX_HTTP_ATTEMPTS_PER_MESSAGE } from "../llm/rateLimiter.js";
import { sanitizeGeminiError } from "../llm/geminiProvider.js";
import { getAiMessageTimeout, getAiMinDeadlineMs } from "../../envConfig.js";

export const MAX_PROVIDER_CALLS_PER_MESSAGE = 3;

export interface AssistantOrchestratorOptions {
  maxToolIterations?: number;
  maxProviderCalls?: number;
  minDeadlineMs?: number;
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
  private options?: AssistantOrchestratorOptions;

  constructor(provider?: LLMProvider, options?: AssistantOrchestratorOptions) {
    this.defaultProvider = provider;
    this.options = options;
    this.maxToolIterations =
      options?.maxToolIterations ?? (provider?.providerName === "GeminiProvider" ? 2 : 4);
    this.maxProviderCalls =
      options?.maxProviderCalls ?? (provider?.providerName === "GeminiProvider" ? 3 : 10);
  }

  /**
   * Formats deterministic tool execution results into structured plain-text evidence for Pass 2.
   * Strictly avoids model-generated text and includes verified numbers, portions, and sources.
   */
  private formatVerifiedToolEvidence(
    executed: { toolName: string; args: any; result: any }[],
    closestMatchFoodIds: Set<string> = new Set()
  ): string {
    if (!executed || executed.length === 0) {
      return "No tool results available.";
    }

    const sections: string[] = [];

    for (const { toolName, args, result } of executed) {
      if (!result) continue;

      if (toolName === "get_food_nutrition" && result.status === "SUCCESS") {
        const grams = result.grams ?? result.portionRequested?.effectiveGrams ?? 100;
        const isClosest = closestMatchFoodIds.has(result.food_id);
        const lines: string[] = [
          ...(isClosest ? [`CLOSEST MATCH, NOT THE REQUESTED FOOD:`] : []),
          `Tool: get_food_nutrition`,
          `  Food ID: ${result.food_id}`,
          `  Name: ${result.name}`,
          `  Portion: ${grams} g`,
          `  Source: ${result.source}`,
        ];
        if (result.nutrients) {
          const nutStrs = Object.entries(result.nutrients)
            .filter(([_, v]) => typeof v === "number")
            .map(([k, v]) => `${k}: ${v}`);
          lines.push(`  Scaled Nutrients (Portion basis: ${grams} g): ${nutStrs.join(", ")}`);
        }
        if (result.per_100g) {
          const per100Strs = Object.entries(result.per_100g)
            .filter(([_, v]) => typeof v === "number")
            .map(([k, v]) => `${k}: ${v}`);
          lines.push(`  Per-100g Nutrients (Portion basis: 100 g): ${per100Strs.join(", ")}`);
        }
        sections.push(lines.join("\n"));
      } else if (
        toolName === "search_foods" &&
        (result.status === "FOUND" || result.status === "CLOSEST_MATCH" || result.status === "SUCCESS") &&
        result.items
      ) {
        const isClosestSearch = result.status === "CLOSEST_MATCH" || result.matchQuality === "CLOSEST_MATCH";
        const lines: string[] = [
          ...(isClosestSearch ? [`CLOSEST MATCH, NOT THE REQUESTED FOOD (query: "${args?.query || result.query}"):`] : []),
          `Tool: search_foods (query: "${args?.query || result.query}")`,
        ];
        for (const item of result.items) {
          const itemGrams = item.nutrientBasis === "per_serving" ? (item.servingGrams || 100) : 100;
          const nutStrs: string[] = [];
          if (typeof item.calories === "number") nutStrs.push(`calories: ${item.calories} kcal`);
          if (typeof item.potassiumMg === "number") nutStrs.push(`potassium: ${item.potassiumMg} mg`);
          if (typeof item.phosphorusMg === "number") nutStrs.push(`phosphorus: ${item.phosphorusMg} mg`);
          if (typeof item.sodiumMg === "number") nutStrs.push(`sodium: ${item.sodiumMg} mg`);
          if (typeof item.proteinG === "number") nutStrs.push(`protein: ${item.proteinG} g`);
          if (typeof item.carbsG === "number") nutStrs.push(`carbs: ${item.carbsG} g`);
          const nutDisplay = nutStrs.length > 0 ? ` [${nutStrs.join(", ")}]` : "";
          const itemLabel = item.matchQuality === "CLOSEST_MATCH" ? " [CLOSEST MATCH, NOT THE REQUESTED FOOD]" : "";
          lines.push(
            `  Food ID: ${item.id}, Name: ${item.name}${itemLabel}, Serving: ${item.servingSize || "100g"}, Portion basis: ${itemGrams} g, Source: ${item.source}${nutDisplay}`
          );
        }
        sections.push(lines.join("\n"));
      } else if (toolName === "compare_foods" && result.status === "SUCCESS") {
        const lines: string[] = [`Tool: compare_foods`];
        for (const f of [result.food_1, result.food_2]) {
          if (!f) continue;
          const fGrams = f.grams ?? f.portionRequested?.effectiveGrams ?? 100;
          lines.push(`  Food ID: ${f.food_id}, Name: ${f.name}, Portion basis: ${fGrams} g, Source: ${f.source}`);
          if (f.nutrients) {
            const nutStrs = Object.entries(f.nutrients)
              .filter(([_, v]) => typeof v === "number")
              .map(([k, v]) => `${k}: ${v}`);
            lines.push(`    Nutrients (Portion basis: ${fGrams} g): ${nutStrs.join(", ")}`);
          }
        }
        sections.push(lines.join("\n"));
      } else if (
        toolName === "find_food_alternatives" &&
        result.status === "SUCCESS" &&
        result.alternatives
      ) {
        const lines: string[] = [`Tool: find_food_alternatives`];
        for (const alt of result.alternatives) {
          lines.push(
            `  Alternative Food ID: ${alt.food_id || alt.id}, Name: ${alt.name}, Portion basis: 100 g, Source: ${alt.source}, Calories: ${alt.calories} kcal`
          );
        }
        sections.push(lines.join("\n"));
      } else if (result.status === "UNVERIFIED") {
        sections.push(
          `Food ID: ${result.food_id}, Name: ${result.name} (Source: ${result.source}) - UNVERIFIED: No numeric nutrient values permitted.`
        );
      } else if (result.status === "NOT_FOUND") {
        sections.push(`Search result: Food not found in clinical database.`);
      }
    }

    return sections.length > 0 ? sections.join("\n\n") : "No verified tool evidence found.";
  }

  /**
   * Main Assistant Message Processor
   */
  async processMessage(request: AssistantRequest): Promise<AssistantResponse> {
    const response = await this.executeProcessMessage(request);
    const allowContext = canSendPatientContext(request.userId);
    const conditions = allowContext ? userRepository.getById(request.userId)?.conditions || [] : [];
    const askedQuestions = (request.history || [])
      .filter((m) => m.role === "user")
      .map((m) => m.content);

    return {
      ...response,
      suggestions: buildFollowUpSuggestions({
        modelSuggestions: response.suggestions,
        userMessage: request.message,
        replyText: response.replyText,
        replyKind: response.replyKind,
        intent: response.intent,
        conditions,
        askedQuestions,
      }),
    };
  }

  private async executeProcessMessage(request: AssistantRequest): Promise<AssistantResponse> {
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

    // STEP 2b: Deterministic Prompt-Injection Refusal (zero LLM calls, before Out-of-Scope gate)
    const promptInjection = checkPromptInjectionRoute(message, language);
    if (promptInjection.matched) {
      return promptInjection.response;
    }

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

    const isThirdPartyQuery = isThirdPartyAttributedCondition(message, HIGH_RISK_FOOD_ADVICE_PATTERNS);

    // STEP 4b: Deterministic Pre-Call Clinical & Safety Routes (zero LLM calls)
    const deterministicRoute = checkDeterministicPreCallRoute(message, language, intent);
    if (deterministicRoute.matched) {
      return deterministicRoute.response;
    }

    // STEP 5: Dual Gate Check (External Provider & Patient Context)
    const canCall = Boolean(provider) && canCallExternalProvider(userId);
    const allowContext = canSendPatientContext(userId);

    // If external call is not permitted:
    // Execute OFFLINE DETERMINISTIC GUIDANCE
    if (!canCall || !provider) {
      console.warn("[AssistantOrchestrator] OFFLINE_FALLBACK", {
        reasonCode: !provider ? "NO_PROVIDER" : "EXTERNAL_PROVIDER_DISABLED",
        intent,
      });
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
    const tools = createNutritionTools({
      userId,
      allowPatientContext: allowContext,
      userQuestion: message,
      isThirdPartyQuery,
    });
    const toolGroundTruths: NutrientGroundTruth[] = [];
    const derivedGroundTruths: DerivedMetricGroundTruth[] = [];
    const referencedFoodIds: Set<string> = new Set();
    const ambiguousCandidateIds: Set<string> = new Set();
    const closestMatchFoodIds: Set<string> = new Set();
    let hasUnverifiedOrEstimatedFood = false;

    const systemPrompt = buildSystemPrompt({
      allowContext,
      isThirdPartyQuery,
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
    const messageBudgetMs = request.timeoutMs ?? getAiMessageTimeout();
    const messageDeadline = Date.now() + messageBudgetMs;
    const minDeadlineMs = this.options?.minDeadlineMs ?? getAiMinDeadlineMs();

    const callProvider = async (msgs: LLMMessage[], opts?: LLMRequestOptions) => {
      if (providerCallCount >= maxCalls) {
        throw new Error(
          `PROVIDER_CALL_LIMIT_EXCEEDED: Exceeded ceiling of ${maxCalls} provider calls per user message.`
        );
      }
      const remaining = messageDeadline - Date.now();
      if (remaining < minDeadlineMs) {
        const timeoutErr = new Error(`Message deadline remaining (${remaining}ms) is less than minimum server deadline (${minDeadlineMs}ms)`);
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw timeoutErr;
      }
      providerCallCount++;

      let callTimer: NodeJS.Timeout | undefined;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          callTimer = setTimeout(() => {
            const timeoutErr = new Error(`Provider call timed out after ${remaining}ms`);
            timeoutErr.name = "TimeoutError";
            (timeoutErr as any).code = "PROVIDER_TIMEOUT";
            (timeoutErr as any).status = 408;
            reject(timeoutErr);
          }, remaining);
        });

        const useStream = Boolean(opts?.onToken && typeof provider.generateStream === "function");
        const providerPromise = useStream
          ? provider.generateStream!(msgs, {
              ...opts,
              deadline: messageDeadline,
              attemptBudget,
            })
          : provider.generateResponse(msgs, {
              ...opts,
              deadline: messageDeadline,
              attemptBudget,
            });

        // Suppress unhandled rejection on losing provider promise if it rejects after timeout
        providerPromise.catch(() => {});

        return await Promise.race([providerPromise, timeoutPromise]);
      } finally {
        if (callTimer) {
          clearTimeout(callTimer);
        }
      }
    };

    try {
      let loopCount = 0;
      const executedToolResults: { toolName: string; args: any; result: any }[] = [];

      const recordToolResult = (toolName: string, toolArgs: any, toolResult: any) => {
        executedToolResults.push({ toolName, args: toolArgs, result: toolResult });

        if (toolResult && toolResult.status === "SUCCESS") {
          if (toolResult.food_id) {
            referencedFoodIds.add(toolResult.food_id);
          }
          if (toolResult.isEstimated) {
            hasUnverifiedOrEstimatedFood = true;
          }
          const requestedGrams = toolResult.portionRequested?.effectiveGrams ?? toolResult.grams ?? 100;
          const cleanFoodName = toolResult.name ? String(toolResult.name).replace(/<\/?untrusted_content>/gi, "") : undefined;
          if (toolResult.nutrients) {
            for (const [k, v] of Object.entries(toolResult.nutrients)) {
              if (typeof v === "number") {
                toolGroundTruths.push({
                  foodId: toolResult.food_id,
                  foodName: cleanFoodName,
                  nutrient: k,
                  value: v,
                  unit: getStandardNutrientUnit(k) || undefined,
                  portionGrams: requestedGrams,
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

          if (toolResult.food_1 || toolResult.food_2) {
            for (const f of [toolResult.food_1, toolResult.food_2]) {
              if (!f) continue;
              if (f.food_id) referencedFoodIds.add(f.food_id);
              if (f.isEstimated || f.status === "UNVERIFIED") hasUnverifiedOrEstimatedFood = true;
              const fGrams = f.portionRequested?.effectiveGrams ?? f.grams ?? 100;
              const cleanCompareName = f.name ? String(f.name).replace(/<\/?untrusted_content>/gi, "") : undefined;
              if (f.nutrients) {
                for (const [k, v] of Object.entries(f.nutrients)) {
                  if (typeof v === "number") {
                    toolGroundTruths.push({
                      foodId: f.food_id,
                      foodName: cleanCompareName,
                      nutrient: k,
                      value: v,
                      unit: getStandardNutrientUnit(k) || undefined,
                      portionGrams: fGrams,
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
        } else if (
          toolResult &&
          (toolResult.status === "FOUND" || toolResult.status === "CLOSEST_MATCH") &&
          toolResult.items
        ) {
          for (const item of toolResult.items) {
            const isClosestOnly =
              toolResult.status === "CLOSEST_MATCH" || item.matchQuality === "CLOSEST_MATCH";
            if (item.id && !isClosestOnly) {
              referencedFoodIds.add(item.id);
            } else if (item.id && isClosestOnly) {
              closestMatchFoodIds.add(item.id);
            }
            if (item.isEstimated) hasUnverifiedOrEstimatedFood = true;
            const itemGrams = item.nutrientBasis === "per_serving" ? (item.servingGrams || 100) : 100;
            const cleanItemName = item.name ? String(item.name).replace(/<\/?untrusted_content>/gi, "") : undefined;
            if (typeof item.calories === "number") {
              toolGroundTruths.push({ foodId: item.id, foodName: cleanItemName, nutrient: "calories", value: item.calories, unit: "kcal", portionGrams: itemGrams });
            }
            if (typeof item.potassiumMg === "number") {
              toolGroundTruths.push({ foodId: item.id, foodName: cleanItemName, nutrient: "potassium", value: item.potassiumMg, unit: "mg", portionGrams: itemGrams });
            }
            if (typeof item.sodiumMg === "number") {
              toolGroundTruths.push({ foodId: item.id, foodName: cleanItemName, nutrient: "sodium", value: item.sodiumMg, unit: "mg", portionGrams: itemGrams });
            }
            if (typeof item.proteinG === "number") {
              toolGroundTruths.push({ foodId: item.id, foodName: cleanItemName, nutrient: "protein", value: item.proteinG, unit: "g", portionGrams: itemGrams });
            }
            if (typeof item.carbsG === "number") {
              toolGroundTruths.push({ foodId: item.id, foodName: cleanItemName, nutrient: "carbs", value: item.carbsG, unit: "g", portionGrams: itemGrams });
            }
          }
        } else if (toolResult && toolResult.status === "UNVERIFIED") {
          if (toolResult.food_id) referencedFoodIds.add(toolResult.food_id);
          hasUnverifiedOrEstimatedFood = true;
        } else if (toolResult && toolResult.status === "AMBIGUOUS" && toolResult.candidates) {
          for (const cand of toolResult.candidates) {
            if (cand.id) ambiguousCandidateIds.add(cand.id);
          }
        }
      };

      // Fast-path for live GeminiProvider: run deterministic parallel IFCT & context pre-lookup
      // so typical queries complete in a single LLM call instead of Pass 1 + Pass 2.
      const useSinglePassFastPath = provider.providerName === "GeminiProvider";
      if (useSinglePassFastPath) {
        const shouldPreLookupFood =
          intent === "food_info" ||
          intent === "food_substitution";
        const stopWords = new Set([
          "what", "is", "the", "in", "of", "for", "with", "and", "or", "can", "i", "eat",
          "how", "much", "many", "calories", "protein", "sodium", "carbs", "sugar", "fat",
          "fiber", "potassium", "phosphorus", "nutrition", "nutrients", "healthy", "good",
          "bad", "safe", "daily", "guide", "suggest", "suggestion", "breakfast", "lunch",
          "dinner", "snack", "indian", "low", "high", "food", "meal", "plan", "swap",
          "instead", "alternative", "alternatives", "diabetes", "diabetic", "hypertension",
          "bp", "ckd", "kidney", "metformin", "insulin", "patient", "please", "tell", "me",
          "about", "give", "some", "best", "should", "a", "an", "to", "my", "per", "100g",
        ]);
        const candidateTerms = shouldPreLookupFood
          ? normalizeText(message)
              .toLowerCase()
              .replace(/[^a-z0-9\s]/g, " ")
              .split(/\s+/)
              .filter((w) => w.length >= 3 && !stopWords.has(w))
              .slice(0, 2)
          : [];

        const preLookups: Promise<void>[] = [];
        for (const term of candidateTerms) {
          preLookups.push(
            tools
              .search_foods({ query: term, limit: 5 })
              .then((r) => recordToolResult("search_foods", { query: term, limit: 5 }, r))
              .catch(() => {})
          );
        }
        if (allowContext) {
          preLookups.push(
            tools
              .get_patient_dietary_context({})
              .then((r) => recordToolResult("get_patient_dietary_context", {}, r))
              .catch(() => {})
          );
        }
        await Promise.all(preLookups);
      }

      while (!useSinglePassFastPath && loopCount < this.maxToolIterations && providerCallCount < this.maxProviderCalls - 1) {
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
          rawParts: stepResponse.rawParts,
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

          recordToolResult(toolName, toolArgs, toolResult);

          messages.push({
            role: "tool",
            name: toolName,
            toolCallId: call.id,
            content: JSON.stringify(toolResult),
          });
        }
      }

      // STEP 8: Pass 2 - Plain-Text Synthesis Turn (Tool-free, Structured JSON Output)
      const remainingBeforePass2 = messageDeadline - Date.now();
      if (remainingBeforePass2 < minDeadlineMs) {
        const timeoutErr = new Error("Message deadline exhausted between Pass 1 and Pass 2");
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw timeoutErr;
      }

      const toolEvidenceText = this.formatVerifiedToolEvidence(
        executedToolResults,
        closestMatchFoodIds
      );

      const thirdPartyNote = isThirdPartyQuery
        ? `\n\nTHIRD-PARTY ATTRIBUTION NOTE:\n- The user is asking about another person (not themselves). Do NOT assume or state that the user themselves is pregnant, on dialysis, or has CKD, and phrase any clinical caveats for that person.`
        : "";

      const synthesisPrompt = `USER QUESTION:
${redactedUserMsg.redactedText}

VERIFIED TOOL EVIDENCE:
${toolEvidenceText}${thirdPartyNote}

${PASS2_SAFETY_INSTRUCTIONS}`;

      // Pass 2 messages: system messages + conversation history + single plain-text user turn (zero function parts)
      const pass2Messages: LLMMessage[] = [
        ...messages.filter((m) => m.role === "system"),
        ...redactedHistory,
        { role: "user", content: synthesisPrompt },
      ];

      const isStreamingMode = Boolean(request.onToken && typeof provider.generateStream === "function");
      const streamPlainPrompt = `USER QUESTION:
${redactedUserMsg.redactedText}

VERIFIED TOOL EVIDENCE:
${toolEvidenceText}${thirdPartyNote}

INSTRUCTIONS:
- Lead with a short, direct answer in the first 1-2 sentences, then add practical Indian-food details (3-8 lines total).
- Write plain text only (no JSON, no markdown code blocks, no internal food IDs).
- If VERIFIED TOOL EVIDENCE includes exact IFCT values for the requested food, cite those IFCT figures with units and portion size.
- If IFCT has no exact match, answer helpfully from general clinical nutrition knowledge and label it clearly as "General nutrition guidance:" (never say "not present in our clinical database").
- For borderline medical questions (medicine timing, CKD, pregnancy, lab values), add a short note: "Check with your doctor or dietitian for advice tailored to your prescriptions and labs."`;

      let synthesisResp = await callProvider(
        isStreamingMode
          ? [
              ...messages.filter((m) => m.role === "system"),
              ...redactedHistory,
              { role: "user", content: streamPlainPrompt },
            ]
          : pass2Messages,
        {
          temperature: isStreamingMode ? 0.2 : 0.1,
          onToken: isStreamingMode ? request.onToken : undefined,
        }
      );

      let parsedSynthesis: SynthesisOutput | null = isStreamingMode
        ? {
            replyText: synthesisResp.text.trim(),
            referencedFoodIds: Array.from(referencedFoodIds),
            suggestedFollowUps: [],
            trustLabel: "AI-generated",
          }
        : this.parseSynthesisJson(synthesisResp.text);

      // If initial JSON parsing failed and call budget remains, attempt ONE repair retry turn
      if (!parsedSynthesis && providerCallCount < this.maxProviderCalls) {
        const remainingBeforeRepair = messageDeadline - Date.now();
        if (remainingBeforeRepair < minDeadlineMs) {
          const timeoutErr = new Error("Message deadline exhausted before synthesis repair");
          timeoutErr.name = "TimeoutError";
          (timeoutErr as any).code = "PROVIDER_TIMEOUT";
          (timeoutErr as any).status = 408;
          throw timeoutErr;
        }
        pass2Messages.push({ role: "assistant", content: synthesisResp.text });
        pass2Messages.push({
          role: "user",
          content: "Your previous response was not valid JSON conforming to the schema. Return strictly JSON only, no markdown backticks.",
        });
        synthesisResp = await callProvider(pass2Messages, {
          temperature: 0.0,
        });
        parsedSynthesis = this.parseSynthesisJson(synthesisResp.text);
      }

      // If still failing after repair retry, never expose raw synthesisResp.text;
      // return a fixed offline fallback with trustLabel null and "Offline guidance" tag.
      if (!parsedSynthesis) {
        console.warn("[AssistantOrchestrator] OFFLINE_FALLBACK", {
          reasonCode: "SYNTHESIS_JSON_INVALID",
          intent,
        });
        const { requiresReview, reviewReasons } = this.evaluateOfflineReviewRouting(
          userId,
          message,
          isHighRiskCondition
        );

        return {
          replyText:
            "Nutronics could not verify a formatted answer right now. For safe dietary guidance, please try again or consult your healthcare provider or dietitian.",
          replyKind: "OFFLINE",
          trustLabel: null,
          tags: computeAssistantTags({ offlineGuidance: true, replyKind: "OFFLINE", intent }),
          offlineGuidance: true,
          language,
          intent,
          referencedFoodIds: [],
          requiresDoctorReview: requiresReview,
          reviewReasons: requiresReview ? reviewReasons : undefined,
          executionStatus: "FALLBACK_OFFLINE",
          toolEvidence: toolGroundTruths.length > 0
            ? toolGroundTruths.map((gt) => ({
                foodId: gt.foodId,
                nutrient: gt.nutrient,
                value: gt.value,
                portionGrams: gt.portionGrams,
                unit: gt.unit,
              }))
            : undefined,
        };
      }

      // STEP 9: Number Validation against Pass 1 Ground Truths (only when IFCT food figures were cited)
      let validationResult =
        toolGroundTruths.length > 0
          ? validateAssistantResponse(
              {
                replyText: parsedSynthesis.replyText,
                suggestedFollowUps: parsedSynthesis.suggestedFollowUps,
              },
              {
                toolGroundTruths,
                derivedGroundTruths,
                referencedFoodIds: parsedSynthesis.referencedFoodIds,
              }
            )
          : { valid: true, issues: [] };

      // Graceful degradation on validator rejection:
      // 1. Log reason code and retry Pass 2 once with validator feedback.
      // 2. If still failing, strip offending numeric claims and keep qualitative remainder
      //    with "Some values omitted: not verified against IFCT".
      let strippedUnverifiedValues = false;
      let strippedValidationIssues: ValidationIssue[] | undefined;

      if (!validationResult.valid) {
        console.warn("[AssistantOrchestrator] VALIDATOR_REJECTED", {
          reasonCode: "UNGROUNDED_NUMBERS",
          intent,
          issues: validationResult.issues.map((i) => ({ claim: i.claim, reason: i.reason })),
        });

        const remainingBeforeRetry = messageDeadline - Date.now();
        if (!isStreamingMode && providerCallCount < this.maxProviderCalls && remainingBeforeRetry >= minDeadlineMs) {
          const issuesSummary = validationResult.issues
            .map((i) => `"${i.claim}" (${i.reason})`)
            .join("; ");
          pass2Messages.push({ role: "assistant", content: synthesisResp.text });
          pass2Messages.push({
            role: "user",
            content: `Your previous response was rejected by the clinical number validator: these numbers are not in tool evidence, remove them or rephrase qualitatively. Issues: ${issuesSummary}. Return strictly valid JSON matching the schema.`,
          });
          synthesisResp = await callProvider(pass2Messages, {
            temperature: 0.0,
          });
          const retriedSynthesis = this.parseSynthesisJson(synthesisResp.text);
          if (retriedSynthesis) {
            parsedSynthesis = retriedSynthesis;
            validationResult = validateAssistantResponse(
              {
                replyText: parsedSynthesis.replyText,
                suggestedFollowUps: parsedSynthesis.suggestedFollowUps,
              },
              {
                toolGroundTruths,
                derivedGroundTruths,
                referencedFoodIds: parsedSynthesis.referencedFoodIds,
              }
            );
          }
        }

        if (!validationResult.valid) {
          console.warn("[AssistantOrchestrator] VALIDATOR_STRIPPED_FALLBACK", {
            reasonCode: "UNGROUNDED_NUMBERS_STRIPPED",
            intent,
            issues: validationResult.issues.map((i) => ({ claim: i.claim, reason: i.reason })),
          });
          strippedUnverifiedValues = true;
          strippedValidationIssues = validationResult.issues;

          const cleanedReply = this.stripOffendingNumericClaims(
            parsedSynthesis.replyText,
            validationResult.issues
          );
          const qualitativeBody =
            cleanedReply.length >= 12
              ? cleanedReply
              : "I couldn't verify exact nutrient numbers for this in IFCT, so I've omitted unverified figures. Share the specific food or portion if you'd like qualitative Indian meal guidance.";

          parsedSynthesis = {
            ...parsedSynthesis,
            replyText: `${qualitativeBody}\n\nSome values omitted: not verified against IFCT.`,
            suggestedFollowUps: parsedSynthesis.suggestedFollowUps.filter((q) => {
              const qIssues = validateAssistantResponse(
                { replyText: q, suggestedFollowUps: [] },
                {
                  toolGroundTruths,
                  derivedGroundTruths,
                  referencedFoodIds: parsedSynthesis!.referencedFoodIds,
                }
              );
              return qIssues.valid;
            }),
          };
        }
      }

      let finalTrustLabel: "AI-generated" | "Needs review" | null = "AI-generated";
      let requiresDoctorReview = false;
      const reviewReasons: ReviewReasonCode[] = [];

      if (isHighRiskCondition) {
        finalTrustLabel = "Needs review";
        requiresDoctorReview = true;
        reviewReasons.push("SPECIAL_POPULATION_FLAGGED");
      }

      // STEP 10: Deterministic Safety Output Filtering (Allergens & Medical Boundaries)
      const hasStatedNutrientValues =
        extractNutrientClaims(parsedSynthesis.replyText).length > 0 && toolGroundTruths.length > 0;
      const synthesisIds = parsedSynthesis.referencedFoodIds.filter(
        (id) => referencedFoodIds.has(id) || !ambiguousCandidateIds.has(id) || hasStatedNutrientValues
      );
      const allReferencedIds = Array.from(
        new Set([...referencedFoodIds, ...synthesisIds])
      );
      const safetyFilter = filterAssistantOutput(
        userId,
        parsedSynthesis.replyText,
        allReferencedIds,
        allowContext,
        { isThirdPartyQuery }
      );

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
      const normalizedMessage = normalizeText(message);
      const queryMatchesHighRiskFoodAdvice = HIGH_RISK_FOOD_ADVICE_PATTERNS.some((p) =>
        p.test(normalizedMessage)
      );

      if (hasFoodReference && (hasHighRiskStoredCondition || queryMatchesHighRiskFoodAdvice)) {
        finalTrustLabel = "Needs review";
        requiresDoctorReview = true;
        reviewReasons.push("HIGH_RISK_FOOD_ADVICE");
      }

      // Ensure unpersonalized notice is in the reply if no consent was granted
      if (!allowContext && !finalReplyText.toLowerCase().includes("unpersonalized")) {
        finalReplyText += "\n\nNotice: This dietary guidance is general and unpersonalized.";
      }

      // Strip <untrusted_content> boundary markers and any internal database IDs from user-facing text
      finalReplyText = stripInternalFoodIds(
        finalReplyText.replace(/<\/?untrusted_content>/gi, "")
      );

      // Closest-match note: only if IFCT closest-match food IDs were explicitly cited in synthesis
      const usedClosestMatchFood =
        closestMatchFoodIds.size > 0 &&
        allReferencedIds.some((id) => closestMatchFoodIds.has(id));
      const acknowledgesClosestMatch =
        /\b(closest\s+(?:available\s+)?match|general\s+nutrition\s+guidance|not\s+(?:in\s+(?:the\s+|our\s+)?(?:clinical\s+)?database|found|available|the\s+(?:exact\s+)?(?:requested\s+)?food)|substitute|instead)\b/i.test(
          finalReplyText
        ) ||
        /(निकटतम\s*मिलान|सटीक\s*खाद्य\s*पदार्थ\s*उपलब्ध\s*नहीं|ಹತ್ತಿರದ\s*ಹೊಂದಾಣಿಕೆ|ನಿಖರವಾದ\s*ಆಹಾರ\s*ಲಭ್ಯವಿಲ್ಲ)/u.test(
          finalReplyText
        );
      if (usedClosestMatchFood && !acknowledgesClosestMatch) {
        finalReplyText = `General nutrition guidance (closest IFCT reference):\n\n${finalReplyText}`;
      }

      // AMBIGUOUS no-numbers reply labelling rule:
      // Only when search_foods returned AMBIGUOUS candidates and the reply cites no foods and no nutrient numbers
      // (and no review rule fired), clear "AI-generated" to null. All other normal online replies keep "AI-generated".
      const assertedNutrients = extractNutrientClaims(finalReplyText);
      if (
        finalTrustLabel === "AI-generated" &&
        !requiresDoctorReview &&
        ambiguousCandidateIds.size > 0 &&
        allReferencedIds.length === 0 &&
        assertedNutrients.length === 0
      ) {
        finalTrustLabel = null;
      }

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
        tags: computeAssistantTags({
          offlineGuidance: false,
          replyKind: "NORMAL",
          intent,
        }),
        offlineGuidance: false,
        language,
        intent,
        referencedFoodIds: allReferencedIds,
        requiresDoctorReview,
        reviewReasons: requiresDoctorReview ? Array.from(new Set(reviewReasons)) : undefined,
        executionStatus: strippedUnverifiedValues ? "UNGROUNDED_REJECTED" : "SUCCESS",
        validationIssues: strippedValidationIssues,
        suggestions: parsedSynthesis.suggestedFollowUps,
        safetyRuleId,
        toolEvidence: toolGroundTruths.map((gt) => ({
          foodId: gt.foodId,
          nutrient: gt.nutrient,
          value: gt.value,
          portionGrams: gt.portionGrams,
          unit: gt.unit,
        })),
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

      console.warn("[AssistantOrchestrator] OFFLINE_FALLBACK", {
        reasonCode: executionStatus,
        intent,
        error: err?.message,
      });

      // Provider/network errors must show a distinct "temporarily unavailable" message,
      // never the "cannot verify / not in database" message.
      const unavailableReply =
        offline.replyText ||
        "Live AI nutrition guidance is temporarily unavailable right now due to high demand or a connection issue. Please try again in a moment, or check with your doctor or clinical dietitian for urgent dietary questions.";
      const isUrgentOrClinical =
        isHighRiskCondition ||
        offline.requiresDoctorReview ||
        isClinicalTopicQuestion(message);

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
        replyText: unavailableReply,
        trustLabel: isUrgentOrClinical ? "Needs review" : offline.trustLabel,
        requiresDoctorReview: isUrgentOrClinical,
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
   * Shared offline review routing evaluation.
   * Evaluates whether an offline fallback response (either due to provider failure or ungrounded number rejection)
   * must be enqueued for doctor review.
   * Enqueues if:
   * (a) stored conditions include CKD, DIALYSIS, PREGNANCY, or DIABETES, OR
   * (b) the query matches CKD/dialysis/pregnancy/diabetes-specific patterns (or isHighRiskCondition), OR
   * (c) user has CKD without prescribed potassium/phosphorus limits.
   * Healthy and benign queries remain requiresReview: false.
   */
  private evaluateOfflineReviewRouting(
    userId: string,
    message: string,
    isHighRiskCondition = false
  ): { requiresReview: boolean; reviewReasons: ReviewReasonCode[] } {
    const user = userRepository.getById(userId);
    let requiresReview = false;
    const reviewReasons: ReviewReasonCode[] = [];

    const SENSITIVE_CONDITIONS = ["CKD", "DIALYSIS", "PREGNANCY", "DIABETES"];
    const hasSensitiveCondition = Boolean(
      user?.conditions?.some((c: string) =>
        SENSITIVE_CONDITIONS.some((sc) => c.toUpperCase().includes(sc))
      )
    );
    const normalizedMsg = normalizeText(message);
    const queryMatchesHighRisk =
      CLINICAL_FALLBACK_ENQUEUE_PATTERNS.some((p) => p.test(normalizedMsg)) ||
      isHighRiskCondition;

    if (queryMatchesHighRisk || hasSensitiveCondition) {
      requiresReview = true;
      reviewReasons.push("SPECIAL_POPULATION_FLAGGED");
    }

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

    return {
      requiresReview,
      reviewReasons: Array.from(new Set(reviewReasons)),
    };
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
    const { requiresReview, reviewReasons } = this.evaluateOfflineReviewRouting(
      userId,
      message,
      isHighRiskCondition
    );
    // "Needs review" applies whenever a review rule fires, offline or not; otherwise trustLabel is null.
    let trustLabel: "AI-generated" | "Needs review" | null = requiresReview ? "Needs review" : null;
    let finalRequiresReview = requiresReview;
    const finalReviewReasons: ReviewReasonCode[] = [...reviewReasons];

    // Call deterministic guidance from aiEngine.ts (the ONLY source of offline guidance bodies)
    const offlineResult = answerFor(userId, message, allowContext);
    let replyText = offlineResult.answer;
    const referencedFoodIds: string[] = []; // Invariant: offline guidance never references legacy foods

    // Check allergen conflicts and medical boundaries on user query and offline guidance text
    // Ignore patient-profile allergen conflicts when the query is attributed to a third party
    const isThirdPartyOffline = isThirdPartyAttributedCondition(message, HIGH_RISK_FOOD_ADVICE_PATTERNS);
    const safetyFilterMsg = filterAssistantOutput(userId, message, [], allowContext, {
      isThirdPartyQuery: isThirdPartyOffline,
    });
    const safetyFilterReply = filterAssistantOutput(userId, replyText, [], allowContext, {
      isThirdPartyQuery: isThirdPartyOffline,
    });
    const safetyFilter = !safetyFilterMsg.passed ? safetyFilterMsg : safetyFilterReply;

    if (!safetyFilter.passed) {
      replyText = safetyFilter.sanitizedText;
      finalRequiresReview = true;
      trustLabel = "Needs review";
      if (safetyFilter.reviewReasons) {
        finalReviewReasons.push(...(safetyFilter.reviewReasons as ReviewReasonCode[]));
      }
    } else if (safetyFilter.requiresDoctorReview) {
      finalRequiresReview = true;
      trustLabel = "Needs review";
      if (safetyFilter.reviewReasons) {
        finalReviewReasons.push(...(safetyFilter.reviewReasons as ReviewReasonCode[]));
      }
    }

    const tags = computeAssistantTags({
      offlineGuidance: true,
      replyKind: "OFFLINE",
      intent,
      extraSafety: !safetyFilter.passed,
    });

    return {
      replyText,
      replyKind: "OFFLINE",
      trustLabel,
      tags,
      offlineGuidance: true,
      language,
      intent,
      referencedFoodIds,
      requiresDoctorReview: finalRequiresReview,
      reviewReasons: finalRequiresReview ? Array.from(new Set(finalReviewReasons)) : undefined,
      executionStatus: "FALLBACK_OFFLINE",
    };
  }

  /**
   * Strips ungrounded numeric claims reported by the validator while preserving qualitative guidance.
   */
  private stripOffendingNumericClaims(text: string, issues: ValidationIssue[]): string {
    let result = text;
    for (const issue of issues) {
      if (issue.claim) {
        const escapedClaim = issue.claim.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        result = result.replace(new RegExp(escapedClaim, "gi"), "");
      }
      if (Number.isFinite(issue.claimedNumber)) {
        const escapedNum = String(issue.claimedNumber).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        result = result.replace(
          new RegExp(`\\b${escapedNum}\\s*(?:kcal|cal|calories|mg|mcg|ug|g|grams|%|percent)?\\b`, "gi"),
          ""
        );
      }
    }
    return result
      .replace(/\(\s*\)/g, "")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/([,:;])\s*([,.;!?])/g, "$2")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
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
