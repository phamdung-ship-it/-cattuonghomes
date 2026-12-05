import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** Must match apps/api cookies.ts and token.service.ts. */
export const ACCESS_COOKIE = 'home_at';
export const ISSUER = 'erp-for-home';

/**
 * Every value sent under one cookie name. Production sets its cookies for the parent domain, so a browser that signed
 * in there sends them to staging too, under the same names as staging's own; the usual parsers keep only one of them.
 */
export function cookieValues(header: string | null | undefined, name: string): string[] {
  const out: string[] = [];
  for (const pair of (header ?? '').split(';')) {
    const at = pair.indexOf('=');
    if (at < 0 || pair.slice(0, at).trim() !== name) continue;
    const raw = pair.slice(at + 1).trim();
    try { out.push(decodeURIComponent(raw)); } catch { out.push(raw); }
  }
  return out;
}
export const AUDIENCE = 'erp-for-home';

export interface AccessClaims {
  sub: string;
  sid: string;
  emp: string | null;
  name: string;
  admin: boolean;
  /** Position codes held today, own and delegated. */
  positions: string[];
  /** Title of the first of them, shown under the user's name. */
  title?: string | null;
  /** Feature permissions those positions grant; the API checks them on every call. */
  perms: string[];
}

export type TokenVerifier = (token: string) => Promise<AccessClaims>;

export function createTokenVerifier(jwks: string | JWTVerifyGetKey): TokenVerifier {
  const keys = typeof jwks === 'string' ? createRemoteJWKSet(new URL(jwks)) : jwks;
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['RS256'] });
    return payload as unknown as AccessClaims;
  };
}

export function holdsAny(claims: AccessClaims, ...codes: string[]): boolean {
  return (claims.positions ?? []).some((p) => codes.includes(p));
}

/** An admin passes every check, so a right added after their token was issued still works. */
export function can(claims: AccessClaims, ...perms: string[]): boolean {
  return claims.admin || (claims.perms ?? []).some((p) => perms.includes(p));
}
