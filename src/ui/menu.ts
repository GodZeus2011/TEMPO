import readline from 'node:readline';
import {
  buildWeeklyHeatmapData,
  calculateDailyTotals,
  calculateFocusStreak,
  calculateHabitCompletionRate,
  calculateTaskCompletionRate,
  calculateWeeklySummary,
} from '../analytics/index.ts';
import {
  PomodoroTimer,
  TempoTracker,
  ValidationError,
  validateHabitFrequency,
  validateNonEmptyText,
  validatePositiveInteger,
  validateTaskPriority,
} from '../core/index.ts';
import type {
  Habit,
  HabitFrequency,
  ISODateString,
  Task,
  TaskPriority,
  TempoStoreData,
} from '../models/index.ts';
import type { JsonStore } from '../storage/index.ts';
import {
  formatClock,
  formatDuration,
  renderHabitsTable,
  renderPomodoroBanner,
  renderProgressBar,
  renderTasksTable,
  renderWeeklyHeatmap,
  renderWeeklySummary,
} from './formatters.ts';

const ANSI_CLEAR = '\x1b[2J\x1b[H';
const ANSI_HIDE_CURSOR = '\x1b[?25l';
const ANSI_SHOW_CURSOR = '\x1b[?25h';
const ANSI_BOLD = '\x1b[1m';
const ANSI_CYAN = '\x1b[1;36m';
const ANSI_DIM = '\x1b[2m';
const ANSI_RESET = '\x1b[0m';
const ABORT_SENTINEL = '__ABORT__';

export interface MenuOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

export interface InteractiveMenuOptions {
  store: JsonStore;
  referenceDate: ISODateString;
  input?: NodeJS.ReadableStream;
  write?: (chunk: string) => void;
  writeLine?: (line: string) => void;
  isTTY?: boolean;
}

interface SelectConfig {
  header?: string;
  allowQuitShortcut?: boolean;
  allowEscapeBack?: boolean;
  footerHint?: string;
}

interface KeypressInfo {
  name?: string;
  ctrl?: boolean;
  meta?: boolean;
  sequence?: string;
}

class TerminalSession {
  private readonly input: NodeJS.ReadableStream;
  private readonly writeFn: (chunk: string) => void;
  private readonly writeLineFn: (line: string) => void;
  private readonly tty: boolean;
  private readonly lineQueue: string[];
  private readonly lineWaiters: Array<(line: string | null) => void>;
  private rl: readline.Interface | null;
  private closed: boolean;
  private keypressInitialized: boolean;

  constructor(
    input: NodeJS.ReadableStream,
    writeFn: (chunk: string) => void,
    writeLineFn: (line: string) => void,
    tty: boolean,
  ) {
    this.input = input;
    this.writeFn = writeFn;
    this.writeLineFn = writeLineFn;
    this.tty = tty;
    this.lineQueue = [];
    this.lineWaiters = [];
    this.rl = null;
    this.closed = false;
    this.keypressInitialized = false;

    if (!this.tty) {
      const iface = readline.createInterface({
        input: this.input,
        crlfDelay: Infinity,
      });
      iface.on('line', (line) => {
        const waiter = this.lineWaiters.shift();
        if (waiter) {
          waiter(line);
        } else {
          this.lineQueue.push(line);
        }
      });
      iface.on('close', () => {
        this.closed = true;
        while (this.lineWaiters.length > 0) {
          const waiter = this.lineWaiters.shift();
          waiter?.(null);
        }
      });
      this.rl = iface;
    }
  }

  isTTY(): boolean {
    return this.tty;
  }

  write(chunk: string): void {
    this.writeFn(chunk);
  }

  writeLine(line: string): void {
    this.writeLineFn(line);
  }

  clearScreen(): void {
    if (this.tty) {
      this.writeFn(ANSI_CLEAR);
    }
  }

  private ensureKeypressEvents(): void {
    if (!this.keypressInitialized) {
      readline.emitKeypressEvents(this.input);
      this.keypressInitialized = true;
    }
  }

  private setRawMode(enabled: boolean): void {
    const stream = this.input as NodeJS.ReadStream;
    if (this.tty && typeof stream.setRawMode === 'function') {
      stream.setRawMode(enabled);
    }
  }

  private readQueuedLine(): Promise<string | null> {
    if (this.lineQueue.length > 0) {
      return Promise.resolve(this.lineQueue.shift()!);
    }
    if (this.closed) {
      return Promise.resolve(null);
    }
    return new Promise<string | null>((resolve) => {
      this.lineWaiters.push(resolve);
    });
  }

