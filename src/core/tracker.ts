import { randomUUID } from 'node:crypto';
import { createEmptyStoreData } from '../models/index.ts';
import type {
  Habit,
  HabitFrequency,
  ISODateString,
  Task,
  TaskPriority,
  TaskStatus,
  TempoStoreData,
} from '../models/index.ts';
import {
  ValidationError,
  toISODate,
  validateHabitFrequency,
  validateISODate,
  validateNonEmptyText,
  validatePositiveInteger,
  validateTaskPriority,
  validateTaskStatus,
} from './validation.ts';

export interface AddHabitInput {
  name: string;
  frequency?: HabitFrequency;
  targetMinutesPerDay?: number;
  now?: Date;
}

export interface AddTaskInput {
  title: string;
  priority?: TaskPriority;
  estimatedPomodoros?: number;
  habitId?: string;
  now?: Date;
}

function dedupeAndSortDates(dates: readonly ISODateString[]): ISODateString[] {
  return Array.from(new Set(dates)).sort();
}

export class TempoTracker {
  private readonly data: TempoStoreData;

  constructor(initialData?: TempoStoreData) {
    if (initialData === undefined) {
      this.data = createEmptyStoreData();
    } else {
      this.data = {
        ...initialData,
        config: { ...initialData.config },
        habits: initialData.habits.map((h) => ({ ...h, completions: [...h.completions] })),
        tasks: initialData.tasks.map((t) => ({ ...t })),
        sessions: initialData.sessions.map((s) => ({ ...s })),
      };
    }
  }

  private findHabit(habitId: string): Habit {
    const habit = this.data.habits.find((h) => h.id === habitId);
    if (!habit) {
      throw new ValidationError('habitId', `habit "${habitId}" not found`);
    }
    return habit;
  }

  private findTask(taskId: string): Task {
    const task = this.data.tasks.find((t) => t.id === taskId);
    if (!task) {
      throw new ValidationError('taskId', `task "${taskId}" not found`);
    }
    return task;
  }

  addHabit(input: AddHabitInput): Habit {
    const nowDate = input.now ?? new Date();
    const habit: Habit = {
      id: randomUUID(),
      name: validateNonEmptyText(input.name, 'name', 120),
      frequency: validateHabitFrequency(input.frequency ?? 'daily'),
      targetMinutesPerDay: validatePositiveInteger(
        input.targetMinutesPerDay ?? 30,
        'targetMinutesPerDay',
        1440,
      ),
      createdAt: nowDate.toISOString(),
      archived: false,
      completions: [],
    };
    this.data.habits.push(habit);
    this.data.updatedAt = nowDate.toISOString();
    return { ...habit, completions: [...habit.completions] };
  }

  logHabitCompletion(habitId: string, date?: ISODateString): Habit {
    const habit = this.findHabit(habitId);
    const validDate = date !== undefined ? validateISODate(date, 'date') : toISODate(new Date());
    habit.completions = dedupeAndSortDates([...habit.completions, validDate]);
    this.data.updatedAt = new Date().toISOString();
    return { ...habit, completions: [...habit.completions] };
  }

  archiveHabit(habitId: string): Habit {
    const habit = this.findHabit(habitId);
    habit.archived = true;
    this.data.updatedAt = new Date().toISOString();
    return { ...habit, completions: [...habit.completions] };
  }

  addTask(input: AddTaskInput): Task {
    const nowDate = input.now ?? new Date();
    if (input.habitId !== undefined) {
      this.findHabit(input.habitId);
    }
    const task: Task = {
      id: randomUUID(),
      title: validateNonEmptyText(input.title, 'title', 160),
      priority: validateTaskPriority(input.priority ?? 'medium'),
      status: 'todo',
      estimatedPomodoros: validatePositiveInteger(
        input.estimatedPomodoros ?? 1,
        'estimatedPomodoros',
        100,
      ),
      completedPomodoros: 0,
      createdAt: nowDate.toISOString(),
    };
    if (input.habitId !== undefined) {
      task.habitId = input.habitId;
    }
    this.data.tasks.push(task);
    this.data.updatedAt = nowDate.toISOString();
    return { ...task };
  }

  updateTaskStatus(taskId: string, status: TaskStatus, now: Date = new Date()): Task {
    const task = this.findTask(taskId);
    const validStatus = validateTaskStatus(status);
    task.status = validStatus;
    const nowIso = now.toISOString();
    if (validStatus === 'done') {
      task.completedAt = nowIso;
    } else {
      delete task.completedAt;
    }
    this.data.updatedAt = nowIso;
    return { ...task };
  }

  getData(): TempoStoreData {
    return {
      ...this.data,
      config: { ...this.data.config },
      habits: this.data.habits.map((h) => ({ ...h, completions: [...h.completions] })),
      tasks: this.data.tasks.map((t) => ({ ...t })),
      sessions: this.data.sessions.map((s) => ({ ...s })),
    };
  }
}
