import { randomUUID } from 'node:crypto';
import { createEmptyStoreData } from '../models/index.ts';
import type {
  ActivePomodoroPhase,
  FocusSession,
  Habit,
  HabitFrequency,
  ISODateString,
  ISOTimestamp,
  Task,
  TaskPriority,
  TaskStatus,
  TempoStoreData,
} from '../models/index.ts';
import {
  ValidationError,
  toISODate,
  validateActivePomodoroPhase,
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

export interface LogSessionInput {
  phase?: ActivePomodoroPhase;
  durationMinutes: number;
  startedAt?: ISOTimestamp;
  endedAt?: ISOTimestamp;
  date?: ISODateString;
  completed?: boolean;
  taskId?: string;
  habitId?: string;
  notes?: string;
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

  private applyWorkSessionSideEffects(session: FocusSession): void {
    if (session.phase !== 'work' || !session.completed) {
      return;
    }
    if (session.taskId !== undefined) {
      const task = this.data.tasks.find((t) => t.id === session.taskId);
      if (task) {
        task.completedPomodoros += 1;
        if (task.status === 'todo') {
          task.status = 'in_progress';
        }
      }
    }
    if (session.habitId !== undefined) {
      const habit = this.data.habits.find((h) => h.id === session.habitId);
      if (habit) {
        habit.completions = dedupeAndSortDates([...habit.completions, session.date]);
      }
    }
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

  removeHabit(habitId: string): Habit {
    const index = this.data.habits.findIndex((h) => h.id === habitId);
    if (index === -1) {
      throw new ValidationError('habitId', `habit "${habitId}" not found`);
    }
    const [removed] = this.data.habits.splice(index, 1);
    for (const task of this.data.tasks) {
      if (task.habitId === habitId) {
        delete task.habitId;
      }
    }
    this.data.updatedAt = new Date().toISOString();
    return { ...removed, completions: [...removed.completions] };
  }

  removeTask(taskId: string): Task {
    const index = this.data.tasks.findIndex((t) => t.id === taskId);
    if (index === -1) {
      throw new ValidationError('taskId', `task "${taskId}" not found`);
    }
    const [removed] = this.data.tasks.splice(index, 1);
    this.data.updatedAt = new Date().toISOString();
    return { ...removed };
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

  logSession(input: LogSessionInput): FocusSession {
    const nowDate = input.now ?? new Date();
    const phase = validateActivePomodoroPhase(input.phase ?? 'work');
    const durationMinutes = validatePositiveInteger(input.durationMinutes, 'durationMinutes', 1440);
    const date = input.date !== undefined ? validateISODate(input.date, 'date') : toISODate(nowDate);
    const completed = input.completed ?? true;

    if (input.taskId !== undefined) {
      this.findTask(input.taskId);
    }
    if (input.habitId !== undefined) {
      this.findHabit(input.habitId);
    }

    const endedAt =
      input.endedAt ??
      (input.date !== undefined ? `${date}T12:00:00.000Z` : nowDate.toISOString());
    const startedAt =
      input.startedAt ??
      new Date(Date.parse(endedAt) - durationMinutes * 60_000).toISOString();

    const session: FocusSession = {
      id: randomUUID(),
      phase,
      startedAt,
      endedAt,
      durationMinutes,
      completed,
      date,
    };
    if (input.taskId !== undefined) {
      session.taskId = input.taskId;
    }
    if (input.habitId !== undefined) {
      session.habitId = input.habitId;
    }
    if (input.notes !== undefined) {
      session.notes = validateNonEmptyText(input.notes, 'notes', 500);
    }

    this.data.sessions.push(session);
    this.applyWorkSessionSideEffects(session);
    this.data.updatedAt = nowDate.toISOString();
    return { ...session };
  }

  recordCompletedPomodoro(session: FocusSession): FocusSession {
    const phase = validateActivePomodoroPhase(session.phase);
    const durationMinutes = validatePositiveInteger(
      session.durationMinutes,
      'durationMinutes',
      1440,
    );
    const date = validateISODate(session.date, 'date');
    if (session.taskId !== undefined) {
      this.findTask(session.taskId);
    }
    if (session.habitId !== undefined) {
      this.findHabit(session.habitId);
    }

    const recorded: FocusSession = {
      ...session,
      phase,
      durationMinutes,
      date,
    };
    this.data.sessions.push(recorded);
    this.applyWorkSessionSideEffects(recorded);
    this.data.updatedAt = new Date().toISOString();
    return { ...recorded };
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
