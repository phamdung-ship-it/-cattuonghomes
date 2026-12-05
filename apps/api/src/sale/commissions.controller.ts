import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { body } from '@home/server-kit';
import { IsDateString, Matches } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { big } from './common';
import { namesOf } from './leads';

export const COMMISSION_RULE = 'SALE_COMMISSION';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

class MonthDto {
  @Matches(MONTH, { message: 'Chọn tháng.' }) month!: string;
}
class PaidDto {
  @IsDateString({ strict: true }) paidOn!: string;
}

export interface CommissionLine {
  contractId: string; contractCode: string; customer: string; unit: string; projectCode: string;
  payee: 'AGENT' | 'STAFF'; agentId: string | null; userId: string | null; name: string;
  base: string; rate: number; amount: string;
}

/** Last day of `YYYY-MM`, as a date-only value. */
const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
/** Rate in percent with up to three decimals, applied in whole đồng. */
const share = (base: bigint, rate: number) => (base * BigInt(Math.round(rate * 1000))) / 100_000n;

/**
 * Điều 14 / QT-KD-05 step 4: a signed contract earns its commission once the installment the project's sales rules name is
 * fully paid; the sàn gets its contract rate, a staff sale the project's staff rate. Each contract lands on one sheet only.
 */
export async function commissionLines(db: PrismaService, month: string): Promise<CommissionLine[]> {
  const end = monthEnd(month);
  const [contracts, settings, sheets] = await Promise.all([
    db.saleContract.findMany({
      // Ban projects pay under Chương IV (ban-commission.ts).
      where: { status: 'SIGNED', legacy: false, projectCode: { notIn: (await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode) } },
      include: { installments: { select: { no: true, amount: true, paidAmount: true, paidOn: true } }, customer: { select: { name: true } }, unit: { select: { code: true } }, agent: { select: { name: true, commissionRate: true } } },
      orderBy: { code: 'asc' },
    }),
    db.saleSetting.findMany({ select: { projectCode: true, commissionAfter: true, staffCommission: true } }),
    db.saleCommission.findMany({ where: { month: { not: month } }, select: { lines: true } }),
  ]);
  const taken = new Set(sheets.flatMap((s) => (s.lines as unknown as CommissionLine[]).map((l) => l.contractId)));
  const rule = new Map(settings.map((s) => [s.projectCode, { after: s.commissionAfter, staff: Number(s.staffCommission) }]));
  const earning = contracts.filter((k) => {
    if (taken.has(k.id)) return false;
    const i = k.installments.find((x) => x.no === (rule.get(k.projectCode)?.after ?? 1));
    return !!i && big(i.paidAmount) >= big(i.amount) && !!i.paidOn && i.paidOn <= end;
  });
  const names = await namesOf(db, earning.map((k) => k.salesUserId));
  return earning.map((k) => {
    const base = big(k.total);
    const rate = k.agent ? Number(k.agent.commissionRate) : rule.get(k.projectCode)?.staff ?? 0.5;
    return {
      contractId: k.id, contractCode: k.contractNo ?? k.code, customer: k.customer.name, unit: k.unit.code, projectCode: k.projectCode,
      payee: k.agent ? 'AGENT' : 'STAFF', agentId: k.agentId, userId: k.agent ? null : k.salesUserId, name: k.agent?.name ?? names.get(k.salesUserId) ?? '',
      base: base.toString(), rate, amount: share(base, rate).toString(),
    };
  });
}

const sum = (lines: CommissionLine[]) => lines.reduce((s, l) => s + BigInt(l.amount), 0n);

