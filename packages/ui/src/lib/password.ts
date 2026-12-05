// No 0/O, 1/l/I: a temporary password is often read out or retyped from a screen.
const LETTERS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

/** A temporary password that passes the server's rule (8+ characters, letters and digits). */
export function generatePassword(length = 10): string {
  const all = LETTERS + DIGITS;
  const random = crypto.getRandomValues(new Uint32Array(length));
  const chars = Array.from(random, (n) => all[n % all.length]!);
  chars[random[0]! % length] = LETTERS[random[1]! % LETTERS.length]!;
  const digitAt = (random[0]! + 1 + (random[2]! % (length - 1))) % length;
  chars[digitAt] = DIGITS[random[3]! % DIGITS.length]!;
  return chars.join('');
}
