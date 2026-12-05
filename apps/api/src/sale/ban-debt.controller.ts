import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery } from '../common/list';
import type { PrismaClient } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { isBan } from './ban';
import { banProjects, banRules, mondayOf } from './ban-rules';
import { big, groupBy, nextCode, vnToday } from './common';
import { templates } from './contracts.controller';
import { agingBand, money, render, vnDate } from './deal';
import { LEASE_RULES, rulesOf } from './lease';
import { namesOf } from './leads';
import { scheduleRows } from './receipts.controller';

export const DEBT_RULE = 'SALE_DEBT_BAN';
export const REFUND_RULE = 'SALE_REFUND_BAN';
const FINANCE = ['HOME-FIN-01', 'HOME-FIN-02'];
const MEASURES: Record<string, string> = { EXTEND: 'Gia hạn có điều kiện', INTEREST: 'Tính lãi chậm trả theo hợp đồng', HOLD: 'Tạm dừng bàn giao hoặc cấp sổ', TERMINATE: 'Chấm dứt hợp đồng' };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEBT_LETTER = {
  kind: 'DEBT_LETTER', name: 'Văn bản nhắc nợ quá hạn',
  body: `VĂN BẢN NHẮC NỢ\nSố: {{so_van_ban}}\nNgày: {{ngay}}\n\nKính gửi: {{ten_khach}}\nĐịa chỉ: {{dia_chi}}\n\nCăn cứ hợp đồng số {{so_hop_dong}} về sản phẩm {{ma_can}} dự án {{du_an}}, Quý khách hiện còn nợ quá hạn {{so_tien}}, đã quá hạn {{so_ngay}} ngày.\nLãi chậm trả tạm tính theo hợp đồng đến ngày lập văn bản: {{lai_cham}}.\n\nĐề nghị Quý khách thanh toán toàn bộ số tiền trên trước ngày {{han_moi}} vào tài khoản {{tai_khoan}}, nội dung chuyển khoản: {{ma_can}} – {{ten_khach}}.\nQuá thời hạn trên, Chủ đầu tư sẽ áp dụng các biện pháp theo hợp đồng.\n\nTrường hợp Quý khách đã thanh toán, xin bỏ qua văn bản này.\n\nGIÁM ĐỐC BAN DỰ ÁN KINH DOANH\n{{ky}}\n`,
};

class TargetDto {
  @IsOptional() @IsUUID() contractId?: string;
  @IsOptional() @IsUUID() leaseId?: string;
}
class CallDto extends TargetDto {
  @Transform(lines) @IsString() @Length(2, 1000) reason!: string;
  @IsOptional() @IsDateString({ strict: true }) promisedOn?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) amount?: number | null;
}
class LetterDto extends TargetDto {
  @IsDateString({ strict: true }) newDue!: string;
}
class ProposalDto extends TargetDto {
  @IsIn(Object.keys(MEASURES)) measure!: string;
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) legalOpinion?: string;
}
class ReconcileDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
}
class BookDto {
  @IsInt() @Min(0) @Max(1_000_000_000_000_000) bookCollected!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class HoldDto {
  @Transform(lines) @IsString() @Length(2, 1000) note!: string;
}
class RefundDto {
  @IsInt() @Min(1) @Max(1_000_000_000_000) amount!: number;
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}
class RefundedDto {
  @IsDateString({ strict: true }) refundOn!: string;
  @Transform(trim) @IsString() @Length(2, 100) refundRef!: string;
}

interface Debt {
  key: string; kind: 'SALE' | 'RENT'; id: string; projectCode: string; ref: string; debtor: string; phone: string; units: string; owner: string | null;
  due: bigint; nextDue: string | null; nextAmount: bigint; late: number; total: bigint; doNotContact: boolean;
  /** The installment or rent period a printed notice is about: the oldest unpaid one. */
  noticeId: string;
}

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * What every Ban sale contract and lease owes today: what is due, the days the oldest unpaid part is late and the next
 * due date within the notice days. One row per contract or lease: that is what is called, written to and proposed on.
 */
export async function banDebts(db: PrismaClient, today: string, project?: string): Promise<Debt[]> {
  const projects = (await banProjects(db)).filter((p) => !project || p.projectCode === project);
  const out: Debt[] = [];
  for (const p of projects) {
    const horizon = addDays(today, p.money.noticeDays);
    const rows = (await scheduleRows(db, today, { projectCode: p.projectCode })).filter((r) => r.owed > 0n && r.dueOn <= horizon);
    const dnc = new Set((await db.saleCustomer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.contract.customer.id))] }, doNotContact: true }, select: { id: true } })).map((c) => c.id));
    for (const [id, rs] of groupBy(rows, (r) => r.contract.id)) {
      const k = rs[0]!.contract;
      const due = rs.filter((r) => r.dueOn <= today);
      const next = rs.find((r) => r.dueOn > today);
      out.push({
        key: `SALE:${id}`, kind: 'SALE', id, projectCode: p.projectCode, ref: k.contractNo ?? k.code, debtor: k.customer.name, phone: k.customer.phone, units: k.unit.code, owner: k.salesUserId,
        due: due.reduce((s, r) => s + r.owed, 0n), nextDue: next?.dueOn ?? null, nextAmount: next?.owed ?? 0n, late: Math.max(0, ...due.map((r) => r.late)), total: rs.reduce((s, r) => s + r.owed, 0n), doNotContact: dnc.has(k.customer.id), noticeId: rs[0]!.id,
      });
    }
    const periods = await db.saleLeasePeriod.findMany({
      where: { lease: { projectCode: p.projectCode, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } }, paidOn: null, dueOn: { lte: new Date(horizon) } },
      include: { lease: { select: { id: true, code: true, tenantName: true, tenantPhone: true, createdById: true, lines: { select: { unit: { select: { code: true } } } } } } },
      orderBy: { dueOn: 'asc' },
    });
    for (const [id, ps] of groupBy(periods, (x) => x.leaseId)) {
      const l = ps[0]!.lease;
      const owed = (x: (typeof ps)[number]) => big(x.amount) - big(x.paidAmount);
      const due = ps.filter((x) => day(x.dueOn)! <= today);
      const next = ps.find((x) => day(x.dueOn)! > today);
      out.push({
        key: `RENT:${id}`, kind: 'RENT', id, projectCode: p.projectCode, ref: l.code, debtor: l.tenantName, phone: l.tenantPhone, units: l.lines.map((x) => x.unit.code).join(', '), owner: l.createdById,
        due: due.reduce((s, x) => s + owed(x), 0n), nextDue: next ? day(next.dueOn) : null, nextAmount: next ? owed(next) : 0n,
        late: Math.max(0, ...due.map((x) => Math.round((Date.parse(today) - x.dueOn.getTime()) / 86_400_000))), total: ps.reduce((s, x) => s + owed(x), 0n), doNotContact: false, noticeId: ps[0]!.id,
      });
    }
  }
  return out;
}

