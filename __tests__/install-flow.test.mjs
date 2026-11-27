import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInstallFlow} from '../script/install-flow.mjs';

function context(options={}) {
 const calls=[];const messages=[];
 const answers={otherSchedulersStopped:true,mode:'1',activate:true,...options.answers};
 let installed=false,enabled=options.initial?.enabled||false;
 const initial={exists:false,backgroundAvailable:true,interval:'PT1H',limited:true,...options.initial};
 return {calls,messages,options:{platform:'win32',nodeVersion:'24.22.2',hasPending:false,hasSettings:false,
   print:message=>messages.push(message),ask:async id=>answers[id],
   execute:async(action)=>{calls.push(action);if(action==='task-status')return{code:0,data:installed?{exists:true,enabled,matchesCurrentCheckout:true,interval:'PT1H',limited:true,logonType:answers.mode==='2'?1:3}:{...initial,enabled}};
     if(action==='task-enable')enabled=true;
     if(action==='task-disable')enabled=false;
     if(action.startsWith('task-install-'))installed=true;
     return{code:options.cancelAt===action?3:options.failAt===action?1:0};},...options.dependencies}};
}

test('one guided install sets private inputs then registers disabled and explicitly enables native scheduling',async()=>{
 const c=context();const result=await runInstallFlow(c.options);
 assert.equal(result.status,'installed');
 assert.deepEqual(c.calls,['task-status','task-status','review-state','rotation-setup','credentials-setup','rotation-check','account-check','build-check','task-install-interactive','task-status','review-state','task-enable','task-status']);
 assert.equal(c.calls.some(a=>/upload|update|codex|model/i.test(a)),false);
});

test('rejecting scheduler confirmation or activation never enables a task',async()=>{
 let c=context({answers:{otherSchedulersStopped:false}});assert.equal((await runInstallFlow(c.options)).status,'cancelled');assert.deepEqual(c.calls,['task-status']);
 c=context({answers:{activate:false}});assert.equal((await runInstallFlow(c.options)).status,'disabled');assert.equal(c.calls.includes('task-enable'),false);
});

test('invalid private settings stop before any task registration',async()=>{
 const c=context({failAt:'account-check'});await assert.rejects(()=>runInstallFlow(c.options));
 assert.equal(c.calls.some(a=>a.startsWith('task-install-')),false);
});

test('signed-out mode is selected only when supported and requested',async()=>{
 let c=context({answers:{mode:'2'}});assert.equal((await runInstallFlow(c.options)).status,'installed');assert.ok(c.calls.includes('task-install-background'));
 c=context({initial:{backgroundAvailable:false},answers:{mode:'2'}});await assert.rejects(()=>runInstallFlow(c.options));assert.equal(c.calls.includes('task-install-background'),false);
});

test('pending outcome, active update and mismatched existing checkout require review before changes',async()=>{
 let c=context({dependencies:{hasPending:true}});await assert.rejects(()=>runInstallFlow(c.options));assert.equal(c.calls.length,0);
 c=context({initial:{exists:true,state:4,enabled:true}});await assert.rejects(()=>runInstallFlow(c.options));assert.deepEqual(c.calls,['task-status']);
 c=context({initial:{exists:true,matchesCurrentCheckout:false,enabled:true},answers:{replaceCheckout:false}});assert.equal((await runInstallFlow(c.options)).status,'cancelled');assert.deepEqual(c.calls,['task-status']);
});

test('reusing private settings does not reopen credential inputs or replace a matching task',async()=>{
 const c=context({initial:{exists:true,enabled:false,matchesCurrentCheckout:true,logonType:3,backgroundAvailable:true},dependencies:{hasSettings:true},answers:{reuseSettings:true}});
 const result=await runInstallFlow(c.options);assert.equal(result.status,'installed');
 assert.equal(c.calls.includes('credentials-setup'),false);assert.equal(c.calls.some(a=>a.startsWith('task-install-')),false);
});

test('an enabled matching task is paused before private input changes and remains disabled if activation is declined',async()=>{
 const c=context({initial:{exists:true,enabled:true,matchesCurrentCheckout:true,logonType:3},answers:{activate:false}});
 assert.equal((await runInstallFlow(c.options)).status,'disabled');
 assert.equal(c.calls[1],'task-disable');
 assert.equal(c.calls.includes('task-enable'),false);
});

test('a closed or cancelled input window stops before task installation',async()=>{
 const c=context({cancelAt:'credentials-setup'});
 assert.equal((await runInstallFlow(c.options)).status,'cancelled');
 assert.equal(c.calls.some(a=>a.startsWith('task-install-')),false);
});

test('a job starting during confirmation or a newly created guard stops setup before private edits',async()=>{
 let c=context();const execute=c.options.execute;let status=0;
 c.options.execute=async action=>{if(action==='task-status'&&++status===2){c.calls.push(action);return{code:0,data:{exists:true,state:4,runningInstances:1}}}return execute(action)};
 await assert.rejects(()=>runInstallFlow(c.options));assert.equal(c.calls.includes('credentials-setup'),false);
 c=context();const other=c.options.execute;
 c.options.execute=async action=>action==='review-state'?{code:0,data:{blocked:true}}:other(action);
 await assert.rejects(()=>runInstallFlow(c.options));assert.equal(c.calls.includes('rotation-setup'),false);
});
