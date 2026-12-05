/**
 * The «Tầng» and «Loại cấu kiện» filters built from the Fragments spatial tree, ported from the Khối's app (bim3d/cay.ts). Pure.
 * The tree alternates category nodes (`category` = "IFCWALL", no localId) and item nodes (localId, no category);
 * a storey is an item under the IFCBUILDINGSTOREY category.
 */
import { classLabel } from '@/lib/bim';

export interface TreeNode { category: string | null; localId: number | null; children?: TreeNode[] }
export interface Group { key: string; label: string; ids: number[]; elevation?: number | null }

const SPATIAL = new Set(['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCSPACE', 'IFCZONE', 'IFCFACILITY', 'IFCFACILITYPART']);
export const NO_STOREY = '__none';
export const categoryLabel = classLabel;

export function groupsFromTree(root: TreeNode | null | undefined, withGeometry?: ReadonlySet<number>): { storeys: Group[]; classes: Group[] } {
  const storey = new Map<number, Set<number>>();
  const cls = new Map<string, Set<number>>();
  const placed = new Set<number>();
  const keep = (id: number) => !withGeometry || withGeometry.has(id);
  const walk = (n: TreeNode, parentCat: string | null, current: number | null) => {
    if (n.category) { for (const c of n.children ?? []) walk(c, n.category, current); return; }
    const id = n.localId;
    let next = current;
    if (id !== null && parentCat === 'IFCBUILDINGSTOREY') { next = id; if (!storey.has(id)) storey.set(id, new Set()); }
    else if (id !== null && parentCat && !SPATIAL.has(parentCat) && keep(id)) {
      if (!cls.has(parentCat)) cls.set(parentCat, new Set());
      cls.get(parentCat)!.add(id);
      if (current !== null) { storey.get(current)!.add(id); placed.add(id); }
    }
    for (const c of n.children ?? []) walk(c, parentCat, next);
  };
  if (root) walk(root, null, null);
  const storeys: Group[] = [...storey].map(([id, s]) => ({ key: String(id), label: `Tầng ${id}`, ids: [...s] }));
  const loose = [...new Set([...cls.values()].flatMap((s) => [...s]))].filter((id) => !placed.has(id));
  if (loose.length) storeys.push({ key: NO_STOREY, label: 'Không gắn tầng', ids: loose });
  const classes = [...cls].map(([k, s]) => ({ key: k, label: categoryLabel(k), ids: [...s] }))
    .reduce<Group[]>((acc, g) => { const same = acc.find((x) => x.label === g.label); if (same) same.ids.push(...g.ids); else acc.push(g); return acc; }, [])
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  return { storeys, classes };
}

/** Names and elevations of storeys, sorted bottom up; «Không gắn tầng» last. */
export function nameStoreys(list: Group[], info: ReadonlyMap<number, { name: string | null; elevation: number | null }>): Group[] {
  return list.map((g) => (g.key === NO_STOREY ? g : { ...g, label: info.get(Number(g.key))?.name?.trim() || g.label, elevation: info.get(Number(g.key))?.elevation ?? null }))
    .sort((a, b) => (a.key === NO_STOREY ? 1 : b.key === NO_STOREY ? -1 : (a.elevation ?? 0) - (b.elevation ?? 0)));
}

/** Items to hide: outside every storey switched on, or outside every class switched on. */
export function hidden(storeys: Group[], classes: Group[], offStoreys: ReadonlySet<string>, offClasses: ReadonlySet<string>): number[] {
  const out = new Set<number>();
  for (const g of storeys) if (offStoreys.has(g.key)) g.ids.forEach((i) => out.add(i));
  for (const g of classes) if (offClasses.has(g.key)) g.ids.forEach((i) => out.add(i));
  return [...out];
}
