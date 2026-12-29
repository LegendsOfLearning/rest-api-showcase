import assert from 'node:assert/strict';
import { getEventListeners, once } from 'node:events';
import test from 'node:test';
import { connectPlayer } from '../public/partner-sdk/v1/index.mjs';

const playerOrigin = 'https://player.legendsoflearning.com';
const v1 = { channel: 'legends.player', version: 1 };
const available = { ...v1, type: 'available' };
const state = {
  ...v1, type: 'state', sessionId: 'example', sequence: 1, phase: 'game', status: 'active',
  activeMs: 14000, gameplayMs: 3000, progress: { current: 2, maximum: 8 },
  gameCompleted: false, activityCompleted: false,
};

function fixture(t) {
  const host = new EventTarget();
  const iframe = new EventTarget();
  iframe.ownerDocument = Object.assign(new EventTarget(), { defaultView: host, hidden: false });
  const subscriptions = [];
  iframe.contentWindow = {
    postMessage(data, origin, ports) {
      subscriptions.push({ data, origin, port: ports[0] });
    },
  };
  const notify = (data, origin = playerOrigin, source = iframe.contentWindow) =>
    host.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }));
  const states = [];
  const observed = new EventTarget();
  const errors = [];
  const options = {
    playerOrigin,
    onState(s) {
      states.push(s);
      observed.dispatchEvent(new Event(s.sessionId));
    },
    onError: e => errors.push(e),
  };
  const connect = () => {
    const disconnect = connectPlayer(iframe, options);
    t.after(disconnect);
    return disconnect;
  };
  t.after(() => subscriptions.forEach(({ port }) => port.close()));
  return { observed, iframe, host, subscriptions, options, notify, connect, states, errors };
}

test('rejects invalid configuration before opening a channel', t => {
  const { iframe, options, subscriptions } = fixture(t);
  for (const origin of ['*', 'null', 'http://example.com', playerOrigin + '/', playerOrigin + '/play', 'https://u@example.com']) {
    assert.throws(() => connectPlayer(iframe, { ...options, playerOrigin: origin }), TypeError);
  }
  assert.throws(() => connectPlayer(iframe, { ...options, onState: null }), TypeError);
  assert.equal(subscriptions.length, 0);
});

test('subscribes only to the designated iframe and accepts state only on its port', { timeout: 3000 }, async t => {
  const { notify, subscriptions, connect, states, observed } = fixture(t);
  connect();
  notify(available, 'https://example.com');
  notify(available, playerOrigin, {});
  notify({ ...available, version: 2 });
  notify({ ...available, extra: true });
  notify(state);
  assert.equal(subscriptions.length, 1);
  const { data, origin, port } = subscriptions[0];
  assert.deepEqual(data, { ...v1, type: 'subscribe' });
  assert.equal(origin, playerOrigin);
  assert.deepEqual(states, []);
  port.postMessage(state);
  await once(observed, 'example');
  assert.deepEqual(states, [state]);
});

test('drops malformed, duplicate, out-of-order and regressing snapshots', { timeout: 3000 }, async t => {
  const { subscriptions, connect, states, observed } = fixture(t);
  connect();
  const { port } = subscriptions[0];
  const send = changes => port.postMessage({ ...state, ...changes });
  port.postMessage(null);
  for (const invalid of [
    { version: 2 }, { channel: 'other' }, { type: 'legacy' }, { sessionId: '' },
    { sequence: 0 }, { sequence: 1.2 }, { progress: { current: 4, maximum: 2 } },
    { progress: { current: 0, maximum: 0 } }, { progress: 'wrong' }, { activeMs: NaN },
    { gameplayMs: -1 }, { gameplayMs: 20000 }, { phase: 'bogus' }, { status: 'playing' },
    { gameCompleted: 1 }, { activityCompleted: undefined }, { extra: 'unknown' },
  ]) send(invalid);
  send({ sequence: 2 });
  send({ sequence: 2 });
  send({ sequence: 1 });
  send({ sequence: 3, activeMs: 13000 });
  send({ sequence: 4, gameplayMs: 2000 });
  send({ sequence: 6, status: 'hidden', progress: null });
  send({ sessionId: 'next', activeMs: 0, gameplayMs: 0 });
  await once(observed, 'next');
  assert.deepEqual(states.map(s => s.sequence), [2, 6, 1]);
});

