import { extname, basename } from 'node:path';
import { login } from './api/login.js';
import { uploadResume } from './api/uploadResume.js';
import { updateResumeHeadline } from './api/updateResumeHeadline.js';
import { safeRequestDiagnostic } from './utils/http.js';
import { hasResumeFormat, resumeContentType } from './utils/resumeFormat.js';
import { readRotationSettings, configuredResumeFolders } from '../script/rotation-settings.mjs';
import { beginRotation } from './utils/rotation.js';
import { readLocalBytes } from '../script/local-files.mjs';
import { isPlaceholder } from '../script/input-validation.mjs';

function readResume(filename        )         {
  const extension = extname(filename);
  resumeContentType(extension);
  const bytes = readLocalBytes(filename, 10 * 1024 * 1024);
  if (bytes.length < 5 || !hasResumeFormat(bytes, extension)) throw new Error('Invalid resume');
  return bytes;
}

export async function run(options                                                           = {})                {
  let stage = 'validation';
  let rotation                                  ;
  try {
    if (process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE) throw new Error('Runtime diagnostics disabled');
    const username = (process.env.INPUT_USERNAME || '').trim();
    const password = process.env.INPUT_PASSWORD || '';
    const profileId = (process.env.INPUT_PROFILE_ID || '').trim();
    const mode = (process.env.INPUT_MODE || 'both').trim().toLowerCase();
    let headline = (process.env.INPUT_RESUME_HEADLINE || '').trim();
    if (!username || !password || !/^[A-Za-z0-9_-]{1,200}$/.test(profileId) || [username, password, profileId].some(isPlaceholder)) throw new Error('Invalid credentials or profile');
    if (!['headline', 'resume', 'both'].includes(mode)) throw new Error('Invalid mode');
    const settings = readRotationSettings(process.cwd());
    if (options.requireBothRotation && (mode !== 'both' || !settings.enabled || !configuredResumeFolders(settings).length || !settings.headlines.length)) throw new Error('Both rotating sources required');
    rotation = beginRotation(settings, { username, profileId, mode }, process.cwd(), options);
    headline = rotation?.headline ?? headline;
    if ((mode === 'headline' || mode === 'both') && (!headline || headline.length > 250 || isPlaceholder(headline))) throw new Error('Invalid headline');
    let resume                    ;
    let resumeFilename = '';
    if (mode === 'resume' || mode === 'both') {
      stage = 'resume_validation';
      const paths = rotation?.resumePath ? [rotation.resumePath] : (process.env.INPUT_RESUME_PATH || '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
      if (!paths.length) throw new Error('Missing resume');
      const day = new Date();
      const selection = (day.getDate() + day.getDay() * 5 + day.getMonth() * 31) % paths.length;
      resume = readResume(paths[selection]);
      resumeFilename = basename(paths[selection]);
    }
    stage = 'login';
    const cookies = await login(username, password);
    if (mode === 'headline' || mode === 'both') { stage = 'headline'; await updateResumeHeadline(cookies, profileId, headline); }
    if (resume) { stage = 'resume'; await uploadResume(cookies, resume, profileId, resumeFilename); }
    stage = 'validation';
    try { rotation?.commit(); }
    catch {
      console.error('Naukri requests returned HTTP 200, but rotation state was not saved; automatic retry is disabled. Review local state before another run.');
      process.exitCode = 2;
      return;
    }
    console.log('Naukri requests returned HTTP 200. Confirm the result in your Naukri profile.');
  } catch (error) {
    // Exceptions, response bodies, paths and masking commands can expose secrets.
    console.error(safeRequestDiagnostic(error) || `Naukri update failed: stage=${stage}; reason=LOCAL_INPUT_OR_FILE`);
    process.exitCode = 1;
  } finally {
    rotation?.close();
  }
}
