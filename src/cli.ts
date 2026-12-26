#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildWeeklyHeatmapData,
  calculateFocusStreak,
  calculateHabitCompletionRate,
  calculateTaskCompletionRate,
  calculateWeeklySummary,
} from './analytics/index.ts';
import {
  PomodoroTimer,
  TempoTracker,
  ValidationError,
  toISODate,
  validateActivePomodoroPhase,
  validateExportFormat,
  validateHabitFrequency,
  validateISODate,
  validateNonEmptyText,
  validatePositiveInteger,
  validateTaskPriority,
} from './core/index.ts';
import type { Habit, ISODateString, Task } from './models/index.ts';
import { JsonStore } from './storage/index.ts';
import {
  formatClock,
  renderHabitsTable,
  renderPomodoroBanner,
  renderProgressBar,
  renderTasksTable,
  renderWeeklyHeatmap,
  renderWeeklySummary,
  runInteractiveMenu,
} from './ui/index.ts';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  stdin?: NodeJS.ReadableStream;
  isTTY?: boolean;
}

const DEFAULT_IO: CliIO = {
  stdout: (text) => process.stdout.write(`${text}\n`),
  stderr: (text) => process.stderr.write(`${text}\n`),
};

const BOOLEAN_FLAGS = new Set(['help', 'dry-run', 'instant']);

export function getDefaultDataPath(): string {
  return path.join(os.homedir(), '.tempo', 'tempo-data.json');
}

