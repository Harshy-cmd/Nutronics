import React from "react";
import RawAnimatedList, {
  type AnimatedListEntry,
  type AnimatedListItem,
} from "@/components/AnimatedList";
import { useReducedMotionPref, useResolvedTheme } from "./motionConfig";

export type { AnimatedListEntry, AnimatedListItem };
export type AnimatedListProps = React.ComponentProps<typeof RawAnimatedList>;

/**
 * Clinical feed wrapper around React Bits AnimatedList (lucide-react powered).
 */
export function AnimatedList({
  theme,
  accentColor = "var(--nx-accent)",
  animation = "slide",
  stagger = 0.04,
  showGradients = false,
  frame = false,
  style,
  ...rest
}: AnimatedListProps) {
  const reduced = useReducedMotionPref();
  const resolved = useResolvedTheme();
  const activeTheme = theme ?? resolved;

  const nutronicsTileVars =
    activeTheme === "dark"
      ? ({
          "--al-tile": "linear-gradient(180deg, #1E191A 0%, #161314 100%)",
          "--al-tile-edge": "rgba(215, 93, 104, 0.16)",
          "--al-tile-highlight": "rgba(255, 255, 255, 0.05)",
          "--al-well": "rgba(143, 26, 51, 0.24)",
          "--al-ink": "#F3ECEE",
          "--al-muted": "#D5BFC1",
        } as React.CSSProperties)
      : ({
          "--al-tile": "linear-gradient(180deg, #FFFFFF 0%, #F9F2F3 100%)",
          "--al-tile-edge": "rgba(143, 26, 51, 0.14)",
          "--al-well": "rgba(143, 26, 51, 0.10)",
          "--al-ink": "#1D1B1C",
          "--al-muted": "#574143",
        } as React.CSSProperties);

  return (
    <RawAnimatedList
      theme={activeTheme}
      accentColor={accentColor}
      animation={reduced ? "none" : animation}
      stagger={stagger}
      showGradients={showGradients}
      frame={frame}
      style={{ ...nutronicsTileVars, ...style }}
      {...rest}
    />
  );
}
