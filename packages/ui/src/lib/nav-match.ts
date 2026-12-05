/**
 * Which menu item and which module a URL belongs to. A menu href may carry a query (`/canh-bao-du-an?tab=thong-bao`,
 * `/master-data?tab=tai-chinh`): the path decides whether an item covers the URL, the query only decides which of several
 * items on the same path is the current one. Matching the whole href against the path alone made query items never
 * match, so «Trung tâm thông báo» lit «Rủi ro và cảnh báo» and HCNS's «Danh mục dùng chung» switched to QLDA (03/12/2026).
 */
export interface Navigable {
  href: string;
  home?: boolean;
}

export function pathOf(href: string) {
  return href.split('?')[0]!;
}

export function covers(pathname: string, href: string) {
  const path = pathOf(href);
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);
}

/** -1 when the href asks for a query value the URL lacks; otherwise how many of its query values the URL has. */
function queryScore(href: string, search: URLSearchParams) {
  const wanted = new URLSearchParams(href.split('?')[1] ?? '');
  let n = 0;
  for (const [k, v] of wanted) {
    if (search.get(k) !== v) return -1;
    n += 1;
  }
  return n;
}

const rank = (href: string, search: URLSearchParams) => pathOf(href).length * 100 + queryScore(href, search);

/** The item a URL belongs to: the longest path it falls under, then the item whose query it carries. */
export function currentOf<T extends Navigable>(nav: T[], pathname: string, search: URLSearchParams = new URLSearchParams()) {
  return nav.filter((n) => covers(pathname, n.href)).sort((a, b) => rank(b.href, search) - rank(a.href, search))[0];
}

/**
 * The module whose rail a URL opens with. A screen listed in several menus keeps the module the person came from
 * (`last`); otherwise the module marking it home, else the one whose item fits the URL best.
 */
export function moduleOf<M extends { key: string; items: Navigable[] }>(modules: M[], pathname: string, search: URLSearchParams = new URLSearchParams(), last?: string | null) {
  const owners = modules.filter((m) => m.items.some((i) => covers(pathname, i.href)));
  const best = (m: M) => Math.max(...m.items.filter((i) => covers(pathname, i.href)).map((i) => rank(i.href, search)));
  return owners.find((m) => m.key === last)
    ?? owners.find((m) => m.items.some((i) => i.home && covers(pathname, i.href)))
    ?? [...owners].sort((a, b) => best(b) - best(a))[0];
}
