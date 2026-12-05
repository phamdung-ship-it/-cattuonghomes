'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Badge, Button, Checkbox, DataTable, EMPTY, Field, formatDate, Input, PageHeader, RecordSheet, SearchSelect, Select, Sheet, toast, useList, type Column, type Option, withRowActions, DatePicker, RowAction, confirm } from '@home/ui';
import { ArrowLeft, Grid3x3, Plus, ShieldCheck, UserMinus, Pencil } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { loadPeople, loadSeats, personLabel, seatOptions, useSeatTitles } from '@/lib/people';

type ApprovalRole = 'APPROVE' | 'CHECK_ONLY' | 'NEVER';

interface Position {
  code: string;
  title: string;
  department: string;
  departmentName: string;
  level: string;
  reportsTo: string | null;
  permissions: string[];
  approvalRole: ApprovalRole;
  active: boolean;
  holders: { id: string; fullName: string; employeeCode: string | null }[];
}

interface Holder {
  id: string;
  startsOn: string;
  endsOn: string | null;
  projectCode: string | null;
  lotCode: string | null;
  user: { id: string; fullName: string; employeeCode: string | null; status: string };
}

const ROLE_OPTIONS: Option[] = [
  { value: 'APPROVE', label: 'Duyệt khi tới bước của mình' },
  { value: 'CHECK_ONLY', label: 'Chỉ kiểm soát, không duyệt' },
  { value: 'NEVER', label: 'Chỉ xem, không duyệt' },
];
const ROLE_SHORT: Record<ApprovalRole, string> = { APPROVE: 'Duyệt', CHECK_ONLY: 'Kiểm soát', NEVER: 'Chỉ xem' };
const LEVEL_LABEL: Record<string, string> = { L1: 'L1 – Giám đốc Khối', L2: 'L2 – Trưởng phòng, Ban', L3: 'L3 – Nhân viên', L4: 'L4' };
const LEVEL_OPTIONS: Option[] = Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }));

const columns = (seats: (codes: (string | null)[]) => string): Column<Position>[] => [
  { id: 'code', header: 'Mã vị trí', kind: 'code', sortable: true, value: (p) => p.code },
  { id: 'title', header: 'Vị trí', sortable: true, value: (p) => p.title },
  { id: 'department', header: 'Phòng ban', sortable: true, value: (p) => p.departmentName },
  { id: 'level', header: 'Cấp', value: (p) => LEVEL_LABEL[p.level] ?? p.level },
  { id: 'reportsTo', header: 'Báo cáo cho', value: (p) => seats([p.reportsTo]) || null },
  { id: 'holders', header: 'Người giữ', value: (p) => p.holders.map(personLabel).join(', ') || EMPTY },
  { id: 'permissions', header: 'Số quyền', kind: 'number', value: (p) => p.permissions.length },
  { id: 'approvalRole', header: 'Khi duyệt', kind: 'status', cell: (p) => <Badge tone={p.approvalRole === 'APPROVE' ? 'success' : p.approvalRole === 'CHECK_ONLY' ? 'info' : undefined}>{ROLE_SHORT[p.approvalRole]}</Badge> },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (p) => <ActiveBadge active={p.active} /> },
];

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

function holderState(h: Holder) {
  const t = today();
  if (day(h.startsOn) > t) return <Badge tone="info">Sắp nhận</Badge>;
  if (h.endsOn && day(h.endsOn) < t) return <Badge>Đã thôi</Badge>;
  return <Badge tone="success">Đang giữ</Badge>;
}

const HOLDER_COLUMNS: Column<Holder>[] = [
  { id: 'user', header: 'Người giữ', value: (h) => personLabel(h.user) },
  { id: 'startsOn', header: 'Từ ngày', kind: 'date', value: (h) => h.startsOn },
  { id: 'endsOn', header: 'Đến ngày', kind: 'date', value: (h) => h.endsOn },
  { id: 'scope', header: 'Phạm vi', kind: 'code', value: (h) => (h.projectCode ? `Dự án ${h.projectCode}${h.lotCode ? ` · ${h.lotCode}` : ''}` : 'Mọi dự án') },
  { id: 'state', header: 'Trạng thái', kind: 'status', cell: holderState },
];