function parseArgs(args: readonly string[]): {
  positional: string[];
  flags: Map<string, string>;
} {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '-h') {
      flags.set('help', 'true');
      continue;
    }
    if (token.startsWith('--')) {
      const raw = token.slice(2);
      const eqIndex = raw.indexOf('=');
      if (eqIndex !== -1) {
        const key = raw.slice(0, eqIndex);
        const value = raw.slice(eqIndex + 1);
        flags.set(key, value);
        continue;
      }
      if (BOOLEAN_FLAGS.has(raw)) {
        flags.set(raw, 'true');
        continue;
      }
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags.set(raw, next);
        i += 1;
      } else {
        flags.set(raw, 'true');
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function findHabitByNameOrId(
  habits: readonly Habit[],
  query: string,
  includeArchived = false,
): Habit {
  const trimmed = validateNonEmptyText(query, 'habit', 120);
  const pool = includeArchived ? habits : habits.filter((h) => !h.archived);
  const byId = pool.find((h) => h.id === trimmed);
  if (byId) {
    return byId;
  }
  const lower = trimmed.toLowerCase();
  const byName = pool.find((h) => h.name.toLowerCase() === lower);
  if (byName) {
    return byName;
  }
  throw new ValidationError('habit', `habit "${trimmed}" not found`);
}

function findTaskByNameOrId(tasks: readonly Task[], query: string): Task {
  const trimmed = validateNonEmptyText(query, 'task', 160);
  const byId = tasks.find((t) => t.id === trimmed);
  if (byId) {
    return byId;
  }
  const lower = trimmed.toLowerCase();
  const byTitle = tasks.find((t) => t.title.toLowerCase() === lower);
  if (byTitle) {
    return byTitle;
  }
  throw new ValidationError('task', `task "${trimmed}" not found`);
}

function formatHelp(): string {
  return [
    'Tempo - Terminal Habit & Focus Tracker',
    '',
    'Usage:',
    '  node src/cli.ts                     Launch interactive TUI menu',
    '  node src/cli.ts <command> [options]',
    '',
    'Global Options:',
    '  --data <path>         Path to JSON store (default: ~/.tempo/tempo-data.json)',
    '  --date YYYY-MM-DD     Override reference date (UTC)',
    '  --help, -h            Show this help message',
    '',
    'Commands:',
    '  habit add "<name>" --freq daily|weekdays|weekly --target <minutes>',
    '  habit done "<name>"',
    '  habit list',
    '  habit remove "<name|id>"            (aliases: delete, rm)',
    '  task add "<title>" --priority high|medium|low --est <pomodoros> [--habit "<name>"]',
    '  task done "<title>"',
    '  task list',
    '  task remove "<title|id>"            (aliases: delete, rm)',
    '  log <minutes> [--task "<title>"] [--habit "<name>"] [--notes "<text>"] [--phase work|short_break|long_break]',
    '  timer start [minutes] [--task "<title>"] [--habit "<name>"] [--notes "<text>"] [--dry-run]',
    '  summary',
    '  export --format csv|json [--out <file>]',
    '',
    'Examples:',
    '  node src/cli.ts',
    '  node src/cli.ts habit add "Deep Work" --freq daily --target 90',
    '  node src/cli.ts habit done "Deep Work"',
    '  node src/cli.ts habit remove "Deep Work"',
    '  node src/cli.ts task add "Ship CLI" --priority high --est 4',
    '  node src/cli.ts task remove "Ship CLI"',
    '  node src/cli.ts log 50 --task "Ship CLI" --habit "Deep Work" --notes "Focused sprint"',
    '  node src/cli.ts timer start 25 --task "Ship CLI"',
    '  node src/cli.ts summary',
    '  node src/cli.ts export --format csv --out sessions.csv',
  ].join('\n');
}

async function runTimerCommand(
  subcommand: string | undefined,
  minutesArg: string | undefined,
  flags: Map<string, string>,
  referenceDate: ISODateString,
  store: JsonStore,
  tracker: TempoTracker,
  io: CliIO,
): Promise<number> {
  if (subcommand !== 'start') {
    throw new ValidationError(
      'timer',
      'usage: timer start [minutes] [--task "<title>"] [--habit "<name>"] [--notes "<text>"] [--dry-run]',
    );
  }

  const data = tracker.getData();
  const minutes =
    minutesArg !== undefined
      ? validatePositiveInteger(Number(minutesArg), 'minutes', 180)
      : data.config.workMinutes;

  const task = flags.has('task') ? findTaskByNameOrId(data.tasks, flags.get('task')!) : undefined;
  const habit = flags.has('habit')
    ? findHabitByNameOrId(data.habits, flags.get('habit')!)
    : undefined;
  const notes = flags.has('notes')
    ? validateNonEmptyText(flags.get('notes')!, 'notes', 500)
    : undefined;
  const isInstant = flags.has('dry-run') || flags.has('instant');

  const timerClock = flags.has('date')
    ? new Date(`${referenceDate}T12:00:00.000Z`)
    : new Date();
  const timer = new PomodoroTimer(
    { ...data.config, workMinutes: minutes },
    () => timerClock,
  );
  const startedState = timer.start({
    taskId: task?.id,
    habitId: habit?.id,
    phase: 'work',
  });
  io.stdout(renderPomodoroBanner(startedState));

  if (isInstant) {
    const result = timer.tick(minutes * 60);
    if (result.completedSession !== null) {
      const session =
        notes !== undefined
          ? { ...result.completedSession, notes }
          : result.completedSession;
      tracker.recordCompletedPomodoro(session);
      await store.save(tracker.getData());
    }
    io.stdout(renderPomodoroBanner(result.state));
    io.stdout(`Completed and saved ${minutes}m focus session on ${referenceDate}.`);
    return 0;
  }

  const totalSeconds = minutes * 60;
  let elapsedSeconds = 0;
  let settled = false;
  const isTty = io === DEFAULT_IO && process.stdout.isTTY === true;

  io.stdout('Press Ctrl+C to stop and save elapsed focus time.');

  return await new Promise<number>((resolve, reject) => {
    const cleanup = (): void => {
      clearInterval(interval);
      process.removeListener('SIGINT', onSigint);
    };

    const onSigint = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      if (isTty) {
        process.stdout.write('\n');
      }
      if (elapsedSeconds > 0) {
        const loggedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
        tracker.logSession({
          phase: 'work',
          durationMinutes: loggedMinutes,
          completed: false,
          date: toISODate(new Date()),
          taskId: task?.id,
          habitId: habit?.id,
          notes,
        });
        store
          .save(tracker.getData())
          .then(() => {
            io.stdout(
              `Timer stopped after ${formatClock(elapsedSeconds)}. Saved partial session (${loggedMinutes}m).`,
            );
            resolve(0);
          })
          .catch(reject);
      } else {
        io.stdout('Timer cancelled before any elapsed time.');
        resolve(0);
      }
    };

    process.once('SIGINT', onSigint);

    const interval = setInterval(() => {
      if (settled) {
        return;
      }
      elapsedSeconds += 1;
      const tickResult = timer.tick(1);
      const line = `[TIMER] ${formatClock(tickResult.state.remainingSeconds)} remaining ${renderProgressBar(elapsedSeconds, totalSeconds, 20)}`;
      if (isTty) {
        process.stdout.write(`\r${line}`);
      } else {
        io.stdout(line);
      }

      if (tickResult.completedSession !== null) {
        settled = true;
        cleanup();
        if (isTty) {
          process.stdout.write('\n');
        }
        const session =
          notes !== undefined
            ? { ...tickResult.completedSession, notes }
            : tickResult.completedSession;
        tracker.recordCompletedPomodoro(session);
        store
          .save(tracker.getData())
          .then(() => {
            io.stdout(renderPomodoroBanner(tickResult.state));
            io.stdout(`Completed and saved ${minutes}m focus session.`);
            resolve(0);
          })
          .catch(reject);
      }
    }, 1000);
  });
}

