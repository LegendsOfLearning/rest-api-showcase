import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { demoApi } from '@/lib/demo/client';
import { newSession, readSession, signSession, type DemoSession } from '@/lib/demo/session';
import type { SessionsLaunch, SessionsRead, SessionsReport, SessionsVerification } from '@/lib/demo/session-types';
import {
  createPartnerClient, verifySessionWebhook, type AssignmentSession, type PartnerClient,
} from '../../../../../public/partner-api-node/v1/index.mjs';

export const runtime = 'nodejs';
const cookie = '__Host-sessions-demo';
const activity = { type: 'mini_game', content_id: 4319, standard_id: 1793 };
const requests = new Map<string, { count: number; until: number }>();
let client: PartnerClient | undefined;

function allowed(request: NextRequest) {
  const key = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local';
  const now = Date.now();
  for (const [k, v] of requests) if (v.until <= now) requests.delete(k);
  if (requests.size >= 1000 && !requests.has(key)) return false;
  const entry = requests.get(key) ?? { count: 0, until: now + 60000 };
  requests.set(key, entry);
  // Allow a ten-second polling cadence plus launches and verification.
  return ++entry.count <= 20;
}

function reply(body: SessionsLaunch | SessionsRead | SessionsReport | SessionsVerification | { message: string },
  status = 200, session?: DemoSession) {
  const response = NextResponse.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });
  if (session) response.cookies.set(cookie, signSession(session, 'sessions'), {
    httpOnly: true, secure: true, sameSite: 'strict', path: '/',
    maxAge: Math.max(0, Math.floor((session.expires - Date.now()) / 1000)),
  });
  return response;
}

async function launch(api: PartnerClient, session: DemoSession, student: string) {
  if (!session.assignment) {
    const [assignments, learners] = await Promise.all([
      demoApi('/assignments?page=1&page_size=1'),
      demoApi('/users?role=student&page=200&page_size=1'),
    ]);
    const count = assignments.total_entries;
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(learners)) {
      throw new Error('Invalid capacity check');
    }
    if (count >= 500 || learners.length > 0) {
      return reply({ message: 'The demo has reached capacity. Please contact the Legends API team.' }, 429);
    }
    const teacher = `sessions-demo-${session.id}-teacher`;
    await demoApi('/users', { application_user_id: teacher, role: 'teacher', first_name: 'Demo', last_name: 'Teacher' });
    await demoApi('/users', { application_user_id: student, role: 'student', first_name: 'Demo', last_name: 'Learner' });
    const created = await demoApi('/assignments', {
      application_user_id: teacher, target_application_user_id: student,
      name: 'Decimal Odyssey demo', activities: [activity],
      start_date: new Date(session.expires - 3600000).toISOString().slice(0, 10),
      end_date: new Date(session.expires).toISOString().slice(0, 10),
    }, `sessions-demo-${session.id}`);
    const id = created.assignment_id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new Error('Invalid assignment');
    session.assignment = id;
  }
  const { join_url } = await api.createJoin(session.assignment, student);
  return reply({ assignmentId: session.assignment, joinUrl: join_url }, 200, session);
}

async function recentSessions(api: PartnerClient, assignmentId: number, applicationUserId: string) {
  // The API pages by creation order. An older tab can report more recently.
  const entries: AssignmentSession[] = [];
  let page = 1;
  for (;;) {
    const data = await api.getAssignmentSessions(assignmentId, { applicationUserId, page, pageSize: 100 });
    if (data.total_pages > 12) throw new Error('Too many demo sessions');
    for (const row of data.entries) {
      if (row.application_user_id !== applicationUserId) throw new Error('Invalid learner');
      const { session_id, application_user_id, activity_id, sequence, phase, status, active_ms,
        gameplay_ms, progress, game_completed, activity_completed, last_seen_at, stale } = row;
      entries.push({ session_id, application_user_id, activity_id, sequence, phase, status, active_ms,
        gameplay_ms, progress: progress && { current: progress.current, maximum: progress.maximum },
        game_completed, activity_completed, last_seen_at, stale });
    }
    if (page >= data.total_pages) break;
    page++;
  }
  return entries.reverse().sort((a, b) => Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at)).slice(0, 100);
}

