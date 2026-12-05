'use client';

import { Popover, PopoverContent, PopoverTrigger, toast } from '@home/ui';
import { Users } from 'lucide-react';
import { useState } from 'react';

// Inlined at build time: only the local test and dev copies set it, so production never ships the switch.
const ON = process.env.NEXT_PUBLIC_TEST_SWITCH === '1';
const PASSWORD = process.env.NEXT_PUBLIC_TEST_PASSWORD ?? '';

const ACCOUNTS: [string, string][] = [
  ['kd.truongphong', 'Trưởng phòng Kinh doanh'], ['kd.giaodich', 'Chuyên viên Kinh doanh & Giao dịch'], ['kd.marketing', 'Chuyên viên Marketing số'],
  ['tc.ketoantruong', 'Kế toán trưởng'], ['tc.thanhtoan', 'Kế toán tổng hợp – Thanh toán'], ['hc.truongphong', 'Trưởng phòng Hành chính – Tổng hợp'],
  ['hc.phapche', 'Chuyên viên Pháp chế'], ['bod.giamdoc', 'Giám đốc Khối'], ['pmo.truongphong', 'Trưởng phòng Quản lý dự án'],
  ['pmo.qs', 'Chuyên viên QS'], ['pmo.thietke', 'Chuyên viên Thiết kế – Kỹ thuật'],
];

/** Local test only: sign in as another test account in one click and stay on the same screen, to walk an approval chain. */
export function TestSwitch() {
  const [busy, setBusy] = useState('');
  if (!ON) return null;
  const go = async (username: string) => {
    setBusy(username);
    await fetch('/auth/logout', { method: 'POST' });
    const res = await fetch('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
    if (res.ok) return window.location.reload();
    setBusy('');
    toast.error(`Không đăng nhập được ${username}`);
    window.location.href = '/dang-nhap';
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Đổi tài khoản test" title="Đổi tài khoản test" className="rounded-md p-1.5 text-rail-text hover:bg-rail-hover hover:text-rail-strong"><Users className="size-5" /></button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-1.5">
        <div className="px-2 pb-1.5 pt-1 text-xs font-medium text-muted">Đổi tài khoản test (chỉ có trên máy local)</div>
        {ACCOUNTS.map(([u, label]) => (
          <button key={u} type="button" disabled={!!busy} onClick={() => go(u)} className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left hover:bg-surface-2 disabled:opacity-50">
            <span className="text-sm font-medium text-navy">{label}</span>
            <span className="text-xs text-muted">{busy === u ? 'Đang đổi…' : u}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
