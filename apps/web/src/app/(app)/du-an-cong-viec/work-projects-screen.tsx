'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Textarea, toast, useData, type Column } from '@home/ui';
import { Pause, Pencil, Play, Plus } from 'lucide-react';
import { useState } from 'react';

interface WorkProject { code: string; name: string; department: string; description: string; active: boolean; createdBy: string; items: number; canEdit: boolean }

/** L54 «Dự án công việc»: internal projects the Khối runs, chosen as «Nguồn việc» when handing down work. */
export function WorkProjectsScreen() {
  const { data, reload, loading } = useData<WorkProject[]>('/api/work-projects?all=1');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<WorkProject | 'new' | null>(null);
  const toggle = (p: WorkProject) => api(`/api/work-projects/${p.code}`, { method: 'PATCH', body: { name: p.name, active: !p.active } })
    .then(() => { toast.success(p.active ? `Đã ngừng ${p.name}` : `Đã mở lại ${p.name}`); reload(); }, (e: Error) => toast.error(e.message));
  const rows = (data ?? []).filter((p) => !q || `${p.code} ${p.name} ${p.department}`.toLowerCase().includes(q.toLowerCase()));
  const columns: Column<WorkProject>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (p) => p.code },
    { id: 'name', header: 'Tên dự án', cell: (p) => <span className="flex flex-col"><span>{p.name}</span>{p.description && <span className="text-xs text-muted">{p.description}</span>}</span> },
    { id: 'department', header: 'Phòng chủ trì', value: (p) => p.department || null },
    { id: 'items', header: 'Việc đã giao', kind: 'number', value: (p) => p.items },
    { id: 'createdBy', header: 'Người khai báo', value: (p) => p.createdBy },
    { id: 'active', header: 'Trạng thái', kind: 'status', value: (p) => (p.active ? 'Đang chạy' : 'Đã ngừng'), cell: (p) => <Badge tone={p.active ? 'success' : 'neutral'}>{p.active ? 'Đang chạy' : 'Đã ngừng'}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (p) => (
        <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <RowAction label="Sửa" icon={<Pencil />} blocked={p.canEdit ? undefined : 'Chỉ người khai báo được sửa'} onClick={() => setEditing(p)} />
          <RowAction label={p.active ? 'Ngừng' : 'Mở lại'} icon={p.active ? <Pause /> : <Play />} blocked={p.canEdit ? undefined : 'Chỉ người khai báo được ngừng'} onClick={() => toggle(p)} />
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Dự án công việc" actions={<Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Khai báo dự án</Button>} />
      {/* short list: a handful of internal projects a year. */}
      <DataTable columns={columns} rows={rows} rowKey={(p) => p.code} loading={loading} search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tên, phòng…' }}
        onRowClick={(p) => p.canEdit && setEditing(p)} emptyText={q ? 'Không có dự án khớp' : 'Chưa có dự án công việc nào'} />
      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <Form project={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function Form({ project, onDone }: { project: WorkProject | null; onDone: () => void }) {
  const { data: departments } = useData<{ code: string; name: string }[]>('/api/departments/options');
  const [f, setF] = useState({ name: project?.name ?? '', department: project?.department ?? '', description: project?.description ?? '' });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api(project ? `/api/work-projects/${project.code}` : '/api/work-projects', { method: project ? 'PATCH' : 'POST', body: f })
      .then(() => { toast.success(project ? 'Đã lưu dự án' : 'Đã khai báo dự án; chọn được ở «Nguồn việc» khi giao việc'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <SheetContent title={project ? `Sửa ${project.code}` : 'Khai báo dự án công việc'} footer={<Button variant="primary" loading={busy} disabled={f.name.trim().length < 3} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4">
        <Field label="Tên dự án" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ví dụ: Triển khai ERP Khối Home" /></Field>
        <Field label="Phòng chủ trì" htmlFor="department"><Select id="department" value={f.department || undefined} options={(departments ?? []).map((d) => ({ value: d.name, label: d.name }))} onChange={(v) => setF({ ...f, department: v })} placeholder="Chọn phòng" /></Field>
        <Field label="Mục tiêu, phạm vi" htmlFor="description"><Textarea id="description" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
    </SheetContent>
  );
}
