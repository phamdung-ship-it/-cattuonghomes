'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Tone } from './components/badge';
import { TONE_TILE } from './components/stat-card';
import { cn } from './lib/cn';

export interface NavItem {
  href: string;
  label: string;
  /** A rendered icon element, e.g. <Wallet />: a component cannot cross the server/client boundary. */
  icon?: ReactNode;
  /** Group heading; consecutive items with the same section share one heading. */
  section?: string;
  /** Heading above several sections, as the Khối's own apps print one (TỔNG QUAN, HÀNH CHÍNH); not foldable. */
  group?: string;
  /** Opened from another screen of the module, not from the rail; still found by ⌘K and still puts the rail on its module. */
  hidden?: boolean;
  /** For a screen listed in several modules: the one whose rail it opens with when the user came from none of them. */
  home?: boolean;
}

/** One tile in the mega menu; its items fill the sidebar while one of them is open. */
export interface AppModule {
  key: string;
  title: string;
  desc: string;
  icon: ReactNode;
  /** A picture for the module's tile; the icon stays for small places such as search results. */
  image?: string;
  tone: Tone;
  /** Mega-menu group heading, printed as is. */
  group: string;
  items: NavItem[];
  /** Shown with «Sắp có», not clickable: the subsystem is not built yet. */
  soon?: boolean;
}

export function ModuleTile({ module, className }: { module: AppModule; className?: string }) {
  if (module.image) return <img src={module.image} alt="" className={cn('size-10 shrink-0 object-contain', className)} />;
  return <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg [&_svg]:size-5', TONE_TILE[module.tone], className)}>{module.icon}</span>;
}

/** HTQT's module switcher: a sheet from the left, modules in groups, two per row. */
export function MegaMenu({ appName, modules, open, onOpenChange }: { appName: string; modules: AppModule[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const groups = [...new Set(modules.map((m) => m.group))];
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-[ct-fade_160ms]" />
        <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-full max-w-xl flex-col overflow-y-auto bg-card shadow-pop outline-none data-[state=open]:animate-[ct-slide-in-left_240ms_cubic-bezier(0.33,1,0.68,1)]">
          <DialogPrimitive.Description className="sr-only">Chọn phân hệ để mở</DialogPrimitive.Description>
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div className="flex items-center gap-2.5">
              <img src="/logo-cattuong.png" alt="" className="size-9 rounded-md bg-logo-tile" />
              <DialogPrimitive.Title className="text-lg font-bold text-navy">{appName}</DialogPrimitive.Title>
            </div>
            <DialogPrimitive.Close aria-label="Đóng" className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-navy">
              <X className="size-5" />
            </DialogPrimitive.Close>
          </div>
          {groups.map((g) => (
            <section key={g}>
              <h2 className="bg-surface px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-navy">{g}</h2>
              <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-2">
                {modules.filter((m) => m.group === g).map((m) => {
                  const body = (
                    <>
                      <ModuleTile module={m} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-base font-bold text-navy">{m.title}</span>
                          {m.soon && <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-px text-xs font-medium text-muted">Sắp có</span>}
                        </span>
                        <span className="mt-0.5 block truncate text-sm text-muted" title={m.desc}>{m.desc}</span>
                      </span>
                    </>
                  );
                  const cls = 'flex items-start gap-3 rounded-lg px-3 py-3 text-left';
                  return m.soon || !m.items[0] ? (
                    <div key={m.key} aria-disabled className={cn(cls, 'opacity-60')}>{body}</div>
                  ) : (
                    <Link key={m.key} data-module={m.key} href={m.items[0].href} onClick={() => onOpenChange(false)} className={cn(cls, 'transition-colors hover:bg-surface')}>
                      {body}
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
