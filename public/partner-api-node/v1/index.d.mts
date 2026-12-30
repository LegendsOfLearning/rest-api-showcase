export interface PartnerOptions {
  environment: 'staging' | 'production';
  clientId: string;
  clientSecret: string;
}

export interface PartnerApplication {
  id: number;
  name: string;
  scopes: string;
  partner: { code: string } | null;
  branding: unknown;
}

export interface ReportActivity {
  id: number;
  type: string;
  total_answered: number | null;
  total_correct: number | null;
  percent_correct: number | null;
  reported_playtime_sec: number | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface AssignmentReport {
  assignment: unknown;
  players: {
    entries: Array<{ id: string; activities: ReportActivity[] }>;
    page_number: number;
    page_size: number;
    total_pages: number;
    total_entries: number;
  };
  by_player: unknown[];
}

export interface AssignmentSession {
  session_id: string;
  application_user_id: string;
  activity_id: number;
  sequence: number;
  phase: 'pre-assessment' | 'game' | 'post-assessment' | 'other';
  status: 'active' | 'idle' | 'hidden' | 'unfocused' | 'paused' | 'unknown';
  active_ms: number;
  gameplay_ms: number;
  progress: { current: number; maximum: number } | null;
  game_completed: boolean;
  activity_completed: boolean;
  last_seen_at: string;
  stale: boolean;
}

export interface SessionWebhook {
  id: string;
  version: 1;
  type: 'session.started' | 'game.completed' | 'activity.completed';
  created_at: string;
  assignment_id: number;
  session: AssignmentSession;
}

/** Checks the raw signed body, timestamp and event. Throws on failure. Deduplicate by id. */
export function verifySessionWebhook(
  rawBody: string | Uint8Array,
  headers: { get(name: string): string | null } | Readonly<Record<string, string | string[] | undefined>>,
  secret: string,
): SessionWebhook;

export interface AssignmentSessions {
  entries: AssignmentSession[];
  page: number;
  page_size: number;
  total_entries: number;
  total_pages: number;
}

export interface PartnerClient {
  getApplication(): Promise<PartnerApplication>;
  createJoin(assignmentId: number, applicationUserId: string): Promise<{ join_url: string }>;
  /** Server-side session snapshots. Requires assignments:read. */
  getAssignmentSessions(assignmentId: number, options?: {
    applicationUserId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AssignmentSessions>;
  getAssignmentReport(assignmentId: number, options?: { page?: number; pageSize?: number }): Promise<AssignmentReport>;
}

export class PartnerApiError extends Error {
  constructor(status?: number);
  readonly status: number | undefined;
}

/** Node.js 20+ only. Retain one instance per application and environment. */
export function createPartnerClient(options: PartnerOptions): PartnerClient;
