import { INBOX, RETIRED, TRASH } from './tree';

export interface FolderRow { id: string; parentId: string | null; code: string | null; name: string; adds: string | null }
export interface Leaf { id: string; path: string; name: string; code: string; inside: boolean; files: number; container: boolean }
export interface Selector { codes: string[]; names: string[] }

/**
 * The folders papers go into: last-level folders, and folders where a lot, contract or parcel is still to
 * be added. `code` is the tree number the folder sits under: inside a lot the sub-folders number 01..09
 * again, so those keep the number of the coded folder above the lot.
 */
export function leavesOf(folders: FolderRow[], files: Map<string, number>): Leaf[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parents = new Set(folders.map((f) => f.parentId).filter(Boolean));
  const out: Leaf[] = [];
  for (const f of folders) {
    if (parents.has(f.id)) continue;
    const chain: FolderRow[] = [];
    for (let at: FolderRow | undefined = f; at; at = at.parentId ? byId.get(at.parentId) : undefined) chain.unshift(at);
    const top = chain[0]!.code;
    if (top === INBOX || top === RETIRED || top === TRASH) continue;
    const coded = chain.findIndex((c) => !c.code);
    const prefix = coded === -1 ? chain : chain.slice(0, coded);
    out.push({
      id: f.id, name: f.name, code: prefix.at(-1)?.code ?? '', inside: coded !== -1, files: files.get(f.id) ?? 0, container: !!f.adds,
      path: chain.map((c) => (c.code ? `${c.code} ${c.name}` : c.name)).join(' / '),
    });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path, 'vi'));
}

/** How closely a selector names a folder: a sub-folder name beats any code, a longer code beats a shorter one. */
export function matchScore(leaf: Leaf, s: Selector): number {
  if (leaf.inside && s.names.includes(leaf.name)) return 1000;
  const hit = s.codes.filter((c) => leaf.code === c || leaf.code.startsWith(`${c}.`)).sort((a, b) => b.length - a.length)[0];
  return hit ? hit.length : -1;
}

/** Each folder goes to the one assignment that names it most closely; -1 when none does. */
export function ownerOf(leaf: Leaf, selectors: Selector[]): number {
  let best = -1, score = -1;
  selectors.forEach((s, i) => {
    const m = matchScore(leaf, s);
    if (m > score) [best, score] = [i, m];
  });
  return score < 0 ? -1 : best;
}
