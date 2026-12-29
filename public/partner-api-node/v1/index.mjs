// Server-only entry point. Credentials, access tokens and refresh state are per client.
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function integer(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('Assignment ID, page and pageSize must be positive integers.');
  }
  return value;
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

  async function request(path, body, bearer) {
    const headers = { Accept: 'application/json' };
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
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
      if (response.status === 401 && bearer && cached?.token === bearer) cached = undefined;
      await response.body?.cancel().catch(() => {});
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
    cached = { token: auth.access_token, deadline: start + lifetime - Math.min(30_000, lifetime / 10) };
    return cached.token;
  }

  async function call(path, body) {
    if (!cached || Date.now() >= cached.deadline) {
      pending ??= authenticate().finally(() => { pending = undefined; });
      return request(path, body, await pending);
    }
    return request(path, body, cached.token);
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

    async getAssignmentReport(assignmentId, { page = 1, pageSize = 20 } = {}) {
      const query = `view=player&include=activities,players&page=${integer(page)}&page_size=${integer(pageSize)}`;
      const report = await call(`/assignments/${integer(assignmentId)}?${query}`);
      if (!Array.isArray(report?.players?.entries)) throw new PartnerApiError();
      return report;
    },
  };
}
