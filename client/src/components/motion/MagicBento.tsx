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
  ...rest
}: MagicBentoProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();
  const resolved = useResolvedTheme();
  const activeTheme = theme ?? resolved;

  return (
    <RawMagicBento
      theme={activeTheme}
      glowColor={glowColor ?? (activeTheme === "dark" ? "227, 124, 136" : "91, 15, 24")}
      enableTilt={reduced || isTouch ? false : enableTilt}
      enableMagnetism={reduced || isTouch ? false : enableMagnetism}
      enableStars={reduced || isTouch ? false : enableStars}
      enableSpotlight={reduced || isTouch ? false : enableSpotlight}
      disableAnimations={disableAnimations || reduced}
      intro={reduced ? false : intro}
      {...rest}
    />
  );
}
