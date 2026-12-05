import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { markSensitive } from '../audit/audit.interceptor';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { SaleDocLoan } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_ACCOUNTANT, BAN_CARE, BAN_LEASE } from './ban';
import { attribute, FIELD_LABEL } from './ban-data';
import { banProjects, banWide } from './ban-rules';
import { big, holdersOf, nextCode, phoneKey, vnToday } from './common';
import { namesOf } from './leads';

export const UNLOCK_RULE = 'SALE_UNLOCK_BAN';
export const EXPORT_RULE = 'SALE_EXPORT_BAN';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const LEGAL_SEAT = 'HOME-ADM-02';

class LoanFields {
  @IsOptional() @IsUUID() unitId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(2, 300) document?: string;
  @IsOptional() @IsUUID() borrowerId?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(2, 500) purpose?: string;
  @IsOptional() @IsBoolean() outside?: boolean;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class LoanDto extends LoanFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(2, 300) declare document: string;
  @IsUUID() declare borrowerId: string;
  @Transform(lines) @IsString() @Length(2, 500) declare purpose: string;
  @IsDateString({ strict: true }) lentOn!: string;
}
class ReturnDto {
  @IsDateString({ strict: true }) returnedOn!: string;
}
class MonthDto {
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
}
class UnlockDto extends MonthDto {
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}
class ExportDto {
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}

interface Check { kind: string; ref: string; detail: string; seat: string; ownerId: string | null; link: string }
export const CHECK_LABEL: Record<string, string> = {
  DUP_CUSTOMER: 'Khách hàng trùng', NO_PAPERS: 'Giao dịch thiếu chứng từ', WRONG_STATUS: 'Trạng thái sản phẩm sai', SCHEDULE: 'Lịch phải thu lệch hợp đồng',
  NO_LEGAL: 'Sản phẩm chưa có xác nhận pháp lý', LEASE_CLAUSE: 'Hợp đồng thuê thiếu điều khoản bán',
};
const UNSOLD = ['NOT_LAUNCHED', 'AVAILABLE', 'RESERVED', 'DEPOSITED', 'LEASED', 'BLOCKED'] as const;

