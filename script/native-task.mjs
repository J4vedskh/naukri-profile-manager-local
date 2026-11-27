import { spawn, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createNativeTaskSpec, nativeTaskProgram } from './native-task-plan.mjs';
import { childEnvironment } from './local-config.mjs';

try {
  if (process.platform !== 'win32') throw new Error('Windows required');
  const [operation = 'status', ...flags] = process.argv.slice(2);
  if (!['install','status','enable','disable','remove'].includes(operation) || flags.some(flag => !['--background','--disabled','--dry-run'].includes(flag))) throw new Error('Invalid operation');
  const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
  const spec=createNativeTaskSpec({root,node:process.execPath,systemRoot:process.env.SystemRoot||'C:/Windows',background:flags.includes('--background'),disabled:flags.includes('--disabled')});
  if(flags.includes('--dry-run')) { console.log(JSON.stringify(spec,null,2)); }
  else {
    const env=childEnvironment({});
    if(operation==='install'||operation==='enable') {
      for(const [filename,args] of [['run-local.mjs',['--check','--rotating-both']],['check-rotation.mjs',[]]]) {
        const check=spawnSync(process.execPath,[path.join(root,'script',filename),...args],{cwd:root,env,encoding:'utf8',timeout:15000,maxBuffer:32768,windowsHide:true});
        if(check.status!==0||check.error)throw new Error('Private preflight failed');
      }
    }
    env.NAUKRI_NATIVE_TASK_SPEC=JSON.stringify(spec);
    env.NAUKRI_NATIVE_TASK_OPERATION=operation;
    const args=['-NoProfile'];
    if(operation==='install'&&spec.logon==='Password')args.push('-STA');else args.push('-NonInteractive');
    args.push('-Command',nativeTaskProgram);
    const child=spawn(spec.execute,args,{cwd:root,env,stdio:'inherit',shell:false,windowsHide:!(operation==='install'&&spec.logon==='Password')});
    child.on('error',()=>{console.error('Native task operation could not start.');process.exitCode=1});
    child.on('exit',code=>{process.exitCode=code??1});
  }
}catch{console.error('Native task operation failed. Check local prerequisites, permissions and configuration; no private values are shown.');process.exitCode=1}
