import type { PrismaService } from '../prisma.service';
import { plain, PREAMBLE } from './laws';

export interface Source { n: number; lawId: string; number: string; title: string; label: string; heading: string; excerpt: string; score: number }

const STOP = new Set(['cua', 'cho', 'cac', 'nhung', 'duoc', 'khong', 'trong', 'theo', 'thi', 'la', 'va', 'voi', 'nay', 'khi', 'nao', 'gi', 'co', 'phai', 'mot', 'hay', 'hoac', 'neu', 've', 'tai', 'tu', 'den', 'ra', 'vao', 'bao', 'nhieu', 'the', 'sao', 'nhu']);

/** Words of a question worth searching: two-word phrases first («hợp đồng», «đặt cọc»), then single words, no stop words. */
export function terms(question: string): string[] {
  const words = question.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}/.-]+/gu, ' ').split(' ').filter((w) => w.length >= 2);
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`).filter((p) => !p.split(' ').every((w) => STOP.has(plain(w))));
  const singles = words.filter((w) => w.length >= 3 && !STOP.has(plain(w)));
  return [...new Set([...pairs, ...singles])].slice(0, 12);
}

/** Ranks by how many distinct terms an article holds, phrases counting double; accents are forgiven. */
export function rank<T extends { content: string; heading: string }>(rows: T[], ts: string[]): (T & { score: number })[] {
  const keys = ts.map((t) => ({ t: plain(t), w: t.includes(' ') ? 2 : 1 }));
  return rows
    .map((r) => {
      const text = plain(`${r.heading} ${r.content}`);
      return { ...r, score: keys.reduce((s, k) => s + (text.includes(k.t) ? k.w : 0), 0) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * The library articles that bear on a question, numbered for the AI to cite as [n]. Only verified texts reach people outside
 * Pháp chế, so only they are offered unless the caller keeps the library.
 */
export async function findSources(db: PrismaService, question: string, opts: { all: boolean; limit?: number }): Promise<Source[]> {
  const ts = terms(question);
  if (!ts.length) return [];
  const rows = await db.lawProvision.findMany({
    where: {
      label: { not: PREAMBLE },
      document: opts.all ? {} : { verifiedAt: { not: null } },
      OR: ts.flatMap((t) => [{ content: { contains: t, mode: 'insensitive' as const } }, { heading: { contains: t, mode: 'insensitive' as const } }]),
    },
    select: { label: true, heading: true, content: true, document: { select: { id: true, number: true, title: true } } },
    take: 400,
  });
  return rank(rows, ts)
    .slice(0, opts.limit ?? 8)
    .map((r, i) => ({ n: i + 1, lawId: r.document.id, number: r.document.number, title: r.document.title, label: r.label, heading: r.heading, excerpt: r.content.slice(0, 1500), score: r.score }));
}

export const sourceFacts = (sources: Source[]) =>
  sources.map((s) => `[${s.n}] ${s.number} – ${s.title}, ${s.label}${s.heading ? `. ${s.heading}` : ''}:\n${s.excerpt}`).join('\n\n');

/** The [n] markers an answer actually uses, in order, limited to the sources given. */
export function cited(answer: string, sources: Source[]): Source[] {
  const used = [...new Set([...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))];
  return used.map((n) => sources.find((s) => s.n === n)).filter((s): s is Source => !!s);
}
