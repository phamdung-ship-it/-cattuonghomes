'use client';

import { Badge, Card, CardContent, CardHeader, cn, DataTable, Input, PageHeader, RowAction, Skeleton, Tabs, useData, useList, type Column, type Tone } from '@home/ui';
import { BookOpen } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';

interface Toc { id: string; code: string; kind: string; parentId: string | null; title: string; pageFrom: number; requirements: number }
interface Handbook {
  document: { code: string; title: string; version: string; issuedOn: string | null; appliesTo: string; legend: { level: string; symbol: string; meaning: string }[] } | null;
  sections: Toc[]; counts: { sections: number; requirements: number; checklist: number; figures: number; entries: Record<string, number> } | null;
}
interface Requirement { id: string; code: string; itemNo: string; itemName: string; group: string; marker: string; level: string; content: string; note: string; refCodes: string[]; pageFrom: number; pageTo: number; section?: { code: string; title: string } }
interface Entry { id: string; kind: string; code: string; itemNo: number; name: string; detail: Record<string, unknown>; page: number; section?: { code: string } }
interface Section {
  code: string; kind: string; heading: string; title: string; body: string; pageFrom: number; pageTo: number; citation: string;
  parent: { code: string; title: string } | null; children: { code: string; title: string }[];
  requirements: Requirement[]; checklist: { id: string; code: string; itemNo: number; content: string; page: number }[]; figures: { id: string; figureNo: string; caption: string; page: number }[]; entries: Entry[];
}
interface Check { id: string; code: string; chapter: string; itemNo: number; content: string; refCodes: string[]; page: number; section: { code: string; title: string } }

const LEVEL: Record<string, { label: string; tone: Tone }> = {
  BAT_BUOC: { label: 'Bắt buộc', tone: 'danger' }, KHUYEN_NGHI: { label: 'Khuyến nghị', tone: 'info' }, TUY_CHON: { label: 'Tùy chọn', tone: 'neutral' }, AN_TOAN: { label: 'An toàn', tone: 'warning' }, TOI_UU_CHI_PHI: { label: 'Tối ưu chi phí', tone: 'success' },
};
const ENTRY: Record<string, string> = { SUPPLIER: 'Nhà cung cấp', PACKAGE: 'Gói thầu mẫu', REFERENCE: 'Tài liệu tham chiếu', MATERIAL: 'Nhóm vật liệu' };
const pages = (a: number, b: number) => (a === b ? String(a) : `${a}–${b}`);
type Tab = 'toc' | 'search' | 'checklist' | 'entries';

function columns(open?: (code: string) => void): Column<Requirement>[] {
  return [
    ...(open ? [{ id: 'section', header: 'Mục', cell: (r: Requirement) => (r.section ? <button type="button" className="text-left text-primary hover:underline" onClick={(e) => { e.stopPropagation(); open(r.section!.code); }}>{r.section.code}. {r.section.title}</button> : null) }] : []),
    { id: 'level', header: 'Mức', kind: 'status', cell: (r) => (r.level ? <Badge tone={LEVEL[r.level]?.tone ?? 'neutral'}>{r.marker ? `${r.marker} ` : ''}{LEVEL[r.level]?.label ?? r.level}</Badge> : <span className="text-xs text-muted">Không ký hiệu</span>) },
    { id: 'item', header: 'Hạng mục', value: (r) => r.itemName || r.group || null },
    { id: 'content', header: 'Yêu cầu thiết kế, kỹ thuật', wrap: true, cell: (r) => <span className="whitespace-pre-wrap">{r.content}</span> },
    { id: 'note', header: 'QCVN, TCVN tham chiếu', value: (r) => r.note || r.refCodes.join(', ') || null },
    { id: 'page', header: 'Trang', kind: 'number', value: (r) => pages(r.pageFrom, r.pageTo) },
  ];
}

