import { randomBytes } from 'node:crypto';
import { fold } from '@home/server-kit';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';

export type AiTask = 'ASK' | 'CHAT' | 'VOICE' | 'STAFF' | 'READ' | 'PROJECT' | 'SCREEN' | 'LETTER' | 'INVOICE' | 'MINUTES' | 'CERTIFICATE' | 'BRIEF' | 'BENCHMARK';
export type Refusal = 'NO_BASIS' | 'PERSONAL_DATA' | 'OUT_OF_SCOPE' | 'QUOTA' | 'NO_KEY';

export interface CallRecord {
  task: AiTask; model: string; status: 'OK' | 'REFUSED' | 'FALLBACK' | 'ERROR'; refusal?: Refusal | null;
  inputTokens?: number; outputTokens?: number; cacheRead?: number; cacheWrite?: number; durationMs?: number;
  userId?: string | null; seat?: string | null; projectCode?: string | null; referenceOn?: string | null;
  question?: string; answer?: string; sources?: Prisma.InputJsonValue; error?: string;
}

type Db = Pick<PrismaClient, 'aiCall' | 'aiModelPrice'>;
let sink: ((c: CallRecord) => Promise<unknown>) | null = null;

/** The reader has no request or database of its own; the app points this at the log once it starts. */
export const setAiSink = (fn: typeof sink) => { sink = fn; };
export const noteAiCall = (c: CallRecord) => { void sink?.(c).catch(() => undefined); };

/** Đồng for one call at the price valid that day; null when the model has no price (shown as «thiếu giá»). */
export async function costOf(db: Pick<PrismaClient, 'aiModelPrice'>, model: string, at: Date, t: { inputTokens?: number; outputTokens?: number; cacheRead?: number; cacheWrite?: number }) {
  const day = new Date(vnDay(at));
  const p = await db.aiModelPrice.findFirst({ where: { model, validFrom: { lte: day }, OR: [{ validTo: null }, { validTo: { gt: day } }] }, orderBy: { validFrom: 'desc' } });
  if (!p || !p.vndRate) return null;
  const usd = ((t.inputTokens ?? 0) * Number(p.priceIn) + (t.outputTokens ?? 0) * Number(p.priceOut) + (t.cacheRead ?? 0) * Number(p.priceCacheRead) + (t.cacheWrite ?? 0) * Number(p.priceCacheWrite)) / 1e6;
  return Math.round(usd * p.vndRate);
}

export async function recordAiCall(db: Db, c: CallRecord) {
  const now = new Date();
  const costVnd = c.model && c.status !== 'REFUSED' ? await costOf(db, c.model, now, c) : null;
  const code = `LT-${vnDay(now).replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const question = maskPersonal(c.question ?? '');
  return db.aiCall.create({
    data: {
      code, task: c.task, model: c.model, status: c.status, refusal: c.refusal ?? null, inputTokens: c.inputTokens ?? 0, outputTokens: c.outputTokens ?? 0,
      cacheRead: c.cacheRead ?? 0, cacheWrite: c.cacheWrite ?? 0, durationMs: c.durationMs ?? 0, costVnd, userId: c.userId ?? null, seat: c.seat ?? null,
      projectCode: c.projectCode ?? null, referenceOn: c.referenceOn ? new Date(c.referenceOn) : null, question, answer: c.answer ?? '', sources: c.sources ?? [], error: c.error ?? '',
      search: fold(`${code} ${question}`),
    },
  });
}

// ID numbers, phone numbers, e-mail and bank accounts are blanked before a question is stored or sent anywhere.
const PII = [/[\w.+-]+@[\w-]+\.[\w.]+/g, /(?<!\d)(?:\+?84|0)\d{9,10}(?!\d)/g, /(?<!\d)\d{9,16}(?!\d)/g];
export const maskPersonal = (text: string) => PII.reduce((t, re) => t.replace(re, '[đã che]'), text);

// TS-AI-DLCN-MAU: a question that asks for people's identity, contacts or the households' list is refused (MD-18).
const ASKS_PERSONAL = /\b(cccd|cmnd|can cuoc|ho chieu|so dien thoai|sdt|email ca nhan|dia chi nha|so tai khoan|tai khoan ngan hang|ngay sinh|so dinh danh|ho ten|ten (cac )?(ho dan|chu ho)|danh sach (cac )?(ho(?! so)|nguoi mua)( dan)?|luong cua)\b/;
export const asksPersonal = (question: string) => ASKS_PERSONAL.test(fold(question));
