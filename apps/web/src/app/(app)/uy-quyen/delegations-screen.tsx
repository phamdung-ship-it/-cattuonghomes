'use client';

import { api, Badge, Button, confirm, DataTable, Field, Input, MoneyInput, PageHeader, RecordSheet, SearchSelect, Select, Sheet, toast, useList, type Column, type Option, withRowActions, DateTimePicker, formatDateTime as exactTime } from '@home/ui';
import { Ban, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDateTime, loadPeople, loadSeats, personLabel, seatOptions, toLocalInput } from '@/lib/people';

interface Delegation {
  id: string;
  positionCode: string;
  position: { title: string };
  toUser: { id: string; fullName: string; employeeCode: string | null };
  startsAt: string;
  endsAt: string;
  reason: string;
  maxAmount: string | null;
  revokedAt: string | null;
}

const STATE_OPTIONS = [{ value: 'upcoming', label: 'Sắp hiệu lực' }, { value: 'running', label: 'Đang hiệu lực' }, { value: 'ended', label: 'Đã kết thúc' }];

function state(d: Delegation, now = Date.now()) {
  if (d.revokedAt) return <Badge>Đã thu hồi</Badge>;
  if (Date.parse(d.endsAt) <= now) return <Badge>Hết hạn</Badge>;
  if (Date.parse(d.startsAt) > now) return <Badge tone="info">Sắp hiệu lực</Badge>;
  return <Badge tone="success">Đang hiệu lực</Badge>;
}

const COLUMNS: Column<Delegation>[] = [
  { id: 'position', header: 'Vị trí', value: (d) => `${d.positionCode} · ${d.position.title}` },
  { id: 'toUser', header: 'Người nhận', value: (d) => personLabel(d.toUser) },
  { id: 'startsAt', header: 'Từ', kind: 'date', sortable: true, value: (d) => exactTime(d.startsAt) },
  { id: 'endsAt', header: 'Đến', kind: 'date', expires: true, sortable: true, value: (d) => (d.endsAt.startsWith('2099') || d.endsAt.startsWith('2100') ? 'Đến khi có quyết định mới' : exactTime(d.endsAt)) },
  { id: 'reason', header: 'Lý do', value: (d) => d.reason },
  { id: 'state', header: 'Trạng thái', kind: 'status', cell: (d) => state(d) },
];

