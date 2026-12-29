import test from 'node:test';
import assert from 'node:assert/strict';
import { createPartnerClient, PartnerApiError } from '../public/partner-api-node/v1/index.mjs';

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
