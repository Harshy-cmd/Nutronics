import { useEffect, useMemo, useState } from "react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import {
  AdherenceRing,
  ArrowIcon,
  EmptyState,
  KpiCard,
  Pill,
  SearchIcon,
  SegmentedBar,
  UsersIcon,
  getConditionTone,
} from "../components/doctor";

type PatientFilter = "ALL" | "SOS" | "LOW_ADHERENCE";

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

export function DoctorDashboard({
  data,
  doctorName,
}: {
  data: any;
  doctorName?: string;
}) {
  const inRouter = useInRouterContext();
  const location = inRouter ? useLocation() : null;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PatientFilter>("ALL");

  // Sync top-bar ?q= parameter when present in router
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

  // Average 7-day adherence delta across patients that have >= 14 days of logs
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
      ? `${sosCount} ${sosCount === 1 ? "ALERT" : "ALERTS"} NEEDS ATTENTION`
      : pendingReviewCount > 0
        ? `${pendingReviewCount} ${pendingReviewCount === 1 ? "ITEM" : "ITEMS"} AWAITING REVIEW`
        : "ALL PATIENTS STABLE";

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
    pendingReviewCount > 0
      ? "Pending AI review"
      : "Queue caught up";

  const scrollToRoster = () => {
    document
      .getElementById("doc-patients-card")
      ?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="doc-page">
      <section className="doc-hero" aria-label="Doctor clinical summary">
        <div className="doc-hero-top">
          <p className="doc-hero-eyebrow">
            {formatHeroDate()} · {statusSegment}
          </p>
          <h1 className="doc-hero-title">{greeting}</h1>
        </div>

        <div className="doc-hero-kpis">
          <KpiCard
            label="Patients in your care"
            value={patients.length}
            meta={adherenceMeta}
            onClick={() => {
              setFilter("ALL");
              scrollToRoster();
            }}
          />

          <KpiCard
            label="Awaiting review"
            value={pendingReviewCount}
            meta={reviewMeta}
            tone={pendingReviewCount > 0 ? "warn" : "default"}
            to="/doctor/verification"
          />

          <KpiCard
            label="Active SOS alerts"
            value={sosCount}
            meta={sosMeta}
            tone={sosCount > 0 ? "sos" : "default"}
            dot={sosCount > 0}
            onClick={() => {
              setFilter((prev) => (prev === "SOS" ? "ALL" : "SOS"));
              scrollToRoster();
            }}
          />
        </div>
      </section>

      <section
        className="doc-surface doc-roster-card"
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

            <div
              className="doc-filter-group"
              role="group"
              aria-label="Filter patients"
            >
              {(
                [
                  { key: "ALL", label: "All", count: patients.length },
                  { key: "SOS", label: "SOS", count: sosPatients.length },
                  {
                    key: "LOW_ADHERENCE",
                    label: "Below target",
                    count: belowTargetCount,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={filter === item.key}
                  className={`doc-filter-pill ${filter === item.key ? "active" : ""}`}
                  onClick={() => setFilter(item.key)}
                >
                  <span>{item.label}</span>
                  <span className="doc-filter-count">{item.count}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredPatients.length > 0 ? (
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
                  Math.min(100, Number(p?.adherence || 0)),
                );
                const conditions: string[] = Array.isArray(p?.conditions)
                  ? p.conditions
                  : [];
                const chartUrl = `/doctor/patients/${p.id}`;
                const reviewUrl = "/doctor/verification";

                return (
                  <div key={p.id} className="doc-table-row" role="row">
                    <div role="cell">
                      {inRouter ? (
                        <Link to={chartUrl} className="doc-patient-link">
                          <AdherenceRing
                            name={p.name}
                            percent={adherenceVal}
                            target={ADHERENCE_TARGET}
                            sos={Boolean(p.sos)}
                          />
                          <div className="doc-patient-identity">
                            <span className="doc-patient-name">{p.name}</span>
                            {p.age != null && (
                              <span className="doc-patient-sub">
                                {p.age} yrs
                              </span>
                            )}
                          </div>
                        </Link>
                      ) : (
                        <a href={chartUrl} className="doc-patient-link">
                          <AdherenceRing
                            name={p.name}
                            percent={adherenceVal}
                            target={ADHERENCE_TARGET}
                            sos={Boolean(p.sos)}
                          />
                          <div className="doc-patient-identity">
                            <span className="doc-patient-name">{p.name}</span>
                            {p.age != null && (
                              <span className="doc-patient-sub">
                                {p.age} yrs
                              </span>
                            )}
                          </div>
                        </a>
                      )}
                    </div>

                    <div className="doc-conditions-cell" role="cell">
                      {conditions.length > 0 ? (
                        conditions.map((c: string) => (
                          <Pill key={c} tone={getConditionTone(c)}>
                            {formatConditionLabel(c)}
                          </Pill>
                        ))
                      ) : (
                        <span className="doc-muted-dash">None listed</span>
                      )}
                    </div>

                    <div role="cell">
                      <SegmentedBar
                        value={adherenceVal}
                        target={ADHERENCE_TARGET}
                      />
                    </div>

                    <div className="doc-status-cell" role="cell">
                      {p.sos ? (
                        <Pill tone="sos" dot>
                          SOS · 7d
                        </Pill>
                      ) : adherenceVal < ADHERENCE_TARGET ? (
                        <Pill tone="amber">Below target</Pill>
                      ) : (
                        <Pill tone="stable">Stable</Pill>
                      )}
                    </div>

                    <div className="doc-row-actions" role="cell">
                      <div className="doc-row-action-btns">
                        {inRouter ? (
                          <>
                            <Link
                              to={reviewUrl}
                              className="doc-btn-outline doc-row-btn-sm"
                            >
                              Review
                            </Link>
                            <Link
                              to={chartUrl}
                              className="doc-btn-primary doc-row-btn-sm"
                            >
                              Open chart <ArrowIcon size={13} />
                            </Link>
                          </>
                        ) : (
                          <>
                            <a
                              href={reviewUrl}
                              className="doc-btn-outline doc-row-btn-sm"
                            >
                              Review
                            </a>
                            <a
                              href={chartUrl}
                              className="doc-btn-primary doc-row-btn-sm"
                            >
                              Open chart <ArrowIcon size={13} />
                            </a>
                          </>
                        )}
                      </div>
                      <span className="doc-row-idle-arrow" aria-hidden="true">
                        <ArrowIcon size={16} />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<UsersIcon size={22} />}
            title={
              patients.length === 0
                ? "No patients assigned yet"
                : "No patients match this filter"
            }
            description={
              patients.length === 0
                ? "An administrator can assign patient accounts to your care list."
                : "Try clearing your search text or switching back to All patients."
            }
            action={
              patients.length > 0 ? (
                <button
                  type="button"
                  className="doc-btn-outline"
                  onClick={() => {
                    setSearch("");
                    setFilter("ALL");
                  }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        )}
      </section>
    </div>
  );
}
