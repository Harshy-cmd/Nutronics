import { useEffect, useMemo, useState } from "react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import {
  LayoutGrid,
  List,
  MailCheck,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  AdherenceRing,
  AlertIcon,
  ArrowIcon,
  EmptyState,
  Pill,
  SearchIcon,
  SegmentedBar,
  getConditionTone,
} from "../components/doctor";
import { JellyRadio, type JellyRadioItem } from "../components/JellyRadio";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AnimatedContent,
  BlurText,
  ClickSpark,
  CountUp,
  DotGridBackground,
  StarBorder,
} from "@/components/motion";

type PatientFilter = "ALL" | "SOS" | "LOW_ADHERENCE";
type RosterView = "rows" | "cards";

const ADHERENCE_TARGET = 85;

function formatDoctorGreetingName(rawName?: string): string {
  const clean = String(rawName || "").trim();
  if (!clean) return "Doctor";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (/^dr\.?$/i.test(parts[0]) && parts.length >= 2) {
    return `Dr. ${parts[parts.length - 1]}`;
  }
  return clean;
}

function getTimeGreeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatHeroDate(now = new Date()): string {
  return now
    .toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    })
    .toUpperCase();
}

function formatConditionLabel(condition: string): string {
  return condition.replace(/_/g, " ");
}

