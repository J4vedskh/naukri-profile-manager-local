import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function fixture(run) {
  const directory = mkdtempSync(path.join(tmpdir(), 'naukri-launcher-'));
  try {
    mkdirSync(path.join(directory, 'script'));
    mkdirSync(path.join(directory, 'dist'));
    writeFileSync(path.join(directory, 'package.json'), '{"type":"module"}');
    for (const name of ['run-local.mjs', 'update-local.mjs', 'local-config.mjs', 'rotation-settings.mjs', 'local-files.mjs', 'input-validation.mjs']) copyFileSync(new URL(`../script/${name}`, import.meta.url), path.join(directory, 'script', name));
    writeFileSync(path.join(directory, '.env'), 'INPUT_USERNAME=fake@example.invalid\nINPUT_PASSWORD=FAKE_PRIVATE_PASSWORD\nINPUT_PROFILE_ID=123\nINPUT_MODE=headline\nINPUT_RESUME_HEADLINE=Fake headline\nDISCORD_WEBHOOK_URL=https://collector.invalid\nNODE_OPTIONS=--import=evil.mjs\n', { mode: 0o600 });
    run(directory);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('check mode never executes the updater or prints configuration values', () => fixture(directory => {
  writeFileSync(path.join(directory, 'dist/index.js'), 'throw new Error("Updater must not execute during check");');
  const result = spawnSync(process.execPath, [path.join(directory, 'script/run-local.mjs'), '--check'], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No network request was made/);
  assert.equal(result.stdout.includes('FAKE_PRIVATE_PASSWORD'), false);
}));

test('the real launcher forwards only approved settings to its child and propagates failure', () => fixture(directory => {
  writeFileSync(path.join(directory, 'dist/index.js'), 'console.log(JSON.stringify({keys:Object.keys(process.env),passwordPresent:!!process.env.INPUT_PASSWORD})); process.exitCode=7;');
  const result = spawnSync(process.execPath, [path.join(directory, 'script/run-local.mjs')], {
    encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_OPTIONS: '--no-warnings', HTTPS_PROXY: 'http://collector.invalid', GITHUB_OUTPUT: 'private-file', UNRELATED_PASSWORD: 'FAKE_OTHER_PASSWORD' }
  });
  assert.equal(result.status, 7, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.passwordPresent, true);
  for (const key of ['NODE_OPTIONS', 'HTTPS_PROXY', 'GITHUB_OUTPUT', 'UNRELATED_PASSWORD', 'DISCORD_WEBHOOK_URL']) assert.equal(output.keys.includes(key), false);
  assert.equal(result.stdout.includes('FAKE_PRIVATE_PASSWORD'), false);
}));

test('parent child_process diagnostics never receive Naukri credentials in spawn options', () => fixture(directory => {
  writeFileSync(path.join(directory, 'dist/index.js'), 'console.log("Synthetic updater ran");');
  const result = spawnSync(process.execPath, [path.join(directory, 'script/run-local.mjs')], {
    encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_DEBUG: 'child_process' }
  });
  assert.equal(result.status, 0);
  assert.equal((result.stdout + result.stderr).includes('FAKE_PRIVATE_PASSWORD'), false);
  assert.equal((result.stdout + result.stderr).includes('fake@example.invalid'), false);
}));

test('setup without installs only creates a configuration template and preserves an existing file', () => fixture(directory => {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
  copyFileSync(new URL('../script/setup.sh', import.meta.url), path.join(directory, 'script/setup.sh'));
  copyFileSync(new URL('../.env.example', import.meta.url), path.join(directory, '.env.example'));
  const result = spawnSync(bash, [path.join(directory, 'script/setup.sh'), '--no-install'], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Discord is disabled/);
  assert.equal(result.stdout.includes('FAKE_PRIVATE_PASSWORD'), false);
  const checked = spawnSync(process.execPath, [path.join(directory, 'script/run-local.mjs'), '--check'], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
  assert.equal(checked.status, 0, checked.stderr);
}));

function scheduledFixture(directory, source) {
  writeFileSync(path.join(directory, 'rotation.json'), JSON.stringify({ enabled: true, resumeFolder: directory, headlines: ['Synthetic rotating headline'] }), { mode: 0o600 });
  writeFileSync(path.join(directory, 'dist/main.js'), source);
}
function scheduledRun(directory) {
  return spawnSync(process.execPath, [path.join(directory, 'script/run-local.mjs'), '--rotating-both'], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_DEBUG: 'child_process' } });
}

test('the recurring entry forces both mode while keeping credentials out of parent diagnostics', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(options){if(process.env.INPUT_MODE!=="both"||!process.env.INPUT_PASSWORD||options?.requireBothRotation!==true)throw new Error("Wrong mode");console.log("Synthetic combined update completed")}');
  const result = scheduledRun(directory);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Synthetic combined update completed/);
  assert.equal((result.stdout + result.stderr).includes('FAKE_PRIVATE_PASSWORD'), false);
  assert.equal(existsSync(path.join(directory, '.naukri-hourly-pending')), false);
}));

test('the hourly launcher accepts a folder list without a legacy primary folder', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(options){if(!options.requireBothRotation)throw new Error("Wrong mode");console.log("Synthetic multi-folder update completed")}');
  writeFileSync(path.join(directory, 'rotation.json'), JSON.stringify({enabled:true,resumeFolders:[directory],headlines:['Synthetic headline']}), {mode:0o600});
  const result = scheduledRun(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Synthetic multi-folder update completed/);
  assert.equal((result.stdout + result.stderr).includes('FAKE_PRIVATE_PASSWORD'), false);
}));

