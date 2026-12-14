// -----------------------------------------------------------------------------
// The client of the web interface, against the fake station of each family:
// the password proofs (checked against values computed with Python's
// hmac/hashlib, the functions aiovodafone uses), the detection of the web
// interface and of the scheme, the session kept and renewed, the refused
// password, the busy box, the outage, and the restart.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sercommChallengeHash, sercommHash, technicolorHash } from '../src/vodafone/crypto.js';
import { StationClient, csrfOf } from '../src/vodafone/client.js';
import { ERROR_KINDS } from '../src/vodafone/errors.js';
import { FakeStation, createNetwork } from './helpers/fakeStation.js';

const HOST = '192.0.2.1';
const PASSWORD = 'secret-station-pw';

test('the password proofs match aiovodafone (vectors computed in Python)', () => {
  const key = 'a1b2c3d4e5f60718';
  assert.equal(
    sercommHash(PASSWORD, key),
    '599943c2868a2d7a445893645b18d2def2ff4772182de6c516b49ae418a7bbab',
  );
  assert.equal(
    sercommHash('admin', key),
    '2c9206c8fe6e742c0f8a3425157e7c2065505e71369f88da6a68f831d845ccc6',
  );
  assert.equal(
    sercommChallengeHash(PASSWORD, 'f00dcafe1234'),
    '9782fed73f5bfb7d15f2be9b2e605b83c8f81ee8a85bd8a33776ea0e4baa81fe',
  );
  assert.equal(
    technicolorHash(PASSWORD, 'Hk3sP0aV9wXq', 'WbUi7rT2mN4z'),
    '3cddcd26425f0868bb6dbc97248f8a68',
  );
});

test('the CSRF token is read from the scripts of the Sercomm login page', () => {
  assert.equal(csrfOf("<script>var csrf_token = 'TOKEN';</script>"), 'TOKEN');
  assert.equal(csrfOf('<script>var csrf_token="x1";</script>'), 'x1');
  assert.equal(csrfOf('<html></html>'), null);
});

function client(station, options = {}) {
  const network = createNetwork({ [HOST]: station });
  return new StationClient({
    host: HOST,
    username: 'admin',
    password: PASSWORD,
    request: network.request,
    now: () => 1_764_583_200_000,
    ...options,
  });
}

test('Sercomm: detected, logged in with the hashed user name, read', async () => {
  const station = new FakeStation({ password: PASSWORD });
  const c = client(station);
  const { status, devices } = await c.read();
  assert.equal(c.variant, 'sercomm');
  assert.equal(c.scheme, 'https');
  assert.deepEqual(status, {
    model: 'RHG3006',
    firmware: 'XF6_4.0.05.04',
    serial: 'm000000001',
    uptimeSeconds: ((12 * 24 + 16) * 60 + 41) * 60,
    internet: true,
  });
  assert.deepEqual(
    devices.map((d) => [d.mac, d.connected, d.link, d.name]),
    [
      ['aa:aa:aa:aa:aa:01', true, 'wifi', 'phone'],
      ['aa:aa:aa:aa:aa:02', false, 'wifi', 'laptop'],
      ['aa:aa:aa:aa:aa:03', true, 'wifi', 'tablet'],
      ['aa:aa:aa:aa:aa:05', true, 'wifi_guest', 'visitor-phone'],
      ['aa:aa:aa:aa:aa:04', true, 'ethernet', 'nas'],
      ['aa:aa:aa:aa:aa:06', true, 'ethernet', 'living-room-tv'],
    ],
  );
  assert.equal(station.logins, 1);
  // Every request carries the cache-buster and the token.
  const data = station.calls.filter((call) => call.path.startsWith('/data/overview'));
  assert.equal(data[0].query.csrf_token, station.csrf);
  assert.equal(data[0].query._, '1764583200', 'in seconds, as aiovodafone');
  // The session is kept.
  await c.read();
  assert.equal(station.logins, 1);
});

test('Sercomm: a firmware wanting the user name in clear (second try)', async () => {
  const station = new FakeStation({ password: PASSWORD, plainUser: true });
  const c = client(station);
  await c.read();
  assert.equal(station.logins, 1);
  assert.equal(station.failures, 1, 'the hashed user name was tried first');
});

test('Sercomm: the older challenge login, on HTTP', async () => {
  const station = new FakeStation({ password: PASSWORD, encryptionKey: '', scheme: 'http' });
  const c = client(station);
  const { devices } = await c.read();
  assert.equal(c.scheme, 'http');
  assert.equal(devices.length, 6);
  assert.equal(station.failures, 0);
});

test('Sercomm: an expired session is renewed once', async () => {
  const station = new FakeStation({ password: PASSWORD });
  const c = client(station);
  await c.read();
  station.expire();
  await c.read();
  assert.equal(station.logins, 2);
});

test('Sercomm: no statussupportstatus page: Internet unknown, not an error', async () => {
  const station = new FakeStation({ password: PASSWORD, withSupportPage: false });
  const { status } = await client(station).read();
  // The Internet Key field of user_data says 0.0.0.0: no Internet address known.
  assert.equal(status.internet, false);
});

