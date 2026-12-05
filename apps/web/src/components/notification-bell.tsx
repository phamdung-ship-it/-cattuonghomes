'use client';

import { api, Button, cn, Dialog, DialogContent, Popover, PopoverContent, PopoverTrigger, toast, type Page } from '@home/ui';
import { Bell, BellRing } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/people';
import { enablePush, forgetPush, onPush, pushState, type PushState } from '@/lib/push';

interface Notice {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 60_000;
// The day the person last said «Để sau» to the push prompt, so it asks again tomorrow, not on every page.
const LATER = 'push-later';
const today = () => new Date().toISOString().slice(0, 10);

export function NotificationBell() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);

  const [push, setPush] = useState<PushState>('off');
  const [prompt, setPrompt] = useState(false);

  const refresh = useCallback(() => api<{ count: number }>('/api/notifications/unread-count').then((r) => setCount(r.count)).catch(() => {}), []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);
  // A browser that already said yes renews its token quietly; a push heard while the app is open shows as a toast.
  useEffect(() => {
    let stop = () => {};
    void pushState().then((s) => {
      setPush(s);
      // As in HTQT, ask on entering the app instead of waiting for the bell; the browser only shows its prompt from a click, hence the modal.
      if (s === 'ask' && localStorage.getItem(LATER) !== today()) setPrompt(true);
      if (s === 'on') void enablePush(false).catch((e) => console.warn('Thông báo đẩy:', e));
    });
    void onPush((p) => {
      refresh();
      if (p.data?.title) toast(p.data.title, { description: p.data.body || undefined });
    }).then((u) => { stop = u; });
    const out = (e: Event) => (e as CustomEvent<Promise<unknown>[]>).detail?.push(forgetPush());
    window.addEventListener('app:logout', out);
    return () => { stop(); window.removeEventListener('app:logout', out); };
  }, [refresh]);

  async function turnOn() {
    setPrompt(false);
    const ok = await enablePush(true).catch(() => false);
    setPush(await pushState());
    if (ok) toast.success('Đã bật thông báo trên máy này');
  }
  useEffect(() => {
    if (open) api<Page<Notice>>('/api/notifications?size=10').then((p) => setItems(p.items)).catch(() => setItems([]));
  }, [open]);

  async function go(n: Notice) {
    setOpen(false);
    if (!n.readAt) await api(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    refresh();
    if (n.link) router.push(n.link);
  }

  async function readAll() {
    await api('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    setItems((list) => list.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
    setCount(0);
  }

  const later = () => { localStorage.setItem(LATER, today()); setPrompt(false); };

  return (
    <>
    <Dialog open={prompt} onOpenChange={(o) => { if (!o) later(); }}>
      <DialogContent size="sm" title="Bật thông báo trên máy này" description="Nhận ngay việc cần duyệt, văn bản trình ký, kết quả xử lý, kể cả khi đang đóng app."
        footer={<><Button onClick={later}>Để sau</Button><Button variant="primary" onClick={turnOn}><BellRing />Bật thông báo</Button></>} />
    </Dialog>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={count ? `${count} thông báo chưa đọc` : 'Thông báo'} className="relative rounded-md p-1.5 text-rail-text hover:bg-rail-hover hover:text-rail-strong">
        <Bell className="size-5" />
        {count > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-on-danger">{count > 99 ? '99+' : count}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-base font-semibold text-navy">Thông báo</span>
          {count > 0 && <button type="button" onClick={readAll} className="text-sm text-primary hover:underline">Đánh dấu đã đọc hết</button>}
        </div>
        <ul className="max-h-96 overflow-y-auto">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Chưa có thông báo nào</li>}
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => go(n)} className={cn('flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-surface-2', !n.readAt && 'bg-info-soft/40')}>
                <span className={cn('text-base text-navy', !n.readAt && 'font-semibold')}>{n.title}</span>
                {n.body && <span className="line-clamp-2 text-sm text-text-2">{n.body}</span>}
                <span className="text-xs text-muted">{formatDateTime(n.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
        {push === 'ask' && (
          <button type="button" onClick={turnOn} className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-primary hover:bg-surface-2">
            <BellRing className="size-4" />Bật thông báo trên máy này, kể cả khi đóng app
          </button>
        )}
        {push === 'blocked' && <p className="border-t border-border px-3 py-2 text-xs text-muted">Trình duyệt đang chặn thông báo của trang này. Mở lại trong phần cài đặt trang (biểu tượng ổ khoá cạnh địa chỉ).</p>}
      </PopoverContent>
    </Popover>
    </>
  );
}
