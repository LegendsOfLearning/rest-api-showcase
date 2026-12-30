import type { AssignmentSession, SessionWebhook } from '../../../public/partner-api-node/v1/index.mjs';

export type SessionsLaunch = { assignmentId: number; joinUrl: string };
export type SessionsRead = {
  assignmentId: number;
  entries: AssignmentSession[];
};
export type SessionsReport = {
  assignmentId: number;
  reportedPlaytimeSec: number | null;
};
export type SessionsVerification = { event: SessionWebhook & { synthetic: true }; verified: true };
