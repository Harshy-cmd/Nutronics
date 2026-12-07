import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./JellyRadio.css";

export interface JellyRadioItem {
  value: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  testId?: string;
  disabled?: boolean;
}

export interface JellyRadioProps {
  items: Array<string | JellyRadioItem>;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, index: number) => void;
  chipColor?: string;
  activeColor?: string;
  textColor?: string;
  activeTextColor?: string;
  size?: "sm" | "md" | "lg";
  gap?: number;
  radius?: number;
  swell?: number;
  barge?: number;
  shrink?: number;
  jelly?: number;
  bounce?: number;
  stagger?: number;
  stiffness?: number;
  disabled?: boolean;
  wrap?: boolean;
  ariaLabel?: string;
  className?: string;
}

const SIZES: Record<"sm" | "md" | "lg", [number, number, number]> = {
  sm: [32, 12, 12],
  md: [38, 13, 15],
  lg: [44, 14, 18],
};

interface SpringTrack {
  val: number;
  vel: number;
  target: number;
  k: number;
  d: number;
  m: number;
  delayMs: number;
  elapsedMs: number;
}

interface ChipSpringState {
  x: SpringTrack;
  sx: SpringTrack;
  sy: SpringTrack;
}

function makeTrack(initial = 0): SpringTrack {
  return { val: initial, vel: 0, target: initial, k: 580, d: 34, m: 0.9, delayMs: 0, elapsedMs: 0 };
}

function springDamping(k: number, m: number, bounce: number): number {
  return 2 * Math.sqrt(k * m) * Math.max(0.05, 1 - bounce);
}

function stepTrack(tr: SpringTrack, dtSec: number): boolean {
  if (tr.delayMs > 0) {
    tr.delayMs -= dtSec * 1000;
    if (tr.delayMs > 0) return true;
  }
  const force = -tr.k * (tr.val - tr.target) - tr.d * tr.vel;
  const accel = force / tr.m;
  tr.vel += accel * dtSec;
  tr.val += tr.vel * dtSec;
  if (Math.abs(tr.val - tr.target) < 0.0008 && Math.abs(tr.vel) < 0.002) {
    tr.val = tr.target;
    tr.vel = 0;
    return false;
  }
  return true;
}

