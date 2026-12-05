'use client';

import { api, Button, Checkbox, DataTable, Dialog, DialogContent, Field, Input, PageHeader, QuantityInput, RecordSheet, Select, Sheet, Skeleton, Tabs, Textarea, toast, useData, withRowActions, type Column, type Option } from '@home/ui';
import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { UnitField } from '@/components/site-fields';
import { num, PERSPECTIVE, PERSPECTIVES, seatName, target, type Kpi, type Level, type Metric, type Perspective, type Seat } from '@/lib/ops';

interface SetData { year: number; years: number[]; kpis: Kpi[]; seats: Seat[]; departments: { code: string; name: string }[]; metrics: Record<string, Metric> }

const LEVEL_TABS: { value: Level; label: string }[] = [{ value: 'BLOCK', label: 'BSC Khối' }, { value: 'DEPARTMENT', label: 'KPI phòng' }, { value: 'POSITION', label: 'KPI vị trí' }];

/** QC-06 Điều 1–2: the year's KPI sets, each with weight, target, direction and where its figure comes from. */
export function KpiSetScreen({ canEdit }: { canEdit: boolean }) {
  const [year, setYear] = useState<number>();
  const data = useData<SetData>(`/api/ops/kpis${year ? `?year=${year}` : ''}`);
  const [level, setLevel] = useState<Level>('POSITION');
  const [owner, setOwner] = useState<string>();
  const [open, setOpen] = useState<Kpi | 'new' | null>(null);
  const [copying, setCopying] = useState(false);
  const d = data.data;
  const departments = d?.departments.filter((x) => x.code !== 'BOD') ?? [];
  const seats = d?.seats.filter((s) => s.code !== 'HOME-BOD-01') ?? [];
  const ownerOptions: Option[] = level === 'DEPARTMENT' ? departments.map((x) => ({ value: x.code, label: x.name })) : seats.map((s) => ({ value: s.code, label: `${seatName(s.code)} · ${s.title}` }));
  const current = level === 'BLOCK' ? 'BLOCK' : owner && ownerOptions.some((o) => o.value === owner) ? owner : ownerOptions[0]?.value;
  const rows = (d?.kpis ?? []).filter((k) => k.level === level && (level === 'BLOCK' || (level === 'DEPARTMENT' ? k.departmentCode === current : k.positionCode === current)));
  const yearOptions = [...new Set([...(d?.years ?? []), (d?.year ?? new Date().getFullYear()) + 1])].sort().map((y) => ({ value: String(y), label: `Năm ${y}` }));

  const columns: Column<Kpi>[] = [
    { id: 'p', header: 'Khía cạnh', value: (k) => PERSPECTIVE[k.perspective] },
    { id: 'name', header: 'Chỉ tiêu', cell: (k) => <span className="font-medium text-navy">{k.name}</span> },
    { id: 't', header: 'Mục tiêu', kind: 'number', value: (k) => target(k) },
    { id: 'w', header: 'Trọng số', kind: 'number', value: (k) => `${num(k.weight)} %` },
    { id: 's', header: 'Nguồn số liệu', value: (k) => (k.metric ? `Tự động: ${d?.metrics[k.metric]?.label ?? k.metric}` : k.qualitative ? 'Cấp trên chấm' : 'Nhập tay') },
  ];

  return (
    <>
      <PageHeader
        title="Bộ KPI năm"
        actions={d && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={String(d.year)} options={yearOptions} onChange={(y) => setYear(Number(y))} className="w-32" />
            {canEdit && <Button size="sm" onClick={() => setCopying(true)}><Copy />Sao chép sang năm khác</Button>}
          </div>
        )}
      />
      {!d ? <Skeleton className="h-96" /> : (
        <>
          <Tabs tabs={LEVEL_TABS} value={level} onChange={setLevel} className="mb-4" />
          {level !== 'BLOCK' && <div className="mb-4 max-w-md"><Select value={current} options={ownerOptions} onChange={setOwner} /></div>}
          <Checks rows={rows} level={level} />
          <DataTable
            columns={withRowActions(columns, canEdit, { onEdit: setOpen, onDelete: (k) => api(`/api/ops/kpis/${k.id}`, { method: 'DELETE' }), deleteQuestion: (k) => `Xoá KPI «${k.name}»?`, onDeleted: data.reload })}
            rows={rows} paging="local"
            rowKey={(k) => k.id}
            onRowClick={canEdit ? setOpen : undefined}
            actions={canEdit && current && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm KPI</Button>}
            emptyText={`Năm ${d.year} chưa có KPI ở đây`}
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && d && current && (
          <KpiForm row={open === 'new' ? null : open} left={Math.max(0, 100 - rows.reduce((s, k) => s + Number(k.weight), 0))} year={d.year} level={level} owner={current} metrics={d.metrics} onDone={() => { setOpen(null); data.reload(); }} />
        )}
      </Sheet>
      <Dialog open={copying} onOpenChange={setCopying}>
        {copying && d && <CopyYear from={d.year} onDone={(to) => { setCopying(false); setYear(to); }} />}
      </Dialog>
    </>
  );
}

