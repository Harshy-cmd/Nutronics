import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Check,
  Clock,
  Droplets,
  Info,
  MoreHorizontal,
  Pencil,
  Pill,
  Plus,
  RefreshCw,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import { api } from "../api";
import { DISCLAIMER } from "../constants";
import { AnimatedContent, BlurText, ClickSpark, MagicBento } from "@/components/motion";

export type ReminderKind = "Medicine" | "Water" | "Meal";
export type ReminderFrequency = "Daily" | "Weekdays" | "As needed";

export interface ReminderItem {
  id: number;
  label: string;
  kind: ReminderKind;
  time: string;
  done: number | boolean;
  done_at?: string | null;
  snoozed_until?: string | null;
  frequency?: string | null;
}

export interface WeeklyReminderDay {
  date: string;
  dayInitial: string;
  isToday: boolean;
  isFuture: boolean;
  status: "all_done" | "partial" | "none" | "future";
  completed: number;
  total: number;
}

function formatLongDate(now: Date): string {
  return now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function formatHHMM(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function parseTodayTime(timeStr: string, now: Date): Date {
  const [hh, mm] = (timeStr || "09:00").split(":").map((x) => Number(x));
  const target = new Date(now);
  target.setHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);
  return target;
}

function getEffectiveTargetDate(r: ReminderItem, now: Date): Date {
  if (r.snoozed_until) {
    const snoozed = new Date(r.snoozed_until);
    if (!Number.isNaN(snoozed.getTime()) && snoozed.getTime() > now.getTime()) {
      return snoozed;
    }
  }
  return parseTodayTime(r.time, now);
}

type ReminderState = {
  bucket: "done" | "missed" | "togo";
  badgeLabel: string | null;
  badgeTone: "done" | "missed" | "due" | "upcoming";
  heroEyebrow: string;
  minutesDelta: number;
};

function evaluateReminderState(r: ReminderItem, now: Date): ReminderState {
  if (r.done) {
    const hhmm = formatHHMM(r.done_at);
    return {
      bucket: "done",
      badgeLabel: hhmm ? `Done ${hhmm}` : "Done",
      badgeTone: "done",
      heroEyebrow: "COMPLETED",
      minutesDelta: 0,
    };
  }

  const target = getEffectiveTargetDate(r, now);
  const diffMin = Math.round((target.getTime() - now.getTime()) / 60000);
  const isSnoozedFuture = Boolean(
    r.snoozed_until &&
      !Number.isNaN(new Date(r.snoozed_until).getTime()) &&
      new Date(r.snoozed_until).getTime() > now.getTime()
  );

  if (isSnoozedFuture) {
    return {
      bucket: "togo",
      badgeLabel: `Snoozed · ${diffMin}m`,
      badgeTone: "due",
      heroEyebrow: `SNOOZED · IN ${Math.max(1, diffMin)} MIN`,
      minutesDelta: diffMin,
    };
  }

  if (diffMin < 0) {
    return {
      bucket: "missed",
      badgeLabel: "Missed",
      badgeTone: "missed",
      heroEyebrow: `OVERDUE · ${r.time}`,
      minutesDelta: diffMin,
    };
  }

  if (diffMin === 0) {
    return {
      bucket: "togo",
      badgeLabel: "Due now",
      badgeTone: "due",
      heroEyebrow: "UP NEXT · DUE NOW",
      minutesDelta: 0,
    };
  }

  if (diffMin <= 60) {
    return {
      bucket: "togo",
      badgeLabel: `Due in ${diffMin} min`,
      badgeTone: "due",
      heroEyebrow: `UP NEXT · IN ${diffMin} MIN`,
      minutesDelta: diffMin,
    };
  }

  return {
    bucket: "togo",
    badgeLabel: null,
    badgeTone: "upcoming",
    heroEyebrow: `UP NEXT · ${r.time}`,
    minutesDelta: diffMin,
  };
}

function KindIcon({ kind, size = 18 }: { kind: string; size?: number }) {
  if (kind === "Water") return <Droplets size={size} aria-hidden="true" />;
  if (kind === "Meal") return <Utensils size={size} aria-hidden="true" />;
  return <Pill size={size} aria-hidden="true" />;
}

export function Reminders({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [filter, setFilter] = useState<"ALL" | ReminderKind>("ALL");
  const [reminders, setReminders] = useState<ReminderItem[]>(
    Array.isArray(data?.reminders) ? data.reminders : []
  );
  const [weekly, setWeekly] = useState<WeeklyReminderDay[]>(
    Array.isArray(data?.weeklyCompletion) ? data.weeklyCompletion : []
  );
  const [loading, setLoading] = useState(!Array.isArray(data?.reminders));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );

  // Modal state (Add / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<ReminderKind>("Medicine");
  const [time, setTime] = useState("09:00");
  const [frequency, setFrequency] = useState<ReminderFrequency>("Daily");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (Array.isArray(data?.reminders)) {
      setReminders(data.reminders);
      setLoading(false);
    }
    if (Array.isArray(data?.weeklyCompletion)) {
      setWeekly(data.weeklyCompletion);
    }
  }, [data]);

  // Fetch enriched reminders payload (including weeklyCompletion) on mount if data lacks weeklyCompletion
  useEffect(() => {
    if (Array.isArray(data?.weeklyCompletion)) return;
    let active = true;
    api("/patient/reminders")
      .then((res) => {
        if (!active) return;
        setLoadError(null);
        if (Array.isArray(res?.reminders)) setReminders(res.reminders);
        if (Array.isArray(res?.weeklyCompletion)) setWeekly(res.weeklyCompletion);
      })
      .catch((err) => {
        if (!active) return;
        if (!Array.isArray(data?.reminders)) {
          setLoadError((err as Error)?.message || "Unable to load your reminders right now.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [data?.weeklyCompletion, data?.reminders]);

  // Modal focus trap + Esc close
  useEffect(() => {
    if (!modalOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => titleInputRef.current?.focus(), 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        setModalOpen(false);
        return;
      }
      if (e.key === "Tab" && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [modalOpen, saving]);

  // Close overflow action menu on Esc or outside click
  useEffect(() => {
    if (openMenuId === null) return;
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".rem-menu-wrap")) {
        setOpenMenuId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  const reloadAll = async () => {
    setLoadError(null);
    const fresh = await api("/patient/reminders");
    if (Array.isArray(fresh?.reminders)) setReminders(fresh.reminders);
    if (Array.isArray(fresh?.weeklyCompletion)) setWeekly(fresh.weeklyCompletion);
    refresh();
  };

  const retryLoad = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      await reloadAll();
    } catch (err) {
      setLoadError((err as Error)?.message || "Unable to load your reminders right now.");
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = (presetKind: ReminderKind = "Medicine") => {
    setEditingId(null);
    setKind(presetKind);
    setLabel("");
    setTime(presetKind === "Medicine" ? "08:00" : presetKind === "Water" ? "11:00" : "13:00");
    setFrequency("Daily");
    setModalOpen(true);
  };

  const openEditModal = (r: ReminderItem) => {
    setOpenMenuId(null);
    setEditingId(r.id);
    setKind((r.kind as ReminderKind) || "Medicine");
    setLabel(r.label);
    setTime(r.time || "09:00");
    setFrequency(((r.frequency as ReminderFrequency) || "Daily"));
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    try {
      if (editingId !== null) {
        await api(`/patient/reminders/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            label: label.trim(),
            kind,
            time,
            frequency,
          }),
        });
        notify("Reminder updated");
        setFeedback({ kind: "success", text: "Reminder updated" });
      } else {
        await api("/patient/reminders", {
          method: "POST",
          body: JSON.stringify({
            label: label.trim(),
            kind,
            time,
            frequency,
          }),
        });
        notify("Reminder added");
        setFeedback({ kind: "success", text: "Reminder added" });
      }
      setModalOpen(false);
      await reloadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDone = async (r: ReminderItem, done: boolean) => {
    setBusyId(r.id);
    try {
      await api(`/patient/reminders/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ done }),
      });
      const msg = done ? `${r.label} marked done` : `${r.label} marked active`;
      setFeedback({ kind: "success", text: msg });
      notify(msg);
      await reloadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleSnooze = async (r: ReminderItem) => {
    setBusyId(r.id);
    try {
      await api(`/patient/reminders/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ snooze: true }),
      });
      const msg = `${r.label} snoozed for 15 minutes`;
      setFeedback({ kind: "success", text: msg });
      notify(msg);
      await reloadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (r: ReminderItem) => {
    setOpenMenuId(null);
    setBusyId(r.id);
    try {
      await api(`/patient/reminders/${r.id}`, { method: "DELETE" });
      const msg = `Deleted ${r.label}`;
      setFeedback({ kind: "success", text: msg });
      notify(msg);
      await reloadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setBusyId(null);
    }
  };

  const now = new Date();
  const counts = useMemo(() => {
    let med = 0;
    let water = 0;
    let meal = 0;
    let done = 0;
    let missed = 0;
    let togo = 0;

    for (const r of reminders) {
      if (r.kind === "Medicine") med++;
      else if (r.kind === "Water") water++;
      else if (r.kind === "Meal") meal++;

      const state = evaluateReminderState(r, now);
      if (state.bucket === "done") done++;
      else if (state.bucket === "missed") missed++;
      else togo++;
    }

    return {
      all: reminders.length,
      Medicine: med,
      Water: water,
      Meal: meal,
      done,
      missed,
      togo,
    };
  }, [reminders]);

  const upNextReminder = useMemo(() => {
    const pending = reminders.filter((r) => !r.done);
    if (pending.length === 0) return null;
    const upcoming = pending
      .map((r) => ({ r, state: evaluateReminderState(r, now) }))
      .filter((x) => x.state.minutesDelta >= 0)
      .sort((a, b) => a.state.minutesDelta - b.state.minutesDelta);
    if (upcoming.length > 0) return upcoming[0];
    const overdue = pending
      .map((r) => ({ r, state: evaluateReminderState(r, now) }))
      .sort((a, b) => b.state.minutesDelta - a.state.minutesDelta);
    return overdue[0];
  }, [reminders]);

  const filteredReminders = useMemo(() => {
    return reminders.filter((r) => filter === "ALL" || r.kind === filter);
  }, [reminders, filter]);

  const progressPct = counts.all > 0 ? Math.round((counts.done / counts.all) * 100) : 0;
  const ringCircumference = 2 * Math.PI * 36;
  const ringOffset = ringCircumference * (1 - progressPct / 100);

  const fallbackWeek: WeeklyReminderDay[] =
    weekly.length === 7
      ? weekly
      : ["M", "T", "W", "T", "F", "S", "S"].map((dayInitial, idx) => {
          const todayIdx = (now.getDay() + 6) % 7;
          const isToday = idx === todayIdx;
          return {
            date: String(idx),
            dayInitial,
            isToday,
            isFuture: idx > todayIdx,
            status: idx > todayIdx ? "future" : isToday && counts.done > 0 ? (counts.done === counts.all ? "all_done" : "partial") : "none",
            completed: isToday ? counts.done : 0,
            total: isToday ? counts.all : 0,
          };
        });

  if (loading && reminders.length === 0) {
    return (
      <div className="rem-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="reminders-skeleton"
        >
          <span className="sr-only">Loading your reminders…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-40" />
            <div className="nx-skeleton-block h-4 w-56" />
          </div>
          {[0, 1, 2].map((i) => (
            <div className="nx-skeleton-panel" key={i}>
              <div className="nx-skeleton-block h-5 w-48" />
              <div className="nx-skeleton-block h-4 w-32" />
            </div>
          ))}
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  if (loadError && reminders.length === 0) {
    return (
      <div className="rem-page">
        <div className="empty-state-card rem-empty-card" role="alert" data-testid="reminders-error">
          <AlertCircle size={28} aria-hidden="true" />
          <b>Could not load your reminders</b>
          <p>{loadError}</p>
          <button type="button" className="button primary" onClick={() => void retryLoad()}>
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  return (
    <div className="rem-page">
      <header className="rem-header">
        <div>
          <div className="nx-patient-eyebrow mb-1">03 · DAILY SCHEDULE</div>
          <BlurText as="h1" text="Reminders" className="rem-title nx-patient-serif" />
          <p className="rem-subtitle nx-patient-mono">
            {formatLongDate(now)} · {counts.done} of {counts.all} done today
          </p>
        </div>
        <ClickSpark>
          <button
            type="button"
            className="button primary rem-add-btn"
            onClick={() => openAddModal("Medicine")}
          >
            <Plus size={16} aria-hidden="true" /> Add reminder
          </button>
        </ClickSpark>
      </header>

      {feedback && (
        <div
          className={`nx-inline-feedback ${feedback.kind === "error" ? "is-error" : "is-success"}`}
          role={feedback.kind === "error" ? "alert" : "status"}
          data-testid="reminders-feedback"
        >
          <span className="inline-flex items-center gap-2">
            {feedback.kind === "error" ? (
              <AlertCircle size={16} aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="rem-notice-pill" role="note">
        <Info size={15} aria-hidden="true" />
        <span>
          These are in-app schedules only. Nutronics does not send reminder notifications while the app is closed.
        </span>
      </div>

      <div className="rem-layout">
        <div className="rem-main">
          <AnimatePresence mode="wait">
            {upNextReminder ? (
              <motion.section
                key={`upnext-${upNextReminder.r.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="rem-hero-card"
                aria-label="Up next reminder"
              >
                <div className="rem-hero-icon" aria-hidden="true">
                  <KindIcon kind={upNextReminder.r.kind} size={20} />
                </div>
                <div className="rem-hero-copy">
                  <span className="rem-hero-eyebrow">{upNextReminder.state.heroEyebrow}</span>
                  <h2>{upNextReminder.r.label}</h2>
                  <p>
                    {upNextReminder.r.time} · {upNextReminder.r.kind} ·{" "}
                    {upNextReminder.r.frequency || "Daily"}
                  </p>
                </div>
                <div className="rem-hero-actions">
                  <button
                    type="button"
                    className="rem-hero-snooze"
                    disabled={busyId === upNextReminder.r.id}
                    onClick={() => handleSnooze(upNextReminder.r)}
                  >
                    Snooze 15m
                  </button>
                  <button
                    type="button"
                    className="rem-hero-done"
                    disabled={busyId === upNextReminder.r.id}
                    onClick={() => handleToggleDone(upNextReminder.r, true)}
                  >
                    <Check size={15} aria-hidden="true" /> Mark done
                  </button>
                </div>
              </motion.section>
            ) : (
              <motion.section
                key="complete"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="rem-hero-card is-complete"
                aria-label="All reminders complete"
              >
                <div className="rem-hero-icon" aria-hidden="true">
                  <Check size={20} />
                </div>
                <div className="rem-hero-copy">
                  <span className="rem-hero-eyebrow">TODAY COMPLETE</span>
                  <h2>
                    {reminders.length > 0
                      ? "All reminders completed for today"
                      : "No reminders scheduled yet"}
                  </h2>
                  <p>
                    {reminders.length > 0
                      ? "Great consistency. You can add another schedule or review completed items below."
                      : "Use Quick add or Add reminder to schedule medicines, water, and meals."}
                  </p>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          <div className="rem-filters" role="group" aria-label="Filter reminders by category">
            {(
              [
                { key: "ALL", label: "All reminders", count: counts.all },
                { key: "Medicine", label: "Medicine", count: counts.Medicine },
                { key: "Water", label: "Water", count: counts.Water },
                { key: "Meal", label: "Meal", count: counts.Meal },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={filter === item.key}
                className={`rem-filter-pill ${filter === item.key ? "active" : ""}`}
                onClick={() => setFilter(item.key)}
              >
                <span>{item.label}</span>
                <span className="rem-filter-count">{item.count}</span>
              </button>
            ))}
          </div>

          <div className="rem-list">
            {filteredReminders.length > 0 ? (
              filteredReminders.map((r) => {
                const state = evaluateReminderState(r, now);
                const isDone = Boolean(r.done);
                const isMenuOpen = openMenuId === r.id;

                return (
                  <article className="rem-row-card" key={r.id}>
                    <div className="rem-row-time">{r.time}</div>
                    <span className={`reminder-icon ${r.kind.toLowerCase()}`}>
                      <KindIcon kind={r.kind} size={18} />
                    </span>
                    <div className="rem-row-info">
                      <b>{r.label}</b>
                      <small>
                        {r.kind} · {r.frequency || "Daily"}
                      </small>
                    </div>
                    {state.badgeLabel && (
                      <span className={`rem-status-pill ${state.badgeTone}`}>{state.badgeLabel}</span>
                    )}
                    <div className="rem-row-actions">
                      {!isDone && (
                        <button
                          type="button"
                          className="rem-btn-outline"
                          disabled={busyId === r.id}
                          onClick={() => handleSnooze(r)}
                        >
                          Snooze 15m
                        </button>
                      )}
                      {isDone ? (
                        <button
                          type="button"
                          className="rem-btn-outline"
                          disabled={busyId === r.id}
                          onClick={() => handleToggleDone(r, false)}
                        >
                          Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="rem-btn-mark"
                          disabled={busyId === r.id}
                          onClick={() => handleToggleDone(r, true)}
                        >
                          Mark done
                        </button>
                      )}

                      <div className="rem-menu-wrap">
                        <button
                          type="button"
                          className="rem-more-btn"
                          aria-label={`More actions for ${r.label}`}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          onClick={() => setOpenMenuId(isMenuOpen ? null : r.id)}
                        >
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </button>
                        {isMenuOpen && (
                          <div className="rem-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="rem-menu-item"
                              onClick={() => openEditModal(r)}
                            >
                              <Pencil size={14} aria-hidden="true" /> Edit reminder
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="rem-menu-item danger"
                              onClick={() => handleDelete(r)}
                            >
                              <Trash2 size={14} aria-hidden="true" /> Delete reminder
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <AnimatedContent direction="vertical" distance={10} duration={0.25}>
                <div className="empty-state-card rem-empty-card">
                  <Clock size={30} aria-hidden="true" />
                  <b>No reminders in this view</b>
                  <p>Stay on track by scheduling medication, hydration, and meal reminders.</p>
                  <ClickSpark>
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => openAddModal(filter === "ALL" ? "Medicine" : filter)}
                    >
                      <Plus size={15} aria-hidden="true" /> Add reminder
                    </button>
                  </ClickSpark>
                </div>
              </AnimatedContent>
            )}
          </div>
        </div>

        <aside className="rem-rail" aria-label="Reminder summary widgets">
          <MagicBento
            columns={1}
            rowHeight={120}
            gap={14}
            radius={16}
            enableBorderGlow
            enableSpotlight
            spotlightRadius={260}
            clickEffect
            textAutoHide={false}
            items={[
              {
                id: "rem-progress",
                title: "Today's progress",
                content: (
                  <section className="rem-side-card !border-0 !bg-transparent !p-0 !shadow-none">
                    <h3>Today's progress</h3>
                    <div className="rem-donut-wrap">
                      <div className="rem-donut-svg-wrap">
                        <svg viewBox="0 0 92 92" aria-hidden="true">
                          <circle className="rem-ring-bg" cx="46" cy="46" r="36" />
                          <motion.circle
                            className="rem-ring-fill"
                            cx="46"
                            cy="46"
                            r="36"
                            strokeDasharray={ringCircumference}
                            initial={false}
                            animate={{ strokeDashoffset: ringOffset }}
                            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                          />
                        </svg>
                        <div className="rem-donut-center">
                          <b>
                            {counts.done}/{counts.all}
                          </b>
                          <small>done</small>
                        </div>
                      </div>
                      <ul className="rem-progress-legend">
                        <li>
                          <i className="dot-done" />
                          <span>{counts.done} done</span>
                        </li>
                        <li>
                          <i className="dot-missed" />
                          <span>{counts.missed} missed</span>
                        </li>
                        <li>
                          <i className="dot-togo" />
                          <span>{counts.togo} to go</span>
                        </li>
                      </ul>
                    </div>
                  </section>
                ),
              },
              {
                id: "rem-week",
                title: "This week",
                content: (
                  <section className="rem-side-card !border-0 !bg-transparent !p-0 !shadow-none">
                    <h3>This week</h3>
                    <p className="rem-side-sub">Filled days had every reminder completed.</p>
                    <div className="rem-week-dots">
                      {fallbackWeek.map((d) => (
                        <div className="rem-week-col" key={d.date}>
                          <span className="rem-week-day-label">{d.dayInitial}</span>
                          <span
                            className={`rem-week-circle ${d.status} ${d.isToday ? "is-today" : ""}`}
                            title={`${d.date}: ${d.completed}/${d.total} completed`}
                          >
                            {d.status === "all_done" ? <Check size={13} aria-hidden="true" /> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                ),
              },
              {
                id: "rem-quick",
                title: "Quick add",
                content: (
                  <section className="rem-side-card !border-0 !bg-transparent !p-0 !shadow-none">
                    <h3>Quick add</h3>
                    <div className="rem-quick-list">
                      <button
                        type="button"
                        className="rem-quick-btn"
                        onClick={() => openAddModal("Medicine")}
                      >
                        <span className="reminder-icon medicine">
                          <Pill size={16} aria-hidden="true" />
                        </span>
                        <span>Medicine reminder</span>
                      </button>
                      <button
                        type="button"
                        className="rem-quick-btn"
                        onClick={() => openAddModal("Water")}
                      >
                        <span className="reminder-icon water">
                          <Droplets size={16} aria-hidden="true" />
                        </span>
                        <span>Water reminder</span>
                      </button>
                      <button
                        type="button"
                        className="rem-quick-btn"
                        onClick={() => openAddModal("Meal")}
                      >
                        <span className="reminder-icon meal">
                          <Utensils size={16} aria-hidden="true" />
                        </span>
                        <span>Meal reminder</span>
                      </button>
                    </div>
                  </section>
                ),
              },
            ]}
          />
        </aside>
      </div>

      {modalOpen && (
        <div
          className="modal-back"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div
            ref={modalRef}
            className="modal rem-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rem-modal-title"
          >
            <button
              type="button"
              className="close"
              onClick={() => setModalOpen(false)}
              aria-label="Close reminder dialog"
              disabled={saving}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <div className="eyebrow">{editingId !== null ? "EDIT REMINDER" : "NEW REMINDER"}</div>
            <h2 id="rem-modal-title">
              {editingId !== null ? "Update reminder" : "Schedule a reminder"}
            </h2>
            <form onSubmit={handleSaveModal} className="rem-modal-form">
              <label>
                Reminder title
                <input
                  ref={titleInputRef}
                  required
                  placeholder="e.g. Morning medicine, Drink water"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>

              <div className="rem-modal-row-2">
                <label>
                  Category
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ReminderKind)}
                  >
                    <option value="Medicine">Medicine</option>
                    <option value="Water">Water</option>
                    <option value="Meal">Meal</option>
                  </select>
                </label>

                <label>
                  Time
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </label>
              </div>

              <label>
                Frequency
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as ReminderFrequency)}
                >
                  <option value="Daily">Daily</option>
                  <option value="Weekdays">Weekdays</option>
                  <option value="As needed">As needed</option>
                </select>
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={saving || !label.trim()}
                >
                  <Check size={16} aria-hidden="true" />{" "}
                  {saving ? "Saving…" : editingId !== null ? "Save changes" : "Save reminder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <p className="disclaimer">{DISCLAIMER}</p>
    </div>
  );
}
