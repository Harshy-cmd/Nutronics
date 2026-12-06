import React from "react";
import RawGradientText, { type GradientTextProps as RawGradientTextProps } from "@/components/GradientText";
import { useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type GradientTextProps = RawGradientTextProps;

/**
 * Theme-aware editorial highlight text wrapper around React Bits GradientText.
 */
export function GradientText({
  colors,
  animationSpeed = 9,
  className = "",
  ...rest
}: GradientTextProps) {
  const reduced = useReducedMotionPref();
  const theme = useResolvedTheme();

  const defaultColors =
    theme === "dark"
      ? ["#F8F1E7", "#F08A9B", "#EAB354"]
      : ["#5B0F18", "#9D2134", "#8A5311"];

  if (reduced) {
    return (
      <span className={`text-[var(--nx-accent)] ${className}`.trim()}>
        {rest.children}
      </span>
    );
  }

  return (
    <RawGradientText
      colors={colors ?? defaultColors}
      animationSpeed={animationSpeed}
      className={className}
      {...rest}
    />
  );
}
