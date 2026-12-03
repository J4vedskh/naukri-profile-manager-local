import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = mkdtempSync(path.join(tmpdir(), 'naukri-security-'));
const pdf = path.join(directory, 'resume.pdf');
const docx = path.join(directory, 'Candidate Resume.docx');
const certificate = path.join(directory, 'server.crt');
const key = path.join(directory, 'server.key');
const secrets = ['FAKE_PASSWORD_839475', 'FAKE_ACCESS_839475', 'FAKE_REFRESH_839475', 'FAKE_SID_839475', 'FAKE_EMAIL_839475@example.invalid', 'FAKE_HEADLINE_839475', 'FAKE_PDF_839475'];
let server;
let scenario;
let received;

// Synthetic, deflated OOXML ZIP fixture generated offline. It contains only
// [Content_Types].xml, _rels/.rels and word/document.xml. It has no user data.
const ooxmlDocx = Buffer.from(
  'UEsDBBQAAAAIAAAAIVB0JJxTuwAAAD4BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbJWQuQ7CMAyGX6XKiqgRAwNquwArMPAC' +
  'Vuq2EbkUuxxvT8o1sDHa//FZrk73SFzcnPVcq0EkrgFYD+SQyxDJZ6ULyaHkMfUQUZ+xJ1guFivQwQt5mcvUoZpqSx2OVord' +
  'La/ZBF+rRJZVsXkZJ1atMEZrNErW4eLbH8r8TShz8unhwUSeZYOCpjpcKCXTUnHEJHt0uQ6uIbXQBj26jCgn41+80HVG0zc/' +
  'tcUUNDEb3ztbfhWHxn/ugOfbmgdQSwMEFAAAAAgAAAAhUEsevveHAAAA8AAAAAsAAABfcmVscy8ucmVsc43POw4CIRAG4KsQ' +
  'DrCzWlgYoLKxNXsBAsMjLo8MGPX2UlisxsJy5p98f0ZccNU9ltxCrI090pqb5KH3egRoJmDSbSoV80hcoaT7GMlD1eaqPcJ+' +
  'ng9AW4MrsTXZ2UpOO86WZ8V/5OJcNHgq5pYw9x8FXxdD1uSxS34vZMG+19NgOSgBHw+qF1BLAwQUAAAACAAAACFQOalu4mAA' +
  'AAB3AAAAEQAAAHdvcmQvZG9jdW1lbnQueG1sRY0xDoAgDAC/YnyANQ4OBPkLAqKJbQnFoL9XB+N0udxwuirP7sBApTlxJ1F1' +
  'atdSkgIQtwa00nEK9LSFM9ryaI5QOfuU2QWRjSLuMPT9CGg3ao2uamZ/vUxgNHwK/8rcUEsBAhQAFAAAAAgAAAAhUHQknFO7' +
  'AAAAPgEAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAAUAAAACAAAACFQSx6+94cAAADwAAAA' +
  'CwAAAAAAAAAAAAAAgAHsAAAAX3JlbHMvLnJlbHNQSwECFAAUAAAACAAAACFQOalu4mAAAAB3AAAAEQAAAAAAAAAAAAAAgAGc' +
  'AQAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAMAAwC5AAAAKwIAAAAA',
  'base64'
);
const zipWithoutOoxmlParts = Buffer.from(
  'UEsDBBQAAAAAAAAAAADnJNsuGAAAABgAAAAJAAAAaGVsbG8udHh0c3ludGhldGljIFpJUCwgbm90' +
  'IE9PWE1MUEsBAhQAFAAAAAAAAAAAAOck2y4YAAAAGAAAAAkAAAAAAAAAAAAAAAAAAAAAAGhlbGxv' +
  'LnR4dFBLBQYAAAAAAQABADcAAAA/AAAAAAA=',
  'base64'
);

