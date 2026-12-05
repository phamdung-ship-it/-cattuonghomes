'use client';

import { api, Badge, Button, cn, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Skeleton, StatCard, Textarea, toast, useData, type Column } from '@home/ui';
import { Banknote, CalendarCheck, CalendarX, ChevronLeft, ChevronRight, LogIn, LogOut, Palmtree, Plus, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { days, REQUEST_KINDS, REQUEST_STATUS, shiftMonth, thisMonth, vnMonth, type RequestKind } from '@/lib/payroll';
import { vnDate } from '@/lib/schedule';
import { hm, MonthDays, type AttendanceDay } from '@/components/month-days';

interface Punch { id: string; kind: 'IN' | 'OUT'; at: string; offSite: boolean; place: string | null; distanceM: number | null }
interface Req { id: string; kind: RequestKind; label: string; fromDay: string; toDay: string; half: string | null; hours: number | null; reason: string; flag: string; status: string; createdAt: string }
interface Data {
  month: string; name: string; closed: boolean; remoteAllowed: boolean; places: number; today: Punch[]; days: AttendanceDay[];
  totals: { worked: number; trip: number; paidLeave: number; unpaidLeave: number; missing: number; otWeekday: number; otWeekend: number; otHoliday: number };
  leave: { entitled: number; carried: number; carryEnd: string | null; used: number; left: number }; requests: Req[];
}

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

function position(): Promise<{ lat?: number; lng?: number; accuracyM?: number }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({});
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }),
      () => resolve({}),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

