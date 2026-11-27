import { randomBytes } from 'node:crypto';
import { posix, win32 } from 'node:path';
import { resumeContentType } from '../utils/resumeFormat.js';
import { postNaukri } from '../utils/http.js';
import { uploadFileHeader } from '../utils/headers.js';
import { resumeUpdateUrl, resumeUploadUrl } from '../utils/constants.js';
                                                      

export function safeResumeFilename(value        )         {
  // Strip both path syntaxes. Send only a basename in the form field/header.
  const original = win32.basename(posix.basename(value));
  const extension = original.slice(original.lastIndexOf('.'));
  resumeContentType(extension);
  let sanitized = original.slice(0, -extension.length).replace(/[\u0000-\u001f\u007f-\u009f"\\/:<>|?*%\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/gu, '_');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(sanitized)) sanitized = '_' + sanitized;
  let stem = '';
  let bytes = 0;
  for (const character of sanitized) {
    const length = Buffer.byteLength(character, 'utf8');
    if (bytes + length > 200 - extension.length) break;
    stem += character;
    bytes += length;
  }
  if (!stem.replace(/[ .]/g, '')) stem = 'resume';
  return stem + extension;
}

export async function uploadResume(cookies              , resume        , profileId        , originalFilename        )                {
  const filename = safeResumeFilename(originalFilename);
  const contentType = resumeContentType(posix.extname(filename));
  const formKey = 'F51f8e7e54e205';
  const fileKey = 'UyFNbCXtBHdkXQ';
  const boundary = `Naukri${randomBytes(24).toString('hex')}`;
  const fields = { formKey, fileName: filename, uploadCallback: 'true', fileKey };
  const parts           = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`));
  parts.push(resume, Buffer.from(`\r\n--${boundary}--\r\n`));
  await postNaukri(resumeUploadUrl, Buffer.concat(parts), {
    ...uploadFileHeader(cookies), 'content-type': `multipart/form-data; boundary=${boundary}`
  });
  await postNaukri(resumeUpdateUrl(profileId), Buffer.from(JSON.stringify({ textCV: { formKey, fileKey, textCvContent: '' } })), {
    ...uploadFileHeader(cookies), 'content-type': 'application/json',
    'x-http-method-override': 'PUT', 'x-requested-with': 'XMLHttpRequest',
    appid: '105', systemid: '105', authorization: `Bearer ${cookies.nauk_at}`
  });
}