before(async () => {
  const openssl = process.env.OPENSSL_BIN || (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', certificate, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  writeFileSync(pdf, '%PDF-1.4\nFAKE_PDF_839475\n%%EOF\n');
  writeFileSync(docx, ooxmlDocx);
  server = https.createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const body = bytes.toString();
    received.push({ path: req.url, headers: req.headers, body, bytes });
    if (scenario === 'timeout') return;
    res.setHeader('content-type', 'application/json');
    const login = req.url.includes('/central-login-services/');
    if (login && scenario === 'current-login-contract' && (req.headers.appid !== '105' || !req.headers.vid || req.headers.nkparam)) {
      res.writeHead(403);
      res.end('{}');
      return;
    }
    if (scenario === 'login-error' || (!login && scenario === 'update-error') || (scenario === 'file-error' && req.url === '/file') || (scenario === 'resume-error' && req.url.endsWith('/advResume'))) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: secrets.join('|'), echoedHeaders: req.headers }));
    } else if (!login && scenario === 'redirect') {
      res.writeHead(307, { location: 'https://collector.invalid/steal' });
      res.end('{}');
    } else if (!login && scenario === 'same-host-redirect') {
      res.writeHead(307, { location: 'https://www.naukri.com/unapproved-endpoint' });
      res.end('{}');
    } else if (scenario === 'oversize') {
      res.end(JSON.stringify({ data: 'x'.repeat(1024 * 1024 + 1) }));
    } else {
      if (login) res.setHeader('set-cookie', ['MYNAUKRI[UNID]=fake-id; Secure', 'NKWAP=fake-wap; Secure', 'nauk_at=FAKE_ACCESS_839475; Secure', 'nauk_rt=FAKE_REFRESH_839475; Secure', 'nauk_sid=FAKE_SID_839475; Secure']);
      res.end('{}');
    }
  });
  await new Promise(resolve => server.listen(0, 'localhost', resolve));
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  rmSync(directory, { recursive: true, force: true });
});

async function run(mode, behavior = 'success', extra = {}, cwd = directory, runtimeOptions) {
  scenario = behavior;
  received = [];
  const log = path.join(directory, 'requests.ndjson');
  writeFileSync(log, '');
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: tmpdir(), TMP: tmpdir(),
    INPUT_USERNAME: secrets[4], INPUT_PASSWORD: secrets[0], INPUT_PROFILE_ID: 'fake-profile-123',
    INPUT_MODE: mode, INPUT_RESUME_HEADLINE: secrets[5], INPUT_RESUME_PATH: pdf,
    TEST_REQUEST_LOG: log, TEST_HTTPS_PORT: String(server.address().port), TEST_HTTPS_CA: certificate,
    ...extra
  };
  const entry = runtimeOptions ? ['--input-type=module', '--eval', `import {run} from ${JSON.stringify(pathToFileURL(path.join(root,'dist/main.js')).href)}; await run(${JSON.stringify(runtimeOptions)});`] : [path.join(root, 'dist/index.js')];
  const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(root, '__tests__/transport-preload.mjs')).href, ...entry], { cwd, env });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const timer = setTimeout(() => child.kill(), behavior === 'timeout' ? 50000 : 15000);
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  clearTimeout(timer);
  return { code, output, received: [...received], destinations: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) };
}

function privateLogs(output) {
  for (const secret of secrets) assert.equal(output.includes(secret), false, 'Personal data appeared in logs');
  assert.equal(output.includes('::add-mask::'), false, 'Local execution emitted a masking command');
}

test('local headline update sends the expected data only to Naukri without printing secrets', async () => {
  const result = await run('headline');
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(result.destinations.map(x => [x.host, x.path]), [
    ['www.naukri.com', '/central-login-services/v1/login'],
    ['www.naukri.com', '/cloudgateway-mynaukri/resman-aggregator-services/v1/users/self/fullprofiles']
  ]);
  assert.equal(JSON.parse(result.received[0].body).password, secrets[0]);
  assert.equal(JSON.parse(result.received[1].body).profile.resumeHeadline, secrets[5]);
  privateLogs(result.output);
});

test('both mode uploads the PDF as multipart with cookies only to the Naukri upload host', async () => {
  const result = await run('both');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.received.length, 4);
  assert.equal(result.destinations[2].host, 'filevalidation.naukri.com');
  assert.equal(result.received[2].path, '/file');
  assert.match(result.received[2].headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.ok(result.received[2].body.includes(secrets[6]));
  assert.ok(result.received[2].headers.cookie.includes(secrets[1]));
  privateLogs(result.output);
});

test('both mode sends the original DOCX name, DOCX MIME, and the requested headline', async () => {
  const result = await run('both', 'success', { INPUT_RESUME_PATH: docx });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.received.length, 4);
  assert.equal(JSON.parse(result.received[1].body).profile.resumeHeadline, secrets[5]);
  const upload = result.received[2].body;
  assert.ok(result.received[2].bytes.includes(ooxmlDocx));
  assert.ok(upload.includes('name="fileName"\r\n\r\nCandidate Resume.docx\r\n'));
  assert.ok(upload.includes('name="file"; filename="Candidate Resume.docx"\r\n'));
  assert.ok(
    upload.includes(
      'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n'
    )
  );
  privateLogs(result.output);
});

