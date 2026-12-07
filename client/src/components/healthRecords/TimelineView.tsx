import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  HeartPulse,
  QrCode,
  X,
} from "lucide-react";
import {
  CATEGORY_META,
  type HealthRecordInsights,
  type HealthRecordItem,
} from "./types";

function formatMonthHeading(isoDate: string): string {
  const dt = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(dt.getTime())) return "OTHER";
  return dt
    .toLocaleDateString("en-US", { month: "long", year: "numeric" })
    .toUpperCase();
}

function formatShortDayMonth(isoDate: string): string {
  const dt = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00` : isoDate);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function formatLabOneLineSummary(r: HealthRecordItem): string | null {
  if (r.category !== "lab_report" || !r.extractedValues || r.extractedValues.length === 0) {
    return null;
  }
  return r.extractedValues
    .slice(0, 3)
    .map((v) => `${v.name} ${v.value}${v.unit ? ` ${v.unit}` : ""}`)
    .join(" · ");
}

function formatEmergencyPlainText(s: HealthRecordInsights["emergencySummary"]): string {
  const lines = [
    `NUTRONICS EMERGENCY SUMMARY`,
    `Name: ${s.patientName}${s.age ? ` (${s.age} yrs)` : ""}`,
    `Blood group: ${s.bloodGroup}`,
    `Conditions: ${s.conditions.length > 0 ? s.conditions.join(", ") : "None listed"}`,
    `Allergies: ${s.allergies.length > 0 ? s.allergies.join(", ") : "None recorded"}`,
    `Medicines: ${s.medicines.length > 0 ? s.medicines.join(", ") : "None listed"}`,
    s.emergencyContact
      ? `Emergency contact: ${s.emergencyContact.name} (${s.emergencyContact.relationship}) ${s.emergencyContact.phone}`
      : `Emergency contact: Not set`,
  ];
  return lines.join("\n");
}

export function TimelineView({
  records,
  insights,
  insightsLoading,
  onOpenRecord,
  notify,
}: {
  records: HealthRecordItem[];
  insights: HealthRecordInsights | null;
  insightsLoading: boolean;
  onOpenRecord: (record: HealthRecordItem) => void;
  notify: (msg: string) => void;
}) {
  const [selectedMetricIdx, setSelectedMetricIdx] = useState(0);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const monthGroups = useMemo(() => {
    const sorted = [...records].sort((a, b) =>
      b.recordDate.localeCompare(a.recordDate) || b.id - a.id
    );
    const groups: Array<{ month: string; items: HealthRecordItem[] }> = [];
    for (const r of sorted) {
      const m = formatMonthHeading(r.recordDate);
      const last = groups[groups.length - 1];
      if (last && last.month === m) {
        last.items.push(r);
      } else {
        groups.push({ month: m, items: [r] });
      }
    }
    return groups;
  }, [records]);

  const trends = insights?.trends || [];
  const activeTrend = trends[selectedMetricIdx] || trends[0] || null;

  useEffect(() => {
    if (!qrOpen || !insights?.emergencySummary) return;
    let cancelled = false;
    const text = formatEmergencyPlainText(insights.emergencySummary);
    QRCode.toDataURL(text, {
      width: 220,
      margin: 2,
      color: { dark: "var(--nx-accent)", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qrOpen, insights?.emergencySummary]);

  const emergency = insights?.emergencySummary;
  const attention = insights?.needsAttention || [];

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-[1fr_340px] xl:grid-cols-[1fr_360px] gap-5 items-start"
      data-testid="timeline-view"
    >
      {/* Left: Chronological Month-Grouped Feed */}
      <div className="space-y-6 min-w-0">
        {monthGroups.length === 0 ? (
          <div className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-10 text-center text-xs text-[var(--nx-ink-muted)]">
            No records match the current filters.
          </div>
        ) : (
          monthGroups.map((group) => (
            <section key={group.month} className="space-y-2.5">
              <h3 className="text-[11px] font-bold tracking-wider uppercase text-slate-500 m-0 px-1">
                {group.month}
              </h3>
              <div className="space-y-2.5">
                {group.items.map((r) => {
                  const catMeta = CATEGORY_META[r.category] || CATEGORY_META.other;
                  const labSummary = formatLabOneLineSummary(r);
                  return (
                    <div
                      key={r.id}
                      className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 flex items-center gap-3.5 shadow-xs hover:border-[var(--nx-accent-border)] transition-colors"
                      data-testid={`timeline-card-${r.id}`}
                    >
                      <span
                        className="w-1.5 self-stretch rounded-full shrink-0"
                        style={{ backgroundColor: catMeta.barHex }}
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="font-bold text-sm text-[var(--nx-ink)] truncate">
                          {r.title}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatShortDayMonth(r.recordDate)} · {catMeta.label}
                          {r.doctorName ? ` · ${r.doctorName}` : ""}
                        </div>
                        {labSummary && (
                          <div
                            className="text-xs text-[var(--nx-accent)] font-medium truncate"
                            data-testid={`timeline-lab-summary-${r.id}`}
                          >
                            {labSummary}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenRecord(r)}
                        className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] text-xs font-semibold text-[var(--nx-ink)] shrink-0 transition-colors"
                        data-testid={`timeline-open-${r.id}`}
                      >
                        Open
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* Right: Insights Cards (Trends, Emergency Summary, Needs Attention) */}
      <aside className="space-y-4">
        {/* Trend Card */}
        <div
          className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 space-y-3 shadow-xs"
          data-testid="insights-trend-card"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0 flex items-center gap-1.5">
              <Activity size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
              {activeTrend ? `${activeTrend.metric} trend` : "Lab trends"}
            </h3>
            {trends.length > 1 && (
              <div className="flex items-center gap-1 flex-wrap">
                {trends.map((t, idx) => (
                  <button
                    key={t.metric}
                    type="button"
                    onClick={() => setSelectedMetricIdx(idx)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      idx === selectedMetricIdx
                        ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                        : "bg-white text-slate-600 border-slate-200"
                    }`}
                  >
                    {t.metric}
                  </button>
                ))}
              </div>
            )}
          </div>

          {insightsLoading ? (
            <p className="text-xs text-slate-500 m-0">Loading trend insights…</p>
          ) : activeTrend && activeTrend.points.length >= 2 ? (
            (() => {
              const pts = activeTrend.points.slice(-5);
              const maxVal = Math.max(...pts.map((p) => p.value), 1);
              const isLowerBetter = /hba1c|ldl|glucose|cholesterol|creatinine/i.test(
                activeTrend.metric
              );
              const barColors = [
                "var(--nx-surface-sunken)",
                "var(--nx-accent-soft)",
                "var(--nx-accent-border)",
                "var(--nx-accent-bright)",
                "var(--nx-accent)",
              ];

              return (
                <div className="space-y-2">
                  <div className="h-28 flex items-end gap-2 pt-2">
                    {pts.map((pt, idx) => {
                      const heightPct = Math.max(24, Math.round((pt.value / maxVal) * 100));
                      const color =
                        idx === pts.length - 1
                          ? "var(--nx-accent)"
                          : barColors[Math.min(idx, barColors.length - 2)];
                      return (
                        <div
                          key={`${pt.recordId}-${idx}`}
                          className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                        >
                          <span className="text-[10px] font-bold text-[var(--nx-ink)] tabular-nums">
                            {pt.value}
                            {pt.unit ? pt.unit : ""}
                          </span>
                          <div
                            className="w-full rounded-lg transition-all"
                            style={{ height: `${heightPct}%`, backgroundColor: color }}
                            title={`${pt.title}: ${pt.value} ${pt.unit} (${pt.date})`}
                          />
                          <span className="text-[10px] text-slate-400">
                            {formatShortDayMonth(pt.date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-500 m-0">
                    Last {pts.length} tests{isLowerBetter ? ", lower is better" : ""}
                  </p>
                </div>
              );
            })()
          ) : (
            <p className="text-xs text-slate-500 m-0">
              Upload 2 or more lab reports with repeated measurements (such as HbA1c) to track trends over time.
            </p>
          )}
        </div>

        {/* Emergency Summary Card */}
        <div
          className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 space-y-3 shadow-xs"
          data-testid="insights-emergency-card"
        >
          <div className="flex items-center gap-2">
            <HeartPulse size={16} className="text-[var(--nx-accent)]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0">Emergency summary</h3>
          </div>
          {emergency ? (
            <div className="text-xs text-slate-600 space-y-1.5">
              <div>
                <span className="font-semibold text-slate-700">Blood group:</span>{" "}
                {emergency.bloodGroup}
              </div>
              <div>
                <span className="font-semibold text-slate-700">Allergies:</span>{" "}
                {emergency.allergies.length > 0
                  ? emergency.allergies.join(", ")
                  : "None recorded"}
              </div>
              <div>
                <span className="font-semibold text-slate-700">Conditions:</span>{" "}
                {emergency.conditions.length > 0
                  ? emergency.conditions.join(", ")
                  : "None listed"}
              </div>
              <div>
                <span className="font-semibold text-slate-700">Medicines:</span>{" "}
                {emergency.medicines.length > 0
                  ? emergency.medicines.slice(0, 3).join(", ")
                  : "None listed"}
              </div>
              <div>
                <span className="font-semibold text-slate-700">Emergency contact:</span>{" "}
                {emergency.emergencyContact
                  ? `${emergency.emergencyContact.name} (${emergency.emergencyContact.phone})`
                  : "Not set"}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 m-0">
              Blood group, allergies, conditions, medicines, emergency contact, shareable via QR.
            </p>
          )}
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            disabled={!emergency}
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] text-xs font-semibold text-[var(--nx-ink)] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            data-testid="share-emergency-summary-button"
          >
            <QrCode size={14} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Share summary
          </button>
        </div>

        {/* Needs Attention Card */}
        <div
          className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 space-y-2.5 shadow-xs"
          data-testid="insights-attention-card"
        >
          <h3 className="text-sm font-bold text-[var(--nx-ink)] m-0 flex items-center gap-1.5">
            {attention.length > 0 ? (
              <AlertTriangle size={15} className="text-amber-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
            )}
            Needs attention
          </h3>
          {attention.length > 0 ? (
            <ul className="space-y-2 m-0 p-0 list-none">
              {attention.map((item) => (
                <li key={item.id} className="text-xs text-slate-600 leading-relaxed">
                  <strong className="text-slate-800 block">{item.title}</strong>
                  {item.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500 m-0">
              No routine tests appear overdue right now.
            </p>
          )}
        </div>
      </aside>

      {/* Emergency Summary QR Modal */}
      {qrOpen && emergency && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Emergency summary QR code"
          data-testid="emergency-qr-modal"
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--nx-ink)] m-0">
                Emergency health summary
              </h3>
              <button
                type="button"
                aria-label="Close emergency summary"
                onClick={() => setQrOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col items-center justify-center bg-[var(--nx-surface-subtle)] border border-slate-200 rounded-xl p-4">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Emergency summary QR code"
                  className="w-48 h-48 rounded-lg"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-500">
                  Generating QR code…
                </div>
              )}
              <p className="text-[11px] text-slate-500 text-center mt-2 mb-0">
                Scan with any camera to read blood group, allergies, conditions, medicines, and emergency contact.
              </p>
            </div>

            <pre className="text-[11px] bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-700 whitespace-pre-wrap m-0 font-sans">
              {formatEmergencyPlainText(emergency)}
            </pre>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard?.writeText(
                    formatEmergencyPlainText(emergency)
                  );
                  notify("Emergency summary copied");
                } catch {
                  notify("Could not copy summary");
                }
              }}
              className="w-full min-h-[44px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <Copy size={14} aria-hidden="true" />
              Copy summary text
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
