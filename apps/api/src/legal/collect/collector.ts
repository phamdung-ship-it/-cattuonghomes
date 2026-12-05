import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { saveFile } from '../../files/storage';
import { DocumentReader } from '../../intake/reader';
import { day } from '../../schedule/schedule.service';
import { similarity } from '../three-way';
import { PrismaService } from '../../prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { holdersOf } from '../../sale/common';
import { matchFields } from '../bulletin';
import { today } from '../common';
import { failureLabel, fetchBytes } from './fetch';
import { collectFeed } from './gazette';
import { cleanTitle, docKind, draftKind, passedLaw, PORTALS, sessionOf, type Portal, type PortalFile } from './portals';

/** Vietnam time slots, as the customer's server runs them: Công báo posts during office hours. */
export const GAZETTE_SLOTS = ['06:30', '13:30'];
export const DRAFT_SLOTS = ['07:15'];
const TICK_MS = 5 * 60 * 1000;
const LEGAL_SEAT = 'HOME-ADM-02';

/** The slot of `slots` that `now` (Vietnam time) has reached within the last tick, or null. */
export function dueSlot(now: Date, slots: string[], windowMs = TICK_MS): string | null {
  const vn = new Date(now.getTime() + 7 * 3600_000);
  const dayKey = vn.toISOString().slice(0, 10);
  for (const s of slots) {
    const [h, m] = s.split(':').map(Number);
    const at = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), h, m);
    const since = vn.getTime() - at;
    if (since >= 0 && since < windowMs) return `${dayKey}T${s}`;
  }
  return null;
}

export interface GazetteResult { added: number; known: number; skipped: number; detailErrors: number; from: string; error?: string }
export interface SourceResult { source: string; name: string; read: number; added: number; updated: number; files: number; errors: string[]; failure?: string }
export interface DraftsResult { from: string; sources: SourceResult[]; classified: 'AI' | 'KEYWORDS'; linked: number }
const MAX_FILES = 5;
const MIME: Record<string, string> = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip', rar: 'application/vnd.rar' };

/**
 * SCR-P01-01 and SCR-P01-08: collects new texts from Công báo and drafts from the comment portals, on the schedule and on
 * «Quét ngay». A source that fails is recorded and skipped; nothing here may stop the API.
 */
