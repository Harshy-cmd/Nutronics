import { useEffect } from "react";

const TARGET_SELECTOR = [
  ".nx-patient-shell .sidebar .nav-link",
  ".nx-patient-shell .care-card",
  ".nx-patient-shell .nx-patient-card",
  ".nx-patient-shell .diet-meal-card",
  ".nx-patient-shell .week-grid-card",
  ".nx-patient-shell .rem-hero-card",
  ".nx-patient-shell .rem-card",
  ".nx-patient-shell .rem-side-card",
  ".nx-patient-shell .prof-card",
  ".nx-patient-shell .prof-rail-card",
  ".nx-patient-shell .content section.rounded-2xl",
  '.nx-patient-shell .content [class*="bg-[var(--nx-surface)]"].rounded-2xl',
  '.nx-patient-shell .content [class*="bg-[var(--nx-surface)]"].rounded-xl.border',
  '.nx-patient-shell .content [data-testid="records-dropzone"]',
  ".doc-shell .sidebar .nav-link",
  ".doc-shell .nx-fluid-rail-btn",
  ".doc-shell .doc-surface",
  ".doc-shell .doc-card",
  ".doc-shell .doc-kpi-card",
  ".doc-shell .doc-roster-row",
  ".doc-shell .doc-queue-card",
  ".doc-shell .doc-queue-snapshot",
  ".doc-shell .doc-condition-btn",
  ".doc-shell .doc-bio-card",
  ".doc-shell .doc-protocol-panel",
  ".doc-shell .doc-record-item",
  ".admin-shell .sidebar .nav-link",
  ".admin-shell .nx-fluid-rail-btn",
  ".admin-shell .adm-kpi-card",
  ".admin-shell .adm-card",
  ".admin-shell .adm-summary-card",
  ".admin-shell .adm-review-tile",
].join(", ");

const SPOTLIGHT_RADIUS = 260;

/**
 * Global MagicBento cursor proximity, spotlight, and click-wave engine
 * for all Patient Portal sidebar tabs and surface cards.
 */
export function useMagicBentoCursor(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const isTouch =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    if (isTouch) return;

    const pointer = { x: -9999, y: -9999, inside: false };
    const wave = { x: 0, y: 0, t: -1, duration: 0.9, reach: 500 };
    let raf = 0;
    let last = 0;

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      let busy = false;

      let waveRadius = 0;
      let waveAlpha = 0;
      if (wave.t >= 0) {
        wave.t += dt;
        const p = Math.min(1, wave.t / wave.duration);
        waveRadius = wave.reach * (1 - Math.pow(1 - p, 2.2));
        waveAlpha = Math.pow(1 - p, 1.4);
        if (p >= 1) {
          wave.t = -1;
          waveAlpha = 0;
        } else {
          busy = true;
        }
      }

      const nodes = document.querySelectorAll<HTMLElement>(TARGET_SELECTOR);
      const margin = SPOTLIGHT_RADIUS * 0.65;

      nodes.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const lx = pointer.x - rect.left;
        const ly = pointer.y - rect.top;
        const inside =
          pointer.inside && lx >= 0 && ly >= 0 && lx <= rect.width && ly <= rect.height;
        const near =
          pointer.inside &&
          lx >= -margin &&
          ly >= -margin &&
          lx <= rect.width + margin &&
          ly <= rect.height + margin;

        el.style.setProperty("--mb-x", `${lx.toFixed(1)}px`);
        el.style.setProperty("--mb-y", `${ly.toFixed(1)}px`);
        el.style.setProperty("--mb-hot", inside ? "1" : "0");
        el.style.setProperty("--mb-near", near ? "1" : "0");
        el.style.setProperty("--mb-wx", `${(wave.x - rect.left).toFixed(1)}px`);
        el.style.setProperty("--mb-wy", `${(wave.y - rect.top).toFixed(1)}px`);
        el.style.setProperty("--mb-wr", `${waveRadius.toFixed(1)}px`);
        el.style.setProperty("--mb-wa", waveAlpha.toFixed(3));
      });

      if (busy) raf = requestAnimationFrame(frame);
    };

    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.inside = true;
      wake();
    };

    const onLeave = (e: PointerEvent) => {
      if (e.relatedTarget) return;
      pointer.inside = false;
      wake();
    };

    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target.closest(TARGET_SELECTOR) : null;
      if (!target) return;
      wave.x = e.clientX;
      wave.y = e.clientY;
      wave.t = 0;
      wake();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    window.addEventListener("click", onClick, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      window.removeEventListener("click", onClick);
    };
  }, [enabled]);
}