export function DelegationsScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<Delegation>('/api/delegations', { id: 'startsAt', dir: 'desc' });
  const [open, setOpen] = useState<Delegation | 'new' | null>(null);
  const [positions, setPositions] = useState<Option[]>([]);
  useEffect(() => {
    void loadSeats().then((p) => setPositions(seatOptions(p)), () => undefined);
  }, []);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Ủy quyền" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, {
          onEdit: setOpen,
          onDelete: (d) => api(`/api/delegations/${d.id}`, { method: 'DELETE' }),
          deleteQuestion: () => 'Xoá ủy quyền chưa bắt đầu này?',
          deleteBlocked: (d) => (Date.parse(d.startsAt) <= Date.now() ? 'Đã bắt đầu nên không xoá được, hãy mở ra để thu hồi' : undefined),
          onDeleted: list.reload,
        })}
        rows={list.rows}
        rowKey={(d) => d.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm người nhận, mã vị trí, lý do…' }}
        filters={[
          { id: 'state', label: 'Trạng thái', options: STATE_OPTIONS, ...list.filter('state') },
          { id: 'position', label: 'Vị trí', options: positions, ...list.filter('position') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm ủy quyền</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có ủy quyền nào · khi vắng mặt, giao quyền duyệt của vị trí cho người khác trong một khoảng thời gian"
        emptyAction={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm ủy quyền</Button>}
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <DelegationForm row={open === 'new' ? null : open} positions={positions} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function DelegationForm({ row, positions, readOnly, onDone }: { row: Delegation | null; positions: Option[]; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({
    // Someone who holds one seat can only lend that one.
    positionCode: row?.positionCode ?? (positions.length === 1 ? positions[0]!.value : ''),
    toUserId: row?.toUser.id ?? '',
    toUserLabel: row ? personLabel(row.toUser) : '',
    startsAt: toLocalInput(row?.startsAt ?? new Date().toISOString()),
    endsAt: row ? toLocalInput(row.endsAt) : '',
    reason: row?.reason ?? '',
    maxAmount: row?.maxAmount ? Number(row.maxAmount) : null as number | null,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const ended = !!row && (!!row.revokedAt || Date.parse(row.endsAt) <= Date.now());
  const started = !!row && Date.parse(row.startsAt) <= Date.now();
  const iso = (v: string) => new Date(v).toISOString();

  return (
    <RecordSheet
      title={row ? `${row.positionCode} → ${row.toUser.fullName}` : 'Thêm ủy quyền'}
      description={row?.position.title}
      readOnly={ended || readOnly}
      canSave={!!form.positionCode && !!form.toUserId && !!form.startsAt && !!form.endsAt && !!form.reason.trim()}
      onSave={() => (row
        ? api(`/api/delegations/${row.id}`, { method: 'PATCH', body: { endsAt: iso(form.endsAt), reason: form.reason, maxAmount: form.maxAmount } })
        : api('/api/delegations', { method: 'POST', body: { positionCode: form.positionCode, toUserId: form.toUserId, startsAt: iso(form.startsAt), endsAt: iso(form.endsAt), reason: form.reason, maxAmount: form.maxAmount } }))}
      saved={row ? 'Đã lưu ủy quyền' : 'Đã thêm ủy quyền'}
      onDelete={row && !started ? () => api(`/api/delegations/${row.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion="Xoá ủy quyền chưa bắt đầu này?"
      actions={!(ended || readOnly) && (row && started && <RevokeButton id={row.id} onDone={onDone} />)}
      onDone={onDone}
    >
      <Field label="Vị trí ủy quyền" htmlFor="position">
        {row ? <Input id="position" value={`${row.positionCode} · ${row.position.title}`} disabled /> : <Select id="position" value={form.positionCode} options={positions} onChange={(v) => set('positionCode', v)} />}
      </Field>
      <Field label="Người nhận" htmlFor="toUser">
        <SearchSelect id="toUser" value={form.toUserId} label={form.toUserLabel} load={loadPeople} disabled={!!row} onChange={(v, o) => setForm((f) => ({ ...f, toUserId: v ?? '', toUserLabel: o?.label ?? '' }))} />
      </Field>
      <Field label="Từ" htmlFor="startsAt"><DateTimePicker id="startsAt" value={form.startsAt} disabled={!!row} onChange={(v) => set('startsAt', v)} /></Field>
      <Field label="Đến" htmlFor="endsAt"><DateTimePicker id="endsAt" value={form.endsAt} disabled={ended} onChange={(v) => set('endsAt', v)} /></Field>
      <Field label="Lý do" htmlFor="reason"><Input id="reason" value={form.reason} disabled={ended} onChange={(e) => set('reason', e.target.value)} /></Field>
      <Field label="Hạn mức mỗi giao dịch (để trống: theo vị trí)" htmlFor="maxAmount"><MoneyInput id="maxAmount" value={form.maxAmount} disabled={ended} onChange={(v) => set('maxAmount', v)} /></Field>
    </RecordSheet>
  );
}

function RevokeButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button loading={busy} onClick={async () => {
      if (!(await confirm('Thu hồi ủy quyền ngay bây giờ?', { danger: true, confirmLabel: 'Thu hồi' }))) return;
      setBusy(true);
      try {
        await api(`/api/delegations/${id}/revoke`, { method: 'POST' });
        toast.success('Đã thu hồi ủy quyền');
        onDone();
      } catch (e) {
        toast.error((e as Error).message);
        setBusy(false);
      }
    }}><Ban />Thu hồi</Button>
  );
}
