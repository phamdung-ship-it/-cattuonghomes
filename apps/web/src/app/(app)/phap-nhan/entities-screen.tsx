'use client';

import { api, Badge, fold, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, RowAction, RowActions, Sheet, Skeleton, StatCard, toast, useData, type Column, type Tone } from '@home/ui';
import { BadgeCheck, Building2, FileWarning, FolderOpen, Plus, Power, UserCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CsvButton, numbered } from '@/lib/legal-table';

interface Entity {
  code: string;
  name: string;
  taxCode: string | null;
  active: boolean;
  formLabel: string;
  status: string | null;
  statusLabel: string;
  address: string;
  charterCapital: string | null;
  legalRep: string;
  openChanges: number;
  authorities: number;
  profileState: 'NONE' | 'PENDING' | 'VERIFIED';
}
interface Overview { canEdit: boolean; canAdmin: boolean; items: Entity[] }

const STATUS_TONE: Record<string, Tone> = { ACTIVE: 'success', SUSPENDED: 'warning', DISSOLVING: 'warning', CLOSED: 'neutral' };
export const PROFILE_STATE: Record<Entity['profileState'], { label: string; tone: Tone }> = {
  NONE: { label: 'Chưa lập hồ sơ', tone: 'warning' }, PENDING: { label: 'Chờ xác minh', tone: 'info' }, VERIFIED: { label: 'Đã xác minh', tone: 'success' },
};
// One column (customer log 03/12): the stop switch wins; otherwise the registered status, and an entity without a
// profile yet still reads as running rather than blank.
const stateOf = (e: Entity): { label: string; tone: Tone } => (!e.active ? { label: 'Ngừng hoạt động', tone: 'neutral' }
  : e.status ? { label: e.statusLabel, tone: STATUS_TONE[e.status] ?? 'neutral' } : { label: 'Đang hoạt động', tone: 'success' });
type Filter = 'all' | 'verified' | 'none' | 'rep';
const FILTERS: Record<Filter, (e: Entity) => boolean> = { all: () => true, verified: (e) => e.profileState === 'VERIFIED', none: (e) => e.profileState === 'NONE', rep: (e) => !!e.legalRep };

