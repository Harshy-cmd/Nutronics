import { useEffect, useMemo, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { api, apiBlob } from "../api";
import { DISCLAIMER } from "../constants";
import {
  AdherenceRing,
  AlertIcon,
  AreaChart,
  ArrowIcon,
  DocumentRow,
  DownloadIcon,
  EmptyState,
  EventRail,
  FileIcon,
  Pill,
  ShieldIcon,
  StackedBarChart,
  getConditionTone,
  type AreaChartPoint,
  type EventRailItem,
  type StackedBarDay,
} from "../components/doctor";
import { JellyRadio, type JellyRadioItem } from "../components/JellyRadio";
import { AnimatedContent, BlurText, ClickSpark, DotGridBackground } from "@/components/motion";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
type NutritionMetric = "calories" | "sugar" | "sodium";

function formatShortDate(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function formatDateTime(value?: string | null): string {
  if (!value) return "Unknown time";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isWithinDays(value?: string | null, days = 7): boolean {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return Date.now() - d.getTime() <= days * 86400 * 1000;
}

function formatTagLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function computeConsecutiveStreak(logs: any[]): { count: number; range: string } {
  const dated = logs
    .map((l) => String(l?.date || "").slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const uniqueDates = Array.from(new Set(dated)).sort();
  if (uniqueDates.length === 0) return { count: 0, range: "" };

  let streak = 1;
  let endIdx = uniqueDates.length - 1;
  let startIdx = endIdx;
  for (let i = uniqueDates.length - 1; i > 0; i--) {
    const curr = new Date(`${uniqueDates[i]}T00:00:00Z`).getTime();
    const prev = new Date(`${uniqueDates[i - 1]}T00:00:00Z`).getTime();
    const diffDays = Math.round((curr - prev) / 86400000);
    if (diffDays === 1) {
      streak++;
      startIdx = i - 1;
    } else {
      break;
    }
  }
  const range =
    startIdx === endIdx
      ? formatShortDate(uniqueDates[endIdx])
      : `${formatShortDate(uniqueDates[startIdx])}–${formatShortDate(uniqueDates[endIdx])}`;
  return { count: streak, range };
}

export function DoctorPatientDetail({
  data,
  notify,
}: {
  data: any;
  notify: (message: string) => void;
}) {
  const inRouter = useInRouterContext();
  const [exportingCsv, setExportingCsv] = useState(false);
  const [downloadingRecordId, setDownloadingRecordId] = useState<number | "all" | null>(null);
  const [nutritionMetric, setNutritionMetric] = useState<NutritionMetric>("sodium");
  const [biometricWindow, setBiometricWindow] = useState<7 | 14 | 30>(14);
  const [guidelines, setGuidelines] = useState<any[]>([]);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    api<{ guidelines?: any[] }>("/doctor/guidelines")
      .then((res) => {
        if (active && Array.isArray(res?.guidelines)) {
          setGuidelines(res.guidelines);
        }
      })
      .catch(() => {
        // Optional limit line: ignore if unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const patient = data?.patient;
  const logs: any[] = Array.isArray(data?.logs) ? data.logs : [];
  const records: any[] = Array.isArray(data?.records) ? data.records : [];
  const sosEvents: any[] = Array.isArray(data?.sos) ? data.sos : [];
  const meals: any[] = Array.isArray(data?.meals) ? data.meals : [];

  const recentLogs = useMemo(() => logs.slice(-biometricWindow), [logs, biometricWindow]);

  const adherenceLogs = useMemo(
    () =>
      recentLogs.filter((l) => Number.isFinite(Number(l?.adherence))),
    [recentLogs],
  );

  const adherencePoints: AreaChartPoint[] = useMemo(
    () =>
      adherenceLogs.map((l) => ({
        label: formatShortDate(l.date),
        value: Number(l.adherence),
        displayValue: `${Math.round(Number(l.adherence))}%`,
      })),
    [adherenceLogs],
  );

  const adherenceDelta = useMemo(() => {
    if (adherenceLogs.length < 14) return null;
    const prev7 =
      adherenceLogs.slice(0, 7).reduce((s, l) => s + Number(l.adherence), 0) / 7;
    const curr7 =
      adherenceLogs.slice(-7).reduce((s, l) => s + Number(l.adherence), 0) / 7;
    return Math.round(curr7 - prev7);
  }, [adherenceLogs]);

  const bpLogs = useMemo(
    () =>
      recentLogs.filter(
        (l) =>
          Number.isFinite(Number(l?.systolic)) &&
          Number.isFinite(Number(l?.diastolic)) &&
          Number(l?.systolic) > 0,
      ),
    [recentLogs],
  );

  const bpPoints: AreaChartPoint[] = useMemo(
    () =>
      bpLogs.map((l) => ({
        label: formatShortDate(l.date),
        value: Number(l.systolic),
        displayValue: `${l.systolic}/${l.diastolic} mmHg`,
      })),
    [bpLogs],
  );

  const glucoseLogs = useMemo(
    () =>
      recentLogs.filter(
        (l) => Number.isFinite(Number(l?.glucose)) && Number(l?.glucose) > 0,
      ),
    [recentLogs],
  );

  const glucosePoints: AreaChartPoint[] = useMemo(
    () =>
      glucoseLogs.map((l) => ({
        label: formatShortDate(l.date),
        value: Number(l.glucose),
        displayValue: `${Math.round(Number(l.glucose))} mg/dL`,
      })),
    [glucoseLogs],
  );

  const weeklyNutrition = useMemo(() => {
    if (Array.isArray(data?.weeklyNutrition) && data.weeklyNutrition.length === 7) {
      return data.weeklyNutrition;
    }
    const buckets = Array.from({ length: 7 }, (_, day) => ({
      day,
      calories: 0,
      sugarG: 0,
      sodiumMg: 0,
      mealCount: 0,
    }));
    for (const m of meals) {
      const idx = Number(m?.day);
      if (idx >= 0 && idx < 7) {
        buckets[idx].calories += Number(m?.calories || 0);
        buckets[idx].sugarG += Number(m?.sugarG || 0);
        buckets[idx].sodiumMg += Number(m?.sodiumMg || 0);
        buckets[idx].mealCount += 1;
      }
    }
    return buckets;
  }, [data?.weeklyNutrition, meals]);

  const conditionLimits = useMemo(() => {
    const conds: string[] = Array.isArray(patient?.conditions) ? patient.conditions : [];
    const matching = guidelines.filter((g) =>
      conds.some((c) => String(c).toUpperCase() === String(g.condition).toUpperCase()),
    );
    const source = matching.length > 0 ? matching : guidelines;
    if (source.length === 0) return { calories: undefined, sodium: undefined };
    const calVals = source
      .map((g) => Number(g.maxCaloriesPerDay))
      .filter((v) => Number.isFinite(v) && v > 0);
    const sodVals = source
      .map((g) => Number(g.maxSodiumMgPerDay))
      .filter((v) => Number.isFinite(v) && v > 0);
    return {
      calories: calVals.length > 0 ? Math.min(...calVals) : undefined,
      sodium: sodVals.length > 0 ? Math.min(...sodVals) : undefined,
    };
  }, [guidelines, patient?.conditions]);

  const stackedDays: StackedBarDay[] = useMemo(
    () =>
      weeklyNutrition.map((d: any, idx: number) => {
        const val =
          nutritionMetric === "calories"
            ? Number(d?.calories || 0)
            : nutritionMetric === "sugar"
              ? Math.round(Number(d?.sugarG || 0) * 10) / 10
              : Number(d?.sodiumMg || 0);
        return {
          label: DAY_LABELS[idx] || `D${idx + 1}`,
          total: val,
        };
      }),
    [weeklyNutrition, nutritionMetric],
  );

  const downloadRecord = async (record: any) => {
    if (!patient?.id) return;
    setDownloadingRecordId(record.id);
    try {
      const blob = await apiBlob(
        `/doctor/patients/${patient.id}/records/${record.id}/download`,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = record.name || "patient-record";
      anchor.click();
      URL.revokeObjectURL(url);
      setActionFeedback({ kind: "success", text: "Record download started" });
      notify("Record download started");
    } catch (error) {
      const msg = (error as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setDownloadingRecordId(null);
    }
  };

  const downloadAllRecords = async () => {
    if (!patient?.id || records.length === 0) {
      notify("No uploaded health records available to download.");
      return;
    }
    setDownloadingRecordId("all");
    try {
      for (const rec of records) {
        const blob = await apiBlob(
          `/doctor/patients/${patient.id}/records/${rec.id}/download`,
        );
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = rec.name || `record-${rec.id}`;
        anchor.click();
        URL.revokeObjectURL(url);
      }
      const msg =
        records.length === 1
          ? "Record download started"
          : `Downloading ${records.length} records`;
      setActionFeedback({ kind: "success", text: msg });
      notify(msg);
    } catch (error) {
      const msg = (error as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setDownloadingRecordId(null);
    }
  };

  const exportPatientCsv = async () => {
    if (!patient?.id) return;
    setExportingCsv(true);
    try {
      const blob = await apiBlob(`/doctor/patients/${patient.id}/export.csv`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `patient-${patient.id}-export.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      setActionFeedback({ kind: "success", text: "Patient CSV exported" });
      notify("Patient CSV exported");
    } catch (error) {
      const msg = (error as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setExportingCsv(false);
    }
  };

  if (data?.error) {
    return (
      <div className="doc-page">
        <div className="doc-surface" role="alert" data-testid="patient-detail-error">
          <EmptyState
            icon={<AlertIcon size={22} />}
            title="Could not load patient chart"
            description={String(data.error)}
          />
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="doc-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="patient-detail-loading"
        >
          <span className="sr-only">Loading patient clinical detail…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-56" />
            <div className="nx-skeleton-block h-5 w-72 max-w-full" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div className="nx-skeleton-panel" key={i}>
                <div className="nx-skeleton-block h-4 w-28" />
                <div className="nx-skeleton-block h-8 w-24" />
                <div className="nx-skeleton-block h-24 w-full" />
              </div>
            ))}
          </div>
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  const conditions: string[] = Array.isArray(patient.conditions) ? patient.conditions : [];
  const allergies: string[] = Array.isArray(patient.allergies) ? patient.allergies : [];
  const dietaryTags: string[] = Array.isArray(patient.dietaryRestrictions)
    ? patient.dietaryRestrictions
    : Array.isArray(patient.dietary_restrictions)
      ? patient.dietary_restrictions
      : [];

  const latestAdherence =
    adherenceLogs.length > 0
      ? Number(adherenceLogs[adherenceLogs.length - 1].adherence)
      : null;
  const latestBp = bpLogs.length > 0 ? bpLogs[bpLogs.length - 1] : null;
  const prevBp = bpLogs.length > 1 ? bpLogs[bpLogs.length - 2] : null;
  const bpDelta =
    latestBp && prevBp ? Number(latestBp.systolic) - Number(prevBp.systolic) : null;
  const latestGlucose =
    glucoseLogs.length > 0 ? Number(glucoseLogs[glucoseLogs.length - 1].glucose) : null;
  const recentSos = sosEvents.filter((s) => isWithinDays(s?.created_at, 7));

  const timelineItems: EventRailItem[] = [
    ...sosEvents.slice(0, 4).map((s: any) => ({
      id: `sos-${s.id}`,
      title: "SOS raised",
      timestamp: formatDateTime(s.created_at),
      tone: "sos" as const,
    })),
  ];

  const elevatedBp = [...recentLogs]
    .reverse()
    .find((l) => Number(l?.systolic) >= 140 || Number(l?.diastolic) >= 90);
  if (elevatedBp) {
    timelineItems.push({
      id: `bp-${elevatedBp.date}`,
      title: "BP above target",
      timestamp: formatShortDate(elevatedBp.date),
      detail: `${elevatedBp.systolic}/${elevatedBp.diastolic} mmHg logged at check-in.`,
      tone: "warn",
    });
  }

  const streak = computeConsecutiveStreak(logs);
  if (streak.count >= 2) {
    timelineItems.push({
      id: "checkin-streak",
      title: "Check-in streak",
      timestamp: streak.range,
      detail: `${streak.count} consecutive daily logs.`,
      tone: "good",
    });
  }

  const activeMetricConfig =
    nutritionMetric === "calories"
      ? {
          title: "Calories this week",
          unit: "kcal",
          limit: conditionLimits.calories,
          limitLabel: conditionLimits.calories
            ? `Limit ${conditionLimits.calories.toLocaleString()} kcal/day`
            : undefined,
        }
      : nutritionMetric === "sugar"
        ? {
            title: "Sugar this week",
            unit: "g",
            limit: undefined,
            limitLabel: undefined,
          }
        : {
            title: "Sodium this week",
            unit: "mg",
            limit: conditionLimits.sodium,
            limitLabel: conditionLimits.sodium
              ? `Limit ${conditionLimits.sodium.toLocaleString()} mg/day`
              : undefined,
          };

  const windowItems: JellyRadioItem[] = [
    { value: "7", label: "7D", testId: "doc-window-7" },
    { value: "14", label: "14D", testId: "doc-window-14" },
    { value: "30", label: "30D", testId: "doc-window-30" },
  ];

  return (
    <div className="doc-page relative">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
      {inRouter ? (
        <Link to="/doctor/dashboard" className="doc-back-link">
          <ArrowIcon direction="left" size={15} /> Back to patients
        </Link>
      ) : (
        <a href="/doctor/dashboard" className="doc-back-link">
          <ArrowIcon direction="left" size={15} /> Back to patients
        </a>
      )}

      {actionFeedback && (
        <div
          className={`nx-inline-feedback ${actionFeedback.kind === "error" ? "is-error" : "is-success"} !mb-0`}
          role={actionFeedback.kind === "error" ? "alert" : "status"}
          data-testid="patient-detail-feedback"
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setActionFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <AnimatedContent direction="vertical" distance={8} duration={0.2}>
        <section className="doc-surface doc-detail-hero" aria-label="Patient summary">
          <AdherenceRing
            name={patient.name}
            percent={latestAdherence}
            size="lg"
            target={85}
            sos={recentSos.length > 0}
          />

          <div className="doc-detail-identity">
            <BlurText
              as="h1"
              text={patient.name}
              className="font-['Fraunces','Crimson_Pro',Georgia,serif]"
            />
          <div className="doc-detail-pills">
            {patient.age != null && <Pill tone="neutral">{patient.age} yrs</Pill>}
            {conditions.map((c) => (
              <Pill key={c} tone={getConditionTone(c)}>
                {c.replace(/_/g, " ")}
              </Pill>
            ))}
            {allergies.length > 0 && (
              <Pill tone="sos">Allergy: {allergies.map(formatTagLabel).join(", ")}</Pill>
            )}
            {dietaryTags.map((tag) => (
              <Pill key={tag} tone="mint">
                {formatTagLabel(tag)}
              </Pill>
            ))}
          </div>
        </div>

          <div className="doc-detail-actions">
            <ClickSpark>
              <button
                type="button"
                className="doc-btn-outline"
                disabled={exportingCsv}
                onClick={() => void exportPatientCsv()}
              >
                <DownloadIcon size={15} />
                {exportingCsv ? "Exporting…" : "Export CSV"}
              </button>
            </ClickSpark>
            <ClickSpark>
              <button
                type="button"
                className="doc-btn-primary"
                disabled={downloadingRecordId !== null || records.length === 0}
                onClick={() => void downloadAllRecords()}
              >
                <DownloadIcon size={15} />
                Download records
              </button>
            </ClickSpark>
          </div>
        </section>
      </AnimatedContent>

      <div className="doc-detail-grid">
        <div className="doc-detail-main">
          <div className="doc-bio-toolbar">
            <span className="doc-live-chip">
              <i aria-hidden="true" /> Live patient vitals · {recentLogs.length} {recentLogs.length === 1 ? "log" : "logs"}
            </span>
            <JellyRadio
              items={windowItems}
              value={String(biometricWindow)}
              onChange={(val) => setBiometricWindow(Number(val) as 7 | 14 | 30)}
              chipColor="var(--doc-surface-subtle)"
              activeColor="var(--nx-accent-fill)"
              textColor="var(--doc-muted)"
              activeTextColor="var(--nx-on-accent)"
              size="sm"
              gap={4}
              radius={8}
              ariaLabel="Biometric window"
            />
          </div>

          <div className="doc-biometric-grid">
            <article className="doc-surface doc-bio-card">
              <div className="doc-bio-head">
                <span className="doc-bio-label">Adherence</span>
                {adherenceDelta !== null && (
                  <Pill tone={adherenceDelta < 0 ? "sos" : "mint"}>
                    {adherenceDelta >= 0 ? `▲ +${adherenceDelta}%` : `▼ ${adherenceDelta}%`} vs last week
                  </Pill>
                )}
              </div>
              <div className="doc-bio-val-row">
                <strong className="doc-bio-value">
                  {latestAdherence !== null ? Math.round(latestAdherence) : "—"}
                </strong>
                {latestAdherence !== null && <span className="doc-bio-unit">%</span>}
              </div>
              <AreaChart
                points={adherencePoints}
                color={latestAdherence !== null && latestAdherence < 85 ? "var(--nx-warning)" : "var(--nx-accent)"}
                normalRange={[85, 100]}
                ariaLabel="Adherence trend over recent days"
              />
            </article>

            <article className="doc-surface doc-bio-card">
              <div className="doc-bio-head">
                <span className="doc-bio-label">Blood pressure</span>
                {latestBp &&
                  (bpDelta !== null && bpDelta !== 0 ? (
                    <Pill tone={bpDelta > 0 || Number(latestBp.systolic) >= 140 ? "amber" : "mint"}>
                      {bpDelta > 0 ? `▲ +${bpDelta}` : `▼ ${bpDelta}`} systolic
                    </Pill>
                  ) : (
                    <Pill tone={Number(latestBp.systolic) <= 130 ? "mint" : "amber"} dot>
                      {Number(latestBp.systolic) <= 130 ? "In range" : "Elevated"}
                    </Pill>
                  ))}
              </div>
              <div className="doc-bio-val-row">
                <strong className="doc-bio-value">
                  {latestBp ? `${latestBp.systolic}/${latestBp.diastolic}` : "—"}
                </strong>
                {latestBp && <span className="doc-bio-unit"> mmHg</span>}
              </div>
              <AreaChart
                points={bpPoints}
                color="var(--nx-sos)"
                normalRange={[95, 129]}
                ariaLabel="Systolic blood pressure trend"
              />
            </article>

            <article className="doc-surface doc-bio-card">
              <div className="doc-bio-head">
                <span className="doc-bio-label">Glucose</span>
                {latestGlucose !== null && (
                  <Pill tone={latestGlucose <= 140 && latestGlucose >= 70 ? "mint" : "amber"} dot>
                    {latestGlucose <= 140 && latestGlucose >= 70 ? "In range" : "Out of range"}
                  </Pill>
                )}
              </div>
              <div className="doc-bio-val-row">
                <strong className="doc-bio-value">
                  {latestGlucose !== null ? Math.round(latestGlucose) : "—"}
                </strong>
                {latestGlucose !== null && <span className="doc-bio-unit"> mg/dL</span>}
              </div>
              <AreaChart
                points={glucosePoints}
                color="var(--nx-info)"
                normalRange={[70, 140]}
                ariaLabel="Blood glucose trend"
              />
            </article>
          </div>

          <StackedBarChart
            title={activeMetricConfig.title}
            subtitle="Daily intake from the 7-day meal log"
            days={stackedDays}
            limit={activeMetricConfig.limit}
            limitLabel={activeMetricConfig.limitLabel}
            unit={activeMetricConfig.unit}
            metrics={[
              { key: "calories", label: "Calories" },
              { key: "sugar", label: "Sugar" },
              { key: "sodium", label: "Sodium" },
            ]}
            activeMetric={nutritionMetric}
            onMetricChange={(key) => setNutritionMetric(key as NutritionMetric)}
            emptyText="No 7-day meal plan entries recorded yet."
          />
        </div>

        <aside className="doc-detail-rail" aria-label="SOS alerts and health records">
          <section className="doc-card">
            <div className="doc-card-title-row">
              <h2>SOS timeline</h2>
              {recentSos.length > 0 && (
                <Pill tone="sos" dot>
                  <AlertIcon size={12} /> {recentSos.length}
                </Pill>
              )}
            </div>

            {timelineItems.length > 0 ? (
              <EventRail items={timelineItems} />
            ) : (
              <p className="doc-rail-empty">
                <ShieldIcon size={15} /> No SOS events in the last 7 days
              </p>
            )}
          </section>

          <section className="doc-card">
            <div className="doc-card-title-row">
              <h2>Health records</h2>
              <Pill tone="neutral">{records.length}</Pill>
            </div>

            {records.length > 0 ? (
              <ul className="doc-doc-list">
                {records.map((r: any) => (
                  <DocumentRow
                    key={r.id}
                    name={r.name}
                    meta={`${r.category}${r.created_at ? ` · ${r.created_at.slice(0, 10)}` : ""}`}
                    downloading={downloadingRecordId === r.id}
                    onDownload={() => void downloadRecord(r)}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<FileIcon size={18} />}
                title="No uploaded health records yet"
                description="Records shared by the patient will appear here for download."
              />
            )}
          </section>
        </aside>
      </div>

      <p className="disclaimer">{DISCLAIMER}</p>
    </div>
  );
}
