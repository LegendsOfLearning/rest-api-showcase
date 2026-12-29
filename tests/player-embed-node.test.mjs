import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createPartnerClient, PartnerApiError, verifySessionWebhook } from '../public/partner-api-node/v1/index.mjs';

const staging = 'https://api.smartlittlecookies.com/api/v3';
const options = { environment: 'staging', clientId: 'fixture', clientSecret: 'test & + only' };
const token = { token_type: 'bearer', access_token: 'test-access', expires_in: 120 };
const app = { id: 4 };
const join = { join_url: 'https://app.smartlittlecookies.com/v3/join/fixture' };

function mockApi(t, ...responses) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init });
    const item = responses.shift();
    if (item instanceof Error) throw item;
    return item instanceof Response ? item : Response.json(item);
  });
  return calls;
}

test('OAuth shares an in-flight request, reuses the token and renews before expiry', async t => {
  let now = 1_000;
  t.mock.method(Date, 'now', () => now);
  const calls = mockApi(t, token, app, app, app, { ...token, access_token: 'renewed' }, app);
  const api = createPartnerClient(options);
  assert.deepEqual(await Promise.all([api.getApplication(), api.getApplication()]), [app, app]);
  now += 60_000;
  await api.getApplication();
  now += 50_000;
  await api.getApplication();
  assert.deepEqual(calls.map(c => c.url.slice(staging.length)), [
    '/oauth2/token', '/applications/me', '/applications/me', '/applications/me', '/oauth2/token', '/applications/me',
  ]);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(calls[0].body), {
    grant_type: 'client_credentials', client_id: options.clientId, client_secret: options.clientSecret,
  });
  assert.equal(calls[1].headers.Authorization, 'Bearer test-access');
  assert.equal(calls[5].headers.Authorization, 'Bearer renewed');
  assert.ok(calls.every(c => c.url.startsWith(staging) && c.redirect === 'error' &&
    c.cache === 'no-store' && c.signal instanceof AbortSignal));
});

test('web join and player reporting use the existing v3 contract', async t => {
  const report = { players: { entries: [] }, by_player: [] };
  const calls = mockApi(t, token, join, report);
  const api = createPartnerClient(options);
  assert.deepEqual(await api.createJoin(42, 'fixture-student'), join);
  assert.deepEqual(await api.getAssignmentReport(42, { page: 3, pageSize: 8 }), report);
  assert.equal(calls[1].url, staging + '/assignments/42/joins');
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].body), { application_user_id: 'fixture-student', target: 'web' });
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[2].url, staging + '/assignments/42?view=player&include=activities,players&page=3&page_size=8');
});

test('the client rejects invalid arguments before any network call and bounds joins to the environment', async t => {
  const calls = mockApi(t, token, join);
  assert.throws(() => createPartnerClient({ ...options, environment: 'test' }), TypeError);
  assert.throws(() => createPartnerClient({ ...options, clientSecret: '' }), TypeError);
  const api = createPartnerClient({ ...options, environment: 'production' });
  await assert.rejects(api.createJoin('1/joins', 'student'), TypeError);
  await assert.rejects(api.createJoin(42, ''), TypeError);
  await assert.rejects(api.getAssignmentReport(42, { page: 0 }), TypeError);
  assert.equal(calls.length, 0);
  await assert.rejects(api.createJoin(42, 'student'), PartnerApiError);
  assert.equal(calls[0].url, 'https://api.legendsoflearning.com/api/v3/oauth2/token');
});

test('a rejected join is never replayed, 401 clears credentials for the next call', async t => {
  const calls = mockApi(t, token, new Response(options.clientSecret, { status: 401 }), token, app);
  const api = createPartnerClient(options);
  await assert.rejects(api.createJoin(42, 'student'), error => error instanceof PartnerApiError &&
    error.status === 401 && error.message === 'Partner API returned HTTP 401.');
  assert.equal(calls.length, 2);
  await api.getApplication();
  assert.equal(calls[2].url, staging + '/oauth2/token');
  assert.equal(calls.length, 4);
});

test('invalid token metadata and transport failures are sanitized and do not poison the next call', async t => {
  const calls = mockApi(t, { ...token, expires_in: 0 }, new Error(options.clientSecret),
    new Response(token.access_token), token, app);
  const api = createPartnerClient(options);
  for (let n = 0; n < 3; n++) {
    await assert.rejects(api.getApplication(), error => error instanceof PartnerApiError &&
      error.status === undefined && error.cause === undefined &&
      error.message === 'Partner API request failed or returned invalid data.');
  }
  assert.deepEqual(await api.getApplication(), app);
  assert.equal(calls.length, 5);
});

const session = {
  session_id: '9ee5a006-7721-4cb0-8df9-3968f793b76c', application_user_id: 'learner + &?é',
  activity_id: 5, sequence: 4, phase: 'game', status: 'active',
  active_ms: 64000, gameplay_ms: 31000, progress: { current: 2, maximum: 8 },
  game_completed: false, activity_completed: false,
  last_seen_at: '2026-12-28T09:15:25Z', stale: false,
};
const sessions = { entries: [session], page: 1, page_size: 20, total_entries: 1, total_pages: 1 };

test('assignment sessions filter the learner safely and preserve cumulative counters across stale reads', async t => {
  const stale = { ...sessions, entries: [{ ...session, stale: true, status: 'unknown' }] };
  const calls = mockApi(t, token, sessions, stale);
  const api = createPartnerClient(options);
  const filter = { applicationUserId: session.application_user_id };
  assert.deepEqual(await api.getAssignmentSessions(42, filter), sessions);
  assert.deepEqual(await api.getAssignmentSessions(42, filter), stale);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, staging + '/assignments/42/sessions?application_user_id=learner+%2B+%26%3F%C3%A9&page=1&page_size=20');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].body, undefined);
  assert.equal(calls[1].headers.Authorization, 'Bearer test-access');
});

