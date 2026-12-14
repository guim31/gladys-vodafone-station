// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal reading writes nothing, a failure that repeats is logged
// once, and its end once. Never the password, its proofs, the CSRF token nor
// the session cookie, even at debug. (Adapted from guim31/gladys-swisscom.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sercommHash } from '../src/vodafone/crypto.js';
import { FakeStation, PASSWORD, createAll, createWorld, later } from './helpers/world.js';

/** Capture the lines of the SDK logger at the given LOG_LEVEL. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  return { lines, clear: () => lines.splice(0), texts: () => lines.map((line) => line.text) };
}

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs
      .texts()
      .some((text) =>
        text.includes('Vodafone Station (RHG3006): connected (firmware XF6_4.0.05.04)'),
      ),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  for (let i = 0; i < 5; i += 1) {
    w.box.setUptimeSeconds(400_000 + i * 3600);
    w.box.setActive('AA:AA:AA:AA:AA:02', i % 2 === 0);
    w.box.expire(); // a session renewed is no event either
    await later(w, 1);
  }
  assert.deepEqual(logs.texts(), []);
});

test('a box that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.box.down = true;
  for (let i = 0; i < 6; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.equal(logs.lines[0].stream, 'err');
  logs.clear();
  w.box.down = false;
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /connection restored/);
});

test('a refused password is logged once, and once when the box is readable again', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { timings: { authRetryMs: 60_000 } });
  logs.clear();
  w.box.password = 'changed';
  w.box.expire();
  for (let i = 0; i < 5; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  logs.clear();
  w.box.password = PASSWORD;
  await later(w, 2);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /connection restored/);
});

test('Gladys refusing the states is logged once', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  await createAll(w);
  logs.clear();
  w.gladys.publishStates = async () => {
    throw new Error('HTTP 500');
  };
  for (let i = 0; i < 4; i += 1) {
    w.box.setUptimeSeconds(500_000 + i * 3600);
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /States refused/);
});

test('one line per transition of the Internet, one per new device', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.box.setInternet(false);
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /Internet is down/);
  logs.clear();
  w.box.setActive('AA:AA:AA:AA:AA:97', true);
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /new device on the network \(aa:aa:aa:aa:aa:97\)/);
});

for (const variant of ['sercomm', 'technicolor']) {
  test(`LOG_LEVEL=debug (${variant}): no password, proof, token nor session cookie, ever`, async (t) => {
    const logs = captureLogs(t, 'debug');
    const w = await world(t, { device: new FakeStation({ variant, password: PASSWORD }) });
    await createAll(w);
    w.box.down = true;
    await later(w, 1);
    await later(w, 1);
    w.box.down = false;
    w.box.expire();
    await later(w, 1);
    await w.fake.action('test_connection', {});
    await w.fake.sceneAction('read_box', {});
    w.box.password = 'changed';
    w.box.expire();
    await w.fake.action('test_connection', {});
    const text = logs.texts().join('\n');
    assert.match(text, /\[DEBUG\].*again/);
    assert.ok(!text.includes(PASSWORD), 'never the password');
    assert.ok(!text.includes(sercommHash(PASSWORD, 'a1b2c3d4e5f60718')), 'never a proof');
    assert.ok(w.box.logins >= 2);
    assert.ok(!/csrf\d|tok\d/.test(text), 'never a token');
    assert.ok(!/sess\d|PHPSESSID|session_id=/.test(text), 'never the session cookie');
  });
}
