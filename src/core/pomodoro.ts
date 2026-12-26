import { randomUUID } from 'node:crypto';
import { DEFAULT_POMODORO_CONFIG, createInitialPomodoroState } from '../models/index.ts';
import type {
  ActivePomodoroPhase,
  FocusSession,
  PomodoroConfig,
  PomodoroState,
} from '../models/index.ts';
import {
  ValidationError,
  toISODate,
  validateActivePomodoroPhase,
  validatePomodoroConfig,
  validatePositiveInteger,
} from './validation.ts';

export interface StartTimerOptions {
  taskId?: string;
  habitId?: string;
  phase?: ActivePomodoroPhase;
}

export interface TickResult {
  state: PomodoroState;
  completedSession: FocusSession | null;
}

export class PomodoroTimer {
  private readonly config: PomodoroConfig;
  private readonly now: () => Date;
  private state: PomodoroState;

  constructor(
    config: PomodoroConfig = DEFAULT_POMODORO_CONFIG,
    now: () => Date = () => new Date(),
    initialState?: PomodoroState,
  ) {
    this.config = validatePomodoroConfig(config);
    this.now = now;
    this.state = initialState
      ? { ...initialState }
      : createInitialPomodoroState(this.config, this.now());
  }

  private getPhaseSeconds(phase: ActivePomodoroPhase): number {
    if (phase === 'work') {
      return this.config.workMinutes * 60;
    }
    if (phase === 'short_break') {
      return this.config.shortBreakMinutes * 60;
    }
    return this.config.longBreakMinutes * 60;
  }

  getConfig(): PomodoroConfig {
    return { ...this.config };
  }

  getState(): PomodoroState {
    return { ...this.state };
  }

  getNextPhase(): ActivePomodoroPhase {
    if (this.state.phase === 'idle') {
      return 'work';
    }
    if (this.state.phase === 'work') {
      if (
        this.state.completedWorkCycles > 0 &&
        this.state.completedWorkCycles % this.config.cyclesBeforeLongBreak === 0
      ) {
        return 'long_break';
      }
      return 'short_break';
    }
    return 'work';
  }

  start(options: StartTimerOptions = {}): PomodoroState {
    if (this.state.status === 'running' || this.state.status === 'paused') {
      throw new ValidationError(
        'status',
        `cannot start timer while status is "${this.state.status}"`,
      );
    }

    const phase: ActivePomodoroPhase =
      options.phase !== undefined
        ? validateActivePomodoroPhase(options.phase)
        : this.state.status === 'completed'
          ? this.getNextPhase()
          : this.state.phase === 'idle'
            ? 'work'
            : this.state.phase;

    const totalSeconds = this.getPhaseSeconds(phase);
    const timestamp = this.now().toISOString();

    const nextState: PomodoroState = {
      phase,
      status: 'running',
      remainingSeconds: totalSeconds,
      totalSeconds,
      completedWorkCycles: this.state.completedWorkCycles,
      startedAt: timestamp,
      updatedAt: timestamp,
    };

    const activeTaskId = options.taskId ?? this.state.activeTaskId;
    const activeHabitId = options.habitId ?? this.state.activeHabitId;
    if (activeTaskId !== undefined) {
      nextState.activeTaskId = activeTaskId;
    }
    if (activeHabitId !== undefined) {
      nextState.activeHabitId = activeHabitId;
    }

    this.state = nextState;
    return this.getState();
  }

  pause(): PomodoroState {
    if (this.state.status !== 'running') {
      throw new ValidationError(
        'status',
        `cannot pause timer while status is "${this.state.status}"`,
      );
    }
    this.state = {
      ...this.state,
      status: 'paused',
      updatedAt: this.now().toISOString(),
    };
    return this.getState();
  }

  resume(): PomodoroState {
    if (this.state.status !== 'paused') {
      throw new ValidationError(
        'status',
        `cannot resume timer while status is "${this.state.status}"`,
      );
    }
    this.state = {
      ...this.state,
      status: 'running',
      updatedAt: this.now().toISOString(),
    };
    return this.getState();
  }

