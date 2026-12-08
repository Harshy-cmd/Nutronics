import { type EmergencyCategory, type LanguageMode, type HelplineResource } from "../emergencyPhrases.js";
import { type LLMProvider } from "../llm/types.js";
import { type ValidationIssue } from "../nutrition/numberValidator.js";

export type AssistantIntent =
  | "nutrition_question"
  | "food_info"
  | "diet_plan_request"
  | "food_substitution"
  | "meal_suggestion"
  | "condition_nutrition_education"
  | "meal_logging"
  | "progress_question"
  | "high_risk_medical"
  | "unrelated";

export type ReplyKind =
  | "NORMAL"
  | "EMERGENCY"
  | "OUT_OF_SCOPE"
  | "HIGH_RISK_REFUSAL"
  | "OFFLINE";

export type TrustLabel = "AI-generated" | "Needs review" | "Doctor approved" | null;

export type AssistantTag = "Offline guidance" | "Safety guidance";

export type ExecutionStatus =
  | "SUCCESS"
  | "FALLBACK_OFFLINE"
  | "PROVIDER_ERROR"
  | "PROVIDER_TIMEOUT"
  | "UNGROUNDED_REJECTED"
  | "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED"
  | "GLOBAL_RPM_LIMIT_EXCEEDED";

export type ReviewReasonCode =
  | "CLINICAL_THRESHOLD_EXCEEDED"
  | "CANNOT_EVALUATE_LIMITS"
  | "ALLERGEN_INTERCEPTION"
  | "EATING_DISORDER_FLAGGED"
  | "SPECIAL_POPULATION_FLAGGED"
  | "HIGH_RISK_FOOD_ADVICE"
  | "DIAGNOSIS_CLAIM_INTERCEPTED"
  | "MEDICATION_CLAIM_INTERCEPTED"
  | "MEDICATION_QUESTION_FLAGGED"
  | "MEDICATION_REDUCTION_CLAIM_FLAGGED"
  | "ACUTE_SYMPTOMS_FLAGGED"
  | "MANUAL_REQUEST"
  | "LEGACY";

export interface AssistantMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AssistantRequest {
  userId: string;
  message: string;
  history?: AssistantMessage[];
  provider?: LLMProvider;
  timeoutMs?: number;
  onToken?: (delta: string) => void;
}

export interface ToolEvidenceItem {
  foodId?: string;
  nutrient: string;
  value: number;
  portionGrams?: number;
  unit?: string;
}

/**
 * Exact Assistant Response Shape
 * Only the 3 approved trust labels ('AI-generated' | 'Needs review' | null from orchestrator; 'Doctor approved' from reviews).
 * Only the 2 approved neutral tags ('Offline guidance' | 'Safety guidance').
 */
export interface AssistantResponse {
  replyText: string;
  replyKind: ReplyKind;
  trustLabel: "AI-generated" | "Needs review" | null;
  tags: ("Offline guidance" | "Safety guidance")[];
  offlineGuidance: boolean;
  referencedFoodIds: string[];
  requiresDoctorReview: boolean;
  language: LanguageMode;
  intent: AssistantIntent;
  suggestions?: string[];
  reviewReasons?: ReviewReasonCode[];
  executionStatus?: ExecutionStatus;
  safetyRuleId?: string | null;
  toolEvidence?: ToolEvidenceItem[];
  errorDetail?: string;
  errorStatus?: number;
  validationIssues?: ValidationIssue[];
}

/**
 * Computes consistent neutral UI tags across live `/ask` responses, orchestrator fallbacks,
 * and reloaded `/history` items.
 */
export function computeAssistantTags(params: {
  offlineGuidance: boolean;
  replyKind?: ReplyKind | string | null;
  intent?: AssistantIntent | string | null;
  extraSafety?: boolean;
}): AssistantTag[] {
  const tags: AssistantTag[] = [];
  if (params.offlineGuidance) {
    tags.push("Offline guidance");
  }
  if (
    params.extraSafety ||
    params.replyKind === "EMERGENCY" ||
    params.replyKind === "HIGH_RISK_REFUSAL" ||
    params.intent === "high_risk_medical"
  ) {
    tags.push("Safety guidance");
  }
  return tags;
}
