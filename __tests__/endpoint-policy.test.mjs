import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { isAllowedEndpoint, postNaukri, NaukriRequestError, safeRequestDiagnostic } from '../dist/utils/http.js';

test('unapproved hosts, paths, protocols and URL tricks are rejected before opening a request', async t => {
  let attempts = 0;
  t.mock.method(https, 'request', () => { attempts++; throw new Error('Network blocked in test'); });
  syncBuiltinESMExports();
  try {
    for (const url of [
      'http://www.naukri.com/central-login-services/v1/login',
      'https://www.naukri.com.evil.invalid/central-login-services/v1/login',
      'https://www.naukri.com@collector.invalid/central-login-services/v1/login',
      'https://www.naukri.com:444/central-login-services/v1/login',
      'https://www.naukri.com/central-login-services/v1/login?destination=evil',
      'https://www.naukri.com/central-login-services/v1/login#ignored',
      'https://www.naukri.com/unapproved-endpoint',
      'https://filevalidation.naukri.com/unapproved-endpoint',
      'https://discord.com/api/webhooks/test',
      'https://127.0.0.1/private',
      'file:///private.env'
    ]) {
      assert.equal(isAllowedEndpoint(url), false);
      await assert.rejects(postNaukri(url, Buffer.from('private'), {}), /Destination blocked/);
    }
    assert.equal(attempts, 0);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test('diagnostics accept only fixed operations/reasons and numeric HTTP statuses', () => {
  assert.equal(safeRequestDiagnostic(new Error('FAKE_PRIVATE_PASSWORD')), undefined);
  assert.equal(safeRequestDiagnostic(new NaukriRequestError('FAKE_PRIVATE_PASSWORD', 'HTTP_STATUS', 500)), undefined);
  assert.equal(safeRequestDiagnostic(new NaukriRequestError('login', 'FAKE_PRIVATE_PASSWORD', 500)), undefined);
  assert.equal(safeRequestDiagnostic(new NaukriRequestError('login', 'HTTP_STATUS', 'FAKE_PRIVATE_PASSWORD')), 'Naukri request failed: operation=login; reason=HTTP_STATUS; status=none');
  assert.equal(safeRequestDiagnostic(new NaukriRequestError('login', 'HTTP_STATUS', 401)), 'Naukri request failed: operation=login; reason=HTTP_STATUS; status=401');
});
