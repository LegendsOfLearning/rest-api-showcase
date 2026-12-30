import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as sdk from '../public/partner-api-node/v1/index.mjs';

const cookieName = '__Host-sessions-demo';
const origin = 'https://demo.example';
const env = {
  FLUENCY_DEMO_CLIENT_ID: 'fixture',
  FLUENCY_DEMO_CLIENT_SECRET: 'fixture-private',
  FLUENCY_DEMO_SESSION_SECRET: 'fixture-session-private-key-more-than-32',
  FLUENCY_DEMO_APPLICATION_ID: '42',
};

function load(file, imports = {}) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, require: name => { assert.ok(name in imports); return imports[name]; },
    Buffer, Date, URL, URLSearchParams, AbortSignal, fetch, process: { env },
  });
  return exports;
}

function row(student, overrides = {}) {
  return {
    session_id: crypto.randomUUID(), application_user_id: student, activity_id: 5,
    sequence: 1, phase: 'game', status: 'active', active_ms: 1200, gameplay_ms: 900,
    progress: null, game_completed: false, activity_completed: false,
    last_seen_at: '2026-12-29T09:00:00Z', stale: false, ...overrides,
  };
}

function fixture(t) {
  const state = {
    calls: [], verified: [], app: 42, assignments: 0, learners: [], rows: [], seconds: null, joins: 0,
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, search, searchParams } = new URL(url);
    const path = pathname.replace(/^\/api\/v3/, '');
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : null;
    state.calls.push({ path, search, body, key: options.headers?.['Idempotency-Key'] });
    switch (path) {
      case '/oauth2/token':
        return Response.json({ access_token: 'fixture-access', token_type: 'bearer', expires_in: 3600 });
      case '/applications/me':
        return Response.json({ id: state.app });
      case '/users':
        if (!body) return Response.json(state.learners);
        if (body.role === 'student') state.student = body.application_user_id;
        return Response.json({});
      case '/assignments':
        return Response.json(body ? { assignment_id: 11 } : { total_entries: state.assignments });
      case '/assignments/11/joins':
        state.joins++;
        if (state.failJoin) return Response.json({ message: 'fixture-private' }, { status: 503 });
        return Response.json({ join_url: 'https://app.legendsoflearning.com/v3/join/fixture-' + state.joins });
      case '/assignments/11/sessions': {
        const page = Number(searchParams.get('page'));
        return Response.json({
          entries: state.rows.slice((page - 1) * 100, page * 100),
          page, page_size: 100, total_entries: state.rows.length, total_pages: Math.ceil(state.rows.length / 100),
        });
      }
      case '/assignments/11':
        return Response.json({ players: {
          entries: [
            { id: 'another-student', activities: [{ type: 'mini_game', reported_playtime_sec: 999 }] },
            { id: state.student, activities: [{ type: 'mini_game', reported_playtime_sec: state.seconds }] },
          ],
          page_number: 1, page_size: 20, total_entries: 2, total_pages: 1,
        } });
      default:
        throw new Error('Unexpected request');
    }
  });
  const session = load('lib/demo/session', { 'node:crypto': crypto });
  const { POST } = load('app/api/demo/sessions/route', {
    'next/server': { NextResponse }, 'node:crypto': crypto,
    '@/lib/demo/session': session, '@/lib/demo/client': load('lib/demo/client'),
    '../../../../../public/partner-api-node/v1/index.mjs': {
      ...sdk,
      verifySessionWebhook(...args) {
        const event = sdk.verifySessionWebhook(...args);
        state.verified.push(event);
        return event;
      },
    },
  });
  async function post(action, cookie, headers = {}) {
    const request = new NextRequest(origin + '/api/demo/sessions', {
      method: 'POST', headers: { origin, 'content-type': 'application/json',
        ...(cookie && { cookie: cookieName + '=' + cookie }), ...headers },
      body: JSON.stringify(typeof action === 'string' ? { action } : action),
    });
    const response = await POST(request);
    const body = await response.json();
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.doesNotMatch(JSON.stringify(body), /fixture-(private|access|session)|another-student/);
    if (response.status >= 400) assert.deepEqual(Object.keys(body), ['message']);
    return { status: response.status, body, cookie: response.cookies.get(cookieName) };
  }
  return { post, state, session };
}

