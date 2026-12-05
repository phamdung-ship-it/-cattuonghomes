import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { LegalImpact } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { today } from './common';

export const IMPACT_STATUS: Record<string, string> = { DRAFT: 'Đang lập', SUBMITTED: 'Chờ xác nhận', RETURNED: 'Bị trả lại', CONFIRMED: 'Đã xác nhận' };
export const ITEM_KINDS: Record<string, string> = { DUTY: 'Nghĩa vụ tuân thủ', RECORD: 'Giấy phép', DATA: 'Dữ liệu cá nhân, phần mềm, AI', TEMPLATE: 'Mẫu hợp đồng / văn bản', LETTER: 'Văn bản nội bộ' };
export const PRIORITY: Record<string, string> = { URGENT: 'Khẩn', HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' };
export const ITEM_STATUS: Record<string, string> = { PROPOSED: 'Đề xuất', CONFIRMED: 'Đã xác nhận', SKIPPED: 'Bỏ qua', DONE: 'Đã xử lý' };
const HEAD = 'HOME-ADM-01';
const LINK: Record<string, (id: string) => string> = { DUTY: (id) => `/ho-so-phap-ly?duty=${id}`, RECORD: (id) => `/giay-phep?mo=${id}`, DATA: (id) => `/du-lieu-ca-nhan?id=${id}`, TEMPLATE: () => '/thu-vien-mau', LETTER: (id) => `/kho-van-ban?id=${id}` };

class ImpactDto {
  @Transform(trim) @IsString() @Length(3, 400) title!: string;
  @IsOptional() @IsUUID() lawId?: string | null;
  // free text: the changed law's number and title as cited, not a kind of anything.
  @Transform(trim) @IsString() @Length(2, 500) source!: string;
  @Transform(lines) @IsString() @Length(3, 8000) changeSummary!: string;
  @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 8000) recommendations?: string;
  /** «Đưa sẵn các đối tượng có liên hệ vào danh sách». */
  @IsOptional() @IsBoolean() withRelated?: boolean;
}

class ItemDto {
  @IsIn(Object.keys(ITEM_KINDS)) kind!: string;
  @IsUUID() refId!: string;
  @Transform(lines) @IsString() @Length(2, 2000) reason!: string;
  @IsIn(Object.keys(PRIORITY)) priority!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) action?: string;
}

class ItemEditDto {
  @IsOptional() @Transform(lines) @IsString() @Length(2, 2000) reason?: string;
  @IsOptional() @IsIn(Object.keys(PRIORITY)) priority?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) action?: string;
  @IsOptional() @IsIn(Object.keys(ITEM_STATUS)) status?: string;
}

class NoteDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

/**
 * CTG One SCR-P06-02 «Cảnh báo liên thông & đánh giá tác động»: Pháp chế assesses a changed law, lists the duties,
 * licences and data activities it touches with the reason, priority and plan, sends it for confirmation, and the head of
 * Pháp chế confirms it as a material alert — only then do the leaders see it (KT15).
 */
