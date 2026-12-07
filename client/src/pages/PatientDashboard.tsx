import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck,
  Check,
  Clock,
  Droplets,
  FileText,
  HeartPulse,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Utensils,
} from "lucide-react";
import { api } from "../api";
import { Badge } from "../components/Badge";
import { AdherenceOverview } from "../components/AdherenceOverview";
import {
  AnimatedContent,
  AnimatedList,
  BlurText,
  ClickSpark,
  CountUp,
  DotGridBackground,
  MagicBento,
  SpringCheck,
} from "@/components/motion";

const QUICK_ACTIONS = [
  { url: "/patient/diet", icon: Utensils, label: "Your diet plan", code: "01" },
  { url: "/patient/reminders", icon: Clock, label: "Set a reminder", code: "02" },
  { url: "/patient/records", icon: FileText, label: "Health records", code: "03" },
  { url: "/patient/assistant", icon: Sparkles, label: "Ask Nutronics", code: "04" },
];

export function PatientDashboard({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const navigate = useNavigate();
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const submit = async (path: string, method = "POST", body: any = {}, label?: string) => {
    try {
      await api(path, { method, body: JSON.stringify(body) });
      const msg = label ? `${label} updated` : "Saved successfully";
      setFeedback({ kind: "success", text: msg });
      notify("Saved successfully");
      refresh();
    } catch (e) {
      const msg = (e as Error).message || "Unable to save change right now.";
      setFeedback({ kind: "error", text: msg });
      notify(msg);
    }
  };

  if (!data) {
    return (
      <div className="nx-patient-overview relative">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.11} style={{ zIndex: 0 }} />
        <div
          className="space-y-4 relative z-10"
          role="status"
          aria-live="polite"
          data-testid="patient-home-skeleton"
        >
          <span className="sr-only">Loading your overview…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-4 w-32" />
            <div className="nx-skeleton-block h-9 w-72 max-w-full" />
            <div className="nx-skeleton-block h-4 w-64 max-w-full" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div className="nx-skeleton-panel" key={i}>
                <div className="nx-skeleton-block h-4 w-24" />
                <div className="nx-skeleton-block h-7 w-28" />
                <div className="nx-skeleton-block h-3 w-36" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="nx-skeleton-panel min-h-[220px]">
              <div className="nx-skeleton-block h-5 w-48" />
              <div className="nx-skeleton-block h-36 w-full" />
            </div>
            <div className="nx-skeleton-panel min-h-[220px]">
              <div className="nx-skeleton-block h-5 w-44" />
              <div className="nx-skeleton-block h-12 w-full" />
              <div className="nx-skeleton-block h-12 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const reminders = data?.reminders || [];
  const meals = data?.meals || [];
  const remainingReminders = reminders.filter((r: any) => !r.done).length;
  const waterMl = Number(data?.log?.water);
  const hasNumericWater = Number.isFinite(waterMl) && waterMl > 0;
  const allDone = remainingReminders === 0 && reminders.length > 0;
  const visibleReminders = reminders.slice(0, 4);

  return (
    <div className="nx-patient-overview relative space-y-6">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.11} style={{ zIndex: 0 }} />

      {/* Editorial Header */}
      <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2">
        <div>
          <div className="nx-patient-eyebrow mb-1.5">01 · DAILY OVERVIEW</div>
          <h1
            className="nx-patient-serif text-3xl sm:text-4xl font-semibold tracking-tight"
            style={{ color: "var(--nx-ink)" }}
          >
            <BlurText as="span" text="A calm rhythm for today" />
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--nx-ink-muted)" }}>
            Your meals, reminders, and hydration tracked in one place.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold shrink-0 self-start sm:self-auto"
          style={{
            backgroundColor: allDone ? "rgba(16, 185, 129, 0.12)" : "var(--nx-wine-tint)",
            borderColor: allDone ? "rgba(16, 185, 129, 0.32)" : "var(--nx-border)",
            color: allDone ? "var(--nx-emerald)" : "var(--nx-ink)",
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: allDone ? "var(--nx-emerald)" : "var(--nx-coral)" }}
            aria-hidden="true"
          />
          <span>{allDone ? "All tasks checked off" : `${remainingReminders} scheduled today`}</span>
        </div>
      </div>

      {/* Inline Feedback */}
      {feedback && (
        <div
          className={`nx-inline-feedback relative z-10 ${feedback.kind === "error" ? "is-error" : "is-success"}`}
          role={feedback.kind === "error" ? "alert" : "status"}
          data-testid="patient-home-feedback"
        >
          <span className="inline-flex items-center gap-2">
            {feedback.kind === "error" ? (
              <AlertCircle size={16} aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </span>
          <div className="flex items-center gap-2">
            {feedback.kind === "error" && (
              <button
                type="button"
                className="button outline small"
                onClick={() => {
                  setFeedback(null);
                  refresh();
                }}
              >
                <RefreshCw size={13} aria-hidden="true" /> Refresh
              </button>
            )}
            <button
              type="button"
              className="button subtle small"
              onClick={() => setFeedback(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 3 Stat MagicBento Cards */}
      <div className="relative z-10">
        <MagicBento
          columns={3}
          rowHeight={130}
          gap={16}
          radius={18}
          enableBorderGlow
          enableSpotlight
          spotlightRadius={280}
          clickEffect
          textAutoHide={false}
          items={[
            {
              id: "stat-plan",
              title: "Your care plan",
              onClick: () => navigate("/patient/diet"),
              content: (
                <div className="flex items-start justify-between gap-3 h-full">
                  <div>
                    <div className="nx-patient-eyebrow mb-2">YOUR CARE PLAN</div>
                    <div className="nx-patient-serif text-2xl font-semibold" style={{ color: "var(--nx-ink)" }}>
                      On track
                    </div>
                    <p className="text-xs mt-1" style={{ color: "var(--nx-ink-muted)" }}>
                      A steady, healthy rhythm
                    </p>
                  </div>
                  <span
                    className="w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: "rgba(16, 185, 129, 0.14)", color: "var(--nx-emerald)" }}
                  >
                    <HeartPulse size={19} aria-hidden="true" />
                  </span>
                </div>
              ),
            },
            {
              id: "stat-reminders",
              title: "Today's reminders",
              onClick: () => navigate("/patient/reminders"),
              content: (
                <div className="flex items-start justify-between gap-3 h-full">
                  <div>
                    <div className="nx-patient-eyebrow mb-2">TODAY&apos;S REMINDERS</div>
                    <div
                      className="nx-patient-serif text-2xl font-semibold tabular-nums"
                      style={{ color: "var(--nx-ink)" }}
                    >
                      <CountUp to={remainingReminders} /> to go
                    </div>
                    <p className="text-xs mt-1" style={{ color: "var(--nx-ink-muted)" }}>
                      You&apos;ve got this
                    </p>
                  </div>
                  <span
                    className="w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: "var(--nx-accent-soft)", color: "var(--nx-pink)" }}
                  >
                    <Clock size={19} aria-hidden="true" />
                  </span>
                </div>
              ),
            },
            {
              id: "stat-hydration",
              title: "Daily hydration",
              onClick: () => navigate("/patient/progress"),
              content: (
                <div className="flex items-start justify-between gap-3 h-full">
                  <div>
                    <div className="nx-patient-eyebrow mb-2">DAILY HYDRATION</div>
                    <div
                      className="nx-patient-serif text-2xl font-semibold tabular-nums"
                      style={{ color: "var(--nx-ink)" }}
                    >
                      {hasNumericWater ? <CountUp to={waterMl} suffix=" ml" /> : "— ml"}
                    </div>
                    <p className="text-xs mt-1" style={{ color: "var(--nx-ink-muted)" }}>
                      A sip at a time
                    </p>
                  </div>
                  <span
                    className="w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0"
                    style={{ backgroundColor: "rgba(56, 189, 248, 0.14)", color: "var(--nx-blue)" }}
                  >
                    <Droplets size={19} aria-hidden="true" />
                  </span>
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* 2-Column Middle: Adherence + Gentle Schedule (AnimatedList) */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="nx-patient-card p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="nx-patient-serif text-xl font-semibold" style={{ color: "var(--nx-ink)" }}>
                  A little progress, every day
                </h2>
                <p className="text-xs" style={{ color: "var(--nx-ink-muted)" }}>
                  Your recent care plan adherence
                </p>
              </div>
              <span
                className="w-9 h-9 rounded-xl inline-flex items-center justify-center"
                style={{ backgroundColor: "var(--nx-accent-soft)", color: "var(--nx-pink)" }}
              >
                <TrendingUp size={18} aria-hidden="true" />
              </span>
            </div>
            <AdherenceOverview data={data} />
          </div>
          <Link
            className="inline-flex items-center gap-1.5 text-xs font-semibold mt-4 hover:underline"
            style={{ color: "var(--nx-pink)" }}
            to="/patient/progress"
          >
            <span>View health trends &amp; logs</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </section>

        <section className="nx-patient-card p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="nx-patient-serif text-xl font-semibold" style={{ color: "var(--nx-ink)" }}>
                  Today&apos;s gentle schedule
                </h2>
                <p className="text-xs" style={{ color: "var(--nx-ink-muted)" }}>
                  Take things one step at a time
                </p>
              </div>
              <span
                className="w-9 h-9 rounded-xl inline-flex items-center justify-center"
                style={{ backgroundColor: "var(--nx-accent-soft)", color: "var(--nx-pink)" }}
              >
                <CalendarCheck size={18} aria-hidden="true" />
              </span>
            </div>

            {visibleReminders.length > 0 ? (
              <AnimatedList
                animation="pop"
                stagger={0.05}
                showGradients={false}
                displayScrollbar={false}
                frame={false}
                selectOnHover
                enableArrowNavigation={false}
                accentColor="#D75D68"
                radius={14}
                gap={8}
                width="100%"
                maxHeight={360}
                items={visibleReminders.map((r: any) => ({
                  id: r.id,
                  title: r.label,
                  description: `${r.kind} · ${r.time}`,
                  meta: r.time,
                }))}
                renderItem={(_, index) => {
                  const r = visibleReminders[index];
                  if (!r) return null;
                  return (
                    <div className="flex items-center justify-between gap-3 w-full min-w-0">
                      <div className="min-w-0 flex-1">
                        <SpringCheck
                          label={<span className="block truncate">{r.label}</span>}
                          checked={Boolean(r.done)}
                          onChange={() => {
                            void submit(`/patient/reminders/${r.id}`, "PATCH", { done: !r.done }, r.label);
                          }}
                          color="var(--nx-ink)"
                          fillColor="var(--nx-emerald)"
                          checkColor="#FFFFFF"
                          boxSize={24}
                          boxRadius={8}
                          fontSize={14}
                          bounce={0.22}
                          strikeLag={0.12}
                          doneOpacity={0.55}
                          strike="left"
                          ariaLabel={r.done ? `Mark ${r.label} incomplete` : `Mark ${r.label} complete`}
                          className="w-full"
                        />
                        <small
                          className="text-xs block truncate pl-[34px] -mt-2"
                          style={{ color: "var(--nx-ink-muted)" }}
                        >
                          {r.kind} · {r.time}
                        </small>
                      </div>
                      <span
                        className="nx-patient-mono text-xs px-2.5 py-1 rounded-full border shrink-0"
                        style={{
                          borderColor: "var(--nx-border)",
                          backgroundColor: "var(--nx-surface)",
                          color: "var(--nx-ink-muted)",
                        }}
                      >
                        {r.time}
                      </span>
                    </div>
                  );
                }}
              />
            ) : (
              <div className="empty-state-card">
                <p>No reminders scheduled for today yet.</p>
                <ClickSpark>
                  <Link
                    className="button small primary inline-flex items-center gap-1.5"
                    to="/patient/reminders"
                  >
                    <Plus size={14} aria-hidden="true" /> Add a reminder
                  </Link>
                </ClickSpark>
              </div>
            )}
          </div>

          <Link
            className="inline-flex items-center gap-1.5 text-xs font-semibold mt-4 hover:underline"
            style={{ color: "var(--nx-pink)" }}
            to="/patient/reminders"
          >
            <span>See all reminders</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </section>
      </div>

      {/* Thoughtfully Planned Meals (MagicBento) */}
      <section className="relative z-10 nx-patient-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="nx-patient-serif text-xl font-semibold" style={{ color: "var(--nx-ink)" }}>
              Thoughtfully planned for you
            </h2>
            <p className="text-xs" style={{ color: "var(--nx-ink-muted)" }}>
              {meals.length > 0 && meals.every((m: any) => m.status === "VERIFIED")
                ? "Today's meals · Doctor reviewed"
                : "Today's meals · Review status shown below"}
            </p>
          </div>
          <span
            className="w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0"
            style={{ backgroundColor: "var(--nx-accent-soft)", color: "var(--nx-pink)" }}
          >
            <Utensils size={18} aria-hidden="true" />
          </span>
        </div>

        {meals.length > 0 ? (
          <MagicBento
            columns={3}
            rowHeight={142}
            gap={14}
            radius={16}
            enableBorderGlow
            enableSpotlight
            spotlightRadius={260}
            clickEffect
            textAutoHide={false}
            items={meals.map((m: any) => ({
              id: m.id,
              title: m.name,
              onClick: () => navigate("/patient/diet"),
              content: (
                <div className="flex flex-col justify-between gap-3 h-full">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="nx-patient-eyebrow">{m.slot}</span>
                      <Badge status={m.status} />
                    </div>
                    <b className="nx-patient-serif text-lg font-semibold block" style={{ color: "var(--nx-ink)" }}>
                      {m.name}
                    </b>
                  </div>
                  <div
                    className="flex items-center justify-between text-xs pt-2 border-t"
                    style={{ borderColor: "var(--nx-border)", color: "var(--nx-ink-muted)" }}
                  >
                    <span className="nx-patient-mono">
                      {m.calories ?? "—"} kcal · {m.proteinG ?? "—"}g protein
                    </span>
                    <ArrowRight size={14} className="opacity-60" aria-hidden="true" />
                  </div>
                </div>
              ),
            }))}
          />
        ) : (
          <div className="empty-state-card">
            <p>No meals scheduled for today yet.</p>
            <ClickSpark>
              <Link
                className="button small primary inline-flex items-center gap-1.5"
                to="/patient/diet"
              >
                <Utensils size={14} aria-hidden="true" /> View 7-day diet plan
              </Link>
            </ClickSpark>
          </div>
        )}

        <div className="mt-4">
          <Link
            className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
            style={{ color: "var(--nx-pink)" }}
            to="/patient/diet"
          >
            <span>Explore and customize your diet plan</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 4 Numbered Quick-Action MagicBento Tiles */}
      <AnimatedContent direction="vertical" distance={10} duration={0.25}>
        <div className="relative z-10">
          <MagicBento
            columns={4}
            rowHeight={92}
            gap={14}
            radius={16}
            enableBorderGlow
            enableSpotlight
            spotlightRadius={240}
            clickEffect
            textAutoHide={false}
            items={QUICK_ACTIONS.map((x) => {
              const Icon = x.icon;
              return {
                id: x.url,
                title: x.label,
                onClick: () => navigate(x.url),
                content: (
                  <div className="flex items-center justify-between gap-3 h-full">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: "var(--nx-accent-soft)", color: "var(--nx-pink)" }}
                      >
                        <Icon size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <small className="nx-patient-mono text-[11px] block" style={{ color: "var(--nx-pink)" }}>
                          {x.code}
                        </small>
                        <span className="text-sm font-semibold block truncate" style={{ color: "var(--nx-ink)" }}>
                          {x.label}
                        </span>
                      </div>
                    </div>
                    <ArrowRight
                      size={15}
                      className="shrink-0 opacity-60"
                      style={{ color: "var(--nx-ink-muted)" }}
                      aria-hidden="true"
                    />
                  </div>
                ),
              };
            })}
          />
        </div>
      </AnimatedContent>
    </div>
  );
}
