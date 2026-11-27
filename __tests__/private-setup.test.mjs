import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,readFileSync,rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('pending credential validation emits no values and leaves an existing file unchanged',()=>{
  const root=mkdtempSync(path.join(tmpdir(),'naukri-pending-'));
  try {
    const live=path.join(root,'.env'), pending=path.join(root,'.env.pending.tmp');
    writeFileSync(live,'existing private configuration',{mode:0o600});
    writeFileSync(pending,'INPUT_PASSWORD=FAKE_SECRET_NOT_FOR_OUTPUT\n',{mode:0o600});
    const result=spawnSync(process.execPath,[fileURLToPath(new URL('../script/validate-private-setup.mjs',import.meta.url)),pending],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});
    assert.equal(result.status,1);
    assert.match(result.stdout+result.stderr,/Private configuration validation failed/);
    assert.equal((result.stdout+result.stderr).includes('FAKE_SECRET_NOT_FOR_OUTPUT'),false);
    assert.equal(readFileSync(live,'utf8'),'existing private configuration');
  } finally {rmSync(root,{recursive:true,force:true})}
});
