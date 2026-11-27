                                               
import { publicEncrypt, createPublicKey, constants } from 'node:crypto';

// Public protocol key pinned from Naukri's own login_v217.min.js, verified
// 2026-11-27. This is NOT a password/key for protecting user credentials.
// botguardSdk_v1.min.js defines v0|timestamp_ms|appId_action and RSA PKCS#1
// v1.5 encryption. TLS still provides credential confidentiality. No remote
// script is executed, and no SDK logging/telemetry is imported.
const loginProtocolKey = createPublicKey({
  key: Buffer.from('MFwwDQYJKoZIhvcNAQEBBQADSwAwSAJBALbx2oNW1OsL+zv+GK4Ed70m4gr6sBjpzj1PCmLAYs3dQph0IS/DFWXMDN//CyC46DgSJZJZdaxT0xskFBIKNSMCAwEAAQ==', 'base64'),
  format: 'der', type: 'spki'
});

export function createLoginHeaders()                         {
  const vid = publicEncrypt({ key: loginProtocolKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(`v0|${Date.now()}|105_nlogin-login`, 'utf8')).toString('base64');
  return {
    accept: 'application/json', appid: '105', systemid: 'jobseeker',
    clientid: 'd3skt0p', 'content-type': 'application/json',
    origin: 'https://www.naukri.com', referer: 'https://www.naukri.com/nlogin/login',
    'user-agent': 'Mozilla/5.0', vid
  };
}

export const uploadFileHeader = (cookieHeader              ) => {
  // Create cookie string from the LoginCookies object
  const cookieString = `MYNAUKRI[UNID]=${cookieHeader.unid}; NKWAP=${cookieHeader.nkwap}; nauk_at=${cookieHeader.nauk_at}; nauk_rt=${cookieHeader.nauk_rt}; nauk_sid=${cookieHeader.nauk_sid}`;

  const uploadHeader = {
    accept: 'application/json, text/javascript, */*; q=0.01',
    'accept-language': 'en-GB,en-US;q=0.9,en;q=0.8',
    appid: '109',
    origin: 'https://www.naukri.com',
    priority: 'u=1, i',
    referer: 'https://www.naukri.com/',
    'sec-ch-ua':
      '"Chromium";v="128", "Not;A=Brand";v="24", "Google Chrome";v="128"',
    'sec-ch-ua-mobile': '?0',
    'cache-control': 'no-cache',
    clientid: 'd3skt0p',
    // 'content-type': 'application/json',
    'sec-ch-ua-platform': '"macOS"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-site',
    systemid: 'fileupload',
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    Cookie: cookieString // Now passing a string instead of an object
  };
  return uploadHeader;
};
