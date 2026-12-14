// -----------------------------------------------------------------------------
// The reading timer of the container. Gladys never polls a device published
// with should_poll: false (and does not reliably poll external devices,
// GladysAssistant/Gladys#3198): the box must be read by the hub's own timer,
// with no onPoll at all.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseConfig, createAll, createClock, createWorld, ids } from './helpers/world.js';

const settle = async () => {
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const readings = (box) => box.calls.filter((c) => c.path === '/data/user_data.json').length;

test('the internal timer reads the box without any onPoll from Gladys', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = createClock();
  const w = await createWorld({ clock, timers: true, config: baseConfig({ poll_interval: '30' }) });
  t.after(() => w.app.stop());
  const polled = t.mock.method(w.hub, 'pollDevice');
  await createAll(w);
  for (const device of w.fake.discoveredDevices) {
    assert.equal(device.should_poll, false, 'Gladys is not asked to poll');
  }
  const before = readings(w.box);
  const uptime = ids(w.gladys).box().feature('uptime');
  for (const hours of [100, 110, 120]) {
    w.box.setUptimeSeconds(hours * 3600);
    clock.advance(30_000);
    t.mock.timers.tick(30_000);
    await settle();
    assert.equal(w.fake.lastState(uptime), hours);
  }
  assert.equal(readings(w.box) - before, 3, 'one reading per interval');
  assert.equal(polled.mock.callCount(), 0, 'no onPoll involved');
});

test('onPoll stays a harmless fallback: one shared reading', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  const before = readings(w.box);
  const [box] = w.fake.discoveredDevices;
  const acks = await Promise.all([w.fake.poll(box), w.fake.poll(box)]);
  assert.ok(acks.every((ack) => ack.success));
  assert.equal(readings(w.box) - before, 1);
});

test('the timer stops with the integration', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = await createWorld({ timers: true });
  await w.app.stop();
  const before = w.box.calls.length;
  t.mock.timers.tick(10 * 60_000);
  await settle();
  assert.equal(w.box.calls.length, before);
});
