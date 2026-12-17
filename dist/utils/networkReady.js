import { connect } from 'node:tls';
import { performance } from 'node:perf_hooks';
import { loginUrl } from './constants.js';
import { NaukriRequestError, isCertificateError } from './http.js';
import { windowsProxyFor, clearWindowsProxyRoute, probeSystemProxy, SystemProxyError } from './systemProxy.js';

// Only TLS handshakes are repeated. No HTTP body, password or cookie is sent.
export function probeLoginNetwork(timeoutMs        )                {
  const started=performance.now();
  try {
    const host=new URL(loginUrl).hostname,proxy=windowsProxyFor(host,timeoutMs);
    if(proxy)return probeSystemProxy(host,proxy,Math.max(1,timeoutMs-(performance.now()-started))).catch(error=>{
      if(!(error instanceof SystemProxyError)||!['TLS','PROXY_STATUS','PROXY_CONFIGURATION'].includes(error.reason))clearWindowsProxyRoute(host);
      throw new NaukriRequestError('login',error instanceof SystemProxyError?error.reason:'NETWORK_NOT_READY',error instanceof SystemProxyError?error.status:undefined);
    });
  } catch(error) { return Promise.reject(new NaukriRequestError('login',error instanceof SystemProxyError?error.reason:'PROXY_CONFIGURATION',error instanceof SystemProxyError?error.status:undefined)); }
  return new Promise((resolve, reject) => {
    let settled = false;
    const host = new URL(loginUrl).hostname;
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: true, minVersion: 'TLSv1.2' });
    function finish(error                     ) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error); else resolve();
    }
    const timer = setTimeout(() => {clearWindowsProxyRoute(host);finish(new NaukriRequestError('login', 'NETWORK_NOT_READY'));}, Math.max(1,timeoutMs-(performance.now()-started)));
    socket.once('secureConnect', () => finish(socket.authorized ? undefined : new NaukriRequestError('login', 'TLS')));
    socket.once('error', error => {if(!isCertificateError(error))clearWindowsProxyRoute(host);finish(new NaukriRequestError('login', isCertificateError(error) ? 'TLS' : 'NETWORK_NOT_READY'));});
    socket.once('close', () => {if(!settled){clearWindowsProxyRoute(host);finish(new NaukriRequestError('login', 'NETWORK_NOT_READY'));}});
  });
}

export async function waitForLoginNetwork(
  probe                                       = probeLoginNetwork,
  now               = () => performance.now(),
  delay                                = ms => new Promise(resolve => setTimeout(resolve, ms))
)                {
  const deadline = now() + 120000;
  while (now() < deadline) {
    try { await probe(Math.min(10000, deadline - now())); return; }
    catch (error) {
      // Certificate failures are not a network warm-up problem. Never weaken TLS.
      if (error instanceof NaukriRequestError && ['TLS','PROXY_STATUS','PROXY_CONFIGURATION'].includes(error.reason)) throw error;
    }
    const remaining = deadline - now();
    if (remaining > 0) await delay(Math.min(3000, remaining));
  }
  throw new NaukriRequestError('login', 'NETWORK_NOT_READY');
}
