import {spawn,spawnSync} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {setupEnvironment,findPowerShell7,findTrustedWinget} from './powershell-local.mjs';
import {runInstallFlow} from './install-flow.mjs';

const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const commands={
 'task-status':['native-task.mjs','status'], 'task-disable':['native-task.mjs','disable'],
 'rotation-setup':['setup-rotation.mjs','--guided'], 'credentials-setup':['setup-private.mjs','--setup-only'],
 'rotation-check':['check-rotation.mjs'], 'account-check':['run-local.mjs','--check','--rotating-both'], 'build-check':['verify-build.mjs'],
 'task-install-interactive':['native-task.mjs','install','--disabled'], 'task-install-background':['native-task.mjs','install','--background','--disabled'],
 'task-enable':['native-task.mjs','enable']
};
const interactive=new Set(['rotation-setup','credentials-setup','task-install-background']);
async function execute(action){
 if(action==='review-state')return{code:0,data:{blocked:existsSync(path.join(root,'.naukri-hourly-pending'))||existsSync(path.join(root,'.naukri-rotation/update.lock'))}};
 const argv=commands[action];if(!argv)throw new Error('Unknown setup step');
 return new Promise(resolve=>{
  const child=spawn(process.execPath,[path.join(root,'script',argv[0]),...argv.slice(1)],{cwd:root,env:setupEnvironment(),stdio:interactive.has(action)?'inherit':['ignore','pipe','pipe'],shell:false,windowsHide:!interactive.has(action)});
  let stdout='',over=false;
  const timer=interactive.has(action)?undefined:setTimeout(()=>{over=true;child.kill()},45000);
  if(child.stdout)child.stdout.on('data',chunk=>{if(stdout.length+chunk.length>65536){over=true;child.kill()}else stdout+=chunk});
  if(child.stderr)child.stderr.on('data',()=>{});
  child.on('error',()=>resolve({code:1}));
  child.on('close',code=>{if(timer)clearTimeout(timer);let data;if(action==='task-status'&&code===0){try{data=JSON.parse(stdout.trim())}catch{code=1}}resolve({code:over?1:code??1,data})});
 });
}
async function main(){
 if(process.argv.slice(2).some(arg=>arg!=='--doctor'))throw new Error('Use npm run setup or npm run doctor.');
 if(process.platform!=='win32'||Number(process.versions.node.split('.')[0])<24)throw new Error('Guided setup requires Windows and Node.js 24+.');
 if(process.argv.includes('--doctor')){
  let trustedPowerShell7=false;try{findPowerShell7();trustedPowerShell7=true}catch{}
  const task=await execute('task-status');
  console.log(JSON.stringify({platform:'Windows',node:process.versions.node,trustedPowerShell7,privateAccountFilePresent:existsSync(path.join(root,'.env')),rotationFilePresent:existsSync(path.join(root,'rotation.json')),pendingReview:existsSync(path.join(root,'.naukri-hourly-pending')),nativeTask:task.code===0?task.data:{available:false}},null,2));return;
 }
 if(!process.stdin.isTTY)throw new Error('Run setup.cmd or npm run setup in your own local Windows terminal. Passwords are entered only in local windows.');
 if(existsSync(path.join(root,'.naukri-hourly-pending'))||existsSync(path.join(root,'.naukri-rotation/update.lock')))throw new Error('An update is active or needs manual review. Setup will not remove guards.');
 const terminal=createInterface({input:process.stdin,output:process.stdout});
 const yes=async(message,defaultYes=false)=>{const text=(await terminal.question(message+(defaultYes?' [Y/n] ':' [y/N] '))).trim().toLowerCase();return text?text==='y'||text==='yes':defaultYes};
 try{
  console.log('Naukri local setup: native Windows scheduling, no AI/Codex automation.');
  let shellReady=false;try{findPowerShell7();shellReady=true}catch{}
  if(!shellReady){
   console.log('The private setup windows require a trusted Microsoft PowerShell 7 installation.');
   if(!await yes('Install Microsoft PowerShell 7 using the official WinGet source?')){console.log('Setup cancelled. Install PowerShell 7 and rerun when ready.');process.exitCode=3;return;}
   const winget=spawnSync(findTrustedWinget(),['install','--id','Microsoft.PowerShell','--exact','--source','winget','--installer-type','wix'],{env:setupEnvironment(),stdio:'inherit',shell:false});
   if(winget.status!==0||winget.error)throw new Error('PowerShell installation did not finish. Use Microsoft’s official installer, then rerun setup.');
   findPowerShell7();
  }
  const questions={
   replaceCheckout:'A native task points to another checkout. Replace it with this checkout?',
   otherSchedulersStopped:'Confirm other resume/headline updater schedulers or devices are stopped, or none exist. The separate applications runner may remain scheduled. Continue?',
   reuseSettings:'Private settings already exist. Reuse them without reopening their input windows?',
   activate:'Enable the verified native hourly task now?'
  };
  const ask=async(id,info={})=>{
   if(id==='mode'){
    console.log('1. Run while signed in (including locked screen); no Windows password stored.');
    if(info.backgroundAvailable)console.log('2. Also run after sign-out; enter your Windows account password locally.');
    console.log('3. Save configuration only; leave native scheduling disabled.');
    return(await terminal.question('Choose scheduling mode [1]: ')).trim()||'1';
   }
   return yes(questions[id],id==='reuseSettings');
  };
  const result=await runInstallFlow({platform:process.platform,nodeVersion:process.versions.node,hasPending:existsSync(path.join(root,'.naukri-hourly-pending'))||existsSync(path.join(root,'.naukri-rotation/update.lock')),hasSettings:existsSync(path.join(root,'.env'))&&existsSync(path.join(root,'rotation.json')),execute,ask,print:message=>console.log(message)});
  if(result.status==='installed')console.log('Setup complete. Native hourly scheduling is enabled. Keep the PC awake'+(result.mode==='interactive'?' and remain signed in.':'.')+(result.nextRunLocal?' Next run: '+result.nextRunLocal+'.':''));
  else if(result.status==='cancelled'){console.log('Setup cancelled. Setup did not enable a task. If a previous task was paused, it remains disabled until setup is completed.');process.exitCode=3;}
  else console.log('Configuration is ready; native scheduling remains disabled. Rerun setup when ready.');
 }finally{terminal.close()}
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Setup did not complete. Inspect npm run doctor.');process.exitCode=1});
