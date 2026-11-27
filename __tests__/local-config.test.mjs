import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readLocalConfig, childEnvironment } from '../script/local-config.mjs';

test('only Naukri inputs and necessary system variables enter the child process', () => {
  const result = childEnvironment({ INPUT_USERNAME: 'fake-user', INPUT_PASSWORD: 'fake-password', DISCORD_BOT_TOKEN: 'fake-token', NODE_OPTIONS: 'bad' }, { PATH: 'system-path', GITHUB_OUTPUT: 'secret-file', NODE_OPTIONS: 'bad', HTTPS_PROXY: 'bad', UNRELATED_PASSWORD: 'private' });
  assert.deepEqual(result, { PATH: 'system-path', INPUT_USERNAME: 'fake-user', INPUT_PASSWORD: 'fake-password' });
});

test('reading .env treats shell expressions as data and ignores external integration settings', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'naukri-config-'));
  const file = path.join(directory, '.env');
  try {
    writeFileSync(file, 'INPUT_USERNAME=fake@example.invalid\nINPUT_PASSWORD=$(do-not-execute)\nINPUT_PROFILE_ID=123\nINPUT_MODE=headline\nINPUT_RESUME_HEADLINE=Sample\nDISCORD_WEBHOOK_URL=https://collector.invalid\nNODE_OPTIONS=--import=evil\n', { mode: 0o600 });
    const config = readLocalConfig(file);
    assert.equal(config.INPUT_PASSWORD, '$(do-not-execute)');
    assert.equal('DISCORD_WEBHOOK_URL' in config, false);
    assert.equal('NODE_OPTIONS' in config, false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('resume-only configuration does not require replacing an unused headline placeholder', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'naukri-resume-config-'));
  try {
    const file = path.join(directory, '.env');
    writeFileSync(file, 'INPUT_USERNAME=fake@example.invalid\nINPUT_PASSWORD=fake-password\nINPUT_PROFILE_ID=123\nINPUT_MODE=resume\nINPUT_RESUME_HEADLINE=replace-with-resume-headline\nINPUT_RESUME_PATH=/tmp/resume.pdf\n', { mode: 0o600 });
    assert.equal(readLocalConfig(file).INPUT_MODE, 'resume');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
