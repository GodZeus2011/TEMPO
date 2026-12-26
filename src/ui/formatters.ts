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