export function JellyRadio({
  items,
  value,
  defaultValue,
  onChange,
  chipColor = "var(--nx-surface-subtle)",
  activeColor = "var(--nx-accent-fill)",
  textColor = "var(--nx-ink-secondary)",
  activeTextColor = "var(--nx-on-accent)",
  size = "md",
  gap = 8,
  radius = 18,
  swell = 0.14,
  barge = 4,
  shrink = 0.04,
  jelly = 0.9,
  bounce = 0.25,
  stagger = 20,
  stiffness = 580,
  disabled = false,
  wrap = false,
  ariaLabel = "Options",
  className = "",
}: JellyRadioProps) {
  const list: JellyRadioItem[] = items.map((it) =>
    typeof it === "string" ? { value: it, label: it } : it,
  );
  const [inner, setInner] = useState<string>(() => defaultValue ?? list[0]?.value ?? "");
  const current = value ?? inner;
  const at = Math.max(
    0,
    list.findIndex((it) => it.value === current),
  );

  const groupRef = useRef<HTMLDivElement | null>(null);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const widths = useRef<number[]>([]);
  const springs = useRef<ChipSpringState[]>([]);
  const rafRef = useRef<number>(0);
  const lastNowRef = useRef<number>(0);
  const applied = useRef<number>(at);

  const cfg = useRef({
    swell,
    barge,
    shrink,
    jelly,
    bounce,
    stagger,
    stiffness,
    count: list.length,
    wrap,
  });
  cfg.current = { swell, barge, shrink, jelly, bounce, stagger, stiffness, count: list.length, wrap };

  const [h, font, px] = SIZES[size] ?? SIZES.md;
  const itemsKey = list.map((it) => it.value).join("|");

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ensureSpring = (i: number): ChipSpringState => {
    let st = springs.current[i];
    if (!st) {
      st = { x: makeTrack(0), sx: makeTrack(1), sy: makeTrack(1) };
      springs.current[i] = st;
    }
    return st;
  };

  const paintAll = () => {
    for (let i = 0; i < cfg.current.count; i += 1) {
      const el = chipRefs.current[i];
      const st = springs.current[i];
      if (!el || !st) continue;
      el.style.transform = `translateX(${st.x.val.toFixed(2)}px) scale(${st.sx.val.toFixed(4)}, ${st.sy.val.toFixed(4)})`;
    }
  };

  const tick = (now: number) => {
    const dt = lastNowRef.current ? Math.min(0.032, (now - lastNowRef.current) / 1000) : 0.016;
    lastNowRef.current = now;
    let active = false;
    for (let i = 0; i < cfg.current.count; i += 1) {
      const st = springs.current[i];
      if (!st) continue;
      const a1 = stepTrack(st.x, dt);
      const a2 = stepTrack(st.sx, dt);
      const a3 = stepTrack(st.sy, dt);
      if (a1 || a2 || a3) active = true;
    }
    paintAll();
    rafRef.current = active ? requestAnimationFrame(tick) : 0;
  };

  const apply = (sel: number, instant: boolean) => {
    const C = cfg.current;
    const group = groupRef.current;
    const rtl = group ? getComputedStyle(group).direction === "rtl" : false;
    const effectiveBarge = C.wrap ? 0 : C.barge;
    const effectiveSwell = C.wrap ? Math.min(0.06, C.swell) : C.swell;
    const push = ((widths.current[sel] ?? 0) * effectiveSwell) / 2 + effectiveBarge;
    const reduce = prefersReducedMotion();

    for (let i = 0; i < C.count; i += 1) {
      const st = ensureSpring(i);
      const on = i === sel;
      const far = Math.abs(i - sel);
      const dir = C.wrap ? 0 : Math.sign(i - sel) * (rtl ? -1 : 1);
      const tx = dir * push;
      const ts = on ? 1 + effectiveSwell : 1 - C.shrink;

      if (instant || reduce) {
        st.x.val = st.x.target = tx;
        st.x.vel = 0;
        st.sx.val = st.sx.target = ts;
        st.sx.vel = 0;
        st.sy.val = st.sy.target = ts;
        st.sy.vel = 0;
        continue;
      }

      const k = C.stiffness * (1 - 0.12 * Math.min(far, 3));
      const delayMs = far * C.stagger;
      const j = C.jelly;

      st.x.target = tx;
      st.x.k = k;
      st.x.m = 0.9;
      st.x.d = springDamping(k, 0.9, C.bounce);
      st.x.delayMs = delayMs;

      const kx = k * (1 + 0.24 * j);
      const mx = Math.max(0.4, 0.9 - 0.1 * j);
      st.sx.target = ts;
      st.sx.k = kx;
      st.sx.m = mx;
      st.sx.d = springDamping(kx, mx, Math.min(0.85, C.bounce + 0.3 * j));
      st.sx.delayMs = delayMs;

      const ky = k * (1 - 0.14 * j);
      const my = 0.9 + 0.05 * j;
      st.sy.target = ts;
      st.sy.k = ky;
      st.sy.m = my;
      st.sy.d = springDamping(ky, my, C.bounce);
      st.sy.delayMs = delayMs + 50 * j;
    }

    if (instant || reduce) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      paintAll();
    } else if (!rafRef.current) {
      lastNowRef.current = 0;
      rafRef.current = requestAnimationFrame(tick);
    }
  };

  const measure = () => {
    const group = groupRef.current;
    if (!group) return;
    widths.current = chipRefs.current.map((el) => el?.offsetWidth ?? 0);
    if (!cfg.current.wrap) {
      const chipH = chipRefs.current[0]?.offsetHeight ?? 0;
      const maxW = Math.max(0, ...widths.current);
      const padX = Math.ceil((maxW * cfg.current.swell * 1.2) / 2 + cfg.current.barge) + 2;
      const padY = Math.ceil((chipH * cfg.current.swell) / 2) + 2;
      group.style.setProperty("--jr-pad-x", `${padX}px`);
      group.style.setProperty("--jr-pad-y", `${padY}px`);
    } else {
      group.style.setProperty("--jr-pad-x", "4px");
      group.style.setProperty("--jr-pad-y", "4px");
    }
  };

  useLayoutEffect(() => {
    const settle = () => {
      measure();
      apply(applied.current, true);
    };
    settle();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(settle) : null;
    if (observer && groupRef.current) observer.observe(groupRef.current);
    document.fonts?.ready?.then(settle).catch(() => {});
    return () => observer?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, size, gap, swell, barge, shrink, wrap]);

  useEffect(() => {
    if (applied.current === at) return;
    applied.current = at;
    apply(at, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const commit = (i: number, instant: boolean) => {
    if (disabled || i === at || !list[i] || list[i].disabled) return;
    applied.current = i;
    apply(i, instant);
    if (value === undefined) setInner(list[i].value);
    onChange?.(list[i].value, i);
  };

  const stepFrom = (i: number, dir: number): number => {
    const n = list.length;
    let j = i;
    for (let tries = 0; tries < n; tries += 1) {
      j = (j + dir + n) % n;
      if (!list[j].disabled) return j;
    }
    return i;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = stepFrom(i, 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = stepFrom(i, -1);
    else if (e.key === "Home") next = stepFrom(-1, 1);
    else if (e.key === "End") next = stepFrom(list.length, -1);
    else if (e.key === " " || e.key === "Enter") next = i;
    if (next === null) return;
    e.preventDefault();
    commit(next, true);
    chipRefs.current[next]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-disabled={disabled ? "" : undefined}
      className={`jelly-radio${wrap ? " jelly-radio--wrap" : ""}${className ? ` ${className}` : ""}`}
      style={
        {
          "--jr-chip": chipColor,
          "--jr-active": activeColor,
          "--jr-text": textColor,
          "--jr-active-text": activeTextColor,
          "--jr-gap": `${gap}px`,
          "--jr-radius": `${radius}px`,
          "--jr-h": `${h}px`,
          "--jr-font": `${font}px`,
          "--jr-px": `${px}px`,
        } as React.CSSProperties
      }
    >
      {list.map((it, i) => (
        <button
          key={it.value}
          ref={(el) => {
            chipRefs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === at}
          tabIndex={i === at ? 0 : -1}
          disabled={disabled || !!it.disabled}
          className="jelly-radio__chip"
          data-on={i === at ? "true" : "false"}
          data-testid={it.testId}
          onClick={(e) => commit(i, e.detail === 0)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="jelly-radio__skin">
            {it.icon ? <span className="jelly-radio__icon">{it.icon}</span> : null}
            <span className="jelly-radio__label">{it.label}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export default JellyRadio;
