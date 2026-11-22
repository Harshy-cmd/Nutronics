import React from "react";
import { Sparkles, AlertTriangle, Check, type LucideIcon } from "lucide-react";
import { parseTrustLabel, type TrustLabel } from "../types";
import { getAssistantStrings } from "../i18n/assistantStrings";

export interface TrustBadgeProps {
  label: unknown;
  className?: string;
  lang?: string;
}

interface BadgeConfig {
  icon: LucideIcon;
  style: React.CSSProperties;
  className: string;
  getText: (strings: ReturnType<typeof getAssistantStrings>) => string;
}

const BADGE_CONFIGS: Record<TrustLabel, BadgeConfig> = {
  "AI-generated": {
    icon: Sparkles,
    style: {
      backgroundColor: "#e6f4f1",
      color: "#0d5e56",
      borderColor: "#a2d8cf",
    },
    className: "trust-badge-ai-generated",
    getText: (s) => s.trustBadgeAiGenerated || "AI-generated",
  },
  "Needs review": {
    icon: AlertTriangle,
    style: {
      backgroundColor: "#fef3c7",
      color: "#78350f",
      borderColor: "#fcd34d",
    },
    className: "trust-badge-needs-review",
    getText: (s) => s.trustBadgeNeedsReview || "Needs review",
  },
  "Doctor approved": {
    icon: Check,
    style: {
      backgroundColor: "#dcfce7",
      color: "#14532d",
      borderColor: "#86efac",
    },
    className: "trust-badge-doctor-approved",
    getText: (s) => s.trustBadgeDoctorApproved || "Doctor approved",
  },
};

/**
 * TrustBadge renders the clinical trust state for assistant responses.
 * Fail-closed: returns null for any unknown, null, or malformed label.
 * Contrast ratios exceed WCAG AA (>= 4.5:1). Icons are decorative (aria-hidden).
 */
export function TrustBadge({ label, className = "", lang }: TrustBadgeProps) {
  const parsed = parseTrustLabel(label);
  if (!parsed) {
    return null;
  }

  const config = BADGE_CONFIGS[parsed];
  const strings = getAssistantStrings(lang);
  const text = config.getText(strings);
  const Icon = config.icon;

  return (
    <span
      className={`trust-badge inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${config.className} ${className}`.trim()}
      style={config.style}
      data-testid={`trust-badge-${parsed.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <Icon size={14} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
