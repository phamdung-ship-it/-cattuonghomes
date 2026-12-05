'use client';

import { api, Badge, Button, Card, DataTable, formatDateTime, formatMoney, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { Ban, Box, Calculator, ChevronDown, ChevronRight, Download, FileText, ListTree, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { busy, classLabel, GROUPS, MATCH, QUALITY, READ_STATUS, SEVERITY, SOURCE, usePoll } from '@/lib/bim';
import { DISCIPLINE, quantity } from '@/lib/design-track';

interface Read {
  id: string; code: string; seq: number; status: string; stage: string; percent: number; progressDone: number | null; progressTotal: number | null; startedAt: string | null; finishedAt: string | null; seconds: number | null;
  elements: number | null; withQto: number | null; geom: number | null; geomFail: number | null; geomInvalid: number | null; closed: number | null; storeys: number | null; types: number | null;
  errorMessage: string | null; purgedAt: string | null; tool: string; threads: number | null; peakRamMb: number | null; ramLimitMb: number | null; secOpen: number | null; secRead: number | null; secGeom: number | null; secWrite: number | null; secQuality: number | null;
  ifcSchema: string; lengthUnit: string; queuePosition: number | null; hasElements: boolean; canEdit: boolean; canEstimate: boolean;
  model: { id: string; projectCode: string; code: string; name: string; disciplines: string[]; fileId: string | null; fileName: string; reads: { id: string; code: string; status: string; finishedAt: string | null }[] };
  source: { dossier: { id: string; name: string } | null; rev: { id: string; label: string } | null; fileName: string; fileId: string | null };
  estimates: { id: string; code: string; name: string; status: string; calcStatus: string; totalBeforeTax?: number | null }[];
}
interface RuleSet { id: string; code: string; version: number; name: string; status: string; discipline: string }
interface WorkLine { no: number; key: string; section: string | null; storey: string | null; code: string | null; name: string; unit: string; quantity: number; rules: string[]; elements: number }
interface Waiting { state: string; cls: string; family: string; type: string; storey: string | null; n: number; volume: number; example: string }
interface Works { lines: WorkLine[]; counts: Record<string, number>; coveragePct: number | null; waiting: Waiting[]; warnings: string[] }
type Tab = 'status' | 'quality' | 'quantities' | 'elements';

/** SCR-T2-14: the quantities of one IFC read by work item, traceable to its elements and to the estimates made from it. */
export function ReadScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: r, reload } = useData<Read>(`/api/bim-reads/${id}`);
  const { data: sets } = useData<{ items: RuleSet[] }>('/api/rule-sets?pageSize=100&status=APPROVED,DRAFT');
  const [set, setSet] = useState('');
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('status');
  usePoll(!!r && busy(r.status), reload, 5000);
  const ruleSet = set || (sets?.items.find((s) => s.status === 'APPROVED' && r?.model.disciplines.includes(s.discipline)) ?? sets?.items[0])?.id || '';
  const { data: works, loading } = useData<Works>(r?.status === 'DONE' && r.hasElements && ruleSet ? `/api/bim-reads/${id}/work-quantities?ruleSet=${ruleSet}` : null);
  const [explain, setExplain] = useState<WorkLine | null>(null);
  if (!r) return <Skeleton className="h-96" />;
  const view3d = async () => {
    try { const v = await api<{ id: string }>(`/api/bim-models/${r.model.id}/web-view`, { method: 'POST' }); router.push(`/xem-3d?xem=${v.id}`); } catch (e) { toast.error((e as Error).message); }
  };
  const cancel = async () => { try { await api(`/api/bim-reads/${id}/cancel`, { method: 'POST' }); toast.success('Đã hủy lần đọc'); reload(); } catch (e) { toast.error((e as Error).message); } };
  const estimate = () => {
    if (!r.hasElements) return toast.error(r.model.fileId ? 'Lần bóc chỉ còn số tổng hợp, chưa lập được dự toán — bấm «Đọc lại» để đọc lại mô hình.' : 'Lần bóc chỉ còn số tổng hợp, chưa lập được dự toán — tải tệp IFC vào hồ sơ thiết kế rồi bấm «Bóc khối lượng mới» ở Danh sách lần bóc.');
    router.push(`/du-toan/chi-tiet?project=${r.model.projectCode}&lap=moi&lan-doc=${r.id}${ruleSet ? `&quy-tac=${ruleSet}` : ''}`);
  };
  const reread = async () => { try { const x = await api<{ id: string }>(`/api/bim-models/${r.model.id}/reads`, { method: 'POST' }); toast.success('Đã xếp lần đọc mới'); router.push(`/thiet-ke/mo-hinh/${x.id}`); } catch (e) { toast.error((e as Error).message); } };
  const wcols: Column<WorkLine>[] = [
    { id: 'no', header: 'STT', kind: 'number', value: (l) => l.no },
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (l) => l.code || null },
    { id: 'name', header: 'Công tác', cell: (l) => <div className="min-w-0"><div className="truncate">{l.name}</div>{(l.section || l.storey) && <div className="truncate text-xs text-muted">{[l.section, l.storey].filter(Boolean).join(' · ')}</div>}</div> },
    { id: 'unit', header: 'ĐVT', value: (l) => l.unit },
    { id: 'qty', header: 'Khối lượng', kind: 'number', value: (l) => quantity(l.quantity) },
    { id: 'n', header: 'Số cấu kiện', kind: 'number', value: (l) => l.elements },
    { id: 'act', header: '', kind: 'actions', cell: (l) => <RowAction label="Diễn giải" icon={<ListTree />} onClick={() => setExplain(l)} /> },
  ];
  const ucols: Column<Waiting>[] = [
    { id: 'state', header: 'Lý do', kind: 'status', cell: (w) => <Badge tone={MATCH[w.state]?.tone ?? 'neutral'}>{MATCH[w.state]?.label ?? w.state}</Badge> },
    { id: 'cls', header: 'Loại cấu kiện', value: (w) => classLabel(w.cls) },
    { id: 'family', header: 'Họ', value: (w) => w.family || null },
    { id: 'type', header: 'Kiểu', value: (w) => w.type || null },
    { id: 'storey', header: 'Tầng', value: (w) => w.storey },
    { id: 'n', header: 'Số cấu kiện', kind: 'number', value: (w) => w.n },
    { id: 'v', header: 'Thể tích m³', kind: 'number', value: (w) => quantity(w.volume) },
  ];
  return (
    <>
      <PageHeader title={`${r.model.name} · ${r.code}`} description={[r.model.disciplines.map((d) => DISCIPLINE[d] ?? d).join(', '), r.ifcSchema, r.finishedAt ? `Bóc ${formatDateTime(r.finishedAt)}` : null].filter(Boolean).join(' · ')}
        actions={<div className="flex flex-wrap gap-2">
          <Link href="/thiet-ke/mo-hinh" className="self-center text-sm text-primary hover:underline">Danh sách lần bóc</Link>
          <Button onClick={view3d}><Box />Xem 3D</Button>
          {r.canEdit && r.model.fileId && !busy(r.status) && <Button onClick={reread}><RefreshCw />Đọc lại</Button>}
          {r.canEdit && busy(r.status) && <Button onClick={cancel}><Ban />Hủy</Button>}
          {r.canEstimate && r.status === 'DONE' && <Button variant="primary" onClick={estimate}><Calculator />Lập dự toán</Button>}
        </div>} />
      <Card className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 p-3 text-sm">
        <span className="text-muted">Bản vẽ nguồn:</span>
        {r.source.dossier ? <Link className="text-primary hover:underline" href={`/thiet-ke/ho-so/${r.source.dossier.id}`}>{r.source.dossier.name}{r.source.rev ? ` · ${r.source.rev.label}` : ''}</Link> : <span>—</span>}
        <span className="flex items-center gap-1"><FileText className="size-4 text-faint" />{r.source.fileName || '—'}</span>
        <span className="text-muted">Dự toán đã lập:</span>
        {r.estimates.length ? r.estimates.map((e) => <Link key={e.id} className="text-primary hover:underline" href={`/du-toan/chi-tiet/${e.id}`}>{e.code}{e.totalBeforeTax != null ? ` · ${formatMoney(e.totalBeforeTax)}` : ''}</Link>) : <span>chưa có</span>}
      </Card>
      {busy(r.status) && <Card className="mb-4 p-4 text-sm"><b className="text-navy">{r.stage || 'Đang chờ'}</b> · {Math.round(r.percent)}%{r.progressTotal ? ` · ${r.progressDone ?? 0}/${r.progressTotal}` : ''}{r.queuePosition ? ` · thứ ${r.queuePosition + 1} trong hàng chờ` : ''}<div className="mt-2 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(2, r.percent)}%` }} /></div></Card>}
      {r.status === 'FAILED' && <Card className="mb-4 border-danger/40 bg-danger-soft p-3 text-sm text-danger">{r.errorMessage}</Card>}
      {r.status === 'DONE' && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Cấu kiện" value={String(r.elements ?? 0)} hint={`${r.storeys ?? 0} tầng · ${r.types ?? 0} loại`} />
            <StatCard label="Có hình học" value={String(r.geom ?? 0)} hint={`${r.geomFail ?? 0} lỗi hình học`} />
            <StatCard label="Độ phủ quy tắc" value={works?.coveragePct == null ? '—' : `${quantity(works.coveragePct)}%`} hint={works ? `${works.counts.MATCHED ?? 0} cấu kiện đã ghép` : undefined} tone="success" />
            <StatCard label="Chưa ghép" value={works ? String((r.elements ?? 0) - (works.counts.MATCHED ?? 0)) : '—'} tone="warning" />
          </div>
          <Card className="mb-4 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h3 className="font-semibold text-navy">Khối lượng theo công tác</h3>
              <Select className="w-80" value={ruleSet} onChange={setSet} placeholder="Chọn bộ quy tắc ghép" options={(sets?.items ?? []).map((s) => ({ value: s.id, label: `${s.code} v${s.version} · ${s.name}` }))} />
              <a className="ml-auto" href={`/api/bim-reads/${id}/export?kind=quantities`}><Button size="sm"><Download />Xuất Excel</Button></a>
            </div>
            {!r.hasElements ? <p className="text-sm text-muted">Lần đọc chỉ còn số tổng hợp — đọc lại mô hình để ghép công tác.</p> : !works || loading ? <Skeleton className="h-48" /> : (
              <>
                {works.warnings.length > 0 && <ul className="mb-2 text-sm text-warning">{works.warnings.slice(0, 5).map((w) => <li key={w}>{w}</li>)}</ul>}
                <DataTable
                  // no export: the screen has its own Excel button
                  noExport
                  columns={wcols} rows={works.lines} rowKey={(l) => l.key} paging="local" onRowClick={setExplain} emptyText="Bộ quy tắc không ghép được cấu kiện nào" />
                {works.waiting.length > 0 && <><h4 className="mb-2 mt-5 font-semibold text-navy">Chưa ghép</h4><DataTable
                  // no export: the screen has its own Excel button
                  noExport
                  columns={ucols} rows={works.waiting} rowKey={(w) => w.example} paging="local" emptyText="" /></>}
              </>
            )}
          </Card>
        </>
      )}
      <Card className="p-4">
        <button type="button" className="flex w-full items-center gap-2 font-semibold text-navy" onClick={() => setOpen(!open)}>{open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}Chi tiết kỹ thuật</button>
        {open && (
          <div className="mt-3">
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'status', label: 'Tình trạng đọc' }, { value: 'quality', label: 'Chất lượng' }, { value: 'quantities', label: 'Khối lượng' }, { value: 'elements', label: 'Cấu kiện' }]} />
            <div className="mt-4">
              {tab === 'status' && <StatusTab r={r} />}
              {tab === 'quality' && r.status === 'DONE' && <QualityTab id={id} />}
              {tab === 'quantities' && r.status === 'DONE' && <QuantitiesTab id={id} />}
              {tab === 'elements' && r.status === 'DONE' && <ElementsTab id={id} purged={!r.hasElements} />}
            </div>
          </div>
        )}
      </Card>
      <Sheet open={!!explain} onOpenChange={(o) => !o && setExplain(null)}>{explain && <ExplainSheet id={id} ruleSet={ruleSet} line={explain} />}</Sheet>
    </>
  );
}

