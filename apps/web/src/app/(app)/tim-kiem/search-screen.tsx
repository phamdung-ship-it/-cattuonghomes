'use client';

import { Button, Card, CardContent, CardHeader, Input, PageHeader, Select, Skeleton, useData } from '@home/ui';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useProject } from '@/lib/schedule';

interface Hit { title: string; detail: string; href: string }
interface Result { q: string; total: number; groups: { kind: string; total: number; items: Hit[] }[]; kinds?: string[] }

/** SCR-CM-12 «Kết quả tìm kiếm»: the top-bar search in full, grouped by kind, within what the person may open. */
export function SearchScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const project = useProject();
  const q = params.get('q') ?? '';
  const kind = params.get('loai') ?? '';
  const scope = params.get('pham-vi') ?? 'all';
  const page = Number(params.get('trang') ?? 0) || 0;
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    if (!('trang' in next)) p.delete('trang');
    router.replace(`${pathname}?${p}`, { scroll: false });
  };
  const query = new URLSearchParams({ q, ...(kind && { kind, page: String(page) }), ...(scope === 'project' && project.code ? { project: project.code } : {}) });
  const { data, loading } = useData<Result>(q.trim().length >= 2 ? `/api/search/all?${query}` : null);
  return (
    <>
      <PageHeader title="Kết quả tìm kiếm" description={data && q.length >= 2 ? `${data.total.toLocaleString('vi-VN')} kết quả trong phạm vi bạn được xem` : undefined} />
      <form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); set({ q: text.trim() || null }); }}>
        <span className="w-80"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Từ khóa, ít nhất 2 ký tự (có dấu hoặc không dấu)" aria-label="Từ khóa" /></span>
        <span className="w-56"><Select value={scope} onChange={(v) => set({ 'pham-vi': v === 'all' ? null : v })} options={[{ value: 'all', label: 'Mọi dự án của tôi' }, ...(project.code ? [{ value: 'project', label: `Dự án đang chọn (${project.code})` }] : [])]} /></span>
        <span className="w-56"><Select value={kind} onChange={(v) => set({ loai: v || null })} options={[{ value: '', label: 'Mọi loại' }, ...(data?.kinds ?? []).map((k) => ({ value: k, label: k }))]} /></span>
        <Button type="submit" variant="primary"><Search />Tìm</Button>
      </form>
      {q.trim().length < 2 ? <p className="text-sm text-muted">Gõ ít nhất 2 ký tự.</p> : !data || loading ? <Skeleton className="h-72" /> : !data.groups.length ? <p className="text-sm text-muted">Không có kết quả cho «{q}».</p> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {data.groups.map((g) => (
            <Card key={g.kind}>
              <CardHeader title={`${g.kind} · ${g.total.toLocaleString('vi-VN')}`} />
              <CardContent className="flex flex-col">
                {g.items.map((h, i) => (
                  <Link key={`${h.href}-${i}`} href={h.href} className="flex flex-col border-b border-border px-1 py-2 last:border-b-0 hover:bg-surface">
                    <span className="truncate text-base font-medium text-navy">{h.title}</span>
                    <span className="truncate text-xs text-muted">{h.detail}</span>
                  </Link>
                ))}
                {!kind && g.total > g.items.length && <Button size="sm" variant="ghost" className="mt-2 self-start" onClick={() => set({ loai: g.kind })}>Xem thêm {g.total - g.items.length}</Button>}
                {kind && (
                  <div className="mt-2 flex gap-2">
                    {page > 0 && <Button size="sm" onClick={() => set({ trang: String(page - 1) })}>Trang trước</Button>}
                    {(page + 1) * 20 < g.total && <Button size="sm" onClick={() => set({ trang: String(page + 1) })}>Trang sau</Button>}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
