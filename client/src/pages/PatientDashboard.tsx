import { useState } from "react";
import { Link } from "react-router-dom";
import {
  HeartPulse,
  Clock,
  Droplets,
  TrendingUp,
  CalendarCheck,
  Check,
  ArrowRight,
  Utensils,
  Plus,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { api } from "../api";
import { Stat } from "../components/Stat";
import { Card } from "../components/Card";
import { Badge } from "../components/Badge";
import { QuickLinks } from "../components/QuickLinks";
import { AdherenceOverview } from "../components/AdherenceOverview";
import {
  AnimatedContent,
  BlurText,
  ClickSpark,
  DotGridBackground,
} from "@/components/motion";

export function PatientDashboard({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );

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
      <div className="nx-patient-overview">
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.11} style={{ zIndex: 0 }} />
        <div
          className="space-y-4"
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
          <div className="stat-grid">
            {[0, 1, 2].map((i) => (
              <div className="nx-skeleton-panel" key={i}>
                <div className="nx-skeleton-block h-4 w-24" />
                <div className="nx-skeleton-block h-7 w-28" />
                <div className="nx-skeleton-block h-3 w-36" />
              </div>
            ))}
          </div>
          <div className="dashboard-grid">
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

  return (
    <div className="nx-patient-overview">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.11} style={{ zIndex: 0 }} />

      <div className="page-heading nx-editorial-header">
        <div>
          <div className="eyebrow">01 · DAILY OVERVIEW</div>
          <BlurText as="h1" text="A calm rhythm for today" />
          <p>Your meals, reminders, and hydration tracked in one place.</p>
        </div>
        <div className="today-pill">
          <span className="dot" aria-hidden="true" />
          <span>{remainingReminders === 0 && reminders.length > 0 ? "All tasks checked off" : `${remainingReminders} scheduled today`}</span>
        </div>
      </div>

      {feedback && (
        <div
          className={`nx-inline-feedback ${feedback.kind === "error" ? "is-error" : "is-success"}`}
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

      <div className="stat-grid">
        <Stat
          label="Your care plan"
          value="On track"
          note="A steady, healthy rhythm"
          icon={HeartPulse}
          tint="mint"
          to="/patient/diet"
        />
        <Stat
          label="Today's reminders"
          value={`${remainingReminders} to go`}
          note="You've got this"
          icon={Clock}
          tint="peach"
          to="/patient/reminders"
        />
        <Stat
          label="Daily hydration"
          value={`${data?.log?.water || "—"} ml`}
          note="A sip at a time"
          icon={Droplets}
          tint="blue"
          to="/patient/progress"
        />
      </div>

      <div className="dashboard-grid">
        <Card
          title="A little progress, every day"
          subtitle="Your recent care plan adherence"
          icon={TrendingUp}
        >
          <AdherenceOverview data={data} />
          <Link
            className="inline-link"
            to="/patient/progress"
            style={{ marginTop: 14 }}
          >
            View health trends & logs <ArrowRight size={15} />
          </Link>
        </Card>

        <Card
          title="Today's gentle schedule"
          subtitle="Take things one step at a time"
          icon={CalendarCheck}
        >
          {reminders.length > 0 ? (
            <div className="schedule">
              {reminders.slice(0, 4).map((r: any) => (
                <div
                  className={`schedule-item ${r.done ? "done" : ""}`}
                  key={r.id}
                >
                  <button
                    className="check-circle"
                    aria-label={
                      r.done
                        ? `Mark ${r.label} incomplete`
                        : `Mark ${r.label} complete`
                    }
                    aria-pressed={Boolean(r.done)}
                    onClick={() =>
                      submit(
                        `/patient/reminders/${r.id}`,
                        "PATCH",
                        { done: !r.done },
                        r.label
                      )
                    }
                  >
                    {r.done ? <Check size={15} /> : null}
                  </button>
                  <div>
                    <b>{r.label}</b>
                    <small>
                      {r.kind} · {r.time}
                    </small>
                  </div>
                  <span className="time-tag">{r.time}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state-card">
              <p>No reminders scheduled for today yet.</p>
              <ClickSpark>
                <Link
                  className="button small primary"
                  to="/patient/reminders"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Plus size={14} /> Add a reminder
                </Link>
              </ClickSpark>
            </div>
          )}
          <Link className="inline-link" to="/patient/reminders">
            See all reminders <ArrowRight size={15} />
          </Link>
        </Card>
      </div>

      <Card
        title="Thoughtfully planned for you"
        subtitle={
          meals.length > 0 && meals.every((m: any) => m.status === "VERIFIED")
            ? "Today's meals · Doctor reviewed"
            : "Today's meals · Review status shown below"
        }
        icon={Utensils}
      >
        {meals.length > 0 ? (
          <div className="meal-row">
            {meals.map((m: any) => (
              <Link
                to="/patient/diet"
                className="meal-card meal-card-link"
                key={m.id}
              >
                <span className="meal-time">{m.slot}</span>
                <b>{m.name}</b>
                <small>
                  {m.calories ?? "—"} kcal · {m.proteinG ?? "—"}g protein
                </small>
                <Badge status={m.status} />
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty-state-card">
            <p>No meals scheduled for today yet.</p>
            <ClickSpark>
              <Link
                className="button small primary"
                to="/patient/diet"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Utensils size={14} /> View 7-day diet plan
              </Link>
            </ClickSpark>
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <Link className="inline-link" to="/patient/diet">
            Explore and customize your diet plan <ArrowRight size={15} />
          </Link>
        </div>
      </Card>

      <AnimatedContent direction="vertical" distance={10} duration={0.25}>
        <QuickLinks />
      </AnimatedContent>
    </div>
  );
}