  tick(seconds = 1): TickResult {
    const step = validatePositiveInteger(seconds, 'seconds', 86400);
    if (this.state.status !== 'running' || this.state.phase === 'idle') {
      return {
        state: this.getState(),
        completedSession: null,
      };
    }

    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const remainingSeconds = Math.max(0, this.state.remainingSeconds - step);

    if (remainingSeconds > 0) {
      this.state = {
        ...this.state,
        remainingSeconds,
        updatedAt: nowIso,
      };
      return {
        state: this.getState(),
        completedSession: null,
      };
    }

    const finishedPhase = this.state.phase;
    const completedWorkCycles =
      finishedPhase === 'work'
        ? this.state.completedWorkCycles + 1
        : this.state.completedWorkCycles;

    const session: FocusSession = {
      id: randomUUID(),
      phase: finishedPhase,
      startedAt: this.state.startedAt ?? nowIso,
      endedAt: nowIso,
      durationMinutes: Math.max(1, Math.round(this.state.totalSeconds / 60)),
      completed: true,
      date: toISODate(nowDate),
    };
    if (this.state.activeTaskId !== undefined) {
      session.taskId = this.state.activeTaskId;
    }
    if (this.state.activeHabitId !== undefined) {
      session.habitId = this.state.activeHabitId;
    }

    this.state = {
      ...this.state,
      status: 'completed',
      remainingSeconds: 0,
      completedWorkCycles,
      updatedAt: nowIso,
    };

    return {
      state: this.getState(),
      completedSession: session,
    };
  }

  advance(autoStart = false): PomodoroState {
    const nextPhase = this.getNextPhase();
    const totalSeconds = this.getPhaseSeconds(nextPhase);
    const nowIso = this.now().toISOString();

    const nextState: PomodoroState = {
      phase: nextPhase,
      status: autoStart ? 'running' : 'idle',
      remainingSeconds: totalSeconds,
      totalSeconds,
      completedWorkCycles: this.state.completedWorkCycles,
      updatedAt: nowIso,
    };

    if (autoStart) {
      nextState.startedAt = nowIso;
    }
    if (this.state.activeTaskId !== undefined) {
      nextState.activeTaskId = this.state.activeTaskId;
    }
    if (this.state.activeHabitId !== undefined) {
      nextState.activeHabitId = this.state.activeHabitId;
    }

    this.state = nextState;
    return this.getState();
  }

  skip(): PomodoroState {
    const nextPhase: ActivePomodoroPhase =
      this.state.phase === 'short_break' || this.state.phase === 'long_break'
        ? 'work'
        : 'short_break';
    const totalSeconds = this.getPhaseSeconds(nextPhase);
    const nowIso = this.now().toISOString();

    const nextState: PomodoroState = {
      phase: nextPhase,
      status: 'idle',
      remainingSeconds: totalSeconds,
      totalSeconds,
      completedWorkCycles: this.state.completedWorkCycles,
      updatedAt: nowIso,
    };
    if (this.state.activeTaskId !== undefined) {
      nextState.activeTaskId = this.state.activeTaskId;
    }
    if (this.state.activeHabitId !== undefined) {
      nextState.activeHabitId = this.state.activeHabitId;
    }

    this.state = nextState;
    return this.getState();
  }

  reset(fullReset = false): PomodoroState {
    const nowDate = this.now();
    if (fullReset) {
      this.state = createInitialPomodoroState(this.config, nowDate);
      return this.getState();
    }

    const totalSeconds =
      this.state.phase === 'idle' ? this.config.workMinutes * 60 : this.getPhaseSeconds(this.state.phase);
    const nextState: PomodoroState = {
      phase: this.state.phase,
      status: 'idle',
      remainingSeconds: totalSeconds,
      totalSeconds,
      completedWorkCycles: this.state.completedWorkCycles,
      updatedAt: nowDate.toISOString(),
    };
    if (this.state.activeTaskId !== undefined) {
      nextState.activeTaskId = this.state.activeTaskId;
    }
    if (this.state.activeHabitId !== undefined) {
      nextState.activeHabitId = this.state.activeHabitId;
    }

    this.state = nextState;
    return this.getState();
  }
}
