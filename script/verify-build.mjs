import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = mkdtempSync(path.join(tmpdir(), 'naukri-build-'));
function files(directory, base = directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(directory, entry.name), base) : [path.relative(base, path.join(directory, entry.name))]).sort();
}
try {
  build(temporary);
  const expected = files(temporary);
  const actual = files(path.join(root, 'dist'));
  if (JSON.stringify(expected) !== JSON.stringify(actual) || expected.some(name => !readFileSync(path.join(temporary, name)).equals(readFileSync(path.join(root, 'dist', name))))) throw new Error('dist differs from source build');
  console.log(`Verified ${expected.length} built modules match the source exactly.`);
} catch {
  console.error('Build verification failed. Run npm run package, inspect dist, and retry.');
  process.exitCode = 1;
} finally { rmSync(temporary, { recursive: true, force: true }); }
