import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';

const log = new Logger('AiKey');
let stored = '';

/** A key saved on the web wins over OPENAI_API_KEY, so the Khối can change it without a redeploy. */
export const aiKey = () => stored || process.env.OPENAI_API_KEY || '';
export const aiKeySource = (): 'web' | 'env' | 'none' => (stored ? 'web' : process.env.OPENAI_API_KEY ? 'env' : 'none');
export const aiBase = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com').replace(/\/$/, '').replace(/\/v1$/, '');

// Sealed so a database dump does not hand out the key; rotating AUTH_PRIVATE_KEY means typing the key again.
const secret = () => createHash('sha256').update(process.env.AUTH_PRIVATE_KEY ?? '').digest();

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed: string): string {
  const raw = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', secret(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

export function useAiKey(plain: string) {
  stored = plain;
}

export async function loadAiKey(db: Pick<PrismaClient, 'aiSetting'>) {
  const row = await db.aiSetting.findUnique({ where: { id: 1 } }).catch(() => null);
  try {
    stored = row?.apiKey ? unseal(row.apiKey) : '';
  } catch {
    stored = '';
    log.warn('The AI key saved on the web cannot be opened (auth key changed?); using OPENAI_API_KEY.');
  }
}
