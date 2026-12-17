import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import tls from 'node:tls';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { waitForLoginNetwork, probeLoginNetwork } from '../dist/utils/networkReady.js';
import { NaukriRequestError, postNaukri, safeRequestDiagnostic } from '../dist/utils/http.js';
import { login } from '../dist/api/login.js';
import { loginUrl, resumeHeadlineUrl } from '../dist/utils/constants.js';

test('network warm-up waits through failed handshakes and stops immediately when ready', async () => {
  let elapsed=0,attempts=0;const delays=[];
  await waitForLoginNetwork(async budget=>{attempts++;if(attempts<3){elapsed+=budget;throw new Error('Synthetic offline connection');}},()=>elapsed,async ms=>{delays.push(ms);elapsed+=ms;});
  assert.equal(attempts,3);assert.deepEqual(delays,[3000,3000]);assert.equal(elapsed,26000);
});

test('network warm-up is bounded at two minutes and never attempts an HTTP update', async () => {
  let elapsed=0,attempts=0;
  await assert.rejects(waitForLoginNetwork(async budget=>{assert.ok(budget>0&&budget<=10000);attempts++;elapsed+=budget;throw new Error('Synthetic offline connection');},()=>elapsed,async ms=>{elapsed+=ms}),e=>e instanceof NaukriRequestError&&e.reason==='NETWORK_NOT_READY');
  assert.equal(elapsed,120000);assert.equal(attempts,10);
  assert.equal(safeRequestDiagnostic(new NaukriRequestError('login','NETWORK_NOT_READY')),'Naukri request failed: operation=login; reason=NETWORK_NOT_READY; status=none');
});

test('certificate failures abort readiness immediately without another handshake', async () => {
  let attempts=0,delays=0;
  await assert.rejects(waitForLoginNetwork(async()=>{attempts++;throw new NaukriRequestError('login','TLS');},()=>0,async()=>{delays++;}),e=>e.reason==='TLS');
  assert.equal(attempts,1);assert.equal(delays,0);
});

test('temporary proxy lookup failure recovers inside readiness without an HTTP retry',async()=>{
  let attempts=0,elapsed=0;
  await waitForLoginNetwork(async()=>{if(++attempts===1)throw new NaukriRequestError('login','PROXY_RESOLUTION')},()=>elapsed,async ms=>{elapsed+=ms});
  assert.equal(attempts,2);assert.equal(elapsed,3000);
});
test('invalid proxy configuration and proxy rejection stop readiness immediately',async()=>{
  for(const reason of ['PROXY_CONFIGURATION','PROXY_STATUS']){
    let attempts=0,delays=0;
    await assert.rejects(waitForLoginNetwork(async()=>{attempts++;throw new NaukriRequestError('login',reason)},()=>0,async()=>{delays++}),e=>e.reason===reason);
    assert.equal(attempts,1);assert.equal(delays,0);
  }
});

test('the readiness probe uses only Naukri TLS with certificate validation and sends no application bytes', async t => {
  let writes=0,attempts=0,destroyed=false;
  t.mock.method(tls,'connect',options=>{
    attempts++;assert.deepEqual(options,{host:'www.naukri.com',port:443,servername:'www.naukri.com',rejectUnauthorized:true,minVersion:'TLSv1.2'});
    const socket=new EventEmitter();socket.authorized=true;socket.write=()=>{writes++};socket.destroy=()=>{destroyed=true;socket.emit('close')};queueMicrotask(()=>socket.emit('secureConnect'));return socket;
  });syncBuiltinESMExports();
  try{await probeLoginNetwork(1000);assert.equal(attempts,1);assert.equal(writes,0);assert.equal(destroyed,true)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
});

test('login does not send its body before readiness and sends the login POST once', async t => {
  let socket,httpAttempts=0;
  t.mock.method(tls,'connect',()=>{socket=new EventEmitter();socket.authorized=true;socket.destroy=()=>socket.emit('close');return socket});
  t.mock.method(https,'request',(_options,callback)=>{
    httpAttempts++;const req=new EventEmitter();req.destroy=()=>req.emit('close');
    req.end=body=>{assert.equal(JSON.parse(body).password,'FAKE_PRIVATE_PASSWORD');queueMicrotask(()=>{const response=new EventEmitter();response.statusCode=200;response.headers={'set-cookie':['MYNAUKRI[UNID]=fake-id','NKWAP=fake-wap','nauk_at=fake-at','nauk_rt=fake-rt','nauk_sid=fake-sid']};callback(response);response.emit('end');req.emit('close')})};return req;
  });syncBuiltinESMExports();
  try{const pending=login('fake@example.invalid','FAKE_PRIVATE_PASSWORD');assert.equal(httpAttempts,0);socket.emit('secureConnect');await pending;assert.equal(httpAttempts,1)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
});

test('login certificate errors send no login body and are never retried', async t => {
  let probes=0,httpAttempts=0;
  t.mock.method(tls,'connect',()=>{probes++;const socket=new EventEmitter();socket.destroy=()=>socket.emit('close');queueMicrotask(()=>socket.emit('error',Object.assign(new Error('Synthetic certificate problem'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'})));return socket});
  t.mock.method(https,'request',()=>{httpAttempts++;throw new Error('Must not request HTTP')});syncBuiltinESMExports();
  try{await assert.rejects(login('fake@example.invalid','FAKE_PRIVATE_PASSWORD'),e=>e.reason==='TLS');assert.equal(probes,1);assert.equal(httpAttempts,0)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
});

test('login gets a 45-second deadline, profile requests keep 20 seconds, and neither POST is retried', async t => {
  const deadlines=[];let attempts=0;
  t.mock.method(globalThis,'setTimeout',(callback,ms)=>{deadlines.push(ms);queueMicrotask(callback);return 0});
  t.mock.method(https,'request',options=>{assert.equal(options.rejectUnauthorized,true);attempts++;const req=new EventEmitter();req.end=()=>{};req.destroy=()=>req.emit('close');return req});syncBuiltinESMExports();
  try{for(const url of [loginUrl,resumeHeadlineUrl])await assert.rejects(postNaukri(url,Buffer.from('synthetic'),{}),e=>e.reason==='TIMEOUT');assert.deepEqual(deadlines,[45000,20000]);assert.equal(attempts,2)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
});
