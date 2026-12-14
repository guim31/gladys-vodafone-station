// -----------------------------------------------------------------------------
// The normalization of the configuration (src/config.js).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseAddress } from '../src/config.js';

test('the address: IP, name, port, URL copied from the browser, https', () => {
  assert.deepEqual(parseAddress('192.0.2.1'), { host: '192.0.2.1', port: null, scheme: null });
  assert.deepEqual(parseAddress('vodafone.station'), {
    host: 'vodafone.station',
    port: null,
    scheme: null,
  });
  assert.deepEqual(parseAddress(' 192.0.2.1:8080 '), {
    host: '192.0.2.1',
    port: 8080,
    scheme: null,
  });
  assert.deepEqual(parseAddress('http://192.0.2.1/login.html'), {
    host: '192.0.2.1',
    port: null,
    scheme: 'http',
  });
  assert.deepEqual(parseAddress('HTTPS://192.0.2.1'), {
    host: '192.0.2.1',
    port: null,
    scheme: 'https',
  });
  assert.equal(parseAddress('ftp://192.0.2.1'), null);
  assert.equal(parseAddress('http://admin:pw@192.0.2.1'), null, 'no credentials in the address');
  assert.equal(parseAddress(''), null);
});

test('defaults, bounds and fallbacks', () => {
  const config = normalizeConfig({});
  assert.equal(config.host, '192.168.1.1', 'an empty address is the default one of the box');
  assert.equal(config.scheme, null);
  assert.equal(config.invalidHost, false);
  assert.equal(config.pollIntervalMs, 60_000);
  assert.equal(config.awayDelayMs, 5 * 60_000);
  assert.equal(config.language, 'fr');
  assert.equal(config.username, 'admin');
  assert.equal(config.model, 'auto');
  assert.equal(normalizeConfig({ username: ' vodafone ' }).username, 'vodafone');
  assert.equal(normalizeConfig({ model: 'technicolor' }).model, 'technicolor');
  assert.equal(normalizeConfig({ model: 'ultrahub' }).model, 'auto');
  const custom = normalizeConfig({
    host: 'nope://x',
    password: ' spaced ',
    poll_interval: 300,
    away_delay: '2,6',
    language: 'xx',
  });
  assert.equal(custom.host, null);
  assert.equal(custom.invalidHost, true);
  assert.equal(custom.password, ' spaced ');
  assert.equal(custom.pollIntervalMs, 300_000);
  assert.equal(custom.awayDelayMs, 3 * 60_000);
  assert.equal(custom.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: '15' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ away_delay: 500 }).awayDelayMs, 60 * 60_000);
});
