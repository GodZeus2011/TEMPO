import type {
  DailyTotal,
  FocusSession,
  Habit,
  ISODateString,
  WeeklySummary,
} from '../models/index.ts';

const MS_PER_DAY = 86_400_000;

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
