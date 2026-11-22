import React from "react";
import { getAssistantStrings } from "../i18n/assistantStrings";

export const ALLOWED_TAGS = ["Offline guidance", "Safety guidance"] as const;
export type AllowedTag = (typeof ALLOWED_TAGS)[number];

export interface TagPillProps {
  tag: unknown;
  className?: string;
  lang?: string;
}

/**
 * TagPill renders neutral descriptive tags.
 * Strictly allowlists "Offline guidance" and "Safety guidance".
 * Any other tag returns null. Renders in neutral gray with zero trust implication.
 */
export function TagPill({ tag, className = "", lang }: TagPillProps) {
  if (typeof tag !== "string" || !ALLOWED_TAGS.includes(tag as AllowedTag)) {
    return null;
  }

  const strings = getAssistantStrings(lang);
  const text =
    tag === "Offline guidance"
      ? strings.tagOfflineGuidance || "Offline guidance"
      : strings.tagSafetyGuidance || "Safety guidance";

  return (
    <span
      className={`tag-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${className}`.trim()}
      style={{
        backgroundColor: "#f1f5f9",
        color: "#334155",
        borderColor: "#cbd5e1",
      }}
      data-testid={`tag-pill-${tag.toLowerCase().replace(/\s+/g, "-")}`}
    >
      {text}
    </span>
  );
}
