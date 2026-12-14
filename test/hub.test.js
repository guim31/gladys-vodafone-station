// -----------------------------------------------------------------------------
// The behaviour of the integration, end to end against the fake Vodafone
// Station (both web interfaces) and the SDK's fake Gladys: presence with its
// departure delay, the scene events (arrival, departure, new device,
// Internet down and back), the session kept and renewed, the refused
// password and the busy box, the connection status, "Test the connection",
// the "Read" and "Restart" scene actions, each checked green (success) and
// red (ActionFailure with its French text).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeStation,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  ids,
  later,
} from './helpers/world.js';

const PHONE = 'AA:AA:AA:AA:AA:01'; // "phone", connected in both fixtures

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const boxDevice = (w) => w.fake.discoveredDevices[0];
const logins = (w) => w.box.logins + w.box.failures;

for (const variant of ['sercomm', 'technicolor']) {
  test(`${variant}: presence, present at once, away only after the departure delay`, async (t) => {
    const w = await world(t, {
      deviceOptions: { variant },
      config: baseConfig({ away_delay: 3 }),
    });
    await createAll(w);
    const presence = ids(w.gladys).client(PHONE).feature('presence');
    assert.equal(w.fake.lastState(presence), 1);
    w.box.setActive(PHONE, false);
    await later(w, 2);
    assert.equal(w.fake.lastState(presence), 1, 'still present within the delay');
    await later(w, 2);
    assert.equal(w.fake.lastState(presence), 0);
    w.box.setActive(PHONE, true);
    await later(w, 1);
    assert.equal(w.fake.lastState(presence), 1);
    assert.deepEqual(
      w.fake.sceneEvents.map((event) => [event.key, event.data.mac]),
      [
        ['device_left', 'aa:aa:aa:aa:aa:01'],
        ['device_arrived', 'aa:aa:aa:aa:aa:01'],
      ],
    );
    assert.equal(w.fake.sceneEvents[0].data.name, 'phone');
    assert.equal(w.fake.sceneEvents[0].data.ip, '192.0.2.21');
  });

  test(`${variant}: Internet down and restored, one event each, with the outage length`, async (t) => {
    const w = await world(t, { deviceOptions: { variant } });
    await createAll(w);
    const internet = ids(w.gladys).box().feature('internet');
    assert.equal(w.fake.lastState(internet), 1);
    w.box.setInternet(false);
    await later(w, 1);
    assert.equal(w.fake.lastState(internet), 0);
    await later(w, 4);
    w.box.setInternet(true);
    await later(w, 1);
    assert.equal(w.fake.lastState(internet), 1);
    assert.deepEqual(
      w.fake.sceneEvents.map((event) => [event.key, event.data]),
      [
        ['internet_down', {}],
        ['internet_up', { down_minutes: 5 }],
      ],
    );
  });

  test(`${variant}: "Restart": green, the box back, nobody leaves, nothing is new`, async (t) => {
    const w = await world(t, {
      deviceOptions: { variant },
      config: baseConfig({ away_delay: 1 }),
    });
    await createAll(w);
    const presence = ids(w.gladys).client(PHONE).feature('presence');
    const ack = await w.fake.sceneAction('restart_box', {});
    assert.equal(ack.success, true, JSON.stringify(ack.error));
    assert.equal(w.box.restarts, 1);
    await later(w, 3);
    assert.equal(w.fake.connectionStatus.connected, false, 'restarting');
    assert.equal(w.fake.lastState(presence), 1, 'nobody leaves while the box is down');
    w.box.restartUp();
    w.box.setActive(PHONE, false); // the list fills up again after a restart
    await later(w, 1);
    w.box.setActive(PHONE, true);
    await later(w, 1);
    assert.equal(w.fake.connectionStatus.connected, true);
    assert.equal(w.fake.lastState(presence), 1);
    assert.deepEqual(w.fake.sceneEvents, []);
  });
}

test('a device never listed before fires "new device", once; the first list fires none', async (t) => {
  const w = await world(t);
  assert.deepEqual(w.fake.sceneEvents, []);
  w.box.setActive('AA:AA:AA:AA:AA:99', true, { name: 'visitor', ip: '192.0.2.99' });
  await later(w, 1);
  await later(w, 1);
  assert.deepEqual(
    w.fake.sceneEvents.map((event) => [event.key, event.data]),
    [['new_device', { name: 'visitor', mac: 'aa:aa:aa:aa:aa:99', ip: '192.0.2.99' }]],
  );
});

