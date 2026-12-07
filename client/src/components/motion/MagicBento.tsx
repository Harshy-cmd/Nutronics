import React from "react";
import RawMagicBento, {
  type MagicBentoItem,
  type MagicBentoProps,
  type MagicBentoVisual,
} from "@/components/MagicBento";
import { useIsTouchDevice, useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type { MagicBentoItem, MagicBentoProps, MagicBentoVisual };

/**
 * Bento feature grid wrapper around React Bits MagicBento (lucide-react powered).
 * Disables tilt, magnetism, stars, and dynamic spotlight automatically on touch devices and reduced motion.
 */
export function MagicBento({
  theme,
  glowColor,
  enableTilt = false,
  enableMagnetism = false,
  enableStars = false,
  enableSpotlight = true,
  disableAnimations = false,
  intro = false,
  style,
  ...rest
}: MagicBentoProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();
  const resolved = useResolvedTheme();
  const activeTheme = theme ?? resolved;

  const nutronicsThemeVars =
    activeTheme === "dark"
      ? ({
          "--mb-surface": "linear-gradient(180deg, #191516 0%, #121011 100%)",
          "--mb-edge": "rgba(215, 93, 104, 0.22)",
          "--mb-highlight": "rgba(255, 255, 255, 0.06)",
          "--mb-ink": "#F3ECEE",
          "--mb-muted": "#D5BFC1",
          "--mb-glow-alpha": 0.9,
          "--mb-spot-alpha": 0.14,
        } as React.CSSProperties)
      : ({
          "--mb-surface": "linear-gradient(180deg, #FFFFFF 0%, #F9F2F3 100%)",
          "--mb-edge": "rgba(143, 26, 51, 0.16)",
          "--mb-highlight": "rgba(255, 255, 255, 1)",
          "--mb-ink": "#1D1B1C",
          "--mb-muted": "#574143",
          "--mb-glow-alpha": 0.65,
          "--mb-spot-alpha": 0.09,
        } as React.CSSProperties);

  return (
    <RawMagicBento
      theme={activeTheme}
      glowColor={glowColor ?? (activeTheme === "dark" ? "215, 93, 104" : "143, 26, 51")}
      enableTilt={reduced || isTouch ? false : enableTilt}
      enableMagnetism={reduced || isTouch ? false : enableMagnetism}
      enableStars={reduced || isTouch ? false : enableStars}
      enableSpotlight={isTouch ? false : enableSpotlight}
      disableAnimations={disableAnimations}
      intro={reduced ? false : intro}
      style={{ ...nutronicsThemeVars, ...style }}
      {...rest}
    />
  );
}
