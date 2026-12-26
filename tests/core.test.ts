import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PomodoroTimer,
  TempoTracker,
  ValidationError,
  validateActivePomodoroPhase,
  validateExportFormat,
  validateHabitFrequency,
  validateISODate,
  validateNonEmptyText,
  validatePomodoroConfig,
  validatePositiveInteger,
  validateTaskPriority,
  validateTaskStatus,
} from '../src/core/index.ts';

test('validation helpers accept valid inputs and reject invalid ones', () => {
  assert.equal(validateNonEmptyText('  Deep Work  ', 'name'), 'Deep Work');
  assert.throws(() => validateNonEmptyText('   ', 'name'), ValidationError);
  assert.throws(() => validateNonEmptyText('x'.repeat(201), 'name'), ValidationError);

  assert.equal(validatePositiveInteger(25, 'minutes'), 25);
  assert.throws(() => validatePositiveInteger(0, 'minutes'), ValidationError);
  assert.throws(() => validatePositiveInteger(-5, 'minutes'), ValidationError);
  assert.throws(() => validatePositiveInteger(2.5, 'minutes'), ValidationError);
  assert.throws(() => validatePositiveInteger(2000, 'minutes'), ValidationError);

  assert.equal(validateISODate('2026-12-25'), '2026-12-25');
  assert.equal(validateISODate('2024-02-29'), '2024-02-29');
  assert.throws(() => validateISODate('2026-02-30'), ValidationError);
  assert.throws(() => validateISODate('2026-13-01'), ValidationError);
  assert.throws(() => validateISODate('25-12-2026'), ValidationError);

  assert.equal(validateHabitFrequency('weekdays'), 'weekdays');
  assert.throws(() => validateHabitFrequency('hourly'), ValidationError);

  assert.equal(validateTaskPriority('high'), 'high');
  assert.throws(() => validateTaskPriority('urgent'), ValidationError);

  assert.equal(validateTaskStatus('in_progress'), 'in_progress');
  assert.throws(() => validateTaskStatus('archived'), ValidationError);

  assert.equal(validateActivePomodoroPhase('long_break'), 'long_break');
  assert.throws(() => validateActivePomodoroPhase('idle'), ValidationError);

  assert.equal(validateExportFormat('csv'), 'csv');
  assert.throws(() => validateExportFormat('xml'), ValidationError);

  assert.deepEqual(
    validatePomodoroConfig({
      workMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
    }),
    { workMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 4 },
  );
});

test('PomodoroTimer enforces transitions across work, breaks, pause, resume, skip, and reset', () => {
  let now = new Date('2026-12-25T09:00:00.000Z');
  const timer = new PomodoroTimer(
    { workMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 2 },
    () => now,
  );

  assert.equal(timer.getState().phase, 'idle');
  assert.equal(timer.getNextPhase(), 'work');
  assert.throws(() => timer.pause(), ValidationError);
  assert.throws(() => timer.resume(), ValidationError);

  // Tick while idle is a no-op
  const idleTick = timer.tick(60);
  assert.equal(idleTick.completedSession, null);
  assert.equal(idleTick.state.status, 'idle');

  // Start -> tick -> pause -> resume -> complete cycle 1
  const started = timer.start({ taskId: 'task-1', habitId: 'habit-1' });
  assert.equal(started.phase, 'work');
  assert.equal(started.status, 'running');
  assert.throws(() => timer.start(), ValidationError);

  const partial = timer.tick(600);
  assert.equal(partial.completedSession, null);
  assert.equal(partial.state.remainingSeconds, 900);

  const paused = timer.pause();
  assert.equal(paused.status, 'paused');
  assert.throws(() => timer.pause(), ValidationError);
  assert.throws(() => timer.start(), ValidationError);

  const resumed = timer.resume();
  assert.equal(resumed.status, 'running');
  assert.throws(() => timer.resume(), ValidationError);

  now = new Date('2026-12-25T09:25:00.000Z');
  const finished1 = timer.tick(900);
  assert.equal(finished1.state.status, 'completed');
  assert.equal(finished1.state.completedWorkCycles, 1);
  assert.equal(finished1.state.remainingSeconds, 0);
  assert.ok(finished1.completedSession);
  assert.equal(finished1.completedSession.phase, 'work');
  assert.equal(finished1.completedSession.durationMinutes, 25);
  assert.equal(finished1.completedSession.taskId, 'task-1');
  assert.equal(finished1.completedSession.habitId, 'habit-1');
  assert.equal(finished1.completedSession.date, '2026-12-25');

  // After 1 cycle (cyclesBeforeLongBreak = 2), next phase is short_break
  assert.equal(timer.getNextPhase(), 'short_break');
  const shortBreak = timer.advance(true);
  assert.equal(shortBreak.phase, 'short_break');
  assert.equal(shortBreak.status, 'running');

  const breakDone = timer.tick(300);
  assert.equal(breakDone.state.status, 'completed');
  assert.equal(breakDone.state.completedWorkCycles, 1);
  assert.equal(breakDone.completedSession?.phase, 'short_break');

  // Cycle 2 work -> long_break
  const work2 = timer.advance(true);
  assert.equal(work2.phase, 'work');
  const finished2 = timer.tick(1500);
  assert.equal(finished2.state.completedWorkCycles, 2);
  assert.equal(timer.getNextPhase(), 'long_break');

  const longBreak = timer.advance(false);
  assert.equal(longBreak.phase, 'long_break');
  assert.equal(longBreak.status, 'idle');
  assert.equal(longBreak.remainingSeconds, 900);

  // Skip from break goes to work without changing completedWorkCycles
  const skippedToWork = timer.skip();
  assert.equal(skippedToWork.phase, 'work');
  assert.equal(skippedToWork.status, 'idle');
  assert.equal(skippedToWork.completedWorkCycles, 2);

  // Partial reset keeps phase and completed cycles; full reset clears all
  timer.start();
  timer.tick(120);
  const softReset = timer.reset(false);
  assert.equal(softReset.phase, 'work');
  assert.equal(softReset.status, 'idle');
  assert.equal(softReset.remainingSeconds, 1500);
  assert.equal(softReset.completedWorkCycles, 2);

  const hardReset = timer.reset(true);
  assert.equal(hardReset.phase, 'idle');
  assert.equal(hardReset.status, 'idle');
  assert.equal(hardReset.completedWorkCycles, 0);
});

