# Partner API v3 for Node.js

Use Node.js 20 or newer. Copy `index.mjs` and `index.d.mts` together into your server project. Import `@legendsoflearning/partner-api-node` if you installed the local package.

Use separate OAuth applications for testing and live learners. Both use the production API at `https://api.legendsoflearning.com/api/v3`. Keep one client per app. Load the selected app’s client ID, secret and expected application ID from server configuration. Keep credentials out of the browser, logs and prompts.

Start with synthetic learners in the test app. Check the `id` from `GET /applications/me` against the expected application ID before creating joins or reading results. Stop on a mismatch. Repeat the check when you switch to the live app and use its own learner and assignment IDs.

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

For a single-game assignment, verify the signed-in learner is entitled to launch it. Use the application user ID mapped to that learner on your server. Send the temporary join URL only to that learner with a private, no-store response. Keep the URL out of logs and analytics.

```js
const { join_url } = await api.createJoin(assignmentId, applicationUserId);
```

Read results on your server. Handle the learner records as private data. Page through `players.entries` using `players.total_pages`. The `by_player` aggregate is unpaginated. Recorded playtime in seconds is separate from the browser's cumulative session counters in milliseconds.

```js
const { players } = await api.getAssignmentReport(assignmentId, { page: 1, pageSize: 20 });
```

The client exchanges OAuth client credentials with `POST /api/v3/oauth2/token`, shares concurrent exchanges and caches the bearer in memory until shortly before expiry. HTTP 401 clears the matching cached token. Requests time out after 20 seconds. No request is retried automatically. Inspect `PartnerApiError.status` for an HTTP status when available. If a join times out, its outcome is unknown.

Check application grants and endpoint schemas in [production Swagger](https://api.legendsoflearning.com/api/v3/docs/swagger-ui).
