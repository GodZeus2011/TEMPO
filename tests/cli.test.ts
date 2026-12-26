import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getDefaultDataPath, runCli } from '../src/cli.ts';

async function invokeCli(
  argv: readonly string[],
  inputLines?: readonly string[],
): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  const out: string[] = [];
  const err: string[] = [];
  const stdin =
    inputLines !== undefined ? Readable.from([`${inputLines.join('\n')}\n`]) : undefined;
  const code = await runCli(argv, {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    stdin,
    isTTY: inputLines !== undefined ? false : undefined,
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

test('--help lists all supported commands and examples without --demo', async () => {
  const res = await invokeCli(['--help']);
  assert.equal(res.code, 0);
  assert.equal(res.stderr, '');
  assert.doesNotMatch(res.stdout, /--demo/);
  assert.match(res.stdout, /habit add/);
  assert.match(res.stdout, /habit remove/);
  assert.match(res.stdout, /task add/);
  assert.match(res.stdout, /task remove/);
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

    // Add habits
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

    // Mark habit done & list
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

    // Add task & list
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

    // Log session linked to task and habit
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

    // Dry-run timer logs a completed session cleanly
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

    // Mark task done
    res = await invokeCli(['task', 'done', 'Build Tempo CLI', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Completed task "Build Tempo CLI"/);

    // Summary shows both weekly summary table and focus heatmap from saved data
    res = await invokeCli(['summary', '--date', '2026-12-25', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Weekly Summary \(2026-12-21 to 2026-12-27\)/);
    assert.match(res.stdout, /1h 15m/);
    assert.match(res.stdout, /Weekly Focus Heatmap/);
    assert.match(res.stdout, /Legend:/);

    // Export CSV and JSON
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

    res = await invokeCli(['habit', 'remove', 'Nonexistent Habit', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /not found/i);

    res = await invokeCli(['task', 'remove', 'Nonexistent Task', '--data', dataPath]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /not found/i);
  });
});

test('CLI habit remove and task remove support aliases and unlink tasks', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');

    await invokeCli(['habit', 'add', 'Habit A', '--data', dataPath]);
    await invokeCli(['habit', 'add', 'Habit B', '--data', dataPath]);
    await invokeCli(['habit', 'add', 'Habit C', '--data', dataPath]);
    await invokeCli(['task', 'add', 'Linked Task', '--habit', 'Habit A', '--data', dataPath]);
    await invokeCli(['task', 'add', 'Task B', '--data', dataPath]);
    await invokeCli(['task', 'add', 'Task C', '--data', dataPath]);

    let res = await invokeCli(['habit', 'remove', 'Habit A', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Removed habit "Habit A"/);

    res = await invokeCli(['habit', 'delete', 'Habit B', '--data', dataPath]);
    assert.equal(res.code, 0);

    res = await invokeCli(['habit', 'rm', 'Habit C', '--data', dataPath]);
    assert.equal(res.code, 0);

    let saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.habits.length, 0);
    assert.equal(saved.tasks[0].title, 'Linked Task');
    assert.equal(saved.tasks[0].habitId, undefined);

    res = await invokeCli(['task', 'remove', 'Linked Task', '--data', dataPath]);
    assert.equal(res.code, 0);
    res = await invokeCli(['task', 'delete', 'Task B', '--data', dataPath]);
    assert.equal(res.code, 0);
    res = await invokeCli(['task', 'rm', 'Task C', '--data', dataPath]);
    assert.equal(res.code, 0);

    saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.tasks.length, 0);
  });
});

