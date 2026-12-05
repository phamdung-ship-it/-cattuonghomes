import { Inject, Injectable } from '@nestjs/common';
import { createHash, createPublicKey, randomBytes, type KeyObject } from 'crypto';
import { exportJWK, importPKCS8, jwtVerify, SignJWT, type JWK } from 'jose';
import { AUTH_CONFIG, type AuthConfig } from '../config';

export const ISSUER = 'erp-for-home';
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

@Injectable()
export class TokenService {
  private signingKey?: Promise<CryptoKey>;
  private publicJwk?: JWK;
  private verifyKey?: KeyObject;

  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) {}

  private key(): Promise<CryptoKey> {
    return (this.signingKey ??= importPKCS8(this.config.privateKeyPem, 'RS256'));
  }

  async signAccess(claims: AccessClaims): Promise<string> {
    const { sub, ...rest } = claims;
    return new SignJWT({ ...rest })
      .setProtectedHeader({ alg: 'RS256', kid: this.config.keyId })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.config.accessTokenMinutes}m`)
      .sign(await this.key());
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    // jose 6 verifies with the public half only: a private key imported for signing cannot verify.
    this.verifyKey ??= createPublicKey(this.config.privateKeyPem);
    const { payload } = await jwtVerify(token, this.verifyKey, { issuer: ISSUER, audience: AUDIENCE });
    return payload as unknown as AccessClaims;
  }

  async jwks(): Promise<{ keys: JWK[] }> {
    if (!this.publicJwk) {
      this.verifyKey ??= createPublicKey(this.config.privateKeyPem);
      const jwk = await exportJWK(this.verifyKey);
      this.publicJwk = { ...jwk, kid: this.config.keyId, alg: 'RS256', use: 'sig' };
    }
    return { keys: [this.publicJwk] };
  }

  newRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: hashRefresh(token) };
  }
}

export function hashRefresh(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
