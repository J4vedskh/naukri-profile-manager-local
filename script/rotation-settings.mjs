import { lstatSync, realpathSync } from 'node:fs';
import { join,dirname,basename,resolve } from 'node:path';
import { localPath, readLocalBytes } from './local-files.mjs';

export function readRotationSettings(directory) {
  // An absent optional file must not change legacy checkout requirements.
  const candidate = join(directory, 'rotation.json');
  try { lstatSync(candidate); } catch (error) { if (error.code === 'ENOENT') return { enabled: false, resumeFolder: '', headlines: [] }; throw error; }
  return readRotationFile(join(realpathSync(directory),'rotation.json'));
}

export function readRotationFile(value) {
  const path=resolve(value);
  const filename=localPath(join(realpathSync(dirname(path)),basename(path)),false,false);
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readLocalBytes(filename, 256 * 1024, true, false)));
  if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(key => !['enabled', 'resumeFolder', 'headlines'].includes(key)) || typeof input.enabled !== 'boolean') throw new Error('Invalid rotation settings');
  if (input.resumeFolder !== undefined && (typeof input.resumeFolder !== 'string' || input.resumeFolder.length > 4096)) throw new Error('Invalid resume folder');
  if (input.headlines !== undefined && (!Array.isArray(input.headlines) || input.headlines.length > 100)) throw new Error('Invalid headline list');
  const headlines = [];
  for (const raw of input.headlines || []) {
    if (typeof raw !== 'string' || /[\r\n\u0000]/.test(raw)) throw new Error('Invalid headline');
    const value = raw.trim();
    if (value.length > 250) throw new Error('Headline too long');
    if (value && !headlines.includes(value)) headlines.push(value);
  }
  const resumeFolder = (input.resumeFolder || '').trim();
  return { enabled: input.enabled && (!!resumeFolder || headlines.length > 0), resumeFolder, headlines };
}
