import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createPartnerClient, PartnerApiError, verifySessionWebhook } from '../public/partner-api-node/v1/index.mjs';

const options = { environment: 'production', clientId: 'fixture', clientSecret: 'fixture-only' };
const token = { token_type: 'Bearer', access_token: 'fixture-token', expires_in: 10 };
const app = { id: 1 };

function client(t, respond) {
  t.mock.method(globalThis, 'fetch', (url, init) => respond(new URL(url).pathname, init));
  return createPartnerClient(options);
}

test('a failed shared exchange settles every caller and the next exchange can succeed', async t => {
  let grants = 0;
  const api = client(t, path => {
    if (!path.endsWith('/token')) return Response.json(app);
    if (++grants === 1) throw new Error('fixture transport error');
    return Response.json(token);
  });
  const failures = await Promise.allSettled([api.getApplication(), api.getAssignmentSessions(42)]);
  for (const { status, reason } of failures) {
    assert.equal(status, 'rejected');
    assert.ok(reason instanceof PartnerApiError);
    assert.equal(reason.cause, undefined);
  }
  assert.equal(grants, 1);
  assert.deepEqual(await api.getApplication(), app);
  assert.equal(grants, 2);
});

test('a grant that expired in transit or has an unrepresentable expiry is never used', async t => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  let grants = 0;
  let requests = 0;
  const api = client(t, path => {
    if (path.endsWith('/token')) {
      if (++grants === 1) now += token.expires_in * 1000;
      return Response.json(grants === 2 ? { ...token, expires_in: Number.MAX_SAFE_INTEGER } : token);
    }
    requests++;
    return Response.json(app);
  });
  await assert.rejects(api.getApplication(), PartnerApiError);
  await assert.rejects(api.getApplication(), PartnerApiError);
  assert.equal(requests, 0);
  assert.deepEqual(await api.getApplication(), app);
  assert.equal(grants, 3);
});

test('a late 401 from an earlier grant cannot invalidate a renewal with the same token', async t => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  let grants = 0;
  let finish;
  const api = client(t, path => {
    if (path.endsWith('/token')) {
      grants++;
      return Response.json(token);
    }
    if (grants === 1) return new Promise(resolve => { finish = resolve; });
    return Response.json(app);
  });
  const pending = api.getApplication();
  await setImmediate();
  now += 9_500;
  assert.deepEqual(await api.getApplication(), app);
  finish(new Response(null, { status: 401 }));
  await assert.rejects(pending, error => error instanceof PartnerApiError && error.status === 401);
  assert.deepEqual(await api.getApplication(), app);
  assert.equal(grants, 2);
});

test('a 503 reaches the caller while response cleanup is pending, without replaying the join', async t => {
  let finish;
  let joins = 0;
  const api = client(t, path => {
    if (path.endsWith('/token')) return Response.json(token);
    joins++;
    return new Response(new ReadableStream({
      cancel() { return new Promise(resolve => { finish = resolve; }); },
    }), { status: 503 });
  });
  const pending = api.createJoin(42, 'fixture').catch(error => error);
  try {
    const error = await Promise.race([pending, setImmediate()]);
    assert.ok(error instanceof PartnerApiError);
    assert.equal(error.status, 503);
    assert.equal(joins, 1);
  } finally {
    finish?.();
    await pending;
  }
});

const session = {
  session_id: '20f21809-12be-4dee-955c-266b444a66ad', application_user_id: 'example-é',
  activity_id: 22, sequence: 3, phase: 'game', status: 'active', stale: false,
  active_ms: 22000, gameplay_ms: 22000, progress: null,
  game_completed: false, activity_completed: false, last_seen_at: '2026-12-29T13:20:00.123456Z',
};

test('unsupported option containers and report filters fail before authentication', async t => {
  const api = client(t, () => assert.fail('Unexpected API request'));
  const filter = { applicationUserId: 'fixture' };
  for (const options of [new URLSearchParams(filter), new Map(Object.entries(filter))]) {
    await assert.rejects(api.getAssignmentSessions(42, options), TypeError);
    await assert.rejects(api.getAssignmentReport(42, options), TypeError);
  }
  await assert.rejects(api.getAssignmentReport(42, filter), TypeError);
  await assert.rejects(api.getAssignmentReport(42, { page_size: 1 }), TypeError);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});

test('session pagination rejects impossible totals and oversized pages, and accepts an empty list', async t => {
  const empty = { entries: [], page: 1, page_size: 1, total_entries: 0, total_pages: 0 };
  const responses = [
    { ...empty, total_entries: 1 },
    { ...empty, entries: [session, session], total_entries: 2, total_pages: 2 },
    empty,
  ];
  const api = client(t, path => Response.json(path.endsWith('/token') ? token : responses.shift()));
  const read = () => api.getAssignmentSessions(42, { pageSize: 1 });
  await assert.rejects(read(), PartnerApiError);
  await assert.rejects(read(), PartnerApiError);
  assert.deepEqual(await read(), empty);
});

test('player reports check the returned page, size, totals and player rows', async t => {
  const players = { entries: [{ id: 'fixture', activities: [] }], page_number: 2,
    page_size: 2, total_entries: 3, total_pages: 2 };
  const invalid = [{ page_number: 1 }, { page_size: 3 }, { total_pages: 1 }, { entries: [null] }];
  const responses = [...invalid.map(fields => ({ ...players, ...fields })), players];
  const api = client(t, path => Response.json(path.endsWith('/token') ? token : { players: responses.shift() }));
  const read = () => api.getAssignmentReport(42, { page: 2, pageSize: 2 });
  for (let i = 0; i < invalid.length; i++) await assert.rejects(read(), PartnerApiError);
  assert.deepEqual(await read(), { players });
});

test('completion events must match their own flags, including activities finished without a game', t => {
  const now = 1_800_000_000;
  t.mock.method(Date, 'now', () => now * 1000);
  const secret = 'fixture-only-session-webhook-secret';
  function deliver(type, changes = {}, timestamp = now) {
    const body = Buffer.from(JSON.stringify({
      id: '3977eda7-f6f2-41af-9902-a5dad2293065', assignment_id: 42,
      version: 1, created_at: session.last_seen_at, type, session: { ...session, ...changes },
    }));
    const digest = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex');
    return verifySessionWebhook(body, {
      'x-legends-timestamp': String(timestamp), 'x-legends-signature': 'v1=' + digest,
    }, secret);
  }
  assert.throws(() => deliver('game.completed'), /Invalid session webhook/);
  assert.throws(() => deliver('activity.completed', { game_completed: true }), /Invalid session webhook/);
  const finished = { activity_completed: true };
  const first = deliver('activity.completed', finished);
  assert.equal(first.session.game_completed, false);
  assert.deepEqual(deliver('activity.completed', finished, now + 60), first);
  assert.equal(deliver('session.started', finished).type, 'session.started');
});
