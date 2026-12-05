import type { PrismaService } from '../prisma.service';
import type { PriceLibrary, Rate, RateBase, RateType, ResourceType } from './calculator';

export interface BookChoice { norm?: string | null; vl?: string | null; nc?: string | null; m?: string | null; rate?: string | null; fallback?: string | null }

/**
 * The price library an estimate is priced on: norms of the norm book, prices of the material, labour and machine books (a
 * fallback book fills what they lack, and says so) and the rates. A «GOP» book holds all three and fills any part left empty.
 */
export async function loadLibrary(prisma: PrismaService, books: BookChoice): Promise<PriceLibrary & { fallbackCodes: string[]; hashes: Record<string, string> }> {
  const ids = [...new Set(Object.values(books).filter((x): x is string => !!x))];
  const rows = await prisma.priceBook.findMany({ where: { id: { in: ids } }, include: { prices: true, norms: { include: { consumption: true } }, rates: true } });
  const by = new Map(rows.map((b) => [b.id, b]));
  const pick = (id?: string | null) => (id ? by.get(id) : undefined);
  const normBook = pick(books.norm);
  const rateBook = pick(books.rate) ?? normBook;
  const prices = new Map<string, PriceLibrary['prices'][number]>();
  for (const id of [books.vl, books.nc, books.m, books.norm]) for (const p of pick(id)?.prices ?? []) if (!prices.has(p.code)) prices.set(p.code, { code: p.code, type: p.type as ResourceType, name: p.name, unit: p.unit, price: Number(p.basePrice), freight: Number(p.freight), factor: Number(p.factor) });
  const fallbackCodes: string[] = [];
  for (const p of pick(books.fallback)?.prices ?? []) if (!prices.has(p.code)) { prices.set(p.code, { code: p.code, type: p.type as ResourceType, name: p.name, unit: p.unit, price: Number(p.basePrice), freight: Number(p.freight), factor: Number(p.factor) }); fallbackCodes.push(p.code); }
  return {
    norms: (normBook?.norms ?? []).map((n) => ({ code: n.code, name: n.name, unit: n.unit, other_material_pct: n.otherMaterialPct === null ? null : Number(n.otherMaterialPct), other_machine_pct: n.otherMachinePct === null ? null : Number(n.otherMachinePct), consumption: n.consumption.map((c) => ({ resource_code: c.resourceCode, resource_type: c.resourceType as ResourceType, quantity: Number(c.quantity) })) })),
    prices: [...prices.values()],
    rates: (rateBook?.rates ?? []).map((r): Rate => ({ rate_type: r.rateType as RateType, work_type_code: r.workType, range_from: r.rangeFrom === null ? null : Number(r.rangeFrom), range_to: r.rangeTo === null ? null : Number(r.rangeTo), base_code: r.base as RateBase | null, rate_value: Number(r.value), value_unit: r.unit as 'PERCENT' | 'EXPONENT' })),
    fallbackCodes,
    hashes: Object.fromEntries(rows.map((b) => [b.id, b.contentSha])),
  };
}
