import { createHash } from 'node:crypto';
import { fold } from '@home/server-kit';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma.service';

export type SourceKind = 'PROJECT_DOC' | 'LAW' | 'HANDBOOK' | 'CATALOG';
export interface SourceDraft {
  ref: string; kind: SourceKind; title: string; projectCode: string | null; href: string; validFrom: Date | null; validTo: Date | null;
  security: 'PUBLIC' | 'INTERNAL' | 'RESTRICTED'; status: 'LOADED' | 'EXPIRED' | 'INELIGIBLE'; reason: string; chunks: string[];
}

const CHUNK = 1000;
/** Dates as the Khối writes them, so «29/07/2026» in a question finds the paper. */
const vn = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : '');
/** Cut at line breaks so a chunk never splits an article mid-sentence when it can be helped. */
export function cut(text: string, size = CHUNK): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    for (let piece = line; piece; piece = piece.slice(size)) {
      const part = piece.slice(0, size);
      if (cur && cur.length + part.length + 1 > size) { out.push(cur); cur = ''; }
      cur = cur ? `${cur}\n${part}` : part;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const expiredAt = (validTo: Date | null, today: Date) => !!validTo && validTo <= today;

/** What the assistant may quote: approved register entries, verified laws, the handbook and the shared catalogues. */
export async function draftSources(prisma: PrismaService, today = new Date()): Promise<SourceDraft[]> {
  const [docs, types, laws, sections, lists] = await Promise.all([
    prisma.projectDocument.findMany({ where: { current: true }, select: { id: true, projectCode: true, code: true, docType: true, number: true, issuedOn: true, issuer: true, summary: true, docStatus: true, validFrom: true, validTo: true, approval: true } }),
    prisma.documentType.findMany({ select: { code: true, name: true } }),
    prisma.lawDocument.findMany({ include: { provisions: { orderBy: { ord: 'asc' } } } }),
    prisma.stdSection.findMany({ include: { requirements: { orderBy: { lineNo: 'asc' } } }, orderBy: { sortOrder: 'asc' } }),
    prisma.codeList.findMany({ include: { items: { orderBy: { sortOrder: 'asc' } } } }),
  ]);
  const typeName = new Map(types.map((t) => [t.code, t.name]));
  const out: SourceDraft[] = [];
  for (const d of docs) {
    const title = `${typeName.get(d.docType) ?? d.docType} ${d.number}`.trim();
    // The face value stays out: a price is «Hạn chế» and never reaches the assistant.
    const text = `${title}${d.issuedOn ? ` ngày ${vn(d.issuedOn)}` : ''}${d.issuer ? ` của ${d.issuer}` : ''}: ${d.summary}. Tình trạng: ${d.docStatus}.`;
    const approved = d.approval === 'APPROVED';
    const expired = d.docStatus === 'Hết hiệu lực' || expiredAt(d.validTo, today);
    out.push({
      ref: `doc:${d.id}`, kind: 'PROJECT_DOC', title, projectCode: d.projectCode, href: `/van-ban?project=${d.projectCode}&id=${d.id}`, validFrom: d.validFrom ?? d.issuedOn, validTo: d.validTo, security: 'INTERNAL',
      status: !approved ? 'INELIGIBLE' : expired ? 'EXPIRED' : 'LOADED', reason: !approved ? 'Văn bản chưa duyệt vào sổ' : expired ? 'Văn bản hết hiệu lực' : '', chunks: approved ? [text] : [],
    });
  }
  for (const l of laws) {
    const verified = !!l.verifiedAt;
    const expired = expiredAt(l.validTo, today);
    const head = `${l.number} ${l.title}`;
    out.push({
      ref: `law:${l.id}`, kind: 'LAW', title: head, projectCode: null, href: `/tra-cuu-phap-luat?id=${l.id}`, validFrom: l.validFrom ?? l.issuedOn, validTo: l.validTo, security: l.docType === 'INTERNAL' ? 'INTERNAL' : 'PUBLIC',
      status: !verified ? 'INELIGIBLE' : expired ? 'EXPIRED' : 'LOADED', reason: !verified ? 'Chưa đối chiếu nguồn chính thức' : expired ? 'Văn bản hết hiệu lực' : '',
      chunks: verified ? l.provisions.flatMap((p) => cut(`${head} — ${p.label}${p.heading ? ` ${p.heading}` : ''}\n${p.content}`)) : [],
    });
  }
  for (const s of sections) {
    const text = [s.body, ...s.requirements.map((r) => `${r.itemNo ? `${r.itemNo} ` : ''}${r.itemName ? `${r.itemName}: ` : ''}${r.content}${r.refCodes.length ? ` (${r.refCodes.join(', ')})` : ''}`)].join('\n');
    out.push({
      ref: `std:${s.id}`, kind: 'HANDBOOK', title: `Sổ tay ${s.code} ${s.title}`, projectCode: null, href: `/tieu-chuan-cat-tuong?section=${s.id}`, validFrom: null, validTo: null, security: 'INTERNAL',
      status: 'LOADED', reason: '', chunks: cut(`${s.code} ${s.title} (trang ${s.pageFrom}–${s.pageTo})\n${text}`),
    });
  }
  for (const l of lists) {
    out.push({
      ref: `md:${l.code}`, kind: 'CATALOG', title: `Danh mục ${l.code} ${l.name}`, projectCode: null, href: `/master-data/${l.mdCode ?? l.code}`, validFrom: null, validTo: null, security: 'INTERNAL',
      status: l.items.length ? 'LOADED' : 'INELIGIBLE', reason: l.items.length ? '' : 'Danh mục chưa có giá trị',
      chunks: cut(`Danh mục ${l.name}:\n${l.items.map((i) => `${i.code} ${i.name}${i.validTo ? ` (hết hiệu lực ${vn(i.validTo)})` : ''}`).join('\n')}`),
    });
  }
  return out;
}

const digestOf = (s: SourceDraft) => createHash('sha1').update(JSON.stringify([s.title, s.status, s.validFrom, s.validTo, s.chunks])).digest('hex');

/** SCR-AI-03 «Chạy lại»: only what changed is cut again; what vanished from the app is marked «Đã gỡ». */
export async function runIndex(prisma: PrismaService, trigger: 'AUTO' | 'REQUEST', requestedById: string | null) {
  const last = await prisma.aiIndexRun.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
  const version = (last?.version ?? 0) + 1;
  const run = await prisma.aiIndexRun.create({ data: { code: `NAP-${String(version).padStart(4, '0')}`, trigger, requestedById, version } });
  const drafts = await draftSources(prisma);
  const have = new Map((await prisma.aiKnowledgeSource.findMany({ select: { id: true, ref: true, digest: true, status: true } })).map((s) => [s.ref, s]));
  let added = 0, deferred = 0, errors = 0;
  for (const s of drafts) {
    const digest = digestOf(s);
    const old = have.get(s.ref);
    have.delete(s.ref);
    if (old?.digest === digest) continue;
    try {
      await prisma.$transaction(async (tx) => {
        const data = { kind: s.kind, title: s.title, projectCode: s.projectCode, href: s.href, validFrom: s.validFrom, validTo: s.validTo, security: s.security, status: s.status, reason: s.reason, chunkCount: s.chunks.length, digest, indexedAt: new Date(), search: fold(`${s.title} ${s.ref}`) };
        const src = await tx.aiKnowledgeSource.upsert({ where: { ref: s.ref }, create: { ref: s.ref, ...data }, update: data });
        await tx.aiKnowledgeChunk.deleteMany({ where: { sourceId: src.id } });
        const prefix = s.ref.split(':')[0].toUpperCase();
        if (s.chunks.length) await tx.aiKnowledgeChunk.createMany({ data: s.chunks.map((text, position) => ({ sourceId: src.id, code: `${prefix}-${src.id.slice(0, 6).toUpperCase()}-${position + 1}`, position, text, search: fold(text) })) });
      });
      if (s.status === 'INELIGIBLE') deferred++;
      else added++;
    } catch {
      errors++;
    }
  }
  const gone = [...have.values()].filter((s) => s.status !== 'REMOVED');
  if (gone.length) {
    await prisma.aiKnowledgeChunk.deleteMany({ where: { sourceId: { in: gone.map((s) => s.id) } } });
    await prisma.aiKnowledgeSource.updateMany({ where: { id: { in: gone.map((s) => s.id) } }, data: { status: 'REMOVED', reason: 'Bản ghi gốc không còn', chunkCount: 0, digest: '' } });
  }
  const [sources, chunks] = await Promise.all([prisma.aiKnowledgeSource.count({ where: { status: { in: ['LOADED', 'EXPIRED'] } } }), prisma.aiKnowledgeChunk.count({ where: { active: true } })]);
  return prisma.aiIndexRun.update({ where: { id: run.id }, data: { added, removed: gone.length, deferred, errors, sources, chunks, finishedAt: new Date() } });
}

export interface Passage { chunkId: string; sourceId: string; code: string; title: string; kind: string; href: string; text: string; expired: boolean }

const STOP = new Set('la cua va cho cac nhung mot nao gi bao nhieu the nhu voi trong tren duoc khong co da dang se den tu khi thi ve hay hoac theo ra vao de nay do ai'.split(' '));
/** Pairs of neighbouring syllables («tam ung», «hoan ung»): Vietnamese words are two syllables, and single syllables match everywhere. */
export const pairs = (q: string) => {
  const s = fold(q).split(/[^a-z0-9]+/).filter((w) => w.length > 0);
  return [...new Set(s.slice(1).map((w, i) => `${s[i]} ${w}`))].slice(0, 10);
};

export const terms = (q: string) => [...new Set(fold(q).split(/[^a-z0-9./-]+/).filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 12);

/**
 * Chunks ranked by how many words of the question they hold, among sources valid at the reference date; with
 * `upcomingToo` (the chat) sources not yet in force come too, titled with their start date.
 * Expired sources come back apart so the answer can warn instead of quoting them.
 */
export async function retrieve(prisma: PrismaService, question: string, referenceOn: string, projectCode: string | null, limit = 5, upcomingToo = false): Promise<{ valid: Passage[]; expired: Passage[] }> {
  const words = terms(question);
  if (!words.length) return { valid: [], expired: [] };
  const words2 = pairs(question);
  // Whole words only: as a substring «ung» is in «dung», «tam» in «tâm», and every law outscores the Khối's own rule.
  const word = (w: string) => `\\m${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}\\M`;
  const score = Prisma.join([...words.map((w) => Prisma.sql`(c.search ~ ${word(w)})::int`), ...words2.map((w) => Prisma.sql`3 * (c.search ~ ${word(w)})::int`)], ' + ');
  const rows = await prisma.$queryRaw<(Passage & { score: number; valid_from: Date | null; valid_to: Date | null })[]>`
    SELECT c.id AS "chunkId", s.id AS "sourceId", c.code, s.title, s.kind, s.href, c.text, s.valid_from, s.valid_to, (${score}) AS score, s.status = 'EXPIRED' AS expired
      FROM ai_knowledge_chunk c JOIN ai_knowledge_source s ON s.id = c.source_id
     WHERE c.active AND s.status IN ('LOADED', 'EXPIRED') AND s.security <> 'RESTRICTED'
       AND (s.project_code IS NULL OR s.project_code = ${projectCode})
       AND (${upcomingToo} OR s.valid_from IS NULL OR s.valid_from <= ${referenceOn}::date)
       AND (${score}) >= LEAST(2, ${words.length})
     -- The Khối's own rules go first on a near tie: in its app a question about a rule is first about its rule.
     ORDER BY (${score}) + 2 * (s.security = 'INTERNAL')::int DESC, s.title LIMIT 40`;
  const at = new Date(referenceOn);
  // A rule issued for next year (the Khối's 2027 set) is quoted with the day it takes effect, instead of «not found».
  const upcoming = (r: { valid_from: Date | null }) => !!r.valid_from && r.valid_from > at;
  const marked = rows.map((r) => ({ chunkId: r.chunkId, sourceId: r.sourceId, code: r.code, title: upcoming(r) ? `${r.title} (hiệu lực từ ${r.valid_from!.toISOString().slice(0, 10).split('-').reverse().join('/')})` : r.title, kind: r.kind, href: r.href, text: r.text, expired: r.expired || (!!r.valid_to && r.valid_to <= at) }));
  return { valid: marked.filter((r) => !r.expired).slice(0, limit), expired: marked.filter((r) => r.expired).slice(0, 3) };
}
