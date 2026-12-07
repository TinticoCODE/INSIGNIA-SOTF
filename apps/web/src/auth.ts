type AccessToken = { access_token: string };
type Factor = { id: string; factor_type: string; status: string };
type User = { factors?: Factor[] };
type Enrollment = { id: string; totp: { secret: string } };
type Challenge = { id: string };
export type Session = { expires_at: string; warn_at: string };

export const demoMode = import.meta.env.DEV && import.meta.env.MODE === 'demo';

const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
export const authConfigured = Boolean(publishableKey && publishableKey.startsWith('sb_publishable_'));

export class AuthError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('La solicitud no pudo completarse.');
  }
}

export async function request<T>(path: string, body?: object, token?: string, method = 'POST'): Promise<T> {
  if (import.meta.env.DEV && import.meta.env.MODE === 'demo') {
    const { demoRequest, DemoError } = await import('./demo');
    try {
      return demoRequest(path, (body ?? {}) as Record<string, unknown>) as T;
    } catch (error) {
      if (error instanceof DemoError) throw new AuthError(error.status);
      throw error;
    }
  }
  if (!authConfigured) throw new AuthError(503);
  const headers = new Headers({ apikey: publishableKey, 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(path, {
    method,
    headers,
    body: body && JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    let code: string | undefined;
    try {
      const payload = await response.json() as { code?: unknown };
      if (typeof payload.code === 'string') code = payload.code;
    } catch { /* Error details are optional; callers use status as a fallback. */ }
    throw new AuthError(response.status, code);
  }
  return response.status === 204 ? undefined as T : response.json();
}

export async function login(email: string, password: string) {
  const login = await request<AccessToken>('/auth/v1/token?grant_type=password', { email, password });
  const user = await request<User>('/auth/v1/user', undefined, login.access_token, 'GET');
  const factor = user.factors?.find((item) => item.factor_type === 'totp' && item.status === 'verified');
  return { token: login.access_token, factorId: factor?.id };
}

export function enroll(token: string) {
  return request<Enrollment>('/auth/v1/factors', { factor_type: 'totp' }, token);
}

export async function verify(token: string, factorId: string, code: string) {
  const base = '/auth/v1/factors/' + encodeURIComponent(factorId);
  const challenge = await request<Challenge>(base + '/challenge', {}, token);
  const verified = await request<AccessToken>(base + '/verify', { challenge_id: challenge.id, code }, token);
  return verified.access_token;
}

async function sessionCall(name: 'start_erp_session' | 'erp_session_status', token: string) {
  const rows = await request<Session[]>('/rest/v1/rpc/' + name, {}, token);
  const session = rows[0];
  if (!session || !Number.isFinite(Date.parse(session.expires_at)) || !Number.isFinite(Date.parse(session.warn_at))) {
    return null;
  }
  return session;
}

export const startSession = (token: string) => sessionCall('start_erp_session', token);
export const sessionStatus = (token: string) => sessionCall('erp_session_status', token);
export const logout = (token: string) => request<void>('/auth/v1/logout?scope=local', undefined, token);
