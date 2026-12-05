import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, type ListQuery } from '../common/list';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { assertBanOpen } from './ban-data';
import { BOOKING_LABEL } from './bookings.controller';
import { UNIT_STATUS_LABEL, vnToday } from './common';
import { CONTRACT_LABEL } from './contracts.controller';
import { journalRows, totals } from './journal';

const ACCOUNT = /^\d{0,10}$/;
export const CALL_CHANNEL: Record<string, string> = { CALL: 'Gọi điện', ZALO: 'Zalo', SMS: 'SMS', MEET: 'Gặp trực tiếp' };
export const PROMISE_STATUS: Record<string, string> = { PENDING: 'Chờ đến hẹn', KEPT: 'Đã trả đúng hẹn', PARTIAL: 'Trả một phần', BROKEN: 'Không giữ cam kết' };

class EntryDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 60) unitCode!: string;
  @IsDateString({ strict: true }) on!: string;
  @Transform(trim) @IsString() @Length(1, 500) text!: string;
  @Transform(trim) @IsOptional() @IsString() @Matches(ACCOUNT, { message: 'Tài khoản Nợ chỉ gồm chữ số.' }) debitAccount?: string;
  @Transform(trim) @IsOptional() @IsString() @Matches(ACCOUNT, { message: 'Tài khoản Có chỉ gồm chữ số.' }) creditAccount?: string;
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) amount!: number;
  @IsIn(['HOUSE', 'FURNITURE']) part!: 'HOUSE' | 'FURNITURE';
  @Transform(trim) @IsOptional() @IsString() @Length(0, 1000) note?: string;
}

class EntryUpdateDto {
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @Transform(trim) @IsOptional() @IsString() @Length(1, 500) text?: string;
  @Transform(trim) @IsOptional() @IsString() @Matches(ACCOUNT, { message: 'Tài khoản Nợ chỉ gồm chữ số.' }) debitAccount?: string;
  @Transform(trim) @IsOptional() @IsString() @Matches(ACCOUNT, { message: 'Tài khoản Có chỉ gồm chữ số.' }) creditAccount?: string;
  @IsOptional() @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) amount?: number;
  @IsOptional() @IsIn(['HOUSE', 'FURNITURE']) part?: 'HOUSE' | 'FURNITURE';
  @Transform(trim) @IsOptional() @IsString() @Length(0, 1000) note?: string;
}

class NoteDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 60) unitCode!: string;
  @Transform(trim) @IsString() @Length(1, 2000) body!: string;
  @IsOptional() @IsUUID() parentId?: string;
}

class NoteStatusDto {
  @IsIn(['IN_PROGRESS', 'CLOSED']) status!: 'IN_PROGRESS' | 'CLOSED';
}

class CallDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 60) unitCode!: string;
  @IsDateString() calledAt!: string;
  @Transform(trim) @IsString() @Length(1, 500) outcome!: string;
  @IsOptional() @IsDateString({ strict: true }) promisedOn?: string;
  @Transform(trim) @IsOptional() @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsIn(Object.keys(CALL_CHANNEL)) channel?: string;
  @Transform(trim) @IsOptional() @IsString() @Length(0, 200) answeredBy?: string;
  @Transform(trim) @IsOptional() @IsString() @Length(0, 2000) response?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000_000_000) promisedAmount?: number;
  @IsOptional() @IsIn(Object.keys(PROMISE_STATUS)) promiseStatus?: string;
  @Transform(trim) @IsOptional() @IsString() @Length(0, 2000) content?: string;
  @IsOptional() @IsDateString({ strict: true }) nextOn?: string;
}

class PromiseDto {
  @IsIn(Object.keys(PROMISE_STATUS)) promiseStatus!: string;
}

export const NOTE_STATUS: Record<string, string> = { NEW: 'Mới', IN_PROGRESS: 'Đang xử lý', ANSWERED: 'Đã trả lời', CLOSED: 'Đã đóng' };
const SIDE_LABEL: Record<string, string> = { SALES: 'Kinh doanh', FINANCE: 'Kế toán' };
/** Whoever books receipts speaks for Kế toán; everyone else on the sales screens speaks for Kinh doanh. */
// Sales staff may write receipts too (as in the Khối's app), so the accounting side is told by the finance rights.
const finance = (req: AuthedRequest) => can(req.auth, 'fin.cash', 'fin.pay');
const sideOf = (req: AuthedRequest) => (finance(req) ? 'FINANCE' : 'SALES');
const link = (project: string, unit: string) => `/cong-no-khach-hang/so-chi-tiet?project=${encodeURIComponent(project)}&unit=${encodeURIComponent(unit)}`;

