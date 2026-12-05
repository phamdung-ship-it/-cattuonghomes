export interface Accepted { location: string; quantity: number; unitPrice: number }
export interface Place { name: string; value: number; percent: number; floors: { name: string; value: number; percent: number }[] }

const share = (v: number, total: number) => (total ? Math.round((v / total) * 1000) / 10 : 0);

/**
 * Mock-up «Chi tiết gói, 3 cấp»: signed acceptance valued at the contract price, by building then floor.
 * The site writes the place as «CT-01 Tháp A · Tầng 3»; a place without « · » is a building on its own.
 */
export function breakdown(rows: Accepted[], contractValue: number): Place[] {
  const works = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const [work, ...rest] = r.location.split(' · ').map((s) => s.trim());
    const floors = works.get(work!) ?? new Map<string, number>();
    const floor = rest.join(' · ') || '';
    floors.set(floor, (floors.get(floor) ?? 0) + r.quantity * r.unitPrice);
    works.set(work!, floors);
  }
  return [...works].map(([name, floors]) => {
    const value = [...floors.values()].reduce((s, v) => s + v, 0);
    return {
      name, value, percent: share(value, contractValue),
      floors: [...floors].filter(([f]) => f).map(([f, v]) => ({ name: f, value: v, percent: share(v, contractValue) })).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true })),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
}
