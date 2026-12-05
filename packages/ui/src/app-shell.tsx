'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronDown, ChevronRight, Home, LayoutGrid, LogOut, Menu, PanelLeft, Search, UserCog } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from './components/popover';
import { ConfirmHost } from './components/confirm';
import { Toaster } from './components/toaster';
import { GlobalSearch } from './global-search';
import { MegaMenu, ModuleTile, type AppModule, type NavItem } from './mega-menu';
import { ThemeToggle } from './theme-toggle';
import { cn } from './lib/cn';
import { covers, currentOf, moduleOf } from './lib/nav-match';

export interface ShellUser {
  name: string;
  /** Second line under the name: employee code, or the role when there is none. */
  detail?: string;
}

const COLLAPSED_KEY = 'home.sidebar.collapsed';
const LAST_MODULE_KEY = 'app-shell.module';

async function logout() {
  // Apps forget what they tied to this browser (push tokens) while the session still lets them: a listener puts its
  // promise in the event's list, and sign-out waits for them, two seconds at most.
  const work: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent('app:logout', { detail: work }));
  await Promise.race([Promise.allSettled(work), new Promise((r) => setTimeout(r, 2000))]);
  await fetch('/auth/logout', { method: 'POST' });
  window.location.href = '/dang-nhap';
}

/** Initials of the last two words: «Nguyễn Văn An» → «VA», as people here are called by given name. */
function initials(name: string) {
  return name.trim().split(/\s+/).slice(-2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}


function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground', className)}>
      {initials(name)}
    </span>
  );
}

/** Logo and app name at the left of the top bar, as HTQT has them; it leads home. */
function Brand({ appName }: { appName: string }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <img src="/logo-cattuong.png" alt="Cát Tường" className="size-8 shrink-0 rounded-md bg-logo-tile" />
      <span className="hidden min-w-0 leading-tight sm:block">
        <span className="block truncate text-base font-bold text-rail-strong">{appName}</span>
        <span className="block truncate text-xs text-rail-muted">Cát Tường Group</span>
      </span>
    </Link>
  );
}

const SECTIONS_KEY = 'home.sidebar.sections';

