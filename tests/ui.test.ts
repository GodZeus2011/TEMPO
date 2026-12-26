import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWeeklyHeatmapData,
  calculateFocusStreak,
  calculateHabitCompletionRate,
  calculateTaskCompletionRate,
  calculateWeeklySummary,
} from '../src/analytics/index.ts';
import type { FocusSession, Habit, PomodoroState, Task } from '../src/models/index.ts';
import {
  formatClock,
  formatDuration,
  formatPercent,
  renderHabitsTable,
  renderHowToUseGuide,
  renderPomodoroBanner,
  renderProgressBar,
  renderTable,
  renderTasksTable,
  renderWeeklyHeatmap,
  renderWeeklySummary,
} from '../src/ui/index.ts';

test('basic formatting helpers render expected ASCII output', () => {
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(45), '45m');
  assert.equal(formatDuration(90), '1h 30m');
  assert.equal(formatDuration(120), '2h 00m');

  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(-10), '00:00');
  assert.equal(formatClock(1500), '25:00');
  assert.equal(formatClock(65), '01:05');

  assert.equal(formatPercent(0), '0.0%');
  assert.equal(formatPercent(0.5), '50.0%');
  assert.equal(formatPercent(1.2), '100.0%');

  assert.equal(renderProgressBar(40, 100, 10), '[####------] 40%');
  assert.equal(renderProgressBar(0, 0, 5), '[-----] 0%');
});

test('renderTable aligns columns cleanly with ASCII borders', () => {
  const output = renderTable(
    ['Name', 'Count'],
    [
      ['Alpha', '3'],
      ['Beta Long', '12'],
    ],
    ['left', 'right'],
  );

  assert.equal(
    output,
    [
      '+-----------+-------+',
      '| Name      | Count |',
      '+-----------+-------+',
      '| Alpha     |     3 |',
      '| Beta Long |    12 |',
      '+-----------+-------+',
    ].join('\n'),
  );
});

test('renderPomodoroBanner, summary, heatmap, habits, and tasks render cleanly', () => {
  const state: PomodoroState = {
    phase: 'work',
    status: 'running',
    remainingSeconds: 900,
    totalSeconds: 1500,
    completedWorkCycles: 1,
    updatedAt: '2026-12-25T10:00:00.000Z',
  };
  const banner = renderPomodoroBanner(state);
  assert.match(banner, /\[POMODORO\] WORK \(RUNNING\)/);
  assert.match(banner, /Remaining: 15:00/);
  assert.match(banner, /Cycles: 1/);

  const sessions: FocusSession[] = [
    {
      id: 's1',
      phase: 'work',
      startedAt: '2026-12-21T09:00:00.000Z',
      endedAt: '2026-12-21T10:00:00.000Z',
      durationMinutes: 60,
      completed: true,
      date: '2026-12-21',
    },
    {
      id: 's2',
      phase: 'work',
      startedAt: '2026-12-24T09:00:00.000Z',
      endedAt: '2026-12-24T11:00:00.000Z',
      durationMinutes: 120,
      completed: true,
      date: '2026-12-24',
    },
  ];
  const habits: Habit[] = [
    {
      id: 'h1',
      name: 'Deep Work',
      frequency: 'daily',
      targetMinutesPerDay: 90,
      createdAt: '2026-12-01T00:00:00.000Z',
      archived: false,
      completions: ['2026-12-21', '2026-12-24'],
    },
  ];
  const tasks: Task[] = [
    {
      id: 't1',
      title: 'Ship CLI',
      priority: 'high',
      status: 'done',
      estimatedPomodoros: 2,
      completedPomodoros: 2,
      createdAt: '2026-12-21T00:00:00.000Z',
    },
  ];

  const summary = calculateWeeklySummary(sessions, habits, '2026-12-25');
  const streak = calculateFocusStreak(sessions, '2026-12-25');
  const habitRate = calculateHabitCompletionRate(habits, summary.weekStart, summary.weekEnd);
  const taskRate = calculateTaskCompletionRate(tasks);
  const heatmap = buildWeeklyHeatmapData(sessions, '2026-12-25');

  const summaryOut = renderWeeklySummary(summary, streak, habitRate, taskRate);
  assert.match(summaryOut, /Weekly Summary \(2026-12-21 to 2026-12-27\)/);
  assert.match(summaryOut, /3h 00m/);

  const heatmapOut = renderWeeklyHeatmap(heatmap);
  assert.match(heatmapOut, /Weekly Focus Heatmap/);
  assert.match(heatmapOut, /Legend:/);
  assert.match(heatmapOut, /\[@@@@\]/);

  const habitsOut = renderHabitsTable(habits, '2026-12-25');
  assert.match(habitsOut, /Deep Work/);

  const tasksOut = renderTasksTable(tasks);
  assert.match(tasksOut, /Ship CLI/);
});

test('renderHowToUseGuide includes navigation, Pomodoro, workflow, and storage path', () => {
  const guide = renderHowToUseGuide('C:\\Users\\test\\.tempo\\tempo-data.json');
  assert.match(guide, /HOW TO USE TEMPO/);
  assert.match(guide, /Up\/Down arrows/);
  assert.match(guide, /25m work/);
  assert.match(guide, /5m short break/);
  assert.match(guide, /15m after 4 completed work cycles/);
  assert.match(guide, /Space or p/);
  assert.match(guide, /Habits:/);
  assert.match(guide, /Tasks:/);
  assert.match(guide, /Export Data:/);
  assert.match(guide, /tempo-data\.json/);
});