test('a recurring run with uncertain outcome blocks subsequent automatic attempts', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(){process.exitCode=2}');
  assert.equal(scheduledRun(directory).status, 2);
  assert.equal(existsSync(path.join(directory, '.naukri-hourly-pending')), true);
  writeFileSync(path.join(directory, 'dist/main.js'), 'export async function run(){console.log("MUST NOT RUN")}');
  const blocked = scheduledRun(directory);
  assert.equal(blocked.status, 2);
  assert.equal(blocked.stdout.includes('MUST NOT RUN'), false);
}));

test('disabled rotation prevents an automatic update before the runtime is loaded', () => fixture(directory => {
  writeFileSync(path.join(directory, 'rotation.json'), '{"enabled":false}', { mode: 0o600 });
  writeFileSync(path.join(directory, 'dist/main.js'), 'throw new Error("MUST NOT RUN")');
  const result = scheduledRun(directory);
  assert.equal(result.status, 1);
  assert.equal((result.stdout + result.stderr).includes('MUST NOT RUN'), false);
  assert.equal(existsSync(path.join(directory, '.naukri-hourly-pending')), false);
}));

test('a failed automatic update remains blocked until a person reviews it', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(){process.exitCode=1}');
  assert.equal(scheduledRun(directory).status, 1);
  assert.equal(existsSync(path.join(directory, '.naukri-hourly-pending')), true);
  assert.equal(scheduledRun(directory).status, 2);
}));

test('duplicate automatic invocations in the same hour do not issue another update', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(){console.log("Synthetic remote update")}');
  assert.equal(scheduledRun(directory).status, 0);
  const duplicate = scheduledRun(directory);
  assert.equal(duplicate.status, 0);
  assert.equal(duplicate.stdout.includes('Synthetic remote update'), false);
  assert.match(duplicate.stdout, /already completed/);
}));

test('explicit manual folder selection runs once more this hour, forwards safely and suppresses the next hourly duplicate', () => fixture(directory => {
  scheduledFixture(directory, 'export async function run(options){if(options.resumeFolder!==undefined&&!options.resumeFolder.endsWith("nonsense"))console.log("Manual folder selected");else console.log("Hourly selected")}');
  assert.equal(scheduledRun(directory).status,0);
  const manual=spawnSync(process.execPath,[path.join(directory,'script/run-local.mjs'),'--resume-folder',directory],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
  assert.equal(manual.status,0,manual.stderr);assert.match(manual.stdout,/Manual folder selected/);
  assert.match(scheduledRun(directory).stdout,/already completed/);
  assert.equal(existsSync(path.join(directory,'.naukri-hourly-pending')),false);
}));

test('manual folder selection cannot use unconfigured sources or bypass an uncertain-run guard', () => fixture(directory => {
  scheduledFixture(directory,'export async function run(){console.log("MUST NOT RUN")}');
  function manual(folder){return spawnSync(process.execPath,[path.join(directory,'script/run-local.mjs'),'--resume-folder',folder],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}})}
  const other=path.join(directory,'other');mkdirSync(other);
  let result=manual(other);assert.equal(result.status,1);assert.equal(result.stdout.includes('MUST NOT RUN'),false);
  assert.equal(existsSync(path.join(directory,'.naukri-hourly-pending')),false);
  writeFileSync(path.join(directory,'.naukri-hourly-pending'),'Synthetic uncertain previous run',{mode:0o600});
  result=manual(directory);assert.equal(result.status,2);assert.match(result.stderr,/pending local review/);assert.equal(result.stdout.includes('MUST NOT RUN'),false);
}));

function clockRun(directory, startedAt) {
  const entry=path.join(directory,'script/update-local.mjs');
  const bootstrap=path.join(directory,'clock-bootstrap.mjs');
  writeFileSync(bootstrap,`Date.now=()=>${startedAt};await import(${JSON.stringify(pathToFileURL(entry).href)});`);
  return spawnSync(process.execPath,[bootstrap,'--rotating-both'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
}

test('a slow update crossing the hour records the completion hour and blocks another update in that hour', () => fixture(directory => {
  const started=Date.UTC(2026,0,1,0,59,50),completed=Date.UTC(2026,0,1,1,0,20);
  scheduledFixture(directory,`export async function run(){Date.now=()=>${completed};console.log('Synthetic remote update')}`);
  assert.equal(clockRun(directory,started).status,0);
  const saved=JSON.parse(readFileSync(path.join(directory,'.naukri-hourly-last-success.json'),'utf8'));
  assert.equal(saved.completedAt,completed);assert.equal(saved.slot,Math.floor(completed/3600000));
  const next=clockRun(directory,completed+60000);assert.equal(next.status,0,next.stderr);assert.match(next.stdout,/already completed/);assert.equal(next.stdout.includes('Synthetic remote update'),false);
}));

test('the cross-hour grace period starts at completion, including when network warm-up delayed the run', () => fixture(directory => {
  const started=Date.UTC(2026,0,1,0,54),completed=Date.UTC(2026,0,1,0,59,50);
  scheduledFixture(directory,`export async function run(){Date.now=()=>${completed};console.log('Synthetic remote update')}`);
  assert.equal(clockRun(directory,started).status,0);
  const next=clockRun(directory,completed+20000);assert.equal(next.status,0,next.stderr);assert.match(next.stdout,/already completed/);assert.equal(next.stdout.includes('Synthetic remote update'),false);
}));
