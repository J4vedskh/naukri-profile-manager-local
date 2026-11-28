import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readLocalConfig, childEnvironment } from './local-config.mjs';
import { readRotationSettings, configuredResumeFolders } from './rotation-settings.mjs';

try {
  if (process.argv.slice(2).some(arg => !['--check', '--rotating-both'].includes(arg))) throw new Error('Unsupported option');
  const root = new URL('../', import.meta.url);
  if (process.argv.includes('--check')) {
    readLocalConfig(new URL('../.env', import.meta.url));
    if (process.argv.includes('--rotating-both')) {
      const rotation = readRotationSettings(fileURLToPath(root));
      if (!rotation.enabled || !configuredResumeFolders(rotation).length || !rotation.headlines.length) throw new Error('Both rotation sources required');
    }
    console.log('Local configuration validated. No network request was made. Discord is disabled.');
  }
  else {
    // Read credentials only inside the clean child, never in spawn options:
    // NODE_DEBUG=child_process in this parent can dump those options verbatim.
    const arguments_ = [fileURLToPath(new URL('script/update-local.mjs', root))];
    if (process.argv.includes('--rotating-both')) arguments_.push('--rotating-both');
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
