/** SCR-T3-18 «So sánh dự toán», after the Khối's so-sanh.ts: lines meet on code and unit (on name and unit when the code is empty
 * or «TT»); the difference splits into what the quantity moved, priced at the base, and what the price moved (the rest, exactly). */
export interface CompareLine { code: string; name: string; unit: string; quantity: number; unitPrice: number | null; amount: number | null }

const key = (l: CompareLine) => (!l.code || l.code.toUpperCase() === 'TT' ? `n:${l.name.trim().toLowerCase()}|${l.unit}` : `c:${l.code}|${l.unit}`);

export function compare(base: CompareLine[], others: CompareLine[][]) {
  const keys: string[] = [];
  const index = (L: CompareLine[]) => {
    const m = new Map<string, CompareLine>();
    for (const l of L) {
      const k = key(l);
      const had = m.get(k);
      if (!keys.includes(k)) keys.push(k);
      m.set(k, had ? { ...had, quantity: had.quantity + l.quantity, amount: had.amount === null || l.amount === null ? null : had.amount + l.amount } : { ...l });
    }
    return m;
  };
  const b = index(base);
  const os = others.map(index);
  const rows = keys.map((k) => {
    const x = b.get(k);
    const ref = x ?? os.map((o) => o.get(k)).find(Boolean)!;
    const cells = os.map((o) => {
      const y = o.get(k);
      const dAmount = (y?.amount ?? 0) - (x?.amount ?? 0);
      const dQty = x?.unitPrice != null ? ((y?.quantity ?? 0) - (x?.quantity ?? 0)) * x.unitPrice : null;
      return { quantity: y?.quantity ?? null, unitPrice: y?.unitPrice ?? null, amount: y?.amount ?? null, dQuantity: (y?.quantity ?? 0) - (x?.quantity ?? 0), dAmount, fromQuantity: dQty, fromPrice: dQty === null ? null : dAmount - dQty };
    });
    return { key: k, code: ref.code, name: ref.name, unit: ref.unit, base: x ? { quantity: x.quantity, unitPrice: x.unitPrice, amount: x.amount } : null, others: cells, differs: cells.some((c) => Math.abs(c.dQuantity) > 1e-9 || Math.abs(c.dAmount) > 0.5) };
  });
  const totals = os.map((_o, i) => ({
    dAmount: rows.reduce((s, r) => s + r.others[i]!.dAmount, 0),
    fromQuantity: rows.reduce((s, r) => s + (r.others[i]!.fromQuantity ?? 0), 0),
    fromPrice: rows.reduce((s, r) => s + (r.others[i]!.fromPrice ?? r.others[i]!.dAmount), 0),
  }));
  return { rows, totals, top: [...rows].filter((r) => r.differs).sort((a, z) => Math.abs(z.others[0]?.dAmount ?? 0) - Math.abs(a.others[0]?.dAmount ?? 0)).slice(0, 10) };
}
