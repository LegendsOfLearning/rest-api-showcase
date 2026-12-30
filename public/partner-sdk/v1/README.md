# Legends Player Embed v1

Display live playtime and progress for a single-game Partner API v3 web assignment. Copy `index.mjs` and `index.d.mts` into the same directory in your browser app. The module runs directly in the browser with no dependencies.

## Prepare the join on your server

Use separate OAuth applications for testing and live learners. Both use `https://api.legendsoflearning.com/api/v3` and the same player origin. Start with synthetic learners in the test app.

Before creating a join, compare the `id` from `GET /applications/me` with the expected application ID. Stop if they differ. When you switch to the live app, use its credentials and learner mappings. Keep credentials on the server.

## Connect the iframe

Mount the iframe, call `connectPlayer` once and set `src` to the join URL from your server. Use the final player origin even when the join URL redirects. Call `disconnect()` before removing the iframe.

```js
import { connectPlayer } from './index.mjs';

const frame = document.querySelector('#game');
const disconnect = connectPlayer(frame, {
  playerOrigin: 'https://player.legendsoflearning.com',
  onState(state) {
    document.querySelector('#game-time').textContent =
      Math.floor(state.gameplayMs / 1000) + ' s';
  },
  onError(error) {
    document.querySelector('#game-time').textContent = error.message;
  },
});
frame.src = joinUrl; // Web join URL supplied by your server.
```

## Read session totals

The player sends a snapshot when you subscribe, when state changes and about every ten seconds. Replace the previous totals for each `sessionId` on every update. Adding the totals double-counts time.

| Field | What to display |
| --- | --- |
| `gameplayMs` | Active milliseconds during gameplay |
| `activeMs` | Active milliseconds across the activity, including assessments |
| `progress` | `null` until the game reports checkpoints. Checkpoint counts can differ from level counts. |
| `gameCompleted` | The learner finished the game phase. |
| `activityCompleted` | The learner finished the whole step, including any assessments. |

The clock runs while the player is visible, focused and unpaused. It counts up to 90 seconds after launch or the latest interaction. See [PlayerState](./index.d.mts) for the full snapshot.

## Handle missing updates

The SDK transfers a private message port to the player origin. It tries again when the iframe loads or the player signals availability.

Show “Live activity unavailable” if `onError` fires. This can happen when the subscription fails, the first valid snapshot takes longer than 15 seconds or updates stop for 35 seconds during an activity. Show one warning per gap. Replace it with the next valid snapshot.

Timers pause while the parent page is hidden and restart when it becomes visible. Stale warnings stop when the activity finishes or you disconnect.

### Reloads and reconnects

The browser `sessionId` matches V3 `session_id` for this player load. A reconnect may reuse that ID. A reload may start a new one. Keep the highest sequence per ID and check completion before displaying a live status. Separate devices can overlap. Leave the player mounted while it saves the result.
