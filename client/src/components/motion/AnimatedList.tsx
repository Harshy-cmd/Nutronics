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
  stagger = 28,
  showGradients = false,
  frame = false,
  ...rest
}: AnimatedListProps) {
  const reduced = useReducedMotionPref();
  const resolved = useResolvedTheme();

  return (
    <RawAnimatedList
      theme={theme ?? resolved}
      accentColor={accentColor}
      animation={reduced ? "none" : animation}
      stagger={stagger}
      showGradients={showGradients}
      frame={frame}
      {...rest}
    />
  );
}
