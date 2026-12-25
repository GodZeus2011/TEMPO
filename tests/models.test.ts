import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVE_POMODORO_PHASES,
  DEFAULT_POMODORO_CONFIG,
  EXPORT_FORMATS,
  HABIT_FREQUENCIES,
  POMODORO_PHASES,
  POMODORO_STATUSES,
  STORE_SCHEMA_VERSION,
  TASK_PRIORITIES,
  TASK_STATUSES,
  createEmptyStoreData,
  createInitialPomodoroState,
} from '../src/models/index.ts';

test('model constant tuples contain expected values', () => {
  assert.deepEqual(HABIT_FREQUENCIES, ['daily', 'weekdays', 'weekly']);
  assert.deepEqual(TASK_PRIORITIES, ['low', 'medium', 'high']);
  assert.deepEqual(TASK_STATUSES, ['todo', 'in_progress', 'done']);
  assert.deepEqual(POMODORO_PHASES, ['idle', 'work', 'short_break', 'long_break']);
  assert.deepEqual(ACTIVE_POMODORO_PHASES, ['work', 'short_break', 'long_break']);
  assert.deepEqual(POMODORO_STATUSES, ['idle', 'running', 'paused', 'completed']);
  assert.deepEqual(EXPORT_FORMATS, ['json', 'csv']);
});

test('DEFAULT_POMODORO_CONFIG is frozen with expected defaults', () => {
  assert.equal(Object.isFrozen(DEFAULT_POMODORO_CONFIG), true);
  assert.deepEqual(DEFAULT_POMODORO_CONFIG, {
    workMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    cyclesBeforeLongBreak: 4,
  });
  assert.equal(STORE_SCHEMA_VERSION, 1);
});

test('createEmptyStoreData returns isolated fresh instances', () => {
  const fixedNow = new Date('2026-12-25T10:00:00.000Z');
  const first = createEmptyStoreData(fixedNow);
  const second = createEmptyStoreData(fixedNow);

  assert.equal(first.version, STORE_SCHEMA_VERSION);
  assert.equal(first.updatedAt, '2026-12-25T10:00:00.000Z');
  assert.deepEqual(first.habits, []);
  assert.deepEqual(first.tasks, []);
  assert.deepEqual(first.sessions, []);
  assert.deepEqual(first.config, DEFAULT_POMODORO_CONFIG);

  first.config.workMinutes = 50;
  first.habits.push({
    id: 'h1',
    name: 'Test',
    frequency: 'daily',
    targetMinutesPerDay: 25,
    createdAt: fixedNow.toISOString(),
    archived: false,
    completions: [],
  });

  assert.equal(second.config.workMinutes, 25);
  assert.equal(second.habits.length, 0);
  assert.equal(DEFAULT_POMODORO_CONFIG.workMinutes, 25);
});

test('createInitialPomodoroState derives seconds from config', () => {
  const fixedNow = new Date('2026-12-25T12:30:00.000Z');
  const state = createInitialPomodoroState(
    { workMinutes: 30, shortBreakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 4 },
    fixedNow,
  );

  assert.deepEqual(state, {
    phase: 'idle',
    status: 'idle',
    remainingSeconds: 1800,
    totalSeconds: 1800,
    completedWorkCycles: 0,
    updatedAt: '2026-12-25T12:30:00.000Z',
  });
});
