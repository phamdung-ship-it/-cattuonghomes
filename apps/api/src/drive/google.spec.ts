import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readState, signState } from './drive.service';
import { DRIVE_SCOPE, folderIdOf, parseServiceAccount, serviceAccountJwt, TOKEN_URL } from './google';

describe('Google Drive helpers', () => {
  it('signs an RS256 grant the service account key verifies', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = { client_email: 'erp@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
    const jwt = serviceAccountJwt(sa, 1_800_000_000_000);
    const [head, claims, sig] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ iss: sa.client_email, scope: DRIVE_SCOPE, aud: TOKEN_URL, iat: 1_800_000_000, exp: 1_800_003_600 });
    expect(verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(parseServiceAccount(JSON.stringify({ type: 'service_account', ...sa }))).toEqual(sa);
    expect(parseServiceAccount('{"client_email":"a"}')).toBeNull();
    expect(parseServiceAccount('not json')).toBeNull();
  });

  it('takes the folder ID out of whatever link is pasted', () => {
    const id = '1AbC-def_GHIjklMNOpqr';
    expect(folderIdOf(`https://drive.google.com/drive/folders/${id}`)).toBe(id);
    expect(folderIdOf(`https://drive.google.com/drive/u/0/folders/${id}?usp=sharing`)).toBe(id);
    expect(folderIdOf(`https://drive.google.com/open?id=${id}&authuser=0`)).toBe(id);
    expect(folderIdOf(` ${id} `)).toBe(id);
    expect(folderIdOf('0AFbCsharedDrive9')).toBe('0AFbCsharedDrive9');
    expect(folderIdOf('https://example.com/x')).toBeNull();
    expect(folderIdOf('abc')).toBeNull();
  });

  it('accepts only its own OAuth state, before it runs out', () => {
    const state = signState('user-1', 0);
    expect(readState(state, 1000)).toBe('user-1');
    expect(readState(state, 11 * 60_000)).toBeNull();
    expect(readState(state.replace('user-1', 'user-2'), 1000)).toBeNull();
  });
});
