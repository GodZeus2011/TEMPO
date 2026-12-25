import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { createEmptyStoreData } from '../models/index.ts';
import type { TempoStoreData } from '../models/index.ts';

export type LoadRecoveryReason = 'missing' | 'corrupt' | 'invalid_schema';

export interface LoadResult {
  data: TempoStoreData;
  recovered: boolean;
  reason?: LoadRecoveryReason;
  backupPath?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isValidStoreData(value: unknown): value is TempoStoreData {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.version !== 'number' || !Number.isFinite(value.version)) {
    return false;
  }
  if (!Array.isArray(value.habits) || !Array.isArray(value.tasks) || !Array.isArray(value.sessions)) {
    return false;
  }
  if (typeof value.updatedAt !== 'string') {
    return false;
  }
  if (!isRecord(value.config)) {
    return false;
  }
  return (
    isPositiveFiniteNumber(value.config.workMinutes) &&
    isPositiveFiniteNumber(value.config.shortBreakMinutes) &&
    isPositiveFiniteNumber(value.config.longBreakMinutes) &&
    isPositiveFiniteNumber(value.config.cyclesBeforeLongBreak)
  );
}

export async function atomicWriteText(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;

  try {
    const handle = await open(tmpPath, 'w');
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmpPath, filePath);
  } catch (error) {
    try {
      await unlink(tmpPath);
    } catch (unlinkError) {
      if ((unlinkError as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Best-effort cleanup of temp file; preserve original error.
      }
    }
    throw error;
  }
}

export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await atomicWriteText(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

export class JsonStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  getFilePath(): string {
    return this.filePath;
  }

  async load(): Promise<LoadResult> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          data: createEmptyStoreData(),
          recovered: true,
          reason: 'missing',
        };
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt.${Date.now()}.bak`;
        await atomicWriteText(backupPath, raw);
        return {
          data: createEmptyStoreData(),
          recovered: true,
          reason: 'corrupt',
          backupPath,
        };
      }
      throw error;
    }

    if (!isValidStoreData(parsed)) {
      const backupPath = `${this.filePath}.invalid.${Date.now()}.bak`;
      await atomicWriteText(backupPath, raw);
      return {
        data: createEmptyStoreData(),
        recovered: true,
        reason: 'invalid_schema',
        backupPath,
      };
    }

    return {
      data: parsed,
      recovered: false,
    };
  }

  async save(data: TempoStoreData): Promise<TempoStoreData> {
    const saved: TempoStoreData = {
      ...data,
      config: { ...data.config },
      habits: data.habits.map((h) => ({ ...h, completions: [...h.completions] })),
      tasks: data.tasks.map((t) => ({ ...t })),
      sessions: data.sessions.map((s) => ({ ...s })),
      updatedAt: new Date().toISOString(),
    };
    await atomicWriteJson(this.filePath, saved);
    return saved;
  }
}