export async function runCli(
  argv: readonly string[],
  io: CliIO = DEFAULT_IO,
): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  const rawCommand = positional[0];

  if (flags.has('help') || rawCommand === 'help') {
    io.stdout(formatHelp());
    return 0;
  }

  try {
    const dataPath = flags.has('data')
      ? path.resolve(flags.get('data')!)
      : getDefaultDataPath();
    const store = new JsonStore(dataPath);
    const referenceDate = flags.has('date')
      ? validateISODate(flags.get('date')!, 'date')
      : toISODate(new Date());

    if (rawCommand === undefined) {
      return await runInteractiveMenu({
        store,
        referenceDate,
        input: io.stdin ?? process.stdin,
        write: (chunk) => {
          if (io === DEFAULT_IO) {
            process.stdout.write(chunk);
          } else {
            const clean = chunk.replace(/\n$/, '');
            if (clean.length > 0) {
              io.stdout(clean);
            }
          }
        },
        writeLine: io.stdout,
        isTTY: io.isTTY,
      });
    }

    const loaded = await store.load();
    const tracker = new TempoTracker(loaded.data);

    switch (rawCommand) {
      case 'habit': {
        const subcommand = positional[1];
        if (subcommand === 'add') {
          const name = positional.slice(2).join(' ');
          const freqRaw = flags.get('freq') ?? flags.get('frequency') ?? 'daily';
          const frequency = validateHabitFrequency(freqRaw);
          const targetMinutesPerDay = flags.has('target')
            ? validatePositiveInteger(Number(flags.get('target')), 'target', 1440)
            : 30;
          const habit = tracker.addHabit({ name, frequency, targetMinutesPerDay });
          await store.save(tracker.getData());
          io.stdout(
            `Added habit "${habit.name}" (${habit.frequency}, ${habit.targetMinutesPerDay}m/day)`,
          );
          return 0;
        }
        if (subcommand === 'done') {
          const query = positional.slice(2).join(' ');
          const habit = findHabitByNameOrId(tracker.getData().habits, query);
          tracker.logHabitCompletion(habit.id, referenceDate);
          await store.save(tracker.getData());
          io.stdout(`Marked habit "${habit.name}" done for ${referenceDate}`);
          return 0;
        }
        if (subcommand === 'list') {
          const habits = tracker.getData().habits;
          if (habits.filter((h) => !h.archived).length === 0) {
            io.stdout('No habits tracked yet.');
          } else {
            io.stdout(renderHabitsTable(habits, referenceDate));
          }
          return 0;
        }
        if (subcommand === 'remove' || subcommand === 'delete' || subcommand === 'rm') {
          const query = positional.slice(2).join(' ');
          const habit = findHabitByNameOrId(tracker.getData().habits, query, true);
          tracker.removeHabit(habit.id);
          await store.save(tracker.getData());
          io.stdout(`Removed habit "${habit.name}"`);
          return 0;
        }
        throw new ValidationError('habit', 'usage: habit <add|done|list|remove>');
      }
      case 'task': {
        const subcommand = positional[1];
        if (subcommand === 'add') {
          const title = positional.slice(2).join(' ');
          const priority = validateTaskPriority(flags.get('priority') ?? 'medium');
          const estRaw = flags.get('est') ?? flags.get('pomodoros');
          const estimatedPomodoros =
            estRaw !== undefined
              ? validatePositiveInteger(Number(estRaw), 'est', 100)
              : 1;
          const habit = flags.has('habit')
            ? findHabitByNameOrId(tracker.getData().habits, flags.get('habit')!)
            : undefined;
          const task = tracker.addTask({
            title,
            priority,
            estimatedPomodoros,
            habitId: habit?.id,
          });
          await store.save(tracker.getData());
          io.stdout(
            `Added task "${task.title}" (${task.priority}, est ${task.estimatedPomodoros} pomodoros)`,
          );
          return 0;
        }
        if (subcommand === 'done') {
          const query = positional.slice(2).join(' ');
          const task = findTaskByNameOrId(tracker.getData().tasks, query);
          tracker.updateTaskStatus(task.id, 'done');
          await store.save(tracker.getData());
          io.stdout(`Completed task "${task.title}"`);
          return 0;
        }
        if (subcommand === 'list') {
          const tasks = tracker.getData().tasks;
          if (tasks.length === 0) {
            io.stdout('No tasks tracked yet.');
          } else {
            io.stdout(renderTasksTable(tasks));
          }
          return 0;
        }
        if (subcommand === 'remove' || subcommand === 'delete' || subcommand === 'rm') {
          const query = positional.slice(2).join(' ');
          const task = findTaskByNameOrId(tracker.getData().tasks, query);
          tracker.removeTask(task.id);
          await store.save(tracker.getData());
          io.stdout(`Removed task "${task.title}"`);
          return 0;
        }
        throw new ValidationError('task', 'usage: task <add|done|list|remove>');
      }
      case 'log': {
        const durationMinutes = validatePositiveInteger(
          Number(positional[1]),
          'minutes',
          1440,
        );
        const phase = validateActivePomodoroPhase(flags.get('phase') ?? 'work');
        const data = tracker.getData();
        const task = flags.has('task')
          ? findTaskByNameOrId(data.tasks, flags.get('task')!)
          : undefined;
        const habit = flags.has('habit')
          ? findHabitByNameOrId(data.habits, flags.get('habit')!)
          : undefined;
        const notes = flags.get('notes');
        const session = tracker.logSession({
          phase,
          durationMinutes,
          date: referenceDate,
          taskId: task?.id,
          habitId: habit?.id,
          notes,
        });
        await store.save(tracker.getData());
        io.stdout(`Logged ${session.durationMinutes}m ${session.phase} session on ${session.date}`);
        return 0;
      }
      case 'timer': {
        return await runTimerCommand(
          positional[1],
          positional[2],
          flags,
          referenceDate,
          store,
          tracker,
          io,
        );
      }
      case 'summary': {
        const data = tracker.getData();
        const summary = calculateWeeklySummary(data.sessions, data.habits, referenceDate);
        const focusStreak = calculateFocusStreak(data.sessions, referenceDate);
        const habitRate = calculateHabitCompletionRate(
          data.habits,
          summary.weekStart,
          summary.weekEnd,
        );
        const taskRate = calculateTaskCompletionRate(data.tasks);
        const heatmap = buildWeeklyHeatmapData(data.sessions, referenceDate);
        io.stdout(renderWeeklySummary(summary, focusStreak, habitRate, taskRate));
        io.stdout('');
        io.stdout(renderWeeklyHeatmap(heatmap));
        return 0;
      }
      case 'export': {
        const format = validateExportFormat(flags.get('format') ?? positional[1] ?? 'json');
        const outPath = flags.get('out');
        const payload = await store.exportData(tracker.getData(), format, outPath);
        if (outPath !== undefined) {
          io.stdout(`Exported ${payload.recordCount} records to ${path.resolve(outPath)}`);
        } else {
          io.stdout(payload.content);
        }
        return 0;
      }
      default: {
        io.stderr(`Unknown command: ${rawCommand}`);
        io.stderr('Run with --help to see available commands.');
        return 1;
      }
    }
  } catch (error) {
    if (error instanceof ValidationError) {
      io.stderr(`Validation error: ${error.message}`);
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Error: ${message}`);
    return 1;
  }
}

function resolveEntryUrl(entryPath: string): string {
  try {
    return pathToFileURL(realpathSync(entryPath)).href;
  } catch {
    return pathToFileURL(path.resolve(entryPath)).href;
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.platform === 'win32'
    ? resolveEntryUrl(process.argv[1]).toLowerCase() === import.meta.url.toLowerCase()
    : resolveEntryUrl(process.argv[1]) === import.meta.url);

if (isDirectRun) {
  const exitCode = await runCli(process.argv.slice(2));
  process.exitCode = exitCode;
}
