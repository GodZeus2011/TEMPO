import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateDailyTotals,
  calculateFocusStreak,
  calculateStreaks,
  calculateWeeklySummary,
  getWeekDates,
  normalizeDates,
} from '../src/analytics/index.ts';
import type { FocusSession, Habit } from '../src/models/index.ts';

function makeSession(
  id: string,
  date: string,
  durationMinutes: number,
  phase: FocusSession['phase'] = 'work',
  completed = true,
): FocusSession {
  return {
    id,
    phase,
    startedAt: `${date}T09:00:00.000Z`,
    endedAt: `${date}T09:25:00.000Z`,
    durationMinutes,
    completed,
    date,
  };
}

function makeHabit(
  id: string,
  frequency: Habit['frequency'],
  completions: string[],
  archived = false,
): Habit {
  return {
    id,
    name: `Habit ${id}`,
    frequency,
    targetMinutesPerDay: 30,
    createdAt: '2026-12-01T00:00:00.000Z',
    archived,
    completions,
  };
}

test('normalizeDates deduplicates and sorts ascending', () => {
  assert.deepEqual(
    normalizeDates(['2026-12-25', '2026-12-21', '2026-12-25', '2026-12-23']),
    ['2026-12-21', '2026-12-23', '2026-12-25'],
  );
});

test('getWeekDates returns Monday through Sunday for any day in the week', () => {
  const fromSunday = getWeekDates('2026-12-27');
  const fromWednesday = getWeekDates('2026-12-23');
  assert.deepEqual(fromSunday, fromWednesday);
  assert.equal(fromSunday[0], '2026-12-21');
  assert.equal(fromSunday[6], '2026-12-27');
});

test('calculateStreaks handles duplicates, unsorted input, grace yesterday, stale streaks, and future dates', () => {
  // Empty
  assert.deepEqual(calculateStreaks([], '2026-12-25'), {
    currentStreak: 0,
    longestStreak: 0,
    totalActiveDays: 0,
    lastActiveDate: null,
  });

  // Unsorted with duplicates and a longer earlier run
  const dates = [
    '2026-12-10',
    '2026-12-11',
    '2026-12-12',
    '2026-12-13',
    '2026-12-11', // duplicate
    '2026-12-23',
    '2026-12-24',
    '2026-12-24', // duplicate
    '2026-12-30', // future relative to referenceDate 2026-12-25
  ];

  // Reference is day after 2026-12-24 -> yesterday grace keeps current streak at 2
  assert.deepEqual(calculateStreaks(dates, '2026-12-25'), {
    currentStreak: 2,
    longestStreak: 4,
    totalActiveDays: 6,
    lastActiveDate: '2026-12-24',
  });

  // Stale streak (2 days gap before referenceDate) -> currentStreak is 0
  assert.equal(calculateStreaks(dates, '2026-12-26').currentStreak, 0);
  assert.equal(calculateStreaks(dates, '2026-12-26').longestStreak, 4);

  // Without referenceDate, evaluates against the latest date in the list
  assert.equal(calculateStreaks(dates).currentStreak, 1);
  assert.equal(calculateStreaks(dates).lastActiveDate, '2026-12-30');
});

test('calculateDailyTotals and calculateWeeklySummary ignore breaks and incomplete sessions', () => {
  const sessions: FocusSession[] = [
    makeSession('s1', '2026-12-21', 50),
    makeSession('s2', '2026-12-21', 25),
    makeSession('s3', '2026-12-21', 5, 'short_break'),
    makeSession('s4', '2026-12-21', 25, 'work', false),
    makeSession('s5', '2026-12-24', 100),
  ];
  const habits: Habit[] = [
    makeHabit('h1', 'daily', ['2026-12-21', '2026-12-21', '2026-12-24']),
    makeHabit('h2', 'daily', ['2026-12-21']),
  ];

  const totals = calculateDailyTotals(sessions, habits);
  assert.deepEqual(totals, [
    { date: '2026-12-21', focusMinutes: 75, sessionCount: 2, habitsCompleted: 2 },
    { date: '2026-12-24', focusMinutes: 100, sessionCount: 1, habitsCompleted: 1 },
  ]);

  const summary = calculateWeeklySummary(sessions, habits, '2026-12-25');
  assert.equal(summary.weekStart, '2026-12-21');
  assert.equal(summary.weekEnd, '2026-12-27');
  assert.equal(summary.totalFocusMinutes, 175);
  assert.equal(summary.totalSessions, 3);
  assert.equal(summary.totalHabitCompletions, 3);
  assert.equal(summary.averageDailyMinutes, 25);
  assert.deepEqual(summary.bestDay, {
    date: '2026-12-24',
    focusMinutes: 100,
    sessionCount: 1,
    habitsCompleted: 1,
  });

  const focusStreak = calculateFocusStreak(sessions, '2026-12-25');
  assert.equal(focusStreak.currentStreak, 1);
  assert.equal(focusStreak.longestStreak, 1);
});
