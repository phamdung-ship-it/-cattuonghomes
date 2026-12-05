'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, Input, MultiSelect, RecordSheet, SearchSelect, Select, Sheet, Skeleton, StatCard, Tabs, toast, withRowActions, type Column, type Tone } from '@home/ui';
import { Check, Download, FolderOpen, FolderX, ListChecks, Plus, TimerOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadPeople } from '@/lib/people';
import { useProject, vnDate } from '@/lib/schedule';

interface Assignment {
  id: string; scope: string; codes: string[]; names: string[]; assignee: string; userId: string | null; helpers: string; dueOn: string;
  folders: number; filled: number; files: number; state: 'done' | 'late' | 'open'; canDone: boolean;
}
interface Missing { id: string; path: string; code: string; owner: string | null; dueOn: string | null; container: boolean }
interface Data { today: string; canEdit: boolean; items: Assignment[]; missing: Missing[]; unassigned: number }

const STATE: Record<Assignment['state'], { label: string; tone: Tone }> = { done: { label: 'Đã xong', tone: 'success' }, late: { label: 'Quá hạn', tone: 'danger' }, open: { label: 'Đang làm', tone: 'info' } };
// The fixed sub-folders every lot and consultancy contract gets (Phương án 3 Phần 1).
const SUB_FOLDERS = ['Pháp lý nội bộ', 'Dự toán', 'Hồ sơ yêu cầu', 'Hồ sơ đề xuất', 'Hợp đồng và phụ lục', 'Quản lý chất lượng', 'Thanh quyết toán', 'Chi thanh toán', 'Bản vẽ hoàn công', 'Hồ sơ năng lực', 'Sản phẩm, nghiệm thu'].map((v) => ({ value: v, label: v }));
type View = 'assignments' | 'missing';

