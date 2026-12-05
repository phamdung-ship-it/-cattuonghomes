'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CornerDownLeft, Database, Loader2, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api } from './lib/api';
import { cn } from './lib/cn';
import type { AppModule } from './mega-menu';

export interface SearchHit {
  kind: string;
  title: string;
  detail: string;
  href: string;
}

interface Result {
  href: string;
  title: string;
  detail?: string;
  group: string;
  icon: ReactNode;
}

/** No accents, no đ, lower case: people type «tam ung» for «Tạm ứng». */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();

/** Screens of every module the person can open; the menu already left out what they may not see. */
export function featureResults(modules: AppModule[], q: string): Result[] {
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const out: (Result & { score: number })[] = [];
  const seen = new Set<string>();
  for (const m of modules) {
    if (m.soon) continue;
    for (const it of m.items) {
      if (seen.has(it.href)) continue;
      seen.add(it.href);
      const label = fold(it.label);
      // Each word typed must start a word here: «du an» finds «Dự án», not «phê dUyệt» + «trẬN».
      const words = fold(`${it.label} ${it.section ?? ''} ${m.title}`).split(/[^a-z0-9]+/);
      if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue;
      const score = !tokens.length ? 0 : label.startsWith(tokens[0]!) ? 0 : label.includes(tokens[0]!) ? 1 : 2;
      out.push({ href: it.href, title: it.label, detail: it.section ?? undefined, group: `Chức năng · ${m.title}`, icon: it.icon ?? m.icon, score });
    }
  }
  return out.sort((a, b) => a.score - b.score);
}

const DEBOUNCE_MS = 250;

/** HTQT's ⌘K box: features from the menu as you type, then matching data rows from the server. */
export function GlobalSearch({ modules, open, onOpenChange, dataPath }: { modules: AppModule[]; open: boolean; onOpenChange: (open: boolean) => void; dataPath?: string }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQ(''); setHits([]); } }, [open]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    if (!dataPath || fold(q).length < 2) { setHits([]); return; }
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      api<SearchHit[]>(`${dataPath}?q=${encodeURIComponent(q.trim())}`)
        .then((h) => live && setHits(h))
        .catch(() => live && setHits([]))
        .finally(() => live && setBusy(false));
    }, DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [q, dataPath]);

  // SCR-CM-12: Enter right after typing opens the full results page; the arrows reach single hits.
  const results = useMemo<Result[]>(() => [
    ...(dataPath && fold(q).length >= 2 ? [{ href: `/tim-kiem?q=${encodeURIComponent(q.trim())}`, title: `Xem tất cả kết quả cho «${q.trim()}»`, group: 'Tìm kiếm', icon: <Search /> }] : []),
    ...featureResults(modules, q),
    ...hits.map((h) => ({ href: h.href, title: h.title, detail: h.detail, group: `Dữ liệu · ${h.kind}`, icon: <Database /> })),
  ], [modules, q, hits]);

  useEffect(() => { list.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && results[active]) { e.preventDefault(); go(results[active]!.href); }
  }

  const features = results.filter((r) => r.group.startsWith('Chức năng')).length;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-[ct-fade_160ms]" />
        <DialogPrimitive.Content onKeyDown={onKeyDown} className="fixed left-1/2 top-[12vh] z-50 flex max-h-[70vh] w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pop outline-none">
          <DialogPrimitive.Title className="sr-only">Tìm kiếm nhanh</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Tìm chức năng hoặc dữ liệu</DialogPrimitive.Description>
          <div className="flex items-center gap-2.5 border-b border-border px-4">
            {busy ? <Loader2 className="size-4 shrink-0 animate-spin text-muted" /> : <Search className="size-4 shrink-0 text-muted" />}
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm chức năng, dự án, gói thầu, tài khoản…" className="h-12 w-full bg-transparent text-base text-navy outline-none placeholder:text-faint" />
            <kbd className="hidden rounded-sm border border-border bg-surface px-1.5 py-0.5 text-xs text-muted sm:inline">Esc</kbd>
          </div>
          <div ref={list} className="min-h-0 flex-1 overflow-y-auto py-1.5">
            {results.every((r) => r.group === 'Tìm kiếm') && <p className="px-4 py-10 text-center text-sm text-muted">{busy ? 'Đang tìm…' : `Không tìm thấy kết quả cho «${q}»`}</p>}
            {results.map((r, i) => (
              <div key={`${r.group}-${r.href}`}>
                {r.group !== results[i - 1]?.group && <p className="px-4 pb-1 pt-2.5 text-xs font-semibold uppercase tracking-wider text-muted">{r.group}</p>}
                <button
                  type="button"
                  data-idx={i}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(r.href)}
                  className={cn('flex w-full items-center gap-3 px-4 py-2 text-left', i === active ? 'bg-primary-soft' : 'hover:bg-surface')}
                >
                  <span className={cn('grid size-8 shrink-0 place-items-center rounded-md [&_svg]:size-4', i === active ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted')}>{r.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-navy" title={r.title}>{r.title}</span>
                    {r.detail && <span className="block truncate text-xs text-muted">{r.detail}</span>}
                  </span>
                  {i === active && <CornerDownLeft className="size-4 shrink-0 text-muted" />}
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 border-t border-border bg-surface px-4 py-2 text-xs text-muted">
            <span>↑ ↓ di chuyển</span>
            <span>↵ mở</span>
            <span className="ml-auto tabular-nums">{features} chức năng{hits.length > 0 && ` · ${hits.length} dữ liệu`}</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