/** Sections fold on the person's click and stay as they left them; the open screen always shows. */
function NavList({ nav: all, moduleKey, collapsed, onNavigate }: { nav: NavItem[]; moduleKey: string; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const nav = all.filter((i) => !i.hidden);
  const current = currentOf(all, pathname, new URLSearchParams(search.toString()));
  const [folded, setFolded] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      setFolded(JSON.parse(localStorage.getItem(`${SECTIONS_KEY}.${moduleKey}`) ?? 'null'));
    } catch {}
  }, [moduleKey]);
  const closed = new Set(folded ?? []);
  const toggle = (section: string) => {
    const next = closed.has(section) ? [...closed].filter((x) => x !== section) : [...closed, section];
    setFolded(next);
    try {
      localStorage.setItem(`${SECTIONS_KEY}.${moduleKey}`, JSON.stringify(next));
    } catch {}
  };
  return (
    <nav data-module={moduleKey} className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-3">
      {nav.map((item, i) => {
        const active = item === current;
        const heading = item.section && item.section !== nav[i - 1]?.section ? item.section : undefined;
        const hide = !collapsed && !!item.section && closed.has(item.section) && !active;
        const group = item.group && item.group !== nav[i - 1]?.group ? item.group : undefined;
        return (
          <div key={item.href}>
            {group && !collapsed && <p className="px-3 pb-0.5 pt-5 text-xs font-bold uppercase tracking-wide text-rail-muted">{group}</p>}
            {heading &&
              (collapsed ? (
                <div className="mx-2 my-3 border-t border-rail-line" />
              ) : (
                <button type="button" onClick={() => toggle(heading)} aria-expanded={!closed.has(heading)} className="flex w-full items-center gap-1 rounded-md px-3 pb-1.5 pt-4 text-left text-sm font-semibold text-rail-heading hover:text-rail-strong">
                  <span className="flex-1 truncate">{heading}</span>
                  <ChevronDown className={cn('size-4 shrink-0 transition-transform', closed.has(heading) && '-rotate-90')} />
                </button>
              ))}
            {!hide && (
              <Link
                href={item.href}
                onClick={onNavigate}
                title={collapsed ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group relative flex h-9 items-center gap-3 rounded-md px-3 text-base text-rail-text transition-colors hover:bg-rail-hover hover:text-rail-strong',
                  collapsed && 'justify-center px-0',
                  active && 'bg-rail-active font-semibold text-rail-strong hover:bg-rail-active',
                )}
              >
                {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-r-full bg-rail-accent" />}
                {item.icon && <span className={cn('shrink-0 [&_svg]:size-4.5', !active && 'text-rail-muted group-hover:text-rail-strong')}>{item.icon}</span>}
                {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
              </Link>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** The open module's name at the top of the rail, as HTQT shows it under its top bar. */
function ModuleHeading({ module, collapsed }: { module: AppModule; collapsed?: boolean }) {
  return (
    <div className={cn('flex items-center gap-3 border-b border-rail-line px-4 py-3', collapsed && 'justify-center px-0')} title={collapsed ? module.title : undefined}>
      <ModuleTile module={module} className="size-9" />
      {!collapsed && <p className="truncate text-base font-bold text-rail-strong">{module.title}</p>}
    </div>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  return (
    <Popover>
      <PopoverTrigger className="flex items-center gap-2.5 rounded-md py-1 pl-1 pr-1.5 text-left hover:bg-rail-hover" aria-label="Tài khoản">
        <Avatar name={user.name} />
        <span className="hidden min-w-0 leading-tight lg:block">
          <span className="block max-w-44 truncate text-sm font-semibold text-rail-strong">{user.name}</span>
          {user.detail && <span className="block max-w-44 truncate text-xs text-rail-muted">{user.detail}</span>}
        </span>
        <ChevronDown className="hidden size-4 shrink-0 text-rail-muted lg:block" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <div className="flex items-center gap-3 border-b border-border px-2 pb-2.5 pt-1.5">
          <Avatar name={user.name} className="size-10" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-base font-semibold text-navy">{user.name}</span>
            {user.detail && <span className="block truncate text-xs text-muted">{user.detail}</span>}
          </span>
        </div>
        <Link href="/ca-nhan" className="mt-1 flex h-9 w-full items-center gap-2.5 rounded-sm px-2 text-base text-navy hover:bg-surface-2">
          <UserCog className="size-4" />
          Tài khoản của tôi
        </Link>
        <button type="button" onClick={logout} className="flex h-9 w-full items-center gap-2.5 rounded-sm px-2 text-base text-danger hover:bg-danger-soft">
          <LogOut className="size-4" />
          Đăng xuất
        </button>
      </PopoverContent>
    </Popover>
  );
}

const Sep = () => <ChevronRight className="size-3.5 shrink-0 text-faint" />;

/**
 * Shown only on a screen opened from another (a record, a form): «(project ›) Parent screen», each a link
 * back up. Moving across screens is the menu's job, so there is no home step and no jump list here.
 */
function Breadcrumb({ current, scope }: { current?: NavItem; scope?: ReactNode }) {
  const pathname = usePathname();
  if (!current || pathname === current.href) return null;
  return (
    <nav aria-label="Vị trí" className="mb-3 flex min-w-0 flex-wrap items-center gap-1.5 text-sm print:hidden">
      {scope}
      <Link href={current.href} className="truncate text-muted hover:text-link hover:underline">{current.label}</Link>
      <Sep />
    </nav>
  );
}

const iconButton = 'rounded-md p-1.5 text-rail-text hover:bg-rail-hover hover:text-rail-strong';

/**
 * `context` sits right after the brand (the project picker), `actions` before the theme switch at the
 * header's right end (approvals, bell). `searchPath`
 * is the API the ⌘K box asks for data; without it the box finds features only.
 */
export function AppShell({ appName, user, modules, context, actions, searchPath, scope, children }: { appName: string; user: ShellUser; modules: AppModule[]; context?: ReactNode; actions?: ReactNode; searchPath?: string; scope?: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [mega, setMega] = useState(false);
  const [search, setSearch] = useState(false);
  const [shortcut, setShortcut] = useState('Ctrl K');
  // A module listing «/» (the personal desk) owns home; without one, home has no rail.
  // A screen listed in two modules (Văn thư under Vận hành and under Pháp chế) keeps the rail of the module the user came from.
  const query = new URLSearchParams(useSearchParams().toString());
  const owners = modules.filter((m) => m.items.some((i) => covers(pathname, i.href)));
  const [lastModule, setLastModule] = useState<string | null>(null);
  const module = moduleOf(modules, pathname, query, lastModule);
  useEffect(() => {
    // A link inside [data-module] (home tiles, module menus) names the module it opens, so a screen shared by two modules opens with that one's rail.
    const pick = (e: MouseEvent) => {
      const key = (e.target as Element | null)?.closest?.('[data-module]')?.getAttribute('data-module');
      if (key) try { sessionStorage.setItem(LAST_MODULE_KEY, key); } catch {}
    };
    document.addEventListener('click', pick, true);
    return () => document.removeEventListener('click', pick, true);
  }, []);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(LAST_MODULE_KEY);
      if (saved && owners.length > 1 && owners.some((m) => m.key === saved)) setLastModule(saved);
      else if (owners.length > 1) setLastModule(null);
      else if (owners.length === 1) {
        sessionStorage.setItem(LAST_MODULE_KEY, owners[0]!.key);
        setLastModule(owners[0]!.key);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const nav = module?.items ?? [];
  const current = currentOf(nav, pathname, query);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSED_KEY) === '1');
    } catch {}
    // Set after mount so the server and the browser render the same text first.
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘K');
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, v ? '0' : '1');
      } catch {}
      return !v;
    });
  }

  return (
    <div className="min-h-screen">
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-2 border-b border-rail-line bg-rail px-3 md:px-4 print:hidden">
        <button type="button" onClick={() => setDrawer(true)} aria-label="Mở menu" className={cn(iconButton, 'md:hidden')}>
          <Menu className="size-5" />
        </button>
        <button type="button" onClick={() => setMega(true)} aria-label="Chuyển phân hệ" title="Chuyển phân hệ" className={iconButton}>
          <LayoutGrid className="size-5" />
        </button>
        <Brand appName={appName} />
        {context}
        {/* A container, so the search box gives way to a project bar at 1280 px instead of pushing the account menu off. */}
        <div className="@container flex min-w-0 flex-1 justify-center md:px-2">
          <button
            type="button"
            onClick={() => setSearch(true)}
            title={`Tìm kiếm nhanh (${shortcut})`}
            className="hidden h-9 w-full min-w-9 max-w-lg items-center gap-2.5 rounded-md border border-rail-line bg-rail-hover px-3 text-sm text-rail-muted hover:bg-rail-active hover:text-rail-strong md:flex"
          >
            <Search className="size-4" />
            <span className="hidden flex-1 truncate whitespace-nowrap text-left @[9rem]:block">Tìm chức năng, dữ liệu…</span>
            <kbd className="hidden rounded-sm border border-rail-line px-1.5 py-0.5 text-xs font-semibold @2xs:block">{shortcut}</kbd>
          </button>
        </div>
        <button type="button" onClick={() => setSearch(true)} aria-label="Tìm kiếm nhanh" className={cn(iconButton, 'md:hidden')}>
          <Search className="size-5" />
        </button>
        {actions}
        {/* Phones run out of header room; they keep the last theme picked (dark by default). */}
        <ThemeToggle className="hidden text-rail-text hover:bg-rail-hover hover:text-rail-strong sm:block" />
        <UserMenu user={user} />
      </header>

      {module && <aside
        className={cn(
          'fixed bottom-0 left-0 top-14 z-30 hidden flex-col border-r border-rail-line bg-rail transition-[width] duration-200 md:flex print:hidden',
          collapsed ? 'w-16' : 'w-68',
        )}
      >
        <ModuleHeading module={module} collapsed={collapsed} />
        <NavList nav={nav} moduleKey={module.key} collapsed={collapsed} />
        <div className="border-t border-rail-line p-2">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            className={cn('flex h-9 w-full items-center gap-3 rounded-md px-3 text-sm text-rail-muted hover:bg-rail-hover hover:text-rail-strong', collapsed && 'justify-center px-0')}
          >
            <PanelLeft className="size-4.5 shrink-0" />
            {!collapsed && 'Thu gọn menu'}
          </button>
        </div>
      </aside>}

      <DialogPrimitive.Root open={drawer} onOpenChange={setDrawer}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-rail shadow-pop outline-none data-[state=open]:animate-[ct-slide-in-left_240ms_cubic-bezier(0.33,1,0.68,1)] md:hidden">
            <DialogPrimitive.Title className="sr-only">{appName}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Menu</DialogPrimitive.Description>
            {module ? (
              <>
                <ModuleHeading module={module} />
                <NavList nav={nav} moduleKey={module.key} onNavigate={() => setDrawer(false)} />
              </>
            ) : (
              <nav className="flex flex-col gap-0.5 p-3">
                {modules.filter((m) => !m.soon && m.items.some((i) => !i.hidden)).map((m) => (
                  <Link key={m.key} data-module={m.key} href={m.items.find((i) => !i.hidden)!.href} onClick={() => setDrawer(false)} className="flex h-11 items-center gap-3 rounded-md px-2 text-base text-rail-text hover:bg-rail-hover hover:text-rail-strong">
                    <ModuleTile module={m} className="size-8" />
                    <span className="truncate">{m.title}</span>
                  </Link>
                ))}
              </nav>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className={cn('flex min-h-screen min-w-0 flex-col pt-14 transition-[padding] duration-200 print:pl-0 print:pt-0', !module ? 'md:pl-0' : collapsed ? 'md:pl-16' : 'md:pl-68')}>
        <main className="min-w-0 flex-1 p-4 md:p-6 print:p-0">
          {pathname !== '/' && <Breadcrumb current={current} scope={module && current ? scope : undefined} />}
          {children}
        </main>
      </div>
      <MegaMenu appName={appName} modules={modules} open={mega} onOpenChange={setMega} />
      <GlobalSearch modules={modules} open={search} onOpenChange={setSearch} dataPath={searchPath} />
      <Toaster />
      <ConfirmHost />
    </div>
  );
}
