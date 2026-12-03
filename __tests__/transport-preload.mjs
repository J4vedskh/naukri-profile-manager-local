// Test-only transport: retain real HTTPS serialization, but route requests to
// the loopback stand-in. Any unexpected logical destination fails closed.
import https from 'node:https';
import tls from 'node:tls';
import http from 'node:http';
import { readFileSync, appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const request = https.request.bind(https);
const connect = tls.connect.bind(tls);
tls.connect = function (config) {
  // Native https.request reaches this hook after its logical Naukri endpoint
  // has already been checked and mapped to this exact loopback stand-in.
  if (config.host === 'localhost' && Number(config.port) === Number(process.env.TEST_HTTPS_PORT) && config.servername === 'localhost') return connect(config);
  assert.equal(config.host, 'www.naukri.com');
  assert.equal(config.port, 443);
  assert.equal(config.servername, 'www.naukri.com');
  assert.equal(config.rejectUnauthorized, true);
  return connect({ ...config, host: 'localhost', servername: 'localhost', port: Number(process.env.TEST_HTTPS_PORT), ca: process.env.TEST_UNTRUSTED_CERT ? undefined : readFileSync(process.env.TEST_HTTPS_CA) });
};
https.request = function (input, options, callback) {
  let config;
  if (typeof input === 'string' || input instanceof URL) {
    const url = new URL(input);
    config = { hostname: url.hostname, path: url.pathname + url.search, port: url.port, ...((typeof options === 'object' && options) || {}) };
  } else config = { ...input };
  callback = typeof options === 'function' ? options : callback;
  const host = config.hostname || config.host;
  assert.equal(config.agent, false, 'Runtime must explicitly disable the proxy-capable global agent');
  appendFileSync(process.env.TEST_REQUEST_LOG, JSON.stringify({ host, path: config.path, rejectUnauthorized: config.rejectUnauthorized }) + '\n');
  if (!['www.naukri.com', 'filevalidation.naukri.com'].includes(host)) {
    throw new Error('Unexpected outbound destination blocked by test harness');
  }
  return request({ ...config, hostname: 'localhost', host: 'localhost', port: Number(process.env.TEST_HTTPS_PORT), servername: 'localhost', agent: false, ca: process.env.TEST_UNTRUSTED_CERT ? undefined : readFileSync(process.env.TEST_HTTPS_CA) }, callback);
};
http.request = () => { throw new Error('Plain HTTP blocked by test harness'); };
globalThis.fetch = () => { throw new Error('Unexpected fetch blocked by test harness'); };
if (process.env.TEST_FAIL_ROTATION_COMMIT === '1') fs.renameSync = () => { throw new Error('Synthetic state commit failure'); };
syncBuiltinESMExports();
