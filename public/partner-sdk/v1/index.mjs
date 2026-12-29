const channel = 'legends.player';
const version = 1;
const phases = ['pre-assessment', 'game', 'post-assessment', 'other'];
const statuses = ['active', 'idle', 'hidden', 'unfocused', 'paused'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const record = (value, size) => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === size;

function message(data, type, size) {
  return record(data, size) && data.channel === channel &&
    data.version === version && data.type === type;
}

function validState(data) {
  if (!message(data, 'state', 12)) return false;
  const { progress } = data;
  return typeof data.sessionId === 'string' && data.sessionId.length > 0 &&
    count(data.sequence) && data.sequence > 0 &&
    phases.includes(data.phase) && statuses.includes(data.status) &&
    count(data.activeMs) && count(data.gameplayMs) && data.gameplayMs <= data.activeMs &&
    typeof data.gameCompleted === 'boolean' && typeof data.activityCompleted === 'boolean' &&
    (progress === null || (record(progress, 2) && count(progress.current) &&
      count(progress.maximum) && progress.maximum > 0 && progress.current <= progress.maximum));
}

function checkOrigin(origin) {
  const url = new URL(origin);
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== origin || (url.protocol !== 'https:' && !local)) {
    throw new TypeError('Use the exact HTTPS player origin without a path.');
  }
}

/** Connect one parent listener to an embedded Legends player. Returns a cleanup function. */
export function connectPlayer(iframe, { playerOrigin, onState, onError }) {
  checkOrigin(playerOrigin);
  const host = iframe?.ownerDocument?.defaultView;
  if (!host || !iframe.contentWindow) throw new TypeError('Mount the player iframe first.');
  if (typeof onState !== 'function' || (onError !== undefined && typeof onError !== 'function')) {
    throw new TypeError('Pass an onState function and an optional onError function.');
  }

  let port;
  let timer;
  let last;
  let waitingForFirst;
  let warned;
  const page = iframe.ownerDocument;

  function watchState() {
    clearTimeout(timer);
    if (!port || !onError || warned || page.hidden ||
        (!waitingForFirst && last?.activityCompleted)) return;
    timer = setTimeout(() => {
      if (page.hidden) return;
      warned = true;
      onError(new Error(waitingForFirst
        ? 'No Legends player state received within 15 seconds.'
        : 'Legends player state is stale. No update for 35 seconds.'));
    }, waitingForFirst ? 15_000 : 35_000);
  }

  function closePort() {
    clearTimeout(timer);
    port?.close();
    port = undefined;
  }

  function subscribe() {
    closePort();
    const target = iframe.contentWindow;
    if (!target) return;
    const { port1, port2 } = new MessageChannel();
    port = port1;
    port1.onmessage = ({ data }) => {
      if (port !== port1 || !validState(data)) return;
      if (last?.sessionId === data.sessionId &&
          (data.sequence <= last.sequence || data.activeMs < last.activeMs ||
           data.gameplayMs < last.gameplayMs)) return;
      // Keep a private copy so a consumer cannot change the ordering checks.
      last = { sessionId: data.sessionId, sequence: data.sequence,
        activeMs: data.activeMs, gameplayMs: data.gameplayMs,
        activityCompleted: data.activityCompleted };
      waitingForFirst = false;
      warned = false;
      watchState();
      onState(data);
    };
    try {
      target.postMessage({ channel, version, type: 'subscribe' }, playerOrigin, [port2]);
    } catch {
      port2.close();
      closePort();
      onError?.(new Error('Could not subscribe to the Legends player.'));
      return;
    }
    waitingForFirst = true;
    warned = false;
    watchState();
  }

  function available(event) {
    if (event.origin === playerOrigin && event.source === iframe.contentWindow &&
        message(event.data, 'available', 3)) subscribe();
  }

  host.addEventListener('message', available);
  iframe.addEventListener('load', subscribe);
  page.addEventListener?.('visibilitychange', watchState);
  subscribe();
  return () => {
    host.removeEventListener('message', available);
    iframe.removeEventListener('load', subscribe);
    page.removeEventListener?.('visibilitychange', watchState);
    closePort();
  };
}
