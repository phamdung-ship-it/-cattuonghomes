'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, CHART_COLORS, DataTable, DatePicker, DonutChart, Field, MultiSelect, PageHeader, Skeleton, StatCard, Tabs, useData, type Column } from '@home/ui';
import { Bell, Inbox, UserMinus, UserPlus, Users, UsersRound } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { vnDate } from '@/lib/schedule';
import { StaffReportsScreen } from './staff-reports-screen';

interface Person {
  userId: string; name: string; code: string; position: string; department: string; joinedOn: string | null; probationUntil: string | null; leftOn: string | null; birthMonth: number | null;
  state: 'ACTIVE' | 'PROBATION' | 'LEAVING' | 'LEFT'; contract: { kind: string; endsOn: string | null } | null; contractEnding: boolean; certificatesExpiring: number; missing: string[];
}
type Alert = 'missing' | 'contract' | 'probation' | 'certificate' | 'birthday';
type Mode = 'month' | 'quarter' | 'year';

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const inStaff = (p: Person, d: string) => !!p.joinedOn && p.joinedOn <= d && (!p.leftOn || p.leftOn > d);

const ALERTS: { key: Alert; label: string; test: (p: Person, t: string) => boolean }[] = [
  { key: 'missing', label: 'Hồ sơ thiếu', test: (p) => p.missing.length > 0 },
  { key: 'contract', label: 'HĐ sắp hết hạn', test: (p) => p.contractEnding },
  { key: 'probation', label: 'Sắp hết thử việc', test: (p, t) => p.state === 'PROBATION' && !!p.probationUntil && p.probationUntil <= addDays(t, 30) },
  { key: 'certificate', label: 'Chứng chỉ sắp hết hạn', test: (p) => p.certificatesExpiring > 0 },
  { key: 'birthday', label: 'Sinh nhật trong tháng', test: (p, t) => p.birthMonth === Number(t.slice(5, 7)) },
];

