'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RecordSheet, Select, Sheet, Skeleton, RowAction, RowActions, StatCard, Textarea, toast, type Column, type Option, type Tone } from '@home/ui';
import { Activity, BadgeCheck, CircleCheck, Plus, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useProject } from '@/lib/schedule';
import { SeatName } from '@/components/seat-name';
import { ScreenTabs } from '@/components/screen-tabs';

type Level = 'HIGH' | 'MEDIUM' | 'LOW';
interface Risk { id: string; title: string; impact: string; level: Level; ownerPosition: string | null; measure: string; signal: string; status: 'OPEN' | 'CLOSED'; indicator: string | null; live: { label: string; note: string } | null; measureConfirmedAt: string | null }
interface Signal { key: string; label: string; title: string; level: Level; note: string }
interface Register { risks: Risk[]; signals: Signal[]; suggestions: Signal[] }

const LEVEL: Record<Level, { label: string; tone: Tone }> = { HIGH: { label: 'Cao', tone: 'danger' }, MEDIUM: { label: 'Trung bình', tone: 'warning' }, LOW: { label: 'Thấp', tone: 'neutral' } };
const LEVELS: Option[] = (Object.keys(LEVEL) as Level[]).map((v) => ({ value: v, label: LEVEL[v].label }));
const STATUSES: Option[] = [{ value: 'OPEN', label: 'Đang theo dõi' }, { value: 'CLOSED', label: 'Đã đóng' }];

const COLUMNS: Column<Risk>[] = [
  { id: 'title', header: 'Rủi ro', cell: (r) => <span className={r.status === 'CLOSED' ? 'text-muted line-through' : 'font-medium text-navy'} title={r.impact}>{r.title}</span> },
  { id: 'level', header: 'Mức', filter: true, kind: 'status', cell: (r) => <Badge tone={r.status === 'CLOSED' ? 'neutral' : LEVEL[r.level].tone}>{r.status === 'CLOSED' ? 'Đã đóng' : LEVEL[r.level].label}</Badge> },
  { id: 'owner', header: 'Chủ', filter: true, cell: (r) => <SeatName code={r.ownerPosition} />, value: (r) => r.ownerPosition },
  { id: 'measure', header: 'Biện pháp', cell: (r) => <span className="flex flex-wrap items-center gap-1.5">{r.measure}{r.measureConfirmedAt && <Badge tone="success">Đã xác nhận</Badge>}</span> },
  { id: 'signal', header: 'Số liệu theo dõi', cell: (r) => (r.live ? <span><span className="text-muted">{r.live.label}:</span> {r.live.note}</span> : r.signal) },
];

