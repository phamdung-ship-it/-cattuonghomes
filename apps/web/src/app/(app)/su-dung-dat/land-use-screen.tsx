'use client';

import { api, Button, DataTable, Field, Input, PageHeader, QuantityInput, RecordSheet, Select, Sheet, Skeleton, StatCard, toast, withRowActions, type Column, type Option } from '@home/ui';
import { Building2, LandPlot, Plus, Ruler } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface LandUse { id: string; name: string; symbol: string; landArea: string; floorArea: string | null; floorNote: string; lotCode: string | null; designCheck: string }

const m2 = (v: string | number | null) => (v === null || v === '' ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 }));

const COLUMNS: Column<LandUse>[] = [
  { id: 'name', header: 'Lô', value: (r) => r.name },
  { id: 'symbol', header: 'Ký hiệu', kind: 'code', value: (r) => r.symbol },
  { id: 'land', header: 'Đất (m²)', kind: 'number', value: (r) => m2(r.landArea) },
  { id: 'floor', header: 'Sàn (m²)', kind: 'number', value: (r) => m2(r.floorArea) },
  { id: 'note', header: 'Cơ cấu sàn', value: (r) => r.floorNote || '—' },
  { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.lotCode ?? '—' },
  { id: 'check', header: 'Đối chiếu thiết kế', value: (r) => r.designCheck || 'Chờ bản vẽ' },
];

/** BD-07 / MD-19: the approved plan's land-use table, the source for the works tree and for checking designs against it. */
export function LandUseScreen() {
  const project = useProject();
  const [data, setData] = useState<{ canEdit: boolean; items: LandUse[] }>();
  const [lots, setLots] = useState<Option[]>([]);
  const [open, setOpen] = useState<LandUse | 'new' | null>(null);
  const load = useCallback(() => {
    if (!project.code) return;
    api<{ canEdit: boolean; items: LandUse[] }>(`/api/land-use?project=${project.code}`).then(setData, (e: Error) => toast.error(e.message));
    api<{ lots: { code: string; name: string }[] }>(`/api/schedule/${project.code}/board`).then((b) => setLots(b.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))), () => setLots([]));
  }, [project.code]);
  useEffect(load, [load]);
  const rows = data?.items ?? [];
  const sum = (k: 'landArea' | 'floorArea', re?: RegExp) => rows.filter((r) => !re || re.test(r.name)).reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const social = rows.filter((r) => /xã hội/i.test(r.name));
  const terraced = rows.filter((r) => /liền kề/i.test(r.name));

  return (
    <>
      <PageHeader title="Cơ cấu sử dụng đất" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Đất các lô" value={`${m2(sum('landArea'))} m²`} hint={`${rows.length} lô · sàn ${m2(sum('floorArea'))} m²`} icon={LandPlot} tone="info" />
            <StatCard label="Đất nhà ở xã hội" value={`${m2(sum('landArea', /xã hội/i))} m²`} hint={social.length ? `${social.length} lô · sàn ${m2(sum('floorArea', /xã hội/i))} m²` : undefined} icon={Building2} tone="info" />
            <StatCard label="Đất liền kề" value={`${m2(sum('landArea', /liền kề/i))} m²`} hint={terraced.map((r) => r.symbol).join(', ') || undefined} icon={LandPlot} tone="info" />
            <StatCard label="Chờ đối chiếu thiết kế" value={String(rows.filter((r) => !r.designCheck).length)} icon={Ruler} tone={rows.some((r) => !r.designCheck) ? 'warning' : 'success'} />
          </div>
          {/* short list: the plots of the approved 1/500 plan */}
          <DataTable
            columns={withRowActions(COLUMNS, data.canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/land-use/${r.id}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá lô ${r.symbol}?`, onDeleted: load })}
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={data.canEdit ? setOpen : undefined}
            actions={data.canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm lô</Button>}
            emptyText="Chưa nhập cơ cấu sử dụng đất"
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && project.code && <LandUseForm project={project.code} row={open === 'new' ? null : open} lots={lots} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function LandUseForm({ project, row, lots, onDone }: { project: string; row: LandUse | null; lots: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ name: row?.name ?? '', symbol: row?.symbol ?? '', landArea: row?.landArea ?? '', floorArea: row?.floorArea ?? '', floorNote: row?.floorNote ?? '', lotCode: row?.lotCode ?? '', designCheck: row?.designCheck ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, floorArea: f.floorArea || null, lotCode: f.lotCode || null };
  return (
    <RecordSheet
      title={row ? `Lô ${row.symbol}` : 'Thêm lô'}
      canSave={!!f.name.trim() && !!f.symbol.trim() && !!f.landArea}
      onSave={() => (row ? api(`/api/land-use/${row.id}`, { method: 'PATCH', body }) : api('/api/land-use', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved={row ? 'Đã lưu lô đất' : 'Đã thêm lô đất'}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tên lô" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus={!row} /></Field>
        <Field label="Ký hiệu" htmlFor="symbol"><Input id="symbol" value={f.symbol} onChange={(e) => set('symbol', e.target.value)} /></Field>
        <Field label="Diện tích đất (m²)" htmlFor="land"><QuantityInput id="land" value={f.landArea} onChange={(v) => set('landArea', v)} /></Field>
        <Field label="Diện tích sàn (m²)" htmlFor="floor"><QuantityInput id="floor" value={f.floorArea} onChange={(v) => set('floorArea', v)} /></Field>
      </div>
      <Field label="Cơ cấu sàn" htmlFor="floorNote"><Input id="floorNote" value={f.floorNote} onChange={(e) => set('floorNote', e.target.value)} placeholder="VD: dịch vụ 11.624; căn hộ 94.088" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chọn gói" /></Field>
        <Field label="Đối chiếu thiết kế" htmlFor="check"><Input id="check" value={f.designCheck} onChange={(e) => set('designCheck', e.target.value)} /></Field>
      </div>
    </RecordSheet>
  );
}
