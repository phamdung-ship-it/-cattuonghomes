export interface AuthConfig {
  privateKeyPem: string;
  keyId: string;
  accessTokenMinutes: number;
  refreshTokenDays: number;
  maxFailed: number;
  lockMinutes: number;
  cookieDomain: string | undefined;
  cookieSecure: boolean;
}

export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

export function authConfigFromEnv(env = process.env): AuthConfig {
  const privateKeyPem = (env.AUTH_PRIVATE_KEY ?? '').replace(/\\n/g, '\n');
  if (!privateKeyPem.includes('PRIVATE KEY')) {
    throw new Error('AUTH_PRIVATE_KEY is missing or not a PEM private key');
  }
  return {
    privateKeyPem,
    keyId: env.AUTH_KEY_ID || 'home-1',
    accessTokenMinutes: Number(env.ACCESS_TOKEN_MINUTES || 15),
    refreshTokenDays: Number(env.REFRESH_TOKEN_DAYS || 30),
    maxFailed: Number(env.AUTH_MAX_FAILED || 5),
    lockMinutes: Number(env.AUTH_LOCK_MINUTES || 15),
    cookieDomain: env.COOKIE_DOMAIN || undefined,
    cookieSecure: env.COOKIE_SECURE === 'true',
  };
}
