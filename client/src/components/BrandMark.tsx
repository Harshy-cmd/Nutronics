import type { ReactNode } from "react";

export function NutronicsMark({
  size = 40,
  variant = "anchor",
}: {
  size?: number;
  variant?: "anchor" | "saffron";
}) {
  const bg = variant === "saffron" ? "var(--nx-accent-fill)" : "var(--nx-anchor)";
  const stroke = "#F8F1E7";
  const dot = variant === "saffron" ? "#F8F1E7" : "var(--nx-accent-bright)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="nx-mark-svg"
    >
      <rect width="48" height="48" rx="14" fill={bg} />
      <rect
        x="1"
        y="1"
        width="46"
        height="46"
        rx="13"
        stroke="rgba(248,241,231,0.16)"
        strokeWidth="1"
      />
      <path
        d="M8 26.5H15L19.5 15L26.5 34L32.5 19.5L36 26.5H40"
        stroke={stroke}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="40.5" cy="26.5" r="2.5" fill={dot} />
    </svg>
  );
}

export function BrandLockup({
  subtitle = "ATELIER CLINICAL",
  compact = false,
  markSize = 40,
}: {
  subtitle?: string;
  compact?: boolean;
  markSize?: number;
}) {
  return (
    <span className="nx-brand-lockup">
      <span className="brand-mark nx-brand-mark">
        <NutronicsMark size={markSize} />
      </span>
      <span className="nx-brand-text">
        <b>nutronics</b>
        {!compact && <small>{subtitle}</small>}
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
      <svg width="72" height="28" viewBox="0 0 72 28" fill="none" aria-hidden="true">
        <path
          className="nx-pulse-trace"
          d="M2 15H18L24 4L33 24L42 8L48 15H70"
          stroke="var(--nx-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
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
