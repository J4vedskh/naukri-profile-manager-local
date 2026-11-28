import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readRotationSettings, readRotationFile, configuredResumeFolders } from './rotation-settings.mjs';
import { resumeCandidates } from '../dist/utils/rotation.js';

try {
  const args=process.argv.slice(2);
  if(args.length&&(args.length!==2||args[0]!=='--file'))throw new Error('Unsupported check option');
  const settings = args.length?readRotationFile(resolve(args[1])):readRotationSettings(fileURLToPath(new URL('../', import.meta.url)));
  const resumes = settings.enabled && configuredResumeFolders(settings).length ? resumeCandidates(configuredResumeFolders(settings)).length : 0;
  console.log(`Rotation settings valid. Enabled: ${settings.enabled}. Resume candidates: ${resumes}. Headlines: ${settings.enabled ? settings.headlines.length : 0}. No network request was made.`);
} catch {
  console.error('Rotation settings could not be validated. Check private settings, local paths and file permissions.');
  process.exitCode = 1;
}
