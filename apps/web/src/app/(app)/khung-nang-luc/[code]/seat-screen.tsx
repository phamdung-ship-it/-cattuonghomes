'use client';

import { api, Button, confirm, DataTable, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { JD_PARTS, LEVEL_OPTIONS, type Framework, type Jd, type Seat } from '@/lib/competency';

async function send(path: string, method: string, body: object | undefined, ok: string) {
  try {
    await api(path, { method, body });
    toast.success(ok);
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

const LEVEL_OR_NONE = [{ value: '0', label: 'Không yêu cầu' }, ...LEVEL_OPTIONS];
type Specialist = Seat['specialist'][number];

/** One seat: its job description (Đề án §6), the levels it needs and its specialist competencies (Phụ lục A §5–6). */
export function SeatScreen({ code }: { code: string }) {
  const { data, reload } = useData<Framework>('/api/competency/framework');
  const [editing, setEditing] = useState<Specialist | 'new' | null>(null);
  const seat = data?.positions.find((p) => p.code === code);
  if (!data) return <><PageHeader title="Khung năng lực" /><Skeleton className="h-96" /></>;
  if (!seat) return <PageHeader title="Không tìm thấy vị trí" />;
  const base = `/api/competency/framework/${code}`;
  const sharedCols: Column<Framework['shared'][number]>[] = [
    { id: 'name', header: 'Năng lực', cell: (c) => <div><div className="font-medium text-navy">{c.code} {c.name}</div><div className="text-xs text-muted">{c.definition}</div></div> },
    { id: 'level', header: 'Mức yêu cầu', cell: (c) => (data.canEdit
      ? <Select className="w-44" value={String(seat.levels[c.id] ?? 0)} options={LEVEL_OR_NONE} onChange={async (v) => { if (await send(`${base}/levels`, 'PUT', { rows: [{ competencyId: c.id, level: Number(v) }] }, 'Đã lưu mức yêu cầu')) reload(); }} />
      : LEVEL_OR_NONE[seat.levels[c.id] ?? 0]!.label) },
  ];
  const proCols: Column<Specialist>[] = [
    { id: 'name', header: 'Năng lực chuyên môn', cell: (s) => <div><div className="font-medium text-navy">{s.name}</div><div className="text-xs text-muted">{s.evidence}</div></div> },
    { id: 'level', header: 'Mức yêu cầu', value: (s) => LEVEL_OR_NONE[s.level]!.label },
    ...(data.canEdit ? [{ id: 'row', header: '', kind: 'actions' as const, cell: (s: Specialist) => <div className="flex gap-1"><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(s)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if ((await confirm(`Xoá năng lực «${s.name}»?`, { danger: true, confirmLabel: 'Xoá' })) && (await send(`/api/competency/framework/specialist/${s.id}`, 'DELETE', undefined, 'Đã xoá'))) reload(); }} /></div> }] : []),
  ];
  return (
    <>
      <PageHeader title={seat.title} description={seat.code} actions={<div className="flex gap-2">{data.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm năng lực chuyên môn</Button>}</div>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <JdCard key={JSON.stringify(seat.jd)} jd={seat.jd} canEdit={data.canEdit} onSave={async (jd) => { if (await send(`${base}/jd`, 'PUT', jd, 'Đã lưu mô tả công việc')) reload(); }} />
        <div className="flex flex-col gap-4">
          {/* short list: the competencies of one seat. */}
          <DataTable columns={proCols} rows={seat.specialist.filter((s) => s.level > 0)} rowKey={(s) => s.id} onRowClick={data.canEdit ? (s) => setEditing(s) : undefined} emptyText="Chưa có năng lực chuyên môn" />
          <DataTable columns={sharedCols} rows={data.shared} rowKey={(c) => c.id} />
        </div>
      </div>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <SpecialistForm row={editing === 'new' ? undefined : editing} path={editing === 'new' ? `${base}/specialist` : `/api/competency/framework/specialist/${editing.id}`} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function JdCard({ jd, canEdit, onSave }: { jd: Jd; canEdit: boolean; onSave: (jd: Required<Jd>) => void }) {
  const [f, setF] = useState<Required<Jd>>({ purpose: jd.purpose ?? '', duties: jd.duties ?? '', kpis: jd.kpis ?? '', requirements: jd.requirements ?? '', aiTools: jd.aiTools ?? '' });
  const [edit, setEdit] = useState(false);
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Mô tả công việc</h3>
        {canEdit && (edit ? <Button size="sm" variant="primary" onClick={() => { onSave(f); setEdit(false); }}><Save />Lưu</Button> : <Button size="sm" onClick={() => setEdit(true)}><Pencil />Sửa</Button>)}
      </div>
      <div className="flex flex-col gap-3">
        {JD_PARTS.map(([k, label]) => (edit
          ? <Field key={k} label={label} htmlFor={k}><Textarea id={k} rows={k === 'duties' ? 6 : 3} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} /></Field>
          : <div key={k}><div className="text-xs font-medium text-muted">{label}</div><div className="whitespace-pre-line text-sm">{f[k] || '–'}</div></div>))}
      </div>
    </section>
  );
}

function SpecialistForm({ row, path, onDone }: { row?: Specialist; path: string; onDone: () => void }) {
  const [f, setF] = useState({ name: row?.name ?? '', level: String(row?.level || 3), evidence: row?.evidence ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (await send(path, row ? 'PUT' : 'POST', { ...f, level: Number(f.level) }, 'Đã lưu năng lực')) onDone(); setBusy(false); };
  return (
    <DialogContent title={row ? row.name : 'Năng lực chuyên môn mới'} footer={<Button variant="primary" disabled={busy || f.name.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Năng lực" htmlFor="sn"><Input id="sn" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} /></Field>
        <Field label="Mức yêu cầu" htmlFor="sl"><Select id="sl" value={f.level} options={LEVEL_OPTIONS} onChange={(v) => setF((x) => ({ ...x, level: v }))} /></Field>
        <Field label="Bằng chứng, tiêu chí đạt" htmlFor="se"><Textarea id="se" rows={3} value={f.evidence} onChange={(e) => setF((x) => ({ ...x, evidence: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}