  private renderRawMenu<T extends string>(
    title: string,
    options: readonly MenuOption<T>[],
    selectedIndex: number,
    config: SelectConfig,
  ): void {
    const lines: string[] = [];
    if (config.header) {
      lines.push(config.header);
      lines.push('');
    }
    lines.push(`${ANSI_BOLD}${title}${ANSI_RESET}`);
    lines.push('');
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const num = `${i + 1}.`;
      const hint = opt.hint ? ` ${ANSI_DIM}(${opt.hint})${ANSI_RESET}` : '';
      if (i === selectedIndex) {
        lines.push(`${ANSI_CYAN}> ${num} ${opt.label}${ANSI_RESET}${hint}`);
      } else {
        lines.push(`  ${num} ${opt.label}${hint}`);
      }
    }
    lines.push('');
    const defaultHint = config.allowQuitShortcut
      ? `Use Up/Down + Enter, 1-${Math.min(options.length, 9)}, or q to quit`
      : config.allowEscapeBack
        ? `Use Up/Down + Enter, 1-${Math.min(options.length, 9)}, or Esc to go back`
        : `Use Up/Down + Enter or 1-${Math.min(options.length, 9)}`;
    lines.push(`${ANSI_DIM}${config.footerHint ?? defaultHint}${ANSI_RESET}`);
    this.writeFn(`${ANSI_CLEAR}${lines.join('\n')}\n`);
  }

  async select<T extends string>(
    title: string,
    options: readonly MenuOption<T>[],
    config: SelectConfig = {},
  ): Promise<T | null> {
    if (options.length === 0) {
      return null;
    }

    if (!this.tty) {
      if (config.header) {
        this.writeLine(config.header);
        this.writeLine('');
      }
      this.writeLine(title);
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        const hint = opt.hint ? ` (${opt.hint})` : '';
        this.writeLine(`  ${i + 1}. ${opt.label}${hint}`);
      }

      for (let attempt = 0; attempt < 2; attempt += 1) {
        this.write('Select option: ');
        const line = await this.readQueuedLine();
        if (line === null) {
          return null;
        }
        const trimmed = line.trim();
        if (trimmed.length === 0) {
          if (attempt === 0) {
            this.writeLine('Please enter a number or option name.');
            continue;
          }
          return null;
        }

        const lower = trimmed.toLowerCase();
        if (config.allowQuitShortcut && lower === 'q') {
          const quitOpt = options.find((o) => o.value === 'quit');
          return quitOpt ? quitOpt.value : ('quit' as T);
        }
        if (config.allowEscapeBack && (lower === 'b' || lower === 'back')) {
          return null;
        }

        if (/^\d+$/.test(trimmed)) {
          const idx = Number(trimmed) - 1;
          if (idx >= 0 && idx < options.length) {
            return options[idx].value;
          }
        }

        const byValueOrLabel = options.find(
          (o) => o.value.toLowerCase() === lower || o.label.toLowerCase() === lower,
        );
        if (byValueOrLabel) {
          return byValueOrLabel.value;
        }

        this.writeLine(`Invalid selection: "${trimmed}".`);
      }
      return null;
    }

    this.ensureKeypressEvents();
    let selectedIndex = 0;
    this.writeFn(ANSI_HIDE_CURSOR);
    this.setRawMode(true);
    this.input.resume();
    this.renderRawMenu(title, options, selectedIndex, config);

    try {
      const result = await new Promise<string | null>((resolve) => {
        const onKeypress = (str: string | undefined, key: KeypressInfo | undefined): void => {
          if (key?.ctrl && key.name === 'c') {
            this.input.removeListener('keypress', onKeypress);
            resolve(ABORT_SENTINEL);
            return;
          }
          if (key?.name === 'up' || key?.name === 'k') {
            selectedIndex = (selectedIndex - 1 + options.length) % options.length;
            this.renderRawMenu(title, options, selectedIndex, config);
            return;
          }
          if (key?.name === 'down' || key?.name === 'j') {
            selectedIndex = (selectedIndex + 1) % options.length;
            this.renderRawMenu(title, options, selectedIndex, config);
            return;
          }
          if (key?.name === 'return' || key?.name === 'enter') {
            this.input.removeListener('keypress', onKeypress);
            resolve(options[selectedIndex].value);
            return;
          }
          if (key?.name === 'escape' && config.allowEscapeBack) {
            this.input.removeListener('keypress', onKeypress);
            resolve(null);
            return;
          }
          const ch = str ?? key?.sequence ?? '';
          if (config.allowQuitShortcut && ch.toLowerCase() === 'q') {
            this.input.removeListener('keypress', onKeypress);
            const quitOpt = options.find((o) => o.value === 'quit');
            resolve(quitOpt ? quitOpt.value : 'quit');
            return;
          }
          if (/^[1-9]$/.test(ch)) {
            const idx = Number(ch) - 1;
            if (idx >= 0 && idx < options.length) {
              this.input.removeListener('keypress', onKeypress);
              resolve(options[idx].value);
            }
          }
        };
        this.input.on('keypress', onKeypress);
      });

      if (result === ABORT_SENTINEL) {
        return null;
      }
      return result as T | null;
    } finally {
      this.setRawMode(false);
      this.writeFn(ANSI_SHOW_CURSOR);
    }
  }

  async promptText(label: string, defaultValue?: string): Promise<string | null> {
    const suffix = defaultValue !== undefined ? ` [${defaultValue}]` : '';
    const prompt = `${label}${suffix}: `;

    if (!this.tty) {
      this.write(prompt);
      const line = await this.readQueuedLine();
      if (line === null) {
        return null;
      }
      const trimmed = line.trim();
      if (trimmed.length === 0 && defaultValue !== undefined) {
        return defaultValue;
      }
      return trimmed;
    }

    this.setRawMode(false);
    this.writeFn(ANSI_SHOW_CURSOR);

    return await new Promise<string | null>((resolve) => {
      let answered = false;
      const iface = readline.createInterface({
        input: this.input,
        output: process.stdout,
        terminal: true,
      });
      iface.once('SIGINT', () => {
        if (!answered) {
          answered = true;
          iface.close();
          resolve(null);
        }
      });
      iface.once('close', () => {
        if (!answered) {
          answered = true;
          resolve(null);
        }
      });
      iface.question(prompt, (answer) => {
        if (answered) {
          return;
        }
        answered = true;
        iface.close();
        const trimmed = answer.trim();
        if (trimmed.length === 0 && defaultValue !== undefined) {
          resolve(defaultValue);
          return;
        }
        resolve(trimmed);
      });
    });
  }

  async waitForEnter(message = 'Press Enter to return to menu...'): Promise<void> {
    if (!this.tty) {
      this.writeLine(message);
      await this.readQueuedLine();
      return;
    }

    this.writeLine(`\n${ANSI_DIM}${message}${ANSI_RESET}`);
    this.ensureKeypressEvents();
    this.setRawMode(true);
    this.input.resume();
    try {
      await new Promise<void>((resolve) => {
        const onKeypress = (_str: string | undefined, key: KeypressInfo | undefined): void => {
          if (
            key?.name === 'return' ||
            key?.name === 'enter' ||
            key?.name === 'space' ||
            key?.name === 'escape' ||
            (key?.ctrl && key.name === 'c')
          ) {
            this.input.removeListener('keypress', onKeypress);
            resolve();
          }
        };
        this.input.on('keypress', onKeypress);
      });
    } finally {
      this.setRawMode(false);
      this.writeFn(ANSI_SHOW_CURSOR);
    }
  }

  async runInteractiveTimer(
    timer: PomodoroTimer,
    minutes: number,
    onComplete: (completedSession: NonNullable<ReturnType<PomodoroTimer['tick']>['completedSession']>) => Promise<void>,
    onCancel: (elapsedSeconds: number) => Promise<void>,
  ): Promise<void> {
    const totalSeconds = minutes * 60;
    let elapsedSeconds = 0;

    if (!this.tty) {
      this.writeLine(renderPomodoroBanner(timer.getState()));
      const tickResult = timer.tick(totalSeconds);
      if (tickResult.completedSession !== null) {
        await onComplete(tickResult.completedSession);
      }
      this.writeLine(renderPomodoroBanner(tickResult.state));
      return;
    }

    this.ensureKeypressEvents();
    this.writeFn(ANSI_HIDE_CURSOR);
    this.setRawMode(true);
    this.input.resume();

    const drawTimer = (): void => {
      const state = timer.getState();
      const lines = [
        renderPomodoroBanner(state),
        '',
        `Elapsed: ${formatClock(elapsedSeconds)} / ${formatClock(totalSeconds)}`,
        renderProgressBar(elapsedSeconds, totalSeconds, 28),
        '',
        `${ANSI_DIM}[Space/p] Pause/Resume   [q/Ctrl+C] Stop & save${ANSI_RESET}`,
      ];
      this.writeFn(`${ANSI_CLEAR}${lines.join('\n')}\n`);
    };

    drawTimer();

    let settled = false;
    let interval: ReturnType<typeof setInterval> | null = null;
    try {
      await new Promise<void>((resolve, reject) => {
        const stopTimer = (): void => {
          if (interval !== null) {
            clearInterval(interval);
            interval = null;
          }
          this.input.removeListener('keypress', onKeypress);
        };

        const finishWithError = (error: unknown): void => {
          stopTimer();
          reject(error);
        };

        const onKeypress = (str: string | undefined, key: KeypressInfo | undefined): void => {
          if (settled) {
            return;
          }
          const ch = (str ?? key?.sequence ?? '').toLowerCase();
          if ((key?.ctrl && key.name === 'c') || ch === 'q') {
            settled = true;
            stopTimer();
            onCancel(elapsedSeconds).then(resolve, finishWithError);
            return;
          }
          if (key?.name === 'space' || ch === ' ' || ch === 'p') {
            const current = timer.getState();
            if (current.status === 'running') {
              timer.pause();
            } else if (current.status === 'paused') {
              timer.resume();
            }
            drawTimer();
          }
        };

        this.input.on('keypress', onKeypress);

        interval = setInterval(() => {
          if (settled) {
            return;
          }
          const current = timer.getState();
          if (current.status !== 'running') {
            return;
          }
          elapsedSeconds += 1;
          const result = timer.tick(1);
          drawTimer();
          if (result.completedSession !== null) {
            settled = true;
            stopTimer();
            onComplete(result.completedSession).then(resolve, finishWithError);
          }
        }, 1000);
      });
    } finally {
      if (interval !== null) {
        clearInterval(interval);
      }
      this.setRawMode(false);
      this.writeFn(ANSI_SHOW_CURSOR);
    }
  }

  close(): void {
    if (this.tty) {
      this.setRawMode(false);
      this.writeFn(ANSI_SHOW_CURSOR);
      const stream = this.input as NodeJS.ReadStream;
      if (typeof stream.pause === 'function') {
        stream.pause();
      }
    }
    if (this.rl !== null) {
      this.rl.close();
      this.rl = null;
    }
  }
}

