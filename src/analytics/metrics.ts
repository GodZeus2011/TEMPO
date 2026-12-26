import type {
  CompletionMetrics,
  DailyTotal,
  FocusSession,
  Habit,
  HeatmapCell,
  HeatmapLevel,
  ISODateString,
  StreakMetrics,
  Task,
  WeeklyHeatmapData,
  WeeklySummary,
} from '../models/index.ts';

const MS_PER_DAY = 86_400_000;
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function parseISODate(date: ISODateString): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function formatISODate(date: Date): ISODateString {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: ISODateString, delta: number): ISODateString {
  const parsed = parseISODate(date);
  return formatISODate(new Date(parsed.getTime() + delta * MS_PER_DAY));
}

export function diffDays(earlier: ISODateString, later: ISODateString): number {
  const a = parseISODate(earlier).getTime();
  const b = parseISODate(later).getTime();
  return Math.round((b - a) / MS_PER_DAY);
}

export function getWeekStart(referenceDate: ISODateString): ISODateString {
  const dayOfWeek = parseISODate(referenceDate).getUTCDay();
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return addDays(referenceDate, offsetToMonday);
}

export function getWeekDates(referenceDate: ISODateString): ISODateString[] {
  const monday = getWeekStart(referenceDate);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

export function normalizeDates(dates: readonly ISODateString[]): ISODateString[] {
  return Array.from(new Set(dates)).sort();
}

export function calculateDailyTotals(
  sessions: readonly FocusSession[],
  habits: readonly Habit[],
  dates?: readonly ISODateString[],
): DailyTotal[] {
  const focusByDate = new Map<ISODateString, { minutes: number; count: number }>();
  for (const session of sessions) {
    if (session.phase !== 'work' || !session.completed) {
      continue;
    }
    const existing = focusByDate.get(session.date) ?? { minutes: 0, count: 0 };
    existing.minutes += session.durationMinutes;
    existing.count += 1;
    focusByDate.set(session.date, existing);
  }

  const habitsByDate = new Map<ISODateString, number>();
  for (const habit of habits) {
    for (const date of normalizeDates(habit.completions)) {
      habitsByDate.set(date, (habitsByDate.get(date) ?? 0) + 1);
    }
  }

  const targetDates =
    dates !== undefined
      ? [...dates]
      : normalizeDates([...focusByDate.keys(), ...habitsByDate.keys()]);

  return targetDates.map((date) => {
    const focus = focusByDate.get(date);
    return {
      date,
      focusMinutes: focus?.minutes ?? 0,
      sessionCount: focus?.count ?? 0,
      habitsCompleted: habitsByDate.get(date) ?? 0,
    };
  });
}

export function calculateWeeklySummary(
  sessions: readonly FocusSession[],
  habits: readonly Habit[],
  referenceDate: ISODateString,
): WeeklySummary {
  const weekDates = getWeekDates(referenceDate);
  const days = calculateDailyTotals(sessions, habits, weekDates);

  let totalFocusMinutes = 0;
  let totalSessions = 0;
  let totalHabitCompletions = 0;
  let bestDay: DailyTotal | null = null;

  for (const day of days) {
    totalFocusMinutes += day.focusMinutes;
    totalSessions += day.sessionCount;
    totalHabitCompletions += day.habitsCompleted;
    if (day.focusMinutes > 0 && (bestDay === null || day.focusMinutes > bestDay.focusMinutes)) {
      bestDay = day;
    }
  }

  return {
    weekStart: weekDates[0],
    weekEnd: weekDates[6],
    totalFocusMinutes,
    totalSessions,
    totalHabitCompletions,
    averageDailyMinutes: Math.round((totalFocusMinutes / 7) * 10) / 10,
    bestDay,
    days,
  };
}

export function calculateStreaks(
  dates: readonly ISODateString[],
  referenceDate?: ISODateString,
): StreakMetrics {
  const filtered =
    referenceDate !== undefined ? dates.filter((date) => date <= referenceDate) : dates;
  const sorted = normalizeDates(filtered);

  if (sorted.length === 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      totalActiveDays: 0,
      lastActiveDate: null,
    };
  }

  let longestStreak = 1;
  let runLength = 1;
  for (let i = 1; i < sorted.length; i += 1) {
    if (diffDays(sorted[i - 1], sorted[i]) === 1) {
      runLength += 1;
      if (runLength > longestStreak) {
        longestStreak = runLength;
      }
    } else {
      runLength = 1;
    }
  }

  const lastActiveDate = sorted[sorted.length - 1];
  let currentStreak = 0;

  const isActive =
    referenceDate === undefined ||
    lastActiveDate === referenceDate ||
    lastActiveDate === addDays(referenceDate, -1);

  if (isActive) {
    currentStreak = 1;
    for (let i = sorted.length - 1; i > 0; i -= 1) {
      if (diffDays(sorted[i - 1], sorted[i]) === 1) {
        currentStreak += 1;
      } else {
        break;
      }
    }
  }

  return {
    currentStreak,
    longestStreak,
    totalActiveDays: sorted.length,
    lastActiveDate,
  };
}

