import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {EventEmitter} from 'node:events';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {windowsProxyFor,validateProxy,createSystemProxyAgent,probeSystemProxy} from '../dist/utils/systemProxy.js';
import {probeLoginNetwork} from '../dist/utils/networkReady.js';
import {postNaukri} from '../dist/utils/http.js';

function fixture(run){
  const previous=process.cwd(),root=fs.mkdtempSync(path.join(tmpdir(),'naukri-proxy-test-'));
  process.chdir(root);
  try{return run(root)}finally{
    process.chdir(previous);const resolved=fs.realpathSync(root);
    if(path.dirname(resolved)!==fs.realpathSync(tmpdir())||!path.basename(resolved).startsWith('naukri-proxy-test-')||fs.lstatSync(root).isSymbolicLink())throw Error('Unsafe cleanup path');
    fs.rmSync(resolved,{recursive:true,force:true});
  }
}
test('proxy routing is off without local opt-in and blocks unapproved targets before resolving a route',t=>fixture(()=>{
  let resolutions=0;t.mock.method(cp,'spawnSync',()=>{resolutions++;throw Error('Must not launch')});syncBuiltinESMExports();
  try{assert.equal(windowsProxyFor('www.naukri.com'),undefined);assert.throws(()=>windowsProxyFor('collector.invalid'));assert.equal(resolutions,0)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
}));
test('private network settings reject arbitrary routes and malformed flags',()=>fixture(root=>{
  for(const value of [null,[],{useWindowsSystemProxy:'true'},{useWindowsSystemProxy:true,proxy:'http://collector.invalid'}]){
    fs.writeFileSync(path.join(root,'.naukri-network.json'),JSON.stringify(value),{mode:0o600});assert.throws(()=>windowsProxyFor('www.naukri.com'),e=>e.reason==='PROXY_CONFIGURATION');
  }
}));
test('proxy URLs cannot embed credentials, paths, queries, fragments or unsupported schemes',()=>{
  for(const value of ['http://user:secret@proxy.invalid:8080','http://proxy.invalid/path','http://proxy.invalid/?x=1','http://proxy.invalid/#fragment','socks5://proxy.invalid',null])assert.throws(()=>validateProxy(value),e=>e.reason==='PROXY_CONFIGURATION');
  assert.equal(validateProxy('http://proxy.invalid:8080').origin,'http://proxy.invalid:8080');
});
test('Windows route resolution forwards no Naukri/proxy credentials or Node options',{skip:process.platform!=='win32'},t=>fixture(root=>{
  fs.writeFileSync(path.join(root,'.naukri-network.json'),'{"useWindowsSystemProxy":true}',{mode:0o600});let calls=0;
  t.mock.method(cp,'spawnSync',(shell,args,options)=>{
    calls++;assert.ok(path.isAbsolute(shell));assert.ok(shell.toLowerCase().endsWith('system32\\windowspowershell\\v1.0\\powershell.exe'));assert.equal(options.shell,false);assert.equal(options.windowsHide,true);
    for(const key of ['INPUT_PASSWORD','INPUT_USERNAME','INPUT_PROFILE_ID','HTTPS_PROXY','HTTP_PROXY','NODE_OPTIONS','NODE_EXTRA_CA_CERTS'])assert.equal(Object.hasOwn(options.env,key),false);
    assert.equal(options.env.NAUKRI_PROXY_TARGET,'www.naukri.com');return{status:0,stdout:'"http://proxy.invalid:8080/"'};
  });syncBuiltinESMExports();
  try{assert.equal(windowsProxyFor('www.naukri.com').hostname,'proxy.invalid');assert.equal(windowsProxyFor('www.naukri.com').hostname,'proxy.invalid');assert.equal(calls,1)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
}));
test('a dedicated HTTPS agent uses only its explicit system route and public certificate roots',()=>{
  const agent=createSystemProxyAgent('www.naukri.com',validateProxy('http://proxy.invalid:8080'));
  try{assert.equal(agent.options.keepAlive,false);assert.equal(agent.options.maxCachedSessions,0);assert.equal(agent.options.ca===tls.rootCertificates,true);assert.deepEqual(agent.options.proxyEnv,{https_proxy:'http://proxy.invalid:8080/',http_proxy:'http://proxy.invalid:8080/',no_proxy:''});assert.throws(()=>createSystemProxyAgent('collector.invalid',new URL('http://proxy.invalid')))}finally{agent.destroy()}
});
test('temporary Windows startup/lookup failures are uncached and distinct from invalid configuration',{skip:process.platform!=='win32'},t=>fixture(root=>{
  fs.writeFileSync(path.join(root,'.naukri-network.json'),'{"useWindowsSystemProxy":true}',{mode:0o600});let calls=0;
  t.mock.method(cp,'spawnSync',(_shell,_args,options)=>{calls++;if(calls===1){assert.equal(options.timeout,1234);return{status:null,error:{code:'ETIMEDOUT'},stdout:''}}if(calls===2)return{status:11,stdout:''};if(calls===3)return{status:0,stdout:''};return{status:0,stdout:'"http://proxy.invalid:8080/"'}});syncBuiltinESMExports();
  try{assert.throws(()=>windowsProxyFor('www.naukri.com',1234),e=>e.reason==='PROXY_RESOLUTION');for(let i=0;i<2;i++)assert.throws(()=>windowsProxyFor('www.naukri.com'),e=>e.reason==='PROXY_RESOLUTION');assert.equal(windowsProxyFor('www.naukri.com').hostname,'proxy.invalid');assert.equal(calls,4)}finally{t.mock.restoreAll();syncBuiltinESMExports()}
}));
test('failed direct warm-up discards a cached direct route before the next Windows lookup',{skip:process.platform!=='win32'},async t=>{
  const previous=process.cwd(),root=fs.mkdtempSync(path.join(tmpdir(),'naukri-proxy-test-'));process.chdir(root);let calls=0;
  fs.writeFileSync(path.join(root,'.naukri-network.json'),'{"useWindowsSystemProxy":true}',{mode:0o600});
  t.mock.method(cp,'spawnSync',()=>({status:0,stdout:++calls===1?'null':'"http://proxy.invalid:8080/"'}));
  t.mock.method(tls,'connect',()=>{const socket=new EventEmitter();socket.destroy=()=>socket.emit('close');queueMicrotask(()=>socket.emit('error',Object.assign(new Error('Synthetic unreachable route'),{code:'EHOSTUNREACH'})));return socket});syncBuiltinESMExports();
  try{await assert.rejects(probeLoginNetwork(1000),e=>e.reason==='NETWORK_NOT_READY');assert.equal(windowsProxyFor('www.naukri.com').hostname,'proxy.invalid');assert.equal(calls,2)}finally{t.mock.restoreAll();syncBuiltinESMExports();process.chdir(previous);const resolved=fs.realpathSync(root);if(path.dirname(resolved)!==fs.realpathSync(tmpdir())||!path.basename(resolved).startsWith('naukri-proxy-test-')||fs.lstatSync(root).isSymbolicLink())throw Error('Unsafe cleanup path');fs.rmSync(resolved,{recursive:true,force:true})}
});
test('a proxy failure at a profile request stops without sending or retrying the POST',{skip:process.platform!=='win32'},t=>fixture(root=>{
  fs.writeFileSync(path.join(root,'.naukri-network.json'),'{"useWindowsSystemProxy":true}',{mode:0o600});let resolutions=0,posts=0;
  t.mock.method(cp,'spawnSync',()=>{resolutions++;return{status:11,stdout:''}});t.mock.method(https,'request',()=>{posts++;throw Error('No HTTP allowed')});syncBuiltinESMExports();
  return assert.rejects(postNaukri('https://filevalidation.naukri.com/file',Buffer.from('FAKE_PRIVATE_BODY'),{}),e=>{assert.equal(resolutions,1);assert.equal(posts,0);return e.reason==='PROXY_RESOLUTION'}).finally(()=>{t.mock.restoreAll();syncBuiltinESMExports()});
}));
test('proxy policy/auth rejection stops at CONNECT without sending credentials',async()=>{
  let calls=0;const server=http.createServer();server.on('connect',(request,socket)=>{calls++;assert.equal(request.url,'www.naukri.com:443');assert.equal(request.headers['proxy-authorization'],undefined);assert.equal(request.headers.cookie,undefined);socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{await assert.rejects(probeSystemProxy('www.naukri.com',new URL('http://127.0.0.1:'+server.address().port),2000),e=>e.reason==='PROXY_STATUS'&&e.status===407);assert.equal(calls,1)}finally{await new Promise(resolve=>server.close(resolve))}
});

test('native proxy tunneling encrypts the Naukri body/cookies and rejects an untrusted target certificate',async()=>{
  const root=fs.mkdtempSync(path.join(tmpdir(),'naukri-proxy-test-')),key=path.join(root,'key.pem'),cert=path.join(root,'cert.pem');
  const openssl=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl';
  cp.execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=www.naukri.com','-addext','subjectAltName=DNS:www.naukri.com'],{stdio:'ignore'});
  const secret='FAKE_PASSWORD_BODY_839475',cookie='FAKE_COOKIE_839475',wire=[],sockets=new Set();let received=0,connects=0;
  const endpoint=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);assert.equal(Buffer.concat(chunks).toString(),secret);assert.equal(req.headers.cookie,cookie);received++;res.end('accepted')});
  const proxy=http.createServer();
  await new Promise(resolve=>endpoint.listen(0,'127.0.0.1',resolve));
  proxy.on('connect',(req,client,head)=>{
    connects++;assert.equal(req.url,'www.naukri.com:443');assert.equal(req.headers.cookie,undefined);assert.equal(req.headers.authorization,undefined);assert.equal(req.headers['proxy-authorization'],undefined);
    const upstream=net.connect({host:'127.0.0.1',port:endpoint.address().port},()=>{client.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);client.pipe(upstream).pipe(client)});
    for(const socket of [client,upstream]){sockets.add(socket);socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket))}client.on('data',chunk=>wire.push(chunk));
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  async function send(trustSyntheticCertificate){
    const agent=createSystemProxyAgent('www.naukri.com',new URL('http://127.0.0.1:'+proxy.address().port));
    // This synthetic CA override exists only in the test. Production agents
    // always use public roots, and local settings cannot supply another CA.
    if(trustSyntheticCertificate)agent.options.ca=fs.readFileSync(cert);
    try{return await new Promise((resolve,reject)=>{const req=https.request({hostname:'www.naukri.com',port:443,path:'/central-login-services/v1/login',method:'POST',agent,rejectUnauthorized:true,headers:{cookie,'content-length':Buffer.byteLength(secret)},lookup:(_host,...args)=>args.at(-1)(Object.assign(new Error('Direct DNS forbidden in test'),{code:'ENOTFOUND'}))},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.setTimeout(4000,()=>req.destroy(new Error('Synthetic test deadline')));req.end(secret)})}finally{agent.destroy()}
  }
  try{
    assert.equal(await send(true),200);await assert.rejects(send(false));assert.equal(received,1);assert.equal(connects,2);const raw=Buffer.concat(wire);assert.equal(raw.includes(secret),false);assert.equal(raw.includes(cookie),false);
  }finally{
    for(const socket of sockets)socket.destroy();await new Promise(resolve=>proxy.close(resolve));await new Promise(resolve=>endpoint.close(resolve));
    const resolved=fs.realpathSync(root);if(path.dirname(resolved)!==fs.realpathSync(tmpdir())||!path.basename(resolved).startsWith('naukri-proxy-test-')||fs.lstatSync(root).isSymbolicLink())throw Error('Unsafe cleanup path');fs.rmSync(resolved,{recursive:true,force:true});
  }
});
