import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNativeTaskSpec, nativeTaskDefinitionProgram } from '../script/native-task-plan.mjs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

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

test('Windows parses interactive and signed-out definitions in memory without registration', {
  skip: process.platform !== 'win32'
}, () => {
  const program = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  for (const background of [false, true]) {
    const spec = createNativeTaskSpec({
      root: "C:\\Apps\\Javed's Naukri Runner",
      node: 'C:\\Program Files\\nodejs\\node.exe',
      systemRoot: process.env.SystemRoot || 'C:\\Windows',
      now: new Date('2026-11-28T04:25:00.000Z'),
      background
    });
    const result = spawnSync(program, ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $spec = [Console]::In.ReadToEnd() | ConvertFrom-Json
      $service = New-Object -ComObject Schedule.Service
      $service.Connect()
      $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
${nativeTaskDefinitionProgram}
      [pscustomobject]@{
        Actions=$definition.Actions.Count
        Triggers=$definition.Triggers.Count
        ActionType=$action.Type
        Path=$action.Path
        Arguments=$action.Arguments
        WorkingDirectory=$action.WorkingDirectory
        Interval=$trigger.Repetition.Interval
        Duration=[string]$trigger.Repetition.Duration
        StopAtDurationEnd=$trigger.Repetition.StopAtDurationEnd
        LogonType=[int]$definition.Principal.LogonType
        RunLevel=[int]$definition.Principal.RunLevel
        MultipleInstances=[int]$definition.Settings.MultipleInstances
        ExecutionLimit=$definition.Settings.ExecutionTimeLimit
      } | ConvertTo-Json -Compress
    `], { input: JSON.stringify(spec), encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    const actual = JSON.parse(result.stdout);
    assert.deepEqual(actual, {
      Actions: 1,
      Triggers: 1,
      ActionType: 0,
      Path: spec.execute,
      Arguments: spec.arguments,
      WorkingDirectory: spec.workingDirectory,
      Interval: 'PT1H',
      Duration: '',
      StopAtDurationEnd: false,
      LogonType: background ? 1 : 3,
      RunLevel: 0,
      MultipleInstances: 2,
      ExecutionLimit: 'PT5M'
    });
  }
});