export function renderHowToUseGuide(storePath: string): string {
  return [
    '==================================================',
    '  HOW TO USE TEMPO',
    '==================================================',
    '',
    'Quick Navigation:',
    '  - Move highlight:  Up/Down arrows or k/j, then Enter',
    '  - Jump directly:   Number keys (1-8)',
    '  - Back / Quit:     Esc to go back, q to quit on home menu',
    '',
    'Pomodoro Timer:',
    '  - Default cycle:   25m work -> 5m short break',
    '  - Long break:      15m after 4 completed work cycles',
    '  - Live controls:   Space or p to pause/resume',
    '                     q or Ctrl+C to stop early & save partial time',
    '',
    'How Everything Fits Together:',
    '  - Habits:          Recurring routines (daily, weekdays, weekly)',
    '                     tracked with streaks and completion rates.',
    '  - Tasks:           Prioritized work items with estimated pomodoros,',
    '                     optionally linked to a habit.',
    '  - Manual Logging:  Record focus sessions after the fact with optional',
    '                     linked task, habit, and notes.',
    '  - Summary/Heatmap: View weekly totals, streaks, completion rates,',
    '                     and the 7-day ASCII focus heatmap.',
    '  - Export Data:     Save sessions as CSV or a full store backup as JSON.',
    '',
    'Data Storage:',
    '  - Default file:    ~/.tempo/tempo-data.json',
    '  - Custom file:     Pass --data <path> when starting Tempo',
    `  - Active store:    ${storePath}`,
  ].join('\n');
}

