import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { run } from '../dist/main.js';

test('Windows UNC, device and other-drive resume paths are rejected before opening a file', { skip: process.platform !== 'win32' }, async t => {
  let attempts = 0;
  t.mock.method(fs, 'openSync', () => { attempts++; throw new Error('Test blocked file access'); });
  t.mock.method(console, 'error', () => {});
  syncBuiltinESMExports();
  const saved = { ...process.env };
  const exitCode = process.exitCode;
  const previousDirectory = process.cwd();
  const workspace = fs.mkdtempSync(path.join(tmpdir(), 'naukri-file-policy-'));
  process.chdir(workspace);
  try {
    Object.assign(process.env, { INPUT_USERNAME: 'fake@example.invalid', INPUT_PASSWORD: 'fake-password', INPUT_PROFILE_ID: '123', INPUT_MODE: 'resume' });
    for (const value of ['\\\\collector.invalid\\share\\resume.pdf', '//collector.invalid/share/resume.pdf', '\\\\?\\UNC\\collector.invalid\\share\\resume.pdf', '\\\\?\\C:\\resume.pdf', 'Z:/resume.pdf']) {
      process.env.INPUT_RESUME_PATH = value;
      await run();
      assert.equal(process.exitCode, 1);
    }
    t.mock.method(fs, 'lstatSync', () => ({ isSymbolicLink: () => true }));
    syncBuiltinESMExports();
    process.env.INPUT_RESUME_PATH = path.join(path.parse(process.execPath).root, 'junction', 'resume.pdf');
    await run();
    assert.equal(attempts, 0);
  } finally {
    process.env = saved;
    process.exitCode = exitCode;
    process.chdir(previousDirectory);
    fs.rmSync(workspace, { recursive: true, force: true });
    t.mock.restoreAll(); syncBuiltinESMExports();
  }
});
