import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readLocalConfig, childEnvironment } from './local-config.mjs';
import { readRotationSettings, configuredResumeFolders, selectedResumeFolder } from './rotation-settings.mjs';

try {
  const { values: flags } = parseArgs({ options: { check: { type: 'boolean' }, 'rotating-both': { type: 'boolean' }, 'resume-folder': { type: 'string' } } });
  const requestedFolder = flags['resume-folder'];
  const root = new URL('../', import.meta.url);
  if (flags.check) {
    readLocalConfig(new URL('../.env', import.meta.url));
    if (flags['rotating-both'] || requestedFolder !== undefined) {
      const rotation = readRotationSettings(fileURLToPath(root));
      if (!rotation.enabled || !configuredResumeFolders(rotation).length || !rotation.headlines.length) throw new Error('Both rotation sources required');
      selectedResumeFolder(rotation, requestedFolder);
    }
    console.log('Local configuration validated. No network request was made. Discord is disabled.');
  }
  else {
    // Read credentials only inside the clean child, never in spawn options:
    // NODE_DEBUG=child_process in this parent can dump those options verbatim.
    const arguments_ = [fileURLToPath(new URL('script/update-local.mjs', root))];
    if (flags['rotating-both']) arguments_.push('--rotating-both');
    if (requestedFolder !== undefined) arguments_.push('--resume-folder', requestedFolder);
    const child = spawn(process.execPath, arguments_, {
      cwd: fileURLToPath(root), env: childEnvironment({}), stdio: 'inherit', shell: false
    });
    child.on('error', () => { console.error('Could not start the local updater.'); process.exitCode = 1; });
    child.on('exit', code => { process.exitCode = code ?? 1; });
  }
} catch {
  console.error('Local configuration failed. Create a private .env from .env.example and fill in valid Naukri settings.');
  process.exitCode = 1;
}
