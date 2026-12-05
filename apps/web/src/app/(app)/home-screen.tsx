'use client';

import { api, Badge, Card, CardContent, CardHeader, cn, DataTable, formatMoney, ModuleTile, RowAction, Sheet, Skeleton, toast, type AppModule, type Tone } from '@home/ui';
import { ArrowRight, BadgeCheck, Banknote, Building2, Gavel, Headset, Scale, UserPlus, CalendarClock, CalendarDays, CheckCircle2, ClipboardCheck, FileSpreadsheet, FileUp, Fingerprint, Gauge, HandCoins, History, Landmark, ListTodo, LogIn, LogOut, NotebookPen, Receipt, Target, TriangleAlert, Users, Wallet, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { PayForm } from '@/components/pay-form';
import { useRecent } from '@/components/recent-pages';
import { STAGES } from '@/lib/catalog';
import { vnDate } from '@/lib/schedule';
import { type MyTask, type MyTasks } from '@/lib/tasks';

interface Approval { id: string; title: string; amount: string; createdAt: string; rule: { name: string }; createdBy: { fullName: string } }
interface Work { kind: string; id: string; group: string; title: string; detail: string; amount: string | null; createdAt: string; link: string }
interface Khoi { projects: { code: string; name: string; stage: string; next: { code: string | null; on: string } | null; blocked: unknown[]; overdue: number }[] }
interface Finance { payable: { count: number; amount: string; late: number }; waiting: { count: number; amount: string } }
interface Payable { id: string; code: string; payee: string; purpose: string; dueOn: string; amount: string; paid: string; left: string; carried: boolean }
interface Waiting { key: string; group: string; title: string; detail: string; amount: string | null; at: string; link: string }
interface Punch { kind: 'IN' | 'OUT'; at: string; offSite: boolean }
interface Calendar { planned: { seriesId: string; date: string; title: string; startsAt: string }[]; meetings: { id: string; heldOn: string; startsAt: string; title: string; status: string }[] }
interface MeetingTask { id: string; content: string; meeting: string; meetingId: string; dueOn: string | null; doneAt: string | null; overdue: boolean; mine: boolean }
type Kind = 'late' | 'approve' | 'today';
interface Todo { key: string; kind: Kind; when: string; sort: string; title: string; detail: string; amount?: string | null; link: string }
const KIND: Record<Kind, { tone: Tone; icon: ReactNode }> = {
  late: { tone: 'danger', icon: <TriangleAlert className="size-4" /> },
  approve: { tone: 'warning', icon: <BadgeCheck className="size-4" /> },
  today: { tone: 'info', icon: <CalendarDays className="size-4" /> },
};
const FILTERS: { value: Kind | 'all'; label: string }[] = [{ value: 'all', label: 'Tất cả' }, { value: 'late', label: 'Quá hạn' }, { value: 'approve', label: 'Chờ tôi xử lý' }, { value: 'today', label: 'Hôm nay' }];

const OPEN = new Set(['overdue', 'stuck', 'doing', 'todo']);
const vnNow = () => new Date(Date.now() + 7 * 3_600_000);
const todayIso = () => vnNow().toISOString().slice(0, 10);
const longDate = () => new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
const greeting = () => { const h = vnNow().getUTCHours(); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
const entry = (m: AppModule) => m.items.find((i) => !i.hidden)?.href;

const TILE: Record<string, string> = {
  info: 'bg-info-soft text-info', success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger', violet: 'bg-violet-soft text-violet', neutral: 'bg-surface-2 text-muted',
};

/** The everyday actions of each role, the most specific first; eight at most, two columns of four. */
const SHORTCUTS: { label: string; hint: string; href: string; icon: LucideIcon; tone: Tone; perms: string[] | null }[] = [
  { label: 'Ghi nhật ký', hint: 'Nhật ký công trường hôm nay', href: '/nhat-ky-cong-truong?new=1', icon: NotebookPen, tone: 'info', perms: ['pm.site'] },
  { label: 'Yêu cầu nghiệm thu', hint: 'Gửi giám sát kiểm tra', href: '/nghiem-thu?new=1', icon: ClipboardCheck, tone: 'success', perms: ['pm.site'] },
  { label: 'Lập đợt thanh toán', hint: 'Từ nghiệm thu đã ký', href: '/thanh-toan', icon: Receipt, tone: 'warning', perms: ['pm.payments'] },
  { label: 'Nạp tài liệu', hint: 'Máy đọc và xếp vào hồ sơ', href: '/hop-nap', icon: FileUp, tone: 'violet', perms: ['pm.dossier', 'pm.intake'] },
  { label: 'Bảng hàng', hint: 'Căn còn bán, giữ chỗ', href: '/bang-hang', icon: Building2, tone: 'info', perms: ['sale.deal', 'sale.agent'] },
  { label: 'Khách tiềm năng', hint: 'Khách mới cần gọi', href: '/lead', icon: UserPlus, tone: 'violet', perms: ['sale.crm', 'sale.agent'] },
  { label: 'Thu tiền', hint: 'Ghi nhận, đối soát sao kê', href: '/thu-tien', icon: Wallet, tone: 'success', perms: ['sale.receipts'] },
  { label: 'Yêu cầu, khiếu nại', hint: 'Phiếu của khách hàng', href: '/cham-soc-khach-hang', icon: Headset, tone: 'warning', perms: ['sale.care'] },
  { label: 'Rà soát trước ký', hint: 'Hợp đồng chờ ý kiến pháp lý', href: '/ra-soat-phap-ly', icon: Scale, tone: 'violet', perms: ['legal.review'] },
  { label: 'Vụ việc', hint: 'Tranh chấp, khiếu nại', href: '/tranh-chap', icon: Gavel, tone: 'danger', perms: ['legal.cases'] },
  { label: 'Chi tiền', hint: 'Khoản đã duyệt chờ chi', href: '/chi-tien', icon: Wallet, tone: 'success', perms: ['fin.pay'] },
  { label: 'Nhập đề nghị chi', hint: 'Từ tệp Excel', href: '/de-nghi-chi', icon: FileSpreadsheet, tone: 'info', perms: ['fin.pay'] },
  { label: 'Ngân sách', hint: 'Theo dự án, gói, nhóm chi phí', href: '/ngan-sach', icon: Landmark, tone: 'violet', perms: ['fin.budget'] },
  { label: 'Dòng tiền', hint: '12 tháng tới', href: '/dong-tien', icon: HandCoins, tone: 'warning', perms: ['fin.cash'] },
  { label: 'BSC Khối', hint: 'Thẻ điểm quý', href: '/bsc', icon: Gauge, tone: 'danger', perms: ['ops.bsc'] },
  { label: 'Bảng công', hint: 'Xác nhận công tháng', href: '/bang-cong', icon: CalendarClock, tone: 'info', perms: ['ops.payroll'] },
  { label: 'Lịch họp', hint: 'Họp định kỳ và biên bản', href: '/lich-hop', icon: CalendarDays, tone: 'violet', perms: ['ops.meetings'] },
  { label: 'Lập đề nghị chi', hint: 'Tạm ứng, thanh toán', href: '/de-nghi-chi?new=1', icon: Banknote, tone: 'warning', perms: null },
  { label: 'Công việc của tôi', hint: 'Việc được giao, hạn xử lý', href: '/nhiem-vu', icon: ListTodo, tone: 'info', perms: null },
  { label: 'KPI quý của tôi', hint: 'Số liệu quý này', href: '/kpi-cua-toi', icon: Target, tone: 'danger', perms: null },
];

/** Home after sign-in: the day at a glance (punch, meetings, what is due), what waits for this person, the projects, the way into each subsystem. */
export function HomeScreen({ name, hasSeat, finance, perms, admin, modules }: { name: string; hasSeat: boolean; finance: boolean; perms: string[]; admin: boolean; modules: AppModule[] }) {
  const router = useRouter();
  const [tasks, setTasks] = useState<MyTask[]>();
  const [waiting, setWaiting] = useState<{ rows: Waiting[]; total: number }>();
  const [khoi, setKhoi] = useState<Khoi>();
  const [fin, setFin] = useState<Finance>();
  const [payable, setPayable] = useState<Payable[]>();
  const [paying, setPaying] = useState<Payable | null>(null);
  const [punches, setPunches] = useState<Punch[]>();
  const [calendar, setCalendar] = useState<Calendar>();
  const [meetingTasks, setMeetingTasks] = useState<MeetingTask[]>();
  const [punching, setPunching] = useState(false);
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const recent = useRecent();
  const payer = admin || perms.includes('fin.pay');

  const loadPayable = useCallback(() => { if (payer) void api<{ items: Payable[] }>(`/api/finance/payouts?month=${todayIso().slice(0, 7)}`).then((r) => setPayable(r.items.slice(0, 5)), () => setPayable([])); }, [payer]);
  const loadPunches = useCallback(() => api<{ today: Punch[] }>('/api/attendance/me').then((r) => setPunches(r.today), () => setPunches([])), []);
  useEffect(() => {
    if (hasSeat) void api<MyTasks>('/api/tasks/mine').then((r) => setTasks(r.lines.filter((t) => OPEN.has(t.status))), () => setTasks([]));
    void Promise.all([
      api<{ items: Approval[]; total: number }>('/api/approvals?size=50').catch(() => ({ items: [], total: 0 })),
      api<Work[]>('/api/my-work').catch(() => []),
    ]).then(([a, w]) => setWaiting({
      total: a.total + w.length,
      rows: [
        ...w.map((x) => ({ key: `${x.kind}-${x.id}`, group: x.group, title: x.title, detail: x.detail, amount: x.amount, at: x.createdAt, link: x.link })),
        ...a.items.map((x) => ({ key: x.id, group: x.rule.name, title: x.title, detail: x.createdBy.fullName, amount: Number(x.amount) ? x.amount : null, at: x.createdAt, link: `/phe-duyet/${x.id}` })),
      ],
    }));
    void api<Khoi>('/api/khoi/overview').then(setKhoi, () => setKhoi({ projects: [] }));
    void loadPunches();
    void api<Calendar>(`/api/ops-meetings?month=${todayIso().slice(0, 7)}`).then(setCalendar, () => setCalendar({ planned: [], meetings: [] }));
    void api<{ tasks: MeetingTask[] }>('/api/ops-meetings/register').then((r) => setMeetingTasks(r.tasks.filter((t) => t.mine && !t.doneAt)), () => setMeetingTasks([]));
    if (finance) void api<Finance>('/api/finance/overview').then(setFin, () => undefined);
    loadPayable();
  }, [hasSeat, finance, loadPayable, loadPunches]);

  async function punch(kind: 'IN' | 'OUT') {
    setPunching(true);
    const where = await new Promise<{ lat?: number; lng?: number; accuracyM?: number }>((resolve) => {
      if (!navigator.geolocation) return resolve({});
      navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }), () => resolve({}), { timeout: 8_000, maximumAge: 30_000 });
    });
    try {
      const r = await api<{ offSite: boolean }>('/api/attendance/punch', { method: 'POST', body: { kind, ...where } });
      (r.offSite ? toast.warning : toast.success)(`Đã chấm ${kind === 'IN' ? 'vào' : 'ra'}${r.offSite ? ', ngoài địa điểm chấm công' : ''}`);
      await loadPunches();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPunching(false);
    }
  }

  const today = todayIso();
  const meetingsToday = calendar ? [
    ...calendar.meetings.filter((m) => m.heldOn === today).map((m) => ({ key: m.id, startsAt: m.startsAt, title: m.title, link: `/lich-hop/bien-ban?id=${m.id}`, done: m.status === 'ISSUED' })),
    ...calendar.planned.filter((p) => p.date === today).map((p) => ({ key: `${p.seriesId}`, startsAt: p.startsAt, title: p.title, link: '/lich-hop', done: false })),
  ] : [];
  const lateTasks = (tasks ?? []).filter((t) => t.status === 'overdue' || t.status === 'stuck');
  const dueToday = (tasks ?? []).filter((t) => t.endsOn === today && !lateTasks.includes(t));
  const lateMeetingTasks = (meetingTasks ?? []).filter((t) => t.dueOn && t.dueOn <= today);
  // One list in the order things should be done: what is late, then what waits for this person's decision, then today.
  const todo: Todo[] = [
    ...lateTasks.map((t) => ({ key: `t-${t.id}`, kind: 'late' as Kind, when: t.status === 'stuck' ? 'Vướng mắc' : 'Quá hạn', sort: `0${t.endsOn ?? ''}`, title: t.name, detail: `${t.project.code} · ${t.lot?.code ?? 'Toàn dự án'}${t.endsOn ? ` · hạn ${vnDate(t.endsOn)}` : ''}`, link: '/nhiem-vu' })),
    ...lateMeetingTasks.map((t) => ({ key: `a-${t.id}`, kind: (t.overdue ? 'late' : 'today') as Kind, when: t.overdue ? 'Quá hạn' : 'Hôm nay', sort: `${t.overdue ? 0 : 2}${t.dueOn}`, title: t.content, detail: `Việc sau họp · ${t.meeting}`, link: `/lich-hop/bien-ban?id=${t.meetingId}` })),
    ...(waiting?.rows ?? []).map((w) => ({ key: `w-${w.key}`, kind: 'approve' as Kind, when: 'Chờ xử lý', sort: `1${w.at}`, title: w.title, detail: `${w.group} · ${w.detail}`, amount: w.amount, link: w.link })),
    // A payment due today or earlier is work for the payer, so it counts here too, not only in the table below.
    ...(payer ? payable ?? [] : []).filter((p) => p.carried || p.dueOn <= today).map((p) => ({ key: `p-${p.id}`, kind: (p.dueOn < today || p.carried ? 'late' : 'today') as Kind, when: p.dueOn < today || p.carried ? 'Quá hạn' : 'Hôm nay', sort: `${p.dueOn < today || p.carried ? 0 : 2}${p.dueOn}`, title: `Chi ${p.code} · ${p.payee}`, detail: `Còn phải chi ${formatMoney(Number(p.left))}`, link: `/de-nghi-chi/${p.id}` })),
    ...meetingsToday.map((m) => ({ key: `m-${m.key}`, kind: 'today' as Kind, when: m.startsAt || 'Trong ngày', sort: `2${m.startsAt}`, title: m.title, detail: m.done ? 'Cuộc họp hôm nay · đã có biên bản' : 'Cuộc họp hôm nay', link: m.link })),
    ...dueToday.map((t) => ({ key: `d-${t.id}`, kind: 'today' as Kind, when: 'Đến hạn', sort: `3${t.name}`, title: t.name, detail: `${t.project.code} · ${t.lot?.code ?? 'Toàn dự án'}`, link: '/nhiem-vu' })),
  ].sort((x, y) => x.sort.localeCompare(y.sort));
  const todoReady = !!(calendar && meetingTasks && waiting && (!hasSeat || tasks));
  const shown = filter === 'all' ? todo : todo.filter((t) => t.kind === filter);
  const projects = khoi?.projects ?? [];
  const subsystems = modules.filter((m) => m.group === 'Phân hệ');
  const shortcuts = SHORTCUTS.filter((s) => !s.perms || admin || s.perms.some((p) => perms.includes(p))).slice(0, 8);
  const lastIn = punches?.find((p) => p.kind === 'IN');
  const lastOut = punches?.find((p) => p.kind === 'OUT');
  const overdueCount = lateTasks.length + lateMeetingTasks.filter((t) => t.overdue).length;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
      <section className="bg-hero relative overflow-hidden rounded-2xl p-5 text-rail-strong shadow-card sm:p-7">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rail-heading">{longDate()}</p>
            <p className="mt-2 text-rail-text">{greeting()},</p>
            <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{name}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-rail-line bg-rail-hover px-3 py-1.5 text-sm text-rail-text">
                <Fingerprint className="size-4 text-rail-accent" />
                {!punches ? 'Đang xem chấm công…' : lastIn ? `Đã chấm vào ${hm(lastIn.at)}${lastOut ? ` · ra ${hm(lastOut.at)}` : ''}` : 'Hôm nay chưa chấm công'}
              </span>
              {punches && !lastOut && (lastIn
                ? <button type="button" disabled={punching} onClick={() => punch('OUT')} className="bg-primary-grad inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold text-primary-grad-foreground disabled:opacity-60"><LogOut className="size-4" />Chấm ra</button>
                : <button type="button" disabled={punching} onClick={() => punch('IN')} className="bg-primary-grad inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold text-primary-grad-foreground disabled:opacity-60"><LogIn className="size-4" />Chấm vào</button>)}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <HeroStat value={waiting?.total} label="Chờ tôi duyệt" icon={BadgeCheck} href="/phe-duyet" accent={!!waiting?.total} />
            <HeroStat value={todoReady ? overdueCount : undefined} label="Việc quá hạn" icon={TriangleAlert} href="/nhiem-vu" accent={overdueCount > 0} />
            <HeroStat value={calendar ? meetingsToday.length : undefined} label="Họp hôm nay" icon={Users} href="/lich-hop" />
          </div>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Việc cần làm" description={todoReady ? (todo.length ? `${todo.length} việc, việc gấp lên đầu` : undefined) : undefined} actions={<Link href="/phe-duyet" className="inline-flex items-center gap-1 text-sm text-link">Hộp duyệt<ArrowRight className="size-4" /></Link>} />
          <CardContent>
            <div className="mb-3 flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const n = f.value === 'all' ? todo.length : todo.filter((t) => t.kind === f.value).length;
                return (
                  <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition', filter === f.value ? 'border-primary bg-blue-soft font-semibold text-navy' : 'border-border text-muted hover:border-border-strong')}>
                    {f.label}<span className={cn('rounded-full px-1.5 text-xs tabular-nums', n && f.value === 'late' ? 'bg-danger-soft text-danger' : 'bg-surface-2')}>{todoReady ? n : '…'}</span>
                  </button>
                );
              })}
            </div>
            {!todoReady ? <Skeleton className="h-64" /> : !shown.length ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center text-muted"><CheckCircle2 className="size-8 text-success" />{filter === 'all' ? 'Không còn việc nào chờ bạn' : 'Không có việc nào ở mục này'}</div>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {shown.slice(0, 10).map((t) => (
                  <li key={t.key}>
                    <Link href={t.link} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-surface-2">
                      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', TILE[KIND[t.kind].tone])}>{KIND[t.kind].icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-navy">{t.title}</span>
                        <span className="block truncate text-sm text-muted">{t.detail}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                        <Badge tone={KIND[t.kind].tone}>{t.when}</Badge>
                        {t.amount && <span className="text-xs tabular-nums text-muted">{formatMoney(t.amount)}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {shown.length > 10 && <Link href={filter === 'approve' ? '/phe-duyet' : '/nhiem-vu'} className="mt-2 inline-flex items-center gap-1 text-sm text-link">Xem thêm {shown.length - 10} việc<ArrowRight className="size-4" /></Link>}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Truy cập nhanh" />
            <CardContent className="grid grid-cols-2 gap-2">
              {shortcuts.map((s) => (
                <Link key={s.href + s.label} href={s.href} className="flex items-center gap-2.5 rounded-lg border border-border p-2.5 transition hover:border-primary hover:bg-surface-2">
                  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', TILE[s.tone])}><s.icon className="size-4.5" /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-navy">{s.label}</span>
                    <span className="line-clamp-2 text-xs text-muted">{s.hint}</span>
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
          {recent.length > 0 && (
            <Card>
              <CardHeader title="Mở gần đây" />
              <CardContent className="flex flex-wrap gap-2">
                {recent.map((r) => (
                  <Link key={r.href} href={r.href} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-navy hover:border-primary hover:bg-surface-2" title={r.module}>
                    <History className="size-3.5 text-muted" />{r.label}
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-base font-semibold text-navy">Phân hệ</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {subsystems.map((m) => {
            const features = m.items.filter((i) => !i.hidden).slice(0, 6);
            const href = entry(m);
            return (
              <div key={m.key} data-module={m.key} className={cn('flex flex-col gap-3 rounded-xl border border-border bg-kpi p-4 shadow-card', m.soon && 'opacity-60')}>
                <Link href={href && !m.soon ? href : '#'} className="flex items-start gap-3">
                  <ModuleTile module={m} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-semibold text-navy">{m.title}{m.soon && <Badge tone="neutral">Sắp có</Badge>}</span>
                    <span className="line-clamp-1 text-sm text-muted">{m.desc}</span>
                  </span>
                </Link>
                {!m.soon && (
                  <div className="grid grid-cols-2 gap-1">
                    {features.map((i) => (
                      <Link key={i.href} href={i.href} className="flex items-center gap-2 truncate rounded-md px-2 py-1.5 text-sm text-navy hover:bg-surface-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted">
                        {i.icon}<span className="truncate">{i.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {projects.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-semibold text-navy">Dự án</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
            {projects.map((p) => (
              <Link key={p.code} href={`/tong-quan?project=${p.code}`} className="flex flex-col gap-3 rounded-xl border border-border bg-kpi p-4 shadow-card transition hover:-translate-y-0.5 hover:border-primary">
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-muted">{p.code} · {STAGES.find((x) => x.value === p.stage)?.label ?? p.stage}</span>
                    <span className="block truncate font-semibold text-navy">{p.name}</span>
                  </span>
                  {p.blocked.length > 0 && <Badge tone="danger">{p.blocked.length} gói bị chặn</Badge>}
                </span>
                <span className="flex items-center justify-between text-sm">
                  <span className="text-muted">{p.next ? `Mốc tới ${p.next.code ?? ''} · ${vnDate(p.next.on)}` : 'Chưa có mốc tới'}</span>
                  {p.overdue > 0 ? <span className="font-semibold text-danger">{p.overdue} việc trễ</span> : <span className="font-semibold text-success">Đúng hạn</span>}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {payer && (
        <Card>
          <CardHeader title="Khoản chờ chi trong tháng" description={fin ? `${fin.payable.count} khoản · ${formatMoney(fin.payable.amount)}${fin.payable.late ? ` · ${fin.payable.late} quá ngày cần chi` : ''}` : 'Tồn từ tháng trước lên đầu'} />
          <CardContent>
            {!payable ? <Skeleton className="h-40" /> : (
              <DataTable<Payable>
                columns={[
                  { id: 'p', header: 'Phiếu', cell: (p) => <span><b className="text-navy">{p.code}</b><span className="block text-xs text-muted">{p.payee}</span></span> },
                  { id: 'due', header: 'Ngày cần chi', kind: 'date', value: (p) => vnDate(p.dueOn) },
                  { id: 'left', header: 'Còn phải chi', kind: 'number', value: (p) => formatMoney(p.left) },
                  { id: 'c', header: 'Tồn', optional: true, kind: 'status', cell: (p) => (p.carried ? <Badge tone="danger">Tháng trước</Badge> : null) },
                  { id: 'act', header: '', kind: 'actions', cell: (p) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Thanh toán" icon={<Banknote />} onClick={() => setPaying(p)} /></span> },
                ]}
                rows={[...payable].sort((a, b) => Number(b.carried) - Number(a.carried))} paging="local"
                rowKey={(p) => p.id}
                onRowClick={(p) => router.push(`/de-nghi-chi/${p.id}`)}
                emptyText="Không còn khoản nào chờ chi"
              />
            )}
          </CardContent>
        </Card>
      )}
      <Sheet open={!!paying} onOpenChange={(v) => !v && setPaying(null)}>
        {paying && <PayForm spend={{ id: paying.id, code: paying.code, amount: paying.amount, paidAmount: paying.paid }} onDone={() => { setPaying(null); loadPayable(); }} />}
      </Sheet>

    </div>
  );
}

function HeroStat({ value, label, icon: Icon, href, accent }: { value: number | undefined; label: string; icon: LucideIcon; href: string; accent?: boolean }) {
  return (
    <Link href={href} className={cn('flex min-w-[6.5rem] flex-col gap-2 rounded-xl border p-3 transition hover:bg-rail-active sm:min-w-[9rem] sm:p-4', accent ? 'border-rail-accent bg-rail-active' : 'border-rail-line bg-rail-hover')}>
      <Icon className={cn('size-5', accent ? 'text-rail-accent' : 'text-rail-text')} />
      <span className="text-2xl font-bold tabular-nums sm:text-3xl">{value ?? '…'}</span>
      <span className="text-xs text-rail-text sm:text-sm">{label}</span>
    </Link>
  );
}