function renderHomeHeader(
  data: TempoStoreData,
  referenceDate: ISODateString,
  storePath: string,
): string {
  const daily = calculateDailyTotals(data.sessions, data.habits, [referenceDate])[0];
  const todayMinutes = daily ? daily.focusMinutes : 0;
  const focusStreak = calculateFocusStreak(data.sessions, referenceDate);
  const activeTaskCount = data.tasks.filter((t) => t.status !== 'done').length;

  return [
    '==================================================',
    '  TEMPO - Terminal Habit & Focus Tracker',
    '==================================================',
    `  Today: ${formatDuration(todayMinutes)} | Streak: ${focusStreak.currentStreak}d | Active Tasks: ${activeTaskCount}`,
    `  Store: ${storePath}`,
  ].join('\n');
}

async function pickOptionalTask(
  session: TerminalSession,
  tasks: readonly Task[],
): Promise<Task | undefined> {
  if (tasks.length === 0) {
    return undefined;
  }
  const options: MenuOption<string>[] = [
    { value: '', label: 'None (no task)' },
    ...tasks.map((task) => ({
      value: task.id,
      label: task.title,
      hint: `${task.priority}, ${task.status}`,
    })),
  ];
  const picked = await session.select('Link to a task?', options, { allowEscapeBack: true });
  if (!picked) {
    return undefined;
  }
  return tasks.find((t) => t.id === picked);
}

