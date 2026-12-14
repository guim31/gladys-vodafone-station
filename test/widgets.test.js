// -----------------------------------------------------------------------------
// The dashboard widgets (src/widgets.js): every content passes the SDK
// validator (vocabulary and budget of the core) in every language and state,
// every optional block can be hidden, and there is no button: one tap on a
// dashboard must not restart the box.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { shortDuration } from '../src/widgets.js';
import {
  FakeStation,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  later,
} from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, { settings = {}, language = 'en' } = {}) {
  const ack = await w.fake.widgetGet(key, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, ack.error);
  const result = ack.data.content;
  assert.deepEqual(validateWidgetContent(result), [], `${key} (${language}) is valid`);
  return result;
}

const types = (result) => result.components.map((component) => component.type);
const rows = (result) =>
  result.components.find((c) => c.type === 'status').items.map((item) => [item.label, item.value]);

test('box: devices, Internet, uptime, firmware; no button', async (t) => {
  const w = await world(t);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'box', { language })), ['value', 'status']);
  }
  const result = await content(w, 'box');
  assert.equal(result.components[0].value, 5);
  assert.deepEqual(rows(result), [
    ['Internet', 'Connected'],
    ['Box running for', '12 d 16 h'],
    ['Firmware', 'XF6_4.0.05.04'],
  ]);
  const ack = await w.fake.widgetAction('box', 'reboot', {});
  assert.equal(ack.success, false, 'no action at all: one tap must not cut the Internet');
});

test('box: every optional block can be hidden', async (t) => {
  const w = await world(t);
  const result = await content(w, 'box', {
    settings: { show_devices: false, show_details: false },
  });
  assert.deepEqual(types(result), ['status']);
  assert.deepEqual(rows(result), [['Internet', 'Connected']]);
});

test('box: a wrong password or a busy box is said, in every language', async (t) => {
  const w = await world(t, { device: new FakeStation({ password: `not-${PASSWORD}` }) });
  for (const language of LANGS) {
    const result = await content(w, 'box', { language });
    assert.deepEqual(types(result), ['text', 'status']);
  }
  assert.match((await content(w, 'box')).components[0].text, /password refused/);
  const busy = new FakeStation({ password: PASSWORD });
  busy.busy = true;
  const b = await world(t, { device: busy });
  assert.match((await content(b, 'box')).components[0].text, /someone is logged in/);
  const none = await world(t, { config: baseConfig({ password: '' }) });
  assert.deepEqual(types(await content(none, 'box')), ['text']);
  assert.deepEqual(types(await content(none, 'presence')), ['text']);
});

test('box: unreachable, waiting, not configured', async (t) => {
  const w = await world(t);
  w.box.down = true;
  await later(w, 1);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'box', { language })), ['text', 'status']);
  }
  const empty = await world(t, { config: {} });
  assert.deepEqual(types(await content(empty, 'box')), ['text']);
  assert.deepEqual(types(await content(empty, 'presence')), ['text']);
});

test('presence: present first, with the Gladys names; away after the delay; "present only"', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  assert.deepEqual(types(await content(w, 'presence')), ['text'], 'nothing followed yet');
  await createAll(w);
  await later(w, 30);
  for (const language of LANGS) {
    await content(w, 'presence', { language });
  }
  const result = await content(w, 'presence');
  assert.equal(result.components[0].value, 5);
  assert.equal(result.components[0].unit, '/ 6');
  const list = rows(result);
  assert.deepEqual(
    list.map(([, value]) => value.split(' ')[0]),
    ['Present', 'Present', 'Present', 'Present', 'Present', 'Away'],
  );
  assert.equal(list[5][0], 'laptop');
  const present = await content(w, 'presence', { settings: { show: 'present' } });
  assert.equal(present.components[1].items.length, 5);
});

test('presence: the box unreachable is said, the presence kept', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.box.down = true;
  await later(w, 30);
  const result = await content(w, 'presence');
  assert.ok(result.components.filter((c) => c.type === 'text').length <= 2);
  assert.equal(result.components[0].value, 5);
});

test('short durations in four languages', () => {
  assert.equal(shortDuration(90, 'en'), '1 min');
  assert.equal(shortDuration(3 * 3600, 'fr'), '3 h');
  assert.equal(shortDuration(2 * 86400 + 3600, 'fr'), '2 j 1 h');
  assert.equal(shortDuration(86400, 'de'), '1 T');
});
