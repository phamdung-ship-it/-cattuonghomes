'use client';

import { toast } from '../components/toaster';
import type { Sort } from '../components/data-table';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export interface Page<T> {
  items: T[];
  total: number;
}

/**
 * Everything a DataTable list screen keeps: search, filters, sort, page, and the rows the server
 * returned for them. Changing any filter goes back to the first page.
 */
export function useList<T, R extends Page<T> = Page<T>>(path: string, defaultSort: Sort, fixed: Record<string, string | undefined> = {}, initialFilters: Record<string, string[]> = {}) {
  // A link from search or the bell opens the list already filtered: «/de-xuat-chi?q=PR-2026-0012».
  const urlQ = useSearchParams().get('q') ?? '';
  const [q, setQ] = useState(urlQ);
  // Picking another ⌘K hit for the same list changes only the URL; follow it.
  useEffect(() => { setQ(urlQ); setPage(0); }, [urlQ]);
  const [filters, setFilters] = useState<Record<string, string[]>>(initialFilters);
  const [sort, setSort] = useState<Sort | null>(defaultSort);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<R>();
  // Compared by value: callers pass a fresh object every render.
  const fixedKey = JSON.stringify(fixed);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  const query = (p: number, size: number) => {
    const params = new URLSearchParams({ page: String(p), size: String(size) });
    if (q) params.set('q', q);
    if (sort) params.set('sort', `${sort.id}:${sort.dir}`);
    for (const [key, values] of Object.entries(filters)) if (values.length) params.set(key, values.join(','));
    for (const [key, value] of Object.entries(JSON.parse(fixedKey) as Record<string, string | undefined>)) if (value) params.set(key, value);
    return params;
  };

  useEffect(() => {
    const params = query(page, pageSize);
    const abort = new AbortController();
    setLoading(true);
    api<R>(`${path}?${params}`, { signal: abort.signal })
      .then(setData)
      .catch((e) => abort.signal.aborted || toast.error(e.message))
      .finally(() => abort.signal.aborted || setLoading(false));
    return () => abort.abort();
  }, [path, q, filters, sort, page, pageSize, version, fixedKey]);

  // A new month or direction starts again from the first page.
  useEffect(() => setPage(0), [fixedKey]);

  const filter = (key: string) => ({
    value: filters[key] ?? [],
    onChange: (value: string[]) => {
      setFilters((f) => ({ ...f, [key]: value }));
      setPage(0);
    },
  });

  /** Every row under the current search, filters and sort, for «Xuất Excel»; the server pages by 100 (MAX_PAGE_SIZE). */
  const all = async () => {
    const rows: T[] = [];
    for (let p = 0; p < 100; p++) {
      const r = await api<R>(`${path}?${query(p, 100)}`);
      rows.push(...r.items);
      if (rows.length >= r.total || r.items.length < 100) break;
    }
    return rows;
  };

  return {
    data,
    rows: data?.items,
    loading,
    reload: useCallback(() => setVersion((v) => v + 1), []),
    filter,
    search: { value: q, onChange: (v: string) => { setQ(v); setPage(0); } },
    sort,
    onSortChange: (s: Sort | null) => { setSort(s); setPage(0); },
    all,
    paging: { page, pageSize, total: data?.total ?? 0, onPageChange: setPage, onPageSizeChange: (s: number) => { setPageSize(s); setPage(0); }, all },
  };
}
