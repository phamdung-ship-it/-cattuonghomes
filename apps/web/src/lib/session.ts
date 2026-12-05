import { createTokenVerifier, type AccessClaims } from '@home/auth';

let verifier: ReturnType<typeof createTokenVerifier> | undefined;

/** The signed-in person, or null when no access token sent is valid here (another environment's may come along). */
export async function readSession(tokens: string[]): Promise<AccessClaims | null> {
  verifier ??= createTokenVerifier(process.env.JWKS_URL || 'http://localhost:3040/.well-known/jwks.json');
  for (const token of tokens) {
    try {
      return await verifier(token);
    } catch {
      // try the next one
    }
  }
  return null;
}
