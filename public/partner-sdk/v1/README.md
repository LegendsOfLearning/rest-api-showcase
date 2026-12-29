# Legends Player Embed v1

Use this browser module with a single-game Partner API v3 web assignment. Keep your API credentials on your server. Copy `index.mjs` and `index.d.mts` together into your app. No build or dependencies are required.

Use separate OAuth applications for testing and live learners. Both use the production API at `https://api.legendsoflearning.com/api/v3` and the same player origin. Start with synthetic learners in the test app. Before creating a join, your server must compare the `id` from `GET /applications/me` with the expected application ID. Stop on a mismatch. Switch to the live app’s credentials and learner mappings for live play.

Mount the iframe first. Connect once per iframe and call the returned function before removing it.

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
// On teardown, call disconnect().
```

Use the final player origin even when the join URL redirects. The SDK transfers a private message port to that origin. It retries on frame load or a verified player availability message. A failed subscription or a 15-second wait for the first valid snapshot triggers `onError`. While an activity is in progress, 35 seconds without a fresh valid snapshot triggers one stale-data warning through `onError`. A later snapshot resumes updates and resets the warning. Timers stop while the parent page is hidden and restart when visible. Stale warnings stop at activity completion or disconnect. Treat missing data as unknown.

Snapshots arrive on subscription, changes and roughly every ten seconds. Keep the latest values for each `sessionId`. Adding snapshots double-counts time. `activeMs` includes assessments. `gameplayMs` counts only the game phase. The clock requires a visible, focused, unpaused player and allows up to 90 seconds after launch or recent interaction. Time estimates cannot prove attention.

`progress` may be null. Its units are game checkpoints, which can differ from levels. `gameCompleted` covers the play stage. `activityCompleted` covers the full step including applicable assessments. For the complete shape, see [PlayerState](./index.d.mts).