test('Technicolor: detected, salt then proof, menu, read', async () => {
  const station = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  const c = client(station);
  const { status, devices } = await c.read();
  assert.equal(c.variant, 'technicolor');
  assert.deepEqual(status, {
    model: 'CGA4233VDF',
    firmware: '01.02.068.13.EURO.PC20',
    serial: 'TC0000000001',
    uptimeSeconds: 356400,
    internet: true,
  });
  assert.deepEqual(
    devices.map((d) => [d.mac, d.connected, d.link, d.name, d.ip]),
    [
      ['aa:aa:aa:aa:aa:01', true, 'wifi', 'phone', '192.0.2.21'],
      ['aa:aa:aa:aa:aa:02', false, 'wifi', 'laptop', '192.0.2.22'],
      ['aa:aa:aa:aa:aa:04', true, 'ethernet', 'nas', '192.0.2.24'],
      ['aa:aa:aa:aa:aa:07', true, 'ethernet', null, null],
    ],
  );
  station.expire();
  await c.read();
  assert.equal(station.logins, 2);
  await c.logout();
  assert.equal(station.session, null, 'logged out');
});

test('a forced model that does not answer is "not a Vodafone Station"', async () => {
  const station = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  await assert.rejects(client(station, { model: 'sercomm' }).read(), (err) => {
    assert.equal(err.kind, ERROR_KINDS.NOT_BOX);
    return true;
  });
});

for (const variant of ['sercomm', 'technicolor']) {
  test(`${variant}: wrong password, busy box, outage`, async () => {
    const station = new FakeStation({ variant, password: 'other' });
    await assert.rejects(client(station).read(), (err) => err.kind === ERROR_KINDS.AUTH);

    const busy = new FakeStation({ variant, password: PASSWORD });
    busy.busy = true;
    await assert.rejects(client(busy).read(), (err) => err.kind === ERROR_KINDS.BUSY);

    const down = new FakeStation({ variant, password: PASSWORD });
    down.down = true;
    await assert.rejects(client(down).read(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);

    await assert.rejects(
      client(new FakeStation({ variant }), { host: '192.0.2.250' }).read(),
      (err) => err.kind === ERROR_KINDS.UNREACHABLE,
    );
  });

  test(`${variant}: restart, the box dropping the connection while doing it`, async () => {
    const station = new FakeStation({ variant, password: PASSWORD });
    const c = client(station);
    await c.restart();
    assert.equal(station.restarts, 1);
    assert.equal(c.loggedIn, false, 'the session died with the box');
    station.restartUp();
    station.restartGoesDown = false;
    await c.restart();
    assert.equal(station.restarts, 2);
  });
}

test('the password, its proofs and the session never appear in an error', async () => {
  const station = new FakeStation({ password: 'other' });
  const err = await client(station)
    .read()
    .catch((error) => error);
  assert.ok(!err.message.includes(PASSWORD));
  assert.ok(!err.message.includes(sercommHash(PASSWORD, 'a1b2c3d4e5f60718')));
  assert.ok(!/csrf|sess/.test(err.message));
});

test('a filtered HTTPS port (time out) falls back to HTTP', async () => {
  const station = new FakeStation({ password: PASSWORD, scheme: 'http', httpsTimeout: true });
  const c = client(station);
  await c.read();
  assert.equal(c.scheme, 'http');
});

test('Sercomm: a session ended with an HTML page is renewed, for a reading and a restart', async () => {
  const station = new FakeStation({ password: PASSWORD, htmlWhenExpired: true });
  station.restartGoesDown = false;
  const c = client(station);
  await c.read();
  station.expire();
  await c.read();
  assert.equal(station.logins, 2);
  station.expire();
  await c.restart();
  assert.equal(station.restarts, 1, 'the restart was sent once the session renewed');
  assert.equal(station.logins, 3);
});

for (const variant of ['sercomm', 'technicolor']) {
  test(`${variant}: a restart to a box that hangs is red, never sent blind`, async () => {
    const station = new FakeStation({ variant, password: PASSWORD });
    const c = client(station);
    await c.read();
    station.hang = 1; // the session check times out
    await assert.rejects(c.restart(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
    assert.equal(station.restarts, 0);
    station.down = true;
    await assert.rejects(c.restart(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
    assert.equal(station.restarts, 0);
  });
}

test('Technicolor: our own session left open by a timeout is closed, not taken for someone else', async () => {
  const station = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  const c = client(station);
  await c.read();
  station.hang = 1;
  await assert.rejects(c.read(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
  // The box still holds our session; another login would be "busy".
  await c.read();
  assert.equal(station.logins, 1, 'the kept session still works');
  // A session ended on the box but kept by the client: logged out, then in.
  c.loggedIn = false;
  await c.read();
  assert.equal(station.logins, 2);
  const busy = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  await client(busy).read();
  await assert.rejects(client(busy).read(), (err) => err.kind === ERROR_KINDS.BUSY);
});

test('Technicolor: a token page answering an error does not stop the restart', async () => {
  const station = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  station.restartGoesDown = false;
  const c = client(station);
  await c.read();
  // init_page answers an error; SSIDEnable gives the token (aiovodafone's page).
  const handle = station.technicolor.bind(station);
  station.technicolor = (method, path, ...rest) => {
    const json = (doc) => ({ status: 200, headers: {}, body: JSON.stringify(doc) });
    if (path === '/api/v1/session/init_page') {
      station.restartToken = 'tok-ssid';
      return json({ error: 'error', message: 'MSG_NOT_HERE' });
    }
    if (path === '/api/v1/wifi/1/SSIDEnable') {
      return json({ error: 'ok', token: station.restartToken });
    }
    return handle(method, path, ...rest);
  };
  await c.restart();
  assert.equal(station.restarts, 1, 'the token of the fallback page was used');
});
