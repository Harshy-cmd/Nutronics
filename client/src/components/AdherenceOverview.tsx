import { useState } from "react";
import { Flame, TrendingUp, Droplets, Pill, Utensils } from "lucide-react";
import { useAdherenceData, type AdherenceDay } from "../hooks/useAdherenceData";

const CATEGORY_ICONS = {
  medicine: Pill,
  meals: Utensils,
  hydration: Droplets,
} as const;

export function AdherenceOverview({ data: dashboardData }: { data: any }) {
  const { data, loading, error, isEmpty } = useAdherenceData(dashboardData);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [pinnedDayIdx, setPinnedDayIdx] = useState<number | null>(null);
  const activeDayIdx = hoveredDayIdx ?? pinnedDayIdx;

  if (loading) {
    return (
      <div className="adherence-widget adherence-state" role="status" aria-label="Loading adherence data">
        <div className="adherence-skeleton-bar" />
        <div className="adherence-skeleton-chart" />
        <small>Loading your weekly progress…</small>
      </div>
    );
  }

  if (error) {
    return (
      <div className="adherence-widget adherence-state" role="alert">
        <b>Unable to load weekly adherence</b>
        <small>{error}</small>
      </div>
    );
  }

  if (!data || isEmpty) {
    return (
      <div className="adherence-widget adherence-state">
        <b>No adherence logs recorded yet this week</b>
        <small>Check off a reminder or log water today to start your streak.</small>
      </div>
    );
  }

  const activeDay: AdherenceDay | null =
    activeDayIdx !== null && data.days[activeDayIdx] ? data.days[activeDayIdx] : null;

  const hasTrend = typeof data.trendDeltaPercent === "number" && Number.isFinite(data.trendDeltaPercent);
  const trendPrefix = hasTrend && data.trendDeltaPercent! < 0 ? "↓" : "↑";
  const trendAbs = hasTrend ? Math.abs(data.trendDeltaPercent!) : 0;

  return (
    <div className="adherence-widget">
      <div className="adherence-header">
        <div className="adherence-headline">
          <strong className="adherence-percent">{data.weeklyPercent}%</strong>
          {hasTrend && (
            <span
              className="adherence-trend"
              aria-label={`${data.trendDeltaPercent! < 0 ? "Down" : "Up"} ${trendAbs}% versus last week`}
            >
              <TrendingUp size={13} aria-hidden="true" />
              {trendPrefix} {trendAbs}% vs last week
            </span>
          )}
        </div>
        {data.streakDays > 0 && (
          <span className="adherence-streak" aria-label={`${data.streakDays}-day streak`}>
            <Flame size={14} aria-hidden="true" />
            {data.streakDays}-day streak
          </span>
        )}
      </div>

      <div className="adherence-chart-wrap">
        {activeDay ? (
          <div className="adherence-tooltip" role="status" aria-live="polite">
            <span>{activeDay.dateLabel}</span>
            <b>
              {activeDay.percent === null
                ? "No data logged"
                : `${activeDay.completed}/${activeDay.total} tasks (${activeDay.percent}%)`}
            </b>
          </div>
        ) : (
          <div className="adherence-tooltip adherence-tooltip-hint">
            <span>Mon–Sun completion</span>
            <small>Hover or tap a day for details</small>
          </div>
        )}

        <div className="adherence-bars" role="list" aria-label="Weekly adherence Mon to Sun">
          {data.days.map((day, idx) => {
            const hasData = day.percent !== null;
            const heightPct = hasData ? Math.max(12, day.percent!) : 18;
            const isSelected = activeDayIdx === idx;
            const ariaLabel = hasData
              ? `${day.dateLabel}${day.isToday ? " (Today)" : ""}: ${day.completed} of ${day.total} tasks completed, ${day.percent}%`
              : `${day.dateLabel}${day.isToday ? " (Today)" : ""}: No data logged`;

            return (
              <div className="adherence-day-col" key={day.dayLabel} role="listitem">
                <button
                  type="button"
                  className={`adherence-bar-btn ${day.isToday ? "is-today" : ""} ${!hasData ? "is-empty" : ""} ${isSelected ? "is-active" : ""}`}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx((prev) => (prev === idx ? null : prev))}
                  onFocus={() => setHoveredDayIdx(idx)}
                  onBlur={() => setHoveredDayIdx((prev) => (prev === idx ? null : prev))}
                  onClick={() => setPinnedDayIdx((prev) => (prev === idx ? null : idx))}
                >
                  <span className="adherence-bar-track">
                    <span
                      className="adherence-bar-fill"
                      style={{ height: `${heightPct}%` }}
                    />
                  </span>
                  <span className="adherence-day-label">
                    {day.dayLabel}
                    {day.isToday && <span className="sr-only"> (Today)</span>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="adherence-breakdown" aria-label="Weekly category breakdown">
        {data.categories.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.key];
          const pct = cat.total > 0 ? Math.round((cat.completed / cat.total) * 100) : 0;
          return (
            <div className="adherence-chip" key={cat.key}>
              <div className="adherence-chip-top">
                <span className="adherence-chip-label">
                  <Icon size={13} aria-hidden="true" />
                  {cat.label}
                </span>
                <b>
                  {cat.completed}/{cat.total}
                </b>
              </div>
              <div className="adherence-mini-track" aria-hidden="true">
                <div className="adherence-mini-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