async function pickOptionalHabit(
  session: TerminalSession,
  habits: readonly Habit[],
): Promise<Habit | undefined> {
  const activeHabits = habits.filter((h) => !h.archived);
  if (activeHabits.length === 0) {
    return undefined;
  }
  const options: MenuOption<string>[] = [
    { value: '', label: 'None (no habit)' },
    ...activeHabits.map((habit) => ({
      value: habit.id,
      label: habit.name,
      hint: `${habit.frequency}, ${habit.targetMinutesPerDay}m/day`,
    })),
  ];
  const picked = await session.select('Link to a habit?', options, { allowEscapeBack: true });
  if (!picked) {
    return undefined;
  }
  return activeHabits.find((h) => h.id === picked);
}

async function handleTimerMenu(
  session: TerminalSession,
  store: JsonStore,
  referenceDate: ISODateString,
): Promise<void> {
  const durationChoice = await session.select(
    'Start Focus Timer - Choose Duration',
    [
      { value: '25', label: '25 minutes', hint: 'Classic Pomodoro' },
      { value: '45', label: '45 minutes', hint: 'Deep Work' },
      { value: '50', label: '50 minutes', hint: 'Extended Sprint' },
      { value: 'custom', label: 'Custom duration' },
      { value: 'back', label: 'Back' },
    ],
    { allowEscapeBack: true },
  );

  if (durationChoice === null || durationChoice === 'back') {
    return;
  }

  let minutes: number;
  if (durationChoice === 'custom') {
    const raw = await session.promptText('Duration in minutes (1-180)', '25');
    if (raw === null) {
      return;
    }
    minutes = validatePositiveInteger(Number(raw), 'minutes', 180);
  } else {
    minutes = Number(durationChoice);
  }

  const loaded = await store.load();
  const tracker = new TempoTracker(loaded.data);
  const data = tracker.getData();

  const task = await pickOptionalTask(session, data.tasks);
  const habit = await pickOptionalHabit(session, data.habits);

  const timer = new PomodoroTimer(
    { ...data.config, workMinutes: minutes },
    () => new Date(`${referenceDate}T12:00:00.000Z`),
  );
  timer.start({ taskId: task?.id, habitId: habit?.id, phase: 'work' });

  await session.runInteractiveTimer(
    timer,
    minutes,
    async (completedSession) => {
      tracker.recordCompletedPomodoro(completedSession);
      await store.save(tracker.getData());
      session.writeLine(`Completed and saved ${minutes}m focus session.`);
    },
    async (elapsedSeconds) => {
      if (elapsedSeconds > 0) {
        const loggedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
        tracker.logSession({
          phase: 'work',
          durationMinutes: loggedMinutes,
          completed: false,
          date: referenceDate,
          taskId: task?.id,
          habitId: habit?.id,
        });
        await store.save(tracker.getData());
        session.writeLine(
          `Timer stopped after ${formatClock(elapsedSeconds)}. Saved partial session (${loggedMinutes}m).`,
        );
      } else {
        session.writeLine('Timer cancelled before any elapsed time.');
      }
    },
  );

  await session.waitForEnter();
}

