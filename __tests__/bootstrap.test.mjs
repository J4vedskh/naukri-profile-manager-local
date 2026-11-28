import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('Windows bootstrap uses the installed Node instead of a same-named checkout executable',{skip:process.platform!=='win32'||!existsSync(path.join(process.env.ProgramFiles||'C:/Program Files','nodejs/node.exe'))},()=>{
 const root=mkdtempSync(path.join(tmpdir(),'naukri bootstrap & test '));
 try{
  mkdirSync(path.join(root,'script'));
  copyFileSync(fileURLToPath(new URL('../setup.cmd',import.meta.url)),path.join(root,'setup.cmd'));
  writeFileSync(path.join(root,'node.exe'),'This checkout executable must never run.');
  writeFileSync(path.join(root,'script/install.mjs'),"import{writeFileSync}from'node:fs';writeFileSync(new URL('../bootstrap-result.txt',import.meta.url),'trusted installed Node used');");
  const shell=path.join(process.env.SystemRoot||'C:/Windows','System32/cmd.exe');
  const command='""'+path.join(root,'setup.cmd')+'" --doctor"';
  const result=spawnSync(shell,['/d','/s','/c',command],{cwd:root,encoding:'utf8',timeout:10000,windowsVerbatimArguments:true,env:{SystemRoot:process.env.SystemRoot,ProgramFiles:process.env.ProgramFiles,PATH:root}});
  assert.equal(result.status,0,result.stderr);
  assert.equal(readFileSync(path.join(root,'bootstrap-result.txt'),'utf8'),'trusted installed Node used');
 }finally{rmSync(root,{recursive:true,force:true})}
});
