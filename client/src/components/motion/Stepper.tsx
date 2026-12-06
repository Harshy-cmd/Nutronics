import React from "react";
import RawStepper, { Step, type StepProps } from "@/components/Stepper";
import { useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export { Step, type StepProps };
export type StepperProps = React.ComponentProps<typeof RawStepper>;

/**
 * Multi-step clinical flow wrapper around React Bits Stepper (lucide-react powered).
 */
export function Stepper({
  theme,
  accentColor,
  transition = "fade",
  frame = false,
  width = "100%",
  ...rest
}: StepperProps) {
  const reduced = useReducedMotionPref();
  const resolved = useResolvedTheme();
  const activeTheme = theme ?? resolved;

  return (
    <RawStepper
      theme={activeTheme}
      accentColor={accentColor ?? (activeTheme === "dark" ? "#8E1B29" : "#5B0F18")}
      transition={reduced ? "none" : transition}
      frame={frame}
      width={width}
      {...rest}
    />
  );
}
