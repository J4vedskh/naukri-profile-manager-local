import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPowerShell7, setupEnvironment } from './powershell-local.mjs';

try {
  if(process.argv.slice(2).some(value=>!['--self-test','--guided'].includes(value)))throw new Error('Unsupported option');
  const env=setupEnvironment();
  const args=['-NoProfile','-STA','-File',fileURLToPath(new URL('./setup-rotation.ps1',import.meta.url)),'-NodeExecutable',process.execPath];
  if(process.argv.includes('--self-test'))args.push('-SelfTest');
  if(process.argv.includes('--guided'))args.push('-Guided');
  const child=spawn(findPowerShell7(env),args,{env,stdio:'inherit',shell:false});
  child.on('error',()=>{console.error('The local rotation form could not start.');process.exitCode=1});
  child.on('exit',code=>{process.exitCode=code??1});
}catch{console.error('The local setup needs an installed PowerShell 7. You can also edit a private rotation.json using rotation.example.json.');process.exitCode=1}
