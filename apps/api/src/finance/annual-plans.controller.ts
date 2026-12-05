import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNumberString, IsObject, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import type { AnnualPlan, CashPlanLine } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { planWorkbook, readPlanWorkbook } from './annual-plan-workbook';
import { annualSummary, BALANCE_ROWS, balanced, CASH_IN_ROWS, CASH_OUT_ROWS, cashRow, COST_ROWS, REVENUE_ROWS, type AnnualFigures, type Grid } from './annual-plans';
import { planStatus, type PlanStatus } from './plans';
import { fiscalMonths, fiscalYearOf } from './rules';

export const ANNUAL_PLAN_RULE = 'ANNUAL_PLAN';
const STATUSES: PlanStatus[] = ['DRAFT', 'CONTROL', 'APPROVAL', 'APPROVED', 'REJECTED'];

class PlanFields {
  @IsOptional() @IsNumberString() opening?: string;
  @IsOptional() @IsObject() cashIn?: Record<string, string[]>;
  @IsOptional() @IsObject() cashOut?: Record<string, string[]>;
  @IsOptional() @IsObject() revenue?: Record<string, string[]>;
  @IsOptional() @IsObject() costs?: Record<string, string[]>;
  @IsOptional() @IsObject() balanceSheet?: Record<string, string>;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CreatePlan extends PlanFields {
  @IsString() @Length(1, 20) entityCode!: string;
  @IsInt() @Min(2020) @Max(2100) fiscalYear!: number;
}

class DecideDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

const AMOUNT = /^-?\d{1,18}$/;
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const str = (xs: bigint[]) => xs.map(String);

/** A sheet typed on the screen: only the rows the sheet has, twelve whole-đồng amounts each, April first. */
function grid(raw: Record<string, string[]> | undefined, rows: readonly string[], what: string): Grid {
  const out: Grid = {};
  for (const [key, cells] of Object.entries(raw ?? {})) {
    if (!rows.includes(key)) throw new BadRequestException(`${what}: dòng «${key}» không có trong biểu.`);
    if (!Array.isArray(cells) || cells.length !== 12 || !cells.every((c) => AMOUNT.test(String(c)))) throw new BadRequestException(`${what}: dòng «${key}» cần đủ 12 tháng, số nguyên.`);
    out[key] = cells.map((c) => BigInt(c));
  }
  return out;
}

const fromJson = (j: unknown): Grid => Object.fromEntries(Object.entries((j ?? {}) as Record<string, string[]>).map(([k, v]) => [k, v.map((x) => BigInt(x))]));
const toJson = (g: Grid) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, str(v)]));

/**
 * FIN-AN01 «KH năm từng đơn vị», FIN-AN02 «Hợp nhất KH năm theo khối», FIN-AN03 «Hợp nhất KH năm Tập đoàn» of the Khối's
 * Tài chính – Kế toán app. A plan is one legal entity's fiscal year, in versions; it is controlled by FIN-01 and approved by
 * BOD-01 through the matrix. Its cash flows are cash_plan_line rows by group and month, so they read like the monthly plan.
 */
