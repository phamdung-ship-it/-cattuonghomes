import { fold } from '@home/server-kit';
import map from './guide.json';

/** `perm`: the menu shows the screen to holders of any of these; empty = everyone signed in. */
export interface Screen { href: string; label: string; module: string; section: string; hidden: boolean; perm: string[] }
export interface Section { title: string; chapter: string; text: string }
export interface Route { path: string; name: string; need: string; doc: string }

export const SCREENS: Screen[] = map.screens;
export const SECTIONS: Section[] = map.sections;
export const ROUTES: Route[] = map.routes;

const words = (q: string) => [...new Set(fold(q).split(/[^a-z0-9]+/).filter((w) => w.length > 1))];

/** Plain word overlap, title counted thrice: the map is a few hundred rows, so no index is worth keeping. */
export function rank<T>(rows: T[], q: string, title: (r: T) => string, body: (r: T) => string, take: number): T[] {
  const ws = words(q);
  if (!ws.length) return [];
  return rows
    .map((r) => {
      const t = fold(title(r));
      const b = fold(body(r));
      return { r, s: ws.reduce((n, w) => n + (t.includes(w) ? 3 : 0) + (b.includes(w) ? 1 : 0), 0) };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, take)
    .map((x) => x.r);
}

export const screenOf = (path: string) => SCREENS.find((s) => s.href.split('?')[0] === path);

/** `/finance/spends/:id` matches `/finance/spends/9f…`; the chat may only read routes the API declares. */
export function routeFor(path: string): Route | undefined {
  const clean = path.split('?')[0]!.replace(/\/+$/, '');
  return ROUTES.find((r) => new RegExp(`^${r.path.replace(/:[^/]+/g, '[^/]+')}$`).test(clean));
}
