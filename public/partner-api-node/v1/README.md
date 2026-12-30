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

## Monitor a web game from your server

Use `getAssignmentSessions` in Node SDK 1.1.0 with the `assignments:read` scope. It calls `GET /v3/assignments/{id}/sessions`. See [OpenAPI](https://api.legendsoflearning.com/api/v3/docs/openapi) for the response schema.

Use the signed-in learner’s server-side mapping for `applicationUserId`. Leaving it out requests sessions for the whole assignment. Keep those results private.

```js
const page = await api.getAssignmentSessions(assignmentId, {
  applicationUserId,
  page: 1,
  pageSize: 20,
});

const sessions = page.entries.map(row => ({
  id: row.session_id,
  status: row.stale ? 'unknown' : row.status,
  secondsPlayed: Math.floor(row.gameplay_ms / 1000),
  progress: row.progress,
}));
```

Follow `total_pages` for additional pages. Each session stays visible for 24 hours after its latest update. An empty page gives no evidence about current activity.

Keep the latest `sequence` per `session_id`. Refresh `stale` and `status` even when the sequence stays the same. If updates stop for more than 35 seconds before completion, the server marks the session stale. Show “Status unavailable” and keep the last totals.

`active_ms` includes assessments. `gameplay_ms` measures active time in the game phase, including loading. Both are cumulative, so replace previous totals on each read. A game can finish before the post-assessment. Use `activity_completed` to check the whole activity. Use the optional browser SDK only if you want updates alongside the iframe.

## Receive session webhooks

Request [webhook setup](https://console.legendsoflearning.com/docs/partner-rest-api#session-webhooks) for each OAuth app. Use a separate signing secret of at least 32 bytes. Protect it as you would your client secret.

```js
import { verifySessionWebhook } from './index.mjs';

const rawBody = new Uint8Array(await request.arrayBuffer());
const event = verifySessionWebhook(rawBody, request.headers, signingSecret);
```

Pass the exact request body before JSON parsing. The helper checks the timestamp within five minutes, compares the signature and validates the event. Reject the request if the helper throws. Record each verified event once by `event.id` and return a 2xx response, including for duplicates. A failed write should return an error so delivery can retry.

`event.type` is `session.started`, `game.completed` or `activity.completed`. The event includes `assignment_id`, `created_at` and the session snapshot at the transition. Delivery order can vary. Reconcile with `getAssignmentSessions` before showing current status.

## Read results

```js
const { players } = await api.getAssignmentReport(assignmentId, { page: 1, pageSize: 20 });
```

Read `players.entries` on the server and limit access to authorized users. Continue through `players.total_pages`. The separate `by_player` aggregate returns all rows in one response. Reports measure recorded playtime in seconds. Browser snapshots measure session time in milliseconds.

## Token lifetime and errors

The client sends credentials to `POST /api/v3/oauth2/token`. Concurrent calls share a single token request. The client caches the token in memory until shortly before expiry and clears it on HTTP 401.

Requests time out after 20 seconds. The client leaves retries to you. A timed-out join may have succeeded. Check `PartnerApiError.status` for an HTTP status when available.

See [production Swagger](https://api.legendsoflearning.com/api/v3/docs/swagger-ui) for scopes and request schemas.

### Multiple windows

One player load creates one `session_id`. A reload can start a new session for the same learner and assignment. Separate devices can overlap. Keep the highest sequence for each ID and show separate timers. Adding those timers can overstate the time one learner spent playing.

Check `activity_completed` before displaying live status. An event ID identifies a delivery across retries. A new session can observe a previously completed game and emit a new event. For one reward per assignment activity, key the reward by your application, learner, assignment and activity.
