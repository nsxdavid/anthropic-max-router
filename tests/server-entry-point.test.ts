import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'node:test';
import { isEntryPoint } from '../src/router/server.js';

it('isEntryPoint resolves symbolic links on both sides', () => {
  const serverPath = fileURLToPath(new URL('../src/router/server.ts', import.meta.url));
  const testPath = fileURLToPath(import.meta.url);
  // The package's bin entries are symbolic links with another name, which point at the file.
  const directory = mkdtempSync(join(tmpdir(), 'max-router-entry-point-'));
  const linkPath = join(directory, 'max-router');
  symlinkSync(serverPath, linkPath);

  assert.equal(isEntryPoint(linkPath, serverPath), true);
  assert.equal(isEntryPoint(serverPath, serverPath), true);
  assert.equal(isEntryPoint(testPath, serverPath), false);

  rmSync(directory, { recursive: true, force: true });
});

it('isEntryPoint is false when the process has no entry script', () => {
  // A host that evaluates the module, such as `node -e`, passes no entry script.
  assert.equal(isEntryPoint(undefined, fileURLToPath(import.meta.url)), false);
});