test('demo guards reject invalid requests and fluency cookies before any API call', async t => {
  const { post, state, session } = fixture(t);
  const signed = { ...session.newSession(), assignment: 11 };
  assert.equal((await post('launch', null, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await post('launch', null, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('launch', null, { 'content-length': '300' })).status, 413);
  assert.equal((await post({ action: 'launch', assignmentId: 1337 })).status, 400);
  assert.equal((await post('read', session.signSession(signed))).status, 409);
  assert.equal((await post('read', session.signSession(signed, 'sessions') + 'x')).status, 409);
  assert.equal((await post('verify')).status, 409);
  assert.equal(state.calls.length, 0);
});

test('launch creates only Decimal Odyssey for the cookie learner and reuses a failed join', async t => {
  const { post, state, session } = fixture(t);
  state.failJoin = true;
  const failed = await post('launch');
  assert.equal(failed.status, 502);
  state.failJoin = false;
  const launch = await post('launch', failed.cookie.value);
  assert.equal(launch.status, 200);
  assert.deepEqual(launch.body, { assignmentId: 11, joinUrl: 'https://app.legendsoflearning.com/v3/join/fixture-2' });
  assert.ok(launch.cookie.httpOnly && launch.cookie.secure && launch.cookie.sameSite === 'strict');
  assert.ok(launch.cookie.maxAge > 3500 && launch.cookie.maxAge <= 3600);
  assert.equal(session.readSession(launch.cookie.value), null);
  const identity = session.readSession(launch.cookie.value, 'sessions');
  assert.equal(identity.assignment, 11);
  assert.equal((await post('launch', launch.cookie.value)).body.joinUrl.endsWith('fixture-3'), true);
  const writes = state.calls.filter(call => call.body);
  assert.deepEqual(writes.map(call => call.path), ['/users', '/users', '/assignments', ...Array(3).fill('/assignments/11/joins')]);
  assert.equal(writes[2].key, 'sessions-demo-' + identity.id);
  assert.equal(writes[2].body.application_user_id, writes[0].body.application_user_id);
  assert.equal(writes[2].body.target_application_user_id, state.student);
  assert.deepEqual(writes[2].body.activities, [{ type: 'mini_game', content_id: 4319, standard_id: 1793 }]);
  assert.deepEqual(writes[3].body, { application_user_id: state.student, target: 'web' });
});

test('demo fails closed on wrong application, missing counts, or exhausted capacity', async t => {
  const { post, state } = fixture(t);
  state.app = 43;
  assert.equal((await post('launch')).status, 502);
  state.app = 42;
  state.assignments = null;
  assert.equal((await post('launch')).status, 502);
  state.assignments = 500;
  assert.equal((await post('launch')).status, 429);
  state.assignments = 499;
  state.learners.push({});
  assert.equal((await post('launch')).status, 429);
  assert.equal(state.calls.find(call => call.path === '/users').search, '?role=student&page=200&page_size=1');
  assert.ok(!state.calls.some(call => call.body));
});

test('report needs a signed assignment, filters players and preserves zero without reading sessions', async t => {
  const { post, state, session } = fixture(t);
  assert.equal((await post('report')).status, 409);
  assert.equal((await post('report', session.signSession(session.newSession(), 'sessions'))).status, 409);
  const { cookie } = await post('launch');
  state.calls.length = 0;
  for (const reportedPlaytimeSec of [null, 0, 23]) {
    state.seconds = reportedPlaytimeSec;
    assert.deepEqual((await post('report', cookie.value)).body, { assignmentId: 11, reportedPlaytimeSec });
  }
  assert.deepEqual(state.calls.map(call => call.path), Array(3).fill('/assignments/11'));
});

test('read handles ingestion delay, sorts all pages and rejects foreign sessions without fetching reports', async t => {
  const { post, state } = fixture(t);
  const { cookie } = await post('launch');
  assert.deepEqual((await post('read', cookie.value)).body, { assignmentId: 11, entries: [] });
  assert.equal((await post('verify', cookie.value)).status, 409);
  state.rows = Array.from({ length: 100 }, () => row(state.student));
  state.rows[0].last_seen_at = '2026-12-29T09:02:01Z';
  state.rows.push(row(state.student, { last_seen_at: '2026-12-29T09:02:02Z', extra: 'private' }));

  const { body } = await post('read', cookie.value);
  assert.ok(!('reportedPlaytimeSec' in body));
  assert.ok(!state.calls.some(call => call.path === '/assignments/11'));
  assert.equal(body.entries.length, 100);
  assert.equal(body.entries[0].session_id, state.rows.at(-1).session_id);
  assert.equal(body.entries[0].extra, undefined);
  assert.equal(body.entries[1].session_id, state.rows[0].session_id);
  assert.ok(state.calls.some(call => call.search === '?application_user_id=' + state.student + '&page=2&page_size=100'));
  state.rows = [row('another-student')];
  assert.equal((await post('read', cookie.value)).status, 502);
  assert.equal((await post('verify', cookie.value)).status, 502);
});

test('local webhook verification uses the current real row and never sends an event', async t => {
  const { post, state } = fixture(t);
  const { cookie } = await post('launch');
  state.calls.length = 0;
  for (const type of ['session.started', 'game.completed', 'activity.completed']) {
    state.rows = [row(state.student, { game_completed: type !== 'session.started', activity_completed: type === 'activity.completed' })];
    const { body } = await post('verify', cookie.value);
    assert.deepEqual(Object.keys(body).sort(), ['event', 'verified']);
    assert.equal(body.verified, true);
    assert.equal(body.event.synthetic, true);
    assert.deepEqual(body.event, state.verified.at(-1));
    assert.equal(body.event.type, type);
    assert.equal(body.event.assignment_id, 11);
    assert.deepEqual(body.event.session, state.rows[0]);
  }
  assert.deepEqual(state.calls.map(call => call.path), Array(3).fill('/assignments/11/sessions'));
});
