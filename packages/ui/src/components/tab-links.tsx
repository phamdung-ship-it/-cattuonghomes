'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { cn } from '../lib/cn';
import { currentOf } from '../lib/nav-match';

// Phones swipe the row; wider screens wrap it, since a hidden scrollbar left the last tabs out of sight (ui-crawl 03/12/2026).
const ROW = 'flex gap-1 overflow-x-auto sm:flex-wrap overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-border)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
const SEGMENTS = 'inline-flex w-fit max-w-full gap-0.5 overflow-x-auto sm:flex-wrap rounded-lg bg-surface-2 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
const tab = (active: boolean) => cn('whitespace-nowrap border-b-2 px-3 py-2.5 text-base font-medium', active ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-navy');
const segment = (active: boolean) => cn('flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium', active ? 'bg-card text-navy shadow-card' : 'text-muted hover:text-navy');

/**
 * One row of tabs per page (03/12/2026: two rows of underlined tabs were «ugly and hard to follow»). The first tab row
 * of the page, or of a dialog, is the tab row; any later one draws itself as a segmented control, which reads as a
 * filter of what the tabs above chose. Decided from document order, so no screen has to know what its parent shows.
 */
function useNested(ref: RefObject<HTMLElement | null>) {
  const [nested, setNested] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scope = el.closest('[role="dialog"]') ?? el.closest('main') ?? document.body;
    const check = () => setNested(scope.querySelector('[data-tab-row]') !== el);
    check();
    const watch = new MutationObserver(check);
    watch.observe(scope, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [ref]);
  return nested;
}

/** Tabs that are pages: each has its own URL, so a tab can be bookmarked and the back button works. */
export function TabLinks({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const ref = useRef<HTMLElement>(null);
  const nested = useNested(ref);
  // Longest path wins, so /a stays unselected while /a/b has its own tab; a tab with a query wins only when the URL has it.
  const current = currentOf(tabs, pathname, new URLSearchParams(search.toString()))?.href;
  return (
    <nav ref={ref} data-tab-row="" className={cn('mb-5', nested ? SEGMENTS : ROW)}>
      {tabs.map((t) => {
        const active = t.href === current;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined} className={nested ? segment(active) : tab(active)}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Tabs that switch what one page shows (a status, in or out), without changing the URL. */
export function Tabs<V extends string>({ tabs, value, onChange, className }: { tabs: { value: V; label: string; count?: number }[]; value: V; onChange: (value: V) => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const nested = useNested(ref);
  return (
    <div ref={ref} data-tab-row="" role="tablist" className={cn(nested ? SEGMENTS : ROW, className)}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={active} onClick={() => onChange(t.value)} className={nested ? segment(active) : cn('flex items-center gap-1.5', tab(active))}>
            {t.label}
            {t.count !== undefined && <span className={cn('rounded-full px-1.5 text-xs tabular-nums', active ? (nested ? 'bg-primary-soft text-primary' : 'bg-primary-soft') : nested ? 'bg-card' : 'bg-surface-2')}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
