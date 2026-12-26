import {
  ACTIVE_POMODORO_PHASES,
  EXPORT_FORMATS,
  HABIT_FREQUENCIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../models/index.ts';
import type {
  ActivePomodoroPhase,
  ExportFormat,
  HabitFrequency,
  ISODateString,
  PomodoroConfig,
  TaskPriority,
  TaskStatus,
} from '../models/index.ts';

export class ValidationError extends Error {
  public readonly field: string;

  constructor(field: string, message: string) {
    super(`${field}: ${message}`);
    this.name = 'ValidationError';
    this.field = field;
  }
}

export function toISODate(date: Date): ISODateString {
  return date.toISOString().slice(0, 10);
}

export function validateNonEmptyText(value: string, field: string, maxLength = 200): string {
  if (typeof value !== 'string') {
    throw new ValidationError(field, 'must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(field, 'must not be empty');
  }
  if (trimmed.length > maxLength) {
    throw new ValidationError(field, `must be at most ${maxLength} characters`);
  }
  return trimmed;
}

export function validatePositiveInteger(value: number, field: string, max = 1440): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new ValidationError(field, 'must be a positive integer');
  }
  if (value > max) {
    throw new ValidationError(field, `must be at most ${max}`);
  }
  return value;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function validateISODate(value: string, field = 'date'): ISODateString {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) {
    throw new ValidationError(field, 'must match YYYY-MM-DD');
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    throw new ValidationError(field, `invalid calendar date "${value}"`);
  }
  return value;
}

function validateEnum<T extends string>(
  value: string,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new ValidationError(field, `must be one of: ${allowed.join(', ')}`);
}

export function validateHabitFrequency(value: string): HabitFrequency {
  return validateEnum(value, HABIT_FREQUENCIES, 'frequency');
}

export function validateTaskPriority(value: string): TaskPriority {
  return validateEnum(value, TASK_PRIORITIES, 'priority');
}

export function validateTaskStatus(value: string): TaskStatus {
  return validateEnum(value, TASK_STATUSES, 'status');
}

export function validateActivePomodoroPhase(value: string): ActivePomodoroPhase {
  return validateEnum(value, ACTIVE_POMODORO_PHASES, 'phase');
}

export function validateExportFormat(value: string): ExportFormat {
  return validateEnum(value, EXPORT_FORMATS, 'format');
}

export function validatePomodoroConfig(config: PomodoroConfig): PomodoroConfig {
  return {
    workMinutes: validatePositiveInteger(config.workMinutes, 'workMinutes', 180),
    shortBreakMinutes: validatePositiveInteger(config.shortBreakMinutes, 'shortBreakMinutes', 60),
    longBreakMinutes: validatePositiveInteger(config.longBreakMinutes, 'longBreakMinutes', 120),
    cyclesBeforeLongBreak: validatePositiveInteger(
      config.cyclesBeforeLongBreak,
      'cyclesBeforeLongBreak',
      12,
    ),
  };
}
