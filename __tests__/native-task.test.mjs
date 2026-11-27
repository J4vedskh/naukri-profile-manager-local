import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNativeTaskSpec } from '../script/native-task-plan.mjs';

test('native hourly task invokes only the local Node runner and never a model', () => {
  const now = new Date(2026, 10, 27, 10, 25);
  const spec = createNativeTaskSpec({ root: 'C:\\Apps\\Naukri', node: 'C:\\Program Files\\nodejs\\node.exe', systemRoot: 'C:\\Windows', now });
  assert.equal(spec.interval, 'PT1H');
  assert.equal(spec.firstRun, new Date(2026, 10, 27, 11, 0).toISOString());
  assert.equal(spec.logon, 'Interactive');
  assert.equal(spec.workingDirectory, 'C:\\Apps\\Naukri');
  assert.match(spec.arguments, /--rotating-both/);
  assert.match(spec.arguments, /-NoProfile -NonInteractive -WindowStyle Hidden/);
  assert.equal(/codex|openai|claude|gh auth|password/i.test(spec.arguments), false);
  assert.equal(spec.multipleInstances, 'IgnoreNew');
});

test('paths with spaces, apostrophes and shell metacharacters stay data instead of executable source', () => {
  for (const root of ["C:\\Apps\\O'Neil $data;folder", 'C:\\Apps\\Javed’s Projects']) {
    const spec = createNativeTaskSpec({ root, node: 'C:\\Program Files\\nodejs\\node.exe', systemRoot: 'C:\\Windows' });
    const encoded=spec.arguments.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/)?.[1];
    assert.ok(encoded);
    assert.equal(JSON.parse(Buffer.from(encoded,'base64').toString('utf8')).runner,root+'\\script\\run-local.mjs');
    assert.equal(spec.arguments.includes(root),false);
  }
});

test('signed-out mode requests local Windows credentials without putting them in the task plan', () => {
  const spec = createNativeTaskSpec({ root: 'C:\\Apps\\Naukri', node: 'C:\\Program Files\\nodejs\\node.exe', systemRoot: 'C:\\Windows', background: true, disabled: true });
  assert.equal(spec.logon, 'Password');
  assert.equal(spec.disabled, true);
  assert.equal('password' in spec, false);
  assert.equal('credentials' in spec, false);
});

test('network namespaces and unsafe command-line paths are rejected', () => {
  for (const root of ['\\\\server\\share', '\\\\?\\C:\\Apps', 'C:\\bad"name', 'C:\\bad\nname']) assert.throws(() => createNativeTaskSpec({ root, node: 'C:\\node.exe', systemRoot: 'C:\\Windows' }));
});
