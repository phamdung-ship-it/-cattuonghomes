'use client';

import { api, Badge, Button, Checkbox, confirm, CopyButton, DataTable, EMPTY, Field, generatePassword, Input, MultiSelect, PageHeader, RecordSheet, RowAction, RowActions, Sheet, TempPasswordInput, toast, useData, useList, type Column, type Option } from '@home/ui';
import { ArchiveRestore, KeyRound, Lock, LockOpen, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDateTime, loadSeats, seatOptions, suggestUsername, useSeatTitles } from '@/lib/people';

interface Account {
  id: string;
  username: string;
  employeeCode: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  contractor: string | null;
  status: 'ACTIVE' | 'DISABLED';
  systemAdmin: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  totpEnabledAt: string | null;
  positions: string[];
  title: string | null;
  department: string | null;
}

const STATUS_OPTIONS = [{ value: 'ACTIVE', label: 'Đang hoạt động' }, { value: 'DISABLED', label: 'Đã khoá' }];

const baseColumns = (seats: (codes: string[]) => string): Column<Account>[] => [
  { id: 'fullName', header: 'Họ tên', sortable: true, value: (a) => a.fullName },
  { id: 'username', header: 'Tên đăng nhập', kind: 'code', sortable: true, value: (a) => a.username },
  { id: 'employeeCode', header: 'Mã NV', kind: 'code', sortable: true, value: (a) => a.employeeCode },
  { id: 'title', header: 'Chức danh', value: (a) => a.title },
  { id: 'department', header: 'Đơn vị', value: (a) => a.department },
  { id: 'positions', header: 'Vai trò đang có', value: (a) => seats(a.positions) || EMPTY },
  { id: 'twoFactor', header: 'Xác thực 2 bước', kind: 'status', cell: (a) => (a.totpEnabledAt ? <Badge tone="success">Bật</Badge> : <Badge>Tắt</Badge>) },
  { id: 'lastLoginAt', header: 'Đăng nhập cuối', kind: 'datetime', sortable: true, value: (a) => a.lastLoginAt },
  {
    id: 'status', header: 'Trạng thái', kind: 'status',
    cell: (a) => (a.status === 'ACTIVE' ? <Badge tone="success">Đang hoạt động</Badge> : <Badge>Đã khoá</Badge>),
  },
];