@Injectable()
export class LegalCollector implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(LegalCollector.name);
  private timer?: NodeJS.Timeout;
  private gazette: Promise<GazetteResult> | null = null;
  private drafts: Promise<DraftsResult> | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.LEGAL_COLLECT === 'off') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.log.warn(`legal collect: ${(e as Error).message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick(now = new Date()) {
    const g = dueSlot(now, GAZETTE_SLOTS), d = dueSlot(now, DRAFT_SLOTS);
    // Claimed in the reminder log, so two API instances never scan the same slot twice.
    if (g && (await this.prisma.reminderLog.createMany({ data: [{ key: `law-scan:GAZETTE:${g}` }], skipDuplicates: true })).count) await this.collectGazette('SCHEDULE');
    if (d && (await this.prisma.reminderLog.createMany({ data: [{ key: `law-scan:DRAFTS:${d}` }], skipDuplicates: true })).count) await this.scanDrafts('SCHEDULE');
  }

  get running() {
    return { gazette: !!this.gazette, drafts: !!this.drafts };
  }

  /** A second call while one runs waits for the same run instead of starting another. */
  collectGazette(trigger: 'SCHEDULE' | 'MANUAL', byId?: string): Promise<GazetteResult> {
    this.gazette ??= this.runGazette(trigger, byId).finally(() => (this.gazette = null));
    return this.gazette;
  }

  scanDrafts(trigger: 'SCHEDULE' | 'MANUAL', byId?: string, portals: readonly Portal[] = PORTALS): Promise<DraftsResult> {
    this.drafts ??= this.runDrafts(trigger, byId, portals).finally(() => (this.drafts = null));
    return this.drafts;
  }

  private async runGazette(trigger: string, byId?: string): Promise<GazetteResult> {
    const scan = await this.prisma.lawScan.create({ data: { kind: 'GAZETTE', trigger, byId } });
    const from = scan.startedAt.toISOString();
    let result: GazetteResult = { added: 0, known: 0, skipped: 0, detailErrors: 0, from };
    try {
      const known = new Set((await this.prisma.lawChange.findMany({ where: { source: 'GAZETTE', externalId: { not: null } }, select: { externalId: true } })).map((r) => r.externalId!));
      const got = await collectFeed(known);
      const created = await this.prisma.lawChange.createMany({
        skipDuplicates: true,
        data: got.items.map((x) => ({
          source: 'GAZETTE', externalId: x.externalId, title: x.summary.slice(0, 1000) || x.number || 'Văn bản mới', number: x.number ?? '', summary: x.summary,
          docType: x.docType, issuedOn: x.issuedOn ? new Date(x.issuedOn) : null, effectiveOn: x.effectiveOn ? new Date(x.effectiveOn) : null,
          detailUrl: x.detailUrl, pdfUrl: x.pdfUrl ?? '', docxUrl: x.docxUrl ?? '', detected: x.detected, affects: x.affects, fetchedAt: new Date(), review: 'PENDING', issuer: '',
        })),
      });
      result = { added: created.count, known: known.size, skipped: got.skipped, detailErrors: got.detailErrors, from };
      if (created.count) {
        const people = await holdersOf(this.prisma, LEGAL_SEAT);
        await this.notifications.notify(people, { title: `Công báo: ${created.count} văn bản mới chờ kiểm duyệt`, body: 'Kiểm số hiệu, trích yếu, hiệu lực rồi tiếp nhận hoặc loại.', link: `/phap-luat-moi?from=${encodeURIComponent(from)}` });
      }
    } catch (e) {
      result.error = failureLabel((e as Error).message);
      this.log.warn(`Công báo: ${(e as Error).message}`);
    }
    await this.prisma.lawScan.update({ where: { id: scan.id }, data: { finishedAt: new Date(), result: result as object } });
    return result;
  }

  private async runDrafts(trigger: string, byId: string | undefined, portals: readonly Portal[]): Promise<DraftsResult> {
    const scan = await this.prisma.lawScan.create({ data: { kind: 'DRAFTS', trigger, byId } });
    const fields = await this.prisma.legalField.findMany({ select: { code: true, name: true, keywords: true, watched: true } });
    const watched = new Set(fields.filter((f) => f.watched).map((f) => f.code));
    const stored = new Map((await this.prisma.lawDraft.findMany({ where: { externalId: { not: null } }, select: { id: true, source: true, externalId: true, commentDue: true, autoStatus: true, status: true } })).map((d) => [`${d.source}|${d.externalId}`, d]));
    const t = today();
    const sources: SourceResult[] = [];
    const fresh: { r: SourceResult; d: Awaited<ReturnType<Portal['detail']>>; title: string; fields: string[] }[] = [];
    for (const p of portals) {
      const r: SourceResult = { source: p.code, name: p.name, read: 0, added: 0, updated: 0, files: 0, errors: [] };
      sources.push(r);
      let list;
      try {
        list = await p.list();
      } catch (e) {
        r.failure = failureLabel((e as Error).message);
        r.errors.push((e as Error).message.slice(0, 300));
        continue;
      }
      r.read = list.length;
      for (const item of list) {
        const old = stored.get(`${item.source}|${item.externalId}`);
        try {
          if (old) {
            // Known: only a moved due date (an extension) is taken; the detail page is not opened again.
            const due = old.commentDue?.toISOString().slice(0, 10) ?? null;
            if (item.commentDue && item.commentDue !== due) {
              await this.prisma.lawDraft.update({ where: { id: old.id }, data: { commentDue: new Date(item.commentDue), ...(old.autoStatus && ['OPEN', 'CLOSED'].includes(old.status) && { status: item.commentDue >= t ? 'OPEN' : 'CLOSED' }) } });
              r.updated++;
            }
            continue;
          }
          let d = item;
          try {
            d = await p.detail(item);
          } catch (e) {
            r.errors.push(`Chi tiết ${item.externalId}: ${(e as Error).message}`.slice(0, 300));
          }
          stored.set(`${d.source}|${d.externalId}`, { id: '', source: d.source, externalId: d.externalId, commentDue: null, autoStatus: true, status: 'OPEN' });
          const title = cleanTitle(d.title);
          fresh.push({ r, d, title, fields: matchFields(`${title} ${(d.summary ?? '').slice(0, 600)}`, fields) });
        } catch (e) {
          r.errors.push(`Đọc ${item.externalId}: ${(e as Error).message}`.slice(0, 300));
        }
      }
    }
    const classified = fresh.length ? await this.aiFields(fresh, fields) : 'KEYWORDS';
    const uploader = byId ?? (await holdersOf(this.prisma, LEGAL_SEAT))[0];
    for (const x of fresh) {
      const { r, d, title } = x;
      try {
        const created = await this.prisma.lawDraft.create({
          data: {
            source: d.source, externalId: d.externalId, title: title.slice(0, 500), kind: draftKind(title), docKind: docKind(title), agency: (d.agency ?? '').slice(0, 200),
            fields: x.fields, session: sessionOf(d.title, d.summary), postedOn: d.postedOn ? new Date(d.postedOn) : null,
            commentDue: d.commentDue ? new Date(d.commentDue) : null, status: d.open === false || (d.commentDue && d.commentDue < t) ? 'CLOSED' : 'OPEN',
            sourceUrl: d.url, summary: (d.summary ?? '').slice(0, 8000), files: d.files as object[], autoStatus: true,
          },
        });
        r.added++;
        // Files are kept only for drafts proper in a watched field: comment summaries and unwatched fields stay links.
        if (uploader && docKind(title) === 'DRAFT' && x.fields.some((f) => watched.has(f))) r.files += await this.keepFiles(created.id, d.files, uploader, r);
      } catch (e) {
        r.errors.push(`Ghi ${d.externalId}: ${(e as Error).message}`.slice(0, 300));
      }
    }
    const linked = await this.linkPassed();
    const result: DraftsResult = { from: scan.startedAt.toISOString(), sources, classified, linked };
    await this.prisma.lawScan.update({ where: { id: scan.id }, data: { finishedAt: new Date(), result: result as object } });
    return result;
  }

  /** With an AI provider, the fields of the new drafts are read by the AI in batches; a batch it cannot place keeps the keywords. */
  private async aiFields(fresh: { title: string; d: { summary: string | null }; fields: string[] }[], fields: { code: string; name: string }[]): Promise<'AI' | 'KEYWORDS'> {
    if (!this.reader.configured()) return 'KEYWORDS';
    const codes = new Set(fields.map((f) => f.code));
    let used = false;
    for (let i = 0; i < fresh.length; i += 25) {
      const batch = fresh.slice(i, i + 25);
      const a = await this.reader.brief({
        job: 'You sort draft Vietnamese legal texts into the fields of law a real-estate developer watches. Use only the codes listed.',
        facts: `Lĩnh vực:\n${fields.map((f) => `${f.code}: ${f.name}`).join('\n')}\n\nDự thảo:\n${batch.map((x, j) => `[${j + 1}] ${x.title}. ${(x.d.summary ?? '').slice(0, 400)}`).join('\n')}`,
        sections: [{ key: 'rows', ask: 'one line per draft, exactly «số | mã lĩnh vực, mã lĩnh vực», empty codes when none fits.' }],
      }).catch(() => null);
      for (const line of (a?.rows ?? '').split('\n')) {
        const [n, list] = line.replace(/^[-•*]\s*/, '').split('|').map((s) => s.trim());
        const x = batch[Number(n?.replace(/\D/g, '')) - 1];
        const got = (list ?? '').split(/[,;\s]+/).filter((c) => codes.has(c));
        if (x && got.length) { x.fields = [...new Set(got)].slice(0, 10); used = true; }
      }
    }
    return used ? 'AI' : 'KEYWORDS';
  }

  private async keepFiles(draftId: string, files: PortalFile[], uploader: string, r: SourceResult): Promise<number> {
    let kept = 0;
    for (const f of files.slice(0, MAX_FILES)) {
      try {
        const data = await fetchBytes(f.url);
        const ext = (/\.([a-z0-9]{2,5})$/i.exec(f.name)?.[1] ?? '').toLowerCase();
        const id = randomUUID(), storageKey = randomUUID();
        await saveFile(storageKey, data);
        await this.prisma.storedFile.create({ data: { id, documentId: id, version: 1, storageKey, name: f.name.slice(0, 200), mime: MIME[ext] ?? 'application/octet-stream', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), ownerType: 'lawdraft', ownerId: draftId, uploadedById: uploader } });
        kept++;
      } catch (e) {
        r.errors.push(`Tệp ${f.name}: ${(e as Error).message}`.slice(0, 300));
      }
    }
    return kept;
  }

  /** Drafts the scanner manages, not yet linked, get the library text they became (status «Đã thông qua»). */
  private async linkPassed(): Promise<number> {
    const drafts = await this.prisma.lawDraft.findMany({ where: { lawId: null, autoStatus: true, docKind: 'DRAFT' }, select: { id: true, kind: true, title: true, postedOn: true } });
    if (!drafts.length) return 0;
    const laws = (await this.prisma.lawDocument.findMany({ select: { id: true, docType: true, title: true, issuedOn: true } })).map((l) => ({ ...l, issuedOn: day(l.issuedOn) }));
    let n = 0;
    for (const d of drafts) {
      const lawId = passedLaw({ kind: d.kind, title: d.title, postedOn: day(d.postedOn) }, laws, similarity);
      if (!lawId) continue;
      await this.prisma.lawDraft.update({ where: { id: d.id }, data: { lawId, status: 'PASSED' } });
      n++;
    }
    return n;
  }
}
