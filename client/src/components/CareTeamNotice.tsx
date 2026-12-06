import React from "react";
import { parseTrustLabel } from "../types";
import { getAssistantStrings } from "../i18n/assistantStrings";

export interface CareTeamNoticeProps {
  trustLabel?: unknown;
  reviewState?: unknown;
  requiresDoctorReview?: boolean | unknown;
  offlineGuidance?: boolean | unknown;
  aiConsentOff?: boolean;
  className?: string;
  lang?: string;
}

/**
 * CareTeamNotice renders informational notices about clinician review workflows.
 * Variants are chosen strictly from server fields:
 *  (a) trustLabel === "Needs review"
 *  (b) trustLabel is null/falsy AND (reviewState === "PENDING" || requiresDoctorReview === true)
 *  (c) offlineGuidance === true AND aiConsentOff === true
 *
 * Invariant: Never claims a doctor has approved anything. Plain text only.
 */
export function CareTeamNotice({
  trustLabel,
  reviewState,
  requiresDoctorReview,
  offlineGuidance,
  aiConsentOff,
  className = "",
  lang,
}: CareTeamNoticeProps) {
  const effectiveLabel = parseTrustLabel(trustLabel);
  const strings = getAssistantStrings(lang);

  let message: string | null = null;
  let variantKey: string | null = null;

  if (reviewState === "REJECTED") {
    message =
      strings.careTeamRejectedNotice ||
      "A clinician reviewed this answer and could not confirm it. Please contact your care team.";
    variantKey = "rejected";
  } else if (effectiveLabel === "Needs review") {
    message =
      strings.careTeamNeedsReviewNotice ||
      "A clinician may review this answer. Please check with your care team before changing your diet or medicines.";
    variantKey = "needs-review";
  } else if (!effectiveLabel && (reviewState === "PENDING" || requiresDoctorReview === true)) {
    message =
      strings.careTeamPendingReviewNotice ||
      "Sent to your care team for review.";
    variantKey = "pending-review";
  } else if (offlineGuidance === true && aiConsentOff === true) {
    message =
      strings.careTeamOfflineAiOffNotice ||
      "AI answers are off, so this is general guidance.";
    variantKey = "offline-ai-off";
  }

  if (!message || !variantKey) {
    return null;
  }

  return (
    <div
      role="note"
      className={`care-team-notice text-xs rounded-lg p-3 leading-relaxed border ${className}`.trim()}
      style={{
        backgroundColor: variantKey === "rejected" ? "var(--nx-sos-soft)" : "var(--nx-surface-subtle)",
        color: variantKey === "rejected" ? "var(--nx-sos)" : "var(--nx-ink-secondary)",
        borderColor: variantKey === "rejected" ? "var(--nx-sos-border)" : "var(--nx-border)",
      }}
      data-testid={`care-team-notice-${variantKey}`}
    >
      {message}
    </div>
  );
}
