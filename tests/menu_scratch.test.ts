import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { JsonStore } from '../src/storage/index.ts';
import { runInteractiveMenu } from '../src/ui/index.ts';

// Temporary scratch test covering interactive Habits and Tasks submenu flows.
test('menu scratch: Habits and Tasks submenus persist additions cleanly', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'tempo-menu-scratch-'));
  try {
    const dataPath = path.join(tempDir, 'tempo-data.json');
    const store = new JsonStore(dataPath);
    const lines: string[] = [];
    const input = Readable.from([
      [
        'habits',
        'add',
        'Stretch',
        'daily',
        '15',
        'back',
        'tasks',
        'add',
        'Review PR',
        'high',
        '2',
        '1', // None (no habit)
        'back',
        'quit',
      ].join('\n') + '\n',
    ]);

    const code = await runInteractiveMenu({
      store,
      referenceDate: '2026-12-25',
      input,
      isTTY: false,
      write: () => {},
      writeLine: (line) => lines.push(line),
    });

    assert.equal(code, 0);
    const saved = JSON.parse(await readFile(dataPath, 'utf8'));
    assert.equal(saved.habits.length, 1);
    assert.equal(saved.habits[0].name, 'Stretch');
    assert.equal(saved.tasks.length, 1);
    assert.equal(saved.tasks[0].title, 'Review PR');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