@Controller('finance/annual-plans')
export class AnnualPlansController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(ANNUAL_PLAN_RULE, async (r) => {
      const id = (r.payload as { planId?: string }).planId;
      if (!id) return;
      const now = new Date();
      await this.prisma.$transaction([
        this.prisma.annualPlan.updateMany({ where: { id, approvalRequestId: r.id }, data: { approvedAt: now } }),
        this.prisma.cashPlanLine.updateMany({ where: { annualPlanId: id }, data: { approvedAt: now } }),
      ]);
    });
  }

  @Get()
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async list(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest) {
    const plans = await this.prisma.annualPlan.findMany({
      where: { ...(Number(q.year) && { fiscalYear: Number(q.year) }), ...(q.entity && { entityCode: q.entity }) },
      include: { lines: true }, orderBy: [{ fiscalYear: 'desc' }, { entityCode: 'asc' }, { version: 'desc' }], take: 1000,
    });
    const rows = await this.decorate(plans);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));
    const status = STATUSES.find((s) => s === q.status);
    const text = q.q?.trim() ? fold(q.q.trim()) : '';
    const shown = rows.filter((r) => (!status || r.status === status) && (!text || fold(`${r.code} ${r.entityCode} ${r.entityName} ${r.note}`).includes(text)));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return { items: shown.slice(page * size, page * size + size).map(({ figures: _, ...r }) => r), total: shown.length, counts, canEdit: can(req.auth, 'fin.cash', 'fin.budget') };
  }

  /** The sheets' rows, so the screen draws the same grid the API checks. */
  @Get('rows')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  rows() {
    return { cashIn: CASH_IN_ROWS, cashOut: CASH_OUT_ROWS, revenue: REVENUE_ROWS, costs: COST_ROWS, balanceSheet: BALANCE_ROWS };
  }

  /** FIN-AN02 / FIN-AN03: each active legal entity of the Khối with its latest plan of the year, summed month by month. */
  @Get('consolidation')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async consolidation(@Query('year') year: string | undefined, @Query('basis') basisParam: string | undefined) {
    const fy = Number(year) || fiscalYearOf(vnDay(new Date()));
    // OFFICIAL counts approved plans only and stays locked until every entity has one, so a part never passes for the whole.
    const basis = basisParam === 'LATEST' ? 'LATEST' : 'OFFICIAL';
    const [entities, plans] = await Promise.all([
      this.prisma.legalEntity.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } }),
      this.prisma.annualPlan.findMany({ where: { fiscalYear: fy, ...(basis === 'OFFICIAL' && { approvedAt: { not: null } }) }, include: { lines: true }, orderBy: { version: 'desc' } }),
    ]);
    const latest = new Map<string, AnnualPlan & { lines: CashPlanLine[] }>();
    for (const p of plans) if (!latest.has(p.entityCode)) latest.set(p.entityCode, p);
    const decorated = new Map((await this.decorate([...latest.values()])).map((p) => [p.entityCode, p]));
    const rows = entities.map((e) => ({ ...e, plan: decorated.get(e.code) ?? null }));
    const missing = rows.filter((r) => !r.plan).map((r) => ({ code: r.code, name: r.name }));
    const ready = !missing.length && rows.length > 0;
    const counted = ready || basis === 'LATEST' ? rows.filter((r) => r.plan) : [];
    const zero = () => Array<bigint>(12).fill(0n);
    const monthly = { cashIn: zero(), cashOut: zero(), opening: zero(), closing: zero() };
    const byGroup = { IN: new Map<string, bigint>(), OUT: new Map<string, bigint>() };
    for (const r of counted) {
      const s = annualSummary(r.plan!.figures);
      (['cashIn', 'cashOut', 'opening', 'closing'] as const).forEach((k) => s[k].forEach((v, i) => { monthly[k][i]! += v; }));
      for (const l of latest.get(r.code)!.lines) {
        const label = (l.direction === 'IN' ? CASH_IN_ROWS : CASH_OUT_ROWS)[cashRow(l.direction, l.category) as 'other'];
        byGroup[l.direction].set(label, (byGroup[l.direction].get(label) ?? 0n) + big(l.amount));
      }
    }
    const groups = (d: 'IN' | 'OUT') => [...byGroup[d]].map(([group, amount]) => ({ group, amount: amount.toString() }));
    const tot = (xs: bigint[]) => xs.reduce((s, v) => s + v, 0n);
    return {
      year: fy, basis, ready, missing, months: fiscalMonths(fy),
      entities: rows.map((r) => ({ code: r.code, name: r.name, plan: r.plan && (({ figures: _, ...p }) => p)(r.plan) })),
      monthly: { cashIn: str(monthly.cashIn), cashOut: str(monthly.cashOut), opening: str(monthly.opening), closing: str(monthly.closing) },
      totals: { cashIn: tot(monthly.cashIn).toString(), cashOut: tot(monthly.cashOut).toString(), net: (tot(monthly.cashIn) - tot(monthly.cashOut)).toString(), closing: monthly.closing[11]!.toString() },
      groups: { IN: groups('IN'), OUT: groups('OUT') },
    };
  }

  @Get(':id')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const [p] = await this.decorate([await this.plan(id)]);
    const { figures, ...rest } = p!;
    const s = annualSummary(figures);
    const out = (g: Grid) => toJson(g);
    return {
      ...rest, opening: figures.opening.toString(), cashIn: out(figures.cashIn), cashOut: out(figures.cashOut), revenue: out(figures.revenue), costs: out(figures.costs),
      balanceSheet: Object.fromEntries(Object.entries(figures.balanceSheet).map(([k, v]) => [k, v.toString()])), months: fiscalMonths(p!.fiscalYear),
      summary: { cashIn: str(s.cashIn), cashOut: str(s.cashOut), opening: str(s.opening), closing: str(s.closing), net: str(s.net), revenue: str(s.revenue), costs: str(s.costs), profit: str(s.profit), assets: s.assets.toString(), sources: s.sources.toString(), difference: s.difference.toString() },
      canEdit: can(req.auth, 'fin.cash', 'fin.budget') && (p!.status === 'DRAFT' || p!.status === 'REJECTED'),
    };
  }

  /** «Lập kế hoạch năm»: a new version of the entity's plan for the year; the earlier versions stay as they were. */
  @Post()
  @Need('fin.cash', 'fin.budget')
  async create(@Body(body(CreatePlan)) dto: CreatePlan, @Req() req: AuthedRequest) {
    if (!(await this.prisma.legalEntity.findUnique({ where: { code: dto.entityCode } }))) throw new BadRequestException('Không tìm thấy pháp nhân.');
    const figures = await this.figures(dto);
    const last = await this.prisma.annualPlan.findFirst({ where: { entityCode: dto.entityCode, fiscalYear: dto.fiscalYear }, orderBy: { version: 'desc' } });
    if (last && !last.approvedAt && (await this.decorate([{ ...last, lines: [] }]))[0]!.status !== 'REJECTED') throw new ConflictException(`Pháp nhân đã có phiên bản ${last.version} chưa duyệt của năm này; sửa phiên bản đó.`);
    const plan = await this.prisma.annualPlan.create({
      data: { entityCode: dto.entityCode, fiscalYear: dto.fiscalYear, version: (last?.version ?? 0) + 1, opening: figures.opening.toString(), revenue: toJson(figures.revenue), costs: toJson(figures.costs), balanceSheet: this.bsJson(figures.balanceSheet), note: dto.note ?? '', createdById: req.auth.sub },
    });
    await this.writeLines(plan, figures, req.auth.sub);
    return { id: plan.id, version: plan.version };
  }

  @Patch(':id')
  @Need('fin.cash', 'fin.budget')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanFields)) dto: PlanFields, @Req() req: AuthedRequest) {
    const [current] = await this.decorate([await this.plan(id)]);
    if (current!.status !== 'DRAFT' && current!.status !== 'REJECTED') throw new ConflictException('Kế hoạch đã trình không sửa được; lập phiên bản mới để điều chỉnh.');
    await this.save(id, await this.figures(dto, current!.figures), req.auth.sub, dto.note);
    return { id };
  }

  /** «Xuất Excel»: every tab of the screen, one sheet each, with the saved figures. */
  @Get(':id/export')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async export(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const [p] = await this.decorate([await this.plan(id)]);
    this.sendXlsx(res, `Ke-hoach-nam-${p!.code}.xlsx`, await planWorkbook(p!.figures));
  }

  /** «Tải mẫu»: the same sheets, empty. */
  @Get(':id/import/template')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async importTemplate(@Res() res: Response) {
    this.sendXlsx(res, 'Mau-ke-hoach-nam.xlsx', await planWorkbook(null));
  }

  /** «Tải Excel lên»: a file laid out like the template, checked row by row before it fills the draft. */
  @Post(':id/import/preview')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importPreview(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() upload: Express.Multer.File | undefined) {
    const plan = await this.draft(id);
    const rows = await this.readImport(upload);
    return { rows: rows.map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { entity: plan.entityCode, item: r.sheet, month: r.month, content: r.content, amount: r.amount === null ? null : Number(r.amount) } })) };
  }

  @Post(':id/import/commit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importCommit(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() upload: Express.Multer.File | undefined, @Body() b: Record<string, string>, @Req() req: AuthedRequest) {
    const plan = await this.draft(id);
    const wanted = new Set(String(b.rows ?? '').split(',').map(Number).filter(Boolean));
    const figures = structuredClone(plan.figures);
    const failed: { row: number; message: string }[] = [];
    let created = 0;
    for (const r of (await this.readImport(upload)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      r.apply(figures);
      created++;
    }
    if (created) await this.save(id, figures, req.auth.sub);
    return { created, failed };
  }

  @Delete(':id')
  @Need('fin.cash', 'fin.budget')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const [current] = await this.decorate([await this.plan(id)]);
    if (current!.status !== 'DRAFT' && current!.status !== 'REJECTED') throw new ConflictException('Chỉ xoá được kế hoạch nháp hoặc bị từ chối.');
    await this.prisma.annualPlan.delete({ where: { id } });
    return { ok: true };
  }

  /** «Trình»: to FIN-01 for control, then BOD-01; refused while the balance sheet does not balance. */
  @Post(':id/submit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const [p] = await this.decorate([await this.plan(id)]);
    if (p!.status !== 'DRAFT' && p!.status !== 'REJECTED') throw new ConflictException('Kế hoạch đã trình.');
    const s = annualSummary(p!.figures);
    if (!balanced(s.difference)) throw new ConflictException(`Cân đối kế toán đang chênh ${s.difference.toLocaleString('vi-VN')}. Cân đối trước khi trình.`);
    const request = await this.approvals.submit({
      ruleCode: ANNUAL_PLAN_RULE, docRef: `ANNUAL_PLAN/${p!.entityCode}/${p!.fiscalYear}/${p!.version}/${Date.now()}`, title: `Kế hoạch tài chính năm ${p!.fiscalYear}-${p!.fiscalYear + 1} · ${p!.entityName} · phiên bản ${p!.version}`,
      link: `/ke-hoach-nam/${id}`, amount: Number(s.totalOut), projectCode: null, createdById: req.auth.sub, payload: { planId: id },
    });
    await this.prisma.annualPlan.update({ where: { id }, data: { approvalRequestId: request.id } });
    return { approvalId: request.id };
  }

  /** «Kiểm soát» / «Phê duyệt» or «Trả lại» from the plan itself: the step waiting now, by the approval engine. */
  @Post(':id/decide')
  @HttpCode(200)
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const p = await this.plan(id);
    const r = p.approvalRequestId ? await this.prisma.approvalRequest.findUnique({ where: { id: p.approvalRequestId } }) : null;
    if (!r || r.status !== 'PENDING') throw new ConflictException('Kế hoạch không chờ duyệt.');
    await this.approvals.decide(r.id, req.auth.sub, dto.approve, dto.note);
    return { ok: true };
  }

  /** Only a draft takes a file: a returned plan is reworked on screen, a submitted one is a new version. */
  private async draft(id: string) {
    const [p] = await this.decorate([await this.plan(id)]);
    if (p!.status !== 'DRAFT') throw new ConflictException('Chỉ tải Excel vào phiên bản nháp.');
    return p!;
  }

  private async readImport(upload: Express.Multer.File | undefined) {
    if (!upload) throw new BadRequestException('Chọn file Excel.');
    return readPlanWorkbook(upload.buffer);
  }

  private sendXlsx(res: Response, name: string, file: Buffer) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(file);
  }

  private async save(id: string, figures: AnnualFigures, by: string, note?: string) {
    const plan = await this.prisma.annualPlan.update({
      where: { id }, data: { opening: figures.opening.toString(), revenue: toJson(figures.revenue), costs: toJson(figures.costs), balanceSheet: this.bsJson(figures.balanceSheet), ...(note !== undefined && { note }), approvalRequestId: null },
    });
    await this.writeLines(plan, figures, by);
  }

  private async plan(id: string) {
    const p = await this.prisma.annualPlan.findUnique({ where: { id }, include: { lines: true } });
    if (!p) throw new NotFoundException('Không tìm thấy kế hoạch năm.');
    return p;
  }

  /** What the request carried, or the plan as it stands, plus the sheets the screen typed in. */
  private async figures(dto: PlanFields, base?: AnnualFigures): Promise<AnnualFigures> {
    const bs: Record<string, bigint> = {};
    for (const [k, v] of Object.entries(dto.balanceSheet ?? {})) {
      if (!(k in BALANCE_ROWS)) throw new BadRequestException(`Cân đối kế toán: chỉ tiêu «${k}» không có trong biểu.`);
      if (!AMOUNT.test(String(v))) throw new BadRequestException('Cân đối kế toán: số tiền là số nguyên.');
      bs[k] = BigInt(v);
    }
    return {
      opening: dto.opening !== undefined ? BigInt(dto.opening) : base?.opening ?? 0n,
      cashIn: dto.cashIn ? grid(dto.cashIn, Object.keys(CASH_IN_ROWS), 'Dòng thu') : base?.cashIn ?? {},
      cashOut: dto.cashOut ? grid(dto.cashOut, Object.keys(CASH_OUT_ROWS), 'Dòng chi') : base?.cashOut ?? {},
      revenue: dto.revenue ? grid(dto.revenue, Object.keys(REVENUE_ROWS), 'Doanh thu') : base?.revenue ?? {},
      costs: dto.costs ? grid(dto.costs, Object.keys(COST_ROWS), 'Chi phí') : base?.costs ?? {},
      balanceSheet: dto.balanceSheet ? bs : base?.balanceSheet ?? {},
    };
  }

  private bsJson(bs: Record<string, bigint>) {
    return Object.fromEntries(Object.entries(bs).map(([k, v]) => [k, v.toString()]));
  }

  /** The cash sheets become plan lines, one per group and month that is not zero. */
  private async writeLines(plan: AnnualPlan, f: AnnualFigures, by: string) {
    const months = fiscalMonths(plan.fiscalYear);
    const rows = (['IN', 'OUT'] as const).flatMap((direction) => Object.entries(direction === 'IN' ? f.cashIn : f.cashOut).flatMap(([category, cells]) => cells.map((amount, i) => ({ direction, category, amount, month: months[i]! })).filter((c) => c.amount !== 0n)));
    await this.prisma.$transaction([
      this.prisma.cashPlanLine.deleteMany({ where: { annualPlanId: plan.id } }),
      this.prisma.cashPlanLine.createMany({ data: rows.map((r) => ({ ...r, amount: r.amount.toString(), planned: true, entityCode: plan.entityCode, annualPlanId: plan.id, createdById: by })) }),
    ]);
  }

  private async decorate(plans: (AnnualPlan & { lines: CashPlanLine[] })[]) {
    const ids = [...new Set(plans.map((p) => p.approvalRequestId).filter((x): x is string => !!x))];
    const requests = new Map((await this.prisma.approvalRequest.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, currentStep: true, steps: { orderBy: { order: 'asc' }, select: { check: true, label: true, positionCode: true } } } })).map((r) => [r.id, r]));
    const names = new Map((await this.prisma.legalEntity.findMany({ where: { code: { in: [...new Set(plans.map((p) => p.entityCode))] } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return plans.map((p) => {
      const r = p.approvalRequestId ? requests.get(p.approvalRequestId) : undefined;
      const step = r?.status === 'PENDING' ? r.steps[r.currentStep] : undefined;
      const lineGrid = (d: 'IN' | 'OUT') => {
        const months = fiscalMonths(p.fiscalYear), g: Grid = {};
        for (const l of p.lines.filter((x) => x.direction === d)) { const i = months.indexOf(l.month), k = cashRow(d, l.category); if (i >= 0) { g[k] ??= Array<bigint>(12).fill(0n); g[k]![i]! += big(l.amount); } }
        return g;
      };
      const figures: AnnualFigures = {
        opening: big(p.opening), cashIn: lineGrid('IN'), cashOut: lineGrid('OUT'), revenue: fromJson(p.revenue), costs: fromJson(p.costs),
        balanceSheet: Object.fromEntries(Object.entries((p.balanceSheet ?? {}) as Record<string, string>).map(([k, v]) => [k, BigInt(v)])),
      };
      const s = annualSummary(figures);
      return {
        id: p.id, code: `KHN-${p.fiscalYear}-${p.entityCode}-V${p.version}`, entityCode: p.entityCode, entityName: names.get(p.entityCode) ?? p.entityCode, fiscalYear: p.fiscalYear, version: p.version, note: p.note,
        status: planStatus(p, r ? { status: r.status, check: step?.check ?? false } : null), waitingOn: step ? { label: step.label, mine: false } : null, updatedAt: p.updatedAt,
        totals: { cashIn: s.totalIn.toString(), cashOut: s.totalOut.toString(), net: (s.totalIn - s.totalOut).toString(), closing: s.closingBalance.toString(), revenue: s.totalRevenue.toString(), profit: (s.totalRevenue - s.totalCosts).toString(), difference: s.difference.toString() },
        figures,
      };
    });
  }
}