test('TempoTracker logs habits, tasks, and sessions with deduplication and side effects', () => {
  const tracker = new TempoTracker();
  const habit = tracker.addHabit({
    name: 'Deep Work',
    frequency: 'daily',
    targetMinutesPerDay: 60,
  });

  // Deduplicate and sort habit completion dates
  tracker.logHabitCompletion(habit.id, '2026-12-24');
  tracker.logHabitCompletion(habit.id, '2026-12-22');
  const updatedHabit = tracker.logHabitCompletion(habit.id, '2026-12-24');
  assert.deepEqual(updatedHabit.completions, ['2026-12-22', '2026-12-24']);

  const task = tracker.addTask({
    title: 'Implement core',
    priority: 'high',
    estimatedPomodoros: 3,
    habitId: habit.id,
  });
  assert.equal(task.status, 'todo');

  // Work session increments task completedPomodoros, promotes status, and logs habit date
  tracker.logSession({
    phase: 'work',
    durationMinutes: 25,
    date: '2026-12-23',
    taskId: task.id,
    habitId: habit.id,
    notes: 'First sprint',
  });

  // Break session does not increment task pomodoros or add habit completion date
  tracker.logSession({
    phase: 'short_break',
    durationMinutes: 5,
    date: '2026-12-25',
    taskId: task.id,
    habitId: habit.id,
  });

  const snapshot = tracker.getData();
  assert.equal(snapshot.tasks[0].completedPomodoros, 1);
  assert.equal(snapshot.tasks[0].status, 'in_progress');
  assert.deepEqual(snapshot.habits[0].completions, ['2026-12-22', '2026-12-23', '2026-12-24']);

  const doneTask = tracker.updateTaskStatus(task.id, 'done', new Date('2026-12-25T10:00:00.000Z'));
  assert.equal(doneTask.status, 'done');
  assert.equal(doneTask.completedAt, '2026-12-25T10:00:00.000Z');

  const reopened = tracker.updateTaskStatus(task.id, 'in_progress');
  assert.equal(reopened.completedAt, undefined);

  const archived = tracker.archiveHabit(habit.id);
  assert.equal(archived.archived, true);

  // Unknown references fail with ValidationError
  assert.throws(() => tracker.logHabitCompletion('missing', '2026-12-25'), ValidationError);
  assert.throws(
    () => tracker.logSession({ durationMinutes: 25, taskId: 'missing' }),
    ValidationError,
  );
  assert.throws(
    () => tracker.recordCompletedPomodoro({
      id: 'bad',
      phase: 'work',
      startedAt: '2026-12-25T09:00:00.000Z',
      endedAt: '2026-12-25T09:25:00.000Z',
      durationMinutes: 25,
      completed: true,
      date: '2026-12-25',
      habitId: 'missing',
    }),
    ValidationError,
  );
});

test('TempoTracker removes habits and tasks cleanly and unlinks tasks from deleted habits', () => {
  const tracker = new TempoTracker();
  const habit = tracker.addHabit({ name: 'Deep Work', frequency: 'daily', targetMinutesPerDay: 60 });
  const linkedTask = tracker.addTask({ title: 'Linked Task', habitId: habit.id });
  const otherTask = tracker.addTask({ title: 'Other Task' });

  const removedHabit = tracker.removeHabit(habit.id);
  assert.equal(removedHabit.id, habit.id);

  const afterHabitRemoval = tracker.getData();
  assert.equal(afterHabitRemoval.habits.length, 0);
  const reloadedLinked = afterHabitRemoval.tasks.find((t) => t.id === linkedTask.id);
  assert.ok(reloadedLinked);
  assert.equal(reloadedLinked.habitId, undefined);
  assert.equal(afterHabitRemoval.tasks.length, 2);

  const removedTask = tracker.removeTask(otherTask.id);
  assert.equal(removedTask.id, otherTask.id);
  assert.equal(tracker.getData().tasks.length, 1);

  assert.throws(() => tracker.removeHabit('missing'), ValidationError);
  assert.throws(() => tracker.removeTask('missing'), ValidationError);
});
