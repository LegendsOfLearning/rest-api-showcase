import assert from 'node:assert/strict';
import { getEventListeners, once } from 'node:events';
import test from 'node:test';
import { connectPlayer } from '../public/partner-sdk/v1/index.mjs';

const playerOrigin = 'https://player.legendsoflearning.com';
const snapshot = (sessionId, sequence, ms) => ({
  channel: 'legends.player', version: 1, type: 'state', sessionId, sequence,
  phase: 'game', status: 'active', activeMs: ms, gameplayMs: ms,
  progress: null, gameCompleted: false, activityCompleted: false,
});

function player(t) {
  const host = new EventTarget();
  const page = Object.assign(new EventTarget(), { defaultView: host, hidden: false });
  const ports = [];
  const target = { postMessage(data, origin, [port]) { ports.push(port); } };
  const frame = Object.assign(new EventTarget(), { ownerDocument: page, contentWindow: target });
  const states = [];
  const errors = [];
  function connect(onError = error => errors.push(error)) {
    const disconnect = connectPlayer(frame, {
      playerOrigin, onError,
      onState(state) {
        states.push(state);
        host.dispatchEvent(new Event('snapshot'));
      },
    });
    t.after(disconnect);
    return disconnect;
  }
  t.after(() => ports.forEach(port => port.close()));
  function send(...values) {
    const received = once(host, 'snapshot');
    for (const value of values) ports.at(-1).postMessage(value);
    return received;
  }
  return { host, page, frame, ports, states, errors, connect, send };
}

test('restored sessions retain independent sequence and clock baselines', { timeout: 3000 }, async t => {
  const { connect, frame, send, states } = player(t);
  connect();
  await send(snapshot('a', 5, 10_000));
  await send(snapshot('b', 1, 0));
  frame.dispatchEvent(new Event('load'));
  await send(snapshot('a', 2, 10_000), snapshot('a', 6, 9000), snapshot('a', 7, 11_000));
  await send(snapshot('c', 1, 0));
  assert.deepEqual(states.map(s => [s.sessionId, s.sequence]), [
    ['a', 5], ['b', 1], ['a', 7], ['c', 1],
  ]);
});

test('restoring a page reconnects even when the iframe receives no new load event', { timeout: 3000 }, async t => {
  const { connect, host, send, ports, states } = player(t);
  const restore = persisted => host.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  const disconnect = connect();
  await send(snapshot('a', 1, 500));
  restore(false);
  assert.equal(ports.length, 1);
  restore(true);
  assert.equal(ports.length, 2);
  await send(snapshot('a', 1, 500), snapshot('a', 2, 600));
  assert.deepEqual(states.map(s => s.sequence), [1, 2]);
  disconnect();
  restore(true);
  assert.equal(ports.length, 2);
});

test('a detached iframe neither delivers queued state nor warns about missing data', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, frame, ports, states, errors, send } = player(t);
  connect();
  await send(snapshot('a', 1, 0));
  const target = frame.contentWindow;
  frame.contentWindow = null;
  ports[0].postMessage(snapshot('a', 2, 1000));
  // The peer closes when its queued update reaches the detached receiver.
  ports[0].ref();
  await once(ports[0], 'close');
  t.mock.timers.tick(40000);
  assert.deepEqual(errors, []);
  assert.equal(states.length, 1);
  frame.contentWindow = target;
  frame.dispatchEvent(new Event('load'));
  await send(snapshot('b', 1, 0));
  assert.deepEqual(states.map(s => s.sessionId), ['a', 'b']);
});

test('setup cleans up if the subscription fails and the error callback throws', t => {
  const { host, frame, page, connect } = player(t);
  frame.contentWindow.postMessage = () => { throw new Error('Unavailable'); };
  assert.throws(() => connect(error => { throw error; }), /Could not subscribe/);
  for (const [node, name] of [[host, 'message'], [host, 'pageshow'], [frame, 'load'], [page, 'visibilitychange']]) {
    assert.equal(getEventListeners(node, name).length, 0, name);
  }
});

test('replacing a frame before first state cancels timeout for the former player', { timeout: 3000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { connect, frame, errors, send, states } = player(t);
  connect();
  frame.contentWindow = { postMessage: frame.contentWindow.postMessage };
  t.mock.timers.tick(15000);
  assert.deepEqual(errors, []);
  frame.dispatchEvent(new Event('load'));
  await send(snapshot('b', 1, 0));
  assert.equal(states.length, 1);
});