/** «Nhật ký chung» and «Sổ chi tiết theo mã căn» of buyer debt, the notes between Kinh doanh and Kế toán, reminder calls. */
@Controller('sale')
export class SaleJournalController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('journal')
  @Need('sale.view')
  async journal(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const rows = await journalRows(this.prisma, vnToday(), { project: q.project || undefined, entity: listParam(q.entity, (await this.entities()).map((e) => e.code)), from: q.from || undefined, to: q.to || undefined, q: q.q });
    const desc = (q.sort ?? 'on:desc').endsWith(':desc');
    const ordered = [...rows].sort((a, b) => (desc ? b.on.localeCompare(a.on) : a.on.localeCompare(b.on)) || a.unitCode.localeCompare(b.unitCode));
    const page = Math.max(0, Math.floor(Number(q.page)) || 0), size = Math.min(100, Math.max(1, Math.floor(Number(q.size)) || 20));
    return {
      items: ordered.slice(page * size, page * size + size), total: rows.length, totals: totals(rows),
      entities: await this.entities(), can: { write: finance(req) },
      openNotes: await this.prisma.saleDebtNote.count({ where: { parentId: null, status: { in: ['NEW', 'IN_PROGRESS'] }, side: { not: sideOf(req) } } }),
    };
  }

  /** Units to pick when writing a line: those on the board and those only in a loaded workbook. Value is «project|unit». */
  @Get('journal/units')
  @Need('sale.view')
  async units(@Query('q') q = '') {
    const term = q.trim();
    const [units, lines] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: term ? { code: { contains: term, mode: 'insensitive' } } : {}, select: { projectCode: true, code: true }, orderBy: { code: 'asc' }, take: 30 }),
      this.prisma.saleLedgerLine.findMany({ where: { section: { not: 'LEASE' }, ...(term && { OR: [{ unitCode: { contains: term, mode: 'insensitive' } }, { customerName: { contains: term, mode: 'insensitive' } }] }) }, select: { projectCode: true, unitCode: true, customerName: true }, orderBy: { unitCode: 'asc' }, take: 30 }),
    ]);
    const out = new Map<string, string>();
    for (const l of lines) out.set(`${l.projectCode}|${l.unitCode}`, `${l.unitCode} · ${l.customerName} (dự án ${l.projectCode})`);
    for (const u of units) if (!out.has(`${u.projectCode}|${u.code}`)) out.set(`${u.projectCode}|${u.code}`, `${u.code} (dự án ${u.projectCode})`);
    return [...out].slice(0, 30).map(([value, label]) => ({ value, label }));
  }

  /** One unit's ledger with its running balance, the header for printing, its notes and calls. */
  @Get('journal/unit')
  @Need('sale.view')
  async unit(@Query('project') project: string, @Query('unit') unit: string, @Req() req: AuthedRequest) {
    if (!project || !unit) throw new BadRequestException('Chọn dự án và mã căn.');
    const rows = await journalRows(this.prisma, vnToday(), { project, unit });
    const known = rows.length || (await this.prisma.saleUnit.count({ where: { projectCode: project, code: unit } }));
    if (!known) throw new NotFoundException(`Không có căn ${unit} ở dự án ${project}.`);
    const [p, notes, calls] = await Promise.all([
      this.prisma.project.findUnique({ where: { code: project }, select: { code: true, name: true, investor: { select: { code: true, name: true, taxCode: true } } } }),
      this.prisma.saleDebtNote.findMany({ where: { projectCode: project, unitCode: unit, parentId: null }, orderBy: { createdAt: 'desc' }, include: { replies: { orderBy: { createdAt: 'asc' } } } }),
      this.prisma.saleDebtCall.findMany({ where: { projectCode: project, unitCode: unit }, orderBy: { calledAt: 'desc' } }),
    ]);
    const names = await this.names([...notes.flatMap((n) => [n.createdById, ...n.replies.map((r) => r.createdById)]), ...calls.map((c) => c.createdById)]);
    const noteView = (n: { id: string; side: string; body: string; status: string; createdById: string; createdAt: Date }) => ({ id: n.id, side: n.side, sideLabel: SIDE_LABEL[n.side], body: n.body, status: n.status, statusLabel: NOTE_STATUS[n.status], by: names.get(n.createdById) ?? '', at: n.createdAt.toISOString(), mine: n.createdById === req.auth.sub });
    const last = rows.at(-1);
    return {
      project: p, unitCode: unit, customer: last?.customer ?? '', contractNo: last?.contractNo ?? '',
      rows: rows, totals: totals(rows), balance: last?.balance ?? 0,
      notes: notes.map((n) => ({ ...noteView(n), replies: n.replies.map(noteView), canMove: n.side !== sideOf(req) && n.status !== 'CLOSED', canClose: n.status !== 'CLOSED' })),
      calls: calls.map((c) => ({
        id: c.id, calledAt: c.calledAt.toISOString(), outcome: c.outcome, promisedOn: day(c.promisedOn), note: c.note, by: names.get(c.createdById) ?? '', mine: c.createdById === req.auth.sub,
        channel: c.channel, channelLabel: CALL_CHANNEL[c.channel] ?? c.channel, answeredBy: c.answeredBy, response: c.response,
        promisedAmount: c.promisedAmount == null ? null : Number(c.promisedAmount), promiseStatus: c.promiseStatus, promiseStatusLabel: PROMISE_STATUS[c.promiseStatus] ?? '',
        content: c.content, nextOn: day(c.nextOn),
      })),
      can: { write: finance(req), call: can(req.auth, 'sale.receipts', 'sale.crm', 'sale.care') },
    };
  }

  @Post('journal')
  @Need('fin.cash', 'fin.pay')
  async create(@Body(body(EntryDto)) dto: EntryDto, @Req() req: AuthedRequest) {
    await this.assertUnit(dto.projectCode, dto.unitCode);
    this.assertAccounts(dto.debitAccount ?? '', dto.creditAccount ?? '');
    await assertBanOpen(this.prisma, dto.projectCode, dto.on, req.auth.sub);
    return this.prisma.saleJournalEntry.create({
      data: { projectCode: dto.projectCode, unitCode: dto.unitCode, on: new Date(dto.on), text: dto.text, debitAccount: dto.debitAccount ?? '', creditAccount: dto.creditAccount ?? '', amount: dto.amount, part: dto.part, note: dto.note ?? '', search: fold(`${dto.unitCode} ${dto.text}`), createdById: req.auth.sub },
    });
  }

  @Patch('journal/:id')
  @Need('fin.cash', 'fin.pay')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(EntryUpdateDto)) dto: EntryUpdateDto, @Req() req: AuthedRequest) {
    const e = await this.prisma.saleJournalEntry.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy dòng nhật ký.');
    this.assertAccounts(dto.debitAccount ?? e.debitAccount, dto.creditAccount ?? e.creditAccount);
    await assertBanOpen(this.prisma, e.projectCode, day(e.on)!, req.auth.sub);
    if (dto.on) await assertBanOpen(this.prisma, e.projectCode, dto.on, req.auth.sub);
    return this.prisma.saleJournalEntry.update({
      where: { id },
      data: { ...dto, ...(dto.on && { on: new Date(dto.on) }), search: fold(`${e.unitCode} ${dto.text ?? e.text}`) },
    });
  }

  @Delete('journal/:id')
  @HttpCode(204)
  @Need('fin.cash', 'fin.pay')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const e = await this.prisma.saleJournalEntry.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy dòng nhật ký.');
    await assertBanOpen(this.prisma, e.projectCode, day(e.on)!, req.auth.sub);
    await this.prisma.saleJournalEntry.delete({ where: { id } });
  }

  /** Open notes for the reader's side: «Trao đổi» on the journal. */
  @Get('debt-notes')
  @Need('sale.view')
  async notes(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const status = listParam(q.status, Object.keys(NOTE_STATUS)) ?? ['NEW', 'IN_PROGRESS', 'ANSWERED'];
    const where = { parentId: null, status: { in: status }, ...(q.side === 'mine' ? { side: sideOf(req) } : { side: { not: sideOf(req) } }), ...(q.q?.trim() && { unitCode: { contains: q.q.trim(), mode: 'insensitive' as const } }) };
    const page = Math.max(0, Math.floor(Number(q.page)) || 0), size = Math.min(100, Math.max(1, Math.floor(Number(q.size)) || 20));
    const [items, total] = await Promise.all([
      this.prisma.saleDebtNote.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page * size, take: size, include: { _count: { select: { replies: true } } } }),
      this.prisma.saleDebtNote.count({ where }),
    ]);
    const names = await this.names(items.map((n) => n.createdById));
    return { items: items.map((n) => ({ id: n.id, projectCode: n.projectCode, unitCode: n.unitCode, side: n.side, sideLabel: SIDE_LABEL[n.side], body: n.body, status: n.status, statusLabel: NOTE_STATUS[n.status], replies: n._count.replies, by: names.get(n.createdById) ?? '', at: n.createdAt.toISOString() })), total };
  }

  @Post('debt-notes')
  @Need('sale.view')
  async note(@Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const side = sideOf(req);
    let parent: { id: string; side: string; status: string; projectCode: string; unitCode: string; parentId: string | null } | null = null;
    if (dto.parentId) {
      parent = await this.prisma.saleDebtNote.findUnique({ where: { id: dto.parentId }, select: { id: true, side: true, status: true, projectCode: true, unitCode: true, parentId: true } });
      if (!parent || parent.parentId) throw new NotFoundException('Không tìm thấy ghi chú để trả lời.');
      if (parent.status === 'CLOSED') throw new ConflictException('Ghi chú đã đóng, mở ghi chú mới.');
      if (parent.projectCode !== dto.projectCode || parent.unitCode !== dto.unitCode) throw new BadRequestException('Câu trả lời phải cùng căn với ghi chú.');
    } else await this.assertUnit(dto.projectCode, dto.unitCode);

    const saved = await this.prisma.saleDebtNote.create({ data: { projectCode: dto.projectCode, unitCode: dto.unitCode, side, body: dto.body, parentId: parent?.id ?? null, createdById: req.auth.sub } });
    if (parent && parent.side !== side) await this.prisma.saleDebtNote.update({ where: { id: parent.id }, data: { status: 'ANSWERED' } });
    if (parent && parent.side === side && parent.status === 'ANSWERED') await this.prisma.saleDebtNote.update({ where: { id: parent.id }, data: { status: 'IN_PROGRESS' } });

    const thread = parent ? await this.prisma.saleDebtNote.findMany({ where: { OR: [{ id: parent.id }, { parentId: parent.id }] }, select: { createdById: true } }) : [];
    const otherSide = side === 'FINANCE' ? await this.salesPeople(dto.projectCode, dto.unitCode) : await this.notifications.holdersWith('fin.cash');
    const to = [...thread.map((t) => t.createdById), ...otherSide].filter((u) => u !== req.auth.sub);
    await this.notifications.notify(to, { title: `${SIDE_LABEL[side]} ${parent ? 'trả lời' : 'hỏi'} về công nợ căn ${dto.unitCode}`, body: dto.body.slice(0, 160), link: link(dto.projectCode, dto.unitCode) });
    return saved;
  }

  @Patch('debt-notes/:id')
  @Need('sale.view')
  async move(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteStatusDto)) dto: NoteStatusDto, @Req() req: AuthedRequest) {
    const n = await this.prisma.saleDebtNote.findUnique({ where: { id } });
    if (!n || n.parentId) throw new NotFoundException('Không tìm thấy ghi chú.');
    if (n.status === 'CLOSED') throw new ConflictException('Ghi chú đã đóng.');
    if (dto.status === 'IN_PROGRESS' && n.side === sideOf(req)) throw new ForbiddenException('Bên nhận ghi chú mới chuyển sang «Đang xử lý».');
    return this.prisma.saleDebtNote.update({ where: { id }, data: { status: dto.status } });
  }

  @Post('debt-calls')
  @Need('sale.receipts', 'sale.crm', 'sale.care')
  async call(@Body(body(CallDto)) dto: CallDto, @Req() req: AuthedRequest) {
    await this.assertUnit(dto.projectCode, dto.unitCode);
    const calledAt = new Date(dto.calledAt);
    if (calledAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Giờ gọi không được ở tương lai.');
    if (dto.promisedOn && dto.promisedOn < calledAt.toISOString().slice(0, 10)) throw new BadRequestException('Ngày hẹn trả phải từ ngày gọi trở đi.');
    const promised = !!(dto.promisedOn || dto.promisedAmount);
    if (dto.promiseStatus && !promised) throw new BadRequestException('Chỉ ghi tình trạng cam kết khi khách hẹn ngày hoặc số tiền trả.');
    return this.prisma.saleDebtCall.create({
      data: {
        projectCode: dto.projectCode, unitCode: dto.unitCode, calledAt, outcome: dto.outcome, promisedOn: dto.promisedOn ? new Date(dto.promisedOn) : null, note: dto.note ?? '',
        channel: dto.channel ?? 'CALL', answeredBy: dto.answeredBy ?? '', response: dto.response ?? '', promisedAmount: dto.promisedAmount ?? null,
        promiseStatus: dto.promiseStatus ?? (promised ? 'PENDING' : ''), content: dto.content ?? '', nextOn: dto.nextOn ? new Date(dto.nextOn) : null, createdById: req.auth.sub,
      },
    });
  }

  /** «Tình trạng cam kết» moves once the promised day has come: kept, partly kept or broken. */
  @Patch('debt-calls/:id')
  @Need('sale.receipts', 'sale.crm', 'sale.care')
  async promise(@Param('id', ParseUUIDPipe) id: string, @Body(body(PromiseDto)) dto: PromiseDto) {
    const c = await this.prisma.saleDebtCall.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy cuộc gọi.');
    if (!c.promisedOn && c.promisedAmount == null) throw new BadRequestException('Cuộc gọi này không có cam kết trả.');
    return this.prisma.saleDebtCall.update({ where: { id }, data: { promiseStatus: dto.promiseStatus } });
  }

  @Delete('debt-calls/:id')
  @HttpCode(204)
  @Need('sale.receipts', 'sale.crm', 'sale.care')
  async dropCall(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.saleDebtCall.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy cuộc gọi.');
    if (c.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người ghi cuộc gọi được xoá.');
    await this.prisma.saleDebtCall.delete({ where: { id } });
  }

  /** «Lịch sử mở bán»: every price round the unit was on, its holds and deposits, contracts, cancellations and status changes. */
  @Get('units/:id/history')
  @Need('sale.view')
  async history(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.prisma.saleUnit.findUnique({ where: { id }, select: { id: true, code: true, projectCode: true } });
    if (!u) throw new NotFoundException('Không tìm thấy căn.');
    const [prices, bookings, contracts, ends, changes, notices] = await Promise.all([
      this.prisma.salePriceItem.findMany({ where: { unitId: id }, include: { priceList: { select: { code: true, name: true, version: true, status: true, effectiveFrom: true, effectiveTo: true, createdAt: true } } } }),
      this.prisma.saleBooking.findMany({ where: { unitId: id }, select: { id: true, code: true, status: true, netPrice: true, createdAt: true, depositOn: true, customer: { select: { name: true } }, priceList: { select: { code: true } } } }),
      this.prisma.saleContract.findMany({ where: { unitId: id }, select: { id: true, code: true, contractNo: true, status: true, total: true, signedOn: true, createdAt: true, customer: { select: { name: true } } } }),
      this.prisma.saleTermination.findMany({ where: { unitId: id }, select: { id: true, code: true, kind: true, reason: true, createdAt: true } }),
      this.prisma.saleChangeLog.findMany({ where: { unitId: id, tableName: 'sale_unit', field: { in: ['status', 'list_price', 'group'] } }, orderBy: { at: 'asc' } }),
      this.prisma.saleNotice.findMany({ where: { projectCode: u.projectCode, status: { in: ['ISSUED', 'CANCELLED'] }, decidedAt: { not: null } }, orderBy: { decidedAt: 'asc' }, select: { id: true, code: true, deal: true, title: true, status: true, unitIds: true, withdrawn: true, decidedAt: true, updatedAt: true, cancelReason: true } }),
    ]);
    type Event = { at: string; kind: string; title: string; detail: string; amount: number | null; link: string | null };
    const ev: Event[] = [
      ...prices.map((p) => ({ at: (p.priceList.effectiveFrom ?? p.priceList.createdAt).toISOString(), kind: 'PRICE', title: `Bảng giá ${p.priceList.name} (lần ${p.priceList.version})`, detail: ROUND_STATUS[p.priceList.status] ?? p.priceList.status, amount: Number(p.price), link: `/bang-gia?q=${p.priceList.code}` })),
      ...bookings.map((b) => ({ at: b.createdAt.toISOString(), kind: 'BOOKING', title: `Giữ chỗ ${b.code} · ${b.customer.name}`, detail: `${BOOKING_LABEL[b.status]}${b.depositOn ? `, cọc ngày ${day(b.depositOn)!.split('-').reverse().join('/')}` : ''}`, amount: Number(b.netPrice), link: `/booking?q=${b.code}` })),
      ...contracts.map((c) => ({ at: (c.signedOn ?? c.createdAt).toISOString(), kind: 'CONTRACT', title: `Hợp đồng ${c.contractNo ?? c.code} · ${c.customer.name}`, detail: CONTRACT_LABEL[c.status], amount: Number(c.total), link: `/hop-dong-ban/${c.id}` })),
      ...ends.map((t) => ({ at: t.createdAt.toISOString(), kind: 'END', title: `${t.kind === 'DEPOSIT' ? 'Huỷ cọc' : 'Thanh lý hợp đồng'} ${t.code}`, detail: t.reason, amount: null, link: `/huy-coc-thanh-ly?q=${t.code}` })),
      ...changes.map((c) => ({ at: c.at.toISOString(), kind: 'CHANGE', title: CHANGE_FIELD[c.field] ?? c.field, detail: `${changed(c.field, c.before)} → ${changed(c.field, c.after)}`, amount: null, link: null })),
    ];
    // FR-KD-10: the unit in and out of notices: put on, taken off, the notice cancelled, or a later notice of the same kind taking over.
    const mine = notices.filter((n) => n.unitIds.includes(id) || (n.withdrawn as { unitId: string }[]).some((w) => w.unitId === id));
    for (const [i, n] of mine.entries()) {
      const name = `${n.deal === 'LEASE' ? 'thông báo cho thuê' : 'thông báo mở bán'} ${n.code}`;
      const link = `/dieu-kien-mo-ban?notice=${n.id}`;
      ev.push({ at: n.decidedAt!.toISOString(), kind: 'NOTICE', title: `Đưa vào ${name}`, detail: n.title, amount: null, link });
      for (const w of (n.withdrawn as { unitId: string; reason: string; at: string }[]).filter((w) => w.unitId === id)) ev.push({ at: w.at, kind: 'NOTICE', title: `Rút khỏi ${name}`, detail: w.reason, amount: null, link });
      if (n.status === 'CANCELLED' && n.unitIds.includes(id)) ev.push({ at: n.updatedAt.toISOString(), kind: 'NOTICE', title: `Hủy ${name}`, detail: n.cancelReason, amount: null, link });
      const next = mine.slice(i + 1).find((m) => m.deal === n.deal && m.unitIds.includes(id));
      if (next && n.status === 'ISSUED' && n.unitIds.includes(id)) ev.push({ at: next.decidedAt!.toISOString(), kind: 'NOTICE', title: `${name} được thay thế`, detail: `Bởi thông báo ${next.code}`, amount: null, link });
    }
    return { unit: u, events: ev.sort((a, b) => b.at.localeCompare(a.at)) };
  }

  private async entities() {
    const ps = await this.prisma.project.findMany({ where: { investorCode: { not: null } }, select: { investor: { select: { code: true, name: true } } } });
    return [...new Map(ps.filter((p) => p.investor).map((p) => [p.investor!.code, p.investor!])).values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  private async assertUnit(project: string, unit: string) {
    const [u, l] = await Promise.all([this.prisma.saleUnit.count({ where: { projectCode: project, code: unit } }), this.prisma.saleLedgerLine.count({ where: { projectCode: project, unitCode: unit } })]);
    if (!u && !l) throw new BadRequestException(`Không có căn ${unit} ở dự án ${project}.`);
  }

  private assertAccounts(debit: string, credit: string) {
    if (!debit && !credit) throw new BadRequestException('Nhập ít nhất một tài khoản Nợ hoặc Có.');
  }

  /** Whoever sold the unit when the app has its contract, else everyone who makes deals. */
  private async salesPeople(project: string, unit: string) {
    const c = await this.prisma.saleContract.findFirst({ where: { projectCode: project, unit: { code: unit } }, orderBy: { createdAt: 'desc' }, select: { salesUserId: true } });
    return c ? [c.salesUserId] : this.notifications.holdersWith('sale.deal');
  }

  private async names(ids: string[]) {
    const us = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true, username: true } });
    return new Map(us.map((u) => [u.id, u.fullName || u.username]));
  }
}

const ROUND_STATUS: Record<string, string> = { DRAFT: 'Đang soạn', IN_APPROVAL: 'Chờ duyệt', ACTIVE: 'Đang áp dụng', RETIRED: 'Hết hiệu lực' };
const CHANGE_FIELD: Record<string, string> = { status: 'Đổi trạng thái', list_price: 'Đổi giá niêm yết', group: 'Đổi nhóm căn' };
/** A price reads «1.189.115.000 đ», a status its label, as the board shows them. */
const changed = (field: string, v: string | null) => (v === null || v === '' ? '—' : field === 'list_price' && /^\d+(\.\d+)?$/.test(v) ? `${Math.round(Number(v)).toLocaleString('vi-VN')} đ` : field === 'status' ? UNIT_STATUS_LABEL[v] ?? v : v);
