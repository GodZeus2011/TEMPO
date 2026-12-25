import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEmptyStoreData } from '../src/models/index.ts';
import type { FocusSession } from '../src/models/index.ts';
import {
  JsonStore,
  atomicWriteText,
  escapeCsvCell,
  isValidStoreData,
  serializeSessionsToCsv,
} from '../src/storage/index.ts';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tempo-storage-test-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('JsonStore recovers cleanly from a missing file', async () => {
  await withTempDir(async (dir) => {
    const store = new JsonStore(path.join(dir, 'nested', 'tempo.json'));
    const result = await store.load();
    assert.equal(result.recovered, true);
    assert.equal(result.reason, 'missing');
    assert.equal(result.backupPath, undefined);
    assert.equal(isValidStoreData(result.data), true);
  });
});

test('JsonStore saves and reloads atomically with no leftover temp files', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'tempo.json');
    const store = new JsonStore(filePath);
    const data = createEmptyStoreData(new Date('2026-12-25T08:00:00.000Z'));
    data.habits.push({
      id: 'h1',
      name: 'Deep Work',
      frequency: 'daily',
      targetMinutesPerDay: 60,
      createdAt: '2026-12-25T08:00:00.000Z',
      archived: false,
      completions: ['2026-12-25'],
    });

    const saved = await store.save(data);
    assert.equal(store.getFilePath(), path.resolve(filePath));
    assert.equal(saved.habits[0].name, 'Deep Work');

    const files = await readdir(dir);
    assert.deepEqual(files, ['tempo.json']);

    const reloaded = await store.load();
    assert.equal(reloaded.recovered, false);
    assert.deepEqual(reloaded.data.habits, data.habits);
    assert.equal(reloaded.data.updatedAt, saved.updatedAt);
  });
});

test('JsonStore recovers from corrupt JSON and preserves backup', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'tempo.json');
    const corruptContent = '{not valid json!!!';
    await writeFile(filePath, corruptContent, 'utf8');

    const store = new JsonStore(filePath);
    const result = await store.load();
    assert.equal(result.recovered, true);
    assert.equal(result.reason, 'corrupt');
    assert.ok(result.backupPath);
    assert.equal(await readFile(result.backupPath, 'utf8'), corruptContent);
  });
});

test('JsonStore recovers from invalid schema and preserves backup', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'tempo.json');
    const invalidContent = JSON.stringify({ version: 'bad', habits: {} });
    await writeFile(filePath, invalidContent, 'utf8');

    const store = new JsonStore(filePath);
    const result = await store.load();
    assert.equal(result.recovered, true);
    assert.equal(result.reason, 'invalid_schema');
    assert.ok(result.backupPath);
    assert.equal(await readFile(result.backupPath, 'utf8'), invalidContent);
  });
});

test('escapeCsvCell and serializeSessionsToCsv follow RFC 4180', () => {
  assert.equal(escapeCsvCell('simple'), 'simple');
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');

  const sessions: FocusSession[] = [
    {
      id: 's1',
      phase: 'work',
      startedAt: '2026-12-25T09:00:00.000Z',
      endedAt: '2026-12-25T09:25:00.000Z',
      durationMinutes: 25,
      completed: true,
      date: '2026-12-25',
      notes: 'Focused, "deep" work',
    },
  ];

  const csv = serializeSessionsToCsv(sessions);
  const lines = csv.trim().split('\n');
  assert.equal(
    lines[0],
    'id,date,phase,duration_minutes,completed,started_at,ended_at,task_id,habit_id,notes',
  );
  assert.equal(
    lines[1],
    's1,2026-12-25,work,25,true,2026-12-25T09:00:00.000Z,2026-12-25T09:25:00.000Z,,,"Focused, ""deep"" work"',
  );
});

test('JsonStore.exportData supports in-memory and atomic file export for CSV and JSON', async () => {
  await withTempDir(async (dir) => {
    const store = new JsonStore(path.join(dir, 'tempo.json'));
    const data = createEmptyStoreData(new Date('2026-12-25T08:00:00.000Z'));
    data.sessions.push({
      id: 's1',
      phase: 'work',
      startedAt: '2026-12-25T09:00:00.000Z',
      endedAt: '2026-12-25T09:25:00.000Z',
      durationMinutes: 25,
      completed: true,
      date: '2026-12-25',
    });

    const csvOut = path.join(dir, 'exports', 'sessions.csv');
    const csvPayload = await store.exportData(data, 'csv', csvOut);
    assert.equal(csvPayload.format, 'csv');
    assert.equal(csvPayload.recordCount, 1);
    assert.equal(await readFile(csvOut, 'utf8'), csvPayload.content);

    const jsonPayload = await store.exportData(data, 'json');
    assert.equal(jsonPayload.format, 'json');
    assert.equal(jsonPayload.recordCount, 1);
    assert.deepEqual(JSON.parse(jsonPayload.content), data);

    const rawPath = path.join(dir, 'plain.txt');
    await atomicWriteText(rawPath, 'hello atomic');
    assert.equal(await readFile(rawPath, 'utf8'), 'hello atomic');
  });
});