async function recordedTime(api: PartnerClient, assignmentId: number, student: string) {
  const { players } = await api.getAssignmentReport(assignmentId);
  const learner = players.entries.find(row => row.id === student);
  const seconds = learner?.activities.find(row => row.type === 'mini_game')?.reported_playtime_sec;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

// Local demonstration only. No public webhook receiver, remote send or reusable secret.
function verify(assignmentId: number, session: AssignmentSession) {
  const type = session.activity_completed ? 'activity.completed' :
    session.game_completed ? 'game.completed' : 'session.started';
  const raw = JSON.stringify({
    id: randomUUID(), type, version: 1, created_at: new Date().toISOString(),
    assignment_id: assignmentId, session, synthetic: true,
  });
  const key = randomBytes(32).toString('hex');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', key).update(timestamp + '.').update(raw).digest('hex');
  const event = verifySessionWebhook(raw, {
    'x-legends-timestamp': timestamp, 'x-legends-signature': 'v1=' + signature,
  }, key);
  return reply({ event: { ...event, synthetic: true }, verified: true });
}

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return reply({ message: 'Open the demo on this site to continue.' }, 403);
  }
  if (!allowed(request)) return reply({ message: 'Please wait a minute before trying again.' }, 429);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply({ message: 'Send a JSON request.' }, 415);
  }
  if (Number(request.headers.get('content-length')) > 256) return reply({ message: 'Request too large.' }, 413);
  const action = await request.text().then(text => {
    const data = text.length <= 256 ? JSON.parse(text) : null;
    return data && Object.keys(data).length === 1 ? data.action : undefined;
  }).catch(() => undefined);
  if (!['launch', 'read', 'report', 'verify'].includes(action)) return reply({ message: 'Choose a demo step.' }, 400);

  const { FLUENCY_DEMO_CLIENT_ID: clientId, FLUENCY_DEMO_CLIENT_SECRET: clientSecret,
    FLUENCY_DEMO_APPLICATION_ID: expected, FLUENCY_DEMO_SESSION_SECRET: signingKey } = process.env;
  if (!clientId || !clientSecret || !expected || !signingKey || signingKey.length < 32) {
    return reply({ message: 'The game demo is unavailable.' }, 503);
  }

  const prior = readSession(request.cookies.get(cookie)?.value, 'sessions');
  if (action !== 'launch' && !prior?.assignment) return reply({ message: 'Launch the game first.' }, 409);
  const session = prior ?? newSession();
  const student = `sessions-demo-${session.id}-student`;
  try {
    if (!client) {
      const candidate = createPartnerClient({ environment: 'production', clientId, clientSecret });
      if (String((await candidate.getApplication()).id) !== expected) throw new Error('Unexpected application');
      client = candidate;
    }
    if (action === 'launch') return await launch(client, session, student);
    const assignmentId = session.assignment;
    if (!assignmentId) return reply({ message: 'Launch the game first.' }, 409);
    if (action === 'report') {
      return reply({ assignmentId, reportedPlaytimeSec: await recordedTime(client, assignmentId, student) });
    }
    const entries = await recentSessions(client, assignmentId, student);
    if (action === 'verify') {
      return entries.length ? verify(assignmentId, entries[0]) : reply({ message: 'Waiting for a game session.' }, 409);
    }
    return reply({ assignmentId, entries });
  } catch {
    // An assignment can be created before its join fails. Retain the signed
    // identity so a retry reuses the same users and idempotency key.
    return reply({ message: 'The demo could not complete this step. Please retry.' }, 502,
      action === 'launch' ? session : undefined);
  }
}
