'use client';

import { Check, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { generatePassword } from '../lib/password';
import { Button } from './button';
import { Input } from './input';
import { toast } from './toaster';

/** Every password box: the eye shows what was typed. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { defaultShown?: boolean }>(
  ({ className, defaultShown = false, ...props }, ref) => {
    const [shown, setShown] = useState(defaultShown);
    const label = shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';
    return (
      <div className="relative">
        <Input ref={ref} type={shown ? 'text' : 'password'} className={cn('pr-10', className)} {...props} />
        <button type="button" aria-label={label} title={label} onClick={() => setShown(!shown)} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted hover:text-navy">
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';

export function CopyButton({ text, label = 'Sao chép', copied = 'Đã sao chép', size = 'sm', iconOnly }: { text: string; label?: string; copied?: string; size?: 'sm' | 'md'; iconOnly?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
      toast.success(copied);
    } catch {
      toast.error('Trình duyệt không cho sao chép. Hãy bôi đen rồi sao chép tay.');
    }
  }
  const Icon = done ? Check : Copy;
  return iconOnly ? (
    <Button type="button" size="icon" variant="ghost" aria-label={label} title={label} onClick={copy}><Icon /></Button>
  ) : (
    <Button type="button" size={size} onClick={copy}><Icon />{label}</Button>
  );
}

/** A temporary password the system makes up, shown in clear so the admin can hand it over; it can still be typed over. */
export function TempPasswordInput({ id, value, onChange }: { id?: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <div className="flex-1"><PasswordInput id={id} defaultShown autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} className="font-mono tracking-wide" /></div>
      <Button type="button" size="icon" variant="ghost" aria-label="Tạo mật khẩu khác" title="Tạo mật khẩu khác" onClick={() => onChange(generatePassword())}><RefreshCw /></Button>
      <CopyButton text={value} iconOnly label="Sao chép mật khẩu" copied="Đã sao chép mật khẩu" />
    </div>
  );
}
