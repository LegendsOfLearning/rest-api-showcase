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

export interface PartnerClient {
  getApplication(): Promise<PartnerApplication>;
  createJoin(assignmentId: number, applicationUserId: string): Promise<{ join_url: string }>;
  getAssignmentReport(assignmentId: number, options?: { page?: number; pageSize?: number }): Promise<AssignmentReport>;
}

export class PartnerApiError extends Error {
  constructor(status?: number);
  readonly status: number | undefined;
}

/** Node.js 20+ only. Retain one instance per application and environment. */
export function createPartnerClient(options: PartnerOptions): PartnerClient;
