import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPowerShell7, setupEnvironment } from './powershell-local.mjs';

try {
  if(process.argv.slice(2).some(value=>!['--self-test','--setup-only'].includes(value)))throw new Error('Unsupported option');
  const env=setupEnvironment(), root=new URL('../',import.meta.url);
  const args=['-NoProfile','-STA','-File',fileURLToPath(new URL('./setup-private.ps1',import.meta.url)),
    '-ProjectDirectory',fileURLToPath(root),'-NodeExecutable',process.execPath,
    '-StatusPath',fileURLToPath(new URL('.naukri-setup-status.json',root))];
  if(process.argv.includes('--self-test'))args.push('-SelfTest');
  if(process.argv.includes('--setup-only'))args.push('-SetupOnly');
  const child=spawn(findPowerShell7(env),args,{env,stdio:'inherit',shell:false});
  child.on('error',()=>{console.error('Private local setup could not start.');process.exitCode=1});
  child.on('exit',code=>{process.exitCode=code??1});
}catch{console.error('Private setup needs an installed PowerShell 7. No credential was read or displayed.');process.exitCode=1}