/** SCR-T2-12 «Sổ tay Tiêu chuẩn Cát Tường»: contents, the requirements of a section, search across them, the checklist and appendices. */
export function HandbookScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const code = params.get('muc');
  const tab = (params.get('tab') as Tab | null) ?? 'toc';
  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    router.replace(`${pathname}?${p}`, { scroll: false });
  };
  const open = (c: string) => go({ muc: c, tab: null });
  const hb = useData<Handbook>('/api/handbook');
  const d = hb.data;
  return (
    <>
      <PageHeader title={d?.document?.title ?? 'Sổ tay Tiêu chuẩn Thiết kế Cát Tường'} description={d?.document ? `${d.document.code} · ${d.document.version} · ${d.document.appliesTo}` : undefined} />
      <ScreenTabs />
      {d?.counts && (
        <Tabs className="mb-4" value={tab} onChange={(v) => go({ tab: v === 'toc' ? null : v })} tabs={[
          { value: 'toc', label: 'Mục lục', count: d.counts.sections }, { value: 'search', label: 'Tìm chỉ tiêu', count: d.counts.requirements },
          { value: 'checklist', label: 'Checklist', count: d.counts.checklist }, { value: 'entries', label: 'Phụ lục', count: Object.values(d.counts.entries).reduce((a, b) => a + b, 0) },
        ]} />
      )}
      {!d ? <Skeleton className="h-96" /> : !d.document ? <p className="text-sm text-muted">Chưa nạp Sổ tay.</p> : tab === 'search' ? <Search open={open} /> : tab === 'checklist' ? <Checklist open={open} /> : tab === 'entries' ? <Entries open={open} /> : (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Contents sections={d.sections} current={code} open={open} />
          {code ? <SectionView code={code} open={open} /> : (
            <Card><CardContent className="flex flex-col gap-2 py-6">
              <p className="flex items-center gap-2 font-medium text-navy"><BookOpen className="size-4" />Chọn một mục ở mục lục</p>
              <div className="flex flex-wrap gap-2">{d.document.legend.map((l) => <Badge key={l.level} tone={LEVEL[l.level]?.tone ?? 'neutral'} title={l.meaning}>{l.symbol} {LEVEL[l.level]?.label ?? l.level}</Badge>)}</div>
            </CardContent></Card>
          )}
        </div>
      )}
    </>
  );
}

function Contents({ sections, current, open }: { sections: Toc[]; current: string | null; open: (code: string) => void }) {
  const [q, setQ] = useState('');
  const depth = useMemo(() => {
    const byId = new Map(sections.map((s) => [s.id, s]));
    const of = (s: Toc): number => (s.parentId && byId.get(s.parentId) ? 1 + of(byId.get(s.parentId)!) : 0);
    return new Map(sections.map((s) => [s.id, of(s)]));
  }, [sections]);
  const shown = q.trim() ? sections.filter((s) => `${s.code} ${s.title}`.toLowerCase().includes(q.trim().toLowerCase())) : sections;
  return (
    <Card className="self-start">
      <CardHeader title="Mục lục" />
      <CardContent className="flex flex-col gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lọc mục…" aria-label="Lọc mục lục" />
        <nav aria-label="Mục lục Sổ tay" className="max-h-[70vh] overflow-y-auto text-sm">
          {shown.map((s) => (
            <button key={s.id} type="button" onClick={() => open(s.code)} style={{ paddingLeft: `${(depth.get(s.id) ?? 0) * 0.9 + 0.5}rem` }}
              className={cn('flex w-full items-baseline justify-between gap-2 rounded px-2 py-1 text-left hover:bg-surface-2', current === s.code && 'bg-primary-soft font-medium text-primary')}>
              <span><span className="tabular-nums text-muted">{s.code}</span> {s.title}</span>
              {s.requirements > 0 && <span className="text-xs text-faint">{s.requirements}</span>}
            </button>
          ))}
        </nav>
      </CardContent>
    </Card>
  );
}

function SectionView({ code, open }: { code: string; open: (code: string) => void }) {
  const { data: s } = useData<Section>(`/api/handbook/sections/${encodeURIComponent(code)}`);
  if (!s) return <Skeleton className="h-96" />;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <CardHeader title={`${s.code}. ${s.title}`} />
        <CardContent className="flex flex-col gap-2 text-sm">
          <p className="text-xs text-muted">Trang {pages(s.pageFrom, s.pageTo)} · {s.citation}{s.parent ? ' · ' : ''}{s.parent && <button type="button" className="text-primary hover:underline" onClick={() => open(s.parent!.code)}>{s.parent.code}. {s.parent.title}</button>}</p>
          {s.body && <p className="whitespace-pre-wrap text-text-2">{s.body}</p>}
          {s.children.length > 0 && <p className="flex flex-wrap gap-x-3 gap-y-1">{s.children.map((c) => <button key={c.code} type="button" className="text-primary hover:underline" onClick={() => open(c.code)}>{c.code}. {c.title}</button>)}</p>}
        </CardContent>
      </Card>
      {s.requirements.length > 0 && (
        <Card>
          <CardHeader title="Chỉ tiêu và mức" />
          <CardContent><DataTable columns={columns()} rows={s.requirements} rowKey={(r) => r.id} paging="local" emptyText="Mục không có chỉ tiêu" /></CardContent>
        </Card>
      )}
      {s.checklist.length > 0 && (
        <Card><CardHeader title="Checklist" /><CardContent><ol className="list-decimal pl-5 text-sm">{s.checklist.map((c) => <li key={c.id}>{c.content} <span className="text-xs text-muted">(trang {c.page})</span></li>)}</ol></CardContent></Card>
      )}
      {s.figures.length > 0 && (
        <Card><CardHeader title="Hình" /><CardContent><ul className="flex flex-col gap-1 text-sm">{s.figures.map((f) => <li key={f.id}>{f.figureNo ? `${f.figureNo}. ` : ''}{f.caption} <span className="text-xs text-muted">trang {f.page}</span></li>)}</ul></CardContent></Card>
      )}
      {s.entries.length > 0 && (
        <Card><CardHeader title={ENTRY[s.entries[0]!.kind] ?? 'Phụ lục'} /><CardContent><DataTable columns={ENTRY_COLUMNS} rows={s.entries} rowKey={(e) => e.id} paging="local" emptyText="Không có dòng" /></CardContent></Card>
      )}
    </div>
  );
}

