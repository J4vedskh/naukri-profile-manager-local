import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, unlinkSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beginRotation, resumeCandidates } from '../dist/utils/rotation.js';
import { readRotationSettings, configuredResumeFolders } from '../script/rotation-settings.mjs';
import { localPath } from '../script/local-files.mjs';
import { readLocalConfig } from '../script/local-config.mjs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

function fixture(run) {
  const root = mkdtempSync(path.join(tmpdir(), 'naukri-rotation-unit-'));
  const folder = path.join(root, 'resumes'); mkdirSync(folder);
  writeFileSync(path.join(folder, 'b.docx'), 'fixture'); writeFileSync(path.join(folder, 'A.pdf'), 'fixture');
  const settings = { enabled: true, resumeFolder: folder, headlines: ['One', 'Two', 'Three'] };
  const identity = { mode: 'both', username: 'fake@example.invalid', profileId: 'fake-id' };
  try { return run(root, folder, settings, identity); } finally { rmSync(root, { recursive: true, force: true }); }
}

test('folder discovery is nonrecursive and ignores unsupported, hidden and Office temporary files', () => fixture((root, folder) => {
  writeFileSync(path.join(folder, 'notes.txt'), 'fixture'); writeFileSync(path.join(folder, '.hidden.pdf'), 'fixture'); writeFileSync(path.join(folder, '~$Word.docx'), 'fixture');
  mkdirSync(path.join(folder, 'nested')); writeFileSync(path.join(folder, 'nested/c.pdf'), 'fixture');
  assert.deepEqual(resumeCandidates(folder).map(name => path.basename(name)), ['A.pdf', 'b.docx']);
  assert.throws(() => resumeCandidates(path.join(root, 'not-found')));
}));

test('no-commit transactions repeat the same choices and successful commits survive new instances', () => fixture((root, _folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root);
  assert.equal(lease.headline, 'One'); assert.equal(path.basename(lease.resumePath), 'A.pdf'); lease.close();
  lease = beginRotation(settings, identity, root);
  assert.equal(lease.headline, 'One'); lease.commit(); lease.close();
  lease = beginRotation(settings, identity, root);
  assert.equal(lease.headline, 'Two'); assert.equal(path.basename(lease.resumePath), 'b.docx'); lease.close();
}));

test('the exclusive lock rejects a second selector and releases after close', () => fixture((root, _folder, settings, identity) => {
  const lease = beginRotation(settings, identity, root);
  try { assert.throws(() => beginRotation(settings, identity, root)); } finally { lease.close(); }
  const next = beginRotation(settings, identity, root); next.close();
  assert.equal(existsSync(path.join(root, '.naukri-rotation/update.lock')), false);
}));

test('changed lists and folders restart safely when the previous choice is unavailable', () => fixture((root, folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root); lease.commit(); lease.close();
  unlinkSync(path.join(folder, 'A.pdf')); settings.headlines = ['Replacement', 'Another'];
  lease = beginRotation(settings, identity, root);
  assert.equal(lease.headline, 'Replacement'); assert.equal(path.basename(lease.resumePath), 'b.docx'); lease.commit(); lease.close();
  const other = path.join(root, 'other'); mkdirSync(other); writeFileSync(path.join(other, 'C.pdf'), 'fixture'); settings.resumeFolder = other;
  lease = beginRotation(settings, identity, root); assert.equal(path.basename(lease.resumePath), 'C.pdf'); lease.close();
}));

test('different accounts do not reuse each other’s cursors and state contains no source text', () => fixture((root, folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root); lease.commit(); lease.close();
  lease = beginRotation(settings, { ...identity, username: 'other@example.invalid' }, root);
  assert.equal(lease.headline, 'One'); lease.close();
  const stored = readFileSync(path.join(root, '.naukri-rotation/state.json'), 'utf8');
  for (const value of [identity.username, identity.profileId, folder, 'One', 'A.pdf']) assert.equal(stored.includes(value), false);
}));

test('invalid state fails closed and does not strand its lock', () => fixture((root, _folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root); lease.close();
  writeFileSync(path.join(root, '.naukri-rotation/state.json'), '{"version":1,"unexpected":"private"}', { mode: 0o600 });
  assert.throws(() => beginRotation(settings, identity, root));
  assert.equal(existsSync(path.join(root, '.naukri-rotation/update.lock')), false);
}));

