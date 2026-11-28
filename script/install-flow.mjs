// Installation orchestration. Only booleans and safe task metadata cross this
// boundary; credentials remain inside the existing private setup windows.
class SetupCancelled extends Error { constructor(step){super('Setup cancelled');this.step=step} }
export async function runInstallFlow(options) {
  try{return await install(options)}catch(error){if(error instanceof SetupCancelled)return{status:'cancelled',step:error.step};throw error}
}
async function install({platform,nodeVersion,hasPending,hasSettings,execute,ask,print=()=>{}}) {
  if(platform!=='win32'||Number(nodeVersion.split('.')[0])<24)throw new Error('Windows and Node.js 24 or newer are required.');
  if(hasPending)throw new Error('A previous automatic run needs manual review. Setup will not remove its guard.');
  async function call(action) {
    const result=await execute(action);
    if(result.code===3)throw new SetupCancelled(action);
    if(result.code!==0)throw new Error(`Setup stopped at ${action}. Existing private values were not displayed; check local instructions before retrying.`);
    return result.data||{};
  }
  const initial=await call('task-status');
  if(initial.exists&&([2,4].includes(initial.state)||initial.runningInstances>0))throw new Error('An update is queued or running. Wait for it to finish before setup.');
  if(initial.exists&&!initial.matchesCurrentCheckout&&!await ask('replaceCheckout'))return{status:'cancelled'};
  print('Stop any other scheduler or device that updates this Naukri profile\'s resume or headline before continuing. The separate job-applications runner can remain scheduled.');
  if(!await ask('otherSchedulersStopped'))return{status:'cancelled'};
  if(initial.exists&&initial.enabled){print('Pausing this tool’s native task during setup. It stays disabled if setup is cancelled.');await call('task-disable');}
  const paused=await call('task-status');
  if(paused.exists&&([2,4].includes(paused.state)||paused.runningInstances>0))throw new Error('An update started while setup was being confirmed. Wait for completion; private settings have not been edited.');
  if((await call('review-state')).blocked)throw new Error('An update is active or needs review. Private settings have not been edited.');
  const reuse=hasSettings&&await ask('reuseSettings');
  if(!reuse){
    print('Save the rotation folder/headlines in the local window, then close it to continue.');await call('rotation-setup');
    print('Save credentials in the private local window. Setup mode cannot upload anything.');await call('credentials-setup');
  }
  print('Validating local settings and shipped code without contacting Naukri.');
  await call('rotation-check');await call('account-check');await call('build-check');
  if(initial.backgroundAvailable===false)print('Windows policy blocks stored task credentials. Signed-in/locked-screen mode is available; no policy will be changed.');
  const mode=String(await ask('mode',{backgroundAvailable:initial.backgroundAvailable!==false}));
  if(mode==='3')return{status:'configured',taskEnabled:false};
  if(mode!=='1'&&(mode!=='2'||initial.backgroundAvailable===false))throw new Error('Choose an available native scheduling mode.');
  const expectedLogon=mode==='2'?1:3;
  if(!(initial.exists&&initial.matchesCurrentCheckout&&initial.logonType===expectedLogon)) {
    print('Registering the native hourly task disabled first. Background mode requests only your Windows account password in a local prompt.');
    await call(mode==='2'?'task-install-background':'task-install-interactive');
  }
  const staged=await call('task-status');
  if(!staged.exists||staged.enabled||!staged.matchesCurrentCheckout||staged.interval!=='PT1H'||!staged.limited||staged.logonType!==expectedLogon)throw new Error('The staged native task did not match the requested configuration. It has not been enabled by setup.');
  print('The hourly task is verified and disabled. Enabling starts its normal schedule; setup never performs a test upload.');
  if(!await ask('activate'))return{status:'disabled',taskEnabled:false};
  if((await call('review-state')).blocked)throw new Error('An update is active or needs review; native scheduling has not been enabled.');
  await call('task-enable');
  const final=await call('task-status');
  if(!final.exists||!final.enabled||!final.matchesCurrentCheckout||final.interval!=='PT1H'||!final.limited||final.logonType!==expectedLogon)throw new Error('Task activation could not be verified. Inspect npm run task:status before doing anything else.');
  return{status:'installed',taskEnabled:true,mode:mode==='2'?'background':'interactive',nextRunLocal:final.nextRunLocal||null};
}