/** Spec v3 §5 «Danh sách pháp nhân»: the register with each entity's facts today; the system admin keeps code, name and tax code. */
export function EntitiesScreen() {
  const router = useRouter();
  const { data, reload } = useData<Overview>('/api/legal-entities/overview');
  const [open, setOpen] = useState<Entity | 'new' | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const rows = useMemo(() => (data?.items ?? []).filter(FILTERS[filter]).filter((e) => !q.trim() || fold(`${e.code} ${e.name} ${e.taxCode ?? ''} ${e.legalRep}`).includes(fold(q.trim()))), [data, filter, q]);
  if (!data) return <><PageHeader title="Pháp nhân" /><Skeleton className="h-96" /></>;
  const close = () => { setOpen(null); reload(); };
  const go = (e: Entity) => router.push(`/phap-nhan/${e.code}`);
  // Pháp chế keeps the list (every company the Khối deals with, Home or not), as well as the system admin.
  const manage = data.canAdmin || data.canEdit;
  const toggle = (e: Entity) => api(`/api/legal-entities/${e.code}`, { method: 'PATCH', body: { active: !e.active } }).then(() => { toast.success(e.active ? `Đã ngừng ${e.code}` : `${e.code} hoạt động lại`); reload(); }, (err: Error) => toast.error(err.message));
  const count = (f: Filter) => String(data.items.filter(FILTERS[f]).length);
  const columns: Column<Entity>[] = numbered(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (e) => e.code },
    { id: 'name', header: 'Tên pháp nhân', cell: (e) => <div className="font-medium text-navy">{e.name}</div>, value: (e) => e.name },
    { id: 'tax', header: 'Mã số thuế', value: (e) => e.taxCode ?? '' },
    { id: 'form', header: 'Loại hình', value: (e) => e.formLabel },
    { id: 'rep', header: 'Người đại diện', optional: true, value: (e) => e.legalRep },
    { id: 'capital', header: 'Vốn điều lệ', kind: 'money', optional: true, value: (e) => (e.charterCapital ? Number(e.charterCapital) : null) },
    { id: 'address', header: 'Trụ sở', optional: true, value: (e) => e.address },
    { id: 'status', header: 'Tình trạng', kind: 'status', value: (e) => stateOf(e).label, cell: (e) => <Badge tone={stateOf(e).tone}>{stateOf(e).label}</Badge> },
    { id: 'changes', header: 'Thay đổi đang xử lý', kind: 'number', value: (e) => e.openChanges || null },
    { id: 'poa', header: 'Ủy quyền hiệu lực', kind: 'number', value: (e) => e.authorities || null },
    { id: 'profile', header: 'Hồ sơ', kind: 'status', value: (e) => PROFILE_STATE[e.profileState].label, cell: (e) => <Badge tone={PROFILE_STATE[e.profileState].tone}>{PROFILE_STATE[e.profileState].label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (e) => (
        <span className="flex justify-end" onClick={(ev) => ev.stopPropagation()}>
          <RowAction label="Mở hồ sơ" icon={<FolderOpen />} onClick={() => go(e)} />
          {manage && <RowAction label={e.active ? 'Ngừng hoạt động' : 'Hoạt động lại'} icon={<Power />} onClick={() => toggle(e)} />}
          {manage && <RowActions onEdit={() => setOpen(e)} onDelete={() => api(`/api/legal-entities/${e.code}`, { method: 'DELETE' })} deleteQuestion={`Xoá pháp nhân ${e.code}?`} onDeleted={reload} />}
        </span>
      ),
    },
  ]);
  const card = (f: typeof filter) => () => setFilter(filter === f ? 'all' : f);
  return (
    <>
      <PageHeader title="Pháp nhân" actions={data.canAdmin || data.canEdit ? <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm pháp nhân</Button> : undefined} />
      {/* CTG One SCR-P04-01: the four cards fill the row, so the power-of-attorney counts live on «Ủy quyền & người ký». */}
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tất cả pháp nhân" value={count('all')} icon={Building2} tone="neutral" onClick={card('all')} active={filter === 'all'} />
        <StatCard label="Đã có hồ sơ xác minh" value={count('verified')} icon={BadgeCheck} tone="success" onClick={card('verified')} active={filter === 'verified'} />
        <StatCard label="Chưa lập hồ sơ" value={count('none')} icon={FileWarning} tone="warning" onClick={card('none')} active={filter === 'none'} />
        <StatCard label="Có người đại diện" value={count('rep')} icon={UserCheck} tone="info" onClick={card('rep')} active={filter === 'rep'} />
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(e) => e.code}
        onRowClick={go}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tên, mã số thuế, người đại diện' }}
        paging="local"
        actions={<CsvButton name="phap-nhan" columns={columns} rows={rows} />}
        emptyText="Chưa có pháp nhân nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <EntityForm row={open === 'new' ? null : open} onDone={close} />}
      </Sheet>
    </>
  );
}

function EntityForm({ row, onDone }: { row: Pick<Entity, 'code' | 'name' | 'taxCode' | 'active'> | null; onDone: () => void }) {
  const [form, setForm] = useState({ code: row?.code ?? '', name: row?.name ?? '', taxCode: row?.taxCode ?? '', active: row?.active ?? true });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const { code, ...rest } = form;
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm pháp nhân'}
      description={row ? `Mã ${row.code}` : undefined}
      canSave={!!form.name.trim() && !!form.code.trim()}
      onSave={() => (row ? api(`/api/legal-entities/${row.code}`, { method: 'PATCH', body: rest }) : api('/api/legal-entities', { method: 'POST', body: form }))}
      saved={row ? 'Đã lưu pháp nhân' : 'Đã thêm pháp nhân'}
      onDelete={row ? () => api(`/api/legal-entities/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá pháp nhân ${row.code}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã pháp nhân" htmlFor="code"><Input id="code" value={code} onChange={(e) => set('code', e.target.value)} placeholder="VD: CT" /></Field>}
      <Field label="Tên pháp nhân" htmlFor="name"><Input id="name" value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Mã số thuế" htmlFor="taxCode"><Input id="taxCode" inputMode="numeric" value={form.taxCode} onChange={(e) => set('taxCode', e.target.value)} /></Field>
      <Checkbox checked={form.active} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>
    </RecordSheet>
  );
}
