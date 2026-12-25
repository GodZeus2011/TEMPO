import type { Habit, Task } from './models/types.ts';

// Temporary seed fixture for early local experimentation (removed in final cleanup).
export const DEBUG_HABITS: readonly Habit[] = [
  {
    id: 'debug-habit-1',
    name: 'Deep Work',
    frequency: 'daily',
    targetMinutesPerDay: 90,
    createdAt: '2026-12-01T09:00:00.000Z',
    archived: false,
    completions: ['2026-12-21', '2026-12-22'],
  },
];

export const DEBUG_TASKS: readonly Task[] = [
  {
    id: 'debug-task-1',
    title: 'Wire storage layer',
    priority: 'high',
    status: 'todo',
    estimatedPomodoros: 3,
    completedPomodoros: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
    habitId: 'debug-habit-1',
  },
];
