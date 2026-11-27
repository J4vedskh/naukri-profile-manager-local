import { postNaukri } from '../utils/http.js';
import { uploadFileHeader } from '../utils/headers.js';
import { resumeHeadlineUrl } from '../utils/constants.js';
import type { LoginCookies } from '../utils/types.js';

export async function updateResumeHeadline(cookies: LoginCookies, profileId: string, headline: string): Promise<void> {
  await postNaukri(resumeHeadlineUrl, Buffer.from(JSON.stringify({ profile: { resumeHeadline: headline }, profileId })), {
    ...uploadFileHeader(cookies),
    'content-type': 'application/json', 'x-http-method-override': 'PUT',
    'x-requested-with': 'XMLHttpRequest', appid: '105', systemid: 'Naukri', clientid: 'd3skt0p',
    authorization: `Bearer ${cookies.nauk_at}`
  });
}
