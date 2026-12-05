import { describe, expect, it } from 'vitest';
import { generatePassword } from '../src/lib/password';

describe('generatePassword', () => {
  it('always passes the server rule and skips look-alike characters', () => {
    for (let i = 0; i < 2000; i++) {
      const p = generatePassword();
      expect(p).toMatch(/^(?=.*[A-Za-z])(?=.*\d).{8,72}$/);
      expect(p).not.toMatch(/[0O1lI]/);
    }
  });
});