/** QC-06: weights add up to 100 %, qualitative at most 20 %, 5–8 KPIs per seat. */
function Checks({ rows, level }: { rows: Kpi[]; level: Level }) {
  if (!rows.length) return null;
  const total = rows.reduce((t, k) => t + Number(k.weight), 0);
  const soft = rows.filter((k) => k.qualitative).reduce((t, k) => t + Number(k.weight), 0);
  const issues = [
    Math.abs(total - 100) > 0.01 && `Tổng trọng số ${num(total)} %, cần 100 %`,
    soft > 20 && `Định tính ${num(soft)} %, tối đa 20 %`,
    level === 'POSITION' && (rows.length < 5 || rows.length > 8) && `${rows.length} KPI, quy chế đặt 5–8 KPI mỗi vị trí`,
  ].filter(Boolean);
  return (
    <div className={`mb-3 flex flex-wrap gap-x-5 gap-y-1 text-base ${issues.length ? 'text-warning' : 'text-success'}`}>
      {issues.length ? issues.map((i) => <span key={String(i)}>{i}</span>) : <span>Tổng trọng số 100 % · định tính {num(soft)} %</span>}
    </div>
  );
}

const MANUAL = '__manual';

function KpiForm({ row, left, year, level, owner, metrics, onDone }: { row: Kpi | null; left: number; year: number; level: Level; owner: string; metrics: Record<string, Metric>; onDone: () => void }) {
  const [f, setF] = useState({
    perspective: row?.perspective ?? 'PROCESS', name: row?.name ?? '', unit: row?.unit ?? '%', direction: row?.direction ?? 'UP', target: row?.target ?? '', weight: row?.weight ?? (left ? String(left) : ''),
    metric: row?.metric ?? MANUAL, qualitative: row?.qualitative ?? false, note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const auto = f.metric !== MANUAL;
  const pickMetric = (m: string) => {
    const meta = metrics[m];
    setF((x) => ({ ...x, metric: m, ...(meta ? { unit: meta.unit, direction: meta.direction, qualitative: false, name: x.name || meta.label } : {}) }));
  };
  const body = { perspective: f.perspective, name: f.name, unit: f.unit, direction: f.direction, target: f.target, weight: f.weight, metric: auto ? f.metric : null, qualitative: auto ? false : f.qualitative, note: f.note };
  const where = level === 'BLOCK' ? {} : level === 'DEPARTMENT' ? { departmentCode: owner } : { positionCode: owner };
  return (
    <RecordSheet
      title={row ? 'Sửa KPI' : 'Thêm KPI'}
      size="lg"
      canSave={!!f.name.trim() && f.target !== '' && f.weight !== '' && !!f.unit.trim()}
      onSave={() => (row ? api(`/api/ops/kpis/${row.id}`, { method: 'PATCH', body }) : api('/api/ops/kpis', { method: 'POST', body: { ...body, year, level, ...where } }))}
      saved={row ? 'Đã lưu KPI' : 'Đã thêm KPI'}
      onDone={onDone}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nguồn số liệu" htmlFor="metric">
          <Select id="metric" value={f.metric} options={[{ value: MANUAL, label: 'Nhập tay' }, ...Object.entries(metrics).map(([k, m]) => ({ value: k, label: `Tự động: ${m.label}` }))]} onChange={pickMetric} />
        </Field>
        <Field label="Khía cạnh" htmlFor="perspective"><Select id="perspective" value={f.perspective} options={PERSPECTIVES.map((p) => ({ value: p, label: PERSPECTIVE[p] }))} onChange={(v) => set('perspective', v as Perspective)} /></Field>
      </div>
      <Field label="Chỉ tiêu" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus={!row} /></Field>
      <div className="grid gap-4 md:grid-cols-4">
        <Field label="Chiều đánh giá" htmlFor="direction"><Select id="direction" value={f.direction} options={[{ value: 'UP', label: 'Cao hơn là tốt' }, { value: 'DOWN', label: 'Thấp hơn là tốt' }]} onChange={(v) => set('direction', v as Kpi['direction'])} /></Field>
        <Field label="Mục tiêu" htmlFor="target"><QuantityInput id="target" value={f.target} onChange={(v) => set('target', v)} /></Field>
        <Field label="Đơn vị" htmlFor="unit"><UnitField id="unit" value={f.unit} onChange={(v) => set('unit', v)} disabled={auto} /></Field>
        <Field label="Trọng số (%)" htmlFor="weight"><QuantityInput id="weight" value={f.weight} onChange={(v) => set('weight', v)} /></Field>
      </div>
      {!auto && <Checkbox checked={f.qualitative} onChange={(v) => set('qualitative', v)}>Định tính: cấp trên trực tiếp chấm, kèm bằng chứng</Checkbox>}
      <Field label="Cách tính, ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

function CopyYear({ from, onDone }: { from: number; onDone: (to: number) => void }) {
  const [to, setTo] = useState(String(from + 1));
  return (
    <DialogContent title={`Sao chép bộ KPI năm ${from}`} size="sm" footer={<Button variant="primary" onClick={() => api<{ copied: number }>('/api/ops/kpis/copy', { method: 'POST', body: { from, to: Number(to) } }).then((r) => { toast.success(`Đã sao chép ${r.copied} KPI`); onDone(Number(to)); }, (e: Error) => toast.error(e.message))}>Sao chép</Button>}>
      <Field label="Sang năm" htmlFor="to"><Select id="to" value={to} options={[from - 1, from + 1, from + 2].map((y) => ({ value: String(y), label: String(y) }))} onChange={setTo} /></Field>
    </DialogContent>
  );
}
