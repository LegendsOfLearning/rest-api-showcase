export interface PlayerState {
  readonly channel: 'legends.player';
  readonly version: 1;
  readonly type: 'state';
  /** Opaque identifier for one activity mount. */
  readonly sessionId: string;
  /** Increasing within this session. Gaps are allowed. */
  readonly sequence: number;
  readonly phase: 'pre-assessment' | 'game' | 'post-assessment' | 'other';
  readonly status: 'active' | 'idle' | 'hidden' | 'unfocused' | 'paused';
  /** Cumulative credited milliseconds in this activity session. */
  readonly activeMs: number;
  /** Subset of activeMs credited during the game phase. */
  readonly gameplayMs: number;
  /** Game checkpoints, when available. */
  readonly progress: { readonly current: number; readonly maximum: number } | null;
  readonly gameCompleted: boolean;
  readonly activityCompleted: boolean;
}

export interface PlayerOptions {
  /** Exact final player origin, e.g. https://player.legendsoflearning.com */
  playerOrigin: string;
  onState: (state: PlayerState) => void;
  /** A subscription failed or received no valid snapshot within 15 seconds. */
  onError?: (error: Error) => void;
}

/** Attach once per mounted iframe. Call the returned function on teardown. */
export function connectPlayer(iframe: HTMLIFrameElement, options: PlayerOptions): () => void;