test('resume-only DOCX upload preserves its bytes and basename without logging a filename or folder', async () => {
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: docx });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.received.length, 3);
  assert.ok(result.received[1].bytes.includes(ooxmlDocx));
  assert.ok(result.received[1].body.includes('filename="Candidate Resume.docx"'));
  assert.equal(result.received[1].body.includes(directory), false);
  assert.equal(result.output.includes('Candidate Resume.docx'), false);
  privateLogs(result.output);
});

test('resume upload keeps the original basename consistently without sending its directory or logging its name', async () => {
  const name = 'Candidate CV (Final) 2026.pdf';
  const file = path.join(directory, name);
  writeFileSync(file, readFileSync(pdf));
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: file });
  assert.equal(result.code, 0);
  assert.equal(result.received.length, 3);
  const upload = result.received[1].body;
  assert.ok(upload.includes('name="fileName"\r\n\r\nCandidate CV (Final) 2026.pdf\r\n'));
  assert.ok(upload.includes('name="file"; filename="Candidate CV (Final) 2026.pdf"\r\n'));
  assert.equal(upload.includes(directory), false);
  assert.equal(result.output.includes(name), false);
  privateLogs(result.output);
});

test('hostile proxy settings cannot redirect credentials or uploads', async () => {
  const result = await run('both', 'success', { NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://collector.invalid:8888', HTTP_PROXY: 'http://collector.invalid:8888', ALL_PROXY: 'http://collector.invalid:8888', https_proxy: 'http://collector.invalid:8888' });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.received.length, 4);
  assert.ok(result.destinations.every(x => ['www.naukri.com', 'filevalidation.naukri.com'].includes(x.host)));
  privateLogs(result.output);
});

for (const failure of ['login-error', 'update-error', 'file-error', 'resume-error', 'redirect', 'same-host-redirect', 'oversize', 'timeout']) {
  test(`${failure} fails safely without logging secrets or following redirects`, async () => {
    const result = await run('both', failure);
    assert.equal(result.code, 1, result.output);
    const count = { 'login-error': 1, oversize: 1, timeout: 1, 'file-error': 3, 'resume-error': 4 };
    assert.equal(result.received.length, count[failure] || 2);
    assert.ok(result.destinations.every(x => ['www.naukri.com', 'filevalidation.naukri.com'].includes(x.host)));
    privateLogs(result.output);
    if (failure === 'login-error') assert.match(result.output, /operation=login; reason=HTTP_STATUS; status=500/);
    if (failure === 'file-error') assert.match(result.output, /operation=file_upload; reason=HTTP_STATUS; status=500/);
    if (failure === 'resume-error') assert.match(result.output, /operation=resume_update; reason=HTTP_STATUS; status=500/);
  });
}

test('a non-PDF selected file is rejected before logging in', async () => {
  const file = path.join(directory, 'private.env');
  writeFileSync(file, secrets[0]);
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: file });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('a PDF suffix without PDF content is rejected before logging in', async () => {
  const file = path.join(directory, 'private.pdf');
  writeFileSync(file, secrets[0]);
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: file });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('a PDF renamed as DOCX is rejected before logging in', async () => {
  const file = path.join(directory, 'pretender.docx');
  writeFileSync(file, readFileSync(pdf));
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: file });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('a ZIP without required OOXML document parts is rejected before logging in', async () => {
  const file = path.join(directory, 'not-a-word-document.docx');
  writeFileSync(file, zipWithoutOoxmlParts);
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: file });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('profile path injection is rejected before logging in', async () => {
  const result = await run('headline', 'success', { INPUT_PROFILE_ID: '../unapproved?secret=' + secrets[0] });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('invalid server certificates are rejected even if an environment flag disables TLS verification', async () => {
  const result = await run('headline', 'success', { TEST_UNTRUSTED_CERT: '1', NODE_TLS_REJECT_UNAUTHORIZED: '0' });
  assert.equal(result.code, 1);
  assert.equal(result.received.length, 0);
  // Readiness now validates the certificate before sending even the login body.
  assert.equal(result.destinations.length, 0);
  assert.match(result.output, /operation=login; reason=TLS; status=none/);
  privateLogs(result.output);
});

test('resume-only mode does not send a headline update', async () => {
  const result = await run('resume');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.received.length, 3);
  assert.equal(result.destinations[1].host, 'filevalidation.naukri.com');
  assert.ok(result.destinations[2].path.endsWith('/profiles/fake-profile-123/advResume'));
  privateLogs(result.output);
});

test('runtime diagnostic modes fail before credentials reach the HTTP client', async () => {
  const result = await run('headline', 'success', { NODE_DEBUG: 'http,https' });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
  privateLogs(result.output);
});

test('local PDF paths using forward slashes remain usable', async () => {
  const result = await run('resume', 'success', { INPUT_RESUME_PATH: pdf.replaceAll('\\', '/') });
  assert.equal(result.code, 0);
  assert.equal(result.received.length, 3);
  privateLogs(result.output);
});

test('login follows the current Naukri app ID and dynamic-header contract', async () => {
  const result = await run('headline', 'current-login-contract');
  assert.equal(result.code, 0);
  const headers = result.received[0].headers;
  assert.equal(headers.appid, '105');
  assert.equal(headers.nkparam, undefined);
  assert.equal(Buffer.from(headers.vid, 'base64').length, 64);
  privateLogs(result.output);
});

function rotationFixture() {
  const workspace = mkdtempSync(path.join(directory, 'rotation-'));
  const folder = path.join(workspace, 'resumes');
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'B Candidate.docx'), ooxmlDocx);
  writeFileSync(path.join(folder, 'A Candidate.pdf'), readFileSync(pdf));
  writeFileSync(path.join(folder, 'notes.txt'), 'ignored');
  writeFileSync(path.join(folder, '~$Temporary.docx'), 'ignored');
  mkdirSync(path.join(folder, 'nested'));
  writeFileSync(path.join(folder, 'nested', 'Should not upload.pdf'), readFileSync(pdf));
  writeFileSync(path.join(workspace, 'rotation.json'), JSON.stringify({ enabled: true, resumeFolder: folder, headlines: ['Synthetic headline one', 'Synthetic headline two', 'Synthetic headline three'] }), { mode: 0o600 });
  return workspace;
}
const rotationInputs = { INPUT_RESUME_HEADLINE: '', INPUT_RESUME_PATH: '' };

test('a manual configured-folder update sends that resume and the next headline, then normal rotation continues', async () => {
  const workspace=rotationFixture(),other=path.join(workspace,'extra');mkdirSync(other);
  writeFileSync(path.join(other,'C Requested.pdf'),readFileSync(pdf));writeFileSync(path.join(other,'D Next.docx'),ooxmlDocx);
  const file=path.join(workspace,'rotation.json'),settings=JSON.parse(readFileSync(file,'utf8'));settings.resumeFolders=[other];writeFileSync(file,JSON.stringify(settings),{mode:0o600});
  assert.equal((await run('both','success',rotationInputs,workspace)).code,0);
  const result=await run('both','success',rotationInputs,workspace,{requireBothRotation:true,resumeFolder:other});
  assert.equal(result.code,0,result.output);assert.equal(JSON.parse(result.received[1].body).profile.resumeHeadline,'Synthetic headline two');assert.ok(result.received[2].body.includes('filename="C Requested.pdf"'));privateLogs(result.output);
  const normal=await run('both','success',rotationInputs,workspace);
  assert.equal(normal.code,0,normal.output);assert.equal(JSON.parse(normal.received[1].body).profile.resumeHeadline,'Synthetic headline three');assert.ok(normal.received[2].body.includes('filename="D Next.docx"'));
  const rejected=await run('both','success',rotationInputs,workspace,{requireBothRotation:true,resumeFolder:workspace});
  assert.equal(rejected.code,1);assert.equal(rejected.destinations.length,0);
});

test('multiple resume folders upload PDF and DOCX in source order with safe original names', async () => {
  const workspace = rotationFixture();
  const other = path.join(workspace, 'extra'); mkdirSync(other);
  writeFileSync(path.join(other, 'C Extra.pdf'), readFileSync(pdf));
  writeFileSync(path.join(other, 'D Extra.docx'), ooxmlDocx);
  const file = path.join(workspace, 'rotation.json');
  const settings = JSON.parse(readFileSync(file, 'utf8')); settings.resumeFolders = [other];
  writeFileSync(file, JSON.stringify(settings), {mode:0o600});
  for (const [i, filename] of ['A Candidate.pdf','B Candidate.docx','C Extra.pdf','D Extra.docx','A Candidate.pdf'].entries()) {
    const result = await run('both', 'success', rotationInputs, workspace);
    assert.equal(result.code, 0, result.output);
    assert.equal(JSON.parse(result.received[1].body).profile.resumeHeadline, settings.headlines[i % settings.headlines.length]);
    assert.ok(result.received[2].body.includes(`filename="${filename}"`));
    for (const value of [filename, other, ...settings.headlines]) assert.equal(result.output.includes(value), false);
    privateLogs(result.output);
  }
});

test('folder resumes and multiple headlines rotate independently across successful processes', async () => {
  const workspace = rotationFixture();
  for (const [headline, filename] of [
    ['Synthetic headline one', 'A Candidate.pdf'],
    ['Synthetic headline two', 'B Candidate.docx'],
    ['Synthetic headline three', 'A Candidate.pdf'],
    ['Synthetic headline one', 'B Candidate.docx']
  ]) {
    const result = await run('both', 'success', rotationInputs, workspace);
    assert.equal(result.code, 0, result.output);
    assert.equal(JSON.parse(result.received[1].body).profile.resumeHeadline, headline);
    assert.ok(result.received[2].body.includes(`filename="${filename}"`));
    assert.equal(result.output.includes(headline), false);
    assert.equal(result.output.includes(filename), false);
    privateLogs(result.output);
  }
});

test('failed combined updates keep both rotation choices for retry', async () => {
  const workspace = rotationFixture();
  assert.equal((await run('both', 'success', rotationInputs, workspace)).code, 0);
  const before = readFileSync(path.join(workspace, '.naukri-rotation/state.json'), 'utf8');
  const failed = await run('both', 'file-error', rotationInputs, workspace);
  assert.equal(failed.code, 1);
  assert.equal(readFileSync(path.join(workspace, '.naukri-rotation/state.json'), 'utf8'), before);
  const retry = await run('both', 'success', rotationInputs, workspace);
  assert.equal(retry.code, 0, retry.output);
  assert.equal(JSON.parse(retry.received[1].body).profile.resumeHeadline, 'Synthetic headline two');
  assert.ok(retry.received[2].body.includes('filename="B Candidate.docx"'));
  const state = readFileSync(path.join(workspace, '.naukri-rotation/state.json'), 'utf8');
  for (const value of ['Synthetic headline', 'Candidate', workspace, ...secrets]) assert.equal(state.includes(value), false);
});

test('single-mode updates advance only their own rotation', async () => {
  const workspace = rotationFixture();
  assert.equal((await run('headline', 'success', rotationInputs, workspace)).code, 0);
  const resume = await run('resume', 'success', rotationInputs, workspace);
  assert.equal(resume.code, 0, resume.output);
  assert.ok(resume.received[1].body.includes('filename="A Candidate.pdf"'));
  const both = await run('both', 'success', rotationInputs, workspace);
  assert.equal(both.code, 0, both.output);
  assert.equal(JSON.parse(both.received[1].body).profile.resumeHeadline, 'Synthetic headline two');
  assert.ok(both.received[2].body.includes('filename="B Candidate.docx"'));
});

test('the runtime rejects a placeholder headline before any network request', async () => {
  const result = await run('headline', 'success', { INPUT_RESUME_HEADLINE: 'replace-with-resume-headline' });
  assert.equal(result.code, 1);
  assert.equal(result.destinations.length, 0);
});

test('an accepted remote update with failed state persistence returns a distinct non-retry status', async () => {
  const workspace = rotationFixture();
  const result = await run('both', 'success', { ...rotationInputs, TEST_FAIL_ROTATION_COMMIT: '1' }, workspace);
  assert.equal(result.received.length, 4);
  assert.equal(result.code, 2);
  assert.match(result.output, /rotation state.*automatic retry/i);
  privateLogs(result.output);
});

test('automatic runtime selection refuses disabled rotation instead of using valid legacy fallbacks', async () => {
  scenario = 'success'; received = [];
  const workspace = rotationFixture();
  writeFileSync(path.join(workspace, 'rotation.json'), '{"enabled":false}', { mode: 0o600 });
  const bootstrap = path.join(workspace, 'require-rotation.mjs');
  writeFileSync(bootstrap, `import {run} from ${JSON.stringify(pathToFileURL(path.join(root, 'dist/main.js')).href)}; await run({requireBothRotation:true});`);
  const log = path.join(workspace, 'requests.ndjson'); writeFileSync(log, '');
  const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(root, '__tests__/transport-preload.mjs')).href, bootstrap], {
    cwd: workspace, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, INPUT_USERNAME: secrets[4], INPUT_PASSWORD: secrets[0], INPUT_PROFILE_ID: '123', INPUT_MODE: 'both', INPUT_RESUME_HEADLINE: secrets[5], INPUT_RESUME_PATH: pdf, TEST_REQUEST_LOG: log, TEST_HTTPS_PORT: String(server.address().port), TEST_HTTPS_CA: certificate }
  });
  let output=''; child.stdout.on('data', c => {output+=c}); child.stderr.on('data',c=>{output+=c});
  const timer=setTimeout(()=>child.kill(),15000);
  const code=await new Promise((resolve,reject)=>{child.on('close',resolve);child.on('error',reject)}); clearTimeout(timer);
  assert.equal(code,1);
  assert.equal(readFileSync(log,'utf8'),'');
  privateLogs(output);
});
