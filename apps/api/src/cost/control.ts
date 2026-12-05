import type { PrismaClient } from '../generated/prisma/client';
import { figuresOf } from '../contracts/figures';
import { forecastLine } from '../finance/budgets';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/** A threshold the Khối set in «Tham số», with the value the spec proposes when it has not. */
export async function param(prisma: Pick<PrismaClient, 'parameter'>, code: string, fallback: number) {
  const v = Number((await prisma.parameter.findUnique({ where: { code } }))?.value);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export type Level = 'RED' | 'YELLOW' | null;
export const levelOf = (used: bigint, of: bigint, yellow: number, red: number): Level => {
  if (of <= 0n) return used > 0n ? 'RED' : null;
  const pct = Number((used * 10000n) / of) / 100;
  return pct > red ? 'RED' : pct > yellow ? 'YELLOW' : null;
};

/** BR-301: the newest approved version is the control one. */
export async function controlVersion(prisma: Pick<PrismaClient, 'tmdtVersion'>, project: string) {
  return prisma.tmdtVersion.findFirst({ where: { projectCode: project, status: 'APPROVED' }, orderBy: [{ decidedOn: 'desc' }, { approvedAt: 'desc' }], include: { lines: true } });
}

/** GiaGoiKS: the newest approved package estimate, else the price on the paper that approved the package. */
export async function packagePrices(prisma: Pick<PrismaClient, 'procPackage'>, project: string) {
  const pkgs = await prisma.procPackage.findMany({ where: { projectCode: project, status: { notIn: ['CANCELLED', 'MERGED'] } }, include: { estimates: { where: { status: 'APPROVED' }, orderBy: { version: 'desc' }, take: 1 }, contracts: { where: { status: { not: 'DRAFT' } }, select: { id: true } } } });
  return pkgs.map((p) => ({ ...p, control: p.estimates[0] ? big(p.estimates[0].afterTax) : p.price === null ? null : big(p.price) }));
}

export interface CostRow {
  code: string; name: string; level: number; parent: string | null;
  tmdt: bigint | null; packagePrice: bigint; packagesWithoutPrice: number; packages: number; committed: bigint; accepted: bigint; approvedSpend: bigint;
  unsignedPackages: bigint; pendingChanges: bigint; forecast: bigint; contracted: boolean;
}

/**
 * SCR-T3-02 «Kiểm soát chi phí» by cost code: TMĐT kiểm soát, package prices, what contracts commit (BTHT plans count in
 * CP1), acceptances, approved spend and the forecast, which is our budget forecast (`forecastLine`) on the cost-code key.
 */
export async function costControl(prisma: PrismaClient, project: string, only: { parts?: string[]; items?: string[] } = {}) {
  const [codes, version, pkgs, contracts, plans] = await Promise.all([
    prisma.costCode.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    controlVersion(prisma, project),
    packagePrices(prisma, project),
    prisma.contract.findMany({ where: { projectCode: project, status: { not: 'DRAFT' } }, include: { package: { select: { costCode: true, part: true } }, appendices: { where: { status: { in: ['PENDING', 'APPROVED'] } }, select: { value: true } } } }),
    prisma.compensationPlan.findMany({ where: { projectCode: project, status: 'APPROVED' }, include: { lines: true } }),
  ]);
  // Lines with no part, contracts without a package and BTHT belong to the whole project («Chung»). Packages and contracts
  // carry no hạng mục, so picking one narrows TMĐT alone and leaves them out.
  const inPart = (part: string | null | undefined) => !only.parts?.length || only.parts.includes(part ?? 'COMMON');
  const items = [...new Set((version?.lines ?? []).map((l) => l.item).filter(Boolean))];
  const lines = (version?.lines ?? []).filter((l) => inPart(l.part) && (!only.items?.length || only.items.includes(l.item)));
  const scoped = !only.items?.length;
  const pkgsIn = scoped ? pkgs.filter((p) => inPart(p.part)) : [];
  const contractsIn = scoped ? contracts.filter((c) => inPart(c.package?.part)) : [];
  const figures = await figuresOf(prisma, contractsIn);
  const parentOf = new Map(codes.map((c) => [c.code, c.parentCode]));
  const top = (code: string | null | undefined) => (code ? (parentOf.get(code) ?? code) : null);
  // The effective compensation plan: the newest approved one no other approved plan replaces.
  const plan = plans.filter((p) => !plans.some((q) => q.replacesId === p.id)).sort((a, b) => +(b.decidedOn ?? 0) - +(a.decidedOn ?? 0))[0];
  const rows = new Map<string, CostRow>();
  const row = (code: string) => {
    let r = rows.get(code);
    if (!r) {
      const c = codes.find((x) => x.code === code);
      r = { code, name: c?.name ?? code, level: c?.level ?? 1, parent: c?.parentCode ?? null, tmdt: null, packagePrice: 0n, packagesWithoutPrice: 0, packages: 0, committed: 0n, accepted: 0n, approvedSpend: 0n, unsignedPackages: 0n, pendingChanges: 0n, forecast: 0n, contracted: false };
      rows.set(code, r);
    }
    return r;
  };
  // Every figure goes on its own code and, for a level-2 code, on its group too.
  const add = (code: string | null | undefined, f: (r: CostRow) => void) => {
    if (!code) return;
    f(row(code));
    const t = top(code);
    if (t && t !== code) f(row(t));
  };
  for (const c of codes.filter((x) => x.level === 1)) row(c.code);
  for (const l of lines) add(l.costCode, (r) => { r.tmdt = (r.tmdt ?? 0n) + big(l.afterTax); });
  for (const p of pkgsIn) add(p.costCode, (r) => {
    r.packages++;
    if (p.control === null) r.packagesWithoutPrice++;
    else r.packagePrice += p.control;
    if (!p.contracts.length && p.control !== null) r.unsignedPackages += p.control;
  });
  for (const c of contractsIn) {
    const f = figures.get(c.id)!;
    add(c.costCode ?? c.package?.costCode, (r) => {
      r.committed += f.effective; r.accepted += f.accepted; r.approvedSpend += f.approvedSpend ?? 0n; r.contracted = true;
      r.pendingChanges += c.appendices.reduce((s, a) => s + big(a.value), 0n);
    });
  }
  for (const l of scoped && inPart(null) ? plan?.lines ?? [] : []) add(l.costCode, (r) => { r.committed += big(l.amount); r.contracted = true; });
  for (const r of rows.values()) r.forecast = forecastLine(r.tmdt ?? 0n, r.committed + r.unsignedPackages, r.contracted || r.unsignedPackages > 0n, r.pendingChanges);
  return { version, rows: [...rows.values()].sort((a, b) => (codes.findIndex((c) => c.code === a.code) - codes.findIndex((c) => c.code === b.code))), packages: pkgs, items };
}
