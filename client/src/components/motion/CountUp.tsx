import React from "react";
import RawCountUp from "@/components/CountUp";
import { MOTION_DURATION, useReducedMotionPref } from "./motionConfig";

export type CountUpProps = React.ComponentProps<typeof RawCountUp>;

/**
 * Tabular clinical KPI counter wrapper around React Bits CountUp.
 * Outputs exact formatted target immediately under prefers-reduced-motion.
 */
export function CountUp({
  to,
  duration = MOTION_DURATION.enter,
  separator = ",",
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
  trigger = "load",
  ...rest
}: CountUpProps) {
  const reduced = useReducedMotionPref();

  if (reduced) {
    const formatted =
      separator && typeof to === "number"
        ? to.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : to.toFixed(decimals);
    return (
      <span className={`tabular-nums ${className}`.trim()}>
        {prefix}
        {formatted}
        {suffix}
      </span>
    );
  }

  return (
    <RawCountUp
      to={to}
      duration={duration}
      separator={separator}
      decimals={decimals}
      prefix={prefix}
      suffix={suffix}
      trigger={trigger}
      className={`tabular-nums ${className}`.trim()}
      {...rest}
    />
  );
}