export function calculateHabitStreak(
  habit: Habit,
  referenceDate?: ISODateString,
): StreakMetrics {
  return calculateStreaks(habit.completions, referenceDate);
}

export function calculateFocusStreak(
  sessions: readonly FocusSession[],
  referenceDate?: ISODateString,
): StreakMetrics {
  const activeDates = sessions
    .filter((s) => s.phase === 'work' && s.completed)
    .map((s) => s.date);
  return calculateStreaks(activeDates, referenceDate);
}

export function calculateHabitCompletionRate(
  habits: readonly Habit[],
  startDate: ISODateString,
  endDate: ISODateString,
): CompletionMetrics {
  if (startDate > endDate) {
    return { completedCount: 0, totalCount: 0, rate: 0 };
  }

  const activeHabits = habits.filter((h) => !h.archived);
  if (activeHabits.length === 0) {
    return { completedCount: 0, totalCount: 0, rate: 0 };
  }

  const totalDays = diffDays(startDate, endDate) + 1;
  let weekdayDays = 0;
  for (let i = 0; i < totalDays; i += 1) {
    const day = parseISODate(addDays(startDate, i)).getUTCDay();
    if (day >= 1 && day <= 5) {
      weekdayDays += 1;
    }
  }
  const weeks = Math.max(1, Math.ceil(totalDays / 7));

  let completedCount = 0;
  let totalCount = 0;

  for (const habit of activeHabits) {
    const expected =
      habit.frequency === 'daily'
        ? totalDays
        : habit.frequency === 'weekdays'
          ? weekdayDays
          : weeks;
    const uniqueInRange = normalizeDates(habit.completions).filter(
      (date) => date >= startDate && date <= endDate,
    ).length;

    totalCount += expected;
    completedCount += Math.min(uniqueInRange, expected);
  }

  return {
    completedCount,
    totalCount,
    rate: totalCount === 0 ? 0 : completedCount / totalCount,
  };
}

export function calculateTaskCompletionRate(tasks: readonly Task[]): CompletionMetrics {
  const totalCount = tasks.length;
  if (totalCount === 0) {
    return { completedCount: 0, totalCount: 0, rate: 0 };
  }
  const completedCount = tasks.filter((t) => t.status === 'done').length;
  return {
    completedCount,
    totalCount,
    rate: completedCount / totalCount,
  };
}

export function computeHeatmapIntensity(minutes: number, maxMinutes: number): HeatmapLevel {
  if (minutes <= 0 || maxMinutes <= 0) {
    return 0;
  }
  const ratio = minutes / maxMinutes;
  if (ratio <= 0.25) {
    return 1;
  }
  if (ratio <= 0.5) {
    return 2;
  }
  if (ratio <= 0.75) {
    return 3;
  }
  return 4;
}

export function buildWeeklyHeatmapData(
  sessions: readonly FocusSession[],
  referenceDate: ISODateString,
  scaleMaxMinutes?: number,
): WeeklyHeatmapData {
  const weekDates = getWeekDates(referenceDate);
  const dailyTotals = calculateDailyTotals(sessions, [], weekDates);
  const observedMax = Math.max(...dailyTotals.map((d) => d.focusMinutes), 0);
  const maxMinutes = scaleMaxMinutes !== undefined ? scaleMaxMinutes : observedMax;

  const cells: HeatmapCell[] = dailyTotals.map((day, index) => ({
    date: day.date,
    dayLabel: DAY_LABELS[index],
    focusMinutes: day.focusMinutes,
    level: computeHeatmapIntensity(day.focusMinutes, maxMinutes),
  }));

  return {
    weekStart: weekDates[0],
    weekEnd: weekDates[6],
    maxMinutes,
    cells,
  };
}
