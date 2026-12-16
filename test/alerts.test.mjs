import assert from 'node:assert/strict';
import test from 'node:test';
import { createAlerts, isNight, newsIn, readPref } from '../public/js/alerts.js';

const before = (o) => new Map(Object.entries(o));

test('only a session that just finished or just needs you makes a sound', () => {
  const list = [{ id: 'a', mood: 'done' }, { id: 'b', mood: 'ask' }, { id: 'c', mood: 'work' }, { id: 'd', mood: 'done' }, { id: 'e', mood: 'ask', tucked: true }];
  assert.deepEqual(newsIn(before({ a: 'work', b: 'work', c: 'ask', d: 'done', e: 'work' }), list).map((s) => s.id), ['a', 'b']);
});

test('nothing sounds when the app starts', () => assert.deepEqual(newsIn(new Map(), [{ id: 'a', mood: 'ask' }]), []));

test('the sound is on until it is turned off, even without storage', () => {
  assert.equal(readPref({ getItem: () => null }), true);
  assert.equal(readPref({ getItem: () => 'off' }), false);
  assert.equal(readPref({ getItem() { throw new Error('no storage'); } }), true);
});

test('the choice is kept, and nothing plays once it is off', async () => {
  const kept = {}, storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  const alerts = createAlerts({ storage, Context: class { constructor() { throw new Error('must not start the audio'); } } });
  alerts.set(false);
  await alerts.alert('done');
  assert.equal(createAlerts({ storage, Context: null }).on, false);
});

test('the night goes from 10 pm to 8 am', () => assert.deepEqual([21, 22, 3, 7, 8].map(isNight), [false, true, true, true, false]));