function StatusTab({ r }: { r: Read }) {
  const runs = r.model.reads;
  const cols: Column<(typeof runs)[number]>[] = [
    { id: 'code', header: 'Mã lần đọc', kind: 'code', cell: (x) => <Link className="text-primary hover:underline" href={`/thiet-ke/mo-hinh/${x.id}`}>{x.code}</Link> },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: (x) => <Badge tone={READ_STATUS[x.status]?.tone ?? 'neutral'}>{READ_STATUS[x.status]?.label ?? x.status}</Badge> },
    { id: 'at', header: 'Kết thúc', kind: 'datetime', value: (x) => x.finishedAt },
  ];
  const facts: [string, string | number | null][] = [
    ['Bắt đầu', r.startedAt ? formatDateTime(r.startedAt) : null], ['Kết thúc', r.finishedAt ? formatDateTime(r.finishedAt) : null], ['Thời gian (giây)', r.seconds],
    ['Cấu kiện', r.elements], ['Có hình học', r.geom], ['Có khối lượng sẵn', r.withQto], ['Lỗi hình học', r.geomFail], ['Hình học không hợp lệ', r.geomInvalid], ['Khối kín', r.closed],
    ['Công cụ', r.tool || null], ['Số luồng', r.threads], ['RAM cao nhất (MB)', r.peakRamMb], ['Giới hạn RAM (MB)', r.ramLimitMb],
    ['Mở tệp / đọc / hình học (giây)', [r.secOpen, r.secRead, r.secGeom].map((x) => (x == null ? '—' : quantity(x))).join(' / ')], ['Nạp / kiểm chất lượng (giây)', [r.secWrite, r.secQuality].map((x) => (x == null ? '—' : quantity(x))).join(' / ')],
    ['Lược đồ, đơn vị', `${r.ifcSchema || '—'} · ${r.lengthUnit || '—'}`],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v ?? '—'}</dd></div>)}</dl>
      {/* short list: the reads of one model */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={runs} rowKey={(x) => x.id} emptyText="" />
    </div>
  );
}

