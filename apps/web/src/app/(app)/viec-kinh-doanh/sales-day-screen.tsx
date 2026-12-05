'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, Skeleton, StatCard, Tabs, cn, useData } from '@home/ui';
import { ArrowRight, Building, CalendarCheck, ChevronLeft, ChevronRight, ClipboardList, Eye, Flame, KeyRound, ListChecks, PhoneCall, Stamp, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

type Level = 'r' | 'a' | 'b';
interface Work { kind: string; level: Level; text: string; due: string | null; who: string | null; unit: string | null; contractId: string | null; link: string }
interface Day { today: string; head: boolean; team: boolean; kinds: Record<string, string>; items: Work[]; signing: { id: string; on: string; number: string; unit: string; customer: string; place: string }[] }
interface Approval { id: string; title: string; createdAt: string; rule: { name: string }; createdBy: { fullName: string } }
type Tab = 'urgent' | 'todo' | 'approve';

const DOW = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const dmy = (d: string) => d.split('-').reverse().join('/');
const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const greet = (h: number) => (h < 11 ? 'Chào buổi sáng' : h < 13 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối');
const when = (due: string | null, today: string) => {
  if (!due) return '';
  const k = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  return k < 0 ? `quá ${-k} ngày` : k === 0 ? 'hôm nay' : `còn ${k} ngày`;
};

/** Their row buttons: act on the item where it stands. */
function actions(w: Work): { label: string; href: string; icon: React.ReactNode; primary?: boolean }[] {
  const unit = w.unit ? [{ label: 'Căn 360°', href: `/ho-so-360?q=${encodeURIComponent(w.unit)}`, icon: <Building /> }] : [];
  if (w.kind === 'OVERDUE' || w.kind === 'DUE') return [{ label: 'Ghi nhắc nợ', href: `/tien-do-thanh-toan?q=${encodeURIComponent(w.unit ?? '')}`, icon: <PhoneCall />, primary: true }, { label: 'Công nợ HĐ', href: w.link, icon: <Wallet /> }, ...unit];
  if (w.kind === 'PROMISE') return [{ label: 'Ghi lần gọi mới', href: `/tien-do-thanh-toan?q=${encodeURIComponent(w.unit ?? '')}`, icon: <PhoneCall />, primary: true }, { label: 'Công nợ HĐ', href: w.link, icon: <Wallet /> }, ...unit];
  if (w.kind === 'CALL_BACK') return [{ label: 'Ghi tư vấn', href: '/nhat-ky-tu-van', icon: <PhoneCall />, primary: true }, { label: 'Hồ sơ khách', href: w.link, icon: <Eye /> }];
  if (w.kind === 'HANDOVER') return [{ label: 'Hồ sơ bàn giao', href: w.link, icon: <KeyRound />, primary: true }];
  if (w.kind === 'PLAN') return [{ label: 'Lập kế hoạch', href: w.link, icon: <ClipboardList />, primary: true }];
  return [{ label: 'Mở hồ sơ', href: w.link, icon: <ArrowRight />, primary: true }, ...unit];
}

/** Their «Việc của tôi» of Kinh doanh: urgent and due sales work with buttons to act, approvals, the signings of the week and a month calendar. */
export function SalesDayScreen({ name }: { name: string }) {
  const [all, setAll] = useState(true);
  const { data } = useData<Day>(`/api/sale/my-day?all=${all ? 1 : 0}`);
  const [approvals, setApprovals] = useState<{ items: Approval[]; total: number } | null>(null);
  const [tab, setTab] = useState<Tab>('urgent');
  const [kind, setKind] = useState('');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { api<{ items: Approval[]; total: number }>('/api/approvals?size=50').then(setApprovals, () => setApprovals({ items: [], total: 0 })); }, []);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const urgent = data?.items.filter((w) => w.level === 'r') ?? [];
  const todo = data?.items.filter((w) => w.level !== 'r') ?? [];
  const shown = tab === 'urgent' ? urgent : todo;
  const kinds = [...new Set(shown.map((w) => w.kind))];
  const rows = shown.filter((w) => !kind || w.kind === kind);
  const first = name.trim().split(/\s+/).slice(-1)[0] ?? '';
  const today = data?.today ?? iso(now);
  const todaySign = data?.signing.filter((s) => s.on === today).length ?? 0;
  const nApprove = approvals?.total ?? 0;
  const pick = (t: Tab) => { setTab(t); setKind(''); };
  return (
    <>
      <div className="mb-4">
        <p className="text-sm font-medium text-warning">{DOW[now.getDay()]}, {dmy(iso(now))} · {now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</p>
        <h1 className="text-2xl font-bold text-navy">{greet(now.getHours())}{first ? `, ${first}` : ''}!</h1>
        <p className="text-sm text-muted">
          {!data ? 'Đang tổng hợp việc hôm nay…' : <>{data.team ? 'Toàn phòng' : 'Hôm nay bạn'} có <b>{urgent.length}</b> việc gấp, <b>{todo.length}</b> việc cần làm{nApprove ? <>, <b>{nApprove}</b> hồ sơ chờ bạn duyệt</> : null}{todaySign ? <>, <b>{todaySign}</b> lịch ký hợp đồng</> : null}.</>}
        </p>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Việc gấp" value={String(urgent.length)} hint="quá hạn, cần xử lý ngay" icon={Flame} tone="danger" onClick={() => pick('urgent')} active={tab === 'urgent'} />
        <StatCard label="Việc cần làm" value={String(todo.length)} hint="sắp đến hạn" icon={ListChecks} tone="warning" onClick={() => pick('todo')} active={tab === 'todo'} />
        <StatCard label="Chờ tôi duyệt" value={String(nApprove)} hint="hồ sơ đang chờ quyết định" icon={Stamp} tone="info" onClick={() => pick('approve')} active={tab === 'approve'} />
        <StatCard label="Lịch ký 7 ngày" value={String(data?.signing.length ?? 0)} hint={todaySign ? `${todaySign} lịch hôm nay` : 'không có lịch hôm nay'} icon={CalendarCheck} tone="success" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <Card>
          <div className="flex flex-wrap items-center gap-3 px-4 pt-2">
            <Tabs value={tab} onChange={pick} tabs={[{ value: 'urgent', label: 'Việc gấp', count: urgent.length }, { value: 'todo', label: 'Cần làm', count: todo.length }, { value: 'approve', label: 'Chờ tôi duyệt', count: nApprove }]} />
            <span className="grow" />
            {data?.head && <Checkbox checked={all} onChange={setAll}>Toàn phòng</Checkbox>}
          </div>
          <CardContent>
            {tab !== 'approve' && kinds.length > 1 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {[['', 'Tất cả', shown.length] as const, ...kinds.map((k) => [k, data!.kinds[k] ?? k, shown.filter((w) => w.kind === k).length] as const)].map(([k, l, n]) => (
                  <button key={k} type="button" onClick={() => setKind(k)} className={cn('rounded-full border px-3 py-1 text-sm', kind === k ? 'border-primary bg-primary-soft text-primary' : 'border-border text-text-2 hover:bg-surface-2')}>{l} <b>{n}</b></button>
                ))}
              </div>
            )}
            {tab === 'approve' ? (
              !approvals ? <Skeleton className="h-32" /> : approvals.items.length ? (
                <div className="divide-y divide-border">
                  {approvals.items.map((a) => (
                    <div key={a.id} className="flex items-center gap-3 py-2.5">
                      <Stamp className="size-4 text-info" />
                      <div className="min-w-0 flex-1"><div className="truncate">{a.title}</div><div className="text-xs text-muted">{a.rule.name} · {a.createdBy.fullName}</div></div>
                      <Button size="sm" variant="primary" asChild><Link href={`/phe-duyet/${a.id}`}>Xem và duyệt</Link></Button>
                    </div>
                  ))}
                </div>
              ) : <p className="py-10 text-center text-sm text-muted">Không có hồ sơ chờ bạn duyệt</p>
            ) : !data ? <Skeleton className="h-48" /> : rows.length ? (
              <div className="divide-y divide-border">
                {rows.slice(0, 80).map((w, i) => (
                  <div key={`${w.kind}-${i}`} className="flex flex-wrap items-center gap-3 py-2.5">
                    <span className={cn('size-2.5 shrink-0 rounded-full', w.level === 'r' ? 'bg-danger' : w.level === 'a' ? 'bg-warning' : 'bg-info')} />
                    <div className="min-w-0 flex-1">
                      <div>{w.text}</div>
                      <div className="text-xs text-muted">{data.kinds[w.kind]}{w.who ? ` · ${w.who}` : ''}{w.due ? <> · <span className={w.level === 'r' ? 'text-danger' : ''}>{when(w.due, today)}</span></> : null}</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {actions(w).map((a) => <Button key={a.label} size="sm" variant={a.primary ? 'primary' : undefined} asChild><Link href={a.href}>{a.icon}{a.label}</Link></Button>)}
                    </div>
                  </div>
                ))}
                {rows.length > 80 && <p className="pt-2 text-xs text-muted">Còn {rows.length - 80} việc nữa — lọc theo nhóm ở trên để xem</p>}
              </div>
            ) : <p className="py-10 text-center text-sm text-muted">{tab === 'urgent' ? 'Không có việc gấp' : 'Không có việc cần làm'}</p>}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Lịch ký 7 ngày tới" actions={<Button size="sm" variant="ghost" asChild><Link href="/lich-ky-hop-dong" aria-label="Mở Lịch ký"><ArrowRight /></Link></Button>} />
            <CardContent>
              {data?.signing.length ? data.signing.slice(0, 8).map((s) => (
                <Link key={s.id} href={`/hop-dong-ban/${s.id}`} className="block border-b border-border py-2 text-sm last:border-0">
                  <b>{s.on === today ? 'Hôm nay' : dmy(s.on).slice(0, 5)}</b> · {s.unit} · {s.customer}
                  <div className="text-xs text-muted">{[s.number, s.place].filter(Boolean).join(' · ')}</div>
                </Link>
              )) : <p className="text-sm text-muted">Không có lịch ký trong 7 ngày tới</p>}
            </CardContent>
          </Card>
          <MonthCalendar today={today} items={data?.items ?? []} signing={data?.signing ?? []} />
        </div>
      </div>
    </>
  );
}

function MonthCalendar({ today, items, signing }: { today: string; items: Work[]; signing: Day['signing'] }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { setMonth(today.slice(0, 7)); }, [today]);
  const cells = useMemo(() => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const off = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const n = new Date(y, m, 0).getDate();
    return [...Array(Math.ceil((off + n) / 7) * 7)].map((_, i) => iso(new Date(y, m - 1, i - off + 1)));
  }, [month]);
  const move = (k: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; setMonth(iso(new Date(y, m - 1 + k, 1)).slice(0, 7)); };
  const dayItems = picked ? items.filter((w) => w.due === picked) : [];
  const daySign = picked ? signing.filter((s) => s.on === picked) : [];
  return (
    <Card>
      <CardHeader title="Lịch" actions={<Button size="sm" variant="ghost" onClick={() => { setMonth(today.slice(0, 7)); setPicked(today); }}>Hôm nay</Button>} />
      <CardContent>
        <div className="mb-2 flex items-center justify-between">
          <Button size="sm" variant="ghost" aria-label="Tháng trước" onClick={() => move(-1)}><ChevronLeft /></Button>
          <b className="text-sm">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</b>
          <Button size="sm" variant="ghost" aria-label="Tháng sau" onClick={() => move(1)}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w, i) => <span key={w} className={cn('font-semibold', i > 4 ? 'text-danger' : 'text-muted')}>{w}</span>)}
          {cells.map((d, i) => {
            const a = items.filter((w) => w.due === d);
            const s = signing.some((x) => x.on === d);
            return (
              <button key={d} type="button" onClick={() => setPicked(d)} className={cn('flex h-9 flex-col items-center justify-center rounded-md text-sm', d.slice(0, 7) !== month && 'text-muted opacity-50', i % 7 > 4 && 'text-danger', d === today && 'bg-primary font-bold text-primary-foreground', d === picked && d !== today && 'ring-1 ring-primary')}>
                {Number(d.slice(8))}
                <span className="flex gap-0.5">{a.some((w) => w.level === 'r') ? <i className="size-1 rounded-full bg-danger" /> : a.length ? <i className="size-1 rounded-full bg-warning" /> : null}{s && <i className="size-1 rounded-full bg-info" />}</span>
              </button>
            );
          })}
        </div>
        {picked ? (
          <div className="mt-3 text-sm">
            <p className="font-semibold">{DOW[new Date(picked).getDay()]}, {dmy(picked)}</p>
            {daySign.map((s) => <p key={s.id}><Badge tone="info">Ký</Badge> {s.number} · {s.unit} · {s.customer}</p>)}
            {dayItems.slice(0, 6).map((w, i) => <p key={i} className="truncate">{w.text}</p>)}
            {!daySign.length && !dayItems.length && <p className="text-muted">Không có việc đến hạn / lịch ký</p>}
          </div>
        ) : (
          <div className="mt-3 flex justify-center gap-4 text-xs text-muted">
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-danger" />việc gấp</span>
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-warning" />đến hạn</span>
            <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-info" />lịch ký</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
