import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { createLoginHeaders } from '../dist/utils/headers.js';

test('each login encrypts the current millisecond timestamp and correct page action using native RSA', t => {
  const encrypt = crypto.publicEncrypt;
  const plaintexts = [];
  const timestamps = [1800000000123, 1800000001123];
  t.mock.method(Date, 'now', () => timestamps.shift());
  t.mock.method(crypto, 'publicEncrypt', (options, body) => {
    assert.equal(options.padding, crypto.constants.RSA_PKCS1_PADDING);
    assert.equal(options.key.asymmetricKeyType, 'rsa');
    plaintexts.push(body.toString('utf8'));
    return encrypt(options, body);
  });
  syncBuiltinESMExports();
  try {
    const first = createLoginHeaders();
    const second = createLoginHeaders();
    assert.deepEqual(plaintexts, ['v0|1800000000123|105_nlogin-login', 'v0|1800000001123|105_nlogin-login']);
    assert.equal(first.appid, '105');
    assert.equal(first.nkparam, undefined);
    assert.equal(Buffer.from(first.vid, 'base64').length, 64);
    assert.notEqual(first.vid, second.vid);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});