/** QT-20 step 3: the Friday list of data errors, each with the seat that fixes it and where. */
export async function dataChecks(db: PrismaService): Promise<Check[]> {
  const codes = (await banProjects(db)).map((p) => p.projectCode);
  if (!codes.length) return [];
  const r = (await banWide(db)).ops;
  const out: Check[] = [];
  const [units, contracts, ledger, bookings, leaseLines, leases] = await Promise.all([
    db.saleUnit.findMany({ where: { projectCode: { in: codes } }, select: { id: true, code: true, projectCode: true, status: true, legalLevel: true, leasedTo: true } }),
    db.saleContract.findMany({ where: { projectCode: { in: codes }, status: { in: ['SIGNED', 'LIQUIDATING'] } }, select: { id: true, code: true, contractNo: true, unitId: true, total: true, signedOn: true, salesUserId: true, customerId: true, installments: { select: { amount: true } } } }),
    db.saleLedgerLine.findMany({ where: { projectCode: { in: codes } }, select: { projectCode: true, unitCode: true } }),
    db.saleBooking.findMany({ where: { unit: { projectCode: { in: codes } }, status: { in: ['HELD', 'PENDING_APPROVAL', 'DEPOSITED'] } }, select: { unitId: true, status: true, customerId: true } }),
    db.saleLeaseLine.findMany({ where: { endedOn: null, lease: { projectCode: { in: codes }, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } } }, select: { unitId: true } }),
    db.saleLease.findMany({ where: { projectCode: { in: codes }, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] }, saleClause: false }, select: { id: true, code: true, tenantName: true, legacy: true, extensions: true } }),
  ]);
  const inLedger = new Set(ledger.map((l) => `${l.projectCode}|${l.unitCode}`));
  const signedUnits = new Set(contracts.map((k) => k.unitId));
  const leasedUnits = new Set(leaseLines.map((l) => l.unitId));
  const held = new Map(bookings.map((b) => [b.unitId, b.status]));
  const stock = (u: { code: string }) => `/ton-kho-ban?q=${encodeURIComponent(u.code)}`;
  for (const u of units) {
    const ref = `${u.projectCode} · ${u.code}`;
    const wrong =
      (['CONTRACTED', 'HANDED_OVER', 'TITLED'].includes(u.status) && !signedUnits.has(u.id) && !inLedger.has(`${u.projectCode}|${u.code}`) && 'đã bán nhưng không có hợp đồng ký nào') ||
      (['AVAILABLE', 'NOT_LAUNCHED', 'LEASED', 'BLOCKED'].includes(u.status) && signedUnits.has(u.id) && 'còn trống nhưng có hợp đồng mua bán đã ký') ||
      (u.status === 'DEPOSITED' && held.get(u.id) !== 'DEPOSITED' && 'đã cọc nhưng không có phiếu cọc') ||
      (u.status === 'RESERVED' && !['HELD', 'PENDING_APPROVAL'].includes(held.get(u.id) ?? '') && 'đang giữ chỗ nhưng không có phiếu giữ chỗ') ||
      (u.status === 'LEASED' && !leasedUnits.has(u.id) && !u.leasedTo && 'đang cho thuê nhưng không có hợp đồng thuê');
    if (wrong) out.push({ kind: 'WRONG_STATUS', ref, detail: `Căn ${wrong}`, seat: BAN_ACCOUNTANT, ownerId: null, link: stock(u) });
    if ((UNSOLD as readonly string[]).includes(u.status) && !u.legalLevel) out.push({ kind: 'NO_LEGAL', ref, detail: 'Pháp chế chưa xác nhận điều kiện giao dịch', seat: LEGAL_SEAT, ownerId: null, link: stock(u) });
  }
  // Step 4: the scans are on the deal within the fix days of signing.
  const cut = new Date(addDays(vnToday(), -r.dataFixDays));
  const filed = new Set((await db.storedFile.findMany({ where: { ownerType: 'salecontract', ownerId: { in: contracts.map((k) => k.id) }, deletedAt: null }, select: { ownerId: true }, distinct: ['ownerId'] })).map((f) => f.ownerId));
  for (const k of contracts) {
    const ref = k.contractNo ?? k.code;
    if (k.signedOn && k.signedOn <= cut && !filed.has(k.id)) out.push({ kind: 'NO_PAPERS', ref, detail: 'Chưa gắn bản quét hợp đồng đã ký', seat: '', ownerId: k.salesUserId, link: `/hop-dong-ban/${k.id}` });
    const sum = k.installments.reduce((s, i) => s + big(i.amount), 0n);
    if (sum !== big(k.total)) out.push({ kind: 'SCHEDULE', ref, detail: `Tổng các đợt ${sum.toLocaleString('vi-VN')} đ khác giá trị hợp đồng ${big(k.total).toLocaleString('vi-VN')} đ`, seat: BAN_ACCOUNTANT, ownerId: null, link: `/hop-dong-ban/${k.id}` });
  }
  // The customers of the Ban's deals that share a phone or an ID number with another customer.
  const ids = [...new Set([...contracts.map((k) => k.customerId), ...bookings.map((b) => b.customerId)])];
  const mine = await db.saleCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, phone: true, idNo: true } });
  const keys = mine.flatMap((c) => [phoneKey(c.phone), c.idNo.trim()]).filter((k) => k.length >= 9);
  const twins = keys.length ? await db.saleCustomer.findMany({ where: { OR: [{ phone: { in: keys } }, { idNo: { in: keys } }] }, select: { id: true, code: true, phone: true, idNo: true } }) : [];
  // Looked up by key rather than scanning every twin per customer: thousands of customers made that quadratic.
  const byPhone = new Map<string, number[]>(), byId = new Map<string, number[]>();
  twins.forEach((t, i) => {
    for (const [m, k] of [[byPhone, phoneKey(t.phone)], [byId, t.idNo.trim()]] as const) m.get(k)?.push(i) ?? m.set(k, [i]);
  });
  for (const c of mine) {
    const phone = phoneKey(c.phone), idNo = c.idNo.trim();
    const hits = [...(phone.length >= 9 ? byPhone.get(phone) ?? [] : []), ...(idNo.length >= 9 ? byId.get(idNo) ?? [] : [])].sort((x, y) => x - y);
    const at = hits.find((i) => twins[i]!.id !== c.id);
    const other = at === undefined ? undefined : twins[at];
    if (other) out.push({ kind: 'DUP_CUSTOMER', ref: `${c.code} · ${c.name}`, detail: `Trùng ${phoneKey(other.phone) === phoneKey(c.phone) ? 'số điện thoại' : 'số giấy tờ'} với ${other.code}`, seat: BAN_CARE, ownerId: null, link: `/khach-hang?q=${encodeURIComponent(c.code)}` });
  }
  for (const l of leases) {
    const renewed = (l.extensions as { status: string }[]).some((e) => e.status === 'SIGNED');
    if (!l.legacy || renewed) out.push({ kind: 'LEASE_CLAUSE', ref: `${l.code} · ${l.tenantName}`, detail: l.legacy ? 'Đã gia hạn mà chưa bổ sung điều khoản bán' : 'Hợp đồng mới thiếu điều khoản bán', seat: BAN_LEASE, ownerId: null, link: `/cho-thue/${l.id}` });
  }
  return out;
}

