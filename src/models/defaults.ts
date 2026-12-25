import type { PomodoroConfig, PomodoroState, TempoStoreData } from './types.ts';

export const STORE_SCHEMA_VERSION = 1;

export const DEFAULT_POMODORO_CONFIG: Readonly<PomodoroConfig> = Object.freeze({
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
});

export function createEmptyStoreData(now: Date = new Date()): TempoStoreData {
  return {
    version: STORE_SCHEMA_VERSION,
    habits: [],
    tasks: [],
    sessions: [],
    config: { ...DEFAULT_POMODORO_CONFIG },
    updatedAt: now.toISOString(),
  };
}

export function createInitialPomodoroState(
  config: PomodoroConfig = DEFAULT_POMODORO_CONFIG,
  now: Date = new Date(),
): PomodoroState {
  const totalSeconds = config.workMinutes * 60;
  return {
    phase: 'idle',
    status: 'idle',
    remainingSeconds: totalSeconds,
    totalSeconds,
    completedWorkCycles: 0,
    updatedAt: now.toISOString(),
  };
}