test('rotation settings preserve order while removing blanks and exact duplicates', () => fixture((root, folder) => {
  writeFileSync(path.join(root, 'rotation.json'), JSON.stringify({ enabled: true, resumeFolder: folder, headlines: [' Two ', '', 'One', 'Two', '#Hashtag headline'] }), { mode: 0o600 });
  assert.deepEqual(readRotationSettings(root).headlines, ['Two', 'One', '#Hashtag headline']);
}));

test('malformed, oversized and invalid headline settings are rejected', () => fixture(root => {
  for (const value of ['{bad', JSON.stringify({ enabled: true, headlines: ['x'.repeat(251)] }), JSON.stringify({ enabled: true, headlines: ['one\ntwo'] }), ' '.repeat(256 * 1024 + 1)]) {
    writeFileSync(path.join(root, 'rotation.json'), value, { mode: 0o600 });
    assert.throws(() => readRotationSettings(root));
  }
}));

test('an empty enabled rotation configuration leaves legacy single settings active', () => fixture(root => {
  writeFileSync(path.join(root, 'rotation.json'), '{"enabled":true,"resumeFolder":"","headlines":[]}', { mode: 0o600 });
  assert.equal(readRotationSettings(root).enabled, false);
}));

test('a failed initial lock write removes only the lock created by that attempt', t => fixture((root, _folder, settings, identity) => {
  t.mock.method(fs, 'writeFileSync', () => { throw new Error('Synthetic disk write failure'); }); syncBuiltinESMExports();
  try { assert.throws(() => beginRotation(settings, identity, root)); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(existsSync(path.join(root, '.naukri-rotation/update.lock')), false);
}));

test('optional rotation does not impose a resume-volume restriction on a legacy checkout', { skip: process.platform !== 'win32' }, () => {
  assert.equal(readRotationSettings('Z:/synthetic-checkout-without-settings').enabled, false);
});

test('changing only configured folder capitalization does not restart Windows rotation', { skip: process.platform !== 'win32' }, () => fixture((root, _folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root); lease.commit(); lease.close();
  lease = beginRotation({ ...settings, resumeFolder: settings.resumeFolder.toUpperCase() }, identity, root);
  assert.equal(path.basename(lease.resumePath), 'b.docx'); lease.close();
}));

test('launcher validation accepts configured rotation sources instead of legacy placeholders', () => fixture((root, folder) => {
  writeFileSync(path.join(root, 'rotation.json'), JSON.stringify({ enabled: true, resumeFolder: folder, headlines: ['Synthetic headline'] }), { mode: 0o600 });
  const file = path.join(root, '.env');
  writeFileSync(file, 'INPUT_USERNAME=fake@example.invalid\nINPUT_PASSWORD=fake-password\nINPUT_PROFILE_ID=123\nINPUT_MODE=both\nINPUT_RESUME_HEADLINE=replace-with-resume-headline\nINPUT_RESUME_PATH=\n', { mode: 0o600 });
  assert.equal(readLocalConfig(file).INPUT_MODE, 'both');
}));

test('UNC and device paths are rejected before filesystem inspection on Windows', { skip: process.platform !== 'win32' }, () => {
  for (const value of ['\\\\collector.invalid\\share', '\\\\?\\C:\\folder', 'Z:/folder']) assert.throws(() => localPath(value));
});

test('POSIX symbolic links cannot be used for rotation inputs', { skip: process.platform === 'win32' }, () => fixture((root, folder) => {
  const link = path.join(root, 'link'); symlinkSync(folder, link, 'dir');
  assert.throws(() => resumeCandidates(link));
}));

test('multiple folders rotate independently from headlines and distinguish identical basenames', () => fixture((root, folder, settings, identity) => {
  const other = path.join(root, 'other'); mkdirSync(other);
  writeFileSync(path.join(other, 'A.pdf'), 'different fixture');
  settings.resumeFolders = [other];
  for (const [file, headline] of [[path.join(folder, 'A.pdf'), 'One'], [path.join(folder, 'b.docx'), 'Two'], [path.join(other, 'A.pdf'), 'Three'], [path.join(folder, 'A.pdf'), 'One']]) {
    let lease = beginRotation(settings, identity, root);
    assert.equal(lease.resumePath, file); assert.equal(lease.headline, headline); lease.close();
    lease = beginRotation(settings, identity, root);
    assert.equal(lease.resumePath, file); lease.commit(); lease.close();
  }
  const state = readFileSync(path.join(root, '.naukri-rotation/state.json'), 'utf8');
  for (const value of [folder, other, 'A.pdf', 'One']) assert.equal(state.includes(value), false);
}));

