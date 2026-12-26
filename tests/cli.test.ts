import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDefaultDataPath, runCli } from '../src/cli.ts';

async function invokeCli(argv: readonly string[]): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  });
  return {
    code,
    stdout: out.join('\n'),
    stderr: err.join('\n'),
  };
}

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tempo-cli-test-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('getDefaultDataPath points to ~/.tempo/tempo-data.json', () => {
  assert.equal(getDefaultDataPath(), path.join(os.homedir(), '.tempo', 'tempo-data.json'));
});

test('--help lists core commands and examples', async () => {
  const res = await invokeCli(['--help']);
  assert.equal(res.code, 0);
  assert.equal(res.stderr, '');
  assert.match(res.stdout, /habit add/);
  assert.match(res.stdout, /task add/);
  assert.match(res.stdout, /log <minutes>/);
  assert.match(res.stdout, /timer start/);
  assert.match(res.stdout, /summary/);
  assert.match(res.stdout, /export --format/);
  assert.match(res.stdout, /Examples:/);
});

test('interactive CLI commands persist habits, tasks, logs, timer dry-run, summary, and exports', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');
    const csvOut = path.join(dir, 'sessions.csv');
    const jsonOut = path.join(dir, 'backup.json');

    let res = await invokeCli([
      'habit',
      'add',
      'Deep Work',
      '--freq',
      'daily',
      '--target',
      '60',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Added habit "Deep Work"/);

    res = await invokeCli([
      'habit',
      'add',
      'Code Review',
      '--freq',
      'weekdays',
      '--target',
      '25',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);

    res = await invokeCli([
      'habit',
      'done',
      'Deep Work',
      '--date',
      '2026-12-25',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);

    res = await invokeCli(['habit', 'list', '--date', '2026-12-25', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Deep Work/);
    assert.match(res.stdout, /Code Review/);

    res = await invokeCli([
      'task',
      'add',
      'Build Tempo CLI',
      '--priority',
      'high',
      '--est',
      '4',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Added task "Build Tempo CLI"/);

    res = await invokeCli(['task', 'list', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Build Tempo CLI/);

    res = await invokeCli([
      'log',
      '50',
      '--task',
      'Build Tempo CLI',
      '--habit',
      'Deep Work',
      '--notes',
      'CLI upgrade',
      '--date',
      '2026-12-25',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Logged 50m work session on 2026-12-25/);

    res = await invokeCli([
      'timer',
      'start',
      '25',
      '--task',
      'Build Tempo CLI',
      '--habit',
      'Deep Work',
      '--dry-run',
      '--date',
      '2026-12-25',
      '--data',
      dataPath,
    ]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Completed and saved 25m focus session/);

    res = await invokeCli(['task', 'done', 'Build Tempo CLI', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Completed task "Build Tempo CLI"/);

    res = await invokeCli(['summary', '--date', '2026-12-25', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Weekly Summary \(2026-12-21 to 2026-12-27\)/);
    assert.match(res.stdout, /1h 15m/);
    assert.match(res.stdout, /Weekly Focus Heatmap/);
    assert.match(res.stdout, /Legend:/);

    res = await invokeCli(['export', '--format', 'csv', '--out', csvOut, '--data', dataPath]);
    assert.equal(res.code, 0);
    const csvContent = await readFile(csvOut, 'utf8');
    assert.match(csvContent, /CLI upgrade/);
    assert.match(csvContent, /,50,true,/);
    assert.match(csvContent, /,25,true,/);

    res = await invokeCli(['export', '--format', 'json', '--out', jsonOut, '--data', dataPath]);
    assert.equal(res.code, 0);
    const jsonData = JSON.parse(await readFile(jsonOut, 'utf8'));
    assert.equal(jsonData.habits.length, 2);
    assert.equal(jsonData.tasks.length, 1);
    assert.equal(jsonData.tasks[0].status, 'done');
    assert.equal(jsonData.tasks[0].completedPomodoros, 2);
    assert.equal(jsonData.sessions.length, 2);
  });
});

test('error paths return exit code 1 with descriptive stderr messages', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');

    let res = await invokeCli(['unknown-cmd', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /Unknown command/);

    res = await invokeCli(['habit', 'done', 'Missing Habit', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /not found/i);

    res = await invokeCli(['task', 'done', 'Missing Task', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /not found/i);

    res = await invokeCli(['export', '--format', 'xml', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /format/);
  });
});
