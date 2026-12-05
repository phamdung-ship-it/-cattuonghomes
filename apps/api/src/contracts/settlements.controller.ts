import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { body, fold, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsNumberString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import { lineOfContract } from '../finance/budgets';
import type { ContractSettlement, ProjectSettlement } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { acceptedOf } from '../site/inspections.controller';
import { amountOf, fromMilli, percentOf } from '../site/rules';

export const SETTLEMENT_RULE = 'CONTRACT_SETTLEMENT';
export const PROJECT_SETTLEMENT_RULE = 'PROJECT_SETTLEMENT';
/** The lot's fixed sub-folder for as-built drawings (dossier tree REPEAT.lot, number 09). */
export const AS_BUILT_FOLDER = 'Bản vẽ hoàn công';

class DraftDto {
  @IsOptional() @IsNumberString({ no_symbols: true }) extraPenalty?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) note?: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const OPEN = ['DRAFT', 'REJECTED'] as const;
const money = (s: ContractSettlement) => ({ ...s, works: s.works.toFixed(0), penalty: s.penalty.toFixed(0), extraPenalty: s.extraPenalty.toFixed(0), paid: s.paid.toFixed(0), retention: s.retention.toFixed(0), balance: s.balance.toFixed(0) });
const projectMoney = (s: ProjectSettlement) => ({ ...s, contracts: s.contracts.toFixed(0), others: s.others.toFixed(0), total: s.total.toFixed(0) });

/** What a settlement owes: works done, less penalties and what was paid; the retention part waits for the warranty to end. */
export function settlementFigures(i: { works: bigint; claimPenalties: bigint; extraPenalty: bigint; paid: bigint; retentionRate: { toString(): string } | null }) {
  const penalty = i.claimPenalties + i.extraPenalty;
  return { works: i.works, penalty, paid: i.paid, retention: percentOf(i.works, i.retentionRate), balance: i.works - penalty - i.paid };
}

/** TT-07 contract final accounts (gate C-10) and TT-08 the project's capital settlement. */
@Controller('settlements')
export class SettlementsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(SETTLEMENT_RULE, async (r) => {
      const id = (r.payload as { settlementId: string }).settlementId;
      await this.prisma.$transaction(async (tx) => {
        const s = await tx.contractSettlement.findUnique({ where: { id } });
        if (!s || s.status !== 'PENDING') throw new ConflictException('Quyết toán này không còn chờ duyệt.');
        await tx.contractSettlement.update({ where: { id }, data: { status: 'APPROVED', approvedAt: new Date() } });
        // What the owner finally pays for the contract; the budget counts it in place of value and appendices.
        await tx.contract.update({ where: { id: s.contractId }, data: { settledValue: (big(s.works) - big(s.penalty)).toString(), status: 'CLOSED' } });
      });
    });
    approvals.onApproved(PROJECT_SETTLEMENT_RULE, async (r) => {
      const moved = await this.prisma.projectSettlement.updateMany({ where: { projectCode: (r.payload as { projectCode: string }).projectCode, status: 'PENDING' }, data: { status: 'APPROVED', approvedAt: new Date() } });
      if (!moved.count) throw new ConflictException('Quyết toán dự án không còn chờ duyệt.');
    });
  }

  /** Every signed contract of the project with where its final account stands. */
  @Get()
  @Need('pm.contracts.view')
  async list(@Query('project') project: string) {
    const rows = await this.prisma.contract.findMany({ where: { projectCode: project ?? '', number: { not: null }, status: { not: 'DRAFT' } }, include: { settlement: true }, orderBy: [{ lotCode: 'asc' }, { number: 'asc' }] });
    return Promise.all(rows.map(async ({ settlement, ...c }) => {
      const s = await this.catchUp(settlement);
      return { id: c.id, number: c.number, name: c.name, kind: c.kind, contractor: c.contractor, lotCode: c.lotCode, status: c.status, value: (big(c.value) + big(c.appendixValue)).toString(), settledValue: c.settledValue?.toFixed(0) ?? null, settlement: s ? { id: s.id, status: s.status, works: s.works.toFixed(0), balance: s.balance.toFixed(0) } : null };
    }));
  }

  @Get('contract/:id')
  @Need('pm.contracts.view')
  async ofContract(@Param('id', ParseUUIDPipe) id: string) {
    const contract = await this.contract(id);
    const saved = await this.catchUp(await this.prisma.contractSettlement.findUnique({ where: { contractId: id } }));
    const live = await this.figures(id, saved ? big(saved.extraPenalty) : 0n);
    return {
      contract: { id, number: contract.number, name: contract.name, contractor: contract.contractor, lotCode: contract.lotCode, status: contract.status, value: contract.value.toFixed(0), appendixValue: contract.appendixValue?.toFixed(0) ?? null },
      live: { ...live, works: live.works.toString(), penalty: live.penalty.toString(), paid: live.paid.toString(), retention: live.retention.toString(), balance: live.balance.toString() },
      saved: saved ? money(saved) : null,
      blockers: await this.blockers(contract),
    };
  }

  /** Drawn up again from today's records each time, until it is submitted. */
  @Post('contract/:id')
  @Need('pm.contracts')
  async draw(@Param('id', ParseUUIDPipe) id: string, @Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    const contract = await this.contract(id);
    if (contract.status === 'DRAFT') throw new ConflictException('Hợp đồng chưa ký thì chưa quyết toán.');
    const saved = await this.catchUp(await this.prisma.contractSettlement.findUnique({ where: { contractId: id } }));
    if (saved && !OPEN.includes(saved.status as (typeof OPEN)[number])) throw new ConflictException('Quyết toán đã trình duyệt; rút về trước khi lập lại.');
    const extra = dto.extraPenalty !== undefined ? BigInt(dto.extraPenalty) : saved ? big(saved.extraPenalty) : 0n;
    const f = await this.figures(id, extra);
    const data = { works: f.works.toString(), penalty: f.penalty.toString(), extraPenalty: extra.toString(), paid: f.paid.toString(), retention: f.retention.toString(), balance: f.balance.toString(), lines: f.lines, note: dto.note ?? saved?.note ?? '', status: 'DRAFT' as const, requestId: null };
    return money(await this.prisma.contractSettlement.upsert({ where: { contractId: id }, create: { contractId: id, createdById: req.auth.sub, ...data }, update: data }));
  }

  @Post(':id/submit')
  @Need('pm.contracts')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.settlement(id);
    if (s.status !== 'DRAFT' && s.status !== 'REJECTED') throw new ConflictException('Quyết toán này đã trình duyệt.');
    const contract = await this.contract(s.contractId);
    const blocked = await this.blockers(contract);
    if (blocked.length) throw new ConflictException(`Chưa đủ điều kiện quyết toán: ${blocked.join('; ')}.`);
    const request = await this.approvals.submit({
      ruleCode: SETTLEMENT_RULE, docRef: `QT-${contract.number ?? contract.id}`,
      title: `Quyết toán hợp đồng ${contract.number ?? contract.name} · ${contract.contractor}`, amount: Number(s.works),
      link: `/quyet-toan?project=${contract.projectCode}&contract=${contract.id}`, projectCode: contract.projectCode, partnerKey: fold(contract.contractor), packageCode: contract.lotCode,
      createdById: req.auth.sub, payload: { settlementId: id },
    });
    return money(await this.prisma.contractSettlement.update({ where: { id }, data: { status: 'PENDING', requestId: request.id } }));
  }

  @Post(':id/withdraw')
  @Need('pm.contracts')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.settlement(id);
    if (s.status !== 'PENDING' || !s.requestId) throw new ConflictException('Quyết toán này không ở bước chờ duyệt.');
    await this.approvals.cancel(s.requestId, req.auth.sub);
    return money(await this.prisma.contractSettlement.update({ where: { id }, data: { status: 'DRAFT', requestId: null } }));
  }

  @Get('project/:project')
  @Need('pm.contracts.view', 'fin.view')
  async ofProject(@Param('project') project: string) {
    const saved = await this.prisma.projectSettlement.findUnique({ where: { projectCode: project } });
    if (saved?.status === 'PENDING' && saved.requestId) {
      const moved = (await lapsed(this.prisma, [saved.requestId])).get(saved.requestId);
      if (moved) Object.assign(saved, await this.prisma.projectSettlement.update({ where: { projectCode: project }, data: { status: moved, ...(moved === 'DRAFT' && { requestId: null }) } }));
    }
    const live = await this.projectFigures(project);
    return { live, saved: saved ? projectMoney(saved) : null };
  }

  @Post('project/:project')
  @Need('pm.contracts', 'fin.budget')
  async drawProject(@Param('project') project: string, @Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    const saved = await this.prisma.projectSettlement.findUnique({ where: { projectCode: project } });
    if (saved && saved.status !== 'DRAFT' && saved.status !== 'REJECTED') throw new ConflictException('Quyết toán dự án đã trình duyệt.');
    const f = await this.projectFigures(project);
    const data = { groups: f.groups, contracts: f.contracts, others: f.others, total: f.total, note: dto.note ?? saved?.note ?? '', status: 'DRAFT' as const, requestId: null };
    return projectMoney(await this.prisma.projectSettlement.upsert({ where: { projectCode: project }, create: { projectCode: project, createdById: req.auth.sub, ...data }, update: data }));
  }

  @Post('project/:project/submit')
  @Need('pm.contracts', 'fin.budget')
  async submitProject(@Param('project') project: string, @Req() req: AuthedRequest) {
    const saved = await this.prisma.projectSettlement.findUnique({ where: { projectCode: project } });
    if (!saved) throw new NotFoundException('Lập quyết toán dự án trước khi trình.');
    if (saved.status !== 'DRAFT' && saved.status !== 'REJECTED') throw new ConflictException('Quyết toán dự án đã trình duyệt.');
    const f = await this.projectFigures(project);
    if (f.open.length) throw new ConflictException(`Còn ${f.open.length} hợp đồng chưa duyệt quyết toán: ${f.open.slice(0, 5).join(', ')}.`);
    const request = await this.approvals.submit({
      ruleCode: PROJECT_SETTLEMENT_RULE, docRef: `QTDA-${project}`, title: `Quyết toán vốn đầu tư dự án ${project}`, amount: Number(saved.total),
      link: `/quyet-toan?project=${project}&tab=du-an`, projectCode: project, createdById: req.auth.sub, payload: { projectCode: project },
    });
    return projectMoney(await this.prisma.projectSettlement.update({ where: { projectCode: project }, data: { status: 'PENDING', requestId: request.id } }));
  }

  @Post('project/:project/withdraw')
  @Need('pm.contracts', 'fin.budget')
  async withdrawProject(@Param('project') project: string, @Req() req: AuthedRequest) {
    const saved = await this.prisma.projectSettlement.findUnique({ where: { projectCode: project } });
    if (saved?.status !== 'PENDING' || !saved.requestId) throw new ConflictException('Quyết toán dự án không ở bước chờ duyệt.');
    await this.approvals.cancel(saved.requestId, req.auth.sub);
    return projectMoney(await this.prisma.projectSettlement.update({ where: { projectCode: project }, data: { status: 'DRAFT', requestId: null } }));
  }

  private async figures(contractId: string, extraPenalty: bigint) {
    const contract = (await this.prisma.contract.findUnique({ where: { id: contractId }, include: { items: { orderBy: { sortOrder: 'asc' } } } }))!;
    const [accepted, claims] = await Promise.all([
      acceptedOf(this.prisma, contract.items.map((i) => i.id)),
      this.prisma.paymentClaim.aggregate({ where: { contractId, status: 'APPROVED' }, _sum: { penalty: true } }),
    ]);
    const lines = contract.items.map((i) => ({ code: i.code, name: i.name, unit: i.unit, accepted: fromMilli(accepted.get(i.id) ?? 0n), unitPrice: i.unitPrice.toFixed(0), amount: amountOf(accepted.get(i.id) ?? 0n, big(i.unitPrice)).toString() }));
    const works = lines.reduce((s, l) => s + BigInt(l.amount), 0n);
    return { ...settlementFigures({ works, claimPenalties: big(claims._sum.penalty), extraPenalty, paid: big(contract.paid), retentionRate: contract.retentionRate }), lines };
  }

  /** Gate C-10: as-built drawings filed, no appendix half way, no nonconformity open, no payment claim pending. */
  private async blockers(c: { id: string; projectCode: string; lotCode: string | null; status: string }): Promise<string[]> {
    const out: string[] = [];
    if (c.status === 'DRAFT') out.push('hợp đồng chưa ký');
    const [appendices, claims] = await Promise.all([
      this.prisma.contractAppendix.count({ where: { contractId: c.id, status: { in: ['PENDING', 'APPROVED'] } } }),
      this.prisma.paymentClaim.count({ where: { contractId: c.id, status: { in: ['SUBMITTED', 'CONFIRMED'] } } }),
    ]);
    if (appendices) out.push(`${appendices} phụ lục đã trình hoặc đã duyệt nhưng chưa ký`);
    if (claims) out.push(`${claims} đợt thanh toán đang chờ duyệt`);
    if (c.lotCode) {
      const ncr = await this.prisma.inspection.count({ where: { projectCode: c.projectCode, lotCode: c.lotCode, ncrNumber: { not: null }, ncrClosedAt: null } });
      if (ncr) out.push(`${ncr} phiếu không phù hợp còn mở ở gói ${c.lotCode}`);
      if (!(await this.asBuiltFiles(c.projectCode, c.lotCode))) out.push(`chưa có bản vẽ hoàn công trong thư mục gói ${c.lotCode}`);
    }
    return out;
  }

  private async asBuiltFiles(project: string, lot: string): Promise<number> {
    const folders = await this.prisma.dossierFolder.findMany({ where: { projectCode: project, name: AS_BUILT_FOLDER, parent: { OR: [{ name: lot }, { name: { startsWith: `${lot} ` } }] } }, select: { id: true } });
    return folders.length ? this.prisma.storedFile.count({ where: { ownerType: DOSSIER_OWNER, ownerId: { in: folders.map((f) => f.id) }, latest: true, deletedAt: null } }) : 0;
  }

  private async projectFigures(project: string) {
    const [lines, contracts, groups, others] = await Promise.all([
      this.prisma.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: project } }),
      this.prisma.contract.findMany({ where: { projectCode: project, number: { not: null } }, include: { settlement: { select: { status: true } } } }),
      this.prisma.costGroup.findMany({ orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      this.prisma.spendRequest.findMany({ where: { budgetLine: { projectCode: project }, kind: { not: 'CONTRACT_PAYMENT' }, paidAmount: { gt: 0 } }, select: { paidAmount: true, budgetLineId: true } }),
    ]);
    const groupOf = new Map(lines.map((l) => [l.id, l.costGroupCode ?? '']));
    const sums = new Map<string, { budget: bigint; settled: bigint }>();
    const add = (code: string, k: 'budget' | 'settled', v: bigint) => { const cur = sums.get(code) ?? { budget: 0n, settled: 0n }; cur[k] += v; sums.set(code, cur); };
    for (const l of lines) add(l.costGroupCode ?? '', 'budget', big(l.amount));
    let contractTotal = 0n;
    for (const c of contracts) {
      const v = c.settledValue ? big(c.settledValue) : big(c.value) + big(c.appendixValue);
      contractTotal += v;
      add(groupOf.get(lineOfContract(c, lines) ?? '') ?? '', 'settled', v);
    }
    let otherTotal = 0n;
    for (const o of others) { otherTotal += big(o.paidAmount); add(groupOf.get(o.budgetLineId ?? '') ?? '', 'settled', big(o.paidAmount)); }
    const name = new Map(groups.map((g) => [g.code, g.name]));
    return {
      groups: [...sums.entries()].sort(([a], [b]) => (a || 'zz').localeCompare(b || 'zz')).map(([code, v]) => ({ costGroupCode: code || null, name: code ? name.get(code) ?? code : 'Chưa gắn nhóm chi phí', budget: v.budget.toString(), settled: v.settled.toString() })),
      contracts: contractTotal.toString(), others: otherTotal.toString(), total: (contractTotal + otherTotal).toString(),
      open: contracts.filter((c) => c.settlement?.status !== 'APPROVED').map((c) => c.number!),
      count: contracts.length,
    };
  }

  private async catchUp(s: ContractSettlement | null): Promise<ContractSettlement | null> {
    if (!s || s.status !== 'PENDING' || !s.requestId) return s;
    const moved = (await lapsed(this.prisma, [s.requestId])).get(s.requestId);
    return moved ? this.prisma.contractSettlement.update({ where: { id: s.id }, data: { status: moved, ...(moved === 'DRAFT' && { requestId: null }) } }) : s;
  }

  private async settlement(id: string) {
    const s = await this.catchUp(await this.prisma.contractSettlement.findUnique({ where: { id } }));
    if (!s) throw new NotFoundException('Không tìm thấy quyết toán.');
    return s;
  }

  private async contract(id: string) {
    const c = await this.prisma.contract.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return c;
  }
}