/** OP-02: punch in and out from the phone, the person's month, leave balance and requests. */
export function AttendanceScreen() {
  const router = useRouter();
  const [month, setMonth] = useState(thisMonth());
  const { data, reload } = useData<Data>(`/api/attendance/me?month=${month}`);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);

  async function punch(kind: 'IN' | 'OUT') {
    setBusy(true);
    try {
      const r = await api<{ offSite: boolean; place: string | null; distanceM: number | null }>('/api/attendance/punch', { method: 'POST', body: { kind, ...(await position()) } });
      if (r.offSite) toast.warning(`Đã chấm ${kind === 'IN' ? 'vào' : 'ra'}, ngoài địa điểm chấm công${r.distanceM !== null ? ` (cách ${r.distanceM.toLocaleString('vi-VN')} m)` : ''}`);
      else toast.success(`Đã chấm ${kind === 'IN' ? 'vào' : 'ra'}${r.place ? ` tại ${r.place}` : ''}`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancel(r: Req) {
    if (!(await confirm(`Rút đơn ${r.label.toLowerCase()} ${vnDate(r.fromDay)}?`))) return;
    try { await api(`/api/attendance/requests/${r.id}/cancel`, { method: 'POST', body: {} }); toast.success('Đã rút đơn'); reload(); } catch (e) { toast.error((e as Error).message); }
  }

  const cols: Column<Req>[] = [
    { id: 'kind', header: 'Loại', value: (r) => r.label },
    { id: 'when', header: 'Ngày', value: (r) => `${vnDate(r.fromDay)}${r.toDay !== r.fromDay ? ` – ${vnDate(r.toDay)}` : ''}${r.half ? (r.half === 'AM' ? ' (sáng)' : ' (chiều)') : ''}${r.hours ? ` · ${r.hours} giờ` : ''}` },
    { id: 'reason', header: 'Lý do', value: (r) => r.reason },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status]!.tone}>{REQUEST_STATUS[r.status]!.label}</Badge> },
    { id: 'flag', header: 'Lưu ý', cell: (r) => (r.flag ? <span className="text-xs text-warning">{r.flag}</span> : null) },
    {
      id: 'row', header: '', kind: 'actions', cell: (r) => (
        <>
          {r.kind === 'TRIP' && r.status === 'APPROVED' && <RowAction label="Tạm ứng công tác phí" icon={<Banknote />} onClick={() => router.push(`/de-nghi-chi?${new URLSearchParams({ new: '1', kind: 'ADVANCE', payee: data!.name, dueOn: r.fromDay, purpose: `Tạm ứng công tác phí ${vnDate(r.fromDay)}${r.toDay !== r.fromDay ? ` – ${vnDate(r.toDay)}` : ''}: ${r.reason}` })}`)} />}
          {!data?.closed && (r.status === 'PENDING' || r.status === 'APPROVED') && <RowAction label="Rút đơn" icon={<Undo2 />} onClick={() => cancel(r)} />}
        </>
      ),
    },
  ];

  const t = data?.totals;
  return (
    <>
      <PageHeader title="Chấm công" actions={<Button size="sm" variant="primary" disabled={data?.closed} onClick={() => setAsking(today())}><Plus />Tạo đơn</Button>} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          {month === thisMonth() && (
            <div className="mb-4 flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <div className="font-semibold text-navy">Hôm nay {vnDate(today())}</div>
                <div className="text-muted">{data.today.length ? data.today.map((p) => `${p.kind === 'IN' ? 'Vào' : 'Ra'} ${hm(p.at)}${p.offSite ? ' (ngoài địa điểm)' : ''}`).join(' · ') : 'Chưa chấm công'}</div>
              </div>
              {data.today.some((p) => p.kind === 'OUT') ? null : data.today.some((p) => p.kind === 'IN')
                ? <Button size="lg" variant="primary" disabled={busy} onClick={() => punch('OUT')}><LogOut />Chấm ra</Button>
                : <Button size="lg" variant="primary" disabled={busy} onClick={() => punch('IN')}><LogIn />Chấm vào</Button>}
            </div>
          )}
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Công đi làm" value={days(t!.worked + t!.trip)} hint={t!.trip ? `Gồm ${days(t!.trip)} ngày công tác` : undefined} icon={CalendarCheck} tone="success" />
            <StatCard label="Nghỉ" value={days(t!.paidLeave + t!.unpaidLeave)} hint={t!.unpaidLeave ? `${days(t!.unpaidLeave)} ngày không lương` : undefined} icon={Palmtree} tone="info" />
            <StatCard label="Thiếu công" value={days(t!.missing)} hint={t!.missing ? 'Tạo đơn quên chấm công hoặc nghỉ' : undefined} icon={CalendarX} tone={t!.missing ? 'danger' : 'success'} />
            <StatCard label="Phép năm còn lại" value={days(data.leave.left)} hint={`${days(data.leave.entitled)} ngày trong năm${data.leave.carried ? `, ${days(data.leave.carried)} chuyển sang${data.leave.carryEnd && data.leave.carryEnd >= today() ? ` dùng đến ${vnDate(data.leave.carryEnd)}` : ''}` : ''}, đã dùng ${days(data.leave.used)}`} icon={Palmtree} tone="warning" />
          </div>
          <div className="mb-4 rounded-lg border border-border bg-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><ChevronLeft /></Button>
              <span className="font-semibold text-navy">{vnMonth(month)}{data.closed && <Badge tone="neutral" className="ml-2">Đã chốt công</Badge>}</span>
              <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><ChevronRight /></Button>
            </div>
            <MonthDays days={data.days} onPick={data.closed ? undefined : setAsking} />
          </div>
          <h2 className="mb-2 text-sm font-semibold text-navy">Đơn trong tháng</h2>
          <DataTable columns={cols} rows={data.requests} paging="local" rowKey={(r) => r.id} emptyText="Chưa có đơn nào" />
        </>
      )}
      <Dialog open={!!asking} onOpenChange={(v) => !v && setAsking(null)}>
        {asking && <RequestForm day={asking} remote={!!data?.remoteAllowed} onDone={() => { setAsking(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function RequestForm({ day, remote, onDone }: { day: string; remote: boolean; onDone: () => void }) {
  const [kind, setKind] = useState<RequestKind>('ANNUAL_LEAVE');
  const [fromDay, setFrom] = useState(day);
  const [toDay, setTo] = useState(day);
  const [half, setHalf] = useState('');
  const [hours, setHours] = useState('2');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const single = kind === 'OVERTIME' || kind === 'CORRECTION' || kind === 'REMOTE' || !!half;
  const leave = kind.endsWith('LEAVE');
  async function save() {
    setBusy(true);
    try {
      await api('/api/attendance/requests', { method: 'POST', body: { kind, fromDay, toDay: single ? fromDay : toDay, half: leave && half ? half : null, hours: kind === 'OVERTIME' ? Number(hours) : undefined, reason } });
      toast.success('Đã gửi đơn, trưởng bộ phận đã có thông báo');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Tạo đơn" footer={<Button variant="primary" disabled={busy || reason.trim().length < 2 || (!single && toDay < fromDay)} onClick={save}>Gửi đơn</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Loại đơn" htmlFor="kind"><Select id="kind" value={kind} options={remote ? REQUEST_KINDS : REQUEST_KINDS.filter((k) => k.value !== 'REMOTE')} onChange={(v) => setKind(v as RequestKind)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={single ? 'Ngày' : 'Từ ngày'} htmlFor="from"><DatePicker id="from" value={fromDay} onChange={setFrom} /></Field>
          {!single && <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={toDay} onChange={setTo} /></Field>}
          {kind === 'OVERTIME' && <Field label="Số giờ" htmlFor="hours"><Input id="hours" type="number" min={0.5} max={12} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} /></Field>}
          {leave && <Field label="Thời lượng" htmlFor="half"><Select id="half" value={half} options={[{ value: '', label: 'Cả ngày' }, { value: 'AM', label: 'Buổi sáng' }, { value: 'PM', label: 'Buổi chiều' }]} onChange={setHalf} /></Field>}
        </div>
        <Field label="Lý do" htmlFor="reason"><Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