/** QT-11 for Ban projects: the call list over sales and rents, calls with promises, the day-11 letter, the day-31 proposal, BM-14, the 13-week forecast and money nobody can place. */
@Controller('sale/ban-debt')
export class SaleBanDebtController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(DEBT_RULE, async (r) => {
      const a = await this.prisma.saleDebtAction.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!a) return;
      await this.prisma.saleDebtAction.update({ where: { id: a.id }, data: { status: 'APPROVED' } });
      await this.notifications.notify([a.createdById], { title: `Tổng giám đốc đã duyệt biện pháp xử lý nợ ${a.code}`, body: `${a.debtor} · ${MEASURES[a.measure ?? ''] ?? ''}`, link: '/cong-no-ban?tab=actions' });
    });
    approvals.onApproved(REFUND_RULE, async (r) => {
      await this.prisma.saleBankLine.updateMany({ where: { refundRequestId: r.id, status: 'REFUND' }, data: { status: 'REFUND_APPROVED' } });
      await this.notifications.notify(await this.notifications.holdersOf('HOME-FIN-02'), { title: 'Hoàn tiền khách chuyển thừa đã được duyệt', body: r.title, link: '/cong-no-ban?tab=bank' });
    });
  }

  /** The call list: rows due within the notice days or late, with the stage QT-11 puts them in and the latest call. */
  @Get('rows')
  @Need('sale.view')
  async rows(@Query() q: ListQuery) {
    const today = vnToday();
    const all = await banDebts(this.prisma, today, q.project || undefined);
    const text = q.q?.trim().toLowerCase();
    const rules = new Map((await banProjects(this.prisma)).map((p) => [p.projectCode, p.money]));
    const stage = (d: Debt) => {
      const m = rules.get(d.projectCode)!;
      return d.late >= m.proposalDay ? 'PROPOSAL' : d.late >= m.letterDay ? 'LETTER' : d.late > 0 ? 'CALL' : 'NOTICE';
    };
    const rows = all.filter((d) => (!q.kind || q.kind.split(',').includes(d.kind)) && (!q.stage || q.stage.split(',').includes(stage(d))) && (!text || [d.ref, d.debtor, d.phone, d.units].some((f) => f.toLowerCase().includes(text))))
      .sort((a, b) => b.late - a.late || (a.nextDue ?? '').localeCompare(b.nextDue ?? ''));
    const size = Math.min(100, Math.max(1, Number(q.size) || 20));
    const page = rows.slice((Number(q.page) || 0) * size, ((Number(q.page) || 0) + 1) * size);
    const ids = page.map((d) => d.id);
    const actions = await this.prisma.saleDebtAction.findMany({ where: { OR: [{ contractId: { in: ids } }, { leaseId: { in: ids } }] }, orderBy: { createdAt: 'desc' } });
    const names = await namesOf(this.prisma, page.map((d) => d.owner));
    const sum = (list: Debt[]) => list.reduce((s, d) => s + d.due, 0n).toString();
    return {
      total: rows.length,
      totals: { due: sum(all), sale: sum(all.filter((d) => d.kind === 'SALE')), rent: sum(all.filter((d) => d.kind === 'RENT')), late30: sum(all.filter((d) => d.late > 30)) },
      items: page.map((d) => {
        const mine = actions.filter((a) => a.contractId === d.id || a.leaseId === d.id);
        const call = mine.find((a) => a.kind === 'CALL');
        const letter = mine.find((a) => a.kind === 'LETTER');
        const proposal = mine.find((a) => a.kind === 'PROPOSAL');
        return {
          ...d, due: d.due.toString(), nextAmount: d.nextAmount.toString(), total: d.total.toString(), band: agingBand(d.late), stage: stage(d), ownerName: d.owner ? names.get(d.owner) ?? '' : '',
          lastCall: call && { at: call.createdAt, reason: call.reason, promisedOn: day(call.promisedOn) }, calls: mine.filter((a) => a.kind === 'CALL').length,
          letter: letter && { id: letter.id, status: letter.status }, proposal: proposal && { id: proposal.id, status: proposal.status, measure: MEASURES[proposal.measure ?? ''] },
        };
      }),
    };
  }

  /** Every call, letter and proposal of a project, newest first. */
  @Get('actions')
  @Need('sale.view')
  async actions(@Query() q: ListQuery) {
    await this.release();
    const where = { ...(q.project && { projectCode: q.project }), ...(q.kind && { kind: { in: q.kind.split(',') } }), ...(q.contract && { OR: [{ contractId: q.contract }, { leaseId: q.contract }] }) };
    const page = await paged(this.prisma.saleDebtAction.findMany({ where, ...pageArgs(q, ['createdAt', 'daysLate', 'code'], 'createdAt:desc', 'code') }), this.prisma.saleDebtAction.count({ where }));
    const names = await namesOf(this.prisma, page.items.flatMap((a) => [a.createdById, a.signedById]));
    return { ...page, items: page.items.map((a) => ({ ...a, amount: a.amount.toString(), promisedOn: day(a.promisedOn), by: names.get(a.createdById) ?? '', signedBy: a.signedById ? names.get(a.signedById) ?? '' : null, measureLabel: a.measure ? MEASURES[a.measure] : null })) };
  }

  /** Step 4: the consultant or lease manager logs the call, the reason given and the day promised. */
  @Post('calls')
  @Need('sale.crm', 'sale.lease', 'sale.care', 'sale.confirm')
  async call(@Body(body(CallDto)) dto: CallDto, @Req() req: AuthedRequest) {
    const d = await this.target(dto);
    if (dto.promisedOn && dto.promisedOn < vnToday()) throw new BadRequestException('Ngày khách hẹn trả phải từ hôm nay.');
    return this.prisma.saleDebtAction.create({ data: { ...this.base(d), code: await nextCode(this.prisma.saleDebtAction, 'ND'), kind: 'CALL', reason: dto.reason, promisedOn: dto.promisedOn ? new Date(dto.promisedOn) : null, amount: dto.amount ?? d.due.toString(), createdById: req.auth.sub } });
  }

  /** Step 5: from the letter day CSKH drafts the written reminder from Pháp chế's template; the Giám đốc Ban signs it. */
  @Post('letters')
  @Need('sale.care', 'sale.lease', 'sale.ban')
  async letter(@Body(body(LetterDto)) dto: LetterDto, @Req() req: AuthedRequest) {
    const d = await this.target(dto);
    const { money: m } = await banRules(this.prisma, d.projectCode);
    if (d.late < m.letterDay) throw new ConflictException(`Văn bản nhắc nợ gửi từ ngày quá hạn thứ ${m.letterDay}.`);
    if (dto.newDue <= vnToday()) throw new BadRequestException('Hạn thanh toán mới phải sau hôm nay.');
    return this.prisma.saleDebtAction.create({ data: { ...this.base(d), code: await nextCode(this.prisma.saleDebtAction, 'ND'), kind: 'LETTER', status: 'DRAFT', promisedOn: new Date(dto.newDue), createdById: req.auth.sub } });
  }

  @Post('letters/:id/sign')
  @HttpCode(200)
  @Need('sale.ban')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.action(id);
    if (a.kind !== 'LETTER' || a.status !== 'DRAFT') throw new ConflictException('Chỉ ký văn bản nhắc nợ chưa ký.');
    return this.prisma.saleDebtAction.update({ where: { id }, data: { status: 'SIGNED', signedById: req.auth.sub, signedAt: new Date() } });
  }

  /** Step 6: past the proposal day (the lease's debt days for rent) the Giám đốc Ban proposes a measure; Pháp chế checks, the CEO decides. */
  @Post('proposals')
  @Need('sale.ban')
  async propose(@Body(body(ProposalDto)) dto: ProposalDto, @Req() req: AuthedRequest) {
    const d = await this.target(dto);
    const { money: m } = await banRules(this.prisma, d.projectCode);
    const s = await this.prisma.saleSetting.findUnique({ where: { projectCode: d.projectCode }, select: { leaseRules: true } });
    const from = d.kind === 'RENT' ? rulesOf(s?.leaseRules, LEASE_RULES).debtDays : m.proposalDay;
    if (d.late < from) throw new ConflictException(`Trình biện pháp khi quá hạn từ ${from} ngày.`);
    if (await this.prisma.saleDebtAction.count({ where: { kind: 'PROPOSAL', status: 'IN_APPROVAL', ...(d.kind === 'SALE' ? { contractId: d.id } : { leaseId: d.id }) } })) throw new ConflictException('Đang có tờ trình chờ duyệt.');
    const a = await this.prisma.saleDebtAction.create({ data: { ...this.base(d), code: await nextCode(this.prisma.saleDebtAction, 'ND'), kind: 'PROPOSAL', status: 'IN_APPROVAL', measure: dto.measure, reason: dto.reason, legalOpinion: dto.legalOpinion ?? '', createdById: req.auth.sub } });
    const request = await this.approvals.submit({
      ruleCode: DEBT_RULE, docRef: `SALE_DEBT/${a.code}`, link: '/cong-no-ban?tab=actions', amount: Number(d.due), projectCode: d.projectCode, createdById: req.auth.sub,
      title: `${a.code} · ${d.kind === 'RENT' ? 'tiền thuê' : 'hợp đồng'} ${d.ref} · ${d.debtor} · nợ ${money(d.due)} quá hạn ${d.late} ngày · ${MEASURES[dto.measure]}`.slice(0, 300),
    });
    return this.prisma.saleDebtAction.update({ where: { id: a.id }, data: { approvalRequestId: request.id } });
  }

  @Delete('actions/:id')
  @Need('sale.crm', 'sale.lease', 'sale.care', 'sale.confirm', 'sale.ban')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.action(id);
    if (a.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập xoá được.');
    if (a.kind !== 'CALL' && a.status !== 'DRAFT') throw new ConflictException('Văn bản đã ký hoặc tờ trình đã gửi, không xoá được.');
    await this.prisma.saleDebtAction.delete({ where: { id } });
    return { ok: true };
  }

  /** The letter as printed for signing, from Pháp chế's template. */
  @Get('actions/:id/print')
  @Need('sale.view')
  async print(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.action(id);
    if (a.kind !== 'LETTER') throw new ConflictException('Chỉ in văn bản nhắc nợ.');
    const all = await templates(this.prisma);
    const t = all.find((x) => x.kind === 'DEBT_LETTER' && x.active) ?? (all.some((x) => x.kind === 'DEBT_LETTER') ? null : await this.prisma.contractTemplate.create({ data: { ...DEBT_LETTER, code: 'DEBT_LETTER', group: 'A' } }));
    const s = await this.prisma.saleSetting.findUnique({ where: { projectCode: a.projectCode }, select: { account: true } });
    let values: Record<string, string> = { so_van_ban: a.code, ngay: vnDate(day(a.createdAt)), ten_khach: a.debtor, so_tien: money(big(a.amount)), so_ngay: String(a.daysLate), han_moi: vnDate(day(a.promisedOn)), tai_khoan: s?.account || '—', ky: a.signedAt ? `Đã ký ngày ${vnDate(day(a.signedAt))}` : '(chưa ký)', du_an: a.projectCode };
    if (a.contractId) {
      const k = await this.prisma.saleContract.findUniqueOrThrow({ where: { id: a.contractId }, include: { customer: true, unit: { select: { code: true } } } });
      const fine = (await scheduleRows(this.prisma, day(a.createdAt)!, { contractId: k.id })).reduce((x, r) => x + r.fine, 0n);
      values = { ...values, dia_chi: k.customer.address || '—', so_hop_dong: k.contractNo ?? k.code, ma_can: k.unit.code, lai_cham: money(fine) };
    } else if (a.leaseId) {
      const l = await this.prisma.saleLease.findUniqueOrThrow({ where: { id: a.leaseId }, include: { lines: { include: { unit: { select: { code: true } } } } } });
      values = { ...values, dia_chi: l.tenantAddress || '—', so_hop_dong: l.code, ma_can: l.lines.map((x) => x.unit.code).join(', '), lai_cham: 'theo hợp đồng thuê' };
    }
    return { title: `Văn bản nhắc nợ ${a.code}`, body: render(t?.body ?? DEBT_LETTER.body, values) };
  }

  /** BM-13 for one sale installment: the notice before the due date, or the first reminder once late. */
  @Get('notice/:installmentId')
  @Need('sale.view')
  async notice(@Param('installmentId', ParseUUIDPipe) installmentId: string) {
    const i = await this.prisma.saleInstallment.findUnique({ where: { id: installmentId }, include: { contract: { include: { customer: true, unit: { select: { code: true } } } } } });
    if (!i) throw new NotFoundException('Không tìm thấy đợt thanh toán.');
    const today = vnToday();
    const r = (await scheduleRows(this.prisma, today, { contractId: i.contractId })).find((x) => x.id === installmentId)!;
    const s = await this.prisma.saleSetting.findUnique({ where: { projectCode: i.contract.projectCode }, select: { account: true } });
    const k = i.contract;
    return {
      title: `Thông báo thanh toán ${k.contractNo ?? k.code} đợt ${i.no}`,
      body: [
        `${r.late ? 'NHẮC THANH TOÁN QUÁ HẠN' : 'THÔNG BÁO THANH TOÁN'} (BM-13)`, '', `Ngày: ${vnDate(today)}`, `Kính gửi: ${k.customer.name}`, `Địa chỉ: ${k.customer.address || '—'}`,
        `Hợp đồng số ${k.contractNo ?? k.code} · sản phẩm ${k.unit.code}`, '', `Đợt ${i.no}: ${i.title}`, `Hạn thanh toán: ${vnDate(r.dueOn)}`, `Số tiền còn phải thanh toán: ${money(r.owed)}`,
        ...(r.late ? [`Số ngày quá hạn: ${r.late}`, `Lãi chậm trả tạm tính: ${money(r.fine)}`] : []), '', `Tài khoản nhận: ${s?.account || '—'}`, `Nội dung chuyển khoản: ${k.unit.code} – ${k.customer.name} – đợt ${i.no}`,
        '', 'Nhân sự của Ban không nhận tiền mặt. Trường hợp Quý khách đã thanh toán, xin bỏ qua thông báo này.', '', 'NGƯỜI LẬP',
      ].join('\n'),
    };
  }

  /** Step 8: the next weeks' collections from the schedules (sale and rent); late money with a promise lands on the promised week. */
  @Get('forecast')
  @Need('sale.view')
  async forecast(@Query('project') project?: string) {
    const today = vnToday();
    const projects = (await banProjects(this.prisma)).filter((p) => !project || p.projectCode === project);
    const n = Math.max(1, ...projects.map((p) => p.money.forecastWeeks));
    const start = mondayOf(today);
    const weeks = Array.from({ length: n }, (_, i) => addDays(start, 7 * i));
    const end = addDays(start, 7 * n - 1);
    const codes = projects.map((p) => p.projectCode);
    const rows = weeks.map((week) => ({ week, sale: 0n, rent: 0n, promised: 0n }));
    const slot = (d: string) => rows[Math.floor((Date.parse(d) - Date.parse(start)) / (7 * 86_400_000))];
    let unpromised = 0n;
    const promises = await this.prisma.saleDebtAction.findMany({ where: { projectCode: { in: codes }, kind: 'CALL', promisedOn: { gte: new Date(today) } }, orderBy: { createdAt: 'desc' } });
    const promise = (id: string) => promises.find((a) => a.contractId === id || a.leaseId === id);
    for (const p of codes) {
      for (const r of (await scheduleRows(this.prisma, today, { projectCode: p })).filter((x) => x.owed > 0n && x.dueOn <= end)) {
        if (r.dueOn >= today) slot(r.dueOn)!.sale += r.owed;
        else {
          const pr = promise(r.contract.id);
          const on = pr && day(pr.promisedOn)!;
          if (on && on <= end) slot(on)!.promised += r.owed;
          else unpromised += r.owed;
        }
      }
    }
    const periods = await this.prisma.saleLeasePeriod.findMany({ where: { lease: { projectCode: { in: codes }, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } }, paidOn: null, dueOn: { lte: new Date(end) } } });
    for (const x of periods) {
      const owed = big(x.amount) - big(x.paidAmount);
      const due = day(x.dueOn)!;
      if (due >= today) slot(due)!.rent += owed;
      else {
        const pr = promise(x.leaseId);
        const on = pr && day(pr.promisedOn)!;
        if (on && on <= end) slot(on)!.promised += owed;
        else unpromised += owed;
      }
    }
    return {
      weeks: rows.map((r) => ({ week: r.week, sale: r.sale.toString(), rent: r.rent.toString(), promised: r.promised.toString(), total: (r.sale + r.rent + r.promised).toString() })),
      unpromised: unpromised.toString(),
    };
  }

  @Get('reconciliations')
  @Need('sale.view')
  async reconciliations(@Query() q: ListQuery) {
    const where = { ...(q.project && { projectCode: q.project }) };
    const page = await paged(this.prisma.saleReconciliation.findMany({ where, ...pageArgs(q, ['month', 'projectCode'], 'month:desc', 'projectCode') }), this.prisma.saleReconciliation.count({ where }));
    const names = await namesOf(this.prisma, page.items.flatMap((r) => [r.preparedById, r.financeById]));
    return {
      ...page,
      items: page.items.map(({ lines: l, ...r }) => ({
        ...r, value: r.value.toString(), collected: r.collected.toString(), owed: r.owed.toString(), bookCollected: r.bookCollected?.toString() ?? null,
        difference: r.bookCollected === null ? null : (big(r.bookCollected) - big(r.collected)).toString(), count: (l as unknown[]).length, preparedBy: names.get(r.preparedById) ?? '', financeBy: r.financeById ? names.get(r.financeById) ?? '' : null,
      })),
    };
  }

  /** Step 7, BM-14: Kế toán Ban takes the month's figures per contract and lease from the system; finance enters what its books say and signs. */
  @Post('reconciliations')
  @Need('sale.confirm')
  async reconcile(@Body(body(ReconcileDto)) dto: ReconcileDto, @Req() req: AuthedRequest) {
    if (!(await isBan(this.prisma, dto.projectCode))) throw new BadRequestException('Chọn dự án do Ban phụ trách.');
    const end = monthEnd(dto.month);
    if (dto.month >= vnToday().slice(0, 7)) throw new ConflictException('Đối soát khi tháng đã kết thúc.');
    const contracts = await this.prisma.saleContract.findMany({
      where: { projectCode: dto.projectCode, signedOn: { lte: new Date(end) }, status: { in: ['SIGNED', 'LIQUIDATING'] } },
      include: { customer: { select: { name: true } }, receipts: { where: { kind: { not: 'PENALTY' }, paidOn: { lte: new Date(end) } }, select: { amount: true } } },
      orderBy: { code: 'asc' },
    });
    const leases = await this.prisma.saleLease.findMany({ where: { projectCode: dto.projectCode, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } }, include: { periods: { where: { dueOn: { lte: new Date(end) } } } }, orderBy: { code: 'asc' } });
    const lns = [
      ...contracts.map((k) => {
        const collected = k.receipts.reduce((s, r) => s + big(r.amount), 0n);
        return { ref: k.contractNo ?? k.code, debtor: k.customer.name, kind: 'SALE', value: big(k.total), collected, owed: big(k.total) - collected };
      }),
      ...leases.filter((l) => l.periods.length).map((l) => {
        const value = l.periods.reduce((s, x) => s + big(x.amount), 0n);
        const collected = l.periods.reduce((s, x) => s + big(x.paidAmount), 0n);
        return { ref: l.code, debtor: l.tenantName, kind: 'RENT', value, collected, owed: value - collected };
      }),
    ];
    const sum = (f: (x: (typeof lns)[number]) => bigint) => lns.reduce((s, x) => s + f(x), 0n).toString();
    const data = { lines: lns.map((x) => ({ ...x, value: x.value.toString(), collected: x.collected.toString(), owed: x.owed.toString() })), value: sum((x) => x.value), collected: sum((x) => x.collected), owed: sum((x) => x.owed), preparedById: req.auth.sub };
    const old = await this.prisma.saleReconciliation.findUnique({ where: { projectCode_month: { projectCode: dto.projectCode, month: dto.month } } });
    if (old?.financeAt) throw new ConflictException('Biên bản tháng này đã được Tài chính ký, không lập lại được.');
    return this.prisma.saleReconciliation.upsert({ where: { projectCode_month: { projectCode: dto.projectCode, month: dto.month } }, create: { projectCode: dto.projectCode, month: dto.month, ...data }, update: { ...data, bookCollected: null } });
  }

  @Patch('reconciliations/:id')
  @Need('sale.confirm', 'sale.receipts')
  async book(@Param('id', ParseUUIDPipe) id: string, @Body(body(BookDto)) dto: BookDto) {
    const r = await this.reconciliation(id);
    if (r.financeAt) throw new ConflictException('Biên bản đã ký.');
    return this.prisma.saleReconciliation.update({ where: { id }, data: { bookCollected: dto.bookCollected, note: dto.note ?? '' } });
  }

  /** Finance signs; a difference needs its explanation in the note first. */
  @Post('reconciliations/:id/confirm')
  @HttpCode(200)
  @Need('sale.receipts')
  async confirmBook(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.finance(req);
    const r = await this.reconciliation(id);
    if (r.financeAt) throw new ConflictException('Biên bản đã ký.');
    if (r.bookCollected === null) throw new BadRequestException('Nhập số đã thu theo sổ kế toán trước khi ký.');
    if (big(r.bookCollected) !== big(r.collected) && r.note.trim().length < 5) throw new BadRequestException('Có chênh lệch: ghi nguyên nhân và cách điều chỉnh vào ghi chú.');
    return this.prisma.saleReconciliation.update({ where: { id }, data: { financeById: req.auth.sub, financeAt: new Date() } });
  }

  @Delete('reconciliations/:id')
  @Need('sale.confirm')
  async removeReconciliation(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reconciliation(id);
    if (r.financeAt) throw new ConflictException('Biên bản đã ký nên không xoá được.');
    await this.prisma.saleReconciliation.delete({ where: { id } });
    return { ok: true };
  }

  @Get('reconciliations/:id/print')
  @Need('sale.view')
  async printReconciliation(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reconciliation(id);
    const lns = r.lines as unknown as { ref: string; debtor: string; kind: string; value: string; collected: string; owed: string }[];
    const names = await namesOf(this.prisma, [r.preparedById, r.financeById]);
    const m = (v: string | bigint | { toFixed(n: number): string }) => money(typeof v === 'object' ? big(v) : BigInt(v));
    return {
      title: `Biên bản đối soát tháng ${r.month} dự án ${r.projectCode}`,
      body: [
        'BIÊN BẢN ĐỐI SOÁT THÁNG (BM-14)', '', `Dự án: ${r.projectCode} · Tháng ${r.month.slice(5)}/${r.month.slice(0, 4)}`, '',
        ...lns.map((x, i) => `${i + 1}. ${x.kind === 'RENT' ? 'Thuê' : 'Bán'} ${x.ref} · ${x.debtor} | giá trị ${m(x.value)} | đã thu ${m(x.collected)} | còn phải thu ${m(x.owed)}`),
        '', `Tổng giá trị: ${m(r.value)}`, `Đã thu theo Hệ thống: ${m(r.collected)}`, `Đã thu theo sổ kế toán: ${r.bookCollected === null ? '—' : m(r.bookCollected)}`,
        `Chênh lệch: ${r.bookCollected === null ? '—' : m(big(r.bookCollected) - big(r.collected))}`, `Còn phải thu: ${m(r.owed)}`, '', r.note, '',
        `KẾ TOÁN BAN: ${names.get(r.preparedById) ?? ''}                    PHÒNG TÀI CHÍNH KẾ TOÁN: ${r.financeById ? `${names.get(r.financeById) ?? ''} (đã ký ${vnDate(day(r.financeAt))})` : ''}`,
      ].join('\n'),
    };
  }

  /** (a), (b): money on the Ban projects' accounts no receipt took, its age, and the refund of what was paid in excess or by mistake. */
  @Get('bank')
  @Need('sale.view')
  async bank(@Query() q: ListQuery) {
    const projects = (await banProjects(this.prisma)).filter((p) => p.account && (!q.project || p.projectCode === q.project));
    const where = { account: { in: projects.map((p) => p.account) }, receipt: null, status: { not: 'REFUNDED' }, ...(q.status && { status: { in: q.status.split(',') } }) };
    const page = await paged(this.prisma.saleBankLine.findMany({ where, ...pageArgs(q, ['on', 'amount'], 'on:asc') }), this.prisma.saleBankLine.count({ where }));
    const today = vnToday();
    const days = new Map(projects.map((p) => [p.account, p.money.unknownDays]));
    return {
      ...page,
      items: page.items.map((l) => {
        const age = Math.round((Date.parse(today) - l.on.getTime()) / 86_400_000);
        return { ...l, on: day(l.on), amount: l.amount.toString(), refundAmount: l.refundAmount?.toString() ?? null, refundOn: day(l.refundOn), age, overdue: l.status === 'OPEN' && age > (days.get(l.account) ?? 2) };
      }),
    };
  }

  @Post('bank/:id/hold')
  @HttpCode(200)
  @Need('sale.confirm')
  async hold(@Param('id', ParseUUIDPipe) id: string, @Body(body(HoldDto)) dto: HoldDto) {
    const l = await this.line(id);
    if (l.status !== 'OPEN') throw new ConflictException('Khoản tiền đã chuyển xử lý.');
    const saved = await this.prisma.saleBankLine.update({ where: { id }, data: { status: 'HELD', heldAt: new Date(), note: dto.note } });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-FIN-02'), { title: 'Tiền về chưa rõ nội dung: treo theo dõi', body: `${money(big(l.amount))} · ${l.content.slice(0, 120)}`, link: '/cong-no-ban?tab=bank' });
    return saved;
  }

  @Post('bank/:id/refund')
  @HttpCode(200)
  @Need('sale.confirm')
  async refund(@Param('id', ParseUUIDPipe) id: string, @Body(body(RefundDto)) dto: RefundDto, @Req() req: AuthedRequest) {
    const l = await this.line(id);
    if (!['OPEN', 'HELD'].includes(l.status)) throw new ConflictException('Khoản tiền đang hoặc đã hoàn.');
    if (BigInt(dto.amount) > big(l.amount)) throw new BadRequestException(`Số hoàn không vượt số tiền về ${money(big(l.amount))}.`);
    const p = (await banProjects(this.prisma)).find((x) => x.account === l.account);
    const request = await this.approvals.submit({
      ruleCode: REFUND_RULE, docRef: `SALE_REFUND/${l.id}`, link: '/cong-no-ban?tab=bank', amount: dto.amount, projectCode: p?.projectCode ?? null, createdById: req.auth.sub,
      title: `Hoàn ${money(BigInt(dto.amount))} tiền về ngày ${vnDate(day(l.on))} · ${l.content.slice(0, 80)} · ${dto.reason}`.slice(0, 300),
    });
    return this.prisma.saleBankLine.update({ where: { id }, data: { status: 'REFUND', refundAmount: dto.amount, refundReason: dto.reason, refundRequestId: request.id } });
  }

  /** Finance records the transfer back once the Giám đốc Ban approved it. */
  @Post('bank/:id/refunded')
  @HttpCode(200)
  @Need('sale.receipts')
  async refunded(@Param('id', ParseUUIDPipe) id: string, @Body(body(RefundedDto)) dto: RefundedDto, @Req() req: AuthedRequest) {
    this.finance(req);
    const l = await this.line(id);
    if (l.status !== 'REFUND_APPROVED') throw new ConflictException('Đề nghị hoàn chưa được duyệt.');
    if (dto.refundOn > vnToday()) throw new BadRequestException('Ngày hoàn không được sau hôm nay.');
    return this.prisma.saleBankLine.update({ where: { id }, data: { status: 'REFUNDED', refundOn: new Date(dto.refundOn), refundRef: dto.refundRef } });
  }

  private finance(req: AuthedRequest) {
    if (!(req.auth.positions ?? []).some((p) => FINANCE.includes(p))) throw new ForbiddenException('Việc này do Phòng Tài chính Kế toán làm.');
  }

  private async target(dto: TargetDto): Promise<Debt> {
    if (!!dto.contractId === !!dto.leaseId) throw new BadRequestException('Chọn một hợp đồng mua bán hoặc một hợp đồng thuê.');
    const id = (dto.contractId ?? dto.leaseId)!;
    const project = dto.contractId
      ? (await this.prisma.saleContract.findUnique({ where: { id }, select: { projectCode: true } }))?.projectCode
      : (await this.prisma.saleLease.findUnique({ where: { id }, select: { projectCode: true } }))?.projectCode;
    if (!project || !(await isBan(this.prisma, project))) throw new NotFoundException('Không tìm thấy hợp đồng của dự án do Ban phụ trách.');
    const d = (await banDebts(this.prisma, vnToday(), project)).find((x) => x.id === id);
    if (!d) throw new ConflictException('Hợp đồng không có khoản đến hạn hoặc quá hạn.');
    return d;
  }

  private base(d: Debt) {
    return { projectCode: d.projectCode, contractId: d.kind === 'SALE' ? d.id : null, leaseId: d.kind === 'RENT' ? d.id : null, debtor: d.debtor, daysLate: d.late, amount: d.due.toString() };
  }

  private async action(id: string) {
    const a = await this.prisma.saleDebtAction.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy.');
    return a;
  }

  private async reconciliation(id: string) {
    const r = await this.prisma.saleReconciliation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy biên bản.');
    return r;
  }

  private async line(id: string) {
    const l = await this.prisma.saleBankLine.findUnique({ where: { id }, include: { receipt: { select: { id: true } } } });
    if (!l || l.receipt) throw new NotFoundException('Không tìm thấy khoản tiền chưa đối soát.');
    if (!(await banProjects(this.prisma)).some((p) => p.account && p.account === l.account)) throw new NotFoundException('Khoản tiền không thuộc tài khoản dự án của Ban.');
    return l;
  }

  private async release() {
    const held = await this.prisma.saleDebtAction.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    for (const [id, to] of await lapsed(this.prisma, held.map((h) => h.approvalRequestId))) {
      await this.prisma.saleDebtAction.updateMany({ where: { approvalRequestId: id, status: 'IN_APPROVAL' }, data: { status: to === 'REJECTED' ? 'REJECTED' : 'WITHDRAWN' } });
    }
  }
}