const detailText = (e: Entry) => Object.values(e.detail).filter((v) => typeof v === 'string' && v).join(' · ') || null;
const ENTRY_COLUMNS: Column<Entry>[] = [
  { id: 'code', header: 'Mã', kind: 'code', value: (e) => e.code },
  { id: 'kind', header: 'Loại', value: (e) => ENTRY[e.kind] ?? e.kind },
  { id: 'name', header: 'Tên', value: (e) => e.name },
  { id: 'detail', header: 'Chi tiết', value: detailText },
  { id: 'page', header: 'Trang', kind: 'number', value: (e) => e.page },
];

function Search({ open }: { open: (code: string) => void }) {
  const list = useList<Requirement>('/api/handbook/requirements', { id: 'pageFrom', dir: 'asc' });
  return (
    <DataTable columns={[...columns(open), { id: 'act', header: '', kind: 'actions', cell: (r) => (r.section ? <RowAction label="Mở mục" icon={<BookOpen />} onClick={() => open(r.section!.code)} /> : null) }]}
      rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => r.section && open(r.section.code)}
      search={{ ...list.search, placeholder: 'Tìm chỉ tiêu…' }}
      filters={[{ id: 'level', label: 'Mức', options: Object.entries(LEVEL).map(([value, l]) => ({ value, label: l.label })), ...list.filter('level') }]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có chỉ tiêu khớp từ khóa" />
  );
}

function Checklist({ open }: { open: (code: string) => void }) {
  const list = useList<Check, { items: Check[]; total: number; chapters: { value: string; count: number }[] }>('/api/handbook/checklist', { id: 'chapter', dir: 'asc' });
  return (
    <DataTable<Check>
      columns={[
        { id: 'chapter', header: 'Chương', kind: 'code', sortable: true, value: (c) => c.chapter },
        { id: 'itemNo', header: 'STT', kind: 'number', value: (c) => c.itemNo },
        { id: 'content', header: 'Nội dung kiểm tra', value: (c) => c.content },
        { id: 'ref', header: 'Tham chiếu', value: (c) => c.refCodes.join(', ') || null },
        { id: 'page', header: 'Trang', kind: 'number', value: (c) => c.page },
        { id: 'act', header: '', kind: 'actions', cell: (c) => <RowAction label="Mở mục" icon={<BookOpen />} onClick={() => open(c.section.code)} /> },
      ]}
      rows={list.rows} rowKey={(c) => c.id} loading={list.loading} onRowClick={(c) => open(c.section.code)}
      search={{ ...list.search, placeholder: 'Tìm nội dung kiểm tra…' }}
      filters={[{ id: 'chapter', label: 'Chương', options: (list.data?.chapters ?? []).map((c) => ({ value: c.value, label: `${c.value} (${c.count})` })), ...list.filter('chapter') }]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có dòng checklist" />
  );
}

function Entries({ open }: { open: (code: string) => void }) {
  const list = useList<Entry>('/api/handbook/entries', { id: 'code', dir: 'asc' });
  return (
    <DataTable columns={[...ENTRY_COLUMNS, { id: 'act', header: '', kind: 'actions', cell: (e) => (e.section ? <RowAction label="Mở mục" icon={<BookOpen />} onClick={() => open(e.section!.code)} /> : null) }]}
      rows={list.rows} rowKey={(e) => e.id} loading={list.loading} onRowClick={(e) => e.section && open(e.section.code)}
      search={{ ...list.search, placeholder: 'Tìm mã, tên…' }}
      filters={[{ id: 'kind', label: 'Loại', options: Object.entries(ENTRY).map(([value, label]) => ({ value, label })), ...list.filter('kind') }]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có dòng" />
  );
}