/** Phương án 3 Phần 5 and step 4: who files which part of a project's records by when, and the folders still empty. */
export function FilingTab() {
  const project = useProject();
  const [data, setData] = useState<Data>();
  const [view, setView] = useState<View>('assignments');
  const [open, setOpen] = useState<Assignment | 'new' | null>(null);
  const load = useCallback(() => {
    if (project.code) api<Data>(`/api/dossier/${project.code}/assignments`).then(setData, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);

  async function done(a: Assignment) {
    try {
      await api(`/api/dossier/${project.code}/assignments/${a.id}/done`, { method: 'POST' });
      toast.success('Đã đánh dấu xong');
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const columns: Column<Assignment>[] = [
    { id: 'scope', header: 'Nội dung', cell: (a) => <span className="font-medium text-navy">{a.scope}</span> },
    { id: 'who', header: 'Người thực hiện', value: (a) => (a.helpers ? `${a.assignee} (chính), ${a.helpers} phối hợp` : a.assignee) },
    { id: 'due', header: 'Hạn', kind: 'date', value: (a) => vnDate(a.dueOn) },
    { id: 'filled', header: 'Thư mục đã có tệp', kind: 'number', value: (a) => `${a.filled}/${a.folders}` },
    { id: 'files', header: 'Số tệp', kind: 'number', value: (a) => String(a.files) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={STATE[a.state].tone}>{STATE[a.state].label}</Badge> },
    { id: 'done', header: '', kind: 'actions', cell: (a) => (a.canDone ? <Button size="sm" onClick={(e) => { e.stopPropagation(); void done(a); }}><Check />Xong</Button> : null) },
  ];
  const missingColumns: Column<Missing>[] = [
    { id: 'path', header: 'Thư mục', value: (m) => m.path },
    { id: 'what', header: 'Còn thiếu', value: (m) => (m.container ? 'Chưa có thư mục gói, hợp đồng hoặc thửa' : 'Chưa có tệp') },
    { id: 'owner', header: 'Người nộp', cell: (m) => (m.owner ? m.owner : <Badge tone="warning">Chưa phân công</Badge>) },
    { id: 'due', header: 'Hạn', kind: 'date', value: (m) => (m.dueOn ? vnDate(m.dueOn) : null) },
  ];
  const items = data?.items ?? [];
  const missing = data?.missing ?? [];
  const owners = useMemo(() => [...new Set(missing.flatMap((m) => (m.owner ? [m.owner] : [])))], [missing]);
  return (
    <>
      <div className="mb-4 w-72"><Select value={project.code ?? ''} options={project.options} onChange={project.select} placeholder="Chọn dự án…" /></div>
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Việc phân công" value={String(items.length)} hint={`${items.filter((a) => a.state === 'done').length} đã xong`} icon={ListChecks} tone="info" onClick={() => setView('assignments')} active={view === 'assignments'} />
            <StatCard label="Quá hạn" value={String(items.filter((a) => a.state === 'late').length)} icon={TimerOff} tone={items.some((a) => a.state === 'late') ? 'danger' : 'success'} onClick={() => setView('assignments')} />
            <StatCard label="Thư mục còn trống" value={String(missing.length)} hint={`${owners.length} người phụ trách`} icon={FolderX} tone="warning" onClick={() => setView('missing')} active={view === 'missing'} />
            <StatCard label="Chưa phân công" value={String(data.unassigned)} hint="Thư mục chưa ai nhận" icon={FolderOpen} tone={data.unassigned ? 'warning' : 'success'} onClick={() => setView('missing')} />
          </div>
          <Tabs tabs={[{ value: 'assignments', label: 'Phân công' }, { value: 'missing', label: 'Hồ sơ còn thiếu' }]} value={view} onChange={setView} />
          <div className="mt-4">
            {view === 'assignments' ? (
              // short list: a dozen rows per project
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (a) => api(`/api/dossier/${project.code}/assignments/${a.id}`, { method: 'DELETE' }), deleteQuestion: (a) => `Xoá việc «${a.scope}»?`, onDeleted: load })}
                rows={items}
                rowKey={(a) => a.id}
                onRowClick={data.canEdit ? setOpen : undefined}
                actions={data.canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm việc</Button>}
                emptyText="Chưa phân công ai nộp hồ sơ"
              />
            ) : (
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={missingColumns}
                rows={missing}
                paging="local"
                rowKey={(m) => m.id}
                actions={<Button size="sm" onClick={() => downloadXlsx(`ho-so-con-thieu_${project.code}`, ['Thư mục', 'Còn thiếu', 'Người nộp', 'Hạn'], missing.map((m) => [m.path, m.container ? 'Chưa có thư mục' : 'Chưa có tệp', m.owner ?? 'Chưa phân công', m.dueOn ? vnDate(m.dueOn) : '']))}><Download />Tải danh sách</Button>}
                emptyText="Mọi thư mục đều đã có hồ sơ"
              />
            )}
          </div>
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && project.code && <AssignmentForm project={project.code} row={open === 'new' ? null : open} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function AssignmentForm({ project, row, onDone }: { project: string; row: Assignment | null; onDone: () => void }) {
  const [f, setF] = useState({ scope: row?.scope ?? '', codes: row?.codes.join(', ') ?? '', names: row?.names ?? [], assignee: row?.assignee ?? '', userId: row?.userId ?? '', userLabel: '', helpers: row?.helpers ?? '', dueOn: row?.dueOn ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const codes = f.codes.split(/[,;\s]+/).map((c) => c.trim()).filter(Boolean);
  const body = { scope: f.scope, codes, names: f.names, assignee: f.assignee, userId: f.userId || null, helpers: f.helpers, dueOn: f.dueOn };
  return (
    <RecordSheet
      title={row ? 'Sửa phân công' : 'Thêm việc nộp hồ sơ'}
      canSave={!!f.scope.trim() && !!f.assignee.trim() && !!f.dueOn && (codes.length > 0 || f.names.length > 0)}
      onSave={() => (row ? api(`/api/dossier/${project}/assignments/${row.id}`, { method: 'PATCH', body }) : api(`/api/dossier/${project}/assignments`, { method: 'POST', body }))}
      saved={row ? 'Đã lưu phân công' : 'Đã thêm việc'}
      onDone={onDone}
    >
      <Field label="Nội dung" htmlFor="scope"><Input id="scope" value={f.scope} onChange={(e) => set('scope', e.target.value)} autoFocus={!row} /></Field>
      <Field label="Mã thư mục" htmlFor="codes"><Input id="codes" value={f.codes} onChange={(e) => set('codes', e.target.value)} placeholder="01, 03, 01.3.04" /></Field>
      <Field label="Thư mục con của mọi gói thầu, hợp đồng" htmlFor="names"><MultiSelect id="names" value={f.names} options={SUB_FOLDERS} onChange={(v) => set('names', v)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Người thực hiện" htmlFor="assignee"><Input id="assignee" value={f.assignee} onChange={(e) => set('assignee', e.target.value)} /></Field>
        <Field label="Phối hợp" htmlFor="helpers"><Input id="helpers" value={f.helpers} onChange={(e) => set('helpers', e.target.value)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tài khoản nhận nhắc hạn" htmlFor="user"><SearchSelect id="user" value={f.userId} label={f.userLabel || (f.userId ? f.assignee : '')} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, userId: v ?? '', userLabel: o?.label ?? '' }))} /></Field>
        <Field label="Hạn" htmlFor="due"><DatePicker id="due" value={f.dueOn} onChange={(v) => set('dueOn', v)} /></Field>
      </div>
    </RecordSheet>
  );
}
