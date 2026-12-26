import { calculateHabitStreak } from '../analytics/index.ts';
import type {
  CompletionMetrics,
  Habit,
  HeatmapLevel,
  ISODateString,
  PomodoroState,
  StreakMetrics,
  Task,
  WeeklyHeatmapData,
  WeeklySummary,
} from '../models/index.ts';

const HEATMAP_GLYPHS: Readonly<Record<HeatmapLevel, string>> = {
  0: '.',
  1: ':',
  2: '=',
  3: '#',
  4: '@',
};

const PHASE_LABELS: Readonly<Record<PomodoroState['phase'], string>> = {
  idle: 'IDLE',
  work: 'WORK',
  short_break: 'SHORT BREAK',
  long_break: 'LONG BREAK',
};

export function formatDuration(totalMinutes: number): string {
  const safeMinutes = Math.max(0, Math.round(totalMinutes));
  if (safeMinutes < 60) {
    return `${safeMinutes}m`;
  }
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  return `${hours}h ${String(remainder).padStart(2, '0')}m`;
}

export function formatClock(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatPercent(rate: number): string {
  const clamped = Math.max(0, Math.min(1, rate));
  return `${(clamped * 100).toFixed(1)}%`;
}

export function renderProgressBar(current: number, target: number, width = 20): string {
  const safeWidth = Math.max(1, Math.floor(width));
  const ratio = target <= 0 ? 0 : Math.max(0, Math.min(1, current / target));
  const filled = Math.round(ratio * safeWidth);
  const empty = safeWidth - filled;
  const percent = Math.round(ratio * 100);
  return `[${'#'.repeat(filled)}${'-'.repeat(empty)}] ${percent}%`;
}

export function renderTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  alignments: readonly ('left' | 'right')[] = [],
): string {
  const colWidths = headers.map((header, colIndex) => {
    let maxWidth = header.length;
    for (const row of rows) {
      const cell = row[colIndex] ?? '';
      if (cell.length > maxWidth) {
        maxWidth = cell.length;
      }
    }
    return maxWidth;
  });

  const border = `+${colWidths.map((w) => '-'.repeat(w + 2)).join('+')}+`;

  const formatRow = (cells: readonly string[]): string => {
    const formatted = colWidths.map((width, colIndex) => {
      const cell = cells[colIndex] ?? '';
      const align = alignments[colIndex] ?? 'left';
      return align === 'right' ? cell.padStart(width) : cell.padEnd(width);
    });
    return `| ${formatted.join(' | ')} |`;
  };

  const lines: string[] = [border, formatRow(headers), border];
  for (const row of rows) {
    lines.push(formatRow(row));
  }
  lines.push(border);
  return lines.join('\n');
}

export function renderPomodoroBanner(state: PomodoroState): string {
  const phaseLabel = PHASE_LABELS[state.phase];
  const statusLabel = state.status.toUpperCase();
  const elapsedSeconds = Math.max(0, state.totalSeconds - state.remainingSeconds);
  const bar = renderProgressBar(elapsedSeconds, state.totalSeconds, 20);
  const clock = formatClock(state.remainingSeconds);
  const lines = [
    `[POMODORO] ${phaseLabel} (${statusLabel}) | Remaining: ${clock} | Cycles: ${state.completedWorkCycles}`,
    `           ${bar}`,
  ];
  return lines.join('\n');
}

export function renderWeeklySummary(
  summary: WeeklySummary,
  focusStreak: StreakMetrics,
  habitRate: CompletionMetrics,
  taskRate: CompletionMetrics,
): string {
  const bestDayText =
    summary.bestDay !== null
      ? `${summary.bestDay.date} (${formatDuration(summary.bestDay.focusMinutes)})`
      : 'None';

  const headerLines = [
    `Weekly Summary (${summary.weekStart} to ${summary.weekEnd})`,
    '--------------------------------------------------',
    `Total Focus:      ${formatDuration(summary.totalFocusMinutes)} (${summary.totalSessions} sessions)`,
    `Daily Average:    ${formatDuration(summary.averageDailyMinutes)}`,
    `Focus Streak:     ${focusStreak.currentStreak}d current / ${focusStreak.longestStreak}d longest`,
    `Habit Completion: ${habitRate.completedCount}/${habitRate.totalCount} (${formatPercent(habitRate.rate)})`,
    `Task Completion:  ${taskRate.completedCount}/${taskRate.totalCount} (${formatPercent(taskRate.rate)})`,
    `Best Day:         ${bestDayText}`,
    '',
  ];

  const rows = summary.days.map((day) => [
    day.date,
    formatDuration(day.focusMinutes),
    String(day.sessionCount),
    String(day.habitsCompleted),
  ]);

  const table = renderTable(
    ['Date', 'Focus', 'Sessions', 'Habits'],
    rows,
    ['left', 'right', 'right', 'right'],
  );

  return `${headerLines.join('\n')}${table}`;
}

export function renderWeeklyHeatmap(heatmap: WeeklyHeatmapData): string {
  const lines: string[] = [
    `Weekly Focus Heatmap (${heatmap.weekStart} to ${heatmap.weekEnd})`,
    '--------------------------------------------------',
  ];

  for (const cell of heatmap.cells) {
    const glyph = HEATMAP_GLYPHS[cell.level];
    const block = `[${glyph.repeat(4)}]`;
    const duration = formatDuration(cell.focusMinutes).padStart(6);
    const bar = renderProgressBar(cell.focusMinutes, heatmap.maxMinutes, 16);
    lines.push(`${cell.dayLabel} ${cell.date}  ${block} ${duration}  ${bar}`);
  }

  lines.push('');
  lines.push('Legend: . 0m  : <=25%  = <=50%  # <=75%  @ >75%');
  return lines.join('\n');
}

export function renderHabitsTable(
  habits: readonly Habit[],
  referenceDate: ISODateString,
): string {
  const activeHabits = habits.filter((h) => !h.archived);
  const rows = activeHabits.map((habit) => {
    const streak = calculateHabitStreak(habit, referenceDate);
    return [
      habit.name,
      habit.frequency,
      `${habit.targetMinutesPerDay}m`,
      `${streak.currentStreak}d`,
      `${streak.longestStreak}d`,
      String(habit.completions.length),
    ];
  });

  return renderTable(
    ['Habit', 'Frequency', 'Target', 'Streak', 'Best', 'Done'],
    rows,
    ['left', 'left', 'right', 'right', 'right', 'right'],
  );
}

export function renderTasksTable(tasks: readonly Task[]): string {
  const rows = tasks.map((task) => [
    task.title,
    task.priority,
    task.status,
    `${task.completedPomodoros}/${task.estimatedPomodoros}`,
  ]);

  return renderTable(
    ['Task', 'Priority', 'Status', 'Pomodoros'],
    rows,
    ['left', 'left', 'left', 'right'],
  );
}
