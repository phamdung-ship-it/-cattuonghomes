import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendDocx, writeDocx, type DocxBlock } from '../common/docx';
import { DocumentReader } from '../intake/reader';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { LawBulletin, Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { BULLETIN_STATUS, cleanComparison, cleanDrafts, cleanItems, COMPARE_CHANGE, oldArticle, type CompareRow, DRAFT_KINDS, draftStatus, matchFields, MAX_BULLETIN_ITEMS, type BulletinDraft, type BulletinItem } from './bulletin';

export const BULLETIN_RULE = 'LEGAL_BULLETIN';
const link = (id: string) => `/ban-tin-phap-luat/${id}`;
const editLink = (id: string) => `/ban-tin-phap-luat/quan-ly/${id}`;

class CreateDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) title?: string;
  @IsArray() @ArrayMaxSize(MAX_BULLETIN_ITEMS) @IsUUID('all', { each: true }) lawChangeIds!: string[];
  @IsArray() @ArrayMaxSize(MAX_BULLETIN_ITEMS) @IsUUID('all', { each: true }) lawIds!: string[];
  @IsArray() @ArrayMaxSize(MAX_BULLETIN_ITEMS) @IsUUID('all', { each: true }) draftIds!: string[];
}

class EditDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) intro?: string;
  @IsArray() items!: unknown[];
  @IsArray() drafts!: unknown[];
}

class NoteDto {
  @Transform(lines) @IsString() @Length(3, 1000) note!: string;
}

/**
 * Legal spec v3 §1 «Bản tin pháp luật»: Pháp chế (`legal.records`) picks new texts from «Văn bản mới phát hiện», the law library
 * and the drafts marked for it, writes each up, and sends the issue to the head of Pháp chế through the approval matrix
 * (`LEGAL_BULLETIN`). As in CTG One, approval and publishing are two steps: the head approves, then Pháp chế publishes and
 * every active account hears; who opened it is counted. A correction is a new version that replaces the old one only once
 * it is itself published.
 */
