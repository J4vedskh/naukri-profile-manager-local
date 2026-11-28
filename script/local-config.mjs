import { readFileSync, openSync, fstatSync, closeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRotationSettings, configuredResumeFolders } from './rotation-settings.mjs';
import { isPlaceholder } from './input-validation.mjs';

const inputKeys = new Set(['INPUT_USERNAME', 'INPUT_PASSWORD', 'INPUT_PROFILE_ID', 'INPUT_MODE', 'INPUT_RESUME_HEADLINE', 'INPUT_RESUME_PATH']);
const systemKeys = new Set(['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LANG', 'TZ']);

export function readLocalConfig(filename) {
  const descriptor = openSync(filename, 'r');
  let contents;
  try {
    if (process.platform !== 'win32' && (fstatSync(descriptor).mode & 0o077)) throw new Error('Configuration permissions are too broad');
    contents = readFileSync(descriptor, 'utf8');
  } finally { closeSync(descriptor); }
  const values = {};
  for (const raw of contents.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const separator = line.indexOf('=');
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2 && ["'", '"'].includes(value[0]) && value.at(-1) === value[0]) value = value.slice(1, -1);
    if (inputKeys.has(key)) values[key] = value;
  }
  if (!values.INPUT_USERNAME || !values.INPUT_PASSWORD || !/^[A-Za-z0-9_-]{1,200}$/.test(values.INPUT_PROFILE_ID || '')) throw new Error('Required configuration missing');
  const mode = (values.INPUT_MODE || 'both').toLowerCase();
  if (!['headline', 'resume', 'both'].includes(mode)) throw new Error('Invalid mode');
  const required = ['INPUT_USERNAME', 'INPUT_PASSWORD', 'INPUT_PROFILE_ID'];
  const rotation = readRotationSettings(dirname(filename instanceof URL ? fileURLToPath(filename) : resolve(filename)));
  const hasHeadlines = rotation.enabled && rotation.headlines.length > 0;
  const hasFolder = rotation.enabled && configuredResumeFolders(rotation).length > 0;
  if (mode !== 'resume' && !hasHeadlines) required.push('INPUT_RESUME_HEADLINE');
  if (mode !== 'headline' && !hasFolder) required.push('INPUT_RESUME_PATH');
  if (required.some(key => isPlaceholder(values[key]))) throw new Error('Replace placeholders');
  if (mode !== 'resume' && !hasHeadlines && (!values.INPUT_RESUME_HEADLINE || values.INPUT_RESUME_HEADLINE.length > 250)) throw new Error('Invalid headline');
  if (mode !== 'headline' && !hasFolder && !values.INPUT_RESUME_PATH) throw new Error('Resume missing');
  values.INPUT_MODE = mode;
  return values;
}

export function childEnvironment(values, source = process.env) {
  const environment = {};
  for (const [key, value] of Object.entries(source)) if (systemKeys.has(key.toUpperCase())) environment[key] = value;
  for (const [key, value] of Object.entries(values)) if (inputKeys.has(key)) environment[key] = value;
  return environment;
}
