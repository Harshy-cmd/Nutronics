import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  ShieldCheck,
  Stethoscope,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { JellyRadio, type JellyRadioItem } from "../components/JellyRadio";
import {
  AnimatedContent,
  BlurText,
  CountUp,
  DotGridBackground,
} from "@/components/motion";

function getTimeGreeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function getFirstName(rawName?: string): string {
  const clean = String(rawName || "").trim();
  if (!clean) return "Admin";
  return clean.split(/\s+/)[0] || "Admin";
}

function formatDateEyebrow(now = new Date()): string {
  return now
    .toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    })
    .toUpperCase();
}

function formatShortMonthDay(isoDate?: string | null): string {
  if (!isoDate) return "";
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

type DailyPoint = { date: string; adherence: number | null; count?: number };
type PriorPoint = { date: string; adherence: number | null };

export function AdminDashboard({
  data,
  adminName,
  onQueryChange,
}: {
  data: any;
  adminName?: string;
  onQueryChange?: (queryString: string) => void;
}) {
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const [patientId, setPatientId] = useState<string>("ALL");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredReviewKey, setHoveredReviewKey] = useState<string | null>(null);
  const [pinnedReviewKey, setPinnedReviewKey] = useState<string | null>(null);
  const prefersReduced = useReducedMotion();

  const handleDaysChange = (nextDays: 7 | 14 | 30) => {
    setDays(nextDays);
    onQueryChange?.(`days=${nextDays}&patientId=${encodeURIComponent(patientId)}`);
  };

  const handlePatientChange = (nextPatient: string) => {
    setPatientId(nextPatient);
    onQueryChange?.(`days=${days}&patientId=${encodeURIComponent(nextPatient)}`);
  };

  const activePatients = Number(data?.activePatients || 0);
  const totalPatients = Number(data?.totalPatients ?? activePatients);
  const unassignedPatients = Number(data?.unassignedPatients || 0);

  const activeDoctors = Number(data?.activeDoctors || 0);
  const totalDoctors = Number(data?.totalDoctors ?? activeDoctors);
  const doctorAvatars: Array<{ id: string; name: string; initials: string }> = Array.isArray(
    data?.doctorAvatars,
  )
    ? data.doctorAvatars
    : [];

  const sosThisWeek = Number(data?.sosThisWeek || 0);
  const sosLastWeek = Number(data?.sosLastWeek || 0);
  const sosWeeklySeries: Array<{ weekStart: string; count: number }> = Array.isArray(
    data?.sosWeeklySeries,
  )
    ? data.sosWeeklySeries
    : [];
  const maxSosWeek = Math.max(1, ...sosWeeklySeries.map((w) => Number(w.count || 0)));

  const reviewSummary = data?.reviewSummary || {
    verified: 0,
    pending: 0,
    rejected: 0,
    unreviewed: 0,
    total: 0,
    rate: Number(data?.verificationRate || 0),
  };
  const verificationRate = Number(
    data?.reviewSummary?.rate ?? data?.verificationRate ?? 0,
  );

  const care = data?.careActivity;
  const patientsList: Array<{ id: string; name: string }> = Array.isArray(care?.patients)
    ? care.patients
    : [];

  const dailySeries: DailyPoint[] = useMemo(() => {
    if (Array.isArray(care?.dailySeries) && care.dailySeries.length > 0) {
      return care.dailySeries;
    }
    if (Array.isArray(data?.logs) && data.logs.length > 0) {
      return [...data.logs]
        .reverse()
        .map((l: any) => ({
          date: String(l.date || ""),
          adherence: l.adherence !== undefined ? Math.round(Number(l.adherence) * 10) / 10 : null,
          count: 1,
        }));
    }
    return [];
  }, [care?.dailySeries, data?.logs]);

  const priorSeries: PriorPoint[] = Array.isArray(care?.priorSeries) ? care.priorSeries : [];

  const periodAverage = Number(care?.periodAverage ?? 0);
  const deltaPts = Number(care?.deltaPts ?? 0);
  const bestDay: { date: string; adherence: number } | null = care?.bestDay || null;
  const logsReceived = Number(care?.logsReceived ?? dailySeries.filter((d) => d.adherence !== null).length);
  const expectedLogs = Number(care?.expectedLogs ?? Math.max(1, dailySeries.length));

  const aiEngineEnabled = data?.configFlags?.aiEngineEnabled !== false;
  const autoVerifyGuidelineMatches = data?.configFlags?.autoVerifyGuidelineMatches !== false;

  // SVG Care Activity geometry
  const chartW = 700;
  const chartH = 228;
  const padL = 34;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const yForPct = (pct: number) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;
  const goalY = yForPct(80);

  const nBars = Math.max(1, dailySeries.length);
  const slotW = plotW / nBars;
  const barW = Math.min(28, Math.max(8, slotW * 0.56));

  const priorLinePath = useMemo(() => {
    if (priorSeries.length === 0 || dailySeries.length === 0) return "";
    const pts: string[] = [];
    for (let i = 0; i < Math.min(priorSeries.length, dailySeries.length); i++) {
      const val = priorSeries[i]?.adherence;
      if (val === null || val === undefined) continue;
      const x = padL + i * slotW + slotW / 2;
      const y = yForPct(val);
      pts.push(`${pts.length === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [priorSeries, dailySeries.length, slotW]);

  // SVG Donut chart geometry
  const donutSegments = useMemo(() => {
    const raw = [
      { key: "verified", label: "Verified", count: Number(reviewSummary.verified || 0), color: "var(--nx-success)" },
      { key: "pending", label: "Pending", count: Number(reviewSummary.pending || 0), color: "var(--nx-warning)" },
      { key: "rejected", label: "Rejected", count: Number(reviewSummary.rejected || 0), color: "var(--nx-sos)" },
      { key: "unreviewed", label: "Unreviewed", count: Number(reviewSummary.unreviewed || 0), color: "var(--nx-border-strong, var(--nx-border))" },
    ];
    const total = raw.reduce((s, x) => s + x.count, 0);
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    const activeSegs = raw.filter((s) => s.count > 0);
    const gap = activeSegs.length > 1 ? 4 : 0;

    let offset = 0;
    return raw.map((seg) => {
      const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
      if (total === 0 || seg.count === 0) {
        return { ...seg, pct, circumference, dasharray: `0 ${circumference}`, dashoffset: 0 };
      }
      const len = Math.max(2, (seg.count / total) * circumference - gap);
      const dasharray = `${len.toFixed(2)} ${(circumference - len).toFixed(2)}`;
      const dashoffset = -offset;
      offset += (seg.count / total) * circumference;
      return { ...seg, pct, circumference, dasharray, dashoffset };
    });
  }, [reviewSummary]);

  const activeReviewKey = hoveredReviewKey ?? pinnedReviewKey;
  const activeReviewSegment = donutSegments.find((s) => s.key === activeReviewKey) || null;

  const greeting = `${getTimeGreeting()}, ${getFirstName(adminName)}`;
  const hoveredPoint = hoveredIdx !== null ? dailySeries[hoveredIdx] : null;
  const hoveredPrior = hoveredIdx !== null ? priorSeries[hoveredIdx] : null;

  if (!data) {
    return (
      <div className="adm-page adm-dashboard-root">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="admin-dashboard-skeleton"
        >
          <span className="sr-only">Loading platform analytics…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-4 w-44" />
            <div className="nx-skeleton-block h-8 w-64 max-w-full" />
          </div>
          <div className="adm-kpi-grid">
            {[0, 1, 2, 3].map((i) => (
              <div className="nx-skeleton-panel" key={i}>
                <div className="nx-skeleton-block h-4 w-24" />
                <div className="nx-skeleton-block h-8 w-16" />
                <div className="nx-skeleton-block h-3 w-32" />
              </div>
            ))}
          </div>
          <div className="adm-overview-grid">
            <div className="nx-skeleton-panel min-h-[260px]">
              <div className="nx-skeleton-block h-5 w-36" />
              <div className="nx-skeleton-block h-44 w-full" />
            </div>
            <div className="nx-skeleton-panel min-h-[260px]">
              <div className="nx-skeleton-block h-5 w-40" />
              <div className="nx-skeleton-block h-44 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (data?.error) {
    return (
      <div className="adm-page adm-dashboard-root">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
        <div className="adm-card p-6 text-center space-y-2" role="alert" data-testid="admin-dashboard-error">
          <AlertCircle size={24} className="mx-auto text-[var(--nx-sos)]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--nx-ink)] m-0">Could not load admin overview</h2>
          <p className="text-xs text-[var(--nx-ink-muted)] m-0">{String(data.error)}</p>
        </div>
      </div>
    );
  }

  const rangeItems: JellyRadioItem[] = [
    { value: "7", label: "7 days", testId: "adm-range-7" },
    { value: "14", label: "14 days", testId: "adm-range-14" },
    { value: "30", label: "30 days", testId: "adm-range-30" },
  ];

  return (
    <div className="adm-page adm-dashboard-root">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />

      <div className="adm-page-header">
        <div>
          <div className="adm-eyebrow">{formatDateEyebrow()}</div>
          <BlurText as="h1" text={greeting} className="adm-page-title" />
          <p className="adm-page-subtitle">
            Here’s how care is going across Nutronics today.
          </p>
        </div>
        <JellyRadio
          items={rangeItems}
          value={String(days)}
          onChange={(val) => handleDaysChange(Number(val) as 7 | 14 | 30)}
          chipColor="var(--adm-surface, var(--nx-surface))"
          activeColor="var(--nx-accent-fill)"
          textColor="var(--nx-ink-secondary)"
          activeTextColor="var(--nx-on-accent)"
          size="sm"
          gap={6}
          radius={999}
          ariaLabel="Date range"
        />
      </div>

      <div className="adm-kpi-grid">
        <Link to="/admin/users" className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-icon mint">
              <Users size={18} />
            </span>
            <span className="adm-kpi-label">Active patients</span>
            <ChevronRight size={16} className="adm-kpi-arrow" />
          </div>
          <div className="adm-kpi-value">
            <CountUp to={activePatients} duration={0.4} />
          </div>
          <div className="adm-kpi-bottom">
            <div className="adm-kpi-meta">
              <span className={`adm-pill ${unassignedPatients > 0 ? "amber" : "mint"}`}>
                {unassignedPatients > 0 ? (
                  <>
                    <TrendingDown size={12} /> {unassignedPatients} unassigned
                  </>
                ) : (
                  "All assigned"
                )}
              </span>
              <span>of {totalPatients} patient accounts</span>
            </div>
          </div>
        </Link>

        <Link to="/admin/users" className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-icon blue">
              <Stethoscope size={18} />
            </span>
            <span className="adm-kpi-label">Care team</span>
            <ChevronRight size={16} className="adm-kpi-arrow" />
          </div>
          <div className="adm-kpi-value">
            <CountUp to={activeDoctors} duration={0.4} />
          </div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-meta">
              active of {totalDoctors} doctors
            </span>
            {doctorAvatars.length > 0 && (
              <div className="adm-avatar-stack" aria-label="Active doctors">
                {doctorAvatars.slice(0, 4).map((doc) => (
                  <span key={doc.id} className="adm-mini-avatar" title={doc.name}>
                    {doc.initials}
                  </span>
                ))}
              </div>
            )}
          </div>
        </Link>

        <div className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-icon amber">
              <AlertTriangle size={18} />
            </span>
            <span className="adm-kpi-label">SOS this week</span>
          </div>
          <div className="adm-kpi-value">
            <CountUp to={sosThisWeek} duration={0.4} />
          </div>
          <div className="adm-kpi-bottom">
            <div className="adm-kpi-meta">
              <span className={`adm-pill ${sosThisWeek > sosLastWeek ? "amber" : "mint"}`}>
                <TrendingDown size={12} /> {sosLastWeek} last wk
              </span>
              <span>recorded alerts</span>
            </div>
            {sosWeeklySeries.length > 0 && (
              <div className="adm-sos-spark" aria-label="Weekly SOS alert trend">
                {sosWeeklySeries.map((wk, idx) => {
                  const h = wk.count > 0 ? Math.max(6, Math.round((wk.count / maxSosWeek) * 18)) : 3;
                  return (
                    <div key={`${wk.weekStart}-${idx}`} className="adm-sos-bar-col" title={`${wk.weekStart}: ${wk.count} alerts`}>
                      <div
                        className={`adm-sos-bar ${wk.count > 0 ? "has-alerts" : ""}`}
                        style={{ height: `${h}px` }}
                      />
                      <span>{wk.weekStart}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <Link to="/admin/config" className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-icon purple">
              <ShieldCheck size={18} />
            </span>
            <span className="adm-kpi-label">Verified answers</span>
            <ChevronRight size={16} className="adm-kpi-arrow" />
          </div>
          <div className="adm-kpi-value">{verificationRate}%</div>
          <div className="adm-kpi-bottom">
            <div className="adm-kpi-meta">
              <span className={`adm-pill ${reviewSummary.pending > 0 ? "amber" : "mint"}`}>
                <TrendingUp size={12} />
                {reviewSummary.pending > 0
                  ? `${reviewSummary.pending} pending`
                  : "Queue clear"}
              </span>
              <span>AI guidance reviewed by doctors</span>
            </div>
          </div>
        </Link>
      </div>

      <AnimatedContent direction="vertical" distance={8} duration={0.2}>
      <div className="adm-overview-grid">
        <section className="adm-card">
          <div className="adm-card-head">
            <div className="adm-card-title-wrap">
              <span className="adm-kpi-icon mint">
                <Activity size={18} />
              </span>
              <div>
                <h2>Care activity</h2>
                <p>Average daily adherence from patient logs</p>
              </div>
            </div>
            <select
              className="adm-select"
              aria-label="Filter care activity by patient"
              value={patientId}
              onChange={(e) => handlePatientChange(e.target.value)}
            >
              <option value="ALL">All patients</option>
              {patientsList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="adm-card-body">
            <div className="adm-activity-summary">
              <div className="adm-activity-metrics">
                <div className="adm-metric-item">
                  <small>Period average</small>
                  <strong>{periodAverage.toFixed(1)}%</strong>
                  <span className={`adm-metric-sub ${deltaPts >= 0 ? "up" : "down"}`}>
                    {deltaPts >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                    {Math.abs(deltaPts).toFixed(1)} pts vs prior
                  </span>
                </div>
                <div className="adm-metric-item">
                  <small>Best day</small>
                  <strong>{bestDay ? `${bestDay.adherence}%` : "—"}</strong>
                  <span className="adm-metric-sub">
                    {bestDay ? formatShortMonthDay(bestDay.date) : "No logs yet"}
                  </span>
                </div>
                <div className="adm-metric-item">
                  <small>Logs received</small>
                  <strong>{logsReceived}</strong>
                  <span className="adm-metric-sub">of {expectedLogs} expected</span>
                </div>
              </div>
              <div className="adm-chart-legend">
                <span className="adm-legend-item">
                  <i className="adm-legend-swatch" /> Daily avg
                </span>
                <span className="adm-legend-item">
                  <i className="adm-legend-dash" /> Prior {days}d
                </span>
                <span className="adm-legend-item">
                  <i className="adm-legend-goal" /> Goal
                </span>
              </div>
            </div>

            <div className="adm-chart-box">
              {hoveredPoint && (
                <div className="adm-chart-tooltip">
                  <b>{formatShortMonthDay(hoveredPoint.date) || hoveredPoint.date}</b>
                  <div>
                    Daily avg:{" "}
                    {hoveredPoint.adherence !== null
                      ? `${hoveredPoint.adherence}%`
                      : "No logs"}
                  </div>
                  {hoveredPrior?.adherence !== null && hoveredPrior?.adherence !== undefined && (
                    <div>Prior {days}d: {hoveredPrior.adherence}%</div>
                  )}
                </div>
              )}
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                role="img"
                aria-label="Care activity adherence bar chart"
              >
                <defs>
                  <linearGradient id="admCareBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--nx-accent)" />
                    <stop offset="100%" stopColor="var(--nx-wine)" stopOpacity="0.72" />
                  </linearGradient>
                </defs>

                {[0, 25, 50, 75, 100].map((tick) => {
                  const y = yForPct(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke={tick === 0 ? "var(--nx-border)" : "var(--nx-surface-subtle)"}
                        strokeDasharray={tick === 0 ? undefined : "3 3"}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        fill="var(--nx-ink-muted)"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {dailySeries.map((pt, idx) => {
                  const val = pt.adherence;
                  const x = padL + idx * slotW + (slotW - barW) / 2;
                  const isToday = idx === dailySeries.length - 1;
                  const step = days === 7 ? 1 : days === 14 ? 2 : 5;
                  const showLabel = isToday || idx % step === 0;
                  const labelText = isToday ? "Today" : pt.date.slice(5);
                  const barHeight = val !== null ? Math.max(4, yForPct(0) - yForPct(val)) : 0;
                  const barY = val !== null ? yForPct(val) : yForPct(0);

                  return (
                    <g
                      key={pt.date || idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={padL + idx * slotW}
                        y={padT}
                        width={slotW}
                        height={plotH}
                        fill="transparent"
                      />
                      {val !== null && (
                        <rect
                          x={x}
                          y={barY}
                          width={barW}
                          height={barHeight}
                          rx={Math.min(6, barW / 2)}
                          fill="url(#admCareBarGrad)"
                          opacity={hoveredIdx === null || hoveredIdx === idx ? 1 : 0.65}
                        />
                      )}
                      {showLabel && (
                        <text
                          x={padL + idx * slotW + slotW / 2}
                          y={chartH - 7}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={isToday ? "700" : "500"}
                          fill={isToday ? "var(--nx-accent)" : "var(--nx-ink-muted)"}
                        >
                          {labelText}
                        </text>
                      )}
                    </g>
                  );
                })}

                {priorLinePath && (
                  <path
                    d={priorLinePath}
                    fill="none"
                    stroke="var(--nx-ink-muted)"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    pointerEvents="none"
                  />
                )}

                <line
                  x1={padL}
                  x2={chartW - padR}
                  y1={goalY}
                  y2={goalY}
                  stroke="var(--nx-warning)"
                  strokeWidth="1.4"
                  pointerEvents="none"
                />
                <g transform={`translate(${chartW - padR - 64}, ${goalY - 21})`} pointerEvents="none">
                  <rect width="62" height="17" rx="5" fill="var(--nx-warning-soft)" stroke="var(--nx-warning-border)" />
                  <text
                    x="31"
                    y="12"
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="var(--nx-warning)"
                  >
                    Goal 80%
                  </text>
                </g>
              </svg>
            </div>
          </div>
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <div className="adm-card-title-wrap">
              <span className="adm-kpi-icon purple">
                <ShieldCheck size={18} />
              </span>
              <div>
                <h2>AI guidance review</h2>
                <p>Doctor verification of AI answers</p>
              </div>
            </div>
            {pinnedReviewKey && (
              <button
                type="button"
                className="adm-donut-reset"
                onClick={() => setPinnedReviewKey(null)}
              >
                All ({reviewSummary.total})
              </button>
            )}
          </div>
          <div className="adm-card-body">
            <div className="adm-donut-wrap">
              <div className="adm-donut-svg-wrap">
                <svg viewBox="0 0 164 164" width="164" height="164" aria-label="AI guidance review distribution">
                  <circle
                    cx="82"
                    cy="82"
                    r="64"
                    fill="none"
                    stroke="var(--nx-surface-subtle)"
                    strokeWidth="16"
                  />
                  <g transform="rotate(-90 82 82)">
                    {donutSegments.map((seg, idx) => {
                      if (seg.count <= 0) return null;
                      const isActive = activeReviewKey === seg.key;
                      const isDimmed = Boolean(activeReviewKey && !isActive);
                      return (
                        <motion.circle
                          key={seg.key}
                          cx="82"
                          cy="82"
                          r="64"
                          fill="none"
                          stroke={seg.color}
                          strokeDashoffset={seg.dashoffset}
                          strokeLinecap="butt"
                          initial={
                            prefersReduced
                              ? false
                              : { strokeDasharray: `0 ${seg.circumference}`, strokeWidth: 16, opacity: 0.9 }
                          }
                          animate={{
                            strokeDasharray: seg.dasharray,
                            strokeWidth: isActive ? 20 : 16,
                            opacity: isDimmed ? 0.3 : 1,
                          }}
                          transition={{
                            strokeDasharray: {
                              duration: prefersReduced ? 0 : 0.65,
                              delay: prefersReduced ? 0 : idx * 0.06,
                              ease: [0.22, 1, 0.36, 1],
                            },
                            strokeWidth: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
                            opacity: { duration: 0.2 },
                          }}
                          style={{
                            cursor: "pointer",
                            filter: isActive ? `drop-shadow(0 0 8px ${seg.color})` : undefined,
                          }}
                          onMouseEnter={() => setHoveredReviewKey(seg.key)}
                          onMouseLeave={() => setHoveredReviewKey(null)}
                          onClick={() =>
                            setPinnedReviewKey((cur) => (cur === seg.key ? null : seg.key))
                          }
                        />
                      );
                    })}
                  </g>
                </svg>
                <div className="adm-donut-center" aria-live="polite">
                  <strong>
                    {activeReviewSegment ? activeReviewSegment.count : reviewSummary.total}
                  </strong>
                  <span>
                    {activeReviewSegment
                      ? `${activeReviewSegment.label} · ${activeReviewSegment.pct}%`
                      : "answers"}
                  </span>
                </div>
              </div>
            </div>
            <div className="adm-donut-breakdown">
              {donutSegments.map((seg) => {
                const isActive = activeReviewKey === seg.key;
                const isPinned = pinnedReviewKey === seg.key;
                const isDimmed = Boolean(activeReviewKey && !isActive);
                return (
                  <button
                    key={seg.key}
                    type="button"
                    aria-pressed={isPinned}
                    className={`adm-donut-row adm-donut-btn ${isActive ? "is-active" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                    onMouseEnter={() => setHoveredReviewKey(seg.key)}
                    onMouseLeave={() => setHoveredReviewKey(null)}
                    onFocus={() => setHoveredReviewKey(seg.key)}
                    onBlur={() => setHoveredReviewKey(null)}
                    onClick={() =>
                      setPinnedReviewKey((cur) => (cur === seg.key ? null : seg.key))
                    }
                  >
                    <span className="adm-donut-label">
                      <i className={`adm-swatch ${seg.key}`} /> {seg.label}
                    </span>
                    <b>{seg.count}</b>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="adm-card-foot">
            <span className="adm-status-dot-label">
              <i className={`adm-dot ${aiEngineEnabled ? "" : "off"}`} />
              AI engine {aiEngineEnabled ? "on" : "off"}
            </span>
            <span className="adm-status-dot-label">
              <i className={`adm-dot ${autoVerifyGuidelineMatches ? "" : "off"}`} />
              Auto-verify {autoVerifyGuidelineMatches ? "on" : "off"}
            </span>
          </div>
        </section>
      </div>
      </AnimatedContent>
    </div>
  );
}
