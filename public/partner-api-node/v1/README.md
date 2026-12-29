# Partner API v3 for Node.js

Use Node.js 20 or later. Copy `index.mjs` and `index.d.mts` into the same directory on your server. If you installed the local package, import from `@legendsoflearning/partner-api-node`.

## Check the application

Create separate OAuth applications for testing and live learners. Both use `https://api.legendsoflearning.com/api/v3`. Keep one client per app and load each app’s credentials from server configuration. Keep secrets out of browsers, logs and prompts.

Start with synthetic learners in the test app. `getApplication()` calls `GET /applications/me`. Compare its `id` with the expected application ID before creating a join or reading results.

```js
import { createPartnerClient } from './index.mjs';

const api = createPartnerClient({
  environment: 'production',
  clientId: process.env.LEGENDS_CLIENT_ID,
  clientSecret: process.env.LEGENDS_CLIENT_SECRET,
});

const app = await api.getApplication();
if (app.id !== Number(process.env.LEGENDS_APPLICATION_ID)) {
  throw new Error('Unexpected application');
}
```

When you switch to the live app, repeat the check and use that app’s learner and assignment IDs.

## Launch a single game

Check that the signed-in learner can access this assignment. Look up their application user ID on your server.

```js
const { join_url } = await api.createJoin(assignmentId, applicationUserId);
```

Return `join_url` only to that learner. Set `Cache-Control: private, no-store` and exclude the URL from logs and analytics.

## Read results

```js
const { players } = await api.getAssignmentReport(assignmentId, { page: 1, pageSize: 20 });
```

Read `players.entries` on the server and limit access to authorized users. Continue through `players.total_pages`. The separate `by_player` aggregate returns all rows in one response. Reports measure recorded playtime in seconds. Browser snapshots measure session time in milliseconds.

## Token lifetime and errors

The client sends credentials to `POST /api/v3/oauth2/token`. Concurrent calls share a single token request. The client caches the token in memory until shortly before expiry and clears it on HTTP 401.

Requests time out after 20 seconds. The client leaves retries to you. A timed-out join may have succeeded. Check `PartnerApiError.status` for an HTTP status when available.

See [production Swagger](https://api.legendsoflearning.com/api/v3/docs/swagger-ui) for scopes and request schemas.
