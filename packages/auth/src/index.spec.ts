import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AUDIENCE, createTokenVerifier, holdsAny, ISSUER } from './index';

async function setup() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const verify = createTokenVerifier(createLocalJWKSet({ keys: [jwk] }));
  const sign = (claims: object, opts: { issuer?: string; audience?: string } = {}) =>
    new SignJWT({ ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject('u1')
      .setIssuer(opts.issuer ?? ISSUER)
      .setAudience(opts.audience ?? AUDIENCE)
      .setExpirationTime('5m')
      .sign(privateKey);
  return { verify, sign };
}

describe('createTokenVerifier', () => {
  it('accepts its own token and exposes the positions held', async () => {
    const { verify, sign } = await setup();
    const claims = await verify(await sign({ name: 'Kế toán trưởng', positions: ['HOME-FIN-01'] }));
    expect(claims.sub).toBe('u1');
    expect(holdsAny(claims, 'HOME-BOD-01', 'HOME-FIN-01')).toBe(true);
    expect(holdsAny(claims, 'HOME-FIN-02')).toBe(false);
  });

  it('rejects a token from another issuer or for another audience', async () => {
    const { verify, sign } = await setup();
    await expect(verify(await sign({}, { issuer: 'someone-else' }))).rejects.toThrow();
    await expect(verify(await sign({}, { audience: 'other' }))).rejects.toThrow();
  });
});
