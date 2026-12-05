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

/* ---------- 5. AreaChart (Live Interactive Spline) ---------- */
export interface AreaChartPoint {
  label: string;
  value: number;
  displayValue?: string;
}

function buildSmoothSpline(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} L ${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)}`;
  }
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function AreaChart({
  points,
  color = "var(--nx-accent)",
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
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="doc-area-chart">
        <p className="doc-empty-desc">{emptyText}</p>
      </div>
    );
  }

  const w = 240;
  const h = 92;
  const padX = 10;
  const padY = 12;
  const vals = points.map((p) => p.value);
  const rawMin = normalRange ? Math.min(normalRange[0], ...vals) : Math.min(...vals);
  const rawMax = normalRange ? Math.max(normalRange[1], ...vals) : Math.max(...vals);
  const padSpan = Math.max(2, (rawMax - rawMin) * 0.08);
  const rangeMin = rawMin - padSpan;
  const rangeMax = rawMax + padSpan;
  const span = rangeMax - rangeMin || 1;
  const usableW = w - padX * 2;
  const usableH = h - padY * 2;

  const toY = (v: number) => padY + usableH - ((v - rangeMin) / span) * usableH;
  const coords = points.map((pt, i) => ({
    x: points.length === 1 ? w / 2 : padX + (i / (points.length - 1)) * usableW,
    y: toY(pt.value),
    pt,
  }));

  const splinePath = buildSmoothSpline(coords);
  const areaPath =
    coords.length === 1
      ? `M ${padX} ${h - padY} L ${padX} ${coords[0].y.toFixed(1)} L ${w - padX} ${coords[0].y.toFixed(1)} L ${w - padX} ${h - padY} Z`
      : `${splinePath} L ${coords[coords.length - 1].x.toFixed(1)} ${h - padY} L ${coords[0].x.toFixed(1)} ${h - padY} Z`;

  const bandTop = normalRange ? toY(normalRange[1]) : 0;
  const bandBottom = normalRange ? toY(normalRange[0]) : 0;
  const bandHeight = normalRange ? Math.max(4, bandBottom - bandTop) : 0;
  const latest = coords[coords.length - 1];
  const activeIdx = hoveredIdx ?? pinnedIdx;
  const activeCoord = activeIdx !== null && coords[activeIdx] ? coords[activeIdx] : null;
  const tooltipLeftPct = activeCoord ? Math.max(18, Math.min(82, (activeCoord.x / w) * 100)) : 50;

  return (
    <div className="doc-area-chart" onMouseLeave={() => setHoveredIdx(null)}>
      {activeCoord && (
        <div
          className="doc-area-tooltip"
          style={{ left: `${tooltipLeftPct}%` }}
          role="status"
        >
          <span>{activeCoord.pt.label}</span>
          <b>{activeCoord.pt.displayValue ?? activeCoord.pt.value}</b>
        </div>
      )}
      <svg className="doc-area-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((ratio) => {
          const gy = padY + usableH * ratio;
          return (
            <line
              key={ratio}
              x1={padX}
              y1={gy}
              x2={w - padX}
              y2={gy}
              stroke="var(--nx-border)"
              strokeOpacity="0.65"
              strokeDasharray="2 3"
              strokeWidth="1"
            />
          );
        })}
        {normalRange && (
          <g>
            <rect
              x={padX}
              y={bandTop}
              width={usableW}
              height={bandHeight}
              rx={5}
              fill="var(--nx-success)"
              fillOpacity="0.11"
            />
            <line
              x1={padX}
              y1={bandTop}
              x2={w - padX}
              y2={bandTop}
              stroke="var(--nx-success)"
              strokeOpacity="0.35"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          </g>
        )}
        <path d={areaPath} fill={`url(#${gradId})`} />
        {coords.length > 1 ? (
          <path
            className="doc-area-line"
            fill="none"
            stroke={color}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            d={splinePath}
          />
        ) : (
          <line
            x1={padX}
            y1={latest.y}
            x2={w - padX}
            y2={latest.y}
            stroke={color}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
        {activeCoord && (
          <line
            x1={activeCoord.x}
            y1={padY - 4}
            x2={activeCoord.x}
            y2={h - padY}
            stroke={color}
            strokeOpacity="0.45"
            strokeDasharray="2 2"
            strokeWidth="1.2"
          />
        )}
        <circle
          className="doc-area-pulse"
          cx={latest.x}
          cy={latest.y}
          r={7}
          fill={color}
          fillOpacity="0.22"
        />
        {coords.map((c, idx) => {
          const isSelected = activeIdx === idx;
          const isLast = idx === coords.length - 1;
          return (
            <g key={`${c.pt.label}-${idx}`}>
              {(isSelected || isLast || coords.length <= 8) && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? 4.5 : isLast ? 4 : 2.6}
                  fill="var(--nx-surface)"
                  stroke={color}
                  strokeWidth={isSelected ? 2.5 : 2}
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={9}
                fill="transparent"
                className="cursor-pointer"
                tabIndex={0}
                aria-label={`${c.pt.label}: ${c.pt.displayValue ?? c.pt.value}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
              />
            </g>
          );
        })}
      </svg>
      <div className="doc-area-foot">
        <span>{points[0]?.label}</span>
        {normalRange && <span>{rangeCaption}</span>}
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </div>
  );
}

/* ---------- 6. StackedBarChart (Interactive Weekly Intake) ---------- */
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
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [scaleMode, setScaleMode] = useState<"auto" | "limit">("auto");

  const hasAny = days.some((d) => d.total > 0);
  const maxDayTotal = Math.max(1, ...days.map((d) => d.total));
  const hasBigScaleGap = Boolean(limit && limit > 0 && maxDayTotal < limit * 0.25);
  const effectiveScale = hasBigScaleGap ? scaleMode : "limit";
  const maxVal = effectiveScale === "limit" && limit && limit > 0 ? Math.max(limit, maxDayTotal) : maxDayTotal;

  const limitVisibleInPlot = Boolean(limit && limit > 0 && effectiveScale === "limit");
  const limitBottomPct = limitVisibleInPlot && limit ? Math.min(96, Math.round((limit / maxVal) * 100)) : null;
  const overLimitCount = limit && limit > 0 ? days.filter((d) => d.total > limit).length : 0;

  const activeDays = days.filter((d) => d.total > 0);
  const avgVal = activeDays.length > 0 ? Math.round(activeDays.reduce((s, d) => s + d.total, 0) / activeDays.length) : 0;
  const peakVal = activeDays.length > 0 ? Math.max(...activeDays.map((d) => d.total)) : 0;

  const activeIdx = hoveredIdx ?? pinnedIdx;
  const activeDay = activeIdx !== null && days[activeIdx] ? days[activeIdx] : null;
  const legendItems = days.find((d) => d.segments && d.segments.length > 1)?.segments ?? [];

  return (
    <section className="doc-card">
      <div className="doc-bar-chart-head">
        <div className="doc-card-title-block">
          <div className="doc-bar-title-row">
            <h2>{title}</h2>
            <span className="doc-live-chip">
              <i aria-hidden="true" /> 7-day interactive
            </span>
          </div>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="doc-bar-controls">
          {hasBigScaleGap && (
            <button
              type="button"
              className="doc-scale-chip"
              onClick={() => setScaleMode((m) => (m === "auto" ? "limit" : "auto"))}
              title="Toggle Y-axis between zoomed data view and full daily limit view"
            >
              {effectiveScale === "auto" ? "Zoomed view" : "Limit scale"}
            </button>
          )}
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
      </div>

      {hasAny ? (
        <>
          <div className="doc-bar-summary-strip" role="status" aria-live="polite">
            {activeDay ? (
              <span className="doc-bar-selected-readout">
                <strong>{activeDay.label}</strong>
                <span>
                  {activeDay.total > 0
                    ? `${activeDay.total.toLocaleString()}${unit ? ` ${unit}` : ""}`
                    : "No meals logged"}
                  {limit && activeDay.total > 0
                    ? ` · ${Math.round((activeDay.total / limit) * 100)}% of ${limit.toLocaleString()} ${unit} limit`
                    : ""}
                </span>
              </span>
            ) : (
              <span className="doc-bar-selected-hint">Hover or tap any day bar to inspect</span>
            )}
            <div className="doc-bar-kpis">
              <span>Avg: <b>{avgVal.toLocaleString()} {unit}</b></span>
              <span>Peak: <b>{peakVal.toLocaleString()} {unit}</b></span>
            </div>
          </div>

          <div className="doc-scroll-x">
            <div className="doc-bar-plot" role="list" aria-label={title} onMouseLeave={() => setHoveredIdx(null)}>
              {limitBottomPct !== null && (
                <div
                  className="doc-bar-limit-line"
                  style={{ bottom: `${28 + Math.round((limitBottomPct / 100) * 128)}px` }}
                />
              )}
              {days.map((day, idx) => {
                const isOver = Boolean(limit && limit > 0 && day.total > limit);
                const isSelected = activeIdx === idx;
                const totalHeightPct = day.total > 0 ? Math.max(14, Math.round((day.total / maxVal) * 100)) : 5;
                const segs =
                  day.segments && day.segments.length > 0
                    ? day.segments
                    : [{ key: "total", label: title, value: day.total, color: "var(--nx-accent)" }];
                return (
                  <button
                    type="button"
                    key={`${day.label}-${idx}`}
                    className={`doc-bar-col doc-bar-col-btn ${isSelected ? "is-selected" : ""}`}
                    role="listitem"
                    aria-pressed={isSelected}
                    aria-label={`${day.label}: ${day.total.toLocaleString()}${unit ? ` ${unit}` : ""}`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                    onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                  >
                    <span className={`doc-bar-val ${isOver ? "is-over" : ""}`}>
                      {day.total > 0 ? day.total.toLocaleString() : "—"}
                    </span>
                    <div className="doc-bar-track">
                      <div
                        className={`doc-bar-stack ${isOver ? "is-over" : ""} ${day.total === 0 ? "is-empty" : ""}`}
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
                          <span className="doc-bar-seg" style={{ height: "100%", backgroundColor: "var(--nx-border)" }} />
                        )}
                      </div>
                    </div>
                    <small className="doc-bar-day">{day.label}</small>
                  </button>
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
