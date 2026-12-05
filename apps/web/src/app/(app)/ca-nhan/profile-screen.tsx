'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Field, formatDateTime, formatMoney, Input, PageHeader, PasswordInput, Skeleton, toast } from '@home/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

interface Me {
  username: string;
  fullName: string;
  employeeCode: string | null;
  twoFactor: boolean;
  positions: { code: string; title: string }[];
  lastLoginAt: string | null;
  holdings: { id: string; code: string; title: string; project: string | null; lot: string | null; startsOn: string; endsOn: string | null; current: boolean }[];
  delegations: { received: Delegation[]; given: (Delegation & { to: string })[] };
}
interface Delegation { id: string; seat: string; startsAt: string; endsAt: string; reason: string; maxAmount: string | null }
const vn = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : 'nay');

export function ProfileScreen() {
  const [me, setMe] = useState<Me | null>(null);
  const load = useCallback(() => api<Me>('/api/me').then(setMe).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!me) return <Skeleton className="h-64" />;
  return (
    <>
      <PageHeader title="Tài khoản của tôi" description={`${me.fullName} · Tên đăng nhập: ${me.username}${me.employeeCode ? ` · Mã nhân viên: ${me.employeeCode}` : ''}`} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Vị trí đang giữ" />
          <CardContent>
            {me.positions.length ? (
              <ul className="flex flex-col gap-1 text-base">{me.positions.map((p) => <li key={p.code}><span className="tabular-nums text-muted">{p.code}</span> · {p.title}</li>)}</ul>
            ) : <p className="text-base text-muted">Chưa được giao vị trí nào.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Vai trò được phân công" />
          <CardContent>
            {me.holdings.length ? (
              <ul className="flex flex-col gap-1.5 text-base">{me.holdings.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-2"><span>{h.title}</span><span className="text-sm text-muted">{h.project ? `Dự án ${h.project}${h.lot ? ` · ${h.lot}` : ''}` : 'Mọi dự án'} · {vn(h.startsOn)} – {vn(h.endsOn)}</span><Badge tone={h.current ? 'success' : 'neutral'}>{h.current ? 'Đang hiệu lực' : 'Hết hiệu lực'}</Badge></li>
              ))}</ul>
            ) : <p className="text-base text-muted">Chưa có phân công.</p>}
            {me.lastLoginAt && <p className="mt-3 text-sm text-muted">Đăng nhập lần trước {formatDateTime(me.lastLoginAt)}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Ủy quyền" />
          <CardContent className="flex flex-col gap-3 text-base">
            <div><p className="text-sm font-medium text-navy">Tôi được ủy quyền</p>{me.delegations.received.length ? <ul className="text-sm">{me.delegations.received.map((d) => <li key={d.id}>{d.seat} · {formatDateTime(d.startsAt)} – {formatDateTime(d.endsAt)}{d.maxAmount ? ` · tối đa ${formatMoney(d.maxAmount)}` : ''} · {d.reason}</li>)}</ul> : <p className="text-sm text-muted">Không có.</p>}</div>
            <div><p className="text-sm font-medium text-navy">Tôi ủy quyền</p>{me.delegations.given.length ? <ul className="text-sm">{me.delegations.given.map((d) => <li key={d.id}>{d.seat} cho {d.to} · {formatDateTime(d.startsAt)} – {formatDateTime(d.endsAt)} · {d.reason}</li>)}</ul> : <p className="text-sm text-muted">Không có.</p>}</div>
          </CardContent>
        </Card>
        <TwoFactor enabled={me.twoFactor} onChange={load} />
        <ChangePassword />
      </div>
    </>
  );
}

function TwoFactor({ enabled, onChange }: { enabled: boolean; onChange: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setSetup(null); setCode(''); setPassword('');
      onChange();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    try {
      setSetup(await api('/auth/2fa/setup', { method: 'POST' }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Xác thực hai lớp" actions={<Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? 'Đang bật' : 'Đang tắt'}</Badge>} />
      <CardContent className="flex flex-col gap-3">
        {enabled ? (
          <>
            <Field label="Mật khẩu để tắt" htmlFor="off-password"><PasswordInput id="off-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button variant="danger" className="self-start" loading={busy} disabled={!password} onClick={() => run(() => api('/auth/2fa/disable', { method: 'POST', body: { password } }), 'Đã tắt xác thực hai lớp')}>Tắt</Button>
          </>
        ) : setup ? (
          <>
            <p className="text-base text-text-2">Quét mã bằng Google Authenticator hoặc Microsoft Authenticator, rồi nhập 6 số ứng dụng hiện ra.</p>
            <img src={setup.qr} alt="Mã QR cài xác thực hai lớp" className="size-44 self-center rounded-md border border-border" />
            <p className="break-all text-center text-sm tabular-nums text-muted">{setup.secret}</p>
            <Field label="Mã 6 số" htmlFor="otp"><Input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
            <Button variant="primary" className="self-start" loading={busy} disabled={code.length !== 6} onClick={() => run(() => api('/auth/2fa/enable', { method: 'POST', body: { otp: code } }), 'Đã bật xác thực hai lớp')}>Bật</Button>
          </>
        ) : (
          <Button variant="primary" className="self-start" loading={busy} onClick={start}>Cài đặt</Button>
        )}
      </CardContent>
    </Card>
  );
}

function ChangePassword() {
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,72}$/.test(String(form.get('newPassword')))) return toast.error('Mật khẩu mới từ 8 ký tự, có cả chữ và số.');
    if (form.get('newPassword') !== form.get('confirm')) return toast.error('Hai lần nhập mật khẩu mới chưa khớp.');
    setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') } });
      toast.success('Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.');
      formEl.reset();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader title="Đổi mật khẩu" />
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Mật khẩu hiện tại" htmlFor="currentPassword"><PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required /></Field>
          <Field label="Mật khẩu mới (từ 8 ký tự, có chữ và số)" htmlFor="newPassword"><PasswordInput id="newPassword" name="newPassword" autoComplete="new-password" required /></Field>
          <Field label="Nhập lại mật khẩu mới" htmlFor="confirm"><PasswordInput id="confirm" name="confirm" autoComplete="new-password" required /></Field>
          <Button type="submit" variant="primary" className="self-start" loading={busy}>Đổi mật khẩu</Button>
        </form>
      </CardContent>
    </Card>
  );
}
