export interface CheckLine { item: string; ok: boolean | null; note?: string }

/** Checklist points marked not met in concluded reviews, most frequent first; `high` counts those in reviews rated high risk. */
export function repeatedRisks(reviews: { checklist: CheckLine[] | null; risk: string | null }[]): { item: string; times: number; high: number }[] {
  const tally = new Map<string, { times: number; high: number }>();
  for (const r of reviews) {
    for (const line of r.checklist ?? []) {
      if (line.ok !== false) continue;
      const t = tally.get(line.item) ?? { times: 0, high: 0 };
      t.times += 1;
      if (r.risk === 'HIGH') t.high += 1;
      tally.set(line.item, t);
    }
  }
  return [...tally].map(([item, t]) => ({ item, ...t })).sort((a, b) => b.times - a.times || b.high - a.high || a.item.localeCompare(b.item));
}
