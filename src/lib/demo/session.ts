import type { Practice } from './fluency';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
export type DemoSession = { id: string; expires: number; preset?: string; assignment?: number; practice?: Practice; assignmentKey?: string };
const lifetime = 60 * 60 * 1000;
function secret() { const key = process.env.FLUENCY_DEMO_SESSION_SECRET; if (!key || key.length < 32) throw new Error('Demo unavailable'); return key; }
export function newSession(): DemoSession { return { id: randomUUID(), expires: Date.now() + lifetime }; }
// Keep existing fluency cookies compatible and bind the web demo to a separate purpose.
type Purpose = 'fluency' | 'sessions';
function signature(body: string, purpose: Purpose) {
  const hmac = createHmac('sha256', secret());
  if (purpose === 'sessions') hmac.update('demo/sessions/v1:');
  return hmac.update(body).digest();
}
export function signSession(session: DemoSession, purpose: Purpose = 'fluency'): string {
  const value = Buffer.from(JSON.stringify(session)).toString('base64url');
  return value + '.' + signature(value, purpose).toString('base64url');
}
export function readSession(value?: string, purpose: Purpose = 'fluency'): DemoSession | null {
  if (!value || value.length > 2048) return null;
  try {
    const [body, mac, extra] = value.split('.');
    if (!body || !mac || extra !== undefined) return null;
    const expected = signature(body, purpose);
    const actual = Buffer.from(mac, 'base64url');
    if (actual.toString('base64url') !== mac || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const s = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!/^[a-f0-9-]{36}$/.test(s.id) || !Number.isFinite(s.expires) || s.expires < Date.now() || s.expires > Date.now() + lifetime || (s.assignment !== undefined && (!Number.isSafeInteger(s.assignment) || s.assignment < 1))) return null;
    return s;
  } catch { return null; }
}