test('the box back after an outage: its devices are not new, nobody leaves', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  w.box.down = true;
  await later(w, 10);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  w.box.down = false;
  w.box.expire();
  w.box.setActive('AA:AA:AA:AA:AA:98', true);
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.deepEqual(w.fake.sceneEvents, []);
});

test('the box features: Internet, uptime in hours, devices, firmware', async (t) => {
  const w = await world(t);
  await createAll(w);
  const box = ids(w.gladys).box();
  assert.equal(boxDevice(w).name, 'Vodafone Station (RHG3006)');
  assert.equal(w.fake.lastState(box.feature('internet')), 1);
  assert.equal(w.fake.lastState(box.feature('uptime')), 12 * 24 + 16);
  assert.equal(w.fake.lastState(box.feature('connected_devices')), 5);
  assert.equal(w.fake.lastState(box.feature('firmware_version')), 'XF6_4.0.05.04');
  assert.deepEqual(
    boxDevice(w).features.map((f) => f.external_id.split(':').at(-1)),
    ['internet', 'uptime', 'connected_devices', 'firmware_version'],
  );
});

test('one session kept between readings, renewed once the box ends it', async (t) => {
  const w = await world(t, { deviceOptions: { variant: 'technicolor' } });
  await later(w, 1);
  await later(w, 1);
  assert.equal(w.box.logins, 1, 'no login per reading');
  w.box.expire();
  await later(w, 1);
  assert.equal(w.box.logins, 2);
  assert.equal(w.fake.connectionStatus.connected, true);
  await w.app.stop();
  assert.equal(w.box.session, null, 'logged out on stop');
});

