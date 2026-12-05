import type { CookieOptions, Response } from 'express';
import type { AuthConfig } from '../config';
import type { IssuedSession } from './auth.service';

export const ACCESS_COOKIE = 'home_at';
export const REFRESH_COOKIE = 'home_rt';
// The refresh cookie travels only to the endpoints that need it.
const REFRESH_PATH = '/auth';

function base(config: AuthConfig): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, domain: config.cookieDomain };
}

export function setSessionCookies(res: Response, session: IssuedSession, config: AuthConfig): void {
  res.cookie(ACCESS_COOKIE, session.accessToken, { ...base(config), path: '/', maxAge: config.accessTokenMinutes * 60_000 });
  res.cookie(REFRESH_COOKIE, session.refreshToken, { ...base(config), path: REFRESH_PATH, expires: session.refreshExpiresAt });
}

export function clearSessionCookies(res: Response, config: AuthConfig): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(config), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base(config), path: REFRESH_PATH });
}