@Controller('legal/bulletins')
@UseGuards(AccessTokenGuard)
export class LegalBulletinsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    approvals.onApproved(BULLETIN_RULE, async (r) => {
      const b = await this.prisma.lawBulletin.findFirst({ where: { approvalId: r.id, status: 'PENDING' } });
      if (!b) return;
      await this.prisma.lawBulletin.update({ where: { id: b.id }, data: { status: 'APPROVED', approvedAt: new Date(), returnNote: '' } });
      await this.notifications.notify([b.createdById], { title: `Bản tin đã được duyệt, chờ phát hành: ${b.code}`, link: editLink(b.id) });
    });
  }

  /** CTG One phatHanh: Pháp chế publishes an approved issue; it reaches everyone in the app and by e-mail (spec v3 §1.5). */
  @Post(':id/publish')
  @HttpCode(200)
  async publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy bản tin.');
    if (b.status !== 'APPROVED') throw new ConflictException(b.status === 'PUBLISHED' ? 'Bản tin đã phát hành.' : 'Bản tin chưa được duyệt.');
    const [done] = await this.prisma.$transaction([
      this.prisma.lawBulletin.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: req.auth.sub } }),
      ...(b.correctsId ? [this.prisma.lawBulletin.updateMany({ where: { id: b.correctsId, status: 'PUBLISHED' }, data: { status: 'SUPERSEDED' } })] : []),
      this.prisma.lawDraft.updateMany({ where: { id: { in: (b.drafts as unknown as BulletinDraft[]).map((d) => d.draftId) } }, data: { inBulletin: false } }),
    ]);
    if (!done.count) throw new ConflictException('Bản tin đã phát hành.');
    const everyone = (await this.prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })).map((u) => u.id);
    const title = b.correctsId ? `Bản tin pháp luật đính chính: ${b.title}` : `Bản tin pháp luật: ${b.title}`;
    await this.notifications.notify(everyone, { title, link: link(b.id) }, { subject: title, text: mailText(b) });
    return { ok: true, recipients: everyone.length };
  }

  @Get()
  async list(@Req() req: AuthedRequest, @Query('manage') manage?: string) {
    await this.catchUp();
    const editor = can(req.auth, 'legal.records');
    const all = editor && manage === '1';
    const rows = await this.prisma.lawBulletin.findMany({
      where: all ? { status: { not: 'CANCELLED' } } : { status: 'PUBLISHED' },
      include: { reads: { select: { userId: true } } },
      orderBy: [{ publishedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      take: 500,
    });
    const recipients = all ? await this.prisma.user.count({ where: { status: 'ACTIVE' } }) : 0;
    const names = all ? await this.names(rows.map((r) => r.createdById)) : new Map<string, string>();
    return {
      canManage: editor,
      items: rows.map((b) => ({
        id: b.id, code: b.code, title: b.title, intro: b.intro.slice(0, 300), status: b.status, statusLabel: BULLETIN_STATUS[b.status] ?? b.status, version: b.version,
        items: (b.items as unknown[]).length, drafts: (b.drafts as unknown[]).length, publishedAt: b.publishedAt, createdAt: b.createdAt, returned: !!b.returnNote,
        seen: b.reads.some((r) => r.userId === req.auth.sub), ...(all && { reads: b.reads.length, recipients, createdBy: names.get(b.createdById) ?? '' }),
      })),
    };
  }

  /** What may go into an issue: texts detected or entered in the last `days`, and drafts marked for the newsletter or still open. */
  @Get('candidates')
  async candidates(@Req() req: AuthedRequest, @Query('days', new ParseIntPipe({ optional: true })) daysQ?: number) {
    this.editor(req);
    const days = Math.min(Math.max(daysQ ?? 30, 1), 366);
    const since = new Date(Date.now() - days * 86_400_000);
    const [fields, changes, laws, drafts, published] = await Promise.all([
      this.prisma.legalField.findMany({ orderBy: { ord: 'asc' } }),
      this.prisma.lawChange.findMany({ where: { review: 'ACCEPTED', status: { not: 'NO_IMPACT' }, OR: [{ createdAt: { gte: since } }, { issuedOn: { gte: since } }, { effectiveOn: { gte: since } }] }, orderBy: { createdAt: 'desc' } }),
      this.prisma.lawDocument.findMany({ where: { OR: [{ createdAt: { gte: since } }, { validFrom: { gte: since } }] }, orderBy: { issuedOn: { sort: 'desc', nulls: 'last' } } }),
      this.prisma.lawDraft.findMany({ where: { OR: [{ inBulletin: true }, { status: 'OPEN' }] }, orderBy: { commentDue: { sort: 'asc', nulls: 'last' } } }),
      this.prisma.lawBulletin.findMany({ where: { status: { in: ['PUBLISHED', 'SUPERSEDED'] } }, select: { items: true, drafts: true } }),
    ]);
    const used = new Set(published.flatMap((p) => [...(p.items as unknown as BulletinItem[]).flatMap((i) => [i.lawChangeId, i.lawId]), ...(p.drafts as unknown as BulletinDraft[]).map((d) => d.draftId)]).filter(Boolean));
    const watched = new Set(fields.filter((f) => f.watched).map((f) => f.code));
    const label = (codes: string[]) => codes.map((c) => fields.find((f) => f.code === c)?.name ?? c).join(', ');
    const tag = (codes: string[]) => ({ field: label(codes), watched: !codes.length || codes.some((c) => watched.has(c)) });
    const t = today();
    return {
      days,
      items: [
        ...changes.map((c) => ({ kind: 'CHANGE' as const, id: c.id, number: c.number, title: c.title, issuedOn: day(c.issuedOn), effectiveOn: day(c.effectiveOn), verified: true, used: used.has(c.id), ...tag(matchFields(`${c.title} ${c.summary}`, fields)) })),
        ...laws.map((l) => ({ kind: 'LAW' as const, id: l.id, number: l.number, title: l.title, issuedOn: day(l.issuedOn), effectiveOn: day(l.validFrom), verified: !!l.verifiedAt, used: used.has(l.id), ...tag(matchFields(l.title, fields)) })),
        ...drafts
          .filter((d) => d.inBulletin || draftStatus(d.status, day(d.commentDue), t) === 'OPEN')
          .map((d) => ({ kind: 'DRAFT' as const, id: d.id, number: DRAFT_KINDS[d.kind] ?? d.kind, title: d.title, issuedOn: day(d.postedOn), effectiveOn: day(d.commentDue), verified: true, used: used.has(d.id), marked: d.inBulletin, ...tag(d.fields) })),
      ],
    };
  }

  @Post()
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    this.editor(req);
    if (dto.lawChangeIds.length + dto.lawIds.length + dto.draftIds.length === 0) throw new BadRequestException('Chọn ít nhất một văn bản.');
    if (dto.lawChangeIds.length + dto.lawIds.length > MAX_BULLETIN_ITEMS) throw new BadRequestException(`Một bản tin có tối đa ${MAX_BULLETIN_ITEMS} văn bản.`);
    const [fields, departments, changes, laws, drafts] = await Promise.all([
      this.prisma.legalField.findMany({ orderBy: { ord: 'asc' } }),
      this.prisma.department.findMany({ select: { code: true, name: true } }),
      this.prisma.lawChange.findMany({ where: { id: { in: dto.lawChangeIds } } }),
      this.prisma.lawDocument.findMany({ where: { id: { in: dto.lawIds } } }),
      this.prisma.lawDraft.findMany({ where: { id: { in: dto.draftIds } } }),
    ]);
    // Who must hear of it: the departments set on the fields the text falls in (Cấu hình theo dõi).
    const who = (codes: string[]) => [...new Set(fields.filter((f) => codes.includes(f.code)).flatMap((f) => f.departments))].map((c) => departments.find((d) => d.code === c)?.name ?? c).join(', ');
    const items: BulletinItem[] = [
      ...changes.map((c) => ({
        lawChangeId: c.id, lawId: null, number: c.number, title: c.title, issuedOn: day(c.issuedOn), effectiveOn: day(c.effectiveOn),
        headline: c.title, summary: c.summary, points: [], impact: c.impact, advice: '', departments: who(matchFields(`${c.title} ${c.summary}`, fields)),
      })),
      ...laws.map((l) => ({
        lawChangeId: null, lawId: l.id, number: l.number, title: l.title, issuedOn: day(l.issuedOn), effectiveOn: day(l.validFrom),
        headline: l.title, summary: l.note, points: [], impact: '', advice: '', departments: who(matchFields(l.title, fields)),
      })),
    ];
    const draftRows: BulletinDraft[] = drafts.map((d) => ({
      draftId: d.id, title: d.title, kind: DRAFT_KINDS[d.kind] ?? d.kind, agency: d.agency, field: d.fields.map((c) => fields.find((f) => f.code === c)?.name ?? c).join(', '),
      commentDue: day(d.commentDue), sourceUrl: d.sourceUrl, headline: d.title, summary: d.summary,
    }));
    const code = await this.nextCode();
    const b = await this.prisma.lawBulletin.create({
      data: {
        code, title: dto.title || `Bản tin pháp luật ngày ${today().split('-').reverse().join('/')}`, items: items as unknown as Prisma.InputJsonValue,
        drafts: draftRows as unknown as Prisma.InputJsonValue, createdById: req.auth.sub,
      },
    });
    return { id: b.id, code };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const editor = can(req.auth, 'legal.records');
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b || (!editor && !['PUBLISHED', 'SUPERSEDED'].includes(b.status))) throw new NotFoundException('Không tìm thấy bản tin.');
    if (b.status === 'PUBLISHED') {
      const now = new Date();
      await this.prisma.lawBulletinRead.upsert({ where: { bulletinId_userId: { bulletinId: id, userId: req.auth.sub } }, create: { bulletinId: id, userId: req.auth.sub }, update: { lastAt: now, count: { increment: 1 } } });
    }
    const [newer, steps, stats] = await Promise.all([
      this.prisma.lawBulletin.findFirst({ where: { correctsId: id, status: 'PUBLISHED' }, select: { id: true, title: true } }),
      editor && b.approvalId ? this.prisma.approvalStep.findMany({ where: { requestId: b.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [],
      editor && b.publishedAt ? this.readers(id) : null,
    ]);
    return {
      id: b.id, code: b.code, title: b.title, intro: b.intro, items: b.items as unknown as BulletinItem[], drafts: b.drafts as unknown as BulletinDraft[],
      status: b.status, statusLabel: BULLETIN_STATUS[b.status] ?? b.status, version: b.version, correctsId: b.correctsId, correction: b.correction, returnNote: b.returnNote,
      publishedAt: b.publishedAt, createdAt: b.createdAt, createdBy: (await this.names([b.createdById])).get(b.createdById) ?? '', newer, steps, stats,
      can: { edit: editor && b.status === 'DRAFT', submit: editor && b.status === 'DRAFT', remove: editor && b.status === 'DRAFT', correct: editor && b.status === 'PUBLISHED', publish: editor && b.status === 'APPROVED' },
    };
  }

  @Put(':id')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(EditDto)) dto: EditDto, @Req() req: AuthedRequest) {
    this.editor(req);
    await this.draft(id);
    await this.prisma.lawBulletin.update({
      where: { id },
      data: { title: dto.title, intro: dto.intro ?? '', items: cleanItems(dto.items) as unknown as Prisma.InputJsonValue, drafts: cleanDrafts(dto.drafts) as unknown as Prisma.InputJsonValue },
    });
    return { ok: true };
  }

  @Post(':id/submit')
  @HttpCode(200)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.draft(id);
    const items = b.items as unknown as BulletinItem[];
    if (!items.length && !(b.drafts as unknown[]).length) throw new ConflictException('Bản tin chưa có văn bản nào.');
    // Spec v3: a text from the library goes out only once a second person has checked it against the official copy.
    const lawIds = items.map((i) => i.lawId).filter((x): x is string => !!x);
    const unchecked = lawIds.length ? await this.prisma.lawDocument.findMany({ where: { id: { in: lawIds }, verifiedAt: null }, select: { number: true } }) : [];
    if (unchecked.length) throw new ConflictException(`Còn văn bản chưa xác minh: ${unchecked.map((u) => u.number).join(', ')}. Xác minh ở Tra cứu pháp luật hoặc bỏ khỏi bản tin.`);
    const round = (await this.prisma.approvalRequest.count({ where: { docRef: { startsWith: `LEGAL_BULLETIN/${b.code}/` } } })) + 1;
    const request = await this.approvals.submit({
      ruleCode: BULLETIN_RULE, docRef: `LEGAL_BULLETIN/${b.code}/${round}`, title: `${b.code} · ${b.title}`.slice(0, 300), link: editLink(id), amount: 0, createdById: req.auth.sub, payload: { bulletinId: id },
    });
    await this.prisma.lawBulletin.update({ where: { id }, data: { status: 'PENDING', approvalId: request.id } });
    return { ok: true };
  }

  /** A published issue is corrected by a new version; the old one stays visible until the correction is approved. */
  @Post(':id/correct')
  async correct(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b || b.status !== 'PUBLISHED') throw new ConflictException('Chỉ đính chính bản tin đang phát hành.');
    if (await this.prisma.lawBulletin.count({ where: { correctsId: id, status: { in: ['DRAFT', 'PENDING', 'APPROVED'] } } })) throw new ConflictException('Bản tin này đã có bản đính chính đang soạn.');
    const copy = await this.prisma.lawBulletin.create({
      data: { code: `${b.code.replace(/\/\d+$/, '')}/${b.version + 1}`, title: b.title, intro: b.intro, items: b.items as Prisma.InputJsonValue, drafts: b.drafts as Prisma.InputJsonValue, version: b.version + 1, correctsId: id, correction: dto.note, createdById: req.auth.sub },
    });
    return { id: copy.id };
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.editor(req);
    await this.draft(id);
    await this.prisma.lawBulletin.delete({ where: { id } });
    return { ok: true };
  }

  /** BT-yyyy-nnnn; a correction is «BT-yyyy-nnnn/2», so the running number is read up to the slash. */
  private async nextCode() {
    const head = `BT-${today().slice(0, 4)}-`;
    const rows = await this.prisma.lawBulletin.findMany({ where: { code: { startsWith: head } }, select: { code: true } });
    const top = Math.max(0, ...rows.map((r) => parseInt(r.code.slice(head.length), 10) || 0));
    return `${head}${String(top + 1).padStart(4, '0')}`;
  }

  /**
   * «Jessica viết bản tin»: every item still without a summary, key points, impact or advice gets a first write-up from the
   * text itself (the library articles, or what Công báo says of it). Pháp chế edits it before sending; nothing is published.
   */
  @Post(':id/ai')
  @HttpCode(200)
  async ai(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy bản tin.');
    if (b.status !== 'DRAFT') throw new ConflictException('Chỉ viết lại bản nháp.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: viết bản tin bằng tay.');
    const items = b.items as unknown as BulletinItem[];
    const out: BulletinItem[] = [];
    for (const it of items) {
      if (it.summary.trim() && it.points.length && it.impact.trim() && it.advice.trim()) { out.push(it); continue; }
      const text = it.lawId
        ? (await this.prisma.lawProvision.findMany({ where: { documentId: it.lawId }, orderBy: { ord: 'asc' }, select: { label: true, heading: true, content: true } })).map((p) => `${p.label}. ${p.heading}\n${p.content}`).join('\n\n').slice(0, 40_000)
        : '';
      const a = await this.reader.brief({
        job: 'You write the legal newsletter of a Vietnamese real-estate developer for staff who are not lawyers. From the text below only, write the item. Name article numbers when you rely on them; never invent a date or a figure.',
        facts: [`Văn bản: ${it.number} – ${it.title}`, it.issuedOn && `Ban hành: ${it.issuedOn}`, it.effectiveOn && `Hiệu lực: ${it.effectiveOn}`, it.summary && `Tóm tắt có sẵn: ${it.summary}`, text && `Nội dung:\n${text}`].filter(Boolean).join('\n'),
        sections: [
          { key: 'summary', ask: 'two or three sentences on what the text changes.' },
          { key: 'points', ask: 'three to six key points, one per line starting with «- ».', list: true },
          { key: 'impact', ask: 'what it means for a real-estate developer and its sales, construction and finance work.' },
          { key: 'advice', ask: 'what staff should do now, short.' },
        ],
      });
      out.push({
        ...it,
        summary: it.summary.trim() || (a.summary ?? '').slice(0, 4000),
        points: it.points.length ? it.points : (a.points ?? '').split('\n').map((l) => l.replace(/^[-•]\s*/, '').trim()).filter(Boolean).slice(0, 8),
        impact: it.impact.trim() || (a.impact ?? '').slice(0, 4000),
        advice: it.advice.trim() || (a.advice ?? '').slice(0, 4000),
      });
    }
    const intro = b.intro.trim() || (out.length ? `Bản tin tổng hợp ${out.length} văn bản pháp luật mới${(b.drafts as unknown as BulletinDraft[]).length ? ` và ${(b.drafts as unknown as BulletinDraft[]).length} dự thảo đang lấy ý kiến` : ''} liên quan đến hoạt động của Khối.` : '');
    await this.prisma.lawBulletin.update({ where: { id }, data: { items: out as unknown as Prisma.InputJsonValue, intro } });
    return { items: out, intro };
  }

  /** «Gửi email»: the published issue e-mailed again to every active account with an address. */
  @Post(':id/email')
  @HttpCode(200)
  async email(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b || b.status !== 'PUBLISHED') throw new ConflictException('Chỉ gửi email bản tin đã phát hành.');
    const people = await this.prisma.user.findMany({ where: { status: 'ACTIVE', email: { not: null } }, select: { id: true } });
    await this.notifications.notify(people.map((u) => u.id), { title: `Bản tin pháp luật: ${b.title}`, link: link(b.id) }, { subject: `Bản tin pháp luật: ${b.title}`, text: mailText(b) });
    return { sent: people.length };
  }

  /**
   * «Bảng so sánh quy định cũ – mới» of one item: the old texts are those the library links to this one (or whose numbers it
   * names); the AI lists the changes article by article, and the old wording is copied from the library, never rewritten.
   */
  @Post(':id/items/:index/compare')
  @HttpCode(200)
  async compare(@Param('id', ParseUUIDPipe) id: string, @Param('index', ParseIntPipe) index: number, @Req() req: AuthedRequest) {
    this.editor(req);
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b || b.status !== 'DRAFT') throw new ConflictException('Chỉ so sánh trong bản nháp.');
    const items = b.items as unknown as BulletinItem[];
    const it = items[index];
    if (!it?.lawId) throw new ConflictException('Mục này không gắn văn bản trong kho tra cứu.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI: lập bảng so sánh bằng tay.');
    const law = await this.prisma.lawDocument.findUnique({ where: { id: it.lawId }, include: { provisions: { orderBy: { ord: 'asc' } }, acting: { select: { toId: true } } } });
    if (!law) throw new NotFoundException('Không tìm thấy văn bản.');
    const text = `${law.title}\n${law.provisions.map((p) => `${p.label}${p.heading ? `. ${p.heading}` : ''}\n${p.content}`).join('\n')}`.slice(0, 32_000);
    const named = [...new Set([...text.matchAll(/(?:sửa đổi|bổ sung|thay thế|bãi bỏ)[^.;\n]{0,80}?(\d{1,4}\/\d{4}\/[A-ZĐa-zđ0-9-]+)/giu)].map((m) => m[1]))].slice(0, 8);
    const old = await this.prisma.lawDocument.findMany({ where: { id: { not: law.id }, OR: [{ id: { in: law.acting.map((a) => a.toId) } }, { number: { in: named } }] }, take: 4, include: { provisions: { orderBy: { ord: 'asc' }, select: { label: true, heading: true, content: true } } } });
    const a = await this.reader.brief({
      job: 'You compare a new Vietnamese legal text with the old one it amends or replaces, for the legal newsletter of a real-estate developer. Work article by article. Never invent an article number.',
      facts: [`Văn bản MỚI ${law.number}:\n${text}`, old.length ? `Văn bản CŨ trong kho:\n${old.map((o) => `- ${o.number} – ${o.title}; các điều: ${o.provisions.map((p) => p.label).join(', ').slice(0, 1500) || '(chưa có toàn văn)'}`).join('\n')}` : `Số hiệu văn bản cũ tìm thấy: ${named.join(', ') || 'không có'}.`].join('\n\n'),
      sections: [
        { key: 'relation', ask: 'exactly one of REPLACES_ALL, AMENDS_PART, REPEALS, GUIDES, NEW.' },
        { key: 'rows', ask: 'one change per line, exactly «Điều mới | AMENDED, ADDED, REPEALED, REPLACED or NEW | Điều cũ kèm số hiệu văn bản cũ, hoặc — | nội dung mới tóm tắt | tác động»; at most 20 lines.' },
        { key: 'confidence', ask: 'HIGH, MEDIUM or LOW.' },
      ],
    });
    const rows: CompareRow[] = (a.rows ?? '').split('\n').map((l) => l.replace(/^[-•*]\s*/, '').split('|').map((x) => x.trim())).filter((x) => x.length >= 4).slice(0, 20).map(([newArticle, change, oldRef, newText, impact]) => {
      const found = oldRef && oldRef !== '—' ? oldArticle(old, oldRef) : null;
      return { newArticle, change: COMPARE_CHANGE[change] ? change : 'AMENDED', oldRef: oldRef === '—' ? '' : oldRef, oldText: found?.text ?? '', newText: newText ?? '', impact: impact ?? '', oldLawId: found?.lawId ?? null };
    });
    const warnings: string[] = [];
    const missing = named.filter((n) => !old.some((o) => o.number === n));
    if (missing.length) warnings.push(`Văn bản cũ ${missing.join(', ')} chưa có trong kho: các dòng liên quan chưa đối chiếu được nội dung cũ.`);
    if (!old.length && !named.length) warnings.push('Không xác định được văn bản bị tác động: cột «quy định cũ» chưa đối chiếu.');
    for (const o of old) if (!o.provisions.length) warnings.push(`Văn bản cũ ${o.number} chưa có toàn văn trong kho.`);
    if (rows.some((r) => r.oldRef && !r.oldText) && old.some((o) => o.provisions.length)) warnings.push('Một số điều cũ Jessica nêu không có trong toàn văn kho: kiểm lại số điều.');
    const compare = cleanComparison({ relation: (a.relation ?? '').trim(), confidence: (a.confidence ?? '').trim(), oldLaws: old.map((o) => ({ id: o.id, number: o.number, hasText: o.provisions.length > 0 })), rows, warnings });
    items[index] = { ...it, compare };
    await this.prisma.lawBulletin.update({ where: { id }, data: { items: items as unknown as Prisma.InputJsonValue } });
    return compare;
  }

  /** «Xuất Word»: the issue as people read it, for e-mail or print. */
  @Get(':id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const editor = can(req.auth, 'legal.records');
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b || (!editor && !['PUBLISHED', 'SUPERSEDED'].includes(b.status))) throw new NotFoundException('Không tìm thấy bản tin.');
    const vn = (d: string | null) => (d ? d.split('-').reverse().join('/') : '');
    const blocks: DocxBlock[] = [
      { kind: 'p', text: 'BẢN TIN PHÁP LUẬT', bold: true, align: 'center', size: 15 },
      { kind: 'p', text: `${b.code} · ${b.title}${b.publishedAt ? ` · phát hành ${b.publishedAt.toLocaleDateString('vi-VN')}` : ''}`, italic: true, align: 'center' },
      ...(b.correction ? [{ kind: 'p' as const, text: `Đính chính: ${b.correction}`, italic: true }] : []),
      ...(b.intro ? [{ kind: 'p' as const, text: b.intro }] : []),
    ];
    (b.items as unknown as BulletinItem[]).forEach((it, i) => {
      blocks.push({ kind: 'p', text: `${i + 1}. ${it.headline}`, bold: true, indent: false });
      blocks.push({ kind: 'p', text: [it.number, it.issuedOn && `ban hành ${vn(it.issuedOn)}`, it.effectiveOn && `hiệu lực ${vn(it.effectiveOn)}`].filter(Boolean).join(' · '), italic: true });
      if (it.summary) blocks.push({ kind: 'p', text: it.summary });
      for (const pt of it.points) blocks.push({ kind: 'p', text: `- ${pt}` });
      if (it.impact) blocks.push({ kind: 'p', text: `Tác động: ${it.impact}` });
      if (it.advice) blocks.push({ kind: 'p', text: `Khuyến nghị: ${it.advice}` });
      if (it.departments) blocks.push({ kind: 'p', text: `Bộ phận cần lưu ý: ${it.departments}`, italic: true });
      if (it.compare?.rows.length) blocks.push({ kind: 'table', header: true, widths: [2, 2, 4, 4, 3], rows: [['Điều (mới)', 'Thay đổi', 'Quy định cũ', 'Quy định mới', 'Tác động'], ...it.compare.rows.map((r) => [r.newArticle, `${COMPARE_CHANGE[r.change] ?? r.change}${r.oldRef ? `\n${r.oldRef}` : ''}`, r.oldText || (r.change === 'NEW' ? '—' : 'Chưa đối chiếu được'), r.newText, r.impact])] });
    });
    const drafts = b.drafts as unknown as BulletinDraft[];
    if (drafts.length) {
      blocks.push({ kind: 'p', text: 'DỰ THẢO ĐANG LẤY Ý KIẾN', bold: true, indent: false });
      blocks.push({ kind: 'table', header: true, widths: [5, 3, 2, 4], rows: [['Dự thảo', 'Cơ quan', 'Hạn góp ý', 'Nội dung'], ...drafts.map((d) => [d.title, d.agency, vn(d.commentDue), d.summary.slice(0, 600)])] });
    }
    sendDocx(res, `Ban-tin-${b.code}`, writeDocx({ blocks, foot: 'Phòng Pháp chế' }));
  }

  private editor(req: AuthedRequest) {
    if (!can(req.auth, 'legal.records')) throw new ForbiddenException('Chỉ Pháp chế lập bản tin.');
  }

  private async draft(id: string): Promise<LawBulletin> {
    const b = await this.prisma.lawBulletin.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy bản tin.');
    if (b.status !== 'DRAFT') throw new ConflictException(b.status === 'PENDING' ? 'Bản tin đang chờ duyệt, không sửa được.' : b.status === 'APPROVED' ? 'Bản tin đã duyệt, chờ phát hành, không sửa được.' : 'Bản tin đã phát hành. Dùng «Đính chính» để sửa.');
    return b;
  }

  private async readers(id: string) {
    const [users, reads] = await Promise.all([
      this.prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
      this.prisma.lawBulletinRead.findMany({ where: { bulletinId: id } }),
    ]);
    const by = new Map(reads.map((r) => [r.userId, r]));
    return {
      recipients: users.length,
      seen: users.filter((u) => by.has(u.id)).map((u) => ({ id: u.id, name: u.fullName, firstAt: by.get(u.id)!.firstAt, count: by.get(u.id)!.count })),
      unseen: users.filter((u) => !by.has(u.id)).map((u) => ({ id: u.id, name: u.fullName })),
    };
  }

  private async names(ids: string[]) {
    return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }

  /** The head refusing an issue (with a reason) hands it back as a draft. */
  private async catchUp() {
    const waiting = await this.prisma.lawBulletin.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalId: true, createdById: true, code: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) {
      if (!w.approvalId || !gone.has(w.approvalId)) continue;
      const refused = await this.prisma.approvalStep.findFirst({ where: { requestId: w.approvalId, status: 'REJECTED' }, select: { note: true } });
      await this.prisma.lawBulletin.update({ where: { id: w.id }, data: { status: 'DRAFT', approvalId: null, returnNote: refused?.note ?? 'Đã rút về để sửa.' } });
    }
  }
}

/** The issue as plain text for the e-mail: headline, summary, points and advice of each text, then the drafts. */
export function mailText(b: { title: string; intro: string; items: unknown; drafts: unknown }): string {
  const items = b.items as BulletinItem[], drafts = b.drafts as BulletinDraft[];
  return [
    b.title, b.intro,
    ...items.map((it, i) => [`${i + 1}. ${it.headline}`, it.summary, ...it.points.map((p) => `- ${p}`), it.advice && `Khuyến nghị: ${it.advice}`].filter(Boolean).join('\n')),
    drafts.length ? `Dự thảo đang lấy ý kiến:\n${drafts.map((d) => `- ${d.title}${d.commentDue ? ` (hạn góp ý ${d.commentDue.split('-').reverse().join('/')})` : ''}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}