test('reconnects on availability and load, closes old ports and tears down listeners', { timeout: 3000 }, async t => {
  const { iframe, host, notify, subscriptions, connect, states, observed } = fixture(t);
  const disconnect = connect();
  // Node 22 does not keep the loop alive for a MessagePort close listener.
  // Reference each peer while waiting for its asynchronous close event.
  subscriptions[0].port.ref();
  const closed = once(subscriptions[0].port, 'close');
  notify(available);
  await closed;
  iframe.dispatchEvent(new Event('load'));
  assert.equal(subscriptions.length, 3);
  subscriptions[2].port.postMessage(state);
  await once(observed, 'example');
  assert.equal(states.length, 1);
  subscriptions[2].port.ref();
  const lastClosed = once(subscriptions[2].port, 'close');
  disconnect();
  disconnect();
  await lastClosed;
  notify(available);
  iframe.dispatchEvent(new Event('load'));
  assert.equal(getEventListeners(host, 'message').length, 0);
  assert.equal(getEventListeners(iframe, 'load').length, 0);
  assert.equal(subscriptions.length, 3);
});

test('initial timeout reports unavailable, allows a late state and clears timers on cleanup', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, errors, notify, states, subscriptions, observed } = fixture(t);
  const disconnect = connect();
  t.mock.timers.tick(14999);
  assert.deepEqual(errors, []);
  t.mock.timers.tick(1);
  assert.match(errors[0].message, /15 seconds/);
  subscriptions[0].port.postMessage(state);
  await once(observed, 'example');
  assert.equal(states.length, 1);
  notify(available);
  disconnect();
  t.mock.timers.tick(20000);
  assert.equal(errors.length, 1);
});

test('warns once per stale period and recovers on a new state', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, errors, subscriptions, observed, iframe } = fixture(t);
  const disconnect = connect();
  const { port } = subscriptions[0];
  port.postMessage(state);
  await once(observed, 'example');
  t.mock.timers.tick(34999);
  assert.equal(errors.length, 0);
  t.mock.timers.tick(1);
  assert.match(errors[0].message, /35 seconds/);
  t.mock.timers.tick(80000);
  assert.equal(errors.length, 1);
  port.postMessage({ ...state, sequence: 2 });
  await once(observed, 'example');
  t.mock.timers.tick(35000);
  assert.equal(errors.length, 2);
  port.postMessage({ ...state, sequence: 3 });
  await once(observed, 'example');
  disconnect();
  t.mock.timers.tick(35000);
  assert.equal(errors.length, 2);
  assert.equal(getEventListeners(iframe.ownerDocument, 'visibilitychange').length, 0);
});

test('suppresses stale warnings in hidden pages and after activity completion', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, iframe, errors, subscriptions, observed } = fixture(t);
  const visibility = hidden => {
    iframe.ownerDocument.hidden = hidden;
    iframe.ownerDocument.dispatchEvent(new Event('visibilitychange'));
  };
  connect();
  const { port } = subscriptions[0];
  port.postMessage({ ...state, gameCompleted: true, phase: 'post-assessment' });
  await once(observed, 'example');
  t.mock.timers.tick(34000);
  visibility(true);
  t.mock.timers.tick(80000);
  visibility(false);
  t.mock.timers.tick(34999);
  assert.equal(errors.length, 0);
  t.mock.timers.tick(1);
  assert.equal(errors.length, 1);
  port.postMessage({ ...state, sequence: 2, gameCompleted: true, activityCompleted: true });
  await once(observed, 'example');
  t.mock.timers.tick(80000);
  assert.equal(errors.length, 1);
});

test('reconnect preserves last sequence and credited time, a new session can restart both', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, errors, states, subscriptions, notify, observed } = fixture(t);
  connect();
  subscriptions[0].port.postMessage({ ...state, sequence: 5 });
  await once(observed, 'example');
  notify(available);
  const { port } = subscriptions[1];
  port.postMessage(state);
  port.postMessage({ ...state, sequence: 6, gameplayMs: 0 });
  port.postMessage({ ...state, sequence: 7, activityCompleted: true });
  await once(observed, 'example');
  assert.deepEqual(states.map(s => s.sequence), [5, 7]);
  t.mock.timers.tick(35000);
  assert.equal(errors.length, 0);
  port.postMessage({ ...state, sessionId: 'restart', activeMs: 0, gameplayMs: 0 });
  await once(observed, 'restart');
  assert.deepEqual(states.map(s => s.sequence), [5, 7, 1]);
  t.mock.timers.tick(35000);
  assert.equal(errors.length, 1);
});