function MiniSparkline({
  points,
  color,
}: {
  points: string;
  color: string;
}) {
  return (
    <svg
      width="72"
      height="26"
      viewBox="0 0 72 26"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function DoctorDashboard({
  data,
  doctorName,
  refresh,
}: {
  data: any;
  doctorName?: string;
  refresh?: () => void;
}) {
  const inRouter = useInRouterContext();
  const location = inRouter ? useLocation() : null;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PatientFilter>("ALL");
  const [viewMode, setViewMode] = useState<RosterView>("rows");

  useEffect(() => {
    if (!location) return;
    const params = new URLSearchParams(location.search);
    if (params.has("q")) {
      setSearch(params.get("q") || "");
    } else if (location.search === "") {
      setSearch("");
    }
  }, [location?.search]);

  const patients: any[] = Array.isArray(data?.patients) ? data.patients : [];
  const pendingReviewCount = Number(data?.queue || 0);

  const sosPatients = useMemo(
    () => patients.filter((p) => Boolean(p?.sos)),
    [patients],
  );
  const sosCount =
    typeof data?.sosCount === "number" ? data.sosCount : sosPatients.length;

  const belowTargetCount = useMemo(
    () =>
      patients.filter((p) => Number(p?.adherence || 0) < ADHERENCE_TARGET)
        .length,
    [patients],
  );

  const avgAdherence = useMemo(() => {
    if (patients.length === 0) return 0;
    const sum = patients.reduce((acc, p) => acc + Number(p?.adherence || 0), 0);
    return Math.round(sum / patients.length);
  }, [patients]);

  const weeklyAdherenceDelta = useMemo(() => {
    const deltas = patients
      .map((p) => p?.adherenceTrend)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (deltas.length === 0) return null;
    const avg = deltas.reduce((sum, v) => sum + v, 0) / deltas.length;
    return Math.round(avg);
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (filter === "SOS" && !p?.sos) return false;
      if (
        filter === "LOW_ADHERENCE" &&
        Number(p?.adherence || 0) >= ADHERENCE_TARGET
      ) {
        return false;
      }
      if (!q) return true;
      const condText = Array.isArray(p?.conditions)
        ? p.conditions.join(" ")
        : "";
      return `${p?.name || ""} ${condText}`.toLowerCase().includes(q);
    });
  }, [patients, filter, search]);

  const greeting = `${getTimeGreeting()}, ${formatDoctorGreetingName(doctorName)}`;
  const statusSegment =
    sosCount > 0
      ? `${sosCount} ${sosCount === 1 ? "alert" : "alerts"} need triage`
      : pendingReviewCount > 0
        ? `${pendingReviewCount} ${pendingReviewCount === 1 ? "item needs" : "items need"} your judgement. No active SOS alerts in the last 7 days.`
        : "All patients stable. No active SOS alerts in the last 7 days.";

  const adherenceMeta =
    weeklyAdherenceDelta === null
      ? patients.length === 1
        ? "1 active account"
        : `${patients.length} active accounts`
      : `${weeklyAdherenceDelta >= 0 ? "▲ +" : "▼ "}${weeklyAdherenceDelta}% adherence this week`;

  const sosMeta =
    sosPatients.length === 1
      ? `${sosPatients[0].name} · needs triage`
      : sosPatients.length > 1
        ? `${sosPatients.length} patients need triage`
        : "No active alerts (7d)";

  const reviewMeta =
    pendingReviewCount > 0 ? "Pending AI review" : "Queue caught up";

  const attentionPatient = sosPatients[0] ?? patients.find((p) => Number(p?.adherence || 0) < ADHERENCE_TARGET) ?? null;

  const scrollToRoster = () => {
    document
      .getElementById("doc-patients-card")
      ?.scrollIntoView({ behavior: "smooth" });
  };

  if (!data) {
    return (
      <div className="doc-page doc-dashboard-root">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="doctor-dashboard-skeleton"
        >
          <span className="sr-only">Loading doctor clinical dashboard…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-4 w-56" />
            <div className="nx-skeleton-block h-9 w-72 max-w-full" />
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 pt-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="nx-skeleton-block h-24 w-full" />
              ))}
            </div>
          </div>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-6 w-44" />
            <div className="nx-skeleton-block h-14 w-full" />
            <div className="nx-skeleton-block h-14 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (data?.error) {
    return (
      <div className="doc-page doc-dashboard-root">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
        <div className="doc-surface" role="alert" data-testid="doctor-dashboard-error">
          <EmptyState
            icon={<AlertIcon size={22} />}
            title="Could not load clinical roster"
            description={String(data.error)}
            action={
              refresh ? (
                <button type="button" className="doc-btn-primary" onClick={refresh}>
                  Retry
                </button>
              ) : undefined
            }
          />
        </div>
      </div>
    );
  }

  const filterItems: JellyRadioItem[] = [
    { value: "ALL", label: `All (${patients.length})`, testId: "doc-filter-all" },
    { value: "SOS", label: `SOS (${sosPatients.length})`, testId: "doc-filter-sos" },
    {
      value: "LOW_ADHERENCE",
      label: `Below target (${belowTargetCount})`,
      testId: "doc-filter-low",
    },
  ];

  const sosCardInner = (
    <Card
      className="doc-kpi-card p-4 flex flex-col justify-between gap-2.5 cursor-pointer transition-all hover:border-[var(--nx-accent-border)]"
      onClick={() => {
        setFilter((prev) => (prev === "SOS" ? "ALL" : "SOS"));
        scrollToRoster();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--nx-ink-muted)]">
          Active SOS alerts
        </span>
        <ShieldAlert
          size={15}
          className={sosCount > 0 ? "text-[var(--nx-coral)]" : "text-[var(--nx-emerald)]"}
          aria-hidden="true"
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <strong className="font-mono text-[28px] font-semibold leading-none tabular-nums text-[var(--nx-ink)]">
          <CountUp to={sosCount} duration={0.4} />
        </strong>
        {sosCount === 0 ? (
          <Badge variant="stable">Clear</Badge>
        ) : (
          <Badge variant="critical">SOS · 7d</Badge>
        )}
      </div>
      <span className="text-[12px] text-[var(--nx-ink-muted)]">{sosMeta}</span>
    </Card>
  );

  return (
    <div className="doc-page doc-dashboard-root relative">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />

      {/* Stitch Clinical Header */}
      <section className="relative z-[1] flex flex-wrap items-end justify-between gap-4 pb-1" aria-label="Doctor clinical summary">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[var(--nx-ink-muted)] m-0">
            {formatHeroDate()}
          </p>
          <BlurText
            as="h1"
            text={greeting}
            className="font-['Fraunces','Crimson_Pro',Georgia,serif] text-[32px] sm:text-[36px] leading-[1.12] tracking-[-0.02em] font-semibold text-[var(--nx-ink)] m-0"
          />
          <p className="text-[14px] text-[var(--nx-ink-muted)] m-0 pt-0.5">
            {statusSegment}
          </p>
        </div>

        <ClickSpark>
          {inRouter ? (
            <Link to="/doctor/verification" className="doc-btn-primary">
              <MailCheck size={15} aria-hidden="true" />
              Open Triage Queue ({pendingReviewCount})
            </Link>
          ) : (
            <a href="/doctor/verification" className="doc-btn-primary">
              <MailCheck size={15} aria-hidden="true" />
              Open Triage Queue ({pendingReviewCount})
            </a>
          )}
        </ClickSpark>
      </section>

      {/* 4 Stitch KPI Bento Cards */}
      <section className="relative z-[1] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5" aria-label="Clinical KPIs">
        <Card
          className="doc-kpi-card p-4 flex flex-col justify-between gap-2.5 cursor-pointer transition-all hover:border-[var(--nx-accent-border)]"
          onClick={() => {
            setFilter("ALL");
            scrollToRoster();
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--nx-ink-muted)]">
              Patients in your care
            </span>
            <Users size={15} className="text-[var(--nx-ink-muted)]" aria-hidden="true" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <strong className="font-mono text-[28px] font-semibold leading-none tabular-nums text-[var(--nx-ink)]">
              <CountUp to={patients.length} duration={0.4} />
            </strong>
            <MiniSparkline points="2,20 18,19 34,15 52,13 70,8" color="var(--nx-emerald)" />
          </div>
          <span className="text-[12px] text-[var(--nx-ink-muted)]">
            {belowTargetCount} below {ADHERENCE_TARGET}% adherence target
          </span>
        </Card>

        <Card className="doc-kpi-card p-4 flex flex-col justify-between gap-2.5 transition-all hover:border-[var(--nx-accent-border)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--nx-ink-muted)]">
              Awaiting review
            </span>
            <ShieldAlert size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <strong className="font-mono text-[28px] font-semibold leading-none tabular-nums text-[var(--nx-ink)]">
              <CountUp to={pendingReviewCount} duration={0.4} />
            </strong>
            <MiniSparkline points="2,22 18,17 34,19 52,11 70,6" color="var(--nx-accent)" />
          </div>
          {inRouter ? (
            <Link to="/doctor/verification" className="text-[12px] font-medium text-[var(--nx-accent)] hover:underline">
              {reviewMeta} →
            </Link>
          ) : (
            <span className="text-[12px] text-[var(--nx-accent)]">{reviewMeta}</span>
          )}
        </Card>

        {sosCount > 0 ? (
          <StarBorder
            as="div"
            radius={16}
            backgroundColor="transparent"
            borderColor="rgba(215, 93, 104, 0.45)"
            color="#D75D68"
            trailColor="#FFFFFF"
            className="!p-0 w-full"
          >
            {sosCardInner}
          </StarBorder>
        ) : (
          sosCardInner
        )}

        <Card className="doc-kpi-card p-4 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--nx-ink-muted)]">
              Weekly adherence
            </span>
            {weeklyAdherenceDelta !== null && weeklyAdherenceDelta < 0 ? (
              <TrendingDown size={15} className="text-[var(--nx-amber)]" aria-hidden="true" />
            ) : (
              <TrendingUp size={15} className="text-[var(--nx-emerald)]" aria-hidden="true" />
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <strong className="font-mono text-[28px] font-semibold leading-none tabular-nums text-[var(--nx-ink)]">
              {weeklyAdherenceDelta !== null
                ? `${weeklyAdherenceDelta >= 0 ? "+" : ""}${weeklyAdherenceDelta}%`
                : `${avgAdherence}%`}
            </strong>
            <MiniSparkline
              points={weeklyAdherenceDelta !== null && weeklyAdherenceDelta < 0 ? "2,8 22,11 46,16 70,22" : "2,18 22,14 46,11 70,7"}
              color={weeklyAdherenceDelta !== null && weeklyAdherenceDelta < 0 ? "var(--nx-amber)" : "var(--nx-emerald)"}
            />
          </div>
          <span className="text-[12px] text-[var(--nx-ink-muted)]">
            {adherenceMeta}
          </span>
        </Card>
      </section>

      {/* Needs Attention Now Banner */}
      {attentionPatient && (pendingReviewCount > 0 || sosCount > 0) && (
        <AnimatedContent direction="vertical" distance={8} duration={0.2}>
          <div
            className="doc-surface relative z-[1] rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-4"
            style={{
              backgroundColor: "color-mix(in srgb, var(--nx-coral) 8%, var(--nx-surface))",
              borderColor: "color-mix(in srgb, var(--nx-coral) 28%, var(--nx-border))",
            }}
          >
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white"
                style={{ backgroundColor: "var(--nx-coral)" }}
                aria-hidden="true"
              >
                <ShieldAlert size={18} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.07em] text-[var(--nx-coral)] m-0">
                  Needs attention now · {attentionPatient.sos ? "SOS Alert" : "Below adherence target"}
                </p>
                <p className="text-[14px] font-semibold text-[var(--nx-ink)] m-0">
                  {attentionPatient.name}
                  {Array.isArray(attentionPatient.conditions) && attentionPatient.conditions.length > 0
                    ? ` (${attentionPatient.conditions.map(formatConditionLabel).join(", ")})`
                    : ""}
                </p>
                <p className="text-[12px] text-[var(--nx-ink-muted)] m-0 font-mono">
                  Adherence {Math.round(Number(attentionPatient.adherence || 0))}% ·{" "}
                  {pendingReviewCount} pending AI {pendingReviewCount === 1 ? "review" : "reviews"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ClickSpark>
                {inRouter ? (
                  <Link to={`/doctor/patients/${attentionPatient.id}`} className="doc-btn-outline">
                    Open Chart
                  </Link>
                ) : (
                  <a href={`/doctor/patients/${attentionPatient.id}`} className="doc-btn-outline">
                    Open Chart
                  </a>
                )}
              </ClickSpark>
              <ClickSpark>
                {inRouter ? (
                  <Link to="/doctor/verification" className="doc-btn-primary">
                    Review Draft
                  </Link>
                ) : (
                  <a href="/doctor/verification" className="doc-btn-primary">
                    Review Draft
                  </a>
                )}
              </ClickSpark>
            </div>
          </div>
        </AnimatedContent>
      )}

      {/* Filter & View Switcher + Patient Roster */}
      <AnimatedContent direction="vertical" distance={10} duration={0.2}>
        <section
          className="doc-surface doc-roster-card relative z-[1]"
          id="doc-patients-card"
          aria-labelledby="doc-patients-heading"
        >
          <div className="doc-roster-head">
            <h2 id="doc-patients-heading">Your patients</h2>

            <div className="doc-roster-controls">
              <div className="doc-roster-search">
                <span className="doc-roster-search-icon" aria-hidden="true">
                  <SearchIcon size={14} />
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search patients..."
                  aria-label="Search patients"
                  className="doc-roster-search-input"
                />
              </div>

              <JellyRadio
                items={filterItems}
                value={filter}
                onChange={(val) => setFilter(val as PatientFilter)}
                chipColor="var(--doc-surface-subtle)"
                activeColor="var(--nx-accent-fill)"
                textColor="var(--doc-muted)"
                activeTextColor="var(--nx-on-accent)"
                size="sm"
                gap={6}
                radius={999}
                wrap
                ariaLabel="Filter patients"
              />

              <TabsList aria-label="Roster view mode" className="rounded-lg">
                <TabsTrigger
                  active={viewMode === "rows"}
                  onClick={() => setViewMode("rows")}
                  className="rounded-md px-2.5 py-1 text-xs"
                >
                  <List size={14} aria-hidden="true" />
                  Rows
                </TabsTrigger>
                <TabsTrigger
                  active={viewMode === "cards"}
                  onClick={() => setViewMode("cards")}
                  className="rounded-md px-2.5 py-1 text-xs"
                >
                  <LayoutGrid size={14} aria-hidden="true" />
                  Cards
                </TabsTrigger>
              </TabsList>
            </div>
          </div>

          {filteredPatients.length > 0 ? (
            viewMode === "rows" ? (
              <div className="doc-scroll-x">
                <div
                  className="doc-roster-table"
                  role="table"
                  aria-label="Assigned patients"
                >
                  <div className="doc-roster-thead" role="row">
                    <span role="columnheader">PATIENT</span>
                    <span role="columnheader">CONDITIONS</span>
                    <span role="columnheader">
                      ADHERENCE · TARGET {ADHERENCE_TARGET}%
                    </span>
                    <span role="columnheader">STATUS</span>
                    <span role="columnheader" className="sr-only">
                      ACTIONS
                    </span>
                  </div>

                  {filteredPatients.map((p: any) => {
                    const adherenceVal = Math.max(
                      0,
                      Math.min(100, Math.round(Number(p?.adherence || 0))),
                    );
                    const isSos = Boolean(p?.sos);
                    const isLow = adherenceVal < ADHERENCE_TARGET;
                    const conditions: string[] = Array.isArray(p?.conditions)
                      ? p.conditions
                      : [];
                    const patientUrl = `/doctor/patients/${p.id}`;

                    return (
                      <div
                        key={p.id}
                        className="doc-roster-row doc-table-row"
                        role="row"
                      >
                        <div className="doc-row-patient" role="cell">
                          <AdherenceRing
                            name={p.name || "Patient"}
                            percent={adherenceVal}
                            size="sm"
                            sos={isSos}
                          />
                          <div className="doc-row-identity flex flex-col gap-0.5">
                            {inRouter ? (
                              <Link to={patientUrl} className="doc-row-name">
                                {p.name}
                              </Link>
                            ) : (
                              <a href={patientUrl} className="doc-row-name">
                                {p.name}
                              </a>
                            )}
                            {p.age != null && (
                              <span className="doc-row-age">{p.age} yrs</span>
                            )}
                          </div>
                        </div>

                        <div className="doc-row-conditions" role="cell">
                          {conditions.length > 0 ? (
                            conditions.map((c) => (
                              <Pill key={c} tone={getConditionTone(c)}>
                                {formatConditionLabel(c)}
                              </Pill>
                            ))
                          ) : (
                            <span className="doc-muted-dash">—</span>
                          )}
                        </div>

                        <div className="doc-row-adherence" role="cell">
                          <SegmentedBar
                            value={adherenceVal}
                            target={ADHERENCE_TARGET}
                            showLabel={false}
                          />
                          <span className="doc-row-pct">{adherenceVal}%</span>
                        </div>

                        <div className="doc-row-status" role="cell">
                          {isSos ? (
                            <Pill tone="sos" dot>
                              SOS alert
                            </Pill>
                          ) : isLow ? (
                            <Pill tone="amber">Below target</Pill>
                          ) : (
                            <Pill tone="neutral">Stable</Pill>
                          )}
                        </div>

                        <div className="doc-row-actions" role="cell">
                          <span
                            className="doc-row-chevron"
                            aria-hidden="true"
                          >
                            <ArrowIcon size={15} />
                          </span>
                          <div className="doc-row-hover-actions">
                            {inRouter ? (
                              <Link
                                to="/doctor/verification"
                                className="doc-btn-outline doc-row-btn-sm"
                              >
                                Review
                              </Link>
                            ) : (
                              <a
                                href="/doctor/verification"
                                className="doc-btn-outline doc-row-btn-sm"
                              >
                                Review
                              </a>
                            )}
                            <ClickSpark>
                              {inRouter ? (
                                <Link
                                  to={patientUrl}
                                  className="doc-btn-primary doc-row-btn-sm"
                                >
                                  Open chart <ArrowIcon size={13} />
                                </Link>
                              ) : (
                                <a
                                  href={patientUrl}
                                  className="doc-btn-primary doc-row-btn-sm"
                                >
                                  Open chart <ArrowIcon size={13} />
                                </a>
                              )}
                            </ClickSpark>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
                {filteredPatients.map((p: any) => {
                  const adherenceVal = Math.max(
                    0,
                    Math.min(100, Math.round(Number(p?.adherence || 0))),
                  );
                  const isSos = Boolean(p?.sos);
                  const isLow = adherenceVal < ADHERENCE_TARGET;
                  const conditions: string[] = Array.isArray(p?.conditions)
                    ? p.conditions
                    : [];
                  const patientUrl = `/doctor/patients/${p.id}`;

                  return (
                    <Card key={p.id} className="doc-card p-4 flex flex-col justify-between gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <AdherenceRing
                            name={p.name || "Patient"}
                            percent={adherenceVal}
                            size="sm"
                            sos={isSos}
                          />
                          <div>
                            <div className="font-semibold text-[15px] text-[var(--nx-ink)]">
                              {p.name}
                            </div>
                            {p.age != null && (
                              <div className="text-[12px] text-[var(--nx-ink-muted)]">
                                {p.age} yrs
                              </div>
                            )}
                          </div>
                        </div>
                        {isSos ? (
                          <Pill tone="sos" dot>
                            SOS alert
                          </Pill>
                        ) : isLow ? (
                          <Pill tone="amber">Below target</Pill>
                        ) : (
                          <Pill tone="neutral">Stable</Pill>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {conditions.map((c) => (
                          <Pill key={c} tone={getConditionTone(c)}>
                            {formatConditionLabel(c)}
                          </Pill>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--nx-border)]">
                        <div className="flex items-center gap-2">
                          <SegmentedBar value={adherenceVal} target={ADHERENCE_TARGET} showLabel={false} />
                          <span className="font-mono text-xs font-semibold">{adherenceVal}%</span>
                        </div>
                        <ClickSpark>
                          {inRouter ? (
                            <Link to={patientUrl} className="doc-btn-primary doc-row-btn-sm">
                              Open chart <ArrowIcon size={13} />
                            </Link>
                          ) : (
                            <a href={patientUrl} className="doc-btn-primary doc-row-btn-sm">
                              Open chart <ArrowIcon size={13} />
                            </a>
                          )}
                        </ClickSpark>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )
          ) : (
            <EmptyState
              icon={<Users size={22} />}
              title={
                patients.length === 0
                  ? "No patients assigned yet"
                  : "No patients match this filter"
              }
              description={
                patients.length === 0
                  ? "Patients assigned to your panel will appear here with adherence and SOS alerts."
                  : "Try clearing the search query or switching back to All patients."
              }
              action={
                patients.length > 0 ? (
                  <button
                    type="button"
                    className="doc-btn-outline"
                    onClick={() => {
                      setFilter("ALL");
                      setSearch("");
                    }}
                  >
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          )}
        </section>
      </AnimatedContent>
    </div>
  );
}