/** «Tổng quan Nhân sự» of the Khối's HCNS app: alerts, period, filter, movement and make-up charts; the monthly reports are its second view. */
export function HrOverview({ canDraft }: { canDraft: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const reports = params.get('xem') === 'bao-cao' || params.has('kind') || params.has('id');
  const switcher = (
    <Tabs className="mb-4" value={reports ? 'reports' : 'overview'} onChange={(v) => router.replace(v === 'reports' ? '/bao-cao-nhan-su?xem=bao-cao' : '/bao-cao-nhan-su')}
      tabs={[{ value: 'overview', label: 'Tổng quan' }, { value: 'reports', label: 'Danh sách báo cáo' }]} />
  );
  if (reports) return <StaffReportsScreen canDraft={canDraft} switcher={switcher} />;
  return <Overview switcher={switcher} />;
}

function Overview({ switcher }: { switcher: ReactNode }) {
  const router = useRouter();
  const t = today();
  const y = Number(t.slice(0, 4));
  const { data } = useData<Person[]>('/api/staff');
  const [mode, setMode] = useState<Mode>('month');
  const [from, setFrom] = useState(`${t.slice(0, 7)}-01`);
  const [to, setTo] = useState(lastDay(y, Number(t.slice(5, 7))));
  const [depts, setDepts] = useState<string[]>([]);
  const [alert, setAlert] = useState<Alert | null>(null);
  const range = (f: string, l: string) => { setFrom(f); setTo(l); };
  const pickMode = (m: Mode) => {
    setMode(m);
    const mo = Number(t.slice(5, 7));
    if (m === 'year') range(`${y}-01-01`, `${y}-12-31`);
    else if (m === 'quarter') { const q = Math.ceil(mo / 3); range(`${y}-${pad(q * 3 - 2)}-01`, lastDay(y, q * 3)); }
    else range(`${y}-${pad(mo)}-01`, lastDay(y, mo));
  };
  if (!data) return <><PageHeader title="Tổng quan Nhân sự" />{switcher}<Skeleton className="h-96" /></>;
  const people = data.filter((p) => !depts.length || depts.includes(p.department));
  const before = addDays(from, -1);
  const begin = people.filter((p) => inStaff(p, before));
  const joined = people.filter((p) => p.joinedOn && p.joinedOn >= from && p.joinedOn <= to);
  const left = people.filter((p) => p.leftOn && p.leftOn >= from && p.leftOn <= to);
  const end = people.filter((p) => inStaff(p, to));
  const working = people.filter((p) => p.state !== 'LEFT');
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 6 + i, 1)); return d.toISOString().slice(0, 7); });
  const flow = months.map((m) => ({ m: `${m.slice(5)}/${m.slice(2, 4)}`, inc: people.filter((p) => p.joinedOn?.startsWith(m)).length, dec: people.filter((p) => p.leftOn?.startsWith(m)).length }));
  const byDept = Object.entries(end.reduce<Record<string, number>>((a, p) => ({ ...a, [p.department || 'Chưa xếp bộ phận']: (a[p.department || 'Chưa xếp bộ phận'] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const alertRows = alert ? working.filter((p) => ALERTS.find((a) => a.key === alert)!.test(p, t)) : [];
  const cols: Column<Person>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (p) => p.code },
    { id: 'name', header: 'Họ tên', cell: (p) => <div><div className="font-medium text-navy">{p.name}</div><div className="text-xs text-muted">{p.position}</div></div>, value: (p) => p.name },
    { id: 'dept', header: 'Bộ phận', value: (p) => p.department },
    { id: 'what', header: 'Chi tiết', value: (p) => (alert === 'missing' ? `Thiếu ${p.missing.join(', ')}` : alert === 'contract' ? `HĐ đến ${p.contract?.endsOn ? vnDate(p.contract.endsOn) : ''}` : alert === 'probation' ? `Thử việc đến ${p.probationUntil ? vnDate(p.probationUntil) : ''}` : alert === 'certificate' ? `${p.certificatesExpiring} chứng chỉ` : `Tháng ${p.birthMonth}`) },
  ];
  return (
    <>
      <PageHeader title="Tổng quan Nhân sự" description="Mọi pháp nhân" />
      {switcher}
      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-center gap-2 py-3">
          <Tabs value={mode} onChange={pickMode} tabs={[{ value: 'month', label: 'Tháng' }, { value: 'quarter', label: 'Quý' }, { value: 'year', label: 'Năm' }]} />
          {mode === 'month' && Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <Button key={m} size="sm" variant={from === `${y}-${pad(m)}-01` && to === lastDay(y, m) ? 'primary' : 'ghost'} onClick={() => range(`${y}-${pad(m)}-01`, lastDay(y, m))}>{m}</Button>
          ))}
          {mode === 'quarter' && [1, 2, 3, 4].map((q) => (
            <Button key={q} size="sm" variant={from === `${y}-${pad(q * 3 - 2)}-01` ? 'primary' : 'ghost'} onClick={() => range(`${y}-${pad(q * 3 - 2)}-01`, lastDay(y, q * 3))}>Quý {q}</Button>
          ))}
          <span className="grow" />
          <Button size="sm" onClick={() => router.push('/phe-duyet')}><Inbox />Chứng từ chờ duyệt</Button>
        </CardContent>
      </Card>
      <Card className="mb-4">
        <CardHeader title="Cảnh báo cần xử lý" actions={<Bell className="size-4 text-warning" />} />
        <CardContent className="flex flex-wrap items-center gap-2 py-3">
          {ALERTS.map((a) => {
            const n = working.filter((p) => a.test(p, t)).length;
            return (
              <Button key={a.key} size="sm" variant={alert === a.key ? 'primary' : 'secondary'} onClick={() => setAlert(alert === a.key ? null : a.key)}>
                <b className={n ? 'text-warning' : 'text-muted'}>{n}</b>{a.label}
              </Button>
            );
          })}
          <span className="text-sm text-muted">Bấm để xem danh sách</span>
        </CardContent>
        {/* read only: a row opens the person's record. */}
        {alert && <CardContent className="pt-0"><DataTable columns={cols} rows={alertRows} paging="local" rowKey={(p) => p.userId} onRowClick={(p) => router.push(`/ho-so-nhan-su/${p.userId}`)} emptyText="Không có ai" /></CardContent>}
      </Card>
      <Card className="mb-4">
        <CardContent className="grid gap-3 py-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Từ ngày" htmlFor="ns-from"><DatePicker id="ns-from" value={from} onChange={setFrom} /></Field>
          <Field label="Đến ngày" htmlFor="ns-to"><DatePicker id="ns-to" value={to} onChange={setTo} /></Field>
          <Field label="Bộ phận" htmlFor="ns-dept"><MultiSelect id="ns-dept" value={depts} onChange={setDepts} placeholder="Tất cả bộ phận" options={[...new Set(data.map((p) => p.department).filter(Boolean))].sort().map((d) => ({ value: d, label: d }))} /></Field>
        </CardContent>
      </Card>
      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Biến động nhân sự" />
          <CardContent>
            <BarsChart data={flow} x="m" height={220} series={[{ key: 'inc', label: 'Tuyển mới', color: CHART_COLORS[1] }, { key: 'dec', label: 'Nghỉ việc', color: CHART_COLORS[3] }]} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Cơ cấu nhân sự" description={`Khối Home theo bộ phận · ${end.length} người`} />
          <CardContent>
            <DonutChart data={byDept.map(([label, value]) => ({ label, value }))} total={{ value: String(end.length), label: 'Nhân viên' }} />
          </CardContent>
        </Card>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Số lượng nhân viên đầu kỳ" value={String(begin.length)} icon={Users} tone="success" />
        <StatCard label="Số lượng nhân viên tăng" value={String(joined.length)} icon={UserPlus} tone="info" />
        <StatCard label="Số lượng nhân viên giảm" value={String(left.length)} icon={UserMinus} tone="danger" />
        <StatCard label="Số lượng nhân viên cuối kỳ" value={String(end.length)} icon={UsersRound} tone="neutral" />
      </div>
    </>
  );
}
