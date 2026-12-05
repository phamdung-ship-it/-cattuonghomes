'use client';

import { api, Badge, Button, Checkbox, DataTable, Dialog, DialogContent, Field, FilePicker, Input, PageHeader, RowAction, Select, Tabs, Textarea, fold, toast, useData, type Column, type Page } from '@home/ui';
import { ExternalLink, GitCompare, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { APPROVAL, CALC, money, periodLabel, quantity } from '@/lib/design-track';
import { useProject } from '@/lib/schedule';
import { useBooks, type Book } from '../dinh-muc-don-gia/price-books-screen';

interface Row { id: string; code: string; version: number; name: string; sourceKind: string; sourceLabel: string; dossier: { name: string; rev: string | null } | null; pricePeriod: string; coveragePct: number | null; waiting: number; lines: number; calcStatus: string; missing: number; totalBeforeTax?: number | null; totalAfterTax?: number | null; status: string; by: string | null }
const SOURCE: Record<string, string> = { MODEL: 'Mô hình IFC', FILE: 'Tệp khối lượng', DWG: 'Bản vẽ 2D (ước tính)' };

/** SCR-T3-18 «Danh sách dự toán»: estimates made from drawings; tick two to four to compare, the first is the base. */
export function EstimatesScreen() {
  const project = useProject();
  const router = useRouter();
  const { data, reload } = useData<{ items: Row[]; canCreate: boolean }>(project.code ? `/api/projects/${project.code}/estimates` : null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const togglePick = (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const rows = (data?.items ?? []).filter((r) => !q || fold(`${r.name} ${r.code}`).includes(fold(q)));
  const params = useSearchParams();
  const [making, setMaking] = useState(params.get('lap') === 'moi');
  const open = (r: Row) => router.push(`/du-toan/chi-tiet/${r.id}?project=${project.code}`);
  const order = (data?.items ?? []).filter((r) => picked.has(r.id)).map((r) => r.id);
  const columns: Column<Row>[] = [
    { id: 'pick', header: 'So sánh', cell: (r) => <span onClick={(e) => e.stopPropagation()}><Checkbox checked={picked.has(r.id)} onChange={(on) => togglePick(r.id, on)}><span className="sr-only">Chọn {r.name} để so sánh</span></Checkbox></span> },
    { id: 'name', header: 'Dự toán', cell: (r) => <div className="min-w-0"><div className="truncate font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{r.code}</div></div> },
    { id: 'source', header: 'Bản vẽ nguồn', value: (r) => r.sourceLabel || SOURCE[r.sourceKind] || r.sourceKind },
    { id: 'dossier', header: 'Hồ sơ / Rev', cell: (r) => (r.dossier ? <div className="min-w-0"><div className="truncate">{r.dossier.name}</div>{r.dossier.rev && <div className="text-xs text-muted">{r.dossier.rev}</div>}</div> : '—') },
    { id: 'period', header: 'Đơn giá áp dụng', value: (r) => periodLabel(r.pricePeriod) },
    { id: 'coverage', header: 'Độ phủ', kind: 'number', value: (r) => (r.coveragePct === null ? null : `${quantity(r.coveragePct)}%`) },
    { id: 'waiting', header: 'Chờ ghép', kind: 'number', value: (r) => r.waiting || null },
    { id: 'before', header: 'Trước thuế', kind: 'number', value: (r) => (r.totalBeforeTax === undefined ? null : money(r.totalBeforeTax)) },
    { id: 'after', header: 'Sau thuế', kind: 'number', value: (r) => (r.totalAfterTax === undefined ? null : money(r.totalAfterTax)) },
    { id: 'calc', header: 'Tình trạng tính', kind: 'status', cell: (r) => <Badge tone={CALC[r.calcStatus]?.tone ?? 'neutral'}>{r.calcStatus === 'BLOCKED' ? `Thiếu ${r.missing} giá` : CALC[r.calcStatus]?.label ?? r.calcStatus}</Badge> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={APPROVAL[r.status]?.tone ?? 'neutral'}>{APPROVAL[r.status]?.label ?? r.status}</Badge> },
    { id: 'by', header: 'Người lập', optional: true, value: (r) => r.by },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở dự toán" icon={<ExternalLink />} onClick={() => open(r)} /> },
  ];
  return (
    <>
      <PageHeader title="Danh sách dự toán" description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={<div className="flex gap-2">
          <Button disabled={order.length < 2 || order.length > 4} onClick={() => router.push(`/du-toan/so-sanh?project=${project.code}&ids=${order.join(',')}`)}><GitCompare />So sánh{order.length ? ` (${order.length})` : ''}</Button>
          {data?.canCreate && <Button variant="primary" onClick={() => setMaking(true)}><Plus />Lập dự toán mới</Button>}
        </div>} />
      <DataTable columns={columns} rows={data ? rows : undefined} rowKey={(r) => r.id} loading={!data} onRowClick={open} paging="local" search={{ value: q, onChange: setQ, placeholder: 'Tìm tên dự toán…' }} emptyText={q ? 'Không có dự toán khớp' : 'Dự án chưa có dự toán'} />
      <Dialog open={making} onOpenChange={setMaking}>{making && project.code && <NewEstimate project={project.code} readId={params.get('lan-doc') ?? ''} ruleSetId={params.get('quy-tac') ?? ''} takeoffId={params.get('bocdwg') ?? ''} onDone={(id) => { setMaking(false); reload(); if (id) router.push(`/du-toan/chi-tiet/${id}?project=${project.code}`); }} />}</Dialog>
    </>
  );
}

type Part = 'norm' | 'vl' | 'nc' | 'm' | 'rate';
const PARTS: { key: Part; label: string; kinds: string[] }[] = [
  { key: 'norm', label: 'Bộ định mức', kinds: ['DM', 'GOP'] }, { key: 'vl', label: 'Giá vật liệu (tháng)', kinds: ['VL', 'GOP'] }, { key: 'nc', label: 'Giá nhân công (năm)', kinds: ['NC', 'GOP'] },
  { key: 'm', label: 'Giá ca máy (năm)', kinds: ['M', 'GOP'] }, { key: 'rate', label: 'Bộ hệ số', kinds: ['HS', 'GOP'] },
];

/** The effective book of a part for a region and price time: the newest period not after it; GOP books stand in for any part. */
export function resolve(books: Book[], part: (typeof PARTS)[number], region: string, period: string): Book | null {
  const fit = books.filter((b) => part.kinds.includes(b.kind) && b.status === 'EFFECTIVE' && (!region || !b.region || b.region.startsWith(region) || region.startsWith(b.region)) && (!period || !b.period || b.period.slice(0, period.length) <= period));
  return fit.sort((a, z) => Number(a.kind === 'GOP') - Number(z.kind === 'GOP') || z.period.localeCompare(a.period))[0] ?? null;
}

interface Line { section: string; code: string; name: string; unit: string; quantity: number }
/** Tab-separated (pasted from Excel) or comma-separated: Hạng mục, Mã hiệu, Tên công tác, Đơn vị, Khối lượng. */
export function parseLines(text: string): { lines: Line[]; errors: string[] } {
  const lines: Line[] = []; const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const c = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map((x) => x.trim().replace(/^"|"$/g, ''));
    if (i === 0 && /khối lượng|khoi luong|hạng mục/i.test(raw)) return;
    const qty = Number((c[4] ?? '').replace(/\./g, '').replace(',', '.'));
    if (!c[2]) errors.push(`Dòng ${i + 1}: thiếu tên công tác`);
    else if (!Number.isFinite(qty) || qty < 0) errors.push(`Dòng ${i + 1}: khối lượng «${c[4] ?? ''}» không phải số`);
    else lines.push({ section: c[0] ?? '', code: c[1] ?? '', name: c[2], unit: c[3] ?? '', quantity: qty });
  });
  return { lines, errors };
}

type Source = 'MODEL' | 'DWG' | 'FILE';
interface ModelRead { id: string; code: string; status: string }
interface ModelRow { id: string; name: string; reads: ModelRead[] }

function NewEstimate({ project, readId, ruleSetId, takeoffId, onDone }: { project: string; readId: string; ruleSetId: string; takeoffId: string; onDone: (id?: string) => void }) {
  const [source, setSource] = useState<Source>(takeoffId ? 'DWG' : readId ? 'MODEL' : 'MODEL');
  const { data: models } = useData<{ items: ModelRow[] }>(`/api/projects/${project}/bim-models`);
  const { data: takeoffs } = useData<{ id: string; code: string; name: string; status: string }[]>(`/api/projects/${project}/dwg-takeoffs`);
  const [read, setRead] = useState(readId);
  const [takeoff, setTakeoff] = useState(takeoffId);
  const reads = (models?.items ?? []).flatMap((m) => m.reads.filter((r) => r.status === 'DONE').map((r) => ({ value: r.id, label: `${m.name} · ${r.code}` })));
  const books = useBooks('DM,VL,NC,M,HS,GOP');
  const { data: lists } = useData<Page<Book> & { regions: { code: string; name: string }[]; workTypes: { code: string; name: string }[] }>('/api/price-books?size=1');
  const { data: dossiers } = useData<{ items: { id: string; code: string; name: string; rev: { label: string } | null }[] }>(`/api/projects/${project}/design-dossiers`);
  const { data: sets } = useData<Page<{ id: string; code: string; version: number; name: string; status: string }>>('/api/rule-sets?size=100&status=APPROVED');
  const [f, setF] = useState({ name: '', dossierId: '', region: 'BN', workType: 'DAN_DUNG', pricePeriod: new Date().toISOString().slice(0, 7), ruleSetId, fallback: '' });
  const { data: preview } = useData<{ lines: unknown[]; coveragePct: number | null; counts: Record<string, number> }>(source === 'MODEL' && read && f.ruleSetId ? `/api/bim-reads/${read}/work-quantities?ruleSet=${f.ruleSetId}` : null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [override, setOverride] = useState<Partial<Record<Part, string>>>({});
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseLines(text), [text]);
  const chosen = Object.fromEntries(PARTS.map((p) => [p.key, override[p.key] ?? resolve(books, p, f.region, f.pricePeriod)?.id ?? ''])) as Record<Part, string>;
  const bookOf = (id: string) => books.find((b) => b.id === id);
  const save = async () => {
    setBusy(true);
    try {
      const dossier = dossiers?.items.find((d) => d.id === f.dossierId);
      const priced = { ...chosen, fallback: f.fallback || null };
      const common = { name: f.name, region: f.region, workType: f.workType, pricePeriod: f.pricePeriod, books: priced };
      const r = source === 'MODEL' ? await api<{ id: string }>(`/api/projects/${project}/estimates/from-model`, { method: 'POST', body: { ...common, readId: read, ruleSetId: f.ruleSetId } })
        : source === 'DWG' ? await api<{ id: string }>(`/api/projects/${project}/estimates/from-dwg`, { method: 'POST', body: { ...common, takeoffId: takeoff } })
        : await api<{ id: string }>(`/api/projects/${project}/estimates`, { method: 'POST', body: { name: f.name, dossierId: f.dossierId || null, ruleSetId: f.ruleSetId || null, region: f.region, workType: f.workType, pricePeriod: f.pricePeriod, sourceLabel: [dossier ? `${dossier.name}${dossier.rev ? ` · ${dossier.rev.label}` : ''}` : '', file?.name ?? ''].filter(Boolean).join(' · '), books: { ...chosen, fallback: f.fallback || null }, lines: parsed.lines } });
      toast.success('Đã lập dự toán'); onDone(r.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Lập dự toán mới" size="xl" footer={<Button variant="primary" loading={busy} disabled={busy || !f.name.trim() || (source === 'FILE' ? !parsed.lines.length || parsed.errors.length > 0 : source === 'MODEL' ? !read || !f.ruleSetId : !takeoff)} onClick={save}>Lập dự toán{source === 'FILE' && parsed.lines.length ? ` (${parsed.lines.length} dòng)` : ''}</Button>}>
      <div className="flex flex-col gap-5">
        <Tabs value={source} onChange={setSource} tabs={[{ value: 'MODEL', label: 'Từ mô hình IFC' }, { value: 'DWG', label: 'Từ bản vẽ 2D (ước tính)' }, { value: 'FILE', label: 'Từ tệp khối lượng' }]} />
        {source === 'MODEL' && (
          <section className="grid gap-4 sm:grid-cols-2">
            <Field label="Lần bóc khối lượng" htmlFor="ne-read"><Select id="ne-read" value={read || undefined} options={reads} onChange={setRead} placeholder={reads.length ? 'Chọn lần bóc' : 'Chưa có lần bóc xong — bóc từ tệp IFC trước'} /></Field>
            {preview && <p className="self-end text-sm text-text-2">Thử trên mô hình: {preview.lines.length} công tác · độ phủ {preview.coveragePct == null ? '—' : `${quantity(preview.coveragePct)}%`} · {preview.counts.MATCHED ?? 0} cấu kiện đã ghép</p>}
          </section>
        )}
        {source === 'DWG' && (
          <section className="flex flex-col gap-2">
            <Field label="Lần bóc DWG" htmlFor="ne-dwg"><Select id="ne-dwg" value={takeoff || undefined} options={(takeoffs ?? []).filter((t) => t.status === 'CALCULATED').map((t) => ({ value: t.id, label: t.name, hint: t.code }))} onChange={setTakeoff} placeholder="Chọn lần bóc đã tính" /></Field>
            <p className="text-sm text-warning">Khối lượng ước tính từ bản vẽ 2D — cần kiểm</p>
          </section>
        )}
        <section className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên dự toán" htmlFor="ne-name"><Input id="ne-name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
          <Field label="Hồ sơ thiết kế nguồn" htmlFor="ne-dossier"><Select id="ne-dossier" value={f.dossierId || undefined} options={(dossiers?.items ?? []).map((d) => ({ value: d.id, label: `${d.name}${d.rev ? ` · ${d.rev.label}` : ''}` }))} onChange={(v) => set('dossierId', v)} placeholder="Chọn hồ sơ" /></Field>
        </section>
        <section>
          <h4 className="mb-2 text-sm font-semibold text-navy">Chọn giá</h4>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Khu vực đơn giá" htmlFor="ne-region"><Select id="ne-region" value={f.region} options={(lists?.regions ?? []).map((r) => ({ value: r.code, label: r.name }))} onChange={(v) => { set('region', v); setOverride({}); }} /></Field>
            <Field label="Loại công trình" htmlFor="ne-wt"><Select id="ne-wt" value={f.workType} options={(lists?.workTypes ?? []).map((w) => ({ value: w.code, label: w.name }))} onChange={(v) => set('workType', v)} /></Field>
            <Field label="Thời điểm giá (yyyy-mm)" htmlFor="ne-period"><Input id="ne-period" value={f.pricePeriod} onChange={(e) => { set('pricePeriod', e.target.value); setOverride({}); }} /></Field>
            {PARTS.map((p) => {
              const b = bookOf(chosen[p.key]);
              return (
                <Field key={p.key} label={p.label} htmlFor={`ne-${p.key}`}>
                  <Select id={`ne-${p.key}`} value={chosen[p.key] || undefined} options={books.filter((x) => p.kinds.includes(x.kind)).map((x) => ({ value: x.id, label: `${x.name} · ${periodLabel(x.period)}` }))} onChange={(v) => setOverride((o) => ({ ...o, [p.key]: v }))} placeholder="Chưa có bộ hiệu lực" />
                  {b && p.key === 'vl' && b.period && f.pricePeriod && b.period !== f.pricePeriod && <span className="text-xs text-warning">Dùng {periodLabel(b.period).toLowerCase()} vì kỳ {f.pricePeriod} chưa công bố</span>}
                  {b?.testOnly && <span className="text-xs text-violet">Bộ chỉ để kiểm thử</span>}
                </Field>
              );
            })}
            <Field label="Bộ dự phòng cho tài nguyên thiếu" htmlFor="ne-fb"><Select id="ne-fb" value={f.fallback || undefined} options={books.filter((x) => x.kind !== 'DM' && x.kind !== 'HS').map((x) => ({ value: x.id, label: `${x.name} · ${periodLabel(x.period)}` }))} onChange={(v) => set('fallback', v)} placeholder="Không dùng" /></Field>
            <Field label="Bộ quy tắc ghép" htmlFor="ne-rs"><Select id="ne-rs" value={f.ruleSetId || undefined} options={(sets?.items ?? []).map((s) => ({ value: s.id, label: `${s.code} v${s.version} · ${s.name}` }))} onChange={(v) => set('ruleSetId', v)} placeholder="Không dùng" /></Field>
          </div>
        </section>
        {source === 'FILE' && <section className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-navy">Khối lượng từ tệp</h4>
          <div className="flex flex-wrap items-center gap-3">
            <FilePicker id="ne-file" accept=".csv,.tsv,.txt" file={file} onChange={async (x) => { setFile(x); if (x) setText(await x.text()); }} />
            <span className="text-xs text-muted">Hoặc dán từ Excel: Hạng mục, Mã hiệu, Tên công tác, Đơn vị, Khối lượng</span>
          </div>
          <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="Bảng khối lượng" />
          {text.trim() && <p className="text-sm">{parsed.lines.length} dòng đọc được{parsed.errors.length ? ` · ${parsed.errors.length} dòng lỗi` : ''}</p>}
          {parsed.errors.slice(0, 10).map((e) => <p key={e} className="text-sm text-danger">{e}</p>)}
        </section>}
      </div>
    </DialogContent>
  );
}