export function PositionsScreen({ canEdit }: { canEdit: boolean }) {
  const params = useSearchParams();
  const dept = params.get('department');
  const list = useList<Position>('/api/positions', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'], ...(dept ? { department: [dept] } : {}) });
  const titles = useSeatTitles();
  const [open, setOpen] = useState<Position | 'new' | null>(null);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => {
    void api<{ code: string; name: string }[]>('/api/departments/options').then((d) => setDepartments(d.map((x) => ({ value: x.code, label: x.name }))), () => undefined);
  }, []);
  useEffect(() => { void loadSeats().then((s) => setSeats(seatOptions(s)), () => undefined); }, [list.data]);
  // «?seat=» opens one seat straight away, as linked from the assignment matrix.
  const seatParam = params.get('seat');
  useEffect(() => {
    if (seatParam) void api<{ items: Position[] }>(`/api/positions?q=${encodeURIComponent(seatParam)}&size=20`).then((p) => { const hit = p.items.find((x) => x.code === seatParam); if (hit) setOpen(hit); }, () => undefined);
  }, [seatParam]);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Vị trí & người giữ" />
      <DataTable
        columns={withRowActions(columns(titles), canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/positions/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá vị trí ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(p) => p.code}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, tên vị trí…' }}
        filters={[
          { id: 'department', label: 'Phòng ban', options: departments, ...list.filter('department') },
          { id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm vị trí</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có vị trí nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open && <PositionSheet row={open === 'new' ? null : open} canEdit={canEdit} departments={departments} seats={seats} onDone={close} />}
      </Sheet>
    </>
  );
}

function PositionSheet({ row, canEdit, departments, seats, onDone }: {
  row: Position | null;
  canEdit: boolean;
  departments: Option[];
  seats: Option[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    code: '', title: row?.title ?? '', department: row?.department ?? '', level: row?.level ?? 'L3', reportsTo: row?.reportsTo ?? '',
    approvalRole: row?.approvalRole ?? ('APPROVE' as ApprovalRole), active: row?.active ?? true,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [holders, setHolders] = useState<Holder[]>();
  const [editing, setEditing] = useState<Holder | 'new' | null>(null);
  const loadHolders = () => row && api<Holder[]>(`/api/positions/${row.code}/holders`).then(setHolders, (e: Error) => toast.error(e.message));
  // Someone who left or moved stops holding the seat, and its approvals, from today; the history stays.
  const endHolding = async (h: Holder) => {
    if (!(await confirm(`${personLabel(h.user)} thôi giữ vị trí từ hôm nay?`, { confirmLabel: 'Kết thúc' }))) return;
    try {
      await api(`/api/position-holders/${h.id}`, { method: 'PATCH', body: { startsOn: day(h.startsOn), endsOn: today() } });
      toast.success('Đã kết thúc');
      void loadHolders();
    } catch (e) { toast.error((e as Error).message); }
  };
  useEffect(() => { void loadHolders(); }, [row?.code]);

  if (row && editing) {
    return <HolderForm positionCode={row.code} row={editing === 'new' ? null : editing} onBack={() => setEditing(null)} onDone={() => { setEditing(null); void loadHolders(); }} />;
  }
  const { code, ...fields } = form;
  const body = { ...fields, reportsTo: fields.reportsTo || null };

  return (
    <RecordSheet
      title={row ? `${row.code} · ${row.title}` : 'Thêm vị trí'}
      description={row?.departmentName}
      size="lg"
      readOnly={!canEdit}
      canSave={!!form.title.trim() && !!form.department && (!!row || !!code.trim())}
      onSave={async () => {
        if (!row) return api('/api/positions', { method: 'POST', body: { code, ...body } });
        // IC-04: a rights change waits for the Khối director; the other fields are saved at once.
        const saved = await api<{ accessChange?: { status: string } }>(`/api/positions/${row.code}`, { method: 'PATCH', body });
        if (saved.accessChange?.status === 'PENDING') toast.success('Thay đổi quyền đã gửi Giám đốc Khối duyệt');
      }}
      saved={row ? 'Đã lưu vị trí' : 'Đã thêm vị trí'}
      onDelete={row ? () => api(`/api/positions/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá vị trí ${row.code}? Vị trí đã có người giữ hoặc hồ sơ duyệt thì chỉ chuyển được sang «Ngưng dùng».` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!row && <Field label="Mã vị trí" htmlFor="code"><Input id="code" autoFocus value={code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="VD: HOME-PMO-08" /></Field>}
        <Field label="Tên vị trí" htmlFor="title"><Input id="title" value={form.title} disabled={!canEdit} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Phòng ban" htmlFor="department"><Select id="department" value={form.department} options={departments} onChange={(v) => set('department', v)} /></Field>
        <Field label="Cấp" htmlFor="level"><Select id="level" value={form.level} options={LEVEL_OPTIONS} onChange={(v) => set('level', v)} /></Field>
        <Field label="Báo cáo cho" htmlFor="reportsTo">
          <Select id="reportsTo" value={form.reportsTo} options={[{ value: '', label: 'Không có' }, ...seats.filter((s) => s.value !== row?.code)]} onChange={(v) => set('reportsTo', v)} />
        </Field>
        <Field label="Khi tới bước duyệt" htmlFor="approvalRole"><Select id="approvalRole" value={form.approvalRole} options={ROLE_OPTIONS} onChange={(v) => set('approvalRole', v as ApprovalRole)} /></Field>
      </div>
      {row && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <span className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary"><ShieldCheck className="size-4.5" /></span>
            <span className="flex flex-col"><span className="font-semibold text-navy">{row.permissions.length} quyền</span><span className="text-sm text-muted">Cấp, bỏ quyền trên ma trận phân quyền</span></span>
          </span>
          <Button size="sm" onClick={() => router.push(`/ma-tran-phan-quyen?vi-tri=${row.code}`)}><Grid3x3 />Mở ma trận</Button>
        </div>
      )}
      <Checkbox checked={form.active} disabled={!canEdit} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>
      {row && (
        // short list: a seat has a handful of holders over its life.
        <DataTable
          columns={canEdit ? [...HOLDER_COLUMNS, { id: 'act', header: '', kind: 'actions', cell: (h) => (
            <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              {(!h.endsOn || day(h.endsOn) >= today()) && <RowAction label="Kết thúc từ hôm nay" icon={<UserMinus />} onClick={() => endHolding(h)} />}
              <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(h)} />
            </span>
          ) }] : HOLDER_COLUMNS}
          rows={holders}
          rowKey={(h) => h.id}
          loading={!holders}
          onRowClick={canEdit ? setEditing : undefined}
          actions={canEdit && <Button size="sm" onClick={() => setEditing('new')}><Plus />Thêm người giữ</Button>}
          emptyText="Vị trí chưa có người giữ"
        />
      )}
    </RecordSheet>
  );
}

export function HolderForm({ positionCode, row, project, onBack, onDone }: { positionCode: string; row: Holder | null; project?: string; onBack: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ userId: row?.user.id ?? '', userLabel: row ? personLabel(row.user) : '', startsOn: day(row?.startsOn ?? null) || today(), endsOn: day(row?.endsOn ?? null), projectCode: row?.projectCode ?? project ?? '', lotCode: row?.lotCode ?? '' });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [projects, setProjects] = useState<Option[]>([]);
  const [lots, setLots] = useState<Option[]>([]);
  useEffect(() => {
    void api<{ code: string; name: string; displayName: string | null }[]>('/api/schedule/projects').then((ps) => setProjects([{ value: '', label: 'Mọi dự án' }, ...ps.map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]), () => setProjects([]));
  }, []);
  useEffect(() => {
    if (!form.projectCode) return setLots([]);
    void api<{ lots: { code: string; name: string }[] }>(`/api/schedule/${form.projectCode}/board`).then((b) => setLots([{ value: '', label: 'Mọi gói' }, ...b.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))]), () => setLots([]));
  }, [form.projectCode]);
  const dates = { startsOn: form.startsOn, endsOn: form.endsOn || null };
  return (
    <RecordSheet
      title={row ? row.user.fullName : 'Thêm người giữ'}
      description={positionCode}
      canSave={!!form.userId && !!form.startsOn}
      onSave={() => (row
        ? api(`/api/position-holders/${row.id}`, { method: 'PATCH', body: dates })
        : api(`/api/positions/${positionCode}/holders`, { method: 'POST', body: { userId: form.userId, ...dates, projectCode: form.projectCode || null, lotCode: form.lotCode || null } }))}
      saved={row ? 'Đã lưu' : 'Đã thêm người giữ'}
      onDelete={row ? () => api(`/api/position-holders/${row.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion="Chỉ xoá khi nhập nhầm. Người đã thôi giữ vị trí thì nhập «Đến ngày» để giữ lịch sử. Vẫn xoá?"
      actions={<Button onClick={onBack}><ArrowLeft />Quay lại</Button>}
      onDone={onDone}
    >
      <Field label="Người giữ" htmlFor="user">
        <SearchSelect id="user" value={form.userId} label={form.userLabel} load={loadPeople} disabled={!!row} onChange={(v, o) => setForm((f) => ({ ...f, userId: v ?? '', userLabel: o?.label ?? '' }))} />
      </Field>
      {row ? (
        <Field label="Phạm vi" htmlFor="scope"><Input id="scope" disabled value={row.projectCode ? `Dự án ${row.projectCode}${row.lotCode ? ` · gói ${row.lotCode}` : ''}` : 'Mọi dự án'} /></Field>
      ) : (
        <>
          <Field label="Dự án" htmlFor="project"><Select id="project" value={form.projectCode} options={projects} onChange={(v) => setForm((f) => ({ ...f, projectCode: v, lotCode: '' }))} /></Field>
          {form.projectCode && <Field label="Gói" htmlFor="lot"><Select id="lot" value={form.lotCode} options={lots} onChange={(v) => set('lotCode', v)} /></Field>}
        </>
      )}
      <Field label="Từ ngày" htmlFor="startsOn"><DatePicker id="startsOn" value={form.startsOn} onChange={(v) => set('startsOn', v)} /></Field>
      <Field label="Đến ngày" htmlFor="endsOn"><DatePicker id="endsOn" value={form.endsOn} clearable onChange={(v) => set('endsOn', v)} /></Field>
    </RecordSheet>
  );
}
