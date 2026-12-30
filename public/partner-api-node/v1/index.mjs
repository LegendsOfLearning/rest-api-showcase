import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';

// Server-only entry point. Credentials, access tokens and refresh state are per client.
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function integer(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('Assignment ID, page and pageSize must be positive integers.');
  }
  return value;
}

const count = n => Number.isSafeInteger(n) && n >= 0;

function validOptions(options, keys) {
  return Object.prototype.toString.call(options) === '[object Object]' &&
    Object.keys(options).every(key => keys.includes(key));
}

function validPage(data, pageKey, page, pageSize) {
  return Array.isArray(data?.entries) && data.entries.length <= pageSize &&
    data[pageKey] === page && data.page_size === pageSize &&
    count(data.total_entries) && data.total_pages === Math.ceil(data.total_entries / pageSize);
}

const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const utcDate = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(value) &&
  Number.isFinite(Date.parse(value));

function validSession(row, applicationUserId) {
  const progress = row?.progress;
  return uuid(row?.session_id) && nonempty(row.application_user_id) &&
    (applicationUserId === undefined || row.application_user_id === applicationUserId) &&
    count(row.activity_id) && row.activity_id > 0 && count(row.sequence) && row.sequence > 0 &&
    ['pre-assessment', 'game', 'post-assessment', 'other'].includes(row.phase) &&
    typeof row.stale === 'boolean' &&
    (row.stale ? row.status === 'unknown' :
      ['active', 'idle', 'hidden', 'unfocused', 'paused'].includes(row.status)) &&
    count(row.active_ms) && count(row.gameplay_ms) && row.gameplay_ms <= row.active_ms &&
    (progress === null || (count(progress?.current) && count(progress.maximum) &&
      progress.maximum > 0 && progress.current <= progress.maximum)) &&
    typeof row.game_completed === 'boolean' && typeof row.activity_completed === 'boolean' &&
    utcDate(row.last_seen_at);
}

function header(headers, name) {
  if (typeof headers?.get === 'function') return headers.get(name);
  const keys = Object.keys(headers).filter(key => key.toLowerCase() === name);
  if (keys.length === 1) return headers[keys[0]];
}

// Use the received bytes before JSON middleware transforms them. Callers store
// event IDs for deduplication across processes and retries.
export function verifySessionWebhook(rawBody, headers, secret) {
  const invalid = () => new Error('Invalid session webhook.');
  try {
    const timestamp = header(headers, 'x-legends-timestamp');
    const signature = header(headers, 'x-legends-signature');
    if (!nonempty(secret) || Buffer.byteLength(secret) < 32 ||
        typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp) ||
        Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300 ||
        typeof signature !== 'string' || !/^v1=[0-9a-f]{64}$/.test(signature) ||
        !(typeof rawBody === 'string' || rawBody instanceof Uint8Array)) {
      throw invalid();
    }
    const bytes = Buffer.from(rawBody);
    const expected = createHmac('sha256', secret).update(timestamp + '.').update(bytes).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(3), 'hex'))) throw invalid();
    const event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (event?.version !== 1 || !uuid(event.id) || !utcDate(event.created_at) ||
        !['session.started', 'game.completed', 'activity.completed'].includes(event.type) ||
        !count(event.assignment_id) || event.assignment_id < 1 || !validSession(event.session) ||
        (event.type === 'game.completed' && !event.session.game_completed) ||
        (event.type === 'activity.completed' && !event.session.activity_completed)) {
      throw invalid();
    }
    return event;
  } catch {
    // JSON syntax errors and malformed requests can contain private learner data.
    throw invalid();
  }
}

export class PartnerApiError extends Error {
  constructor(status) {
    super(status ? `Partner API returned HTTP ${status}.` : 'Partner API request failed or returned invalid data.');
    this.name = 'PartnerApiError';
    this.status = status;
  }
}

