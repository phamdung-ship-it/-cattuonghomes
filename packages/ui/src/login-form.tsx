'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from './components/button';
import { Input } from './components/input';
import { Field } from './components/label';
import { PasswordInput } from './components/password-input';
import { ThemeToggle } from './theme-toggle';

/**
 * Sign-in for every app. On load it first tries the 30-day refresh cookie, so a person who signed
 * in earlier (in this app or another one) goes straight back without typing anything.
 */
export interface LoginBrand { photos: { src: string; caption: string }[] }

/** The block's projects as a photo mosaic beside the form; the photos tell the block ERPs apart. */
function Stage({ brand, children }: { brand?: LoginBrand; children: ReactNode }) {
  if (!brand) return <div className="relative grid min-h-screen place-items-center bg-background p-4">{children}</div>;
  const [main, ...rest] = brand.photos;
  const tile = (p: { src: string; caption: string }, cls: string) => (
    <div key={p.src} className={`relative overflow-hidden rounded-2xl bg-cover bg-center ${cls}`} style={{ backgroundImage: `url(${p.src})` }}>
      <span className="absolute bottom-3 left-3 rounded-md bg-card/90 px-2.5 py-1 text-xs font-semibold text-navy">{p.caption}</span>
    </div>
  );
  return (
    <div className="relative grid min-h-screen grid-rows-[auto_1fr] gap-4 bg-primary-soft p-4 md:grid-cols-[1.3fr_1fr] md:grid-rows-1 md:gap-6 md:p-6">
      {main && tile(main, 'h-40 md:hidden')}
      <div className="hidden grid-cols-2 grid-rows-[1.4fr_1fr] gap-4 md:grid">
        {main && tile(main, 'col-span-2')}
        {rest.map((p) => tile(p, ''))}
      </div>
      <div className="grid place-items-center rounded-3xl bg-card p-6 shadow-card">{children}</div>
    </div>
  );
}

export function LoginForm({ appName, next, brand }: { appName: string; next: string; brand?: LoginBrand }) {
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Set after signing in with a password an admin gave out: the person picks their own before going on.
  const [current, setCurrent] = useState<string | null>(null);
  // The account has two-factor sign-in: the password was right, the 6-digit code comes next.
  const [needOtp, setNeedOtp] = useState(false);
  const target = next.startsWith('/') && !next.startsWith('//') ? next : '/';

  useEffect(() => {
    fetch('/auth/refresh', { method: 'POST' })
      .then(async (res) => {
        // Signed in before but never picked a password: ask for it now, with the one given out.
        if (res.ok && (await res.json().catch(() => ({}))).mustChangePassword) setCurrent('');
        else if (res.ok) return window.location.replace(target);
        setChecking(false);
      })
      .catch(() => setChecking(false));
  }, [target]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.get('username'), password: form.get('password'), otp: needOtp ? String(form.get('otp') ?? '') : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.mustChangePassword) {
        setCurrent(String(form.get('password')));
        return setBusy(false);
      }
      if (res.ok) return window.location.replace(target);
      if (body.needOtp && !needOtp) {
        setNeedOtp(true);
        return setBusy(false);
      }
      setError(typeof body.message === 'string' ? body.message : 'Không đăng nhập được, vui lòng thử lại.');
    } catch {
      setError('Không kết nối được máy chủ.');
    }
    setBusy(false);
  }

  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = String(form.get('newPassword'));
    if (next !== form.get('confirm')) return setError('Hai lần nhập mật khẩu mới chưa khớp.');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current || form.get('currentPassword'), newPassword: next }),
      });
      if (res.ok) return window.location.replace(target);
      const body = await res.json().catch(() => ({}));
      setError(Array.isArray(body.message) ? body.message.join(' ') : typeof body.message === 'string' ? body.message : 'Không đổi được mật khẩu, vui lòng thử lại.');
    } catch {
      setError('Không kết nối được máy chủ.');
    }
    setBusy(false);
  }

  if (checking) return null;
  if (current !== null) {
    return (
      <Stage brand={brand}>
        <form onSubmit={change} className={brand ? 'flex w-full max-w-sm flex-col gap-4' : 'flex w-full max-w-sm flex-col gap-4 rounded-lg border border-border bg-card p-7 shadow-card'}>
          <div className="mb-2 text-center">
            <h1 className="text-xl font-bold text-navy">Đặt mật khẩu mới</h1>
            <p className="text-sm text-muted">Mật khẩu từ 8 ký tự, có cả chữ và số.</p>
          </div>
          {!current && (
            <Field label="Mật khẩu được cấp" htmlFor="currentPassword">
              <PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required autoFocus />
            </Field>
          )}
          <Field label="Mật khẩu mới" htmlFor="newPassword">
            <PasswordInput id="newPassword" name="newPassword" autoComplete="new-password" required autoFocus={!!current} />
          </Field>
          <Field label="Nhập lại mật khẩu mới" htmlFor="confirm">
            <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required />
          </Field>
          {error && <p className="ct-error rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
          <Button type="submit" variant="primary" size="lg" loading={busy}>Lưu và tiếp tục</Button>
        </form>
      </Stage>
    );
  }
  return (
    <Stage brand={brand}>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <form onSubmit={submit} className={brand ? 'flex w-full max-w-sm flex-col gap-4' : 'flex w-full max-w-sm flex-col gap-4 rounded-lg border border-border bg-card p-7 shadow-card'}>
        {brand ? (
          <div className="mb-4 flex items-center gap-3">
            <img src="/logo-cattuong.png" alt="Cát Tường" className="size-12 rounded-lg bg-logo-tile" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Cát Tường Group</p>
              <h1 className="text-xl font-bold text-navy">{appName}</h1>
            </div>
          </div>
        ) : (
          <div className="mb-2 flex flex-col items-center gap-3">
            <img src="/logo-cattuong.png" alt="Cát Tường" className="size-14 rounded-lg bg-logo-tile" />
            <div className="text-center">
              <h1 className="text-xl font-bold text-navy">{appName}</h1>
              <p className="text-sm text-muted">Đăng nhập bằng tài khoản hệ thống Cát Tường</p>
            </div>
          </div>
        )}
        <Field label="Tên đăng nhập" htmlFor="username">
          <Input id="username" name="username" autoComplete="username" required autoFocus readOnly={needOtp} />
        </Field>
        <Field label="Mật khẩu" htmlFor="password">
          <PasswordInput id="password" name="password" autoComplete="current-password" required readOnly={needOtp} />
        </Field>
        {needOtp && (
          <Field label="Mã xác thực" htmlFor="otp">
            <Input id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} placeholder="6 số trong ứng dụng xác thực" required autoFocus />
          </Field>
        )}
        {error && <p className="ct-error rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="primary" size="lg" loading={busy}>
          {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </Button>
      </form>
    </Stage>
  );
}