test('an unfiltered read can return multiple learners, assessment phases and an empty next page', async t => {
  const rows = [
    { ...session, phase: 'pre-assessment', progress: null, gameplay_ms: 0 },
    { ...session, session_id: 'b00ee6c6-a157-43d0-8760-cb403655a710', application_user_id: 'another',
      phase: 'post-assessment', game_completed: true, activity_completed: false, status: 'paused' },
  ];
  const first = { ...sessions, entries: rows, page_size: 2, total_entries: 2 };
  const next = { ...first, entries: [], page: 2 };
  const calls = mockApi(t, token, first, next);
  const api = createPartnerClient(options);
  assert.deepEqual(await api.getAssignmentSessions(42, { pageSize: 2 }), first);
  assert.deepEqual(await api.getAssignmentSessions(42, { pageSize: 2, page: 2 }), next);
  assert.equal(calls[2].url, staging + '/assignments/42/sessions?page=2&page_size=2');
});

test('invalid session filters and page limits fail before requesting a token', async t => {
  const calls = mockApi(t);
  const api = createPartnerClient(options);
  for (const filter of ['learner', { application_user_id: 'learner' }, { applicationUserId: undefined },
    { applicationUserId: ' ' }, { applicationUserId: null },
    { applicationUserId: 'é'.repeat(256) }, { pageSize: 0 }, { pageSize: 101 }, { page: 2147483648 }]) {
    await assert.rejects(api.getAssignmentSessions(42, filter), TypeError);
  }
  await assert.rejects(api.getAssignmentSessions('42/joins'), TypeError);
  await assert.rejects(api.getAssignmentSessions(2147483648), TypeError);
  assert.equal(calls.length, 0);
});

test('no learner records escape through a bad filter, malformed response or permission error', async t => {
  const wrongUser = { ...sessions, entries: [{ ...session, application_user_id: 'another' }] };
  const badClock = { ...sessions, entries: [{ ...session, gameplay_ms: 64001 }] };
  const badStatus = { ...sessions, entries: [{ ...session, stale: true, status: 'active' }] };
  const sensitive = session.application_user_id;
  const calls = mockApi(t, token, wrongUser, badClock, badStatus, {}, new Response(sensitive, { status: 403 }));
  const api = createPartnerClient(options);
  for (const status of [undefined, undefined, undefined, undefined, 403]) {
    await assert.rejects(api.getAssignmentSessions(42, { applicationUserId: sensitive }),
      error => error instanceof PartnerApiError && error.status === status &&
        !error.message.includes(sensitive) && !error.message.includes('http:') && !error.message.includes('https:'));
  }
  assert.equal(calls.length, 6);
});

const webhook = {
  id: '508a93cd-7fa4-47e4-9752-107b02065f12', version: 1, type: 'session.started',
  assignment_id: 42, created_at: '2026-12-28T09:15:26.123456Z', session,
};
const secret = 'mock-signing-key-only-for-test-data';
const timestamp = 1798572000;
function signed(body, at = timestamp, key = secret) {
  const digest = createHmac('sha256', key).update(String(at) + '.').update(body).digest('hex');
  return { 'X-Legends-Timestamp': String(at), 'X-Legends-Signature': 'v1=' + digest };
}

test('verifies each event using exact bytes and Node or Web headers, leaving deduplication to the receiver', t => {
  t.mock.method(Date, 'now', () => timestamp * 1000);
  for (const type of ['session.started', 'game.completed', 'activity.completed']) {
    const event = { ...webhook, type, session: { ...session, game_completed: type !== 'session.started',
      activity_completed: type === 'activity.completed' } };
    const body = JSON.stringify(event, null, 2);
    const headers = signed(body, timestamp - 300);
    assert.deepEqual(verifySessionWebhook(Buffer.from(body), headers, secret), event);
    assert.deepEqual(verifySessionWebhook(body, new Headers(headers), secret), event);
    assert.deepEqual(verifySessionWebhook(new TextEncoder().encode(body), signed(body, timestamp + 300), secret), event);
  }
});

test('rejects expired, ambiguous, modified and malformed deliveries without returning private content', t => {
  t.mock.method(Date, 'now', () => timestamp * 1000);
  const body = JSON.stringify(webhook);
  const headers = signed(body);
  function rejected(raw, metadata, key = secret) {
    assert.throws(() => verifySessionWebhook(raw, metadata, key),
      error => error.message === 'Invalid session webhook.' && error.cause === undefined);
  }
  rejected(body, signed(body, timestamp - 301));
  rejected(body, signed(body, timestamp + 301));
  rejected(body + ' ', headers);
  rejected(body, signed(body, timestamp, secret + 'wrong'));
  rejected(body, signed(body, timestamp, 'short'), 'short');
  rejected(body, {});
  rejected(body, { ...headers, 'x-legends-timestamp': String(timestamp) });
  rejected(body, { ...headers, 'X-Legends-Signature': 'v1=abc' });
  rejected(body, { ...headers, 'X-Legends-Timestamp': [String(timestamp)] });
  rejected(webhook, headers);
  rejected('invalid JSON', signed('invalid JSON'));
  for (const change of [{ id: 'invalid' }, { type: 'other' }, { version: 2 }, { assignment_id: null },
    { created_at: 'invalid' }, { session: { ...session, gameplay_ms: -1 } }]) {
    const raw = JSON.stringify({ ...webhook, ...change });
    rejected(raw, signed(raw));
  }
});