/** BM-08 monthly commission sheet: SAL-01 drafts by the 10th, FIN-02 and FIN-01 check, BOD-01 approves, FIN-02 pays by the 20th. */
@Controller('sale/commissions')
export class SaleCommissionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(COMMISSION_RULE, async (r) => {
      const sheet = await this.prisma.saleCommission.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!sheet) return;
      await this.prisma.saleCommission.update({ where: { id: sheet.id }, data: { status: 'APPROVED' } });
      await this.notifications.notify(await this.notifications.holdersOf('HOME-FIN-02'), { title: `Bảng hoa hồng tháng ${sheet.month} đã duyệt`, body: 'Chi trước ngày 20', link: '/dai-ly?tab=commissions' });
    });
  }

  @Get()
  @Need('sale.view')
  async list() {
    await this.release();
    const rows = await this.prisma.saleCommission.findMany({ orderBy: { month: 'desc' }, take: 36 });
    return rows.map((r) => ({ ...r, total: r.total.toFixed(0), count: (r.lines as unknown[]).length }));
  }

  /** What the sheet for a month would hold today. */
  @Get('draft')
  @Need('sale.agents')
  async draft(@Query('month') month: string) {
    if (!MONTH.test(month ?? '')) throw new BadRequestException('Chọn tháng.');
    const lines = await commissionLines(this.prisma, month);
    return { month, lines, total: sum(lines).toString() };
  }

  @Post()
  @Need('sale.agents')
  async create(@Body(body(MonthDto)) dto: MonthDto, @Req() req: AuthedRequest) {
    if (await this.prisma.saleCommission.findUnique({ where: { month: dto.month } })) throw new ConflictException(`Đã có bảng hoa hồng tháng ${dto.month}.`);
    const lines = await commissionLines(this.prisma, dto.month);
    if (!lines.length) throw new ConflictException('Tháng này chưa có hợp đồng đủ điều kiện hoa hồng.');
    return this.prisma.saleCommission.create({ data: { month: dto.month, lines: lines as unknown as Prisma.InputJsonValue, total: sum(lines).toString(), createdById: req.auth.sub } });
  }

  @Delete(':id')
  @Need('sale.agents')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.find(id);
    if (s.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được bảng chưa trình duyệt.');
    await this.prisma.saleCommission.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Need('sale.agents')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    if (s.status !== 'DRAFT') throw new ConflictException('Bảng đã trình duyệt.');
    const request = await this.approvals.submit({
      ruleCode: COMMISSION_RULE, docRef: `SALE_COMMISSION/${s.month}`, title: `Bảng hoa hồng tháng ${s.month} · ${(s.lines as unknown[]).length} hợp đồng`,
      link: '/dai-ly?tab=commissions', amount: Number(s.total), createdById: req.auth.sub, payload: { commissionId: s.id },
    });
    return this.prisma.saleCommission.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @Need('sale.agents')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id);
    if (s.status !== 'IN_APPROVAL' || !s.approvalRequestId) throw new ConflictException('Bảng không ở bước chờ duyệt.');
    await this.approvals.cancel(s.approvalRequestId, req.auth.sub);
    return this.prisma.saleCommission.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null } });
  }

  /** FIN-02 records the payout of an approved sheet. */
  @Post(':id/paid')
  @HttpCode(200)
  @Need('fin.pay')
  async paid(@Param('id', ParseUUIDPipe) id: string, @Body(body(PaidDto)) dto: PaidDto) {
    const s = await this.find(id);
    if (s.status !== 'APPROVED') throw new ConflictException('Bảng chưa được duyệt hoặc đã chi.');
    return this.prisma.saleCommission.update({ where: { id }, data: { status: 'PAID', paidOn: new Date(dto.paidOn) } });
  }

  private async release() {
    const held = await this.prisma.saleCommission.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    for (const [requestId] of await lapsed(this.prisma, held.map((h) => h.approvalRequestId))) {
      await this.prisma.saleCommission.updateMany({ where: { approvalRequestId: requestId, status: 'IN_APPROVAL' }, data: { status: 'DRAFT', approvalRequestId: null } });
    }
  }

  private async find(id: string) {
    const s = await this.prisma.saleCommission.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bảng hoa hồng.');
    return s;
  }
}
