'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RecordSheet, RowAction, Sheet, Textarea, toast, type Column } from '@home/ui';
import { Gauge, Pencil, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { currentMonday, percent, STATE_LABEL, STATE_TONE, useProject, vnDate, type Overview, type PlanRow } from '@/lib/schedule';
import { TaskForm } from '../ke-hoach/plan-screen';

type Open = { row: PlanRow; mode: 'progress' | 'edit' } | { row: null; mode: 'edit' };

/** As their «Kế hoạch thi công»: the construction lines of the project plan, one per row; a row opens its % done or its details. */
export function ConstructionPlanScreen({ canEdit, canUpdate }: { canEdit: boolean; canUpdate: boolean }) {
  const project = useProject();
  const [overview, setOverview] = useState<Overview>();
  const [version, setVersion] = useState(0);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => { setOverview(undefined); }, [project.code]);
  useEffect(() => {
    if (!project.code) return;
    api<Overview>(`/api/schedule/${project.code}/overview`).then(setOverview, (e: Error) => toast.error(e.message));
  }, [project.code, version]);
  const rows = overview?.tasks.filter((t) => t.track === 'CONSTRUCTION' && !t.summary);
  const needle = q.trim().toLowerCase();
  const shown = rows?.filter((t) => !needle || [t.wbs, t.name, t.workName, t.packageCode, t.itemCode].some((v) => v?.toLowerCase().includes(needle)));
  const columns: Column<PlanRow>[] = [
    { id: 'code', header: 'STT', kind: 'code', value: (t) => t.wbs },
    { id: 'name', header: 'Công việc', value: (t) => t.name },
    { id: 'item', header: 'Hạng mục', optional: true, value: (t) => t.workName ?? t.packageCode ?? t.itemCode },
    // Planned dates stay put; recording progress only fills the actual start and moves the expected finish.
    { id: 'start', header: 'Bắt đầu KH', kind: 'date', value: (t) => t.planStart ?? t.startsOn },
    { id: 'end', header: 'Kết thúc KH', kind: 'date', value: (t) => t.planEnd ?? t.endsOn },
    { id: 'actual', header: 'Bắt đầu thực tế', kind: 'date', optional: true, value: (t) => t.actualStart },
    { id: 'expected', header: 'Dự kiến xong', kind: 'date', optional: true, value: (t) => (t.actualFinish ?? (t.endsOn !== (t.planEnd ?? t.endsOn) ? t.endsOn : null)) },
    { id: 'owner', header: 'Phụ trách', optional: true, hidden: true, value: (t) => t.ownerTitle },
    { id: 'pct', header: '% hoàn thành', kind: 'number', value: (t) => (t.startsOn ? `${percent(t.progress)} / ${percent(t.plannedNow)} KH` : percent(t.progress)) },
    { id: 'state', header: 'Tình trạng', kind: 'status', cell: (t) => <Badge tone={STATE_TONE[t.state]}>{STATE_LABEL[t.state]}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (t) => (
        <span className="flex justify-end gap-1">
          {canUpdate && !t.milestone && <RowAction label="Ghi % hoàn thành" icon={<Gauge />} onClick={() => setOpen({ row: t, mode: 'progress' })} />}
          {canEdit && <RowAction label="Sửa công việc" icon={<Pencil />} onClick={() => setOpen({ row: t, mode: 'edit' })} />}
        </span>
      ),
    },
  ];
  const done = () => { setOpen(null); reload(); };
  return (
    <>
      <PageHeader
        title="Kế hoạch thi công"
        description="Công việc thi công theo hạng mục: thời gian, phần trăm hoàn thành so với kế hoạch"
        actions={canEdit && project.code && <Button variant="primary" onClick={() => setOpen({ row: null, mode: 'edit' })}><Plus />Thêm công việc</Button>}
      />
      <DataTable
        columns={columns}
        rows={shown}
        rowKey={(t) => t.id}
        loading={!overview}
        onRowClick={canUpdate || canEdit ? (t) => setOpen({ row: t, mode: canUpdate && !t.milestone ? 'progress' : 'edit' }) : undefined}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm số thứ tự, công việc, hạng mục…' }}
        paging="local"
        emptyText="Kế hoạch chưa có dòng thi công nào."
        emptyAction={canEdit && <Button variant="primary" onClick={() => setOpen({ row: null, mode: 'edit' })}><Plus />Thêm công việc</Button>}
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open?.mode === 'edit' && project.code && overview && <TaskForm project={project.code} row={open.row} all={overview.tasks} onDone={done} />}
        {open?.mode === 'progress' && open.row && <ProgressForm row={open.row} canEdit={canEdit} onEdit={() => setOpen({ row: open.row, mode: 'edit' })} onDone={done} />}
      </Sheet>
    </>
  );
}

/** This week's % done for one line; the server sets actual start and finish from it and reschedules what waits on it. */
function ProgressForm({ row, canEdit, onEdit, onDone }: { row: PlanRow; canEdit: boolean; onEdit: () => void; onDone: () => void }) {
  const [pct, setPct] = useState(String(row.progress));
  const [note, setNote] = useState('');
  const n = Number(pct);
  const valid = pct.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 100;
  // The API asks for a reason once a line is more than 5 points behind plan (LATE_POINTS).
  const behind = row.plannedNow - n;
  return (
    <RecordSheet
      title={`${row.wbs} · ${row.name}`}
      description={row.workName ?? undefined}
      canSave={valid}
      onSave={() => api(`/api/progress/tasks/${row.id}`, { method: 'PUT', body: { week: currentMonday(), percent: n, note: note || undefined } })}
      saveLabel="Ghi % hoàn thành"
      saved="Đã ghi phần trăm hoàn thành"
      actions={canEdit && <Button onClick={onEdit}><Pencil />Sửa công việc</Button>}
      onDone={onDone}
    >
      <dl className="grid grid-cols-2 gap-3 rounded-md bg-surface p-3 text-sm">
        <div><dt className="text-muted">Kế hoạch</dt><dd className="text-navy">{vnDate(row.planStart ?? row.startsOn)} → {vnDate(row.planEnd ?? row.endsOn)}</dd></div>
        <div><dt className="text-muted">Thực tế</dt><dd className="text-navy">{row.actualStart ? `${vnDate(row.actualStart)} → ${row.actualFinish ? vnDate(row.actualFinish) : 'đang làm'}` : 'Chưa bắt đầu'}</dd></div>
        <div><dt className="text-muted">Đã hoàn thành</dt><dd className="text-navy">{percent(row.progress)}</dd></div>
        <div><dt className="text-muted">Kế hoạch đến hôm nay</dt><dd className="text-navy">{percent(row.plannedNow)}</dd></div>
      </dl>
      <Field label="Phần trăm hoàn thành tuần này (0–100)" htmlFor="pct">
        <Input id="pct" autoFocus inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))} />
      </Field>
      <Field label={behind > 5 ? 'Lý do chậm (bắt buộc khi chậm hơn kế hoạch)' : 'Ghi chú'} htmlFor="note">
        <Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </RecordSheet>
  );
}
