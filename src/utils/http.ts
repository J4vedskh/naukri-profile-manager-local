import { request } from 'node:https';
import { loginUrl, resumeHeadlineUrl, resumeUploadUrl } from './constants.js';
import { windowsProxyFor, createSystemProxyAgent, SystemProxyError } from './systemProxy.js';

type Operation = 'login' | 'headline' | 'file_upload' | 'resume_update';
type Reason = 'HTTP_STATUS' | 'TLS' | 'DNS' | 'TIMEOUT' | 'NETWORK' | 'NETWORK_NOT_READY' | 'PROXY_STATUS' | 'PROXY_CONFIGURATION' | 'PROXY_RESOLUTION' | 'RESPONSE_LIMIT' | 'RESPONSE_INTERRUPTED' | 'AUTH_COOKIES_MISSING';

export class NaukriRequestError extends Error {
  operation: Operation;
  reason: Reason;
  status?: number;
  constructor(operation: Operation, reason: Reason, status?: number) {
    super('Naukri operation failed');
    this.operation = operation;
    this.reason = reason;
    this.status = status;
  }
}

export function safeRequestDiagnostic(error: unknown): string | undefined {
  if (!(error instanceof NaukriRequestError)) return undefined;
  if (!['login', 'headline', 'file_upload', 'resume_update'].includes(error.operation) ||
      !['HTTP_STATUS', 'TLS', 'DNS', 'TIMEOUT', 'NETWORK', 'NETWORK_NOT_READY', 'PROXY_STATUS', 'PROXY_CONFIGURATION', 'PROXY_RESOLUTION', 'RESPONSE_LIMIT', 'RESPONSE_INTERRUPTED', 'AUTH_COOKIES_MISSING'].includes(error.reason)) return undefined;
  const status = Number.isInteger(error.status) && error.status! >= 100 && error.status! <= 599 ? String(error.status) : 'none';
  return `Naukri request failed: operation=${error.operation}; reason=${error.reason}; status=${status}`;
}

export function isCertificateError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException)?.code || '';
  return typeof code === 'string' && (code.startsWith('ERR_TLS_') || ['CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_NOT_YET_VALID', 'CERT_REVOKED'].includes(code));
}

export function isAllowedEndpoint(value: string): boolean {
  // Exact strings reject userinfo, alternate ports, queries and URL tricks.
  return value === loginUrl || value === resumeHeadlineUrl || value === resumeUploadUrl ||
    /^https:\/\/www\.naukri\.com\/cloudgateway-mynaukri\/resman-aggregator-services\/v0\/users\/self\/profiles\/[A-Za-z0-9_-]{1,200}\/advResume$/.test(value);
}

export function postNaukri(url: string, body: Buffer, headers: Record<string, string>): Promise<{ cookies: string[] }> {
  if (process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE) return Promise.reject(new Error('Runtime diagnostics disabled'));
  if (!isAllowedEndpoint(url)) return Promise.reject(new Error('Destination blocked'));
  if (body.length > 11 * 1024 * 1024) return Promise.reject(new Error('Request too large'));
  const operation: Operation = url === loginUrl ? 'login' : url === resumeHeadlineUrl ? 'headline' : url === resumeUploadUrl ? 'file_upload' : 'resume_update';
  let agent: false | import('node:https').Agent = false;
  try { const host=new URL(url).hostname,proxy=windowsProxyFor(host);if(proxy)agent=createSystemProxyAgent(host,proxy); }
  catch(error){return Promise.reject(new NaukriRequestError(operation,error instanceof SystemProxyError?error.reason:'PROXY_CONFIGURATION',error instanceof SystemProxyError?error.status:undefined));}
  return new Promise((resolve, reject) => {
    let timedOut = false;
    // Native HTTPS ignores proxy environment variables and follows no redirects.
    const destination = new URL(url);
    const req = request({
      protocol: 'https:', hostname: destination.hostname, port: 443,
      path: destination.pathname, method: 'POST', agent,
      rejectUnauthorized: true, minVersion: 'TLSv1.2',
      headers: { ...headers, 'content-length': String(body.length), 'accept-encoding': 'identity' },
      maxHeaderSize: 32 * 1024
    }, response => {
      let length = 0;
      if (response.statusCode !== 200) {
        response.destroy();
        reject(new NaukriRequestError(operation, 'HTTP_STATUS', response.statusCode));
        return;
      }
      response.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > 1024 * 1024) {
          reject(new NaukriRequestError(operation, 'RESPONSE_LIMIT'));
          response.destroy();
        }
      });
      response.on('error', () => reject(new NaukriRequestError(operation, 'RESPONSE_INTERRUPTED')));
      response.on('aborted', () => reject(new NaukriRequestError(operation, 'RESPONSE_INTERRUPTED')));
      response.on('end', () => resolve({ cookies: response.headers['set-cookie'] || [] }));
    });
    const deadline = setTimeout(() => { timedOut = true; req.destroy(); reject(new NaukriRequestError(operation, 'TIMEOUT')); }, operation === 'login' ? 45000 : 20000);
    req.on('close', () => {clearTimeout(deadline);if(agent)agent.destroy();});
    req.on('error', error => {
      const code = (error as NodeJS.ErrnoException).code || '';
      const reason: Reason = timedOut ? 'TIMEOUT' : isCertificateError(error) ? 'TLS' : ['ENOTFOUND', 'EAI_AGAIN'].includes(code) ? 'DNS' : 'NETWORK';
      reject(new NaukriRequestError(operation, reason));
    });
    req.end(body);
  });
}