@Controller('legal/impacts')
@Need('legal.view')
export class LegalImpactsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const legal = can(req.auth, 'legal.records');
    const [rows, laws] = await Promise.all([
      this.prisma.legalImpact.findMany({ where: legal ? {} : { status: 'CONFIRMED' }, include: { items: { select: { priority: true, status: true } } }, orderBy: { createdAt: 'desc' } }),
      // «Văn bản mới đã kiểm duyệt, chưa có đánh giá tác động»: verified in the last 90 days and never assessed.
      legal ? this.prisma.lawDocument.findMany({ where: { verifiedAt: { gte: new Date(addDays(today(), -90)) } }, select: { id: true, number: true, title: true, validFrom: true }, orderBy: { verifiedAt: 'desc' } }) : Promise.resolve([]),
    ]);
    const names = await this.names(rows.flatMap((r) => [r.createdById, r.confirmedById]));
    const assessed = new Set(rows.map((r) => r.lawId));
    return {
      canEdit: legal, canConfirm: req.auth.positions.includes(HEAD) || !!req.auth.admin, statuses: IMPACT_STATUS, priorities: PRIORITY, kinds: ITEM_KINDS, itemStatuses: ITEM_STATUS,
      suggestions: laws.filter((l) => !assessed.has(l.id)).map((l) => ({ ...l, validFrom: day(l.validFrom) })),
      items: rows.map(({ items, ...r }) => ({
        ...this.view(r), createdBy: names.get(r.createdById) ?? '', confirmedBy: r.confirmedById ? names.get(r.confirmedById) ?? '' : null,
        objects: items.filter((i) => i.status !== 'SKIPPED').length, high: items.filter((i) => i.status !== 'SKIPPED' && (i.priority === 'URGENT' || i.priority === 'HIGH')).length,
      })),
    };
  }

  /** Law texts to assess, by number or title. */
  @Get('laws')
  async laws(@Query('q') q = '') {
    if (q.trim().length < 2) return [];
    const rows = await this.prisma.lawDocument.findMany({ where: { OR: [{ number: { contains: q.trim(), mode: 'insensitive' } }, { title: { contains: q.trim(), mode: 'insensitive' } }] }, select: { id: true, number: true, title: true, validFrom: true }, take: 20 });
    return rows.map((r) => ({ ...r, validFrom: day(r.validFrom) }));
  }

  /** The records that cite the law in their legal basis — a link to check, not an impact yet. */
  @Get('related')
  async relatedOf(@Query('lawId') lawId: string) {
    if (!lawId) return [];
    const law = await this.prisma.lawDocument.findUnique({ where: { id: lawId }, select: { id: true, number: true } });
    return law ? this.related(law) : [];
  }

  @Get(':id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.legalImpact.findUnique({ where: { id }, include: { items: { orderBy: [{ priority: 'asc' }, { label: 'asc' }] } } });
    if (!r) throw new NotFoundException('Không tìm thấy đánh giá tác động.');
    const legal = can(req.auth, 'legal.records');
    if (!legal && r.status !== 'CONFIRMED') throw new ForbiddenException('Đánh giá chưa được xác nhận.');
    const head = req.auth.positions.includes(HEAD) || !!req.auth.admin;
    const names = await this.names([r.createdById, r.confirmedById, ...r.items.map((i) => i.confirmedById)]);
    const law = r.lawId ? await this.prisma.lawDocument.findUnique({ where: { id: r.lawId }, select: { id: true, number: true } }) : null;
    const open = r.status === 'DRAFT' || r.status === 'RETURNED';
    return {
      ...this.view(r), createdBy: names.get(r.createdById) ?? '', confirmedBy: r.confirmedById ? names.get(r.confirmedById) ?? '' : null,
      candidates: legal && open && law ? (await this.related(law)).filter((c) => !r.items.some((i) => i.kind === c.kind && i.refId === c.refId)) : [],
      items: r.items.map((i) => ({ ...i, kindLabel: ITEM_KINDS[i.kind], priorityLabel: PRIORITY[i.priority], statusLabel: ITEM_STATUS[i.status], link: LINK[i.kind]!(i.refId), confirmedBy: i.confirmedById ? names.get(i.confirmedById) ?? '' : null })),
      history: ((r.history as { versionNo: number; at: string }[]) ?? []).map((h) => ({ versionNo: h.versionNo, at: h.at })),
      can: { edit: legal && open, submit: legal && open, confirm: head && r.status === 'SUBMITTED' && r.createdById !== req.auth.sub, mark: legal && r.status !== 'CONFIRMED', handle: legal && r.status === 'CONFIRMED', revise: legal && r.status === 'CONFIRMED' },
    };
  }

  @Post()
  @Need('legal.records')
  async create(@Body(body(ImpactDto)) dto: ImpactDto, @Req() req: AuthedRequest) {
    const law = dto.lawId ? await this.prisma.lawDocument.findUnique({ where: { id: dto.lawId }, select: { id: true, number: true } }) : null;
    if (dto.lawId && !law) throw new BadRequestException('Không tìm thấy văn bản pháp luật.');
    const related = dto.withRelated && law ? await this.related(law) : [];
    const r = await this.prisma.legalImpact.create({
      data: {
        code: await nextCode(this.prisma.legalImpact, 'DGTD'), title: dto.title, lawId: dto.lawId ?? null, source: dto.source, changeSummary: dto.changeSummary, effectiveOn: dto.effectiveOn ? new Date(dto.effectiveOn) : null,
        recommendations: dto.recommendations ?? '', createdById: req.auth.sub, items: { create: related.map((c) => ({ kind: c.kind, refId: c.refId, label: c.label, reason: c.reason })) },
      },
    });
    return { id: r.id, objects: related.length };
  }

  @Patch(':id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ImpactDto)) dto: ImpactDto) {
    const r = await this.find(id);
    if (r.status !== 'DRAFT' && r.status !== 'RETURNED') throw new ConflictException('Đánh giá đã gửi xác nhận, không sửa được.');
    await this.prisma.legalImpact.update({ where: { id }, data: { title: dto.title, source: dto.source, changeSummary: dto.changeSummary, effectiveOn: dto.effectiveOn ? new Date(dto.effectiveOn) : null, recommendations: dto.recommendations ?? '' } });
    return { id };
  }

  @Delete(':id')
  @Need('legal.records')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.status === 'CONFIRMED') throw new ConflictException('Đánh giá đã xác nhận không xoá được.');
    await this.prisma.legalImpact.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/items')
  @Need('legal.records')
  async addItem(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemDto)) dto: ItemDto) {
    const r = await this.find(id);
    if (r.status === 'CONFIRMED') throw new ConflictException('Đánh giá đã xác nhận.');
    const label = await this.label(dto.kind, dto.refId);
    if (!label) throw new BadRequestException('Không tìm thấy hồ sơ.');
    await this.prisma.legalImpactItem.create({ data: { ...dto, action: dto.action ?? '', label, impactId: id } }).catch(() => { throw new ConflictException('Hồ sơ này đã có trong danh sách.'); });
    return { ok: true };
  }

  /** Reason, priority, plan; «Xác nhận bị ảnh hưởng» / «Bỏ qua» before confirmation, «Đã xử lý» after. */
  @Patch('items/:itemId')
  @Need('legal.records')
  async editItem(@Param('itemId', ParseUUIDPipe) itemId: string, @Body(body(ItemEditDto)) dto: ItemEditDto, @Req() req: AuthedRequest) {
    const i = await this.prisma.legalImpactItem.findUnique({ where: { id: itemId }, include: { impact: { select: { status: true } } } });
    if (!i) throw new NotFoundException('Không tìm thấy đối tượng.');
    const confirmed = i.impact.status === 'CONFIRMED';
    if (confirmed && (dto.reason || dto.priority || dto.action !== undefined || (dto.status && dto.status !== 'DONE'))) throw new ConflictException('Đánh giá đã xác nhận: chỉ ghi «Đã xử lý».');
    if (!confirmed && dto.status === 'DONE') throw new ConflictException('Chỉ ghi «Đã xử lý» sau khi đánh giá được xác nhận.');
    await this.prisma.legalImpactItem.update({ where: { id: itemId }, data: { ...dto, ...(dto.status === 'CONFIRMED' && { confirmedById: req.auth.sub }) } });
    return { ok: true };
  }

  /**
   * CTG One suaCanhBao on a confirmed assessment: a new version to edit and confirm again. The confirmed one is kept in
   * the history with its list; the list carries over without the skipped lines and goes back to «Đề xuất», except lines
   * already handled.
   */
  @Post(':id/revise')
  @HttpCode(200)
  @Need('legal.records')
  async revise(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.legalImpact.findUnique({ where: { id }, include: { items: true } });
    if (!r) throw new NotFoundException('Không tìm thấy đánh giá tác động.');
    if (r.status !== 'CONFIRMED') throw new ConflictException('Chỉ lập phiên bản mới cho đánh giá đã xác nhận.');
    const { items, history, ...content } = r;
    await this.prisma.$transaction([
      this.prisma.legalImpactItem.deleteMany({ where: { impactId: id, status: 'SKIPPED' } }),
      this.prisma.legalImpactItem.updateMany({ where: { impactId: id, status: 'CONFIRMED' }, data: { status: 'PROPOSED', confirmedById: null } }),
      this.prisma.legalImpact.update({
        where: { id },
        data: { status: 'DRAFT', confirmedById: null, confirmedAt: null, returnNote: '', versionNo: r.versionNo + 1, history: [...((history as unknown[]) ?? []), { versionNo: r.versionNo, at: new Date().toISOString(), by: req.auth.sub, content, items }] as never },
      }),
    ]);
    return { ok: true, versionNo: r.versionNo + 1 };
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Need('legal.records')
  async submit(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.find(id);
    if (r.status !== 'DRAFT' && r.status !== 'RETURNED') throw new ConflictException('Đánh giá đã gửi xác nhận.');
    await this.prisma.legalImpact.update({ where: { id }, data: { status: 'SUBMITTED', returnNote: '' } });
    await this.notifications.notify(await this.notifications.holdersOf(HEAD), { title: `Chờ xác nhận cảnh báo: ${r.title}`.slice(0, 200), link: `/canh-bao-lien-thong?mo=${id}` });
    return { ok: true };
  }

  /** «Xác nhận cảnh báo trọng yếu»: the head of Pháp chế, not the author; the leaders see it from then on. */
  @Post(':id/confirm')
  @HttpCode(200)
  @Need('legal.records')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp xác nhận cảnh báo.');
    const r = await this.find(id);
    if (r.status !== 'SUBMITTED') throw new ConflictException('Đánh giá chưa gửi xác nhận.');
    if (r.createdById === req.auth.sub) throw new ForbiddenException('Người lập không tự xác nhận.');
    await this.prisma.legalImpact.update({ where: { id }, data: { status: 'CONFIRMED', confirmedById: req.auth.sub, confirmedAt: new Date() } });
    return { ok: true };
  }

  @Post(':id/return')
  @HttpCode(200)
  @Need('legal.records')
  async sendBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp trả lại đánh giá.');
    if (!dto.note || dto.note.length < 5) throw new BadRequestException('Ghi rõ lý do trả lại.');
    const r = await this.find(id);
    if (r.status !== 'SUBMITTED') throw new ConflictException('Đánh giá chưa gửi xác nhận.');
    await this.prisma.legalImpact.update({ where: { id }, data: { status: 'RETURNED', returnNote: dto.note } });
    await this.notifications.notify([r.createdById], { title: `Đánh giá bị trả lại: ${r.title}`.slice(0, 200), body: dto.note, link: `/canh-bao-lien-thong?mo=${id}` });
    return { ok: true };
  }

  private view(r: LegalImpact) {
    return { ...r, effectiveOn: day(r.effectiveOn), statusLabel: IMPACT_STATUS[r.status] };
  }

  private async find(id: string) {
    const r = await this.prisma.legalImpact.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy đánh giá tác động.');
    return r;
  }

  private async names(ids: (string | null)[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  /** Duties, licence conditions, data activities, contract templates and internal documents that cite the law. */
  private async related({ id, number }: { id: string; number: string }) {
    const has = { contains: number, mode: 'insensitive' as const };
    const [duties, conditions, licences, data, templates, letters] = await Promise.all([
      this.prisma.complianceTask.findMany({ where: { closedAt: null, OR: [{ basis: has }, { description: has }, { basisRefs: { array_contains: [{ lawId: id }] } }] }, select: { id: true, code: true, title: true } }),
      this.prisma.legalCondition.findMany({ where: { basis: has, record: { revoked: false } }, select: { title: true, record: { select: { id: true, name: true } } } }),
      this.prisma.legalRecord.findMany({ where: { revoked: false, conditionsText: has }, select: { id: true, name: true } }),
      this.prisma.dataActivity.findMany({ where: { retiredAt: null, OR: [{ legalBasis: has }, { obligations: has }] }, select: { id: true, code: true, title: true } }),
      this.prisma.contractTemplate.findMany({ where: { status: { not: 'RETIRED' }, active: true, body: has }, select: { id: true, code: true, name: true, version: true } }),
      this.prisma.letter.findMany({ where: { direction: 'OUT', numberedAt: { not: null }, supersededById: null, OR: [{ subject: has }, { body: has }, { summary: has }] }, select: { id: true, number: true, subject: true } }),
    ]);
    const out = new Map<string, { kind: string; refId: string; kindLabel: string; label: string; reason: string }>();
    for (const d of duties) out.set(`DUTY:${d.id}`, { kind: 'DUTY', refId: d.id, kindLabel: ITEM_KINDS.DUTY!, label: [d.code, d.title].filter(Boolean).join(' – '), reason: `Căn cứ của nghĩa vụ dẫn chiếu ${number}` });
    for (const c of conditions) out.set(`RECORD:${c.record.id}`, { kind: 'RECORD', refId: c.record.id, kindLabel: ITEM_KINDS.RECORD!, label: c.record.name, reason: `Điều kiện «${c.title}» dẫn chiếu ${number}` });
    for (const l of licences) if (!out.has(`RECORD:${l.id}`)) out.set(`RECORD:${l.id}`, { kind: 'RECORD', refId: l.id, kindLabel: ITEM_KINDS.RECORD!, label: l.name, reason: `Điều kiện ghi trên giấy phép dẫn chiếu ${number}` });
    for (const a of data) out.set(`DATA:${a.id}`, { kind: 'DATA', refId: a.id, kindLabel: ITEM_KINDS.DATA!, label: `${a.code} – ${a.title}`, reason: `Cơ sở xử lý dẫn chiếu ${number}` });
    for (const t of templates) out.set(`TEMPLATE:${t.id}`, { kind: 'TEMPLATE', refId: t.id, kindLabel: ITEM_KINDS.TEMPLATE!, label: `${t.code} v${t.version} – ${t.name}`, reason: `Nội dung mẫu dẫn chiếu ${number}` });
    for (const l of letters) out.set(`LETTER:${l.id}`, { kind: 'LETTER', refId: l.id, kindLabel: ITEM_KINDS.LETTER!, label: [l.number, l.subject].filter(Boolean).join(' – '), reason: `Văn bản nội bộ dẫn chiếu ${number}` });
    return [...out.values()];
  }

  private async label(kind: string, id: string) {
    if (kind === 'DUTY') { const d = await this.prisma.complianceTask.findUnique({ where: { id }, select: { code: true, title: true } }); return d && [d.code, d.title].filter(Boolean).join(' – '); }
    if (kind === 'RECORD') return (await this.prisma.legalRecord.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
    if (kind === 'TEMPLATE') { const t = await this.prisma.contractTemplate.findUnique({ where: { id }, select: { code: true, name: true, version: true } }); return t && `${t.code} v${t.version} – ${t.name}`; }
    if (kind === 'LETTER') { const l = await this.prisma.letter.findUnique({ where: { id }, select: { number: true, subject: true } }); return l && [l.number, l.subject].filter(Boolean).join(' – '); }
    const a = await this.prisma.dataActivity.findUnique({ where: { id }, select: { code: true, title: true } });
    return a && `${a.code} – ${a.title}`;
  }
}
