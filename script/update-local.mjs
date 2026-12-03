import { readLocalConfig } from './local-config.mjs';
import { readRotationSettings, configuredResumeFolders, selectedResumeFolder } from './rotation-settings.mjs';
import { parseArgs } from 'node:util';
import { readLocalBytes, localPath } from './local-files.mjs';
import { openSync, writeFileSync, closeSync, unlinkSync, lstatSync, fstatSync, fsyncSync, renameSync, realpathSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

async function automaticRun(root, resumeFolder) {
  const pending = join(root, '.naukri-hourly-pending');
  const lastFile = join(root, '.naukri-hourly-last-success.json');
  let fd;
  try { fd = openSync(pending, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.error('Automatic update is blocked pending local review. No request was sent.');
    process.exitCode = 2; return;
  }
  const identity = fstatSync(fd, { bigint: true });
  try { writeFileSync(fd, 'Pending automatic run. Review before removing if interrupted.\n'); fsyncSync(fd); }
  finally { closeSync(fd); }
  function release() {
    try {
      const current = lstatSync(pending, { bigint: true });
      if (identity.dev !== current.dev || identity.ino !== current.ino || current.isSymbolicLink()) throw new Error('Guard replaced');
      unlinkSync(pending);
    } catch {
      console.error('Automatic update state changed; local review is required before another run.');
      process.exitCode = 2;
    }
  }
  const startedAt = Date.now(), slot = Math.floor(startedAt / 3600000);
  let previous;
  try { lstatSync(lastFile); previous = JSON.parse(readLocalBytes(lastFile, 512, true, false).toString('utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous) {
    if (previous.version !== 1 || !Number.isSafeInteger(previous.slot) || !Number.isSafeInteger(previous.startedAt) || previous.slot < 0 || previous.startedAt < 0) throw new Error('Invalid automatic run record');
    const previousCompletion = previous.completedAt ?? previous.startedAt;
    if (!Number.isSafeInteger(previousCompletion) || previousCompletion < previous.startedAt) throw new Error('Invalid automatic completion record');
    if (previous.slot > slot || previousCompletion > startedAt) throw new Error('Clock needs review');
    // An explicit local manual request may run again this hour. It still uses
    // the same exclusive pending guard and records success for the scheduler.
    if (resumeFolder === undefined && (previous.slot === slot || startedAt - previousCompletion < 300000)) {
      console.log('Hourly update already completed for this interval. No request was sent.'); release(); return;
    }
  }
  const { run } = await import('../dist/main.js');
  await run({ requireBothRotation: true, resumeFolder });
  if (process.exitCode) return; // Failures keep the guard; never replay blindly.
  const temporary = join(root, '.naukri-hourly-last-success.' + randomBytes(12).toString('hex') + '.tmp');
  let output;
  try {
    const completedAt = Date.now();
    if (completedAt < startedAt) throw new Error('Clock moved backwards');
    localPath(lastFile, true, false);
    output = openSync(temporary, 'wx', 0o600);
    writeFileSync(output, JSON.stringify({ version: 1, slot: Math.floor(completedAt / 3600000), startedAt, completedAt }) + '\n'); fsyncSync(output);
    closeSync(output); output = undefined;
    renameSync(temporary, lastFile);
  } catch {
    console.error('Naukri requests returned HTTP 200, but automatic run state was not saved. Local review is required.');
    process.exitCode = 2; return;
  } finally {
    if (output !== undefined) closeSync(output);
    try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  release();
}

try {
  const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
  process.chdir(root);
  const { values: flags } = parseArgs({ options: { 'rotating-both': { type: 'boolean' }, 'resume-folder': { type: 'string' } } });
  const resumeFolder = flags['resume-folder'];
  const automated = flags['rotating-both'] || resumeFolder !== undefined;
  if (automated) {
    const rotation = readRotationSettings(root);
    if (!rotation.enabled || !configuredResumeFolders(rotation).length || !rotation.headlines.length) throw new Error('Both rotation sources required');
    selectedResumeFolder(rotation, resumeFolder);
  }
  const values = readLocalConfig(new URL('../.env', import.meta.url));
  Object.assign(process.env, values, automated ? { INPUT_MODE: 'both' } : {});
  if (automated) await automaticRun(root, resumeFolder);
  else await import('../dist/index.js');
} catch {
  console.error('Local update could not start. Check private configuration and runtime files.');
  process.exitCode = 1;
}
