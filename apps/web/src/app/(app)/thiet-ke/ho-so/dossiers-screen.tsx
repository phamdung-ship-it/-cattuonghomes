'use client';

import { api, Badge, Button, Card, Checkbox, DataTable, downloadXlsx, Field, Input, MultiSelect, PageHeader, RecordSheet, RowAction, Select, Sheet, Skeleton, toast, useData, type Column } from '@home/ui';
import { ChevronDown, ChevronRight, Download, ExternalLink, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { DISCIPLINE, options, REV_STATUS, STEP } from '@/lib/design-track';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Row { id: string; code: string; name: string; group: string | null; discipline: string | null; step: string | null; item: string; active: boolean; rev: { label: string; status: string; forConstruction: boolean } | null; drawings: number; updatedAt: string }
interface List { items: Row[]; groups: { id: string; name: string }[]; canEdit: boolean }

/** SCR-T2-01 «Hồ sơ thiết kế»: one register grouped by discipline; a row opens the dossier. */
export function DossiersScreen() {
  const project = useProject();
  const router = useRouter();
  const [all, setAll] = useState(false);
  const { data, reload } = useData<List>(project.code ? `/api/projects/${project.code}/design-dossiers${all ? '?all=true' : ''}` : null);
  const [q, setQ] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [disciplines, setDisciplines] = useState<string[]>([]);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const open = (r: Row) => router.push(`/thiet-ke/ho-so/${r.id}?project=${project.code}`);
  const shown = useMemo(() => (data?.items ?? []).filter((r) => (!q.trim() || `${r.code} ${r.name} ${r.item}`.toLowerCase().includes(q.trim().toLowerCase())) && (!steps.length || steps.includes(r.step ?? '')) && (!disciplines.length || disciplines.includes(r.discipline ?? 'KHAC'))), [data, q, steps, disciplines]);
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) m.set(r.discipline ?? 'KHAC', [...(m.get(r.discipline ?? 'KHAC') ?? []), r]);
    return [...m.entries()].sort(([a], [b]) => Object.keys(DISCIPLINE).indexOf(a) - Object.keys(DISCIPLINE).indexOf(b));
  }, [shown]);
  // As on their screen: up to 15 dossiers every group starts open, otherwise only the first.
  const isOpen = (k: string, i: number) => (shown.length <= 15 || i === 0) !== toggled.has(k);
  const toggle = (k: string) => setToggled((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const columns: Column<Row>[] = [
    { id: 'name', header: 'Tên hồ sơ', cell: (r) => <div className="min-w-0"><div className="truncate font-medium text-navy">{r.name}{!r.active && <Badge className="ml-2" tone="neutral">Đã dừng</Badge>}</div><div className="truncate text-xs text-muted">{r.item || r.group || r.code}</div></div> },
    { id: 'discipline', header: 'Bộ môn', filter: false, value: (r) => DISCIPLINE[r.discipline ?? 'KHAC'] },
    { id: 'step', header: 'Bước', filter: false, value: (r) => (r.step ? STEP[r.step] ?? r.step : null) },
    { id: 'rev', header: 'Rev hiện hành', kind: 'status', filter: false, cell: (r) => (r.rev ? <span className="flex items-center gap-2"><b className="tabular-nums">{r.rev.label}</b><Badge tone={REV_STATUS[r.rev.status]?.tone ?? 'neutral'}>{REV_STATUS[r.rev.status]?.label ?? r.rev.status}</Badge></span> : <span className="text-muted">Chưa có Rev</span>) },
    { id: 'drawings', header: 'Số bản vẽ', kind: 'number', value: (r) => r.drawings },
    { id: 'updated', header: 'Cập nhật lần cuối', kind: 'datetime', value: (r) => r.updatedAt },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở hồ sơ" icon={<ExternalLink />} onClick={() => open(r)} /> },
  ];
  return (
    <>
      <PageHeader title="Hồ sơ thiết kế" description="Tải bản vẽ vào hồ sơ, xem, bóc khối lượng rồi lập dự toán. Bấm một hồ sơ để mở." actions={<>
        <Button disabled={!shown.length} onClick={() => downloadXlsx('ho-so-thiet-ke', ['Mã', 'Tên hồ sơ', 'Bộ môn', 'Bước', 'Rev hiện hành', 'Số bản vẽ', 'Cập nhật lần cuối'], shown.map((r) => [r.code, r.name, DISCIPLINE[r.discipline ?? 'KHAC'], r.step ? STEP[r.step] ?? r.step : null, r.rev?.label, r.drawings, r.updatedAt.slice(0, 10)]))}><Download />Xuất Excel</Button>
        {data?.canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Thêm hồ sơ</Button>}
      </>} />
      <ScreenTabs />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Tìm" htmlFor="ds-q"><Input id="ds-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm số hiệu, tên…" className="w-64" /></Field>
        <Field label="Bước" htmlFor="ds-step"><MultiSelect id="ds-step" value={steps} options={options(STEP)} onChange={setSteps} placeholder="Mọi bước" /></Field>
        <Field label="Bộ môn" htmlFor="ds-disc"><MultiSelect id="ds-disc" value={disciplines} options={options(DISCIPLINE)} onChange={setDisciplines} placeholder="Mọi bộ môn" /></Field>
        <Checkbox checked={all} onChange={setAll}>Gồm hồ sơ đã dừng/hủy</Checkbox>
      </div>
      {!data ? <Skeleton className="h-64" /> : !groups.length ? <Card className="p-8 text-center text-sm text-muted">{data.items.length ? 'Không có hồ sơ khớp bộ lọc' : 'Dự án chưa có hồ sơ thiết kế'}</Card> : (
        <div className="flex flex-col gap-3">
          {groups.map(([k, rows], i) => (
            <Card key={k} className="p-0">
              <button type="button" className="flex w-full items-center gap-2 px-4 py-3 text-left font-semibold text-navy" onClick={() => toggle(k)}>
                {isOpen(k, i) ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{DISCIPLINE[k] ?? k} ({rows.length})
              </button>
              {isOpen(k, i) && <div className="px-2 pb-2"><DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={open} paging="local" emptyText="Không có hồ sơ" /></div>}
            </Card>
          ))}
          <p className="text-right text-sm text-muted">Tổng cộng: {shown.length} hồ sơ</p>
        </div>
      )}
      <Sheet open={adding} onOpenChange={setAdding}>{adding && project.code && <DossierForm project={project.code} groups={data?.groups ?? []} onDone={() => { setAdding(false); reload(); }} />}</Sheet>
    </>
  );
}

export function DossierForm({ project, groups, row, onDone }: { project: string; groups: { id: string; name: string }[]; row?: { id: string; name: string; discipline: string | null; step: string | null; item: string; parentId: string | null; note: string }; onDone: () => void }) {
  const [f, setF] = useState({ name: row?.name ?? '', discipline: row?.discipline ?? '', step: row?.step ?? '', item: row?.item ?? '', parentId: row?.parentId ?? '', note: row?.note ?? '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const payload = { ...f, discipline: f.discipline || null, step: f.step || null, parentId: f.parentId || null };
  return (
    <RecordSheet title={row ? 'Sửa hồ sơ thiết kế' : 'Thêm hồ sơ thiết kế'} canSave={!!f.name.trim() && !!f.discipline && !!f.step}
      onSave={() => (row ? api(`/api/design-dossiers/${row.id}`, { method: 'PATCH', body: payload }) : api(`/api/projects/${project}/design-dossiers`, { method: 'POST', body: payload }))}
      saved={row ? 'Đã lưu hồ sơ' : 'Đã thêm hồ sơ'} onDone={onDone}>
      <Field label="Tên hồ sơ" htmlFor="d-name"><Input id="d-name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bộ môn" htmlFor="d-disc"><Select id="d-disc" value={f.discipline || undefined} options={options(DISCIPLINE)} onChange={(v) => set('discipline', v)} placeholder="Chọn bộ môn" /></Field>
        <Field label="Bước thiết kế" htmlFor="d-step"><Select id="d-step" value={f.step || undefined} options={options(STEP)} onChange={(v) => set('step', v)} placeholder="Chọn bước" /></Field>
      </div>
      <Field label="Hạng mục" htmlFor="d-item"><Input id="d-item" value={f.item} onChange={(e) => set('item', e.target.value)} /></Field>
      {groups.length > 0 && <Field label="Thuộc nhóm hồ sơ" htmlFor="d-group"><Select id="d-group" value={f.parentId || undefined} options={groups.map((g) => ({ value: g.id, label: g.name }))} onChange={(v) => set('parentId', v)} placeholder="Không thuộc nhóm" /></Field>}
      <Field label="Ghi chú" htmlFor="d-note"><Input id="d-note" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

export const failed = (e: unknown) => toast.error((e as Error).message);