async function handleHabitsMenu(
  session: TerminalSession,
  store: JsonStore,
  referenceDate: ISODateString,
): Promise<void> {
  let notice: string | undefined;
  while (true) {
    const choice = await session.select(
      'Habits',
      [
        { value: 'list', label: 'List Habits' },
        { value: 'done', label: 'Mark Habit Done' },
        { value: 'add', label: 'Add Habit' },
        { value: 'remove', label: 'Remove Habit' },
        { value: 'back', label: 'Back' },
      ],
      { header: notice, allowEscapeBack: true },
    );
    notice = undefined;

    if (choice === null || choice === 'back') {
      return;
    }

    const loaded = await store.load();
    const tracker = new TempoTracker(loaded.data);
    const activeHabits = tracker.getData().habits.filter((h) => !h.archived);

    if (choice === 'list') {
      session.clearScreen();
      if (activeHabits.length === 0) {
        session.writeLine('No habits tracked yet.');
      } else {
        session.writeLine(renderHabitsTable(tracker.getData().habits, referenceDate));
      }
      await session.waitForEnter();
      continue;
    }

    if (choice === 'done') {
      if (activeHabits.length === 0) {
        notice = 'No active habits to mark done yet.';
        continue;
      }
      const habitId = await session.select(
        'Select habit to mark done',
        [
          ...activeHabits.map((h) => ({
            value: h.id,
            label: h.name,
            hint: `${h.frequency}, ${h.completions.length} done`,
          })),
          { value: '__back__', label: 'Back' },
        ],
        { allowEscapeBack: true },
      );
      if (!habitId || habitId === '__back__') {
        continue;
      }
      const updated = tracker.logHabitCompletion(habitId, referenceDate);
      await store.save(tracker.getData());
      notice = `Marked habit "${updated.name}" done for ${referenceDate}.`;
      session.writeLine(notice);
      continue;
    }

    if (choice === 'add') {
      const rawName = await session.promptText('Habit name');
      if (rawName === null) {
        return;
      }
      const name = validateNonEmptyText(rawName, 'name', 120);
      const freqChoice = await session.select<HabitFrequency>(
        'Frequency',
        [
          { value: 'daily', label: 'daily' },
          { value: 'weekdays', label: 'weekdays' },
          { value: 'weekly', label: 'weekly' },
        ],
        { allowEscapeBack: true },
      );
      if (freqChoice === null) {
        continue;
      }
      const frequency = validateHabitFrequency(freqChoice);
      const rawTarget = await session.promptText('Target minutes per day', '30');
      if (rawTarget === null) {
        return;
      }
      const targetMinutesPerDay = validatePositiveInteger(Number(rawTarget), 'target', 1440);
      const habit = tracker.addHabit({ name, frequency, targetMinutesPerDay });
      await store.save(tracker.getData());
      notice = `Added habit "${habit.name}" (${habit.frequency}, ${habit.targetMinutesPerDay}m/day).`;
      session.writeLine(notice);
      continue;
    }

    if (choice === 'remove') {
      if (activeHabits.length === 0) {
        notice = 'No active habits to remove.';
        continue;
      }
      const habitId = await session.select(
        'Select habit to remove',
        [
          ...activeHabits.map((h) => ({
            value: h.id,
            label: h.name,
            hint: `${h.frequency}, ${h.completions.length} done`,
          })),
          { value: '__back__', label: 'Back' },
        ],
        { allowEscapeBack: true },
      );
      if (!habitId || habitId === '__back__') {
        continue;
      }
      const target = activeHabits.find((h) => h.id === habitId);
      if (!target) {
        continue;
      }
      const answer = await session.promptText(`Remove habit "${target.name}"? (y/N)`, 'n');
      if (answer === null) {
        return;
      }
      if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
        tracker.removeHabit(target.id);
        await store.save(tracker.getData());
        notice = `Removed habit "${target.name}".`;
      } else {
        notice = 'Removal cancelled.';
      }
      session.writeLine(notice);
    }
  }
}

