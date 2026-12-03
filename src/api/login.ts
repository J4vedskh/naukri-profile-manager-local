import { postNaukri, NaukriRequestError } from '../utils/http.js';
import { createLoginHeaders } from '../utils/headers.js';
import { loginUrl } from '../utils/constants.js';
import type { LoginCookies } from '../utils/types.js';
import { waitForLoginNetwork } from '../utils/networkReady.js';

export async function login(username: string, password: string): Promise<LoginCookies> {
  await waitForLoginNetwork();
  const response = await postNaukri(loginUrl, Buffer.from(JSON.stringify({ username, password })), createLoginHeaders());
  const values = new Map<string, string>();
  for (const cookie of response.cookies) {
    const first = cookie.split(';', 1)[0];
    const separator = first.indexOf('=');
    if (separator > 0) values.set(first.slice(0, separator), first.slice(separator + 1));
  }
  const cookies = {
    unid: values.get('MYNAUKRI[UNID]') || '',
    nkwap: values.get('NKWAP') || '',
    nauk_at: values.get('nauk_at') || '',
    nauk_rt: values.get('nauk_rt') || '',
    nauk_sid: values.get('nauk_sid') || ''
  };
  if (Object.values(cookies).some(value => !value || /[\r\n]/.test(value))) throw new NaukriRequestError('login', 'AUTH_COOKIES_MISSING');
  return cookies;
}
