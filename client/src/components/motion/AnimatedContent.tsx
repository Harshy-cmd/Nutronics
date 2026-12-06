import React from "react";
import { motion } from "motion/react";
import { MOTION_DURATION, MOTION_EASE_OUT, useReducedMotionPref } from "./motionConfig";

export interface AnimatedContentProps {
  children: React.ReactNode;
  direction?: "vertical" | "horizontal" | "none";
  distance?: number;
  reverse?: boolean;
  duration?: number;
  delay?: number;
  initialOpacity?: number;
  scale?: number;
  once?: boolean;
  amount?: number | "some" | "all";
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Calm motion entrance wrapper built exclusively on motion/react.
 * Animates only transform and opacity and renders static content under prefers-reduced-motion.
 */
export function AnimatedContent({
  children,
  direction = "vertical",
  distance = 14,
  reverse = false,
  duration = MOTION_DURATION.base,
  delay = 0,
  initialOpacity = 0,
  scale = 1,
  once = true,
  amount = 0.08,
  className,
  style,
}: AnimatedContentProps) {
  const reduced = useReducedMotionPref();

  if (reduced) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }

  const offset = reverse ? -distance : distance;
  const initial: Record<string, number> = { opacity: initialOpacity };
  const target: Record<string, number> = { opacity: 1 };

  if (direction === "vertical") {
    initial.y = offset;
    target.y = 0;
  } else if (direction === "horizontal") {
    initial.x = offset;
    target.x = 0;
  }

  if (scale !== 1) {
    initial.scale = scale;
    target.scale = 1;
  }

  const hasIntersectionObserver = typeof IntersectionObserver !== "undefined";

  if (!hasIntersectionObserver) {
    return (
      <motion.div
        initial={initial}
        animate={target}
        transition={{ duration, delay, ease: MOTION_EASE_OUT }}
        className={className}
        style={style}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={initial}
      whileInView={target}
      viewport={{ once, amount }}
      transition={{ duration, delay, ease: MOTION_EASE_OUT }}
      className={className}
      style={style}
    >
      {children}
    </motion.div>
  );
}
