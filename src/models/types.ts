export const HABIT_FREQUENCIES = ['daily', 'weekdays', 'weekly'] as const;
export type HabitFrequency = (typeof HABIT_FREQUENCIES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const POMODORO_PHASES = ['idle', 'work', 'short_break', 'long_break'] as const;
export type PomodoroPhase = (typeof POMODORO_PHASES)[number];

export const ACTIVE_POMODORO_PHASES = ['work', 'short_break', 'long_break'] as const;
export type ActivePomodoroPhase = (typeof ACTIVE_POMODORO_PHASES)[number];

export const POMODORO_STATUSES = ['idle', 'running', 'paused', 'completed'] as const;
export type PomodoroStatus = (typeof POMODORO_STATUSES)[number];

export const EXPORT_FORMATS = ['json', 'csv'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export type ISODateString = string;
export type ISOTimestamp = string;

export interface Habit {
  id: string;
  name: string;
  frequency: HabitFrequency;
  targetMinutesPerDay: number;
  createdAt: ISOTimestamp;
  archived: boolean;
  completions: ISODateString[];
}

export interface Task {
  id: string;
  title: string;
  priority: TaskPriority;
  status: TaskStatus;
  estimatedPomodoros: number;
  completedPomodoros: number;
  createdAt: ISOTimestamp;
  completedAt?: ISOTimestamp;
  habitId?: string;
}

export interface PomodoroConfig {
  workMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
}

export interface PomodoroState {
  phase: PomodoroPhase;
  status: PomodoroStatus;
  remainingSeconds: number;
  totalSeconds: number;
  completedWorkCycles: number;
  activeTaskId?: string;
  activeHabitId?: string;
  startedAt?: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

export interface FocusSession {
  id: string;
  phase: ActivePomodoroPhase;
  startedAt: ISOTimestamp;
  endedAt: ISOTimestamp;
  durationMinutes: number;
  completed: boolean;
  date: ISODateString;
  taskId?: string;
  habitId?: string;
  notes?: string;
}

export interface TempoStoreData {
  version: number;
  habits: Habit[];
  tasks: Task[];
  sessions: FocusSession[];
  config: PomodoroConfig;
  updatedAt: ISOTimestamp;
}

export interface ExportPayload {
  format: ExportFormat;
  filename: string;
  content: string;
  recordCount: number;
  exportedAt: ISOTimestamp;
}

export interface DailyTotal {
  date: ISODateString;
  focusMinutes: number;
  sessionCount: number;
  habitsCompleted: number;
}

export interface WeeklySummary {
  weekStart: ISODateString;
  weekEnd: ISODateString;
  totalFocusMinutes: number;
  totalSessions: number;
  totalHabitCompletions: number;
  averageDailyMinutes: number;
  bestDay: DailyTotal | null;
  days: DailyTotal[];
}

export interface StreakMetrics {
  currentStreak: number;
  longestStreak: number;
  totalActiveDays: number;
  lastActiveDate: ISODateString | null;
}

export interface CompletionMetrics {
  completedCount: number;
  totalCount: number;
  rate: number;
}

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface HeatmapCell {
  date: ISODateString;
  dayLabel: string;
  focusMinutes: number;
  level: HeatmapLevel;
}

export interface WeeklyHeatmapData {
  weekStart: ISODateString;
  weekEnd: ISODateString;
  maxMinutes: number;
  cells: HeatmapCell[];
}