async function handleTasksMenu(
  session: TerminalSession,
  store: JsonStore,
): Promise<void> {
  let notice: string | undefined;
  while (true) {
    const choice = await session.select(
      'Tasks',
      [
        { value: 'list', label: 'List Tasks' },
        { value: 'done', label: 'Mark Task Done' },
        { value: 'add', label: 'Add Task' },
        { value: 'remove', label: 'Remove Task' },
        { value: 'back', label: 'Back' },
      ],
      { header: notice, allowEscapeBack: true },
    );
    notice = undefined;

    if (choice === null || choice === 'back') {
      return;
    }

    const loaded = await store.load();
    const tracker = new TempoTracker(loaded.data);
    const data = tracker.getData();

    if (choice === 'list') {
      session.clearScreen();
      if (data.tasks.length === 0) {
        session.writeLine('No tasks tracked yet.');
      } else {
        session.writeLine(renderTasksTable(data.tasks));
      }
      await session.waitForEnter();
      continue;
    }

    if (choice === 'done') {
      const openTasks = data.tasks.filter((t) => t.status !== 'done');
      if (openTasks.length === 0) {
        notice = 'No open tasks to mark done.';
        continue;
      }
      const taskId = await session.select(
        'Select task to mark done',
        [
          ...openTasks.map((t) => ({
            value: t.id,
            label: t.title,
            hint: `${t.priority}, ${t.completedPomodoros}/${t.estimatedPomodoros}`,
          })),
          { value: '__back__', label: 'Back' },
        ],
        { allowEscapeBack: true },
      );
      if (!taskId || taskId === '__back__') {
        continue;
      }
      const updated = tracker.updateTaskStatus(taskId, 'done');
      await store.save(tracker.getData());
      notice = `Completed task "${updated.title}".`;
      session.writeLine(notice);
      continue;
    }

    if (choice === 'add') {
      const rawTitle = await session.promptText('Task title');
      if (rawTitle === null) {
        return;
      }
      const title = validateNonEmptyText(rawTitle, 'title', 160);
      const priorityChoice = await session.select<TaskPriority>(
        'Priority',
        [
          { value: 'high', label: 'high' },
          { value: 'medium', label: 'medium' },
          { value: 'low', label: 'low' },
        ],
        { allowEscapeBack: true },
      );
      if (priorityChoice === null) {
        continue;
      }
      const priority = validateTaskPriority(priorityChoice);
      const rawEst = await session.promptText('Estimated pomodoros', '1');
      if (rawEst === null) {
        return;
      }
      const estimatedPomodoros = validatePositiveInteger(Number(rawEst), 'est', 100);
      const habit = await pickOptionalHabit(session, data.habits);
      const task = tracker.addTask({
        title,
        priority,
        estimatedPomodoros,
        habitId: habit?.id,
      });
      await store.save(tracker.getData());
      notice = `Added task "${task.title}" (${task.priority}, est ${task.estimatedPomodoros} pomodoros).`;
      session.writeLine(notice);
      continue;
    }

    if (choice === 'remove') {
      if (data.tasks.length === 0) {
        notice = 'No tasks to remove.';
        continue;
      }
      const taskId = await session.select(
        'Select task to remove',
        [
          ...data.tasks.map((t) => ({
            value: t.id,
            label: t.title,
            hint: `${t.priority}, ${t.status}`,
          })),
          { value: '__back__', label: 'Back' },
        ],
        { allowEscapeBack: true },
      );
      if (!taskId || taskId === '__back__') {
        continue;
      }
      const target = data.tasks.find((t) => t.id === taskId);
      if (!target) {
        continue;
      }
      const answer = await session.promptText(`Remove task "${target.title}"? (y/N)`, 'n');
      if (answer === null) {
        return;
      }
      if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
        tracker.removeTask(target.id);
        await store.save(tracker.getData());
        notice = `Removed task "${target.title}".`;
      } else {
        notice = 'Removal cancelled.';
      }
      session.writeLine(notice);
    }
  }
}

async function handleLogSession(
  session: TerminalSession,
  store: JsonStore,
  referenceDate: ISODateString,
): Promise<void> {
  const rawMinutes = await session.promptText('Focus duration in minutes', '25');
  if (rawMinutes === null) {
    return;
  }
  const durationMinutes = validatePositiveInteger(Number(rawMinutes), 'minutes', 1440);

  const loaded = await store.load();
  const tracker = new TempoTracker(loaded.data);
  const data = tracker.getData();

  const task = await pickOptionalTask(session, data.tasks);
  const habit = await pickOptionalHabit(session, data.habits);
  const rawNotes = await session.promptText('Notes (optional)');
  if (rawNotes === null) {
    return;
  }
  const notes = rawNotes.length > 0 ? rawNotes : undefined;

  const logged = tracker.logSession({
    phase: 'work',
    durationMinutes,
    date: referenceDate,
    taskId: task?.id,
    habitId: habit?.id,
    notes,
  });
  await store.save(tracker.getData());
  session.writeLine(`Logged ${logged.durationMinutes}m work session on ${logged.date}.`);
  await session.waitForEnter();
}

