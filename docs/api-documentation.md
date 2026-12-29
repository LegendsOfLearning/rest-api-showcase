# Partner API quickstart

[Get credentials](https://console.legendsoflearning.com/docs/registration#path-a-partner-application-v3-rest) to create a test assignment, launch it in Awakening and check the results. You can also [try the fluency demo](https://api-showcase.legendsoflearning.com/demo/fluency) without credentials.

![Partner assignment flow from authentication through learner practice and reporting.](/docs/diagrams/partner-assignment-flow.svg)

## 1. Connect your application

Create separate OAuth applications for testing and live learners. Both use the production API at `https://api.legendsoflearning.com/api/v3`. Add the paths below to this base URL.

Start with synthetic users in the test app. Store each app’s client ID, secret and expected application ID on your server. When you switch to the live app, use its own user mappings, assignments and joins.

1. Send `grant_type=client_credentials`, `client_id` and `client_secret` as form data to `POST /oauth2/token`.
2. Call `GET /applications/me` with `Authorization: Bearer {access_token}`.
3. Compare the returned `id` with the expected application ID. If they differ, check your credentials before creating users, assignments or joins.

Use `expires_in` to schedule a new token request. On logout, clear local session data and leave shared tokens valid. See [authentication and scopes](https://console.legendsoflearning.com/docs/partner-rest-api#environments-and-authentication).

## 2. Link a teacher and learner

Send one `POST /users` request per person. Include the teacher’s first and last names.

```json
{"application_user_id":"partner-test-teacher-001","role":"teacher","first_name":"Integration","last_name":"Teacher"}
```

```json
{"application_user_id":"partner-test-student-001","role":"student","first_name":"Integration","last_name":"Student"}
```

| Identifier | Where to use it |
| --- | --- |
| `application_user_id` | Your stable external ID within this app. Use it for assignments, joins and student reports. |
| `user_id` | The numeric ID returned by the API. Use it to fetch or update a user. |

Look up the signed-in user on your server and check which learners and assignments they can access. See the [sign-in restrictions](https://console.legendsoflearning.com/docs/partner-rest-api#identity-and-launch) before linking existing accounts.

## 3. Preview and create an assignment

Use the teacher’s external ID and an `activities` array. Replace the sample content and standard IDs below with IDs from your test app.

```json
{
  "application_user_id": "partner-test-teacher-001",
  "name": "Practice",
  "activities": [{"content_id": 1234, "standard_id": 5678}]
}
```

1. Add `"dry_run": true` to the request body and send it to `POST /assignments` to preview the assignment.
2. Remove `dry_run` to create the assignment. Send an `Idempotency-Key` header and reuse that key on retries.
3. Save the returned `assignment_id`.

If you schedule the assignment, include both dates in `YYYY-MM-DD` format.

For arithmetic practice, [Fluency assignments](https://console.legendsoflearning.com/docs/fluency-assignments) accept facts, family seeds or ranges directly. See the [REST reference](https://console.legendsoflearning.com/docs/partner-rest-api#assignment-capabilities) for other activity types, audience fields and legacy request limits.

## 4. Launch the learner

When a learner opens the assignment, send `POST /assignments/{id}/joins` with their external ID.

```json
{"application_user_id":"partner-test-student-001","target":"awakening"}
```

Open the returned `join_url` unchanged for that learner. The link expires after 24 hours. Keep it out of logs and shared resources. New learners may need to complete Awakening setup.

Use Awakening for fluency and standard activities. Supported content also accepts `web`. See [identity and launch](https://console.legendsoflearning.com/docs/partner-rest-api#identity-and-launch) for standalone login links and iframe setup.

For single-game web launches, [monitor sessions on your server](#assignment-sessions). Add the [browser SDK](#player-sdk-v1) if you want to show updates next to the iframe.

## 5. Read results after practice

Call `GET /assignments/{id}?view=player&page=1&page_size=10&include=activities,players`.

Read counts and playtime from `players.entries[].activities[]`. Follow the pagination fields under `players`. Before a learner practices, the result list may be empty.

See the [reporting reference](https://console.legendsoflearning.com/docs/partner-rest-api#reporting) for aggregate rows, units, completion fields and learner history.

## Continue with code

[Follow the Partner API quickstart](https://console.legendsoflearning.com/docs/partner-quickstart), [download the Python examples](https://console.legendsoflearning.com/docs/tools-and-examples), or run the same operations through [Partner MCP](https://console.legendsoflearning.com/docs/partner-mcp).

## Application permissions

Each route checks your application’s grants. For users and assignments, `access` includes `write` and `write` includes `read`. For example, `assignments:write` covers `assignments:read`. Grant `content_reviews:read` and `searches:write` explicitly.

For read-only access, restrict the application’s grants. Requesting a narrower token scope leaves broader application grants in effect.

| Operations | Required application scope |
| --- | --- |
| `GET /applications/me`, `GET /users`, `GET /users/{id}`, `GET /users/{id}/mastery_completed_v2_count` | `users:read` |
| `POST /users`, `PUT /users/{id}`, `POST /users/login_link` | `users:write` |
| `GET /standard_sets`, `GET /standard_sets/{id}/standards` | `standards:read` |
| `GET /content`, `GET /content/{id}` | `content:read` |
| `GET /content/{id}/reviews` | `content_reviews:read` |
| `POST /searches` | `searches:write` |
| `GET /assignments`, `GET /assignments/{id}`, `GET /assignments/{id}/sessions`, `GET /students/{application_user_id}`, `GET /standards/{id}` | `assignments:read` |
| `POST /assignments` | `assignments:write` |
| `POST /assignments/{id}/joins`, `POST /content_links`, `DELETE /content_links/{token}` | `assignment_joins:write` |

[Partner MCP](https://console.legendsoflearning.com/docs/partner-mcp) checks the same grants when you run a tool, even if the tool appears in the list.

## Fluency assignments

Set the activity type to `awakening_fluency`. Reuse the app credentials, learner IDs and reporting steps from the quickstart.

[Showcase fluency builder](https://api-showcase.legendsoflearning.com/login?environment=production&next=%2Fassignments%2Fbuild%3Ftype%3Dfluency) · [Authentication and permissions](https://console.legendsoflearning.com/docs/partner-rest-api) · [Partner MCP](https://console.legendsoflearning.com/docs/partner-mcp)

Save [the Python API client](https://console.legendsoflearning.com/docs/examples/partner-api/partner_client.py) and [the fluency walkthrough](https://console.legendsoflearning.com/docs/examples/partner-api/fluency_quickstart.py) in the same directory. Run `python3 fluency_quickstart.py --help` to see the credential prompts and practice options.

Use the [editable fluency demo](https://api-showcase.legendsoflearning.com/demo/fluency) to try the fact editor and inspect the generated requests.

### Before you start

Use a synthetic teacher and learner in the test app. Check the application ID with `GET /applications/me` and confirm the [user, assignment and join scopes](#application-permissions).

Register both users through `POST /users` with stable external IDs. Include the teacher’s first and last names. Existing accounts follow the same sign-in rules as other assignments.

### 1. Create a fluency assignment

Send `POST /assignments` with a unique `Idempotency-Key` for this assignment. Fluency accepts arithmetic facts directly, so you can skip the standards lookup.

```json
{
  "application_user_id": "partner-test-teacher-001",
  "name": "Arithmetic practice",
  "activities": [{
    "type": "awakening_fluency",
    "fluency_facts": [
      {"a": 3, "b": 4, "op": "add"},
      {"a": 14, "b": 6, "op": "sub"},
      {"a": 6, "b": 7, "op": "mul"},
      {"a": 12, "b": 3, "op": "div"}
    ]
  }]
}
```

Save the `assignment_id` from the response. Legends supplies the learning objective for launch and reporting. You can still pass an explicit `standard_id`.

Use integer operands and one of `add`, `sub`, `mul` or `div`. Division needs a nonzero divisor and an integer quotient. Invalid facts return HTTP 422.

A nonempty `fluency_facts` list overrides the learner’s current focus. The game samples from that list, so a learner may see only some facts. To use the learner’s saved Math Basecamp daily practice mix, omit the facts or send an empty list.

Older clients can use `fluency` for the type and `facts` for the list. For new integrations use `awakening_fluency` and `fluency_facts`.

For other practice modes, choose `awakening_mastery`, `awakening_focus` or `awakening_timed`. Timed activities require a positive `play_duration_seconds`. This value sets the time limit. Read `reported_playtime_sec` for recorded time. The API has no operation to submit individual assessment trials or reset a learner’s overall adaptive progress.

#### Families and operator ranges

![The seed 3 × 9 expands to 3 × 9, 9 × 3, 27 ÷ 3 and 27 ÷ 9.](/docs/diagrams/fluency-family.svg)

Choose one input per activity. Use `fluency_facts` for exact facts, `fluency_fact_families` for related operations or `fluency_fact_ranges` for operand ranges.

```json
{"type":"awakening_fluency","fluency_fact_families":[{"op":"mul","a":3,"b":9}]}
```

The Basecamp family for `3 × 9` contains `3 × 9`, `9 × 3`, `27 ÷ 3` and `27 ÷ 9`. The family for `2 + 3` contains `2 + 3`, `3 + 2`, `5 − 2` and `5 − 3`.

Seeds accept `add`, `sub`, `mul` or `div`. For a family outside the catalog, HTTP 422 identifies the invalid entry by index.

```json
{"type":"awakening_fluency","fluency_fact_ranges":[{"op":"add","min":0,"max":10},{"op":"mul","min":0,"max":12}]}
```

Both operands use the same inclusive bounds. Choose 0 through 10 for `add` and 0 through 12 for `mul`, with `min` no greater than `max`. Ranges include zero when selected and generate only the specified operations. Use families to include inverse operations.

Families and ranges accept 1 to 250 entries each. The API removes duplicate facts. Empty or null family and range lists, conflicting inputs, invalid bounds and unsupported families return HTTP 422. The daily mix applies only when you omit both family and range fields and supply no exact facts.

Set `dry_run: true` to inspect `activities[].fluency_facts` before creating the assignment. Creation saves the expanded list. Reports return that list and omit the original shorthand.

The game samples this fixed list without adjusting difficulty, weighting targets, adding mastered facts or rotating the presentation of operand pairs.

### 2. Launch the learner into Awakening

Send `POST /assignments/{assignment_id}/joins` for each learner at launch.

```json
{"application_user_id":"partner-test-student-001","target":"awakening"}
```

Check the learner’s access on your server. Send the unmodified `join_url` only to that learner. It expires after 24 hours. Keep it out of prompts, logs, screenshots and shared resources.

New learners complete Awakening setup on first launch. For a short demo, use a synthetic learner who has already finished setup.

Preview facts, families and ranges in the Showcase builder and launch Awakening from there. To test a learner’s saved daily mix, use the API walkthrough and omit `fluency_facts`.

### 3. Read assignment and learner results

Call `GET /assignments/{id}?view=player&include=activities,players&page=1&page_size=10`. Follow the `players` pagination fields and read each record in `players.entries[].activities[]`.

| Field | Meaning |
| --- | --- |
| `id`, `type` | Activity identity and type |
| `total_answered`, `total_correct` | Recorded activity counts |
| `percent_correct` | Percentage based on recorded counts. May be null before the first answer. |
| `reported_playtime_sec` | Recorded playtime in seconds |
| `started_at`, `completed_at` | Activity timestamps. Completion can be absent. |

The separate `by_player` aggregate can return several rows per learner. For broader learner history, call `GET /students/{application_user_id}?view=assignment`. Check the [reporting contract](https://console.legendsoflearning.com/docs/partner-rest-api#reporting) for what that history covers.

`fluency_facts` lists the configured exercises. The API has no per-fact attempt history, response times or mastery scores. `GET /users/{id}/mastery_completed_v2_count` returns the learner’s total V2 mastery stars.

### Verify a populated pilot

1. Create one assignment with explicit facts and another with the daily mix. Retry each request with its original idempotency key and check the assignment ID.
2. Give two authorized synthetic learners individual links. Have them complete practice in Awakening.
3. Check each learner’s answer counts, recorded time and completion timestamp before using the report in a gradebook.

## Assignment sessions

Read a learner’s latest gameplay time, progress and completion from your server. Check [production OpenAPI](https://api.legendsoflearning.com/api/v3/docs/openapi) for `GET /v3/assignments/{id}/sessions` before enabling this feature. If the route is unavailable, use the assignment report for recorded results.

With `assignments:read`, request one learner’s sessions for a web game. Use the learner ID mapped to the signed-in user on your server.

```http
GET /api/v3/assignments/{id}/sessions?application_user_id=partner-test-student-001&page=1&page_size=20
```

Omit `application_user_id` only when the viewer can access the whole assignment. The response includes `entries`, `page`, `page_size`, `total_entries` and `total_pages`. Request up to 100 rows per page. A session stays visible for 24 hours after its last update.

### Node.js client 1.1.0

Save the [Node.js module](../public/partner-api-node/v1/index.mjs) and [server declarations](../public/partner-api-node/v1/index.d.mts) in a separate directory on your server. Set `environment: "production"` for both apps.

Check that `(await api.getApplication()).id` matches the expected application ID before issuing a join. Keep the client secret and access token on your server. See the [combined walkthrough](https://console.legendsoflearning.com/docs/player-sdk).

```js
const page = await api.getAssignmentSessions(assignmentId, {
  applicationUserId,
  page: 1,
  pageSize: 20,
});
```

| Scenario | What to show |
| --- | --- |
| The learner took a pre-assessment | `active_ms` includes assessment time. Use `gameplay_ms` for active time in the game phase, including loading. |
| The learner left the game open | Show the current `status`. Each response replaces the previous totals for that `session_id`. |
| Updates stopped | An incomplete session becomes `stale` after 35 seconds without an update. Show “Status unavailable” when `status` is `unknown`. Keep the totals and display `last_seen_at`. |
| The game reports checkpoints | Show `progress.current` out of `progress.maximum`. A null value means the game has yet to report progress. |
| The game ended before the post-assessment | `game_completed` can be true while `activity_completed` is false. |
| The session list is empty | Show “No recent sessions”. Check the assignment report for earlier results. |

Use `session_id` and `sequence` to avoid counting a snapshot twice. A later read with the same sequence can still change `stale` and `status`.

### Event webhooks

Request [webhook setup](https://console.legendsoflearning.com/docs/partner-rest-api#session-webhooks) for each OAuth app. Provide an HTTPS endpoint on port 443 with no query string, credentials or redirect. Exchange a signing secret of at least 32 bytes for each app through a secure channel.

Expect a JSON POST with `id`, `version: 1`, `type`, `created_at`, `assignment_id` and a `session` snapshot. The event types are `session.started`, `game.completed` and `activity.completed`. A game and its activity can complete together and produce two distinct event IDs.

Verify the request before parsing JSON. In a Node.js handler that receives a Web Request, read the raw bytes once.

```js
import { verifySessionWebhook } from "./index.mjs";

const rawBody = new Uint8Array(await request.arrayBuffer());
const event = verifySessionWebhook(rawBody, request.headers, signingSecret);
```

The helper checks the signature, event fields and a five-minute timestamp window. Reject invalid requests when verification throws. Save each verified event once by `id` and return a 2xx response promptly. Deliveries may arrive out of order. Failed deliveries can receive up to eight attempts in total.

Use the sessions endpoint to reconcile current state after a missed or delayed event.

## Player SDK v1

Use this optional browser module to display time and progress beside an embedded mini-game. Check that the test app receives browser events before switching to the live app. Fluency and standard assignments launch in Awakening.

Download the [JavaScript module](../public/partner-sdk/v1/index.mjs) and [TypeScript declarations](../public/partner-sdk/v1/index.d.mts). Keep both files together in your browser app.

### Connect a game

1. Create a single mini-game assignment on your server. Call `POST /assignments/{assignment_id}/joins` with the learner’s `application_user_id` and `"target": "web"`. Return the original `join_url` only to the authorized learner.
2. Mount the iframe with a title. Connect the SDK before setting `src`. Both apps use the final player origin `https://player.legendsoflearning.com`, even when the join URL redirects.
3. Call `disconnect()` before replacing the iframe or leaving the page.

```js
import { connectPlayer } from "./index.mjs";

export function launchGame(iframe, joinUrl, output) {
  const disconnect = connectPlayer(iframe, {
    playerOrigin: "https://player.legendsoflearning.com",
    onState(state) {
      const seconds = Math.floor(state.gameplayMs / 1000);
      const p = state.progress;
      const points = p ? ` · ${p.current}/${p.maximum} checkpoints` : "";
      output.textContent = `${state.phase} · ${state.status} · ${seconds}s played${points}`;
    },
    onError() {
      output.textContent = "Live activity unavailable";
    }
  });
  iframe.src = joinUrl;
  return disconnect;
}
```

### Read a snapshot

| Field | Interpretation |
| --- | --- |
| `sessionId`, `sequence` | Keep the latest sequence per activity session. A remount starts a new session. Gaps are allowed. |
| `phase` | `pre-assessment`, `game`, `post-assessment` or `other` |
| `status` | `active`, `idle`, `paused`, `hidden` or `unfocused` |
| `gameplayMs` | Cumulative active milliseconds in the game phase |
| `activeMs` | Cumulative active milliseconds across the activity, including assessments |
| `progress` | `null` until reported, then `{ current, maximum }`. Checkpoints vary by game and may differ from levels. |
| `gameCompleted`, `activityCompleted` | The game can finish before the post-assessment ends. |

Replace session totals on each update. The clock runs while the player is visible, focused and unpaused. It counts up to 90 seconds after launch or the latest interaction.

The player sends snapshots over a private message port, even while idle. Use `status` to show current activity. If updates stop, display “Live activity unavailable” and leave the game playable.

Read `players.entries[].activities[]` in the V3 assignment report for recorded results. `reported_playtime_sec` uses seconds and may differ from the live clock.

## Continue building

[Developer documentation](https://console.legendsoflearning.com/docs) has the REST reporting contract, Partner MCP setup and separate user sign-in guides. [Tools and examples](https://console.legendsoflearning.com/docs/tools-and-examples) links the Python clients, OpenAPI schemas and source repositories.

Check teacher and learner access on your server. Keep credentials and learner launch URLs out of prompts and logs.
