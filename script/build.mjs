import { stripTypeScriptTypes } from 'node:module';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function build(output) {
  const source = fileURLToPath(new URL('../src', import.meta.url));
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const input = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(input);
      else if (entry.name.endsWith('.ts')) {
        const relative = path.relative(source, input).replace(/\.ts$/, '.js');
        const destination = path.join(output, relative);
        mkdirSync(path.dirname(destination), { recursive: true });
        writeFileSync(destination, stripTypeScriptTypes(readFileSync(input, 'utf8'), { mode: 'strip' }));
        const check = spawnSync(process.execPath, ['--check', destination], { stdio: 'inherit' });
        if (check.error || check.status !== 0) throw new Error('JavaScript syntax check failed');
      }
    }
  }
  visit(source);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  build(fileURLToPath(new URL('../dist', import.meta.url)));
  console.log('Built and syntax-checked local runtime modules without downloaded packages.');
}
