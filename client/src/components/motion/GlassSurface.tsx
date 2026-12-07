import React from "react";
import RawGlassSurface, { type GlassSurfaceProps as RawGlassSurfaceProps } from "@/components/GlassSurface";
import { useIsTouchDevice, useReducedMotionPref } from "./motionConfig";

export type GlassSurfaceProps = RawGlassSurfaceProps;

/**
 * Translucent glass container for modals, drawers, popovers and overlays.
 * Uses clean translucent surface tokens and disables heavy refraction on touch / reduced motion.
 */
export function GlassSurface({
  className = "",
  blur = 12,
  backgroundOpacity = 0.86,
  refraction = false,
  width = "100%",
  height = "auto",
  borderRadius = 18,
  style,
  ...rest
}: GlassSurfaceProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();

  return (
    <RawGlassSurface
      width={width}
      height={height}
      borderRadius={borderRadius}
      blur={reduced ? 0 : blur}
      backgroundOpacity={backgroundOpacity}
      refraction={reduced || isTouch ? false : refraction}
      className={`bg-[var(--nx-surface)]/90 border border-[var(--nx-border)] shadow-[var(--nx-shadow-float)] ${className}`.trim()}
      style={style}
      {...rest}
    />
  );
}