test('HTTPS first, then HTTP; a typed scheme is kept; a forced interface', async (t) => {
  const https = await world(t);
  assert.equal(w2scheme(https), 'https');
  const http = await world(t, { deviceOptions: { scheme: 'http' } });
  assert.equal(http.fake.connectionStatus.connected, true);
  assert.equal(w2scheme(http), 'http');
  const forced = await world(t, { config: baseConfig({ host: 'http://192.0.2.1' }) });
  assert.equal(forced.fake.connectionStatus.connected, false, 'this box serves HTTPS only');
  const wrong = await world(t, { config: baseConfig({ model: 'technicolor' }) });
  assert.match(wrong.fake.connectionStatus.message.fr, /pas d'interface web de Vodafone Station/i);
});

function w2scheme(w) {
  return w.hub.client.scheme;
}

test('a wrong password: status in red, no login storm, "Test" tries at once', async (t) => {
  const box = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  const w = await world(t, { device: box, config: baseConfig({ password: 'wrong' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /mot de passe refusé/i);
  for (let i = 0; i < 30; i += 1) {
    await later(w, 1);
  }
  assert.equal(box.failures, 1, 'retried an hour later only');
  await later(w, 31);
  assert.equal(box.failures, 2);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /refusé/);
  assert.equal(box.failures, 3, '"Test the connection" tries at once');
  await w.fake.configUpdated({ ...baseConfig(), password: PASSWORD });
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('saving another setting or Gladys reconnecting keeps the password backoff', async (t) => {
  const box = new FakeStation({ variant: 'technicolor', password: PASSWORD });
  const w = await world(t, { device: box, config: baseConfig({ password: 'wrong' }) });
  assert.equal(box.failures, 1);
  await w.fake.configUpdated(baseConfig({ password: 'wrong', language: 'fr' }));
  await w.hub.resync(w.hub.config);
  assert.equal(box.failures, 1);
});

test('someone logged in to the web interface: said, retried a few minutes later', async (t) => {
  const box = new FakeStation({ password: PASSWORD });
  box.busy = true;
  const w = await world(t, { device: box });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /quelqu'un est connecté/i);
  const before = box.calls.length;
  await later(w, 2);
  assert.equal(box.calls.length, before, 'never logs the other user out, waits');
  box.busy = false;
  await later(w, 4);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('without password: said in the status, nothing sent to the box', async (t) => {
  const w = await world(t, { config: baseConfig({ password: '' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /Saisissez le mot de passe/);
  assert.equal(w.box.calls.length, 0);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
});

test('"Test the connection": green report, red when the box is unreachable', async (t) => {
  const w = await world(t);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(
    ack.data.message.en,
    /Connected to Vodafone Station \(RHG3006\) \(sercomm interface, firmware XF6_4\.0\.05\.04\)/,
  );
  assert.match(ack.data.message.en, /Internet: connected/);
  assert.match(ack.data.message.en, /Devices: 5 connected, 6 known/);
  w.box.down = true;
  const down = await w.fake.action('test_connection', {});
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas à cette adresse/);
});

test('"Read the Vodafone Station now": figures as outputs (green), red when unreachable', async (t) => {
  const w = await world(t);
  await createAll(w);
  const ack = await w.fake.sceneAction('read_box', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, {
    internet: true,
    connected_devices: 5,
    present_devices: 5,
  });
  w.box.down = true;
  const down = await w.fake.sceneAction('read_box', {});
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas/);
});

test('"Restart" is red when the box refuses it or does not answer', async (t) => {
  const box = new FakeStation({ password: PASSWORD });
  const w = await world(t, { device: box });
  box.down = true;
  const down = await w.fake.sceneAction('restart_box', {});
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas/);
  box.down = false;
  box.password = 'changed';
  box.expire();
  const refused = await w.fake.sceneAction('restart_box', {});
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /mot de passe refusé/);
  assert.equal(box.restarts, 0);
});

test('only reads, except the restart asked by a scene', async (t) => {
  for (const variant of ['sercomm', 'technicolor']) {
    const w = await world(t, { deviceOptions: { variant } });
    await createAll(w);
    await w.fake.action('test_connection', {});
    await w.fake.sceneAction('read_box', {});
    await later(w, 1);
    const posts = new Set(
      w.box.calls.filter((call) => call.method === 'POST').map((call) => call.path),
    );
    assert.deepEqual(
      [...posts].sort(),
      variant === 'sercomm' ? ['/data/login.json', '/data/reset.json'] : ['/api/v1/session/login'],
    );
    assert.equal(w.box.restarts, 0);
  }
});

test('an address not understood is said in the status', async (t) => {
  const w = await world(t, { config: baseConfig({ host: 'ftp://nope' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /Adresse incomprise/);
  assert.equal(w.box.calls.length, 0);
});

test('a device added later gets every state at once', async (t) => {
  const w = await world(t);
  const [box] = w.fake.discoveredDevices;
  w.fake.states.length = 0;
  await w.fake.deviceCreated(box);
  const published = new Set(w.fake.states.map((state) => state.device_feature_external_id));
  for (const f of box.features) {
    assert.ok(published.has(f.external_id), f.name);
  }
});

test('only changes are published, and a heartbeat after 6 hours', async (t) => {
  const w = await world(t);
  await createAll(w);
  const count = () => w.fake.states.length;
  const before = count();
  await later(w, 1);
  await later(w, 1);
  const internet = ids(w.gladys).box().feature('internet');
  const internetStates = () =>
    w.fake.states.filter((s) => s.device_feature_external_id === internet).length;
  const once = internetStates();
  assert.ok(count() - before <= 6, `${count() - before} states for two unchanged readings`);
  await later(w, 6 * 60);
  assert.equal(internetStates(), once + 1);
});

test('another box at the same address: same device, its readings start over', async (t) => {
  const w = await world(t, { deviceOptions: { variant: 'technicolor' } });
  const id = boxDevice(w).external_id;
  assert.equal(id, ids(w.gladys).box().device);
  w.box.status.data.serialnumber = 'TC0000000099';
  await later(w, 1);
  assert.equal(w.fake.discoveredDevices[0].external_id, id);
  assert.equal(w.hub.box.serial, 'TC0000000099');
});

test('a box restarted between two readings: nobody leaves, nothing is new', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  w.box.setUptimeSeconds(120);
  w.box.setActive(PHONE, false);
  await later(w, 2);
  w.box.setActive(PHONE, true);
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1);
  assert.deepEqual(w.fake.sceneEvents, []);
});

test('"Read" is red once the password was changed on the box', async (t) => {
  const box = new FakeStation({ password: PASSWORD });
  const w = await world(t, { device: box, timings: { authRetryMs: 60_000 } });
  await createAll(w);
  box.password = 'changed';
  box.expire();
  await later(w, 1);
  assert.ok(logins(w) >= 2);
  const ack = await w.fake.sceneAction('read_box', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /mot de passe refusé/i);
});