test('interactive menu non-TTY fallback adds habit, displays summary & heatmap, and quits cleanly', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');
    const res = await invokeCli(
      ['--data', dataPath, '--date', '2026-12-25'],
      [
        '2',          // Habits
        '3',          // Add Habit
        'Meditation', // name
        '1',          // daily
        '20',         // target minutes
        '5',          // Back to main menu
        '5',          // Summary & Heatmap
        '',           // Press Enter
        'q',          // Quit
      ],
    );

    assert.equal(res.code, 0);
    assert.equal(res.stderr, '');
    assert.match(res.stdout, /TEMPO - Terminal Habit & Focus Tracker/);
    assert.match(res.stdout, /Added habit "Meditation"/);
    assert.match(res.stdout, /Weekly Summary/);
    assert.match(res.stdout, /Weekly Focus Heatmap/);
    assert.match(res.stdout, /Legend:/);
    assert.match(res.stdout, /Goodbye!/);

    const saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.habits.length, 1);
    assert.equal(saved.habits[0].name, 'Meditation');
    assert.equal(saved.habits[0].frequency, 'daily');
    assert.equal(saved.habits[0].targetMinutesPerDay, 20);
  });
});

test('interactive menu Help / How to Use and Remove Habit / Task flows work cleanly', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');
    await invokeCli(['habit', 'add', 'Reading', '--data', dataPath]);
    await invokeCli(['task', 'add', 'Read Ch 1', '--habit', 'Reading', '--data', dataPath]);

    const res = await invokeCli(
      ['--data', dataPath, '--date', '2026-12-25'],
      [
        '7', // Help / How to Use
        '',  // Press Enter
        '2', // Habits
        '4', // Remove Habit
        '1', // Select Reading
        'n', // Cancel removal
        '4', // Remove Habit
        '1', // Select Reading
        'y', // Confirm removal
        '5', // Back
        '3', // Tasks
        '4', // Remove Task
        '1', // Select Read Ch 1
        'y', // Confirm removal
        '5', // Back
        '8', // Quit
      ],
    );

    assert.equal(res.code, 0);
    assert.equal(res.stderr, '');
    assert.match(res.stdout, /HOW TO USE TEMPO/);
    assert.match(res.stdout, /Pomodoro Timer:/);
    assert.match(res.stdout, /Removal cancelled\./);
    assert.match(res.stdout, /Removed habit "Reading"\./);
    assert.match(res.stdout, /Removed task "Read Ch 1"\./);
    assert.match(res.stdout, /Goodbye!/);

    const saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.habits.length, 0);
    assert.equal(saved.tasks.length, 0);
  });
});

test('interactive menu non-TTY logs session, runs instant timer, and exits cleanly on EOF', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');
    const res = await invokeCli(
      ['--data', dataPath, '--date', '2026-12-25'],
      [
        '4',  // Log Focus Session
        '45', // minutes
        '',   // optional notes (empty)
        '',   // Press Enter
        '1',  // Start Focus Timer
        '1',  // 25 minutes
        '',   // Press Enter
        // EOF exits cleanly without hanging
      ],
    );

    assert.equal(res.code, 0);
    assert.equal(res.stderr, '');
    assert.match(res.stdout, /Logged 45m work session on 2026-12-25/);
    assert.match(res.stdout, /Completed and saved 25m focus session/);

    const saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.sessions.length, 2);
    assert.equal(saved.sessions[0].durationMinutes, 45);
    assert.equal(saved.sessions[1].durationMinutes, 25);
  });
});

test('bare node src/cli.ts subprocess works with piped stdin and exits 0', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');
    const cliPath = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
    const child = spawnSync(
      process.execPath,
      [cliPath, '--data', dataPath, '--date', '2026-12-25'],
      {
        input: '5\n\nq\n',
        encoding: 'utf8',
        timeout: 5000,
      },
    );

    assert.equal(child.status, 0);
    assert.equal(child.stderr, '');
    assert.match(child.stdout, /TEMPO - Terminal Habit & Focus Tracker/);
    assert.match(child.stdout, /Weekly Summary/);
    assert.match(child.stdout, /Weekly Focus Heatmap/);
    assert.match(child.stdout, /Goodbye!/);
  });
});
