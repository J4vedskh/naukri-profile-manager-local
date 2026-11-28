import { lstatSync, realpathSync } from 'node:fs';
import { join,dirname,basename,resolve } from 'node:path';
import { localPath, readLocalBytes } from './local-files.mjs';

// Preserve the legacy primary folder while allowing additional explicit folders.
// Never infer subfolders or follow links to discover more sources.
export function configuredResumeFolders(settings) {
  if (settings.resumeFolder !== undefined && (typeof settings.resumeFolder !== 'string' || settings.resumeFolder.length > 4096)) throw new Error('Invalid resume folder');
  if (settings.resumeFolders !== undefined && (!Array.isArray(settings.resumeFolders) || settings.resumeFolders.length > 20)) throw new Error('Invalid resume folders');
  const folders = [], seen = new Set();
  for (const raw of [settings.resumeFolder || '', ...(settings.resumeFolders || [])]) {
    if (typeof raw !== 'string' || raw.length > 4096 || /[\r\n\u0000]/.test(raw)) throw new Error('Invalid resume folder');
    const value = raw.trim(), key = process.platform === 'win32' ? value.replaceAll('/', '\\').toLowerCase() : value;
    if (value && !seen.has(key)) { folders.push(value); seen.add(key); }
  }
  if (folders.length > 20) throw new Error('Too many resume folders');
  return folders;
}

export function selectedResumeFolder(settings, requested) {
  if (requested === undefined) return undefined;
  const canonical = value => realpathSync(localPath(value));
  const folder = canonical(requested);
  const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
  if (!configuredResumeFolders(settings).some(value => key(canonical(value)) === key(folder))) throw new Error('Resume folder is not configured');
  return folder;
}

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
  if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(key => !['enabled', 'resumeFolder', 'resumeFolders', 'headlines'].includes(key)) || typeof input.enabled !== 'boolean') throw new Error('Invalid rotation settings');
  const resumeFolders = configuredResumeFolders(input);
  if (input.headlines !== undefined && (!Array.isArray(input.headlines) || input.headlines.length > 100)) throw new Error('Invalid headline list');
  const headlines = [];
  for (const raw of input.headlines || []) {
    if (typeof raw !== 'string' || /[\r\n\u0000]/.test(raw)) throw new Error('Invalid headline');
    const value = raw.trim();
    if (value.length > 250) throw new Error('Headline too long');
    if (value && !headlines.includes(value)) headlines.push(value);
  }
  const resumeFolder = (input.resumeFolder || '').trim();
  return { enabled: input.enabled && (resumeFolders.length > 0 || headlines.length > 0), resumeFolder, resumeFolders, headlines };
}
