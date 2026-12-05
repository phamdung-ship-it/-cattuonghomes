import { base32, codeAt, fromBase32, seal, stepAt, unseal, verify } from './totp';

const secret = base32(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('matches the RFC 6238 test vector', () => {
    expect(codeAt(secret, stepAt(new Date(59_000)), 8)).toBe('94287082');
    expect(codeAt(secret, stepAt(new Date(1_111_111_109_000)), 8)).toBe('07081804');
    expect(fromBase32(secret).toString()).toBe('12345678901234567890');
  });

  it('accepts one step of clock drift and never the same code twice', () => {
    const at = new Date(1_700_000_000_000);
    const code = codeAt(secret, stepAt(at) - 1);
    const step = verify(secret, code, at, null);
    expect(step).toBe(stepAt(at) - 1);
    expect(verify(secret, code, at, step)).toBeNull();
    expect(verify(secret, codeAt(secret, stepAt(at) - 2), at, null)).toBeNull();
  });

  it('seals the secret so only the same key opens it', () => {
    const sealed = seal(secret, 'key-a');
    expect(unseal(sealed, 'key-a')).toBe(secret);
    expect(() => unseal(sealed, 'key-b')).toThrow();
  });
});
