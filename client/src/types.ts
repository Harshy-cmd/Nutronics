export type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  age?: number;
  conditions?: string[];
  settings?: Record<string, any>;
};

export type TrustLabel = "AI-generated" | "Needs review" | "Doctor approved";

export function parseTrustLabel(value: unknown): TrustLabel | null {
  if (value === "AI-generated" || value === "Needs review" || value === "Doctor approved") {
    return value;
  }
  return null;
}

export type ReviewState = "NONE" | "PENDING" | "APPROVED" | "REJECTED" | "REVOKED" | "FOLLOWED_UP";

export interface AssistantAskResponse {
  reply: string;
  answer?: string;
  verificationStatus?: string;
  food?: null;
  conversationId: string | null;
  trustLabel: TrustLabel | null;
  tags: string[];
  offlineGuidance: boolean;
  requiresDoctorReview: boolean;
  intent: string;
  language: string;
  replyKind: string | null;
  suggestions?: string[];
}

export interface AssistantHistoryMessage {
  id: string;
  question: string;
  answer: string;
  status: string;
  trustLabel: TrustLabel | null;
  tags: string[];
  replyKind: string | null;
  offlineGuidance: boolean;
  reviewState: ReviewState;
  requiresDoctorReview: boolean;
}

export interface ConsentResponse {
  status: "GRANTED" | "REVOKED" | "NOT_GRANTED";
  version: string | null;
  requiredVersion: string;
  text?: {
    en: string;
    hi?: string;
    kn?: string;
  };
}

export interface DoctorReviewEvent {
  id: number;
  action: "APPROVE" | "REJECT" | "REVOKE" | "FOLLOW_UP";
  note: string | null;
  createdAt: string;
}

export interface DoctorReviewItem {
  id: number;
  messageId: number;
  patientId: string;
  patientName: string;
  patientConditions?: string[];
  question: string;
  answer: string;
  primaryReason: string;
  joinedReasons: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP";
  createdAt: string;
  latestEvent: DoctorReviewEvent | null;
  isOfflineGuidance?: boolean;
}
