import { Controller, Get, Inject, Query } from '@nestjs/common';
import { fold } from '@home/server-kit';
import { Need } from '../access/need';
import { paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { costControl, levelOf, packagePrices, param, type CostRow } from './control';

const s = (v: bigint | null) => (v === null ? null : v.toString());
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** SCR-T3-02 «Tổng hợp chi phí», SCR-T3-12 «Dự báo, dự phòng», SCR-T3-14 «Phát sinh tăng/giảm», SCR-T3-09 scopes and «Lịch sử chặn». */
@Controller('cost')
export class CostController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('control')
  @Need('pm.contracts.view')
  async control(@Query('project') project: string, @Query('part') part?: string, @Query('item') item?: string) {
    const [c, yellow, red] = await Promise.all([costControl(this.prisma, project ?? '', { parts: part?.split(',').filter(Boolean), items: item?.split(',').filter(Boolean) }), param(this.prisma, 'TS-T3-CB-TMDT-VANG', 90), param(this.prisma, 'TS-T3-CB-TMDT-DO', 100)]);
    const view = (r: CostRow) => ({
      code: r.code, name: r.name, depth: r.level, parent: r.parent, tmdt: s(r.tmdt), packagePrice: s(r.packagePrice), packages: r.packages, packagesWithoutPrice: r.packagesWithoutPrice,
      committed: s(r.committed), committedPct: r.tmdt && r.tmdt > 0n ? Number((r.committed * 10000n) / r.tmdt) / 100 : null,
      left: r.tmdt === null ? null : s(r.tmdt - r.committed), accepted: s(r.accepted), approvedSpend: s(r.approvedSpend), forecast: s(r.forecast),
      // BR-312: commitment against TMĐT kiểm soát; contingency CP7 has no commitment of its own.
      level: r.code.startsWith('CP7') ? null : levelOf(r.committed, r.tmdt ?? 0n, yellow, red),
    });
    const tops = c.rows.filter((r) => r.level === 1);
    const total = (k: 'tmdt' | 'packagePrice' | 'committed' | 'accepted' | 'approvedSpend' | 'forecast') => tops.reduce((t, r) => t + (r[k] ?? 0n), 0n).toString();
    return {
      version: c.version && { id: c.version.id, code: c.version.code, decisionRef: c.version.decisionRef, decidedOn: day(c.version.decidedOn) },
      thresholds: { yellow, red }, items: c.items,
      rows: c.rows.filter((r) => r.level === 1 || r.tmdt !== null || r.committed > 0n || r.packages > 0).map(view),
      totals: { tmdt: total('tmdt'), packagePrice: total('packagePrice'), committed: total('committed'), accepted: total('accepted'), approvedSpend: total('approvedSpend'), forecast: total('forecast') },
    };
  }

  /** SCR-T3-12: the forecast by group and how much contingency the signed changes have used. */
  @Get('forecast')
  @Need('pm.contracts.view')
  async forecast(@Query('project') project: string) {
    const [c, signed, earlyPct, progressPct] = await Promise.all([
      costControl(this.prisma, project ?? ''),
      this.prisma.contractAppendix.findMany({ where: { status: 'SIGNED', contract: { projectCode: project ?? '' } }, include: { contract: { select: { number: true, costCode: true } } }, orderBy: { signedOn: 'desc' } }),
      param(this.prisma, 'TS-CB-DUPHONG', 50), param(this.prisma, 'TS-T3-CB-DUPHONG-TIENDO', 50),
    ]);
    const tops = c.rows.filter((r) => r.level === 1);
    const contingency = tops.find((r) => r.code === 'CP7')?.tmdt ?? 0n;
    // An increase signed after the contract consumes contingency; a decrease gives it back.
    const used = signed.reduce((t, a) => t + big(a.value), 0n);
    const committed = tops.filter((r) => r.code !== 'CP7').reduce((t, r) => t + r.committed, 0n);
    const accepted = tops.reduce((t, r) => t + r.accepted, 0n);
    const usedPct = contingency > 0n ? Number((used * 10000n) / contingency) / 100 : null;
    const progress = committed > 0n ? Number((accepted * 10000n) / committed) / 100 : null;
    return {
      cards: {
        period: new Date().toISOString().slice(0, 7), version: c.version?.code ?? null, contingency: s(contingency), used: s(used), usedPct, progress,
        // BR-314: contingency used early, while little of the work is accepted.
        early: usedPct !== null && progress !== null && usedPct > earlyPct && progress < progressPct, earlyPct, progressPct,
      },
      rows: tops.filter((r) => r.code !== 'CP7').map((r) => ({
        code: r.code, name: r.name, tmdt: s(r.tmdt), committed: s(r.committed), unsignedPackages: s(r.unsignedPackages),
        remaining: s(r.tmdt !== null && r.forecast < r.tmdt && !r.contracted ? r.tmdt - r.committed - r.unsignedPackages : 0n),
        forecast: s(r.forecast), diff: r.tmdt === null ? null : s(r.forecast - r.tmdt),
        note: r.packagesWithoutPrice ? `${r.packagesWithoutPrice} gói chưa có giá` : '',
      })),
      uses: signed.map((a) => ({ id: a.id, code: a.number, source: 'CP7', target: a.contract.costCode ?? '', amount: a.value.toFixed(0), reason: a.content, contract: a.contract.number, signedOn: day(a.signedOn) })),
    };
  }

  /** SCR-T3-14: appendices that change a contract's value, across the project; only signed ones count in the net. */
  @Get('changes')
  @Need('pm.contracts.view')
  async changes(@Query() q: ListQuery) {
    const project = q.project ?? '';
    const where: Prisma.ContractAppendixWhereInput = {
      contract: { projectCode: project, ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }) }, NOT: { value: 0 },
      ...(q.contract && { contractId: { in: q.contract.split(',') } }),
      ...(q.direction === 'up' && { value: { gt: 0 } }), ...(q.direction === 'down' && { value: { lt: 0 } }), ...(q.signed === 'true' && { status: 'SIGNED' }),
    };
    const [page, all, contracts, prices] = await Promise.all([
      paged(this.prisma.contractAppendix.findMany({ where, include: { designChange: { select: { title: true, reason: true } }, contract: { select: { id: true, number: true, name: true, lotCode: true, value: true, vatRate: true, packageId: true, package: { select: { code: true } }, appendices: { where: { status: { in: ['APPROVED', 'SIGNED'] } }, select: { id: true, value: true, createdAt: true } } } } }, ...pageArgs(q, ['signedOn?', 'value'], 'signedOn?:desc', 'number') }), this.prisma.contractAppendix.count({ where })),
      this.prisma.contractAppendix.findMany({ where: { contract: { projectCode: project }, status: 'SIGNED' }, select: { value: true } }),
      this.prisma.contract.findMany({ where: { projectCode: project, status: { not: 'DRAFT' } }, select: { id: true, number: true, name: true, value: true, _count: { select: { appendices: { where: { NOT: { value: 0 } } } } } }, orderBy: { number: 'asc' } }),
      packagePrices(this.prisma, project),
    ]);
    const up = all.filter((a) => a.value.gt(0)).reduce((t, a) => t + big(a.value), 0n), down = all.filter((a) => a.value.lt(0)).reduce((t, a) => t + big(a.value), 0n);
    const base = contracts.reduce((t, c) => t + big(c.value), 0n);
    const control = new Map(prices.map((p) => [p.id, p.control]));
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: 'appendix', ownerId: { in: page.items.map((a) => a.id) }, deletedAt: null, latest: true }, select: { id: true, name: true, ownerId: true }, orderBy: { createdAt: 'desc' } });
    return {
      ...page,
      items: page.items.map((a) => {
        const rate = a.contract.vatRate === null ? null : Number(a.contract.vatRate);
        const before = rate === null ? null : BigInt(Math.round((Number(a.value) * 100) / (100 + rate)));
        // «Trong dự phòng gói»: the contract with every change up to this one still fits the package's control price.
        const ceiling = a.contract.packageId ? control.get(a.contract.packageId) ?? null : null;
        const sofar = a.contract.appendices.filter((x) => x.id !== a.id && x.createdAt <= a.createdAt).reduce((t, x) => t + big(x.value), big(a.contract.value) + big(a.value));
        const file = files.find((f) => f.ownerId === a.id);
        return {
          id: a.id, contract: { id: a.contract.id, number: a.contract.number, name: a.contract.name }, packageCode: a.contract.package?.code ?? a.contract.lotCode, number: a.number, content: a.content,
          reason: a.designChange ? a.designChange.reason || `Thay đổi thiết kế: ${a.designChange.title}` : null,
          direction: a.value.gt(0) ? 'up' : 'down', value: a.value.toFixed(0), beforeTax: s(before), tax: before === null ? null : s(big(a.value) - before),
          withinContingency: ceiling === null ? null : sofar <= ceiling, priceEffective: a.status === 'SIGNED',
          document: file ? { id: file.id, name: file.name } : null, status: a.status, signedOn: day(a.signedOn),
        };
      }),
      contracts: contracts.filter((c) => c._count.appendices > 0).map((c) => ({ id: c.id, number: c.number, name: c.name })),
      cards: { up: s(up), down: s(down), net: s(up + down), netPct: base > 0n ? Number(((up + down) * 10000n) / base) / 100 : null },
    };
  }

  /** SCR-T3-09 top block: package prices against TMĐT kiểm soát per group (BR-307). */
  @Get('scopes')
  @Need('pm.contracts.view')
  async scopes(@Query('project') project: string) {
    const [c, yellow, red] = await Promise.all([costControl(this.prisma, project ?? ''), param(this.prisma, 'TS-T3-CB-TMDT-VANG', 90), param(this.prisma, 'TS-T3-CB-TMDT-DO', 100)]);
    return c.rows.filter((r) => r.level === 1 && (r.packages || r.tmdt !== null)).map((r) => ({
      code: r.code, name: r.name, packages: r.packages, withoutPrice: r.packagesWithoutPrice, packagePrice: s(r.packagePrice), tmdt: s(r.tmdt),
      pct: r.tmdt && r.tmdt > 0n ? Number((r.packagePrice * 10000n) / r.tmdt) / 100 : null, level: levelOf(r.packagePrice, r.tmdt ?? 0n, yellow, red),
      note: r.tmdt === null ? 'Chưa có TMĐT kiểm soát cho khoản mục' : r.packagesWithoutPrice ? `${r.packagesWithoutPrice} gói chưa có giá: không cộng` : '',
    }));
  }

  /** «Lịch sử chặn»: read only; the person is shown by the seats they acted in. */
  @Get('blocks')
  @Need('pm.contracts.view')
  async blocks(@Query() q: ListQuery) {
    const where: Prisma.BlockedAttemptWhereInput = {
      projectCode: q.project ?? '',
      ...(q.kind && { recordKind: { in: q.kind.split(',') } }), ...(q.rule && { rule: { in: q.rule.split(',') } }),
      ...(q.from || q.to ? { at: { ...(q.from && { gte: new Date(`${q.from}T00:00:00+07:00`) }), ...(q.to && { lte: new Date(`${q.to}T23:59:59+07:00`) }) } } : {}),
      ...(q.q?.trim() && { OR: [{ recordRef: { contains: q.q.trim(), mode: 'insensitive' } }, { summary: { contains: q.q.trim(), mode: 'insensitive' } }, { rule: { contains: q.q.trim(), mode: 'insensitive' } }] }),
    };
    const page = await paged(this.prisma.blockedAttempt.findMany({ where, ...pageArgs(q, ['at'], 'at:desc', 'id') }), this.prisma.blockedAttempt.count({ where }));
    const seats = new Map((await this.prisma.position.findMany({ where: { code: { in: [...new Set(page.items.flatMap((b) => b.seats))] } }, select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    const all = await this.prisma.blockedAttempt.findMany({ where: { projectCode: q.project ?? '' }, distinct: ['recordKind', 'rule'], select: { recordKind: true, rule: true } });
    return {
      ...page, items: page.items.map((b) => ({ id: b.id, at: b.at, seat: b.seats.map((x) => seats.get(x) ?? x).join(', ') || '—', rule: b.rule, kind: b.recordKind, ref: b.recordRef, summary: b.summary })),
      kinds: [...new Set(all.map((b) => b.recordKind))].sort(), rules: [...new Set(all.map((b) => b.rule))].sort(),
    };
  }
}
