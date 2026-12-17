import { Agent, request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { connect, rootCertificates } from 'node:tls';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { childEnvironment } from '../../script/local-config.mjs';
import { localPath, readLocalBytes } from '../../script/local-files.mjs';

                                                                                                               
export class SystemProxyError extends Error {
  reason             ;
  status         ;
  constructor(reason             , status         ) { super('Naukri network route failed'); this.reason=reason; this.status=status; }
}
const routes = new Map                         ();
function targetAllowed(host        ) {
  if (!['www.naukri.com','filevalidation.naukri.com'].includes(host)) throw new SystemProxyError('PROXY_CONFIGURATION');
}
export function validateProxy(value         )      {
  try {
    if (typeof value !== 'string' || value.length > 4096) throw Error();
    const url=new URL(value);
    if (!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password||url.pathname!=='/'||url.search||url.hash) throw Error();
    return url;
  } catch { throw new SystemProxyError('PROXY_CONFIGURATION'); }
}
export function clearWindowsProxyRoute(host        )       {
  targetAllowed(host);
  routes.delete(process.cwd()+'\0'+host);
}
export function windowsProxyFor(host        , timeoutMs = 10000)                  {
  targetAllowed(host);
  const filename=join(process.cwd(),'.naukri-network.json');
  if (!existsSync(filename)) return undefined;
  try {
    const settings=JSON.parse(readLocalBytes(filename,4096,true,false).toString('utf8'));
    if (!settings||Array.isArray(settings)||Object.keys(settings).length!==1||typeof settings.useWindowsSystemProxy!=='boolean') throw Error();
    if (!settings.useWindowsSystemProxy) return undefined;
    if (process.platform!=='win32'||process.env.NODE_DEBUG||process.env.NODE_DEBUG_NATIVE) throw Error();
    const [major,minor]=process.versions.node.split('.').map(Number);
    if (major<24||(major===24&&minor<5)) throw Error();
    const key=process.cwd()+'\0'+host;
    if (routes.has(key)) return routes.get(key);
    const shell=localPath(join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),false,false);
    const command="$ErrorActionPreference='Stop';$h=$env:NAUKRI_PROXY_TARGET;if($h -notin @('www.naukri.com','filevalidation.naukri.com')){exit 10};try{$u=[Uri]('https://'+$h+'/');$p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u)}catch{exit 11};if($p.AbsoluteUri -eq $u.AbsoluteUri){'null'}elseif($p.UserInfo -or $p.Query -or $p.Fragment -or $p.AbsolutePath -ne '/' -or $p.Scheme -notin @('http','https')){exit 12}else{$p.AbsoluteUri|ConvertTo-Json -Compress}";
    const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',command],{env:{...childEnvironment({}),NAUKRI_PROXY_TARGET:host},encoding:'utf8',timeout:Math.max(1,Math.min(10000,Math.floor(timeoutMs))),maxBuffer:16384,windowsHide:true,shell:false});
    if (result.error) throw new SystemProxyError(result.error.code==='ETIMEDOUT'?'PROXY_RESOLUTION':'PROXY_CONFIGURATION');
    if (result.status!==0) throw new SystemProxyError([10,12].includes(result.status )?'PROXY_CONFIGURATION':'PROXY_RESOLUTION');
    let value         ;
    try { value=JSON.parse(result.stdout.trim()); } catch { throw new SystemProxyError('PROXY_RESOLUTION'); }
    const proxy=value===null?undefined:validateProxy(value);
    routes.set(key,proxy);
    return proxy;
  } catch(error) { if(error instanceof SystemProxyError)throw error;throw new SystemProxyError('PROXY_CONFIGURATION'); }
}
export function createSystemProxyAgent(host        , proxy     )        {
  targetAllowed(host);
  const route=validateProxy(proxy.href);
  // Supply a dedicated object, never process.env or the global agent. No proxy
  // credentials, extra CAs, ambient NO_PROXY bypass, or TLS session reuse.
  return new Agent({keepAlive:false,maxSockets:1,maxCachedSessions:0,ca:rootCertificates,proxyEnv:{https_proxy:route.href,http_proxy:route.href,no_proxy:''}});
}
export function probeSystemProxy(host        , proxy     , timeoutMs        )                {
  targetAllowed(host);
  const route=validateProxy(proxy.href);
  return new Promise((resolve,reject)=>{
    let settled=false,inner                                        ,tunnel                                          ;
    const req=(route.protocol==='https:'?httpsRequest:httpRequest)({hostname:route.hostname,port:route.port|| (route.protocol==='https:'?443:80),method:'CONNECT',path:host+':443',headers:{host:host+':443'},agent:false,rejectUnauthorized:true,ca:rootCertificates,minVersion:'TLSv1.2'});
    function finish(error                   ){if(settled)return;settled=true;clearTimeout(timer);inner?.destroy();tunnel?.destroy();req.destroy();if(error)reject(error);else resolve();}
    const timer=setTimeout(()=>finish(new SystemProxyError('TIMEOUT')),timeoutMs);
    req.once('connect',(response,socket,head)=>{
      tunnel=socket;
      if(response.statusCode!==200||head.length){finish(new SystemProxyError('PROXY_STATUS',response.statusCode));return;}
      inner=connect({socket,servername:host,rejectUnauthorized:true,ca:rootCertificates,minVersion:'TLSv1.2'});
      inner.once('secureConnect',()=>finish(inner?.authorized?undefined:new SystemProxyError('TLS')));
      inner.once('error',()=>finish(new SystemProxyError('TLS')));
    });
    req.once('error',()=>finish(new SystemProxyError('NETWORK')));
    req.end();
  });
}