/** QT-20: data quality, original papers lent, closed months, customer exports and the before/after log, for the Ban. */
@Controller('sale/ban-data')
@UseGuards(AccessTokenGuard)
export class SaleBanDataController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(UNLOCK_RULE, async (req) => {
      const hours = (await banWide(this.prisma)).ops.unlockHours;
      await this.prisma.saleBanUnlock.updateMany({ where: { approvalRequestId: req.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED', until: new Date(Date.now() + hours * 3_600_000) } });
    });
    approvals.onApproved(EXPORT_RULE, async (req) => {
      await this.prisma.saleBanExport.updateMany({ where: { approvalRequestId: req.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED', approvedAt: new Date() } });
    });
  }

  @Get('checks')
  @Need('sale.view')
  async checks() {
    const rows = await dataChecks(this.prisma);
    const seats = [...new Set(rows.map((r) => r.seat).filter(Boolean))];
    const holders = new Map(await Promise.all(seats.map(async (s) => [s, (await holdersOf(this.prisma, s))[0] ?? null] as const)));
    const names = await namesOf(this.prisma, [...rows.map((r) => r.ownerId), ...holders.values()]);
    const fixDays = (await banWide(this.prisma)).ops.dataFixDays;
    return {
      items: rows.map((r, i) => {
        const owner = r.ownerId ?? holders.get(r.seat) ?? null;
        return { id: `${r.kind}-${i}`, ...r, label: CHECK_LABEL[r.kind], owner: owner ? names.get(owner) ?? '' : '' };
      }),
      counts: Object.fromEntries(Object.keys(CHECK_LABEL).map((k) => [k, rows.filter((r) => r.kind === k).length])),
      labels: CHECK_LABEL, fixDays,
    };
  }

  /** Price, status and debt before and after for a unit (and its contracts and leases) or a contract, newest first. */
  @Get('changes')
  @Need('sale.view')
  async changes(@Query('unit') unit: string | undefined, @Query('contract') contract: string | undefined) {
    const uuid = /^[0-9a-f-]{36}$/i;
    if (!(unit && uuid.test(unit)) && !(contract && uuid.test(contract))) throw new BadRequestException('Chọn sản phẩm hoặc hợp đồng.');
    const leases = unit ? (await this.prisma.saleLeaseLine.findMany({ where: { unitId: unit }, select: { leaseId: true } })).map((l) => l.leaseId) : [];
    const rows = await this.prisma.saleChangeLog.findMany({ where: unit ? { OR: [{ unitId: unit }, { leaseId: { in: leases } }] } : { contractId: contract }, orderBy: { id: 'desc' }, take: 300 });
    if (!rows.length) return { items: [] };
    const from = new Date(rows[rows.length - 1]!.at.getTime() - 60_000);
    const writes = await this.prisma.auditLog.findMany({ where: { kind: 'WRITE', status: { lt: 400 }, at: { gte: from, lte: rows[0]!.at } }, select: { at: true, userId: true } });
    const who = attribute(rows, writes);
    const names = await namesOf(this.prisma, who);
    return { items: rows.map((r, i) => ({ id: r.id.toString(), at: r.at, field: FIELD_LABEL[`${r.tableName}.${r.field}`] ?? r.field, before: r.before, after: r.after, by: who[i] ? names.get(who[i]!) ?? '' : 'Hệ thống' })) };
  }

  @Get('loans')
  @Need('sale.view')
  async loans(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.saleDocLoan.findMany({ where: project ? { projectCode: project } : {}, orderBy: [{ returnedOn: { sort: 'asc', nulls: 'first' } }, { dueOn: 'asc' }], take: 1000 });
    const names = await namesOf(this.prisma, rows.map((r) => r.borrowerId));
    const units = new Map((await this.prisma.saleUnit.findMany({ where: { id: { in: rows.map((r) => r.unitId).filter((x): x is string => !!x) } }, select: { id: true, code: true } })).map((u) => [u.id, u.code]));
    const today = vnToday();
    return { items: rows.map((r) => ({ ...this.loanView(r), borrower: names.get(r.borrowerId) ?? '', unitCode: r.unitId ? units.get(r.unitId) ?? '' : '', late: !r.returnedOn && day(r.dueOn)! < today })), canEdit: can(req.auth, 'sale.confirm', 'sale.title'), loanDays: (await banWide(this.prisma)).ops.loanDays };
  }

  /** Step 5: the borrower signs with the purpose and the day back; papers leave the office only for a state agency. */
  @Post('loans')
  @Need('sale.confirm', 'sale.title')
  async lend(@Body(body(LoanDto)) dto: LoanDto, @Req() req: AuthedRequest) {
    if (!(await banProjects(this.prisma)).some((p) => p.projectCode === dto.projectCode)) throw new BadRequestException('Chọn dự án do Ban phụ trách.');
    if (dto.lentOn > vnToday()) throw new BadRequestException('Ngày mượn không được sau hôm nay.');
    const due = dto.dueOn ?? addDays(dto.lentOn, (await banWide(this.prisma)).ops.loanDays);
    if (due < dto.lentOn) throw new BadRequestException('Hạn trả phải từ ngày mượn trở đi.');
    const code = await nextCode(this.prisma.saleDocLoan, 'MHS');
    return this.loanView(await this.prisma.saleDocLoan.create({
      data: { code, projectCode: dto.projectCode, unitId: dto.unitId ?? null, document: dto.document, borrowerId: dto.borrowerId, purpose: dto.purpose, outside: !!dto.outside, lentOn: new Date(dto.lentOn), dueOn: new Date(due), note: dto.note ?? '', search: searchText(code, dto.document, dto.purpose), createdById: req.auth.sub },
    }));
  }

  @Patch('loans/:id')
  @Need('sale.confirm', 'sale.title')
  async editLoan(@Param('id', ParseUUIDPipe) id: string, @Body(body(LoanFields)) dto: LoanFields) {
    const l = await this.loan(id);
    if (l.returnedOn) throw new ConflictException('Hồ sơ đã trả, không sửa được.');
    if (dto.dueOn && dto.dueOn < day(l.lentOn)!) throw new BadRequestException('Hạn trả phải từ ngày mượn trở đi.');
    const next = { ...l, ...dto };
    return this.loanView(await this.prisma.saleDocLoan.update({ where: { id }, data: { ...dto, ...(dto.dueOn && { dueOn: new Date(dto.dueOn) }), search: searchText(l.code, next.document, next.purpose) } }));
  }

  @Delete('loans/:id')
  @Need('sale.confirm', 'sale.title')
  async removeLoan(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.loan(id);
    if (l.returnedOn) throw new ConflictException('Lượt mượn đã trả là hồ sơ lưu, không xoá được.');
    await this.prisma.saleDocLoan.delete({ where: { id } });
    return { ok: true };
  }

  @Post('loans/:id/return')
  @HttpCode(200)
  @Need('sale.confirm', 'sale.title')
  async giveBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto) {
    const l = await this.loan(id);
    if (l.returnedOn) throw new ConflictException('Hồ sơ đã trả.');
    if (dto.returnedOn < day(l.lentOn)! || dto.returnedOn > vnToday()) throw new BadRequestException('Ngày trả từ ngày mượn đến hôm nay.');
    return this.loanView(await this.prisma.saleDocLoan.update({ where: { id }, data: { returnedOn: new Date(dto.returnedOn) } }));
  }

  @Get('locks')
  @Need('sale.view')
  async locks(@Req() req: AuthedRequest) {
    await this.release();
    const [locks, unlocks] = await Promise.all([this.prisma.saleBanLock.findMany({ orderBy: { month: 'desc' } }), this.prisma.saleBanUnlock.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })]);
    const names = await namesOf(this.prisma, [...locks.map((l) => l.lockedById), ...unlocks.map((u) => u.requestedById)]);
    return {
      locks: locks.map((l) => ({ ...l, lockedBy: names.get(l.lockedById) ?? '' })),
      unlocks: unlocks.map((u) => ({ ...u, requestedBy: names.get(u.requestedById) ?? '', open: u.status === 'APPROVED' && !!u.until && u.until > new Date() })),
      canLock: can(req.auth, 'sale.confirm'),
    };
  }

  /** Kế toán Ban closes a finished month once its reconciliation is done. */
  @Post('locks')
  @Need('sale.confirm')
  async lock(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    if (dto.month >= vnToday().slice(0, 7)) throw new ConflictException('Chỉ chốt tháng đã kết thúc.');
    if (await this.prisma.saleBanLock.findUnique({ where: { month: dto.month } })) throw new ConflictException('Tháng này đã chốt.');
    return this.prisma.saleBanLock.create({ data: { month: dto.month, lockedById: req.auth.sub } });
  }

  /** (a): only Kế toán Ban corrects a closed month, with a reason the Giám đốc Ban approves. */
  @Post('unlocks')
  @Need('sale.confirm')
  async unlock(@Body(body(UnlockDto)) dto: UnlockDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.saleBanLock.findUnique({ where: { month: dto.month } }))) throw new BadRequestException('Tháng này chưa chốt.');
    if (await this.prisma.saleBanUnlock.count({ where: { month: dto.month, status: 'IN_APPROVAL' } })) throw new ConflictException('Đã có đề nghị mở khóa tháng này đang chờ duyệt.');
    const u = await this.prisma.saleBanUnlock.create({ data: { month: dto.month, reason: dto.reason, requestedById: req.auth.sub } });
    const request = await this.approvals.submit({ ruleCode: UNLOCK_RULE, docRef: `SALE_UNLOCK_BAN/${u.id}`, title: `Sửa số liệu tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)} đã chốt: ${dto.reason}`.slice(0, 300), link: '/du-lieu-ban?tab=locks', amount: 0, createdById: req.auth.sub, payload: { unlockId: u.id } });
    return this.prisma.saleBanUnlock.update({ where: { id: u.id }, data: { approvalRequestId: request.id } });
  }

  @Get('exports')
  @Need('sale.view')
  async exports(@Req() req: AuthedRequest) {
    await this.release();
    const rows = await this.prisma.saleBanExport.findMany({ where: can(req.auth, 'sale.ban', 'sale.confirm') ? {} : { requestedById: req.auth.sub }, orderBy: { createdAt: 'desc' }, take: 200 });
    const names = await namesOf(this.prisma, rows.map((r) => r.requestedById));
    const days = (await banWide(this.prisma)).ops.exportDays;
    return { items: rows.map((r) => ({ ...r, requestedBy: names.get(r.requestedById) ?? '', mine: r.requestedById === req.auth.sub, ready: this.ready(r, days) })), exportDays: days };
  }

  /** Control point: customer data leaves the system only after the Giám đốc Ban approves. */
  @Post('exports')
  @Need('sale.view')
  async askExport(@Body(body(ExportDto)) dto: ExportDto, @Req() req: AuthedRequest) {
    const codes = (await banProjects(this.prisma)).map((p) => p.projectCode);
    if (dto.projectCode && !codes.includes(dto.projectCode)) throw new BadRequestException('Chọn dự án do Ban phụ trách.');
    const code = await nextCode(this.prisma.saleBanExport, 'XDL');
    const e = await this.prisma.saleBanExport.create({ data: { code, projectCode: dto.projectCode ?? null, reason: dto.reason, requestedById: req.auth.sub } });
    const request = await this.approvals.submit({ ruleCode: EXPORT_RULE, docRef: `SALE_EXPORT_BAN/${code}`, title: `${code} · xuất dữ liệu khách hàng${dto.projectCode ? ` dự án ${dto.projectCode}` : ' của Ban'}: ${dto.reason}`.slice(0, 300), link: '/du-lieu-ban?tab=exports', amount: 0, createdById: req.auth.sub, payload: { exportId: e.id } });
    return this.prisma.saleBanExport.update({ where: { id: e.id }, data: { approvalRequestId: request.id } });
  }

  /** The approved file, once, by the person who asked, within the days allowed; the read is logged. */
  @Get('exports/:id/file')
  async download(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const e = await this.prisma.saleBanExport.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy đề nghị xuất dữ liệu.');
    if (e.requestedById !== req.auth.sub) throw new ForbiddenException('Chỉ người đề nghị tải được tệp.');
    if (!this.ready(e, (await banWide(this.prisma)).ops.exportDays)) throw new ConflictException(e.status === 'USED' ? 'Tệp đã được tải một lần.' : 'Đề nghị chưa được duyệt hoặc đã hết hạn tải.');
    markSensitive(req);
    const codes = e.projectCode ? [e.projectCode] : (await banProjects(this.prisma)).map((p) => p.projectCode);
    const customers = await this.prisma.saleCustomer.findMany({
      where: { OR: [{ contracts: { some: { projectCode: { in: codes } } } }, { bookings: { some: { unit: { projectCode: { in: codes } } } } }] },
      orderBy: { code: 'asc' }, select: { code: true, name: true, phone: true, email: true, address: true },
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Khách hàng');
    ws.addRow(['Mã khách', 'Họ tên', 'Điện thoại', 'Email', 'Địa chỉ']).font = { bold: true };
    for (const c of customers) ws.addRow([c.code, c.name, c.phone, c.email, c.address]);
    ws.columns.forEach((c) => (c.width = 28));
    await this.prisma.saleBanExport.update({ where: { id }, data: { status: 'USED', downloadedAt: new Date() } });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Khach-hang-${e.code}.xlsx`)}`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  private ready(e: { status: string; approvedAt: Date | null }, days: number) {
    return e.status === 'APPROVED' && !!e.approvedAt && e.approvedAt.getTime() + days * 86_400_000 > Date.now();
  }

  /** Requests turned down or withdrawn show so. */
  private async release() {
    const [u, x] = await Promise.all([this.prisma.saleBanUnlock.findMany({ where: { status: 'IN_APPROVAL' } }), this.prisma.saleBanExport.findMany({ where: { status: 'IN_APPROVAL' } })]);
    const gone = await lapsed(this.prisma, [...u, ...x].map((r) => r.approvalRequestId));
    const closed = (ids: (string | null)[]) => ids.filter((i): i is string => !!i && gone.has(i));
    if (closed(u.map((r) => r.approvalRequestId)).length) await this.prisma.saleBanUnlock.updateMany({ where: { approvalRequestId: { in: closed(u.map((r) => r.approvalRequestId)) } }, data: { status: 'REJECTED' } });
    if (closed(x.map((r) => r.approvalRequestId)).length) await this.prisma.saleBanExport.updateMany({ where: { approvalRequestId: { in: closed(x.map((r) => r.approvalRequestId)) } }, data: { status: 'REJECTED' } });
  }

  private loanView(l: SaleDocLoan) {
    return { ...l, lentOn: day(l.lentOn), dueOn: day(l.dueOn), returnedOn: day(l.returnedOn) };
  }

  private async loan(id: string) {
    const l = await this.prisma.saleDocLoan.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('Không tìm thấy lượt mượn hồ sơ.');
    return l;
  }
}

