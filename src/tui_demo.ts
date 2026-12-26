import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { JsonStore } from './storage/index.ts';
import { runInteractiveMenu } from './ui/index.ts';

// Temporary prototype script for verifying ANSI menu rendering and navigation.
async function main(): Promise<void> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'tempo-tui-proto-'));
  try {
    const store = new JsonStore(path.join(tempDir, 'proto-data.json'));
    const output: string[] = [];
    const input = Readable.from(['summary\n', '\n', 'quit\n']);

    const code = await runInteractiveMenu({
      store,
      referenceDate: '2026-12-25',
      input,
      isTTY: false,
      write: (chunk) => {
        if (chunk.length > 0) {
          output.push(chunk);
        }
      },
      writeLine: (line) => {
        output.push(line);
      },
    });

    if (code !== 0) {
      throw new Error(`TUI prototype exited with code ${code}`);
    }
    const rendered = output.join('\n');
    console.log(`tui_demo ok (${rendered.split('\n').length} lines rendered)`);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

await main();