export function AccountsScreen({ canEdit, selfId, isAdmin }: { canEdit: boolean; selfId: string; isAdmin: boolean }) {
  const list = useList<Account>('/api/accounts', { id: 'fullName', dir: 'asc' });
  const [open, setOpen] = useState<Account | 'new' | null>(null);
  const [bin, setBin] = useState(false);
  const [seats, setSeats] = useState<Option[]>([]);
  const { data: depts } = useData<{ items: { code: string; name: string }[] }>('/api/departments?size=100');
  const units = (depts?.items ?? []).map((d) => ({ value: d.code, label: d.name }));
  useEffect(() => { void loadSeats().then((s) => setSeats(seatOptions(s)), () => undefined); }, []);
  const close = () => { setOpen(null); list.reload(); };

  async function setLocked(a: Account, locked: boolean) {
    if (locked && !(await confirm(`Khoá tài khoản ${a.username}? Người này bị đăng xuất khỏi mọi thiết bị ngay.`, { danger: true, confirmLabel: 'Khoá' }))) return;
    try {
      await api(`/api/accounts/${a.id}`, { method: 'PATCH', body: { status: locked ? 'DISABLED' : 'ACTIVE' } });
      toast.success(locked ? 'Đã khoá tài khoản' : 'Đã mở khoá tài khoản');
      list.reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const COLUMNS = baseColumns(useSeatTitles());
  const columns: Column<Account>[] = canEdit ? [...COLUMNS, {
    id: 'actions', header: '', kind: 'actions', cell: (a) => {
      const self = a.id === selfId;
      const active = a.status === 'ACTIVE';
      return (
        <RowActions
          onEdit={() => setOpen(a)}
          onDelete={() => api(`/api/accounts/${a.id}`, { method: 'DELETE' })}
          deleteQuestion={`Xoá tài khoản ${a.username}?`}
          deleteBlocked={self ? 'Không tự xoá tài khoản của mình' : a.lastLoginAt ? 'Đã từng đăng nhập nên không xoá được, hãy khoá' : undefined}
          onDeleted={list.reload}
        >
          <RowAction
            label={active ? 'Khoá' : 'Mở khoá'}
            icon={active ? <Lock /> : <LockOpen />}
            blocked={self ? 'Không tự khoá tài khoản của mình' : undefined}
            onClick={() => setLocked(a, active)}
          />
        </RowActions>
      );
    },
  }] : COLUMNS;

  return (
    <>
      <PageHeader title="Người dùng" />
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(a) => a.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm họ tên, tên đăng nhập, mã NV…' }}
        filters={[{ id: 'department', label: 'Đơn vị', options: units, ...list.filter('department') }, { id: 'position', label: 'Vai trò', options: seats, ...list.filter('position') }, { id: 'status', label: 'Trạng thái', options: STATUS_OPTIONS, ...list.filter('status') }]}
        actions={canEdit && <><Button size="sm" onClick={() => setBin(true)}><Trash2 />Tài khoản đã xoá</Button><Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm người dùng</Button></>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có tài khoản nào"
      />
      <Sheet open={bin} onOpenChange={setBin}>
        {bin && <DeletedAccounts onRestored={list.reload} onDone={() => setBin(false)} />}
      </Sheet>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <AccountForm row={open === 'new' ? null : open} seats={seats} readOnly={!canEdit || (open !== 'new' && open.systemAdmin && !isAdmin)} self={open !== 'new' && open.id === selfId} isAdmin={isAdmin} onDone={close} />}
      </Sheet>
    </>
  );
}

interface Deleted { id: string; username: string; fullName: string; deletedAt: string }

/** Accounts deleted before anyone used them, each back with its seats in one click. */
function DeletedAccounts({ onRestored, onDone }: { onRestored: () => void; onDone: () => void }) {
  const list = useData<Deleted[]>('/api/accounts/deleted/list');
  async function restore(d: Deleted) {
    try {
      await api(`/api/accounts/deleted/${d.id}/restore`, { method: 'POST' });
      toast.success(`Đã khôi phục ${d.username}`);
      list.reload();
      onRestored();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <RecordSheet title="Tài khoản đã xoá" size="lg" readOnly onDone={onDone}>
      <DataTable
        columns={[
          { id: 'fullName', header: 'Họ tên', value: (d: Deleted) => d.fullName },
          { id: 'username', header: 'Tên đăng nhập', value: (d: Deleted) => d.username },
          { id: 'deletedAt', header: 'Xoá lúc', value: (d: Deleted) => formatDateTime(d.deletedAt) },
          { id: 'actions', header: '', kind: 'actions', cell: (d: Deleted) => <RowAction label="Khôi phục" icon={<ArchiveRestore />} onClick={() => restore(d)} /> },
        ]}
        rows={list.data}
        rowKey={(d) => d.id}
        loading={list.loading}
        paging="local"
        emptyText="Không có tài khoản nào đã xoá"
      />
    </RecordSheet>
  );
}

function AccountForm({ row, seats, readOnly, self, isAdmin, onDone }: { row: Account | null; seats: Option[]; readOnly: boolean; self: boolean; isAdmin: boolean; onDone: () => void }) {
  async function resetTwoFactor(account: Account) {
    if (!(await confirm(`Tắt xác thực hai lớp của ${account.username}? Người này sẽ đăng nhập bằng mật khẩu rồi cài lại.`, { confirmLabel: 'Tắt' }))) return;
    try {
      await api(`/api/accounts/${account.id}/reset-2fa`, { method: 'POST' });
      toast.success('Đã tắt xác thực hai lớp');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const [form, setForm] = useState({
    username: '', password: row ? '' : generatePassword(), positions: row?.positions ?? [],
    fullName: row?.fullName ?? '', employeeCode: row?.employeeCode ?? '', email: row?.email ?? '', phone: row?.phone ?? '', contractor: row?.contractor ?? '',
    active: row ? row.status === 'ACTIVE' : true, systemAdmin: row?.systemAdmin ?? false,
  });
  // The username follows the name until the admin types one of their own.
  const [ownUsername, setOwnUsername] = useState(false);
  const [resetting, setResetting] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const details = { fullName: form.fullName, employeeCode: form.employeeCode, email: form.email, phone: form.phone, contractor: form.contractor, systemAdmin: form.systemAdmin };
  const seatsChanged = !!row && form.positions.join() !== row.positions.join();
  const needsSeat = !form.positions.length && !form.systemAdmin && !form.contractor.trim();

  if (row && resetting) return <ResetPassword row={row} onDone={onDone} />;

  async function save() {
    if (!row) {
      return api('/api/accounts', { method: 'POST', body: { ...details, username: form.username, password: form.password, positions: form.positions, employeeCode: form.employeeCode || undefined, email: form.email || undefined, phone: form.phone || undefined, contractor: form.contractor || undefined } });
    }
    await api(`/api/accounts/${row.id}`, { method: 'PATCH', body: { ...details, status: form.active ? 'ACTIVE' : 'DISABLED' } });
    if (seatsChanged) await api(`/api/accounts/${row.id}/positions`, { method: 'PUT', body: { positions: form.positions } });
  }

  return (
    <RecordSheet
      title={row ? row.fullName : 'Thêm người dùng'}
      description={row ? `Tên đăng nhập ${row.username}` : 'Người dùng đổi mật khẩu ở lần đăng nhập đầu.'}
      readOnly={readOnly}
      canSave={!!form.fullName.trim() && !needsSeat && (!!row || (!!form.username.trim() && form.password.length >= 8))}
      onSave={save}
      saved={row ? 'Đã lưu tài khoản' : 'Đã thêm tài khoản'}
      onDelete={row && !self && !row.lastLoginAt ? () => api(`/api/accounts/${row.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá tài khoản ${row.username}?` : undefined}
      actions={!readOnly && (row ? (
        <>
          {row.totpEnabledAt && <Button onClick={() => resetTwoFactor(row)}><ShieldOff />Tắt xác thực 2 bước</Button>}
          <Button onClick={() => setResetting(true)}><KeyRound />Đặt lại mật khẩu</Button>
        </>
      ) : (
        <CopyButton size="md" label="Sao chép thông tin đăng nhập" copied="Đã sao chép tên đăng nhập và mật khẩu" text={loginNote(form.username, form.password)} />
      ))}
      onDone={onDone}
    >
      <Field label="Họ tên" htmlFor="fullName">
        <Input id="fullName" autoFocus={!row} value={form.fullName} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value, ...(!row && !ownUsername && { username: suggestUsername(e.target.value) }) }))} />
      </Field>
      {!row && (
        <>
          <Field label="Tên đăng nhập" htmlFor="username">
            <Input id="username" autoComplete="off" value={form.username} onChange={(e) => { setOwnUsername(true); set('username', e.target.value.toLowerCase()); }} />
          </Field>
          <Field label="Mật khẩu tạm" htmlFor="password"><TempPasswordInput id="password" value={form.password} onChange={(v) => set('password', v)} /></Field>
        </>
      )}
      <Field label="Vị trí" htmlFor="positions" error={needsSeat && (row || form.fullName) ? 'Chọn ít nhất một vị trí, hoặc ghi tên nhà thầu nếu là tài khoản nhà thầu.' : undefined}>
        <MultiSelect id="positions" value={form.positions} options={seats} disabled={readOnly} invalid={needsSeat && !!(row || form.fullName)} onChange={(v) => set('positions', v)} placeholder="Chọn vị trí…" />
      </Field>
      <Field label="Mã nhân viên" htmlFor="employeeCode"><Input id="employeeCode" value={form.employeeCode} placeholder="Tự cấp" disabled={readOnly} onChange={(e) => set('employeeCode', e.target.value)} /></Field>
      <Field label="Email" htmlFor="email"><Input id="email" type="email" value={form.email} disabled={readOnly} onChange={(e) => set('email', e.target.value)} /></Field>
      <Field label="Điện thoại" htmlFor="phone"><Input id="phone" inputMode="tel" value={form.phone} disabled={readOnly} onChange={(e) => set('phone', e.target.value)} /></Field>
      <Field label="Nhà thầu (tài khoản ngoài)" htmlFor="contractor"><Input id="contractor" value={form.contractor} disabled={readOnly} placeholder="Tên nhà thầu như trên hợp đồng" onChange={(e) => set('contractor', e.target.value)} /></Field>
      {isAdmin && <Checkbox checked={form.systemAdmin} disabled={readOnly || self} onChange={(v) => set('systemAdmin', v)}>Quản trị hệ thống</Checkbox>}
      {row && <Checkbox checked={form.active} disabled={readOnly || self} onChange={(v) => set('active', v)}>Đang hoạt động</Checkbox>}
    </RecordSheet>
  );
}

const loginNote = (username: string, password: string) => `Địa chỉ: ${window.location.origin}\nTên đăng nhập: ${username}\nMật khẩu tạm: ${password}\nLần đầu đăng nhập hệ thống sẽ yêu cầu đổi mật khẩu.`;

function ResetPassword({ row, onDone }: { row: Account; onDone: () => void }) {
  const [password, setPassword] = useState(generatePassword);
  return (
    <RecordSheet
      title="Đặt lại mật khẩu"
      description={`${row.fullName} sẽ bị đăng xuất khỏi mọi thiết bị và phải đổi mật khẩu khi vào lại.`}
      canSave={password.length >= 8}
      onSave={() => api(`/api/accounts/${row.id}/reset-password`, { method: 'POST', body: { password } })}
      saved="Đã đặt lại mật khẩu"
      actions={<CopyButton size="md" label="Sao chép thông tin đăng nhập" copied="Đã sao chép tên đăng nhập và mật khẩu" text={loginNote(row.username, password)} />}
      onDone={onDone}
    >
      <Field label="Mật khẩu tạm" htmlFor="new-password"><TempPasswordInput id="new-password" value={password} onChange={setPassword} /></Field>
    </RecordSheet>
  );
}
