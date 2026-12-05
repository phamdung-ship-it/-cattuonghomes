'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Skeleton, Tabs, Textarea, useData, useList, type Column, type Page } from '@home/ui';
import { ExternalLink, GitCompare, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BOOK_KIND, BOOK_STATUS, money, options, periodLabel } from '@/lib/design-track';
import { vnDate } from '@/lib/schedule';

export interface Book { id: string; code: string; kind: string; name: string; region: string; period: string; workType: string; docNumber: string; issuedOn: string | null; issuer: string; sourceUrl: string; sourceFile: string; status: string; validFrom: string | null; validTo: string | null; testOnly: boolean; needsReview: boolean; oldFramework: boolean; lines: number }
interface List extends Page<Book> { regions: { code: string; name: string }[]; workTypes: { code: string; name: string }[]; canEdit: boolean; canApprove: boolean }

const TABS = [{ value: 'VL', label: 'Vật liệu' }, { value: 'NC', label: 'Nhân công' }, { value: 'M', label: 'Ca máy' }, { value: 'DM', label: 'Định mức' }, { value: 'HS', label: 'Hệ số' }, { value: 'ALL', label: 'Tất cả' }] as const;

/** SCR-T3-15 «Quản trị đơn giá»: the Khối's price, norm and rate books, not per project. */
export function PriceBooksScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('VL');
  // A combined book carries every part, so it shows under each tab.
  const list = useList<Book, List>('/api/price-books', { id: 'code', dir: 'asc' }, { kind: tab === 'ALL' ? undefined : `${tab},GOP` });
  const [adding, setAdding] = useState(false);
  const [comparing, setComparing] = useState<'books' | 'times' | null>(null);
  const regions = list.data?.regions ?? [];
  const open = (b: Book) => router.push(`/du-toan/dinh-muc-don-gia/${b.id}`);
  const columns: Column<Book>[] = [
    { id: 'code', header: 'Bộ', sortable: true, cell: (b) => <div className="min-w-0"><div className="truncate font-medium text-navy">{b.name}</div><div className="flex flex-wrap gap-1 text-xs text-muted">{BOOK_KIND[b.kind] ?? b.kind} · {b.code}{b.testOnly && <Badge tone="violet">Kiểm thử</Badge>}{b.oldFramework && <Badge tone="neutral">Khung pháp lý cũ</Badge>}{b.needsReview && <Badge tone="warning">Cần kiểm lại</Badge>}</div></div> },
    { id: 'period', header: 'Kỳ / năm', sortable: true, value: (b) => periodLabel(b.period) },
    { id: 'region', header: 'Khu vực', value: (b) => regions.find((r) => r.code === b.region)?.name ?? (b.region || null) },
    { id: 'doc', header: 'Số hiệu văn bản, ngày ban hành', value: (b) => (b.docNumber ? `${b.docNumber}${b.issuedOn ? ` · ${vnDate(b.issuedOn)}` : ''}` : null) },
    { id: 'source', header: 'Nguồn', optional: true, value: (b) => b.sourceFile || b.sourceUrl || null },
    { id: 'validFrom', header: 'Hiệu lực', sortable: true, value: (b) => (b.validFrom ? `${vnDate(b.validFrom)}${b.validTo ? ` – ${vnDate(b.validTo)}` : ''}` : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (b) => <Badge tone={BOOK_STATUS[b.status]?.tone ?? 'neutral'}>{BOOK_STATUS[b.status]?.label ?? b.status}</Badge> },
    { id: 'lines', header: 'Số dòng', kind: 'number', value: (b) => money(b.lines) },
    { id: 'act', header: '', kind: 'actions', cell: (b) => <RowAction label="Mở bộ" icon={<ExternalLink />} onClick={() => open(b)} /> },
  ];
  return (
    <>
      <PageHeader title="Quản trị đơn giá" actions={<div className="flex gap-2"><Button onClick={() => setComparing('times')}><GitCompare />So hai thời điểm giá</Button><Button onClick={() => setComparing('books')}><GitCompare />So sánh hai kỳ</Button>{list.data?.canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Tạo bộ mới</Button>}</div>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[...TABS]} />
      <DataTable columns={columns} rows={list.rows} rowKey={(b) => b.id} loading={list.loading} onRowClick={open}
        search={{ ...list.search, placeholder: 'Tìm tên bộ, mã, số hiệu văn bản…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: Object.entries(BOOK_STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
          { id: 'region', label: 'Khu vực', options: regions.map((r) => ({ value: r.code, label: r.name })), ...list.filter('region') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có bộ đơn giá" />
      <Sheet open={adding} onOpenChange={setAdding}>{adding && list.data && <BookForm regions={list.data.regions} workTypes={list.data.workTypes} onDone={(id) => { setAdding(false); if (id) router.push(`/du-toan/dinh-muc-don-gia/${id}?tab=nap`); }} />}</Sheet>
      <Dialog open={!!comparing} onOpenChange={(o) => !o && setComparing(null)}>{comparing === 'books' && <ComparePeriods />}{comparing === 'times' && <ComparePeriods byTime regions={regions} />}</Dialog>
    </>
  );
}

export function BookForm({ regions, workTypes, row, onDone }: { regions: { code: string; name: string }[]; workTypes: { code: string; name: string }[]; row?: Book & { docTitle?: string; sourceNote?: string; caveat?: string; previousId?: string | null }; onDone: (id?: string) => void }) {
  const [f, setF] = useState({ kind: row?.kind ?? '', name: row?.name ?? '', region: row?.region ?? '', period: row?.period ?? '', workType: row?.workType ?? '', docNumber: row?.docNumber ?? '', issuedOn: row?.issuedOn ?? '', issuer: row?.issuer ?? '', docTitle: row?.docTitle ?? '', sourceUrl: row?.sourceUrl ?? '', sourceNote: row?.sourceNote ?? '', validFrom: row?.validFrom ?? '', caveat: row?.caveat ?? '', needsReview: row?.needsReview ?? false });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, issuedOn: f.issuedOn || null, validFrom: f.validFrom || null };
  const text = (k: 'name' | 'period' | 'docNumber' | 'issuer' | 'docTitle' | 'sourceUrl', label: string, ph?: string) => <Field label={label} htmlFor={`bk-${k}`}><Input id={`bk-${k}`} value={f[k]} placeholder={ph} onChange={(e) => set(k, e.target.value)} /></Field>;
  return (
    <RecordSheet title={row ? 'Thông tin bộ' : 'Tạo bộ mới'} size="lg" canSave={!!f.kind && !!f.name.trim()}
      onSave={() => (row ? api(`/api/price-books/${row.id}`, { method: 'PATCH', body: { ...body, kind: undefined } }) : api<{ id: string }>('/api/price-books', { method: 'POST', body }))}
      saved={row ? 'Đã lưu bộ' : 'Đã tạo bộ; nạp dữ liệu từ CSV'} onDone={(r) => onDone(row ? undefined : (r as { id: string }).id)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Loại bộ" htmlFor="bk-kind">{row ? <Input id="bk-kind" value={BOOK_KIND[f.kind] ?? f.kind} disabled /> : <Select id="bk-kind" value={f.kind || undefined} options={options(BOOK_KIND)} onChange={(v) => set('kind', v)} placeholder="Chọn loại" />}</Field>
        {text('name', 'Tên bộ')}
        <Field label="Khu vực" htmlFor="bk-region"><Select id="bk-region" value={f.region || undefined} options={regions.map((r) => ({ value: r.code, label: r.name }))} onChange={(v) => set('region', v)} placeholder="Chọn khu vực" /></Field>
        {text('period', f.kind === 'VL' ? 'Kỳ công bố (yyyy-mm)' : 'Năm áp dụng', f.kind === 'VL' ? '2026-09' : '2026')}
        <Field label="Loại công trình" htmlFor="bk-wt"><Select id="bk-wt" value={f.workType || undefined} options={workTypes.map((w) => ({ value: w.code, label: w.name }))} onChange={(v) => set('workType', v)} placeholder="Mọi loại công trình" /></Field>
        {text('docNumber', 'Số hiệu văn bản công bố')}
        <Field label="Ngày ban hành" htmlFor="bk-issued"><DatePicker id="bk-issued" value={f.issuedOn} onChange={(v) => set('issuedOn', v)} /></Field>
        {text('issuer', 'Cơ quan ban hành')}
        <div className="sm:col-span-2">{text('docTitle', 'Trích yếu')}</div>
        <div className="sm:col-span-2">{text('sourceUrl', 'Liên kết trang công bố', 'https://kinhtexaydung.gov.vn/…')}</div>
        <Field label="Hiệu lực từ" htmlFor="bk-from"><DatePicker id="bk-from" value={f.validFrom} onChange={(v) => set('validFrom', v)} /></Field>
        <div className="self-end pb-2"><Checkbox checked={f.needsReview} onChange={(v) => set('needsReview', v)}>Cần kiểm lại</Checkbox></div>
        <div className="sm:col-span-2"><Field label="Mô tả nguồn" htmlFor="bk-src"><Textarea id="bk-src" rows={2} value={f.sourceNote} onChange={(e) => set('sourceNote', e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Lưu ý khi dùng bộ" htmlFor="bk-cav"><Textarea id="bk-cav" rows={2} value={f.caveat} onChange={(e) => set('caveat', e.target.value)} /></Field></div>
      </div>
    </RecordSheet>
  );
}

interface CompareRow { code: string; name: string; unit: string; type: string; a: number | null; b: number | null; diff: number | null; pct: number | null; change: string }
interface CompareResult { a: { name: string; period: string }; b: { name: string; period: string }; rows: CompareRow[]; summary: Record<string, number | null> }
const CHANGE: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = { NEW: { label: 'Mới', tone: 'success' }, GONE: { label: 'Bỏ', tone: 'danger' }, SAME: { label: 'Không đổi', tone: 'neutral' }, CHANGED: { label: 'Đổi giá', tone: 'warning' } };

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The book in force at a price time: effective, of the part (or combined), the region's, newest period not after it. */
function bookAt(books: Book[], part: string, region: string, time: string): Book | null {
  const fit = books.filter((b) => (b.kind === part || b.kind === 'GOP') && b.status === 'EFFECTIVE' && (!region || !b.region || b.region === region) && !!b.period && b.period.slice(0, time.length) <= time);
  return fit.sort((x, y) => Number(x.kind === 'GOP') - Number(y.kind === 'GOP') || y.period.localeCompare(x.period))[0] ?? null;
}

/** «So sánh hai kỳ» picks two books; «So hai thời điểm giá» picks two price months and lets the books in force at each be found. */
export function ComparePeriods({ initial, byTime, regions = [] }: { initial?: string; byTime?: boolean; regions?: { code: string; name: string }[] }) {
  const books = useBooks('VL,NC,M,GOP');
  const [picked, setPicked] = useState({ a: initial ?? '', b: '' });
  const month = ym(new Date());
  const [t, setT] = useState({ part: 'VL', region: '', a: `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`, b: month });
  const months = Array.from({ length: 60 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); const v = ym(d); return { value: v, label: periodLabel(v) }; });
  const bookA = byTime ? bookAt(books, t.part, t.region, t.a) : null;
  const bookB = byTime ? bookAt(books, t.part, t.region, t.b) : null;
  const a = byTime ? bookA?.id ?? '' : picked.a;
  const b = byTime ? bookB?.id ?? '' : picked.b;
  const setA = (v: string) => setPicked((x) => ({ ...x, a: v }));
  const setB = (v: string) => setPicked((x) => ({ ...x, b: v }));
  const [res, setRes] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const opts = books.map((x) => ({ value: x.id, label: `${x.name} · ${periodLabel(x.period)}` }));
  const run = async () => { setBusy(true); try { setRes(await api<CompareResult>(`/api/price-books/compare?a=${a}&b=${b}`)); } finally { setBusy(false); } };
  const found = (x: Book | null, time: string) => <span className="text-xs text-muted">{x ? `${x.name} · ${periodLabel(x.period)}` : time ? 'Chưa có bộ hiệu lực tại thời điểm này' : ''}</span>;
  const columns: Column<CompareRow>[] = [
    { id: 'change', header: 'Thay đổi', kind: 'status', cell: (r) => <Badge tone={CHANGE[r.change]!.tone}>{CHANGE[r.change]!.label}</Badge> },
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên', value: (r) => r.name },
    { id: 'unit', header: 'Đơn vị', value: (r) => r.unit },
    { id: 'a', header: 'Kỳ cũ', kind: 'number', value: (r) => money(r.a) },
    { id: 'b', header: 'Kỳ mới', kind: 'number', value: (r) => money(r.b) },
    { id: 'diff', header: 'Chênh', kind: 'number', value: (r) => money(r.diff) },
    { id: 'pct', header: '%', kind: 'number', value: (r) => (r.pct === null ? null : `${r.pct}%`) },
  ];
  return (
    <DialogContent title={byTime ? 'So hai thời điểm giá' : 'So sánh hai kỳ'} size="xl" footer={<Button variant="primary" disabled={busy || !a || !b || a === b} onClick={run}>So sánh</Button>}>
      <div className="flex flex-col gap-4">
        {byTime ? <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Thành phần giá" htmlFor="ct-part"><Select id="ct-part" value={t.part} options={[{ value: 'VL', label: 'Vật liệu' }, { value: 'NC', label: 'Nhân công' }, { value: 'M', label: 'Máy thi công' }]} onChange={(v) => { setT((x) => ({ ...x, part: v })); setRes(null); }} /></Field>
          <Field label="Khu vực" htmlFor="ct-region"><Select id="ct-region" value={t.region || undefined} options={regions.map((r) => ({ value: r.code, label: r.name }))} onChange={(v) => { setT((x) => ({ ...x, region: v })); setRes(null); }} placeholder="Mọi khu vực" /></Field>
          <Field label="Thời điểm A" htmlFor="ct-a"><Select id="ct-a" value={t.a} options={months} onChange={(v) => { setT((x) => ({ ...x, a: v })); setRes(null); }} />{found(bookA, t.a)}</Field>
          <Field label="Thời điểm B" htmlFor="ct-b"><Select id="ct-b" value={t.b} options={months} onChange={(v) => { setT((x) => ({ ...x, b: v })); setRes(null); }} />{found(bookB, t.b)}</Field>
        </div> : <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kỳ cũ" htmlFor="cp-a"><Select id="cp-a" value={a || undefined} options={opts} onChange={setA} placeholder="Chọn bộ" /></Field>
          <Field label="Kỳ mới" htmlFor="cp-b"><Select id="cp-b" value={b || undefined} options={opts} onChange={setB} placeholder="Chọn bộ" /></Field>
        </div>}
        {busy && <Skeleton className="h-40" />}
        {res && <>
          <div className="flex flex-wrap gap-2 text-sm">{Object.entries(res.summary).map(([k, v]) => <Badge key={k} tone="info">{k === 'VL' ? 'Vật liệu' : k === 'NC' ? 'Nhân công' : 'Máy'}: {v === null ? '—' : `${v > 0 ? '+' : ''}${v}%`}</Badge>)}</div>
          <DataTable columns={columns} rows={res.rows} rowKey={(r) => r.code} paging="local" emptyText="Hai bộ không có mã nào" />
        </>}
      </div>
    </DialogContent>
  );
}

/** Books of some kinds, newest period first, for a picker (the Khối keeps a few dozen at most). */
export function useBooks(kinds: string): Book[] {
  return useData<Page<Book>>(`/api/price-books?size=100&sort=period:desc&kind=${kinds}`).data?.items ?? [];
}
