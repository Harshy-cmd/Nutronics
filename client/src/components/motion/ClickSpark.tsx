import React from "react";
import RawClickSpark, { type ClickSparkProps as RawClickSparkProps } from "@/components/ClickSpark";
import { MOTION_DURATION, useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type ClickSparkProps = RawClickSparkProps;

/**
 * Subtle click spark wrapper scoped to primary CTA actions.
 */
export function ClickSpark({
  sparkColor,
  sparkSize = 8,
  sparkRadius = 16,
  sparkCount = 7,
  duration = MOTION_DURATION.slow * 1000,
  disabled = false,
  ...rest
}: ClickSparkProps) {
  const reduced = useReducedMotionPref();
  const theme = useResolvedTheme();

  return (
    <RawClickSpark
      sparkColor={sparkColor ?? (theme === "dark" ? "#F08A9B" : "#8C1D2E")}
      sparkSize={sparkSize}
      sparkRadius={sparkRadius}
      sparkCount={sparkCount}
      duration={duration}
      disabled={disabled || reduced}
      {...rest}
    />
  );
}
