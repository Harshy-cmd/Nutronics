import React from "react";
import RawBlurText from "@/components/BlurText";
import { MOTION_DURATION, MOTION_EASE_OUT, useReducedMotionPref } from "./motionConfig";

export type BlurTextProps = React.ComponentProps<typeof RawBlurText>;

/**
 * Calm mount-once heading wrapper around React Bits BlurText.
 * Renders plain static text immediately when prefers-reduced-motion is enabled.
 */
export function BlurText({
  as = "p",
  text = "",
  className = "",
  delay = 45,
  stepDuration = MOTION_DURATION.base,
  distance = 12,
  blur = 5,
  trigger = "load",
  easing = MOTION_EASE_OUT as unknown as BlurTextProps["easing"],
  ...rest
}: BlurTextProps) {
  const reduced = useReducedMotionPref();
  const Tag = as;

  if (reduced) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <RawBlurText
      as={as}
      text={text}
      className={className}
      delay={delay}
      stepDuration={stepDuration}
      distance={distance}
      blur={blur}
      trigger={trigger}
      easing={easing}
      {...rest}
    />
  );
}
