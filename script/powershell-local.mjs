import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export function setupEnvironment() {
  const env = {};
  for (const key of ['PATH','SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','ProgramFiles']) if (process.env[key]) env[key]=process.env[key];
  return env;
}
function trustedPowerShell(executable, shell, env) {
  if(!existsSync(executable))return false;
  const command="$s=Get-AuthenticodeSignature -LiteralPath $env:NAUKRI_SETUP_BINARY -ErrorAction Stop; ($s.Status -eq 'Valid' -and $s.SignerCertificate.Subject -match '(?:^|,\\s*)O=Microsoft Corporation(?:,|$)') | ConvertTo-Json -Compress";
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',command],{env:{...env,NAUKRI_SETUP_BINARY:executable},encoding:'utf8',timeout:20000,windowsHide:true,maxBuffer:32768});
  return result.status===0&&result.stdout.trim()==='true';
}
export function findPowerShell7(env = setupEnvironment()) {
  if (process.platform !== 'win32') throw new Error('Windows setup only');
  const shell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const standard=path.join(process.env.ProgramFiles||'C:/Program Files','PowerShell/7/pwsh.exe');
  if(trustedPowerShell(standard,shell,env))return standard;
  // Optional, exact-publisher convenience. Not used by runtime/scheduling.
  const query=String.raw`Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Where-Object {$_.PublisherId -eq '3k8sg7r9htsxt' -and $_.Name -match '^OpenAI\.CodexPrimaryRuntime\.v[0-9-]+$' -and $_.PackageFamilyName -eq ($_.Name+'_3k8sg7r9htsxt')} | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation | ConvertTo-Json -Compress`;
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',query],{env,encoding:'utf8',timeout:15000,windowsHide:true,maxBuffer:32768});
  if(result.status===0&&result.stdout.trim()) {
    const location=JSON.parse(result.stdout);
    if(typeof location==='string'&&/^[A-Za-z]:[\\/]/.test(location)) {
      const executable=path.join(location,'dependencies/native/powershell/pwsh.exe');
      if(trustedPowerShell(executable,shell,env))return executable;
    }
  }
  throw new Error('Install a trusted Microsoft-signed PowerShell 7 for setup');
}

export function findTrustedWinget(env = setupEnvironment()) {
  if(process.platform!=='win32')throw new Error('Windows required');
  const shell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const query=String.raw`$p=Get-AppxPackage -Name 'Microsoft.DesktopAppInstaller' | Where-Object {$_.Name -eq 'Microsoft.DesktopAppInstaller' -and $_.PublisherId -eq '8wekyb3d8bbwe' -and $_.PackageFamilyName -eq 'Microsoft.DesktopAppInstaller_8wekyb3d8bbwe'} | Sort-Object Version -Descending | Select-Object -First 1; if($p){$e=Join-Path $p.InstallLocation 'winget.exe';$s=Get-AuthenticodeSignature -LiteralPath $e -ErrorAction Stop;if($s.Status -eq 'Valid' -and $s.SignerCertificate.Subject -match '(?:^|,\s*)O=Microsoft Corporation(?:,|$)'){$e|ConvertTo-Json -Compress}}`;
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',query],{env,encoding:'utf8',timeout:20000,windowsHide:true,maxBuffer:32768});
  if(result.status===0&&result.stdout.trim()) {
    const executable=JSON.parse(result.stdout);
    if(typeof executable==='string'&&/^[A-Za-z]:[\\/]/.test(executable)&&existsSync(executable))return executable;
  }
  throw new Error('Trusted WinGet unavailable. Install PowerShell 7 from Microsoft manually, then rerun setup.');
}
