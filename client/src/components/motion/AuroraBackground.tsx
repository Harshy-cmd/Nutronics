import React, { Suspense, useMemo } from "react";
import type { AuroraProps } from "@/components/Aurora";
import {
  supportsWebGL2,
  useIsTouchDevice,
  useReducedMotionPref,
  useResolvedTheme,
  useTabVisible,
} from "./motionConfig";

const LazyAurora = React.lazy(() => import("@/components/Aurora"));

export interface AuroraBackgroundProps extends Omit<AuroraProps, "paused" | "lightMode"> {
  className?: string;
}

/**
 * Lazy-loaded low-intensity WebGL Aurora ambient layer.
 * Positioned pointer-events: none behind content; automatically disabled on touch devices,
 * prefers-reduced-motion, non-WebGL2 environments, and paused when the tab is hidden.
 */
export function AuroraBackground({
  colorStops,
  amplitude = 0.7,
  blend = 0.45,
  speed = 0.45,
  opacity,
  className = "",
  style,
  ...rest
}: AuroraBackgroundProps) {
  const reduced = useReducedMotionPref();
  const isTouch = useIsTouchDevice();
  const visible = useTabVisible();
  const theme = useResolvedTheme();
  const webgl2Ready = useMemo(() => supportsWebGL2(), []);

  if (reduced || isTouch || !webgl2Ready) {
    return null;
  }

  const defaultStops =
    theme === "dark"
      ? ["#5B0F18", "#8C1D2E", "#2A0A10"]
      : ["#DEC0C4", "#F5E5E7", "#EFE6DA"];

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`.trim()}
      aria-hidden="true"
      style={style}
    >
      <Suspense fallback={null}>
        <LazyAurora
          colorStops={colorStops ?? defaultStops}
          amplitude={amplitude}
          blend={blend}
          speed={speed}
          opacity={opacity ?? (theme === "dark" ? 0.34 : 0.24)}
          lightMode={theme === "light"}
          paused={!visible}
          mouseInteraction={false}
          dpr={1}
          {...rest}
        />
      </Suspense>
    </div>
  );
}
