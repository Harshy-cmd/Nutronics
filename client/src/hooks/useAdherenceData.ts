import { useMemo } from "react";

export interface AdherenceDay {
  date?: string;
  /** Short weekday label: Mon..Sun */
  dayLabel: string;
  /** Formatted date for tooltip, e.g. "Mon, 26 Nov" */
  dateLabel: string;
  completed: number;
  total: number;
  /** 0..100 or null when no tasks were logged */
  percent: number | null;
  isToday: boolean;
}

export interface AdherenceCategory {
  key: "medicine" | "meals" | "hydration";
  label: string;
  completed: number;
  total: number;
}

export interface AdherenceData {
  weeklyPercent: number;
  trendDeltaPercent: number | null;
  streakDays: number;
  days: AdherenceDay[];
  categories: AdherenceCategory[];
}

export interface UseAdherenceDataResult {
  data: AdherenceData | null;
  loading: boolean;
  error: string | null;
  isEmpty: boolean;
}

/**
 * Reads weekly adherence directly from the /patient/dashboard payload (`weeklyAdherence`).
 * Returns explicit loading, error, and empty states without fabricating numbers.
 */
export function useAdherenceData(dashboardData: any): UseAdherenceDataResult {
  return useMemo(() => {
    if (dashboardData === null || dashboardData === undefined) {
      return { data: null, loading: true, error: null, isEmpty: false };
    }

    if (typeof dashboardData?.adherenceError === "string") {
      return {
        data: null,
        loading: false,
        error: dashboardData.adherenceError,
        isEmpty: false,
      };
    }

    const weekly = dashboardData?.weeklyAdherence as AdherenceData | undefined;
    if (!weekly || !Array.isArray(weekly.days) || weekly.days.length === 0) {
      return { data: null, loading: false, error: null, isEmpty: true };
    }

    const hasAnyLoggedDay = weekly.days.some((d) => d.percent !== null && d.total > 0);
    if (!hasAnyLoggedDay) {
      return { data: weekly, loading: false, error: null, isEmpty: true };
    }

    return {
      data: weekly,
      loading: false,
      error: null,
      isEmpty: false,
    };
  }, [dashboardData]);
}