interface Quality { code: string; name: string; measure: string; threshold: string | null; result: string; info: boolean; severity: string; numerator: number | null; denominator: number | null; pct: number | null; description: string; recommendation: string; examples: { globalId: string; revitId: string | null; name: string | null; ifcClass: string; storey: string | null }[]; exampleTotal: number }
function QualityTab({ id }: { id: string }) {
  const { data } = useData<Quality[]>(`/api/bim-reads/${id}/quality`);
  const [filter, setFilter] = useState('ALL');
  const [ex, setEx] = useState<Quality | null>(null);
  const rows = (data ?? []).filter((q) => filter === 'ALL' || (filter === 'INFO' ? q.info : !q.info && q.result === filter));
  const cols: Column<Quality>[] = [
    { id: 'name', header: 'Mục kiểm', cell: (q) => <div className="min-w-0"><div className="truncate">{q.name}</div><div className="truncate text-xs text-muted">{q.measure}</div></div> },
    { id: 'result', header: 'Kết quả', kind: 'status', cell: (q) => (q.info ? <Badge tone="info">Thông tin</Badge> : <Badge tone={QUALITY[q.result]?.tone ?? 'neutral'}>{QUALITY[q.result]?.label ?? q.result}{q.severity ? ` · ${SEVERITY[q.severity] ?? q.severity}` : ''}</Badge>) },
    { id: 'pct', header: 'Số đo', kind: 'number', value: (q) => (q.pct != null ? `${quantity(q.pct)}%` : q.numerator) },
    { id: 'threshold', header: 'Ngưỡng', value: (q) => q.threshold },
    { id: 'desc', header: 'Mô tả', value: (q) => q.description },
    { id: 'rec', header: 'Đề nghị cho tư vấn', value: (q) => q.recommendation || null },
    { id: 'act', header: '', kind: 'actions', cell: (q) => (q.exampleTotal ? <RowAction label={`${q.exampleTotal} cấu kiện ví dụ`} icon={<ListTree />} onClick={() => setEx(q)} /> : null) },
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-48" value={filter} onChange={setFilter} options={[{ value: 'ALL', label: 'Tất cả' }, { value: 'PASS', label: 'Đạt' }, { value: 'FAIL', label: 'Không đạt' }, { value: 'INFO', label: 'Thông tin' }]} />
        <a className="ml-auto" href={`/api/bim-reads/${id}/export?kind=quality`}><Button size="sm"><Download />Xuất báo cáo cho tư vấn</Button></a>
      </div>
      {/* short list: 15 quality checks */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data ? rows : undefined} rowKey={(q) => q.code} loading={!data} emptyText="Chưa có báo cáo chất lượng" />
      <Sheet open={!!ex} onOpenChange={(o) => !o && setEx(null)}>
        {ex && <SheetContent title={ex.name} description={`${ex.exampleTotal} cấu kiện, hiện tối đa 20`} size="lg">
          {/* short list: at most 20 example elements */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={[{ id: 'g', header: 'GlobalId', kind: 'code', value: (e) => e.globalId }, { id: 'r', header: 'Mã phần tử Revit', value: (e) => e.revitId }, { id: 'n', header: 'Tên', value: (e) => e.name }, { id: 'c', header: 'Lớp', value: (e) => classLabel(e.ifcClass) }, { id: 's', header: 'Tầng', value: (e) => e.storey }]} rows={ex.examples} rowKey={(e) => e.globalId} emptyText="" />
        </SheetContent>}
      </Sheet>
    </>
  );
}

interface QRow { key: string; ifcClass: string; family: string; typeName: string; storey: string; material: string; closed: boolean; elements: number; volume: number | null; topArea: number | null; bottomArea: number | null; sideArea: number | null; faceArea: number | null; surfaceArea: number | null; length: number | null; nModel: number; nGeom: number; nCount: number; nNone: number }
function QuantitiesTab({ id }: { id: string }) {
  const [group, setGroup] = useState('type_storey_material');
  const [f, setF] = useState({ cls: '', storey: '', material: '', q: '' });
  const { data: filters } = useData<{ classes: string[]; storeys: string[]; materials: string[] }>(`/api/bim-reads/${id}/filters`);
  const qs = new URLSearchParams({ group, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
  const { data } = useData<{ rows: QRow[]; totals: Record<string, number | null> }>(`/api/bim-reads/${id}/quantities?${qs}`);
  const num = (k: keyof QRow, label: string): Column<QRow> => ({ id: k, header: label, kind: 'number', value: (r) => (r.closed ? '—' : r[k] == null ? null : quantity(r[k] as number)) });
  const cols: Column<QRow>[] = [
    ...(group === 'storey' ? [] : [{ id: 'cls', header: 'Lớp cấu kiện', value: (r: QRow) => classLabel(r.ifcClass) }, { id: 'family', header: 'Họ', value: (r: QRow) => r.family || null }, { id: 'type', header: 'Loại', value: (r: QRow) => r.typeName || null }]),
    ...(group === 'type' ? [] : [{ id: 'storey', header: 'Tầng', value: (r: QRow) => r.storey || null }]),
    ...(group === 'type_storey_material' ? [{ id: 'material', header: 'Vật liệu chính', value: (r: QRow) => r.material || null }] : []),
    { id: 'n', header: 'Số lượng', kind: 'number', value: (r) => r.elements },
    num('volume', 'Thể tích m³'), num('topArea', 'Mặt trên m²'), num('bottomArea', 'Đáy m²'), num('sideArea', 'Mặt đứng (ván khuôn) m²'), num('faceArea', 'Diện tích mặt m²'), num('surfaceArea', 'Bề mặt m²'), num('length', 'Chiều dài m'),
    { id: 'src', header: 'Nguồn số', cell: (r) => (r.closed ? <span className="text-xs text-muted">Khối kín — dùng số lượng</span> : <span className="text-xs">{[r.nModel && SOURCE.MODEL, r.nGeom && SOURCE.GEOM, r.nCount && SOURCE.COUNT].filter(Boolean).join(', ') || '—'}</span>) },
    { id: 'miss', header: 'Thiếu số', kind: 'number', value: (r) => r.nNone || null },
  ];
  const t = data?.totals;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-56" value={group} onChange={setGroup} options={GROUPS} />
        <Select className="w-48" value={f.cls} onChange={(v) => setF({ ...f, cls: v })} placeholder="Mọi lớp" options={[{ value: '', label: 'Mọi lớp' }, ...(filters?.classes ?? []).map((c) => ({ value: c, label: classLabel(c) }))]} />
        <Select className="w-44" value={f.storey} onChange={(v) => setF({ ...f, storey: v })} placeholder="Mọi tầng" options={[{ value: '', label: 'Mọi tầng' }, ...(filters?.storeys ?? []).map((c) => ({ value: c, label: c }))]} />
        <Select className="w-48" value={f.material} onChange={(v) => setF({ ...f, material: v })} placeholder="Mọi vật liệu" options={[{ value: '', label: 'Mọi vật liệu' }, ...(filters?.materials ?? []).map((c) => ({ value: c, label: c }))]} />
        <Input className="w-48" placeholder="Tìm họ, loại" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <a className="ml-auto" href={`/api/bim-reads/${id}/export?kind=quantities`}><Button size="sm"><Download />Xuất Excel</Button></a>
      </div>
      {t && <p className="mb-2 text-sm text-text-2">Tổng: {t.elements} cấu kiện · {quantity(t.volume)} m³ · ván khuôn {quantity(t.sideArea)} m² · chiều dài {quantity(t.length)} m</p>}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.rows} rowKey={(r) => r.key} loading={!data} paging="local" emptyText="Không có dòng khối lượng" />
    </>
  );
}

interface El { stepId: number; globalId: string; revitId: string | null; name: string | null; ifcClass: string; storey: string | null; mainMaterial: string | null; nOpenings: number; openingsArea: number | null; volume: number | null; bottomArea: number | null; sideArea: number | null; surfaceArea: number | null; length: number | null; qtySource: string }
function ElementsTab({ id, purged }: { id: string; purged: boolean }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [pick, setPick] = useState<number | null>(null);
  const { data } = useData<{ total: number; items: El[] }>(purged ? null : `/api/bim-reads/${id}/elements?q=${encodeURIComponent(q)}&page=${page}&size=${size}`);
  if (purged) return <p className="text-sm text-muted">Lần đọc cũ chỉ còn số tổng hợp — đọc lại để xem cấu kiện.</p>;
  const v = (x: number | null) => (x == null ? null : quantity(x));
  const cols: Column<El>[] = [
    { id: 'g', header: 'GlobalId', kind: 'code', value: (e) => e.globalId }, { id: 'r', header: 'Mã phần tử Revit', value: (e) => e.revitId }, { id: 'n', header: 'Tên', value: (e) => e.name },
    { id: 'c', header: 'Lớp', value: (e) => classLabel(e.ifcClass) }, { id: 's', header: 'Tầng', value: (e) => e.storey }, { id: 'm', header: 'Vật liệu chính', value: (e) => e.mainMaterial },
    { id: 'o', header: 'Số lỗ mở', kind: 'number', value: (e) => e.nOpenings || null }, { id: 'oa', header: 'Diện tích lỗ mở (ước tính)', kind: 'number', value: (e) => v(e.openingsArea) },
    { id: 'v', header: 'Thể tích', kind: 'number', value: (e) => v(e.volume) }, { id: 'b', header: 'Diện tích đáy', kind: 'number', value: (e) => v(e.bottomArea) }, { id: 'sd', header: 'Ván khuôn', kind: 'number', value: (e) => v(e.sideArea) },
    { id: 'su', header: 'Bề mặt', kind: 'number', value: (e) => v(e.surfaceArea) }, { id: 'l', header: 'Chiều dài', kind: 'number', value: (e) => v(e.length) }, { id: 'src', header: 'Nguồn số', value: (e) => SOURCE[e.qtySource] ?? e.qtySource },
    { id: 'act', header: '', kind: 'actions', cell: (e) => <RowAction label="Chi tiết" icon={<ListTree />} onClick={() => setPick(e.stepId)} /> },
  ];
  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <a className="ml-auto" href={`/api/bim-reads/${id}/export?kind=elements`}><Button size="sm"><Download />Xuất danh sách cấu kiện</Button></a>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.items} rowKey={(e) => String(e.stepId)} loading={!data} onRowClick={(e) => setPick(e.stepId)}
        search={{ value: q, onChange: (x: string) => { setQ(x); setPage(1); }, placeholder: 'GlobalId (22 ký tự), mã phần tử Revit hoặc tên' }}
        paging={{ page, pageSize: size, total: data?.total ?? 0, onPageChange: setPage, onPageSizeChange: (s: number) => { setSize(s); setPage(1); } }} emptyText="Không tìm thấy cấu kiện" />
      <Sheet open={pick != null} onOpenChange={(o) => !o && setPick(null)}>{pick != null && <ElementSheet read={id} step={pick} />}</Sheet>
    </>
  );
}

