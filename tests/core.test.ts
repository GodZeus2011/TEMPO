import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
