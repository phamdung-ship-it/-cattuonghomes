import { describe, expect, it } from 'vitest';
import { currentOf, moduleOf, pathOf } from '../../../../packages/ui/src/lib/nav-match';
import { modulesFor } from './modules';

const admin = { sub: 'u', sid: 's', emp: null, name: 'Admin', admin: true, positions: [], perms: [] };
const modules = modulesFor(admin);
const queryOf = (href: string) => new URLSearchParams(href.split('?')[1] ?? '');

// The customer's menus list one screen in several subsystems on purpose (docs/*-parity/menu-1-1.md); what must never
// happen is opening it from one subsystem's menu and landing in another, or lighting a sibling item.
describe('subsystem menus', () => {
  for (const m of modules) {
    for (const item of m.items) {
      it(`${m.key} ${item.href} keeps the ${m.key} rail`, () => {
        expect(moduleOf(modules, pathOf(item.href), queryOf(item.href), m.key)?.key).toBe(m.key);
      });
      if (!item.hidden) it(`${m.key} ${item.href} lights its own item`, () => {
        expect(currentOf(m.items, pathOf(item.href), queryOf(item.href))?.href).toBe(item.href);
      });
    }
  }
});
