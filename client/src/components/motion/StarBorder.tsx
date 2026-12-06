import React from "react";
import RawStarBorder, { type StarBorderProps } from "@/components/StarBorder";
import { useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type { StarBorderProps };

/**
 * Subtle accent border wrapper for one hero CTA or critical alert per view.
 * Falls back cleanly to a calm static ring when prefers-reduced-motion is active.
 */
export function StarBorder<T extends React.ElementType = "button">({
  color,
  trailColor,
  backgroundColor,
  textColor,
  borderColor,
  hover = "reveal",
  duration = 5,
  theme: themeProp,
  ...rest
}: StarBorderProps<T>) {
  const reduced = useReducedMotionPref();
  const resolved = useResolvedTheme();
  const activeTheme = themeProp ?? resolved;

  const defaultBg = activeTheme === "dark" ? "#8E1B29" : "#5B0F18";
  const defaultColor = activeTheme === "dark" ? "#F08A9B" : "#F47D84";

  return (
    <RawStarBorder
      theme={activeTheme}
      backgroundColor={backgroundColor ?? defaultBg}
      textColor={textColor ?? "#F8F1E7"}
      borderColor={borderColor ?? "var(--nx-accent-border)"}
      color={color ?? defaultColor}
      trailColor={trailColor ?? "#F8F1E7"}
      hover={reduced ? "none" : hover}
      duration={reduced ? 0 : duration}
      sparkle={!reduced}
      clickPulse={!reduced}
      {...(rest as any)}
    />
  );
}
