import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { decideOn, mayDecide, SALE_RULE } from './approval';
import { scheduleRows } from './receipts.controller';

class CreateDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string;
}
class AddDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) contractIds!: string[];
}
class LineDto {
  @IsUUID() id!: string;
  @IsNumber() @Min(0) expected!: number;
  @IsDateString({ strict: true }) expectedOn!: string;
  @IsIn(['SCHEDULE', 'COMMIT', 'OTHER']) basis!: string;
  @IsIn(['HIGH', 'MID', 'LOW']) ability!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) missReason?: string;
  @IsOptional() @IsIn(['SELF', 'BANK_LOAN', 'SUPPORT', 'OTHER']) fundSource?: string;
  @IsOptional() @IsIn(['SALE', 'LEASE', 'NEW']) scope?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) explain?: string;
}
class SaveDto {
  @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class NewSaleDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsNumber() @Min(1) units!: number;
  @IsNumber() @Min(0) unitPrice!: number;
  @IsNumber() @Min(0) percent!: number;
  @IsDateString({ strict: true }) expectedOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}
class MoveDto {
  @IsDateString({ strict: true }) to!: string;
  @Transform(lines) @IsString() @Length(3, 500) reason!: string;
}
class DecideDto {
  @IsIn(['APPROVE', 'RETURN']) decision!: 'APPROVE' | 'RETURN';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

/** Week of the month, Monday to Sunday, cut at the month's edges: the 1st is in week 1. */
export function weekOfMonth(on: string) {
  const d = new Date(`${on}T00:00:00Z`);
  const first = new Date(`${on.slice(0, 8)}01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  return Math.floor((d.getUTCDate() - 1 + lead) / 7) + 1;
}
const nextMonth = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 1));

/** CN-03 «Kế hoạch thu tuần/tháng» of the Khối's app: a month's plan per contract, approved, set against receipts. */
@Controller('sale/collect-plans')
export class SaleCollectPlanController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(SALE_RULE.collectPlan, async (r) => {
      const p = await this.prisma.saleCollectPlan.findFirst({ where: { approvalRequestId: r.id, status: 'PENDING' } });
      if (!p) return;
      await this.prisma.$transaction([
        ...(p.previousId ? [this.prisma.saleCollectPlan.updateMany({ where: { id: p.previousId, status: 'APPROVED' }, data: { status: 'SUPERSEDED' } })] : []),
        this.prisma.saleCollectPlan.update({ where: { id: p.id }, data: { status: 'APPROVED', approvedAt: new Date() } }),
      ]);
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query('month') month?: string, @Query('project') project?: string) {
    await this.catchUp();
    const plans = await this.prisma.saleCollectPlan.findMany({ where: { ...(month && { month }), ...(project !== undefined && { projectCode: project }) }, orderBy: { createdAt: 'desc' }, select: { id: true, code: true, month: true, projectCode: true, status: true, version: true, createdAt: true } });
    return plans;
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const p = await this.plan(id);
    const ids = p.lines.flatMap((l) => (l.contractId ? [l.contractId] : []));
    const receipts = ids.length ? await this.prisma.saleReceipt.findMany({ where: { contractId: { in: ids }, kind: { not: 'PENALTY' }, paidOn: { gte: new Date(`${p.month}-01`), lt: nextMonth(p.month) } }, select: { contractId: true, amount: true } }) : [];
    const blocks = ids.length ? await this.prisma.saleContract.findMany({ where: { id: { in: ids } }, select: { id: true, salesUserId: true, unit: { select: { block: true } } } }) : [];
    // Their «Nhân viên phụ trách»: the line's owner, else the salesperson of the contract.
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set([...blocks.map((b) => b.salesUserId), ...p.lines.flatMap((l) => (l.ownerId ? [l.ownerId] : []))])] } }, select: { id: true, fullName: true } });
    return {
      ...p, approvedAt: p.approvedAt,
      canEdit: p.status === 'DRAFT' || p.status === 'RETURNED', canApprove: p.status === 'PENDING' && (await mayDecide(this.approvals, this.auth, p.approvalRequestId, req.auth.sub)),
      lines: p.lines.map((l) => {
        const actual = receipts.filter((r) => r.contractId === l.contractId).reduce((t, r) => t + Number(r.amount), 0);
        return { ...l, debtLeft: Number(l.debtLeft), expected: Number(l.expected), expectedOn: day(l.expectedOn), movedFrom: day(l.movedFrom), week: weekOfMonth(day(l.expectedOn)!), block: blocks.find((b) => b.id === l.contractId)?.unit.block ?? '', ownerName: people.find((x) => x.id === (l.ownerId ?? blocks.find((b) => b.id === l.contractId)?.salesUserId))?.fullName ?? '', actual, gap: actual - Number(l.expected) };
      }),
    };
  }

  /** «Tạo bản kế hoạch»: one line per contract owing in the month, from its schedule (late parts expected on the 1st). */
  @Post()
  @Need('sale.receipts', 'sale.deal')
  async create(@Body(body(CreateDto)) dto: CreateDto, @Req() req: AuthedRequest) {
    const project = dto.projectCode ?? '';
    const code = `KHT-${dto.month}${project ? `-${project}` : ''}`;
    if (await this.prisma.saleCollectPlan.findFirst({ where: { code: { startsWith: code }, status: { notIn: ['RETURNED', 'SUPERSEDED'] } } })) throw new ConflictException('Tháng này đã có bản kế hoạch; mở bản đó để sửa.');
    const count = await this.prisma.saleCollectPlan.count({ where: { code: { startsWith: code } } });
    const lines = await this.linesFor(dto.month, project ? { projectCode: project } : {});
    return this.prisma.saleCollectPlan.create({
      data: {
        code: count ? `${code}-${count + 1}` : code, month: dto.month, projectCode: project, createdById: req.auth.sub,
        lines: { create: lines },
      },
    });
  }

  /**
   * Their «tạo khoản thu ở Kế hoạch thu» from the due-debt report: the ticked contracts join the month's plan that is still
   * being drafted (the group-wide one, made if missing); a contract already on it is left as it is.
   */
  @Post('add')
  @Need('sale.receipts', 'sale.deal')
  async add(@Body(body(AddDto)) dto: AddDto, @Req() req: AuthedRequest) {
    const open = await this.prisma.saleCollectPlan.findMany({ where: { month: dto.month, status: { in: ['DRAFT', 'RETURNED', 'PENDING', 'APPROVED'] } }, include: { lines: { select: { contractId: true } } }, orderBy: { createdAt: 'desc' } });
    let plan = open.find((p) => p.status === 'DRAFT' || p.status === 'RETURNED');
    if (!plan && open.length) throw new ConflictException(`Kế hoạch thu tháng ${dto.month.slice(5)}/${dto.month.slice(0, 4)} đã trình duyệt; lập phiên bản mới rồi thêm căn.`);
    const have = new Set((plan?.lines ?? []).flatMap((l) => (l.contractId ? [l.contractId] : [])));
    const wanted = dto.contractIds.filter((id) => !have.has(id));
    const lines = wanted.length ? await this.linesFor(dto.month, {}, wanted) : [];
    if (!lines.length) return { planId: plan?.id ?? null, added: 0 };
    plan ??= await this.prisma.saleCollectPlan.create({ data: { code: `KHT-${dto.month}`, month: dto.month, projectCode: '', createdById: req.auth.sub }, include: { lines: { select: { contractId: true } } } });
    await this.prisma.saleCollectPlanLine.createMany({ data: lines.map((l) => ({ ...l, planId: plan.id })) });
    return { planId: plan.id, added: lines.length };
  }

  /** One line per contract owing up to the month's end, from its schedule; a part already late is expected on the 1st. */
  private async linesFor(month: string, where: { projectCode?: string }, contractIds?: string[]) {
    const today = vnDay(new Date());
    const end = `${month}-31`;
    const rows = (await scheduleRows(this.prisma, today, where, contractIds ? { contractId: { in: contractIds } } : {})).filter((i) => i.owed > 0n && i.dueOn <= end);
    const byContract = new Map<string, { contractId: string; projectCode: string; unit: string; customer: string; owed: bigint; on: string }>();
    for (const i of rows) {
      const c = i.contract;
      const on = i.dueOn < `${month}-01` ? `${month}-01` : i.dueOn;
      const r = byContract.get(c.id) ?? { contractId: c.id, projectCode: c.projectCode, unit: c.unit.code, customer: c.customer.name, owed: 0n, on };
      r.owed += i.owed;
      if (on < r.on) r.on = on;
      byContract.set(c.id, r);
    }
    const left = await this.prisma.saleInstallment.groupBy({ by: ['contractId'], where: { contractId: { in: [...byContract.keys()] } }, _sum: { amount: true, paidAmount: true } });
    return [...byContract.values()].map((r) => {
      const s = left.find((x) => x.contractId === r.contractId)?._sum;
      return { contractId: r.contractId, projectCode: r.projectCode, unitCode: r.unit, customer: r.customer, debtLeft: Number(s?.amount ?? 0) - Number(s?.paidAmount ?? 0), expected: Number(r.owed), expectedOn: new Date(r.on), basis: 'SCHEDULE' };
    });
  }

  @Put(':id')
  @Need('sale.receipts', 'sale.deal')
  async save(@Param('id', ParseUUIDPipe) id: string, @Body(body(SaveDto)) dto: SaveDto) {
    const p = await this.plan(id);
    const editable = p.status === 'DRAFT' || p.status === 'RETURNED';
    for (const l of dto.lines) {
      const old = p.lines.find((x) => x.id === l.id);
      if (!old) throw new BadRequestException('Dòng kế hoạch không thuộc bản này.');
      if (editable && l.expected > Number(old.debtLeft) && Number(old.debtLeft) > 0 && !l.note?.trim() && !l.explain?.trim()) throw new BadRequestException(`Căn ${old.unitCode}: số dự kiến vượt công nợ còn lại, ghi giải trình.`);
      if (editable && !l.expectedOn.startsWith(p.month)) throw new BadRequestException(`Căn ${old.unitCode}: ngày dự kiến thu phải trong tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}.`);
    }
    // An approved plan keeps its figures; only the reason a line was not collected is still written.
    await this.prisma.$transaction([
      ...dto.lines.map((l) => this.prisma.saleCollectPlanLine.update({ where: { id: l.id }, data: editable ? { expected: l.expected, expectedOn: new Date(l.expectedOn), basis: l.basis, ability: l.ability, note: l.note ?? '', missReason: l.missReason ?? '', ...(l.fundSource && { fundSource: l.fundSource }), ...(l.scope && { scope: l.scope }), explain: l.explain ?? '' } : { missReason: l.missReason ?? '' } })),
      ...(editable ? [this.prisma.saleCollectPlan.update({ where: { id }, data: { note: dto.note ?? p.note } })] : []),
    ]);
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('sale.receipts', 'sale.deal')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT' && p.status !== 'RETURNED') throw new ConflictException('Bản kế hoạch đã gửi trình duyệt.');
    if (!p.lines.length) throw new BadRequestException('Bản kế hoạch chưa có dòng nào.');
    const total = p.lines.reduce((t, l) => t + Number(l.expected), 0);
    const request = await this.approvals.submit({
      ruleCode: SALE_RULE.collectPlan, docRef: `SALE_COLLECT_PLAN/${p.code}`, title: `Kế hoạch thu ${p.code} · tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}`, link: '/ke-hoach-thu-kd',
      amount: 0, projectCode: p.projectCode || null, createdById: req.auth.sub, payload: { collectPlanId: id, expected: total },
    });
    return this.prisma.saleCollectPlan.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } });
  }

  @Post(':id/decide')
  @Need('sale.view')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const p = await this.plan(id);
    if (p.status !== 'PENDING') throw new ConflictException('Bản kế hoạch không ở trạng thái chờ duyệt.');
    const approve = dto.decision === 'APPROVE';
    await decideOn(this.approvals, p.approvalRequestId, req.auth.sub, approve, dto.note);
    if (approve) return this.prisma.saleCollectPlan.update({ where: { id }, data: { approvedById: req.auth.sub } });
    await this.catchUp();
    return this.prisma.saleCollectPlan.update({ where: { id }, data: { note: dto.note ? `${p.note}\nTrả lại: ${dto.note}`.trim() : p.note } });
  }

  /** A request rejected or withdrawn in the approval centre sends its plan back to be edited. */
  private async catchUp() {
    const waiting = await this.prisma.saleCollectPlan.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleCollectPlan.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId) === 'REJECTED' ? 'RETURNED' : 'DRAFT', approvalRequestId: null } });
  }

  /** Their «Tạo dòng thu bán mới»: money expected from units still to sell, units × average price × the share collected. */
  @Post(':id/lines')
  @Need('sale.receipts', 'sale.deal')
  async newSale(@Param('id', ParseUUIDPipe) id: string, @Body(body(NewSaleDto)) dto: NewSaleDto) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT' && p.status !== 'RETURNED') throw new ConflictException('Thêm dòng vào bản kế hoạch đang soạn.');
    if (!dto.expectedOn.startsWith(p.month)) throw new BadRequestException(`Ngày dự kiến thu phải trong tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}.`);
    if (dto.percent > 100) throw new BadRequestException('Tỷ lệ dự kiến thu không quá 100%.');
    const expected = Math.round((dto.units * dto.unitPrice * dto.percent) / 100);
    return this.prisma.saleCollectPlanLine.create({
      data: { planId: id, projectCode: dto.projectCode, unitCode: 'Bán mới', customer: `${dto.units} căn × ${dto.unitPrice.toLocaleString('vi-VN')} đ × ${dto.percent}%`, expected, expectedOn: new Date(dto.expectedOn), basis: 'OTHER', note: dto.note ?? '' },
    });
  }

  /** Their «Lập phiên bản mới»: a draft copy of an approved plan; the approved one holds until the new one is approved. */
  @Post(':id/version')
  @Need('sale.receipts', 'sale.deal')
  async version(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.plan(id);
    if (p.status !== 'APPROVED') throw new ConflictException('Lập phiên bản mới từ bản kế hoạch đã duyệt.');
    if (await this.prisma.saleCollectPlan.count({ where: { previousId: id, status: { in: ['DRAFT', 'PENDING', 'RETURNED'] } } })) throw new ConflictException('Đã có phiên bản mới đang soạn.');
    const version = p.version + 1;
    return this.prisma.saleCollectPlan.create({
      data: {
        code: `${p.code.replace(/-v\d+$/, '')}-v${version}`, month: p.month, projectCode: p.projectCode, note: p.note, version, previousId: id, createdById: req.auth.sub,
        lines: { create: p.lines.map((l) => ({ contractId: l.contractId, projectCode: l.projectCode, unitCode: l.unitCode, customer: l.customer, debtLeft: l.debtLeft, expected: l.expected, expectedOn: l.expectedOn, basis: l.basis, ability: l.ability, note: l.note, fundSource: l.fundSource, scope: l.scope, explain: l.explain, ownerId: l.ownerId })) },
      },
    });
  }

  /** Their «Chuyển lịch»: an approved line moves to another day of the month with a reason; the first planned day is kept. */
  @Post(':id/lines/:lineId/move')
  @Need('sale.receipts', 'sale.deal')
  async move(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(MoveDto)) dto: MoveDto) {
    const p = await this.plan(id);
    if (p.status !== 'APPROVED') throw new ConflictException('Chuyển lịch trên bản kế hoạch đã duyệt; bản đang soạn thì sửa trực tiếp.');
    const l = p.lines.find((x) => x.id === lineId);
    if (!l) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    if (!dto.to.startsWith(p.month)) throw new BadRequestException(`Ngày mới phải trong tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}; sang tháng sau thì đưa vào kế hoạch tháng sau.`);
    return this.prisma.saleCollectPlanLine.update({ where: { id: lineId }, data: { expectedOn: new Date(dto.to), movedFrom: l.movedFrom ?? l.expectedOn, moveReason: dto.reason } });
  }

  @Delete(':id')
  @Need('sale.receipts', 'sale.deal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.plan(id);
    if (p.status !== 'DRAFT' && p.status !== 'RETURNED') throw new ConflictException('Chỉ xoá được bản kế hoạch chưa trình.');
    await this.prisma.saleCollectPlan.delete({ where: { id } });
    return { ok: true };
  }

  private async plan(id: string) {
    const p = await this.prisma.saleCollectPlan.findUnique({ where: { id }, include: { lines: { orderBy: [{ expectedOn: 'asc' }, { unitCode: 'asc' }] } } });
    if (!p) throw new NotFoundException('Không tìm thấy bản kế hoạch.');
    return p;
  }
}
