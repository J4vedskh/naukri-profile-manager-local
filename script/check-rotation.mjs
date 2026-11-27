import { fileURLToPath } from 'node:url';
import { readRotationSettings } from './rotation-settings.mjs';
import { resumeCandidates } from '../dist/utils/rotation.js';

try {
  const settings = readRotationSettings(fileURLToPath(new URL('../', import.meta.url)));
  const resumes = settings.enabled && settings.resumeFolder ? resumeCandidates(settings.resumeFolder).length : 0;
  console.log(`Rotation settings valid. Enabled: ${settings.enabled}. Resume candidates: ${resumes}. Headlines: ${settings.enabled ? settings.headlines.length : 0}. No network request was made.`);
} catch {
  console.error('Rotation settings could not be validated. Check private settings, local paths and file permissions.');
  process.exitCode = 1;
}
