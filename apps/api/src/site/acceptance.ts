import type { PrismaService } from '../prisma.service';
import { breakdown, type Place } from './breakdown';

export interface LotAcceptance { contractValue: number; accepted: number; percent: number; firstOn: string | null; places: Place[] }

/**
 * Spec 5.1 and the mock-up's «Thực tế 🔒»: a lot's actual is its signed acceptance valued at contract price over
 * the contract value. Nobody types it. A closed contract still counts: its work was accepted.
 */
export async function lotAcceptance(prisma: PrismaService, project: string): Promise<Map<string, LotAcceptance>> {
  const [contracts, signed] = await Promise.all([
    prisma.contract.findMany({ where: { projectCode: project, kind: 'CONSTRUCTION', status: { in: ['ACTIVE', 'SUSPENDED', 'CLOSED'] } }, select: { lotCode: true, status: true, items: { select: { id: true, quantity: true, unitPrice: true } } } }),
    prisma.inspection.findMany({ where: { projectCode: project, status: 'PASSED', signedAt: { not: null }, itemId: { not: null } }, select: { lotCode: true, location: true, itemId: true, quantity: true, signedAt: true } }),
  ]);
  const price = new Map(contracts.flatMap((c) => c.items.map((i) => [i.id, Number(i.unitPrice)])));
  const out = new Map<string, LotAcceptance>();
  for (const lot of new Set(contracts.map((c) => c.lotCode).filter((l): l is string => !!l))) {
    const contractValue = contracts.filter((c) => c.lotCode === lot).flatMap((c) => c.items).reduce((s, i) => s + Number(i.quantity) * Number(i.unitPrice), 0);
    const mine = signed.filter((i) => i.lotCode === lot && price.has(i.itemId!));
    const accepted = mine.reduce((s, i) => s + Number(i.quantity ?? 0) * price.get(i.itemId!)!, 0);
    const firstOn = mine.map((i) => i.signedAt!.toISOString().slice(0, 10)).sort()[0] ?? null;
    // A settled contract (decision approving its final account filed) is all accepted, whatever was keyed on site.
    const settled = contracts.filter((c) => c.lotCode === lot).every((c) => c.status === 'CLOSED');
    out.set(lot, {
      contractValue, accepted, firstOn,
      percent: settled ? 100 : contractValue ? Math.min(100, Math.round((accepted / contractValue) * 1000) / 10) : 0,
      places: breakdown(mine.map((i) => ({ location: i.location, quantity: Number(i.quantity ?? 0), unitPrice: price.get(i.itemId!)! })), contractValue),
    });
  }
  return out;
}
