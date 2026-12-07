import React from "react";
import RawSpotlightCard, { type SpotlightCardProps as RawSpotlightCardProps } from "@/components/SpotlightCard";
import { useIsTouchDevice, useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type SpotlightCardProps = RawSpotlightCardProps;

/**
 * Calm clinical card wrapper around React Bits SpotlightCard.
 * Uses semantic --nx-surface and --nx-border tokens; disables dynamic pointer spotlight on touch/reduced motion.
 */
export function SpotlightCard({
  className = "",
  spotlightColor,
  intensity = 0.1,
  spotlightSize = 220,
  theme,
  style,
  ...rest
}: SpotlightCardProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();
  const resolved = useResolvedTheme();
  const activeTheme = theme ?? resolved;

  return (
    <RawSpotlightCard
      theme={activeTheme}
      spotlightColor={spotlightColor ?? (activeTheme === "dark" ? "#E37C88" : "#5B0F18")}
      intensity={reduced || isTouch ? 0 : intensity}
      borderGlow={reduced || isTouch ? 0 : 0.25}
      spotlightSize={spotlightSize}
      flare={false}
      grain={0}
      className={`rounded-[var(--nx-radius-card)] border border-[var(--nx-border)] p-5 shadow-[var(--nx-shadow-xs)] ${className}`.trim()}
      style={
        {
          "--spotlight-card-surface": "var(--nx-surface)",
          "--spotlight-card-border": "var(--nx-border)",
          "--spotlight-card-shadow": "var(--nx-shadow-sm)",
          ...style,
        } as React.CSSProperties
      }
      {...rest}
    />
  );
}
