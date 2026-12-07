import React from "react";
import RawMagnet, { type MagnetProps as RawMagnetProps } from "@/components/Magnet";
import { useIsTouchDevice, useReducedMotionPref } from "./motionConfig";

export type MagnetProps = RawMagnetProps;

/**
 * Primary CTA magnet wrapper. Disabled on touch devices and prefers-reduced-motion.
 */
export function Magnet({
  disabled = false,
  magnetStrength = 3.2,
  padding = 56,
  ...rest
}: MagnetProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();

  return (
    <RawMagnet
      disabled={disabled || reduced || isTouch}
      magnetStrength={magnetStrength}
      padding={padding}
      {...rest}
    />
  );
}