async function handleSummary(
  session: TerminalSession,
  store: JsonStore,
  referenceDate: ISODateString,
): Promise<void> {
  const loaded = await store.load();
  const data = loaded.data;
  const summary = calculateWeeklySummary(data.sessions, data.habits, referenceDate);
  const focusStreak = calculateFocusStreak(data.sessions, referenceDate);
  const habitRate = calculateHabitCompletionRate(data.habits, summary.weekStart, summary.weekEnd);
  const taskRate = calculateTaskCompletionRate(data.tasks);
  const heatmap = buildWeeklyHeatmapData(data.sessions, referenceDate);

  session.clearScreen();
  session.writeLine(renderWeeklySummary(summary, focusStreak, habitRate, taskRate));
  session.writeLine('');
  session.writeLine(renderWeeklyHeatmap(heatmap));
  await session.waitForEnter();
}

async function handleExport(
  session: TerminalSession,
  store: JsonStore,
): Promise<void> {
  const format = await session.select<'csv' | 'json' | 'back'>(
    'Export Data - Choose Format',
    [
      { value: 'csv', label: 'CSV', hint: 'Sessions spreadsheet' },
      { value: 'json', label: 'JSON', hint: 'Full backup' },
      { value: 'back', label: 'Back' },
    ],
    { allowEscapeBack: true },
  );
  if (format === null || format === 'back') {
    return;
  }

  const defaultPath = format === 'csv' ? './tempo-sessions.csv' : './tempo-export.json';
  const outPath = await session.promptText('Output file path', defaultPath);
  if (outPath === null) {
    return;
  }

  const loaded = await store.load();
  const payload = await store.exportData(loaded.data, format, outPath);
  session.writeLine(`Exported ${payload.recordCount} records to ${outPath}`);
  await session.waitForEnter();
}

export async function runInteractiveMenu(options: InteractiveMenuOptions): Promise<number> {
  const input = options.input ?? process.stdin;
  const write = options.write ?? ((chunk: string) => {
    process.stdout.write(chunk);
  });
  const writeLine = options.writeLine ?? ((line: string) => {
    process.stdout.write(`${line}\n`);
  });
  const readStream = input as NodeJS.ReadStream;
  const tty =
    options.isTTY !== undefined
      ? options.isTTY
      : Boolean(readStream.isTTY) && typeof readStream.setRawMode === 'function';

  const session = new TerminalSession(input, write, writeLine, tty);
  let lastError: string | undefined;

  try {
    while (true) {
      const loaded = await options.store.load();
      const baseHeader = renderHomeHeader(
        loaded.data,
        options.referenceDate,
        options.store.getFilePath(),
      );
      const header = lastError ? `${baseHeader}\n\nError: ${lastError}` : baseHeader;
      lastError = undefined;

      const choice = await session.select(
        'Main Menu',
        [
          { value: 'timer', label: 'Start Focus Timer' },
          { value: 'habits', label: 'Habits' },
          { value: 'tasks', label: 'Tasks' },
          { value: 'log', label: 'Log Focus Session' },
          { value: 'summary', label: 'Summary & Heatmap' },
          { value: 'export', label: 'Export Data' },
          { value: 'help', label: 'Help / How to Use' },
          { value: 'quit', label: 'Quit' },
        ],
        { header, allowQuitShortcut: true },
      );

      if (choice === null || choice === 'quit') {
        session.writeLine('Goodbye!');
        return 0;
      }

      try {
        switch (choice) {
          case 'timer':
            await handleTimerMenu(session, options.store, options.referenceDate);
            break;
          case 'habits':
            await handleHabitsMenu(session, options.store, options.referenceDate);
            break;
          case 'tasks':
            await handleTasksMenu(session, options.store);
            break;
          case 'log':
            await handleLogSession(session, options.store, options.referenceDate);
            break;
          case 'summary':
            await handleSummary(session, options.store, options.referenceDate);
            break;
          case 'export':
            await handleExport(session, options.store);
            break;
          case 'help':
            session.clearScreen();
            session.writeLine(renderHowToUseGuide(options.store.getFilePath()));
            await session.waitForEnter();
            break;
          default:
            break;
        }
      } catch (error) {
        if (error instanceof ValidationError) {
          lastError = error.message;
        } else {
          lastError = error instanceof Error ? error.message : String(error);
        }
      }
    }
  } finally {
    session.close();
  }
}
