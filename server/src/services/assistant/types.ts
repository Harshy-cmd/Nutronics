import { type EmergencyCategory, type LanguageMode, type HelplineResource } from "../emergencyPhrases.js";
import { type CanonicalAllergen } from "../thresholdEngine.js";
import { type LLMProvider } from "../llm/types.js";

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
  | "HIGH_RISK_REFUSAL";

export type TrustLabel = "Verified" | "Estimated" | "Needs review" | null;

export interface AssistantMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AssistantRequest {
  userId: string;
  message: string;
  history?: AssistantMessage[];
  provider?: LLMProvider;
}

export interface AssistantResponse {
  replyText: string;
  reply_kind: ReplyKind;
  trust_label: TrustLabel;
  tags: string[];
  offline_guidance: 0 | 1;
  language: LanguageMode;
  intent: AssistantIntent;
  referencedFoodIds: string[];
  suggestedFollowUps: string[];
  requiresDoctorReview: boolean;
  emergencyDetails?: {
    category: EmergencyCategory;
    guidance: string;
    helplines: HelplineResource[];
  };
  reviewQueueItem?: {
    itemType: "MESSAGE";
    topic: string;
    reason: string;
  };
}