interface ElDetail extends El { materials: { name: string | null; thk_mm?: number }[]; psets: Record<string, Record<string, unknown>>; qto: Record<string, Record<string, unknown>> | null; dx: number | null; dy: number | null; dz: number | null; zmin: number | null; zmax: number | null; family: string; typeName: string; topArea: number | null }
export function ElementSheet({ read, step }: { read: string; step: number }) {
  const { data: e } = useData<ElDetail>(`/api/bim-reads/${read}/elements/${step}`);
  return (
    <SheetContent title={e ? e.name ?? classLabel(e.ifcClass) : 'Cấu kiện'} description={e ? `${classLabel(e.ifcClass)} · ${e.storey ?? '—'} · ${e.globalId}` : undefined} size="lg">
      {!e ? <Skeleton className="h-64" /> : <ElementFacts e={e} />}
    </SheetContent>
  );
}

export function ElementFacts({ e }: { e: ElDetail }) {
  const v = (x: number | null) => (x == null ? '—' : quantity(x));
  const props = (o: Record<string, Record<string, unknown>> | null | undefined) => Object.entries(o ?? {});
  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {([['Họ', e.family || '—'], ['Loại', e.typeName || '—'], ['Mã phần tử Revit', e.revitId ?? '—'], ['Vật liệu', e.materials.map((m) => `${m.name ?? '—'}${m.thk_mm ? ` ${quantity(m.thk_mm)} mm` : ''}`).join('; ') || '—'],
          ['Thể tích m³', v(e.volume)], ['Mặt trên m²', v(e.topArea)], ['Đáy m²', v(e.bottomArea)], ['Ván khuôn m²', v(e.sideArea)], ['Chiều dài m', v(e.length)],
          ['Hộp bao dx × dy × dz m', `${v(e.dx)} × ${v(e.dy)} × ${v(e.dz)}`], ['Cao độ đáy / đỉnh m', `${v(e.zmin)} / ${v(e.zmax)}`], ['Nguồn số', SOURCE[e.qtySource] ?? e.qtySource]] as const).map(([k, x]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{x}</dd></div>)}
      </dl>
      {[['Khối lượng trong mô hình (Qto)', e.qto], ['Thuộc tính (Pset)', e.psets]].map(([title, o]) => props(o as ElDetail['psets']).length > 0 && (
        <div key={title as string}>
          <h4 className="mb-1 text-xs font-semibold uppercase text-muted">{title as string}</h4>
          {props(o as ElDetail['psets']).map(([set, values]) => <details key={set} className="mb-1"><summary className="cursor-pointer text-navy">{set}</summary><dl className="grid grid-cols-2 gap-x-4 pl-3">{Object.entries(values ?? {}).map(([k, x]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="truncate">{String(x)}</dd></div>)}</dl></details>)}
        </div>
      ))}
    </div>
  );
}

interface Explained { work: { key: string; workName: string; unit: string; qtyModel: number; qtyExplained: number; diff: number; diffPct: number | null; warn: boolean; rows: { kind: string; text: string; value: number | null; n: number; fromModel: boolean }[] } }
function ExplainSheet({ id, ruleSet, line }: { id: string; ruleSet: string; line: WorkLine }) {
  const { data } = useData<Explained>(`/api/bim-reads/${id}/explanation?ruleSet=${ruleSet}&line=${encodeURIComponent(line.key)}`);
  const w = data?.work;
  return (
    <SheetContent title={`Diễn giải · ${line.name}`} description={w ? `Khối lượng ${quantity(w.qtyModel)} ${w.unit} · Σ diễn giải ${quantity(w.qtyExplained)} · chênh ${w.diffPct == null ? '—' : `${quantity(w.diffPct)}%`}` : undefined} size="xl">
      {!w ? <Skeleton className="h-64" /> : (
        <>
          {w.warn && <p className="mb-3 rounded-md bg-warning-soft p-2 text-sm text-warning">Σ diễn giải lệch khối lượng công tác quá ngưỡng — kiểm lại các dòng «số theo mô hình».</p>}
          <div className="flex flex-col gap-0.5 text-sm">
            {w.rows.map((x, i) => (
              <div key={i} className={`flex gap-3 ${x.kind === 'STOREY' ? 'mt-2 font-semibold text-navy' : x.kind === 'GROUP' || x.kind === 'DEDUCT_HEAD' ? 'mt-1 pl-3 font-medium' : 'pl-6'}`}>
                <span className="min-w-0 flex-1">{x.text}{x.fromModel && <span className="ml-2 text-xs text-muted">số theo mô hình</span>}</span>
                {x.value != null && <span className="tabular-nums">{quantity(x.value)}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </SheetContent>
  );
}
