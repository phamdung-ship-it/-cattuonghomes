import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import { assertEditable, catchUp, sendRecord, withdrawRecord } from '../common/record-flow';
import { costControl, levelOf, param, packagePrices } from '../cost/control';
import type { PlanKind, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { SELECTION_METHODS } from './catalog';

export const PLAN_RULE = 'PROCUREMENT_PLAN';
const KINDS: PlanKind[] = ['FIRST', 'ADJUSTMENT', 'ADDITION'];

class LineDto {
  @IsUUID() packageId!: string;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsIn(Object.keys(SELECTION_METHODS)) selectionMethod!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) scope?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) funding?: string;
  @IsOptional() @IsInt() @Min(0) durationDays?: number | null;
  @IsOptional() @IsDateString({ strict: true }) startOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) resultOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) signOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) inviter?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}
class PlanFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsIn(KINDS) kind?: PlanKind;
  @IsOptional() @IsUUID() replacesId?: string | null;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) reason?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) decisionRef?: string;
  @IsOptional() @IsDateString({ strict: true }) decidedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) summary?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
}
class CreatePlan extends PlanFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/** MN-16 «Kế hoạch giao thầu» (SCR-T4-01): plan versions with package lines; the approved plan is the KHLCNT gate NT-01 asks for. */
@Controller('procurement/plans')
export class PlansController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(PLAN_RULE, async (r) => {
      const id = (r.payload as { procurementPlanId?: string }).procurementPlanId;
      if (!id) return;
      const moved = await this.prisma.procurementPlan.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Kế hoạch này không còn chờ duyệt.');
      // NT-01 reads the decision on the lot: an approved plan files it for every lot its packages stand for.
      const plan = await this.prisma.procurementPlan.findUniqueOrThrow({ where: { id }, include: { lines: { include: { package: true } } } });
      for (const l of plan.lines.filter((x) => x.package.lotCode)) {
        await this.prisma.lot.updateMany({ where: { projectCode: plan.projectCode, code: l.package.lotCode!, planDecisionRef: null }, data: { planDecisionRef: plan.decisionRef || plan.code, planDecidedOn: plan.decidedOn ?? new Date() } });
      }
    });
  }

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    const where: Prisma.ProcurementPlanWhereInput = { projectCode: q.project ?? '' };
    await catchUp(this.prisma, this.prisma.procurementPlan as never, await this.prisma.procurementPlan.findMany({ where: { ...where, status: 'PENDING' } }));
    const page = await paged(this.prisma.procurementPlan.findMany({ where, include: { _count: { select: { lines: true } } }, ...pageArgs(q, ['code', 'decidedOn?'], 'decidedOn?:desc', 'code') }), this.prisma.procurementPlan.count({ where }));
    const effective = await this.effective(q.project ?? '');
    return { ...page, items: page.items.map((p) => ({ ...this.view(p), lines: p._count.lines, effective: p.id === effective?.id })), effective: effective ? await this.detail(effective.id) : null };
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    return this.detail(id);
  }

  @Post()
  @Need('pm.contracts')
  async create(@Body(body(CreatePlan)) dto: CreatePlan, @Req() req: AuthedRequest) {
    if (!dto.code || !dto.name) throw new BadRequestException('Cần mã và tên kế hoạch.');
    await this.check(dto.projectCode, dto);
    return this.prisma.procurementPlan.create({ data: { ...this.data(dto), projectCode: dto.projectCode, code: dto.code, name: dto.name, createdById: req.auth.sub, lines: { create: this.lines(dto.lines ?? []) } } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã kế hoạch đã có trong dự án.' }));
  }

  @Patch(':id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanFields)) dto: PlanFields) {
    const cur = await this.find(id);
    assertEditable(cur);
    await this.check(cur.projectCode, dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.lines) await tx.procurementPlanLine.deleteMany({ where: { planId: id } });
      return tx.procurementPlan.update({ where: { id }, data: { ...this.data(dto), ...(dto.code && { code: dto.code }), ...(dto.name && { name: dto.name }), ...(dto.lines && { lines: { create: this.lines(dto.lines) } }) } });
    }).catch((e) => friendlyWriteError(e, { unique: 'Mã kế hoạch đã có trong dự án.' }));
  }

  @Delete(':id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    assertEditable(await this.find(id));
    await this.prisma.procurementPlan.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.contracts')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const p = await this.find(id);
    if (!p.lines.length) throw new BadRequestException('Kế hoạch chưa có gói thầu nào.');
    if (!p.decisionRef) throw new BadRequestException('Ghi số quyết định phê duyệt kế hoạch trước khi gửi.');
    const prices = await packagePrices(this.prisma, p.projectCode);
    const amount = p.lines.reduce((t, l) => t + Number(prices.find((x) => x.id === l.packageId)?.control ?? 0n), 0);
    return sendRecord(this.approvals, this.prisma.procurementPlan as never, p, {
      ruleCode: PLAN_RULE, docRef: `KHLCNT-${p.projectCode}-${p.code}`, title: `Kế hoạch lựa chọn nhà thầu ${p.code} · ${p.name}`, amount,
      link: `/ke-hoach-giao-thau?project=${p.projectCode}&id=${p.id}`, projectCode: p.projectCode, createdById: req.auth.sub, payload: { procurementPlanId: p.id },
    });
  }

  @Post(':id/withdraw')
  @Need('pm.contracts')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.procurementPlan as never, await this.find(id), req.auth.sub);
  }

  /** The plan in force: the newest approved one no approved adjustment replaces. */
  private async effective(project: string) {
    const approved = await this.prisma.procurementPlan.findMany({ where: { projectCode: project, status: 'APPROVED' }, orderBy: [{ decidedOn: 'desc' }, { approvedAt: 'desc' }] });
    return approved.find((p) => !approved.some((q) => q.replacesId === p.id)) ?? null;
  }

  private async detail(id: string) {
    const p = await this.prisma.procurementPlan.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' }, include: { package: true } } } });
    if (!p) throw new NotFoundException('Không tìm thấy kế hoạch.');
    const [row] = await catchUp(this.prisma, this.prisma.procurementPlan as never, [p]);
    const [prices, control, yellow, red] = await Promise.all([packagePrices(this.prisma, p.projectCode), costControl(this.prisma, p.projectCode), param(this.prisma, 'TS-T3-CB-TMDT-VANG', 90), param(this.prisma, 'TS-T3-CB-TMDT-DO', 100)]);
    const priceOf = (pkg: string) => prices.find((x) => x.id === pkg)?.control ?? null;
    const lines = p.lines.map((l) => {
      const price = priceOf(l.packageId);
      return {
        id: l.id, packageId: l.packageId, code: l.package.code, name: l.package.name, costCode: l.package.costCode, sortOrder: l.sortOrder, selectionMethod: l.selectionMethod, methodLabel: SELECTION_METHODS[l.selectionMethod] ?? l.selectionMethod,
        scope: l.scope, funding: l.funding, durationDays: l.durationDays, startOn: day(l.startOn), resultOn: day(l.resultOn), signOn: day(l.signOn), inviter: l.inviter, note: l.note,
        price: price?.toString() ?? null, status: l.package.status, flags: [...(price === null ? ['Thiếu giá gói'] : [])],
      };
    });
    const parent = new Map(control.rows.map((r) => [r.code, r.parent]));
    const byItem = new Map<string, bigint>();
    for (const l of lines) {
      const k = (l.costCode && (parent.get(l.costCode) ?? l.costCode)) ?? 'Chưa có mã';
      byItem.set(k, (byItem.get(k) ?? 0n) + BigInt(l.price ?? '0'));
    }
    return {
      ...this.view({ ...p, status: row!.status }),
      lines,
      cards: { packages: lines.length, control: lines.reduce((t, l) => t + BigInt(l.price ?? '0'), 0n).toString(), awarded: lines.filter((l) => l.status === 'AWARDED' || l.status === 'SIGNED').length },
      byItem: [...byItem.entries()].map(([code, sum]) => {
        const tmdt = control.rows.find((r) => r.code === code)?.tmdt ?? null;
        return { code, name: control.rows.find((r) => r.code === code)?.name ?? code, price: sum.toString(), tmdt: tmdt?.toString() ?? null, pct: tmdt && tmdt > 0n ? Number((sum * 10000n) / tmdt) / 100 : null, level: levelOf(sum, tmdt ?? 0n, yellow, red) };
      }),
    };
  }

  private async find(id: string) {
    const p = await this.prisma.procurementPlan.findUnique({ where: { id }, include: { lines: true } });
    if (!p) throw new NotFoundException('Không tìm thấy kế hoạch.');
    return { ...p, status: (await catchUp(this.prisma, this.prisma.procurementPlan as never, [p]))[0]!.status };
  }

  /** BR-418c: start of selection ≤ result ≤ signing; every package belongs to the project. */
  private async check(project: string, dto: PlanFields) {
    for (const l of dto.lines ?? []) {
      const order = [l.startOn, l.resultOn, l.signOn].filter((x): x is string => !!x);
      if (order.some((d, i) => i > 0 && d < order[i - 1]!)) throw new BadRequestException('Ngày bắt đầu lựa chọn ≤ ngày phê duyệt kết quả ≤ ngày ký hợp đồng.');
    }
    const ids = [...new Set((dto.lines ?? []).map((l) => l.packageId))];
    if (ids.length && (await this.prisma.procPackage.count({ where: { id: { in: ids }, projectCode: project } })) !== ids.length) throw new BadRequestException('Gói thầu phải thuộc dự án của kế hoạch.');
    if (ids.length !== (dto.lines ?? []).length) throw new BadRequestException('Mỗi gói chỉ có một dòng trong kế hoạch.');
  }

  private data(d: PlanFields) {
    return {
      ...(d.kind && { kind: d.kind }), ...(d.replacesId !== undefined && { replacesId: d.replacesId }), ...(d.reason !== undefined && { reason: d.reason }), ...(d.decisionRef !== undefined && { decisionRef: d.decisionRef }),
      decidedOn: date(d.decidedOn), ...(d.issuer !== undefined && { issuer: d.issuer }), ...(d.summary !== undefined && { summary: d.summary }),
    };
  }

  private lines = (l: LineDto[]) => l.map((x, i) => ({
    packageId: x.packageId, sortOrder: x.sortOrder ?? i + 1, selectionMethod: x.selectionMethod, scope: x.scope ?? '', funding: x.funding ?? '', durationDays: x.durationDays ?? null,
    startOn: date(x.startOn) ?? null, resultOn: date(x.resultOn) ?? null, signOn: date(x.signOn) ?? null, inviter: x.inviter ?? '', note: x.note ?? '',
  }));

  private view(p: { id: string; code: string; name: string; kind: PlanKind; replacesId: string | null; reason: string; decisionRef: string; decidedOn: Date | null; issuer: string; summary: string; status: string; requestId: string | null; sourceKey: string | null }) {
    return { id: p.id, code: p.code, name: p.name, kind: p.kind, replacesId: p.replacesId, reason: p.reason, decisionRef: p.decisionRef, decidedOn: day(p.decidedOn), issuer: p.issuer, summary: p.summary, status: p.status, requestId: p.requestId, loaded: !!p.sourceKey };
  }
}