test('duplicate canonical folders are read once and preserve legacy single-folder cursors', () => fixture((root, folder, settings, identity) => {
  let lease = beginRotation(settings, identity, root); lease.commit(); lease.close();
  settings.resumeFolders = [path.join(folder, '.')];
  assert.equal(resumeCandidates([folder, path.join(folder, '.')]).length, 2);
  lease = beginRotation(settings, identity, root);
  assert.equal(path.basename(lease.resumePath), 'b.docx'); lease.close();
}));

test('additional-folder-only settings work with launcher validation and reject invalid folder lists', () => fixture((root, folder) => {
  const config = path.join(root, 'rotation.json');
  writeFileSync(config, JSON.stringify({ enabled: true, resumeFolders: [folder, folder], headlines: ['One'] }), { mode: 0o600 });
  const settings = readRotationSettings(root);
  assert.deepEqual(configuredResumeFolders(settings), [folder]);
  const file = path.join(root, '.env');
  writeFileSync(file, 'INPUT_USERNAME=fake@example.invalid\nINPUT_PASSWORD=fake-password\nINPUT_PROFILE_ID=123\nINPUT_MODE=both\n', { mode: 0o600 });
  assert.equal(readLocalConfig(file).INPUT_MODE, 'both');
  for (const resumeFolders of ['bad', [null], ['x\ny'], ['x'.repeat(4097)], Array(21).fill(folder)]) {
    writeFileSync(config, JSON.stringify({ enabled: true, resumeFolders }), { mode: 0o600 });
    assert.throws(() => readRotationSettings(root));
  }
}));

test('candidate and directory entry caps apply across the entire folder list', () => fixture((root, folder) => {
  const other = path.join(root, 'other'); mkdirSync(other);
  for (let i=0;i<199;i++) writeFileSync(path.join(other, `${i}.pdf`), 'fixture');
  assert.throws(() => resumeCandidates([folder, other]), /Too many resumes/);
  for (let i=0;i<199;i++) unlinkSync(path.join(other, `${i}.pdf`));
  writeFileSync(path.join(other, 'C.pdf'), 'fixture');
  for (let i=0;i<500;i++) {writeFileSync(path.join(folder, `${i}.txt`), '');writeFileSync(path.join(other, `${i}.txt`), '');}
  assert.throws(() => resumeCandidates([folder, other]), /too many entries/);
}));

test('an invalid additional folder fails closed and releases its rotation lock', () => fixture((root, _folder, settings, identity) => {
  settings.resumeFolders = [path.join(root, 'missing')];
  assert.throws(() => beginRotation(settings, identity, root));
  assert.equal(existsSync(path.join(root, '.naukri-rotation/update.lock')), false);
}));

test('one requested configured folder preserves the combined resume cycle and advances the next headline', () => fixture((root, folder, settings, identity) => {
  const other = path.join(root, 'extra'); mkdirSync(other);
  writeFileSync(path.join(other, 'C.pdf'), 'fixture'); writeFileSync(path.join(other, 'D.docx'), 'fixture');
  settings.resumeFolders = [other];
  let lease = beginRotation(settings, identity, root); lease.commit(); lease.close();
  lease = beginRotation(settings, identity, root, {resumeFolder:other});
  assert.equal(lease.resumePath,path.join(other,'C.pdf')); assert.equal(lease.headline,'Two'); lease.close();
  lease = beginRotation(settings, identity, root, {resumeFolder:other}); lease.commit(); lease.close();
  lease = beginRotation(settings, identity, root);
  assert.equal(lease.resumePath,path.join(other,'D.docx')); assert.equal(lease.headline,'Three'); lease.commit(); lease.close();
  lease = beginRotation(settings, identity, root);
  assert.equal(lease.resumePath,path.join(folder,'A.pdf')); lease.close();
  assert.throws(()=>beginRotation(settings, identity, root, {resumeFolder:root}), /not configured/);
  assert.equal(existsSync(path.join(root,'.naukri-rotation/update.lock')),false);
}));