/** DH-04 / mock-up «Rủi ro»: the register loaded from the project plan, kept by PMO-01. */
export function RisksScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const [reg, setReg] = useState<Register>();
  const rows = reg?.risks;
  const [seats, setSeats] = useState<Option[]>([]);
  const [open, setOpen] = useState<Risk | 'new' | null>(null);
  const load = useCallback(() => {
    if (project.code) api<Register>(`/api/risks?project=${project.code}`).then(setReg, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  useEffect(() => { if (canEdit) void api<{ code: string; title: string }[]>('/api/positions/options').then((p) => setSeats(p.map((s) => ({ value: s.code, label: s.title, hint: s.code })))); }, [canEdit]);
  const live = (rows ?? []).filter((r) => r.status === 'OPEN');
  const adopt = async (s: Signal) => {
    try {
      await api('/api/risks', { method: 'POST', body: { projectCode: project.code, title: s.title, level: s.level, indicator: s.key, impact: s.note } });
      toast.success('Đã thêm vào sổ rủi ro');
      load();
    } catch (e) { toast.error((e as Error).message); }
  };
  const confirmMeasure = async (r: Risk) => {
    try { await api(`/api/risks/${r.id}/confirm`, { method: 'POST' }); toast.success('Đã xác nhận biện pháp'); load(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Rủi ro" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Rủi ro cao" value={String(live.filter((r) => r.level === 'HIGH').length)} icon={ShieldAlert} tone="danger" />
            <StatCard label="Đang theo dõi" value={String(live.length)} hint={`${live.filter((r) => r.level === 'MEDIUM').length} trung bình`} icon={TriangleAlert} tone="warning" />
            <StatCard label="Đã đóng" value={String(rows.length - live.length)} icon={CircleCheck} tone="success" />
          </div>
          {canEdit && reg!.suggestions.length > 0 && (
            <div className="mb-4 flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
              {reg!.suggestions.map((s) => (
                <div key={s.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2"><Activity className="size-4 text-warning" /><Badge tone={LEVEL[s.level].tone}>{LEVEL[s.level].label}</Badge>{s.label}: {s.note}</span>
                  <Button size="sm" onClick={() => adopt(s)}><Plus />Thêm vào sổ</Button>
                </div>
              ))}
            </div>
          )}
          {/* short list: the register runs to a few dozen rows */}
          <DataTable
            columns={[...COLUMNS, { id: 'actions', header: '', kind: 'actions', cell: (r: Risk) => (
              <RowActions onEdit={canEdit ? () => setOpen(r) : undefined} onDelete={canEdit ? () => api(`/api/risks/${r.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={`Xoá rủi ro «${r.title}»?`} onDeleted={load}>
                {r.status === 'OPEN' && r.measure && !r.measureConfirmedAt && <RowAction label="Xác nhận biện pháp" icon={<BadgeCheck />} onClick={() => confirmMeasure(r)} />}
              </RowActions>
            ) } satisfies Column<Risk>]}
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={canEdit ? setOpen : undefined}
            actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm rủi ro</Button>}
            emptyText="Chưa có rủi ro nào"
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && project.code && <RiskForm project={project.code} row={open === 'new' ? null : open} seats={seats} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

const INDICATORS: Option[] = [
  { value: '', label: 'Không, đặt mức bằng tay' },
  { value: 'milestone_slip', label: 'Mốc trễ so với kế hoạch cơ sở' },
  { value: 'legal_overdue', label: 'Bước pháp lý quá hạn' },
  { value: 'tasks_overdue', label: 'Việc kế hoạch quá hạn' },
  { value: 'ncr_open', label: 'Phiếu không phù hợp đang mở' },
  { value: 'bond_expiring', label: 'Bảo lãnh, bảo hiểm sắp hết hạn' },
];

function RiskForm({ project, row, seats, onDone }: { project: string; row: Risk | null; seats: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ title: row?.title ?? '', impact: row?.impact ?? '', level: row?.level ?? 'MEDIUM', ownerPosition: row?.ownerPosition ?? '', measure: row?.measure ?? '', signal: row?.signal ?? '', status: row?.status ?? 'OPEN', indicator: row?.indicator ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, ownerPosition: f.ownerPosition || null, indicator: f.indicator || null };
  return (
    <RecordSheet
      title={row ? 'Sửa rủi ro' : 'Thêm rủi ro'}
      canSave={!!f.title.trim()}
      onSave={() => (row ? api(`/api/risks/${row.id}`, { method: 'PATCH', body }) : api('/api/risks', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved={row ? 'Đã lưu rủi ro' : 'Đã thêm rủi ro'}
      onDone={onDone}
    >
      <Field label="Rủi ro" htmlFor="title"><Input id="title" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus={!row} /></Field>
      <Field label="Tác động" htmlFor="impact"><Textarea id="impact" rows={2} value={f.impact} onChange={(e) => set('impact', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Mức" htmlFor="level"><Select id="level" value={f.level} options={LEVELS} onChange={(v) => set('level', v as Level)} /></Field>
        <Field label="Chủ" htmlFor="owner"><Select id="owner" value={f.ownerPosition || undefined} options={seats} onChange={(v) => set('ownerPosition', v)} placeholder="Chọn vị trí" /></Field>
        <Field label="Trạng thái" htmlFor="status"><Select id="status" value={f.status} options={STATUSES} onChange={(v) => set('status', v as Risk['status'])} /></Field>
      </div>
      <Field label="Biện pháp" htmlFor="measure"><Textarea id="measure" rows={3} value={f.measure} onChange={(e) => set('measure', e.target.value)} /></Field>
      <Field label="Mức tự cập nhật theo" htmlFor="indicator"><Select id="indicator" value={f.indicator} options={INDICATORS} onChange={(v) => set('indicator', v)} /></Field>
      <Field label="Tín hiệu theo dõi" htmlFor="signal"><Input id="signal" value={f.signal} onChange={(e) => set('signal', e.target.value)} /></Field>
    </RecordSheet>
  );
}
