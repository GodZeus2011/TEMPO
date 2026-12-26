import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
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
  assert.match(res.stdout, /Examples:/);
});

test('CLI commands persist habits and tasks', async () => {
  await withTempDir(async (dir) => {
    const dataPath = path.join(dir, 'tempo-data.json');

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

    res = await invokeCli(['task', 'done', 'Build Tempo CLI', '--data', dataPath]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Completed task "Build Tempo CLI"/);
  });
});
