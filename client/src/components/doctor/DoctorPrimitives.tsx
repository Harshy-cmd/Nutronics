import { useId, useState, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { CloseIcon, DownloadIcon, FileIcon, PlusIcon } from "./DoctorIcons";

/* ---------- Helpers ---------- */
export function getInitials(name?: string | null): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "PT";
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

export function getConditionTone(condition: string): PillTone {
  const key = String(condition || "").toUpperCase();
  if (key.includes("DIABETES")) return "diabetes";
  if (key.includes("HYPERTENSION")) return "hypertension";
  if (key.includes("CKD") || key.includes("KIDNEY")) return "ckd";
  if (key.includes("HEART")) return "heart";
  if (key.includes("OBESITY")) return "obesity";
  return "condition";
}

/* ---------- 1. Pill ---------- */
export type PillTone =
  | "neutral"
  | "condition"
  | "diabetes"
  | "hypertension"
  | "ckd"
  | "heart"
  | "obesity"
  | "mint"
  | "amber"
  | "sos"
  | "stable";

export function Pill({
  children,
  tone = "neutral",
  dot = false,
  className = "",
}: {
  children: ReactNode;
  tone?: PillTone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span className={`doc-pill doc-pill--${tone} ${className}`.trim()}>
      {dot && <span className="doc-pill-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/* ---------- 2. KpiCard ---------- */
export function KpiCard({
  label,
  value,
  meta,
  tone = "default",
  dot = false,
  to,
  onClick,
}: {
  label: string;
  value: string | number;
  meta?: string;
  tone?: "default" | "sos" | "warn";
  dot?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const inRouter = useInRouterContext();
  const cls = `doc-kpi-card doc-kpi-card--${tone}`;
  const body = (
    <>
      <span className="doc-kpi-label">
        {dot && <span className="doc-kpi-dot" aria-hidden="true" />}
        {label}
      </span>
      <strong className="doc-kpi-value">{value}</strong>
      {meta && <span className="doc-kpi-meta">{meta}</span>}
    </>
  );

  if (to) {
    return inRouter ? (
      <Link to={to} className={cls}>
        {body}
      </Link>
    ) : (
      <a href={to} className={cls}>
        {body}
      </a>
    );
  }

  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick}>
        {body}
      </button>
    );
  }

  return <div className={cls}>{body}</div>;
}

/* ---------- 3. AdherenceRing ---------- */
export function AdherenceRing({
  name,
  percent,
  size = "sm",
  target = 85,
  sos = false,
}: {
  name?: string | null;
  percent?: number | null;
  size?: "sm" | "md" | "lg";
  target?: number;
  sos?: boolean;
}) {
  const pct = percent == null ? 0 : Math.max(0, Math.min(100, Number(percent)));
  const r = 20;
  const c = 2 * Math.PI * r;
  const dashOffset = c - (pct / 100) * c;
  const toneClass = sos ? "is-sos" : pct < target ? "is-warn" : "";

  return (
    <div
      className={`doc-avatar-ring doc-avatar-ring--${size}`}
      aria-label={percent != null ? `${name || "Patient"}, ${Math.round(pct)}% adherence` : name || "Patient"}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle className="doc-avatar-ring-track" cx="24" cy="24" r={r} strokeWidth="3.5" />
        {percent != null && (
          <circle
            className={`doc-avatar-ring-fill ${toneClass}`}
            cx="24"
            cy="24"
            r={r}
            strokeWidth="3.5"
            strokeDasharray={c}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      <span className="doc-avatar-initials" aria-hidden="true">
        {getInitials(name)}
      </span>
    </div>
  );
}

/* ---------- 4. SegmentedBar ---------- */
export function SegmentedBar({
  value,
  target = 85,
  segments = 10,
  showLabel = true,
}: {
  value: number;
  target?: number;
  segments?: number;
  showLabel?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Number(value || 0)));
  const filledCount = Math.round((clamped / 100) * segments);
  const belowTarget = clamped < target;

  return (
    <div className="doc-seg-wrap">
      <div
        className="doc-seg-bar"
        role="img"
        aria-label={`${Math.round(clamped)}% adherence (target ${target}%)`}
      >
        {Array.from({ length: segments }, (_, i) => {
          const filled = i < filledCount;
          return (
            <span
              key={i}
              className={`doc-seg-item ${filled ? (belowTarget ? "is-warn" : "is-filled") : ""}`}
            />
          );
        })}
        <span
          className="doc-seg-target"
          style={{ left: `${target}%` }}
          title={`Target ${target}%`}
          aria-hidden="true"
        />
      </div>
      {showLabel && <span className="doc-seg-pct">{Math.round(clamped)}%</span>}
    </div>
  );
}

/* ---------- 5. AreaChart ---------- */
export interface AreaChartPoint {
  label: string;
  value: number;
  displayValue?: string;
}

export function AreaChart({
  points,
  color = "#1f8f6b",
  normalRange,
  rangeCaption = "Normal range shaded",
  emptyText = "No readings recorded yet",
  ariaLabel = "Trend chart",
}: {
  points: AreaChartPoint[];
  color?: string;
  normalRange?: [number, number];
  rangeCaption?: string;
  emptyText?: string;
  ariaLabel?: string;
}) {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="doc-area-chart">
        <p className="doc-empty-desc">{emptyText}</p>
      </div>
    );
  }

  const w = 220;
  const h = 76;
  const padX = 6;
  const padY = 8;
  const vals = points.map((p) => p.value);
  const rangeMin = normalRange ? Math.min(normalRange[0], ...vals) : Math.min(...vals);
  const rangeMax = normalRange ? Math.max(normalRange[1], ...vals) : Math.max(...vals);
  const span = rangeMax - rangeMin || 1;
  const usableW = w - padX * 2;
  const usableH = h - padY * 2;

  const toY = (v: number) => padY + usableH - ((v - rangeMin) / span) * usableH;
  const coords = points.map((pt, i) => ({
    x: points.length === 1 ? w / 2 : padX + (i / (points.length - 1)) * usableW,
    y: toY(pt.value),
    pt,
  }));

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPoints =
    coords.length === 1
      ? `${padX},${h - padY} ${padX},${coords[0].y.toFixed(1)} ${w - padX},${coords[0].y.toFixed(1)} ${w - padX},${h - padY}`
      : `${coords[0].x.toFixed(1)},${h - padY} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${h - padY}`;

  const bandTop = normalRange ? toY(normalRange[1]) : 0;
  const bandBottom = normalRange ? toY(normalRange[0]) : 0;
  const bandHeight = normalRange ? Math.max(2, bandBottom - bandTop) : 0;
  const latest = coords[coords.length - 1];
  const activeCoord = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <div className="doc-area-chart" onMouseLeave={() => setHoveredIdx(null)}>
      {activeCoord && (
        <div
          className="doc-area-tooltip"
          style={{ left: `${(activeCoord.x / w) * 100}%` }}
          role="status"
        >
          {activeCoord.pt.label} · {activeCoord.pt.displayValue ?? activeCoord.pt.value}
        </div>
      )}
      <svg className="doc-area-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.26" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {normalRange && (
          <rect
            x={padX}
            y={bandTop}
            width={usableW}
            height={bandHeight}
            rx={4}
            fill="rgba(31, 143, 107, 0.08)"
          />
        )}
        <polygon points={areaPoints} fill={`url(#${gradId})`} />
        {coords.length > 1 ? (
          <polyline
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePoints}
          />
        ) : (
          <line
            x1={padX}
            y1={latest.y}
            x2={w - padX}
            y2={latest.y}
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
        <circle
          cx={latest.x}
          cy={latest.y}
          r={4}
          fill="#FFFFFF"
          stroke={color}
          strokeWidth="2.2"
        />
        {coords.map((c, idx) => (
          <circle
            key={`${c.pt.label}-${idx}`}
            cx={c.x}
            cy={c.y}
            r={8}
            fill="transparent"
            className="cursor-pointer"
            tabIndex={0}
            aria-label={`${c.pt.label}: ${c.pt.displayValue ?? c.pt.value}`}
            onMouseEnter={() => setHoveredIdx(idx)}
            onFocus={() => setHoveredIdx(idx)}
            onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
          />
        ))}
      </svg>
      <div className="doc-area-foot">
        <span>{points[0]?.label}</span>
        {normalRange && <span>{rangeCaption}</span>}
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </div>
  );
}

/* ---------- 6. StackedBarChart ---------- */
export interface StackedBarSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface StackedBarDay {
  label: string;
  total: number;
  segments?: StackedBarSegment[];
}

export function StackedBarChart({
  title,
  subtitle,
  days,
  limit,
  limitLabel,
  unit = "",
  metrics,
  activeMetric,
  onMetricChange,
  emptyText = "No meal nutrition data recorded yet.",
}: {
  title: string;
  subtitle?: string;
  days: StackedBarDay[];
  limit?: number;
  limitLabel?: string;
  unit?: string;
  metrics: Array<{ key: string; label: string }>;
  activeMetric: string;
  onMetricChange: (key: string) => void;
  emptyText?: string;
}) {
  const hasAny = days.some((d) => d.total > 0);
  const maxVal = Math.max(1, limit ?? 0, ...days.map((d) => d.total));
  const limitBottomPct = limit && limit > 0 ? Math.min(96, Math.round((limit / maxVal) * 100)) : null;
  const overLimitCount = limit && limit > 0 ? days.filter((d) => d.total > limit).length : 0;

  const legendItems = days.find((d) => d.segments && d.segments.length > 1)?.segments ?? [];

  return (
    <section className="doc-card">
      <div className="doc-bar-chart-head">
        <div className="doc-card-title-block">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="doc-bar-toggle" role="group" aria-label="Nutrition metric">
          {metrics.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={activeMetric === m.key}
              className={`doc-bar-toggle-btn ${activeMetric === m.key ? "is-active" : ""}`}
              onClick={() => onMetricChange(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {hasAny ? (
        <>
          <div className="doc-scroll-x">
            <div className="doc-bar-plot" role="list" aria-label={title}>
              {limitBottomPct !== null && (
                <div
                  className="doc-bar-limit-line"
                  style={{ bottom: `${28 + Math.round((limitBottomPct / 100) * 128)}px` }}
                />
              )}
              {days.map((day, idx) => {
                const isOver = Boolean(limit && limit > 0 && day.total > limit);
                const totalHeightPct = day.total > 0 ? Math.max(8, Math.round((day.total / maxVal) * 100)) : 4;
                const segs =
                  day.segments && day.segments.length > 0
                    ? day.segments
                    : [{ key: "total", label: title, value: day.total, color: "#1f8f6b" }];
                return (
                  <div
                    key={`${day.label}-${idx}`}
                    className="doc-bar-col"
                    role="listitem"
                    title={`${day.label}: ${day.total.toLocaleString()}${unit ? ` ${unit}` : ""}`}
                  >
                    <span className={`doc-bar-val ${isOver ? "is-over" : ""}`}>
                      {day.total > 0 ? day.total.toLocaleString() : "—"}
                    </span>
                    <div className="doc-bar-track">
                      <div
                        className={`doc-bar-stack ${isOver ? "is-over" : ""}`}
                        style={{ height: `${totalHeightPct}%` }}
                      >
                        {day.total > 0 ? (
                          segs.map((seg) => {
                            const segPct = Math.max(10, Math.round((seg.value / Math.max(1, day.total)) * 100));
                            return (
                              <span
                                key={seg.key}
                                className="doc-bar-seg"
                                style={{ height: `${segPct}%`, backgroundColor: seg.color }}
                              />
                            );
                          })
                        ) : (
                          <span className="doc-bar-seg" style={{ height: "100%", backgroundColor: "#E9ECE6" }} />
                        )}
                      </div>
                    </div>
                    <small className="doc-bar-day">{day.label}</small>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="doc-bar-foot">
            <div className="doc-bar-legend">
              {legendItems.map((seg) => (
                <span key={seg.key} className="doc-bar-legend-item">
                  <span className="doc-bar-legend-swatch" style={{ backgroundColor: seg.color }} />
                  {seg.label}
                </span>
              ))}
              {limitLabel && (
                <span className="doc-bar-limit-label">
                  <span className="doc-bar-limit-swatch" aria-hidden="true" />
                  {limitLabel}
                </span>
              )}
            </div>
            {overLimitCount > 0 && (
              <span className="doc-bar-over-summary">
                {overLimitCount} {overLimitCount === 1 ? "day" : "days"} over limit
              </span>
            )}
          </div>
        </>
      ) : (
        <EmptyState title="No weekly nutrition entries" description={emptyText} />
      )}
    </section>
  );
}

/* ---------- 7. EventRail ---------- */
export interface EventRailItem {
  id: string | number;
  title: string;
  timestamp: string;
  detail?: string;
  tone?: "sos" | "warn" | "good" | "neutral";
}

export function EventRail({
  items,
  emptyText = "No recent clinical events.",
}: {
  items: EventRailItem[];
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <p className="doc-rail-empty">{emptyText}</p>;
  }
  return (
    <ul className="doc-event-rail">
      {items.map((item) => (
        <li key={item.id} className="doc-event-item">
          <span className={`doc-event-node is-${item.tone || "good"}`} aria-hidden="true" />
          <div className="doc-event-body">
            <div className="doc-event-head">
              <strong>{item.title}</strong>
              <time>{item.timestamp}</time>
            </div>
            {item.detail && <p className="doc-event-detail">{item.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------- 8. DocumentRow ---------- */
export function DocumentRow({
  name,
  meta,
  onDownload,
  downloading = false,
}: {
  name: string;
  meta: string;
  onDownload: () => void;
  downloading?: boolean;
}) {
  return (
    <li className="doc-doc-row">
      <span className="doc-doc-icon" aria-hidden="true">
        <FileIcon size={17} />
      </span>
      <div className="doc-doc-info">
        <b>{name}</b>
        <small>{meta}</small>
      </div>
      <button
        type="button"
        className="doc-doc-btn"
        disabled={downloading}
        onClick={onDownload}
        aria-label={`Download ${name}`}
        title={downloading ? "Downloading…" : `Download ${name}`}
      >
        <DownloadIcon size={16} />
      </button>
    </li>
  );
}

/* ---------- 9. ChipEditor ---------- */
export function ChipEditor({
  label,
  items,
  onChange,
  addLabel = "Add item",
  placeholder = "Type and press Enter…",
  disabled = false,
}: {
  label?: string;
  items: string[];
  onChange: (next: string[]) => void;
  addLabel?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");

  const commit = () => {
    const val = draft.trim();
    if (val && !items.some((i) => i.toLowerCase() === val.toLowerCase())) {
      onChange([...items, val]);
    }
    setDraft("");
    setAdding(false);
  };

  return (
    <div className="doc-chip-editor">
      {label && <span className="doc-chip-label">{label}</span>}
      <div className="doc-chip-list">
        {items.map((item, idx) => (
          <span key={`${item}-${idx}`} className="doc-chip">
            <span>{item}</span>
            <button
              type="button"
              className="doc-chip-remove"
              disabled={disabled}
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              aria-label={`Remove ${item}`}
            >
              <CloseIcon size={12} />
            </button>
          </span>
        ))}
        {adding ? (
          <div className="doc-chip-input-row">
            <input
              type="text"
              className="doc-chip-input"
              value={draft}
              placeholder={placeholder}
              autoFocus
              disabled={disabled}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                } else if (e.key === "Escape") {
                  setDraft("");
                  setAdding(false);
                }
              }}
              onBlur={commit}
            />
          </div>
        ) : (
          <button
            type="button"
            className="doc-chip-add-btn"
            disabled={disabled}
            onClick={() => setAdding(true)}
          >
            <PlusIcon size={13} />
            {addLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- 10. RangeSlider ---------- */
export function RangeSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  safeMax,
  cautionMax,
  baselineValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  safeMax: number;
  cautionMax: number;
  baselineValue?: number;
  onChange: (next: number) => void;
}) {
  const id = useId();
  const totalSpan = Math.max(1, max - min);
  const safePct = Math.max(0, Math.min(100, ((safeMax - min) / totalSpan) * 100));
  const cautionPct = Math.max(0, Math.min(100 - safePct, ((cautionMax - safeMax) / totalSpan) * 100));
  const overPct = Math.max(0, 100 - safePct - cautionPct);
  const edited = baselineValue !== undefined && Number(baselineValue) !== Number(value);

  return (
    <div className="doc-slider-field">
      <div className="doc-slider-head">
        <label htmlFor={id} className="doc-slider-label">
          {label}
        </label>
        <div className="doc-slider-readout">
          <span className="doc-slider-val">
            {Number(value).toLocaleString()}
            <em>{unit}</em>
          </span>
          {edited && (
            <span className="doc-slider-diff">
              was {Number(baselineValue).toLocaleString()} · edited
            </span>
          )}
        </div>
      </div>

      <div className="doc-slider-track-wrap">
        <div className="doc-slider-zones" aria-hidden="true">
          <span className="doc-slider-zone--safe" style={{ width: `${safePct}%` }} />
          <span className="doc-slider-zone--caution" style={{ width: `${cautionPct}%` }} />
          <span className="doc-slider-zone--over" style={{ width: `${overPct}%` }} />
        </div>
        <input
          id={id}
          type="range"
          className="doc-slider-input"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>

      <div className="doc-slider-scale" aria-hidden="true">
        <span>Safe</span>
        <span>Caution</span>
        <span>Over</span>
      </div>
    </div>
  );
}

/* ---------- 11. FloatingSaveBar ---------- */
export function FloatingSaveBar({
  visible,
  message,
  saving = false,
  onDiscard,
  onSave,
}: {
  visible: boolean;
  message: string;
  saving?: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  if (!visible) return null;
  return (
    <div className="doc-save-bar" role="region" aria-label="Unsaved guideline changes">
      <div className="doc-save-bar-status">
        <span className="doc-save-bar-dot" aria-hidden="true" />
        <span>{message}</span>
      </div>
      <div className="doc-save-bar-actions">
        <button
          type="button"
          className="doc-save-bar-discard"
          disabled={saving}
          onClick={onDiscard}
        >
          Discard
        </button>
        <button
          type="button"
          className="doc-save-bar-submit"
          disabled={saving}
          onClick={onSave}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}

/* ---------- 12. EmptyState ---------- */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="doc-empty-state">
      {icon && <div className="doc-empty-icon">{icon}</div>}
      <h3 className="doc-empty-title">{title}</h3>
      {description && <p className="doc-empty-desc">{description}</p>}
      {action}
    </div>
  );
}
