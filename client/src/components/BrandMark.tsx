import type { ReactNode } from "react";

export type BrandTone = "auto" | "on-light" | "on-dark";

export function NutronicsMark({
  size = 40,
  tone = "auto",
  variant: _variant,
}: {
  size?: number;
  tone?: BrandTone;
  /** @deprecated Kept for backwards compatibility; use `tone` instead. */
  variant?: "anchor" | "saffron";
}) {
  const stroke =
    tone === "on-dark"
      ? "#F8F1E7"
      : tone === "on-light"
        ? "#5B0F18"
        : "var(--nx-brand-stroke, #5B0F18)";
  const dot =
    tone === "on-dark"
      ? "#F08A9B"
      : tone === "on-light"
        ? "#F47D84"
        : "var(--nx-brand-dot, #F47D84)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="nx-mark-svg"
    >
      <path
        d="M59.5 22.4 A33 33 0 1 0 80.15 40.58"
        stroke={stroke}
        strokeWidth="7.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M37 64 V40 L62.5 64 V23"
        stroke={stroke}
        strokeWidth="7.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="70.5" cy="15.5" r="5.2" fill={dot} />
    </svg>
  );
}

export function BrandLockup({
  subtitle = "ATELIER CLINICAL",
  compact = false,
  markSize = 40,
  tone = "auto",
}: {
  subtitle?: string;
  compact?: boolean;
  markSize?: number;
  tone?: BrandTone;
}) {
  return (
    <span className={`nx-brand-lockup ${tone === "on-dark" ? "is-on-dark" : ""}`}>
      <span className="brand-mark nx-brand-mark">
        <NutronicsMark size={markSize} tone={tone} />
      </span>
      <span className="nx-brand-text">
        <b>Nutronics</b>
        {!compact && subtitle && <small>{subtitle}</small>}
      </span>
    </span>
  );
}

export function PulseDivider({ label }: { label?: string }) {
  return (
    <div className="nx-pulse-rule" aria-hidden="true">
      <span className="nx-pulse-rule-line" />
      <svg width="42" height="16" viewBox="0 0 42 16" fill="none">
        <path
          d="M1 8.5H11L15 2.5L21 14L26.5 4.5L30 8.5H41"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {label && <span className="nx-pulse-rule-label">{label}</span>}
      <span className="nx-pulse-rule-line" />
    </div>
  );
}

export function PulseLoader({ label = "Syncing your care notes…" }: { label?: string }) {
  return (
    <div className="nx-pulse-loader" role="status" aria-live="polite">
      <NutronicsMark size={38} />
      <span>{label}</span>
    </div>
  );
}

export function EditorialEmptyState({
  numeral = "00",
  title,
  description,
  action,
}: {
  numeral?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="nx-empty-editorial">
      <div className="nx-empty-top">
        <span className="nx-empty-num">{numeral}</span>
        <svg width="46" height="18" viewBox="0 0 46 18" fill="none" aria-hidden="true">
          <path
            d="M1 9H13L17.5 3L23.5 15L29 6L33 9H45"
            stroke="var(--nx-accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="nx-empty-action">{action}</div>}
    </div>
  );
}