export function createPartnerClient({ environment, clientId, clientSecret }) {
  if (typeof window !== 'undefined' || globalThis.process?.release?.name !== 'node') {
    throw new Error('Create a partner client only on your Node.js server.');
  }
  if (environment !== 'staging' && environment !== 'production') {
    throw new TypeError('Select staging or production.');
  }
  if (!nonempty(clientId) || !nonempty(clientSecret)) {
    throw new TypeError('Supply both client credentials.');
  }
  const domain = environment === 'production' ? 'legendsoflearning.com' : 'smartlittlecookies.com';
  const base = `https://api.${domain}/api/v3`;
  let cached;
  let pending;

  async function request(path, body, grant) {
    const headers = { Accept: 'application/json' };
    if (grant) headers.Authorization = 'Bearer ' + grant.token;
    if (body) headers['Content-Type'] = body instanceof URLSearchParams
      ? 'application/x-www-form-urlencoded' : 'application/json';
    let response;
    try {
      response = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers, body, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new PartnerApiError();
    }
    if (!response.ok) {
      // A delayed response belongs to the grant used for this request.
      if (response.status === 401 && grant === cached) cached = undefined;
      void response.body?.cancel().catch(() => {});
      throw new PartnerApiError(response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new PartnerApiError();
    }
  }

  async function authenticate() {
    const start = Date.now();
    const auth = await request('/oauth2/token', new URLSearchParams({
      grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret,
    }));
    if (!nonempty(auth?.access_token) || (typeof auth.token_type === 'string' && auth.token_type.toLowerCase()) !== 'bearer' ||
        !Number.isSafeInteger(auth.expires_in) || auth.expires_in <= 0) {
      throw new PartnerApiError();
    }
    const lifetime = auth.expires_in * 1000;
    const expiresAt = start + lifetime;
    if (!Number.isSafeInteger(expiresAt) || Date.now() >= expiresAt) throw new PartnerApiError();
    cached = { token: auth.access_token, deadline: expiresAt - Math.min(30_000, lifetime / 10) };
    return cached;
  }

  async function call(path, body) {
    if (!cached || Date.now() >= cached.deadline) {
      pending ??= authenticate().finally(() => { pending = undefined; });
      return request(path, body, await pending);
    }
    return request(path, body, cached);
  }

  return {
    async getApplication() {
      const app = await call('/applications/me');
      if (!Number.isSafeInteger(app?.id) || app.id <= 0) throw new PartnerApiError();
      return app;
    },

    async createJoin(assignmentId, applicationUserId) {
      if (!nonempty(applicationUserId)) throw new TypeError('Supply an application user ID.');
      const data = await call(`/assignments/${integer(assignmentId)}/joins`, JSON.stringify({
        application_user_id: applicationUserId, target: 'web',
      }));
      // Return only the launch value needed by the authorized learner's iframe.
      const link = data?.join_url;
      if (!nonempty(link) || !URL.canParse(link)) throw new PartnerApiError();
      const url = new URL(link);
      if (![ `https://app.${domain}`, `https://api.${domain}` ].includes(url.origin) ||
          url.username || url.password || !/^\/v3\/join\/[^/]+$/.test(url.pathname)) {
        throw new PartnerApiError();
      }
      return { join_url: link };
    },

    async getAssignmentSessions(assignmentId, options = {}) {
      // A misspelled or unresolved learner filter must never request every learner.
      if (!validOptions(options, ['applicationUserId', 'page', 'pageSize'])) {
        throw new TypeError('Use applicationUserId, page and pageSize for session options.');
      }
      const { applicationUserId, page = 1, pageSize = 20 } = options;
      const query = new URLSearchParams();
      if ('applicationUserId' in options) {
        if (!nonempty(applicationUserId) || Array.from(applicationUserId).length > 255) {
          throw new TypeError('Supply an application user ID of 1 to 255 characters.');
        }
        query.set('application_user_id', applicationUserId);
      }
      if (integer(assignmentId) > 2147483647 || integer(page) > 2147483647 || integer(pageSize) > 100) {
        throw new TypeError('Use assignment IDs and pages up to 2147483647 and a pageSize up to 100.');
      }
      query.set('page', String(page));
      query.set('page_size', String(pageSize));
      const data = await call(`/assignments/${assignmentId}/sessions?${query}`);
      if (!validPage(data, 'page', page, pageSize) ||
          !data.entries.every(row => validSession(row, applicationUserId))) {
        throw new PartnerApiError();
      }
      return data;
    },

    async getAssignmentReport(assignmentId, options = {}) {
      if (!validOptions(options, ['page', 'pageSize'])) {
        throw new TypeError('Use page and pageSize for report options.');
      }
      const { page = 1, pageSize = 20 } = options;
      const query = `view=player&include=activities,players&page=${integer(page)}&page_size=${integer(pageSize)}`;
      const report = await call(`/assignments/${integer(assignmentId)}?${query}`);
      const players = report?.players;
      if (!Array.isArray(players?.entries) ||
          !players.entries.every(row => nonempty(row?.id) && Array.isArray(row.activities))) {
        throw new PartnerApiError();
      }
      // Keep accepting empty reports without pagination metadata.
      const paginated = ['page_number', 'page_size', 'total_entries', 'total_pages'].some(key => key in players);
      if ((players.entries.length || paginated) && !validPage(players, 'page_number', page, pageSize)) {
        throw new PartnerApiError();
      }
      return report;
    },
  };
}
