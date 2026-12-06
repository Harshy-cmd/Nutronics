import React, { Suspense, useMemo } from "react";
import type DotGrid from "@/components/DotGrid";
import {
  supportsWebGL2,
  useIsTouchDevice,
  useReducedMotionPref,
  useResolvedTheme,
  useTabVisible,
} from "./motionConfig";

const LazyDotGrid = React.lazy(() => import("@/components/DotGrid"));

export type DotGridBackgroundProps = Omit<React.ComponentProps<typeof DotGrid>, "paused">;

/**
 * Lazy-loaded low-opacity WebGL DotGrid layer for dashboard shells (never placed behind tables, charts, forms, or QR).
 * Automatically omitted on touch devices, prefers-reduced-motion, non-WebGL2 environments, and paused when tab is hidden.
 */
export function DotGridBackground({
  dotSize = 3,
  gap = 26,
  baseColor,
  activeColor,
  opacity,
  className = "",
  style,
  ...rest
}: DotGridBackgroundProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();
  const visible = useTabVisible();
  const theme = useResolvedTheme();
  const webgl2Ready = useMemo(() => supportsWebGL2(), []);

  if (reduced || isTouch || !webgl2Ready) {
    return null;
  }

  return (
    <div
      className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden ${className}`.trim()}
      aria-hidden="true"
      style={style}
    >
      <Suspense fallback={null}>
        <LazyDotGrid
          dotSize={dotSize}
          gap={gap}
          baseColor={baseColor ?? (theme === "dark" ? "#3B282C" : "#C2B29F")}
          activeColor={activeColor ?? (theme === "dark" ? "#E37C88" : "#5B0F18")}
          opacity={opacity ?? (theme === "dark" ? 0.22 : 0.14)}
          paused={!visible}
          mouseInteraction={false}
          clickShock={false}
          dpr={1}
          {...rest}
        />
      </Suspense>
    </div>
  );
}
