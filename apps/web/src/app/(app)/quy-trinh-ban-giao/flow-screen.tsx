'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, PageHeader, QuantityInput, Select, Sheet, StatCard, toast, useData, type Column } from '@home/ui';
import { BellRing, CalendarCheck, CircleDollarSign, ClipboardCheck, FileDown, KeyRound, ListChecks, Printer, Scale, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { exportTable, useLedgerSource, useSalePlace } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { BanHandoverSheet } from '../ban-giao-so/ban-handover';

interface Row {
  contractId: string; code: string; project: string; block: string; unit: string; customer: string; phone: string; noticeOn: string | null; debtAt: string | null; plannedOn: string | null; plannedTime: string;
  readyAt: string | null; handedOn: string | null; recordNo: string; step: Step; due: number; paid: number; ban: boolean; eligible: boolean; paidPct: number; recon: { pct: number; need: string; ok: boolean };
}
type Step = 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'DONE' | 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6';
// The Khối's five steps of «Quy trình bàn giao» (27/11/2026), in their order; the Ban keeps the six steps of QT-07.
const KHOI: { key: Step; label: string; hint: string; icon: typeof KeyRound }[] = [
  { key: 'K1', label: '1. Danh sách dự kiến bàn giao', hint: 'in biên bản bàn giao', icon: ListChecks },
  { key: 'K2', label: '2. Thông báo thu tiền & bàn giao', hint: 'chưa gửi thông báo', icon: BellRing },
  { key: 'K3', label: '3. Kế hoạch & lịch hẹn', hint: 'chưa có lịch hẹn', icon: CalendarCheck },
  { key: 'K4', label: '4. Đối chiếu công nợ', hint: 'đủ 95% tiền căn và phí bảo trì', icon: Scale },
  { key: 'K5', label: '5. Thực hiện bàn giao', hint: 'đủ điều kiện, chờ bàn giao', icon: KeyRound },
];
const BAN: { key: Step; label: string; hint: string; icon: typeof KeyRound }[] = [
  { key: 'B1', label: '1. Thông báo bàn giao', hint: 'chưa gửi thông báo', icon: BellRing },
  { key: 'B2', label: '2. Xác nhận công nợ', hint: 'chờ kế toán xác nhận', icon: CircleDollarSign },
  { key: 'B3', label: '3. Hẹn lịch bàn giao', hint: 'chưa có lịch', icon: CalendarCheck },
  { key: 'B4', label: '4. Bàn giao, lập biên bản', hint: 'đã hẹn, chờ bàn giao', icon: ClipboardCheck },
  { key: 'B5', label: '5. Hoàn thiện biên bản', hint: 'thiếu biên bản / chìa khóa', icon: ScrollText },
  { key: 'B6', label: '6. Hoàn tất', hint: 'đã giao chìa khóa', icon: KeyRound },
];
const fail = (e: Error) => toast.error(e.message);
const TIMES = Array.from({ length: 41 }, (_, i) => { const m = 7 * 60 + i * 15; const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; return { value: t, label: t }; });
const money = (n: number | string) => Number(n).toLocaleString('vi-VN');

/** «Quy trình bàn giao» of the Khối's app: every signed contract at its step, with the step's own action on ticked units. */
export function FlowScreen() {
  const place = useSalePlace();
  const ledger = useLedgerSource();
  const { data, reload } = useData<Row[]>(`/api/sale/handover-flow?${place.query}&source=${ledger.source}`);
  const banOnly = !!data?.length && data.every((r) => r.ban);
  // Without a project picked both kinds of project show, each with its own steps.
  const steps = banOnly ? BAN : data?.some((r) => r.ban) ? [...KHOI, ...BAN.map((s) => ({ ...s, label: `Ban · ${s.label}` }))] : KHOI;
  const [picked, setPicked] = useState<Step | null>(null);
  const step = picked && steps.some((s) => s.key === picked) ? picked : steps[0]!.key;
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [planning, setPlanning] = useState(false);
  const rows = (data ?? []).filter((r) => r.step === step);
  const mark = (s: 'PRINTED' | 'NOTIFIED' | 'READY') => api<{ ok: number; list: { unit: string; ok: boolean; why?: string }[] }>('/api/sale/handovers/mark', { method: 'POST', body: { contractIds: [...selected], step: s } }).then((r) => {
    const bad = r.list.filter((x) => !x.ok);
    if (r.ok) toast.success(`Đã cập nhật ${r.ok} căn`);
    if (bad.length) toast.error(bad.slice(0, 3).map((x) => `${x.unit}: ${x.why}`).join(' · '));
    setSelected(new Set()); reload();
  }, fail);
  const cols: Column<Row>[] = [
    { id: 'unit', group: 'Căn hộ', header: 'Mã căn hộ', value: (r) => r.unit },
    { id: 'customer', group: 'Căn hộ', header: 'Họ tên', value: (r) => r.customer },
    { id: 'phone', group: 'Thông tin khách hàng', header: 'Số điện thoại', value: (r) => r.phone || null },
    { id: 'project', group: 'Thông tin khách hàng', header: 'Dự án / tòa', value: (r) => `${place.name(r.project)} · Tòa ${r.block || '—'}` },
    { id: 'code', group: 'Hợp đồng', header: 'Số HĐMB', kind: 'code', value: (r) => r.code },
    { id: 'due', group: 'Công nợ đến hôm nay', header: 'Phải thu', kind: 'money', value: (r) => r.due },
    { id: 'paid', group: 'Công nợ đến hôm nay', header: 'Đã thu', kind: 'money', value: (r) => r.paid },
    { id: 'left', group: 'Công nợ đến hôm nay', header: 'Còn lại', kind: 'money', cell: (r) => <span className={r.due - r.paid > 0 ? 'font-medium text-danger' : ''}>{money(r.due - r.paid)}</span>, value: (r) => r.due - r.paid },
    { id: 'pct', group: 'Điều kiện bàn giao', header: 'Đã thu / tổng', kind: 'number', value: (r) => `${r.paidPct.toLocaleString('vi-VN')}%` },
    { id: 'eligible', group: 'Điều kiện bàn giao', header: 'Thanh toán', kind: 'status', cell: (r) => (r.ban ? null : r.eligible ? <Badge tone="success">Đã đủ 70%</Badge> : <Badge tone="warning">Chờ đủ điều kiện</Badge>) },
    { id: 'recon', group: 'Điều kiện bàn giao', header: 'Đối chiếu công nợ', kind: 'money', cell: (r) => (r.ban ? null : r.recon.ok ? <Badge tone="success">Đủ điều kiện</Badge> : <span className="font-medium text-danger">Còn thiếu {money(r.recon.need)}</span>), value: (r) => (r.recon.ok ? 0 : Number(r.recon.need)) },
    { id: 'recordNo', group: 'Tiến trình', header: 'Số biên bản', value: (r) => r.recordNo || null },
    { id: 'noticeOn', group: 'Tiến trình', header: 'Ngày thông báo', kind: 'date', value: (r) => vnDate(r.noticeOn) },
    { id: 'plannedOn', group: 'Tiến trình', header: 'Lịch hẹn', kind: 'date', value: (r) => (r.plannedOn ? `${r.plannedTime ? `${r.plannedTime} ` : ''}${vnDate(r.plannedOn)}` : null) },
    { id: 'readyAt', group: 'Tiến trình', header: 'Đủ điều kiện bàn giao', kind: 'date', value: (r) => (r.readyAt ? vnDate(r.readyAt.slice(0, 10)) : r.debtAt ? vnDate(r.debtAt.slice(0, 10)) : null) },
    { id: 'handedOn', group: 'Tiến trình', header: 'Ngày bàn giao', kind: 'date', value: (r) => vnDate(r.handedOn) },
  ];
  const action = !banOnly && selected.size > 0 && (
    step === 'K1' ? <Button size="sm" variant="primary" onClick={() => mark('PRINTED')}><Printer />In biên bản bàn giao</Button>
      : step === 'K2' ? <Button size="sm" variant="primary" onClick={() => mark('NOTIFIED')}><BellRing />Đã gửi thông báo</Button>
      : step === 'K3' ? <Button size="sm" variant="primary" onClick={() => setPlanning(true)}><CalendarCheck />Lập kế hoạch bàn giao</Button>
      : step === 'K4' ? <Button size="sm" variant="primary" onClick={() => mark('READY')}><Scale />Chọn đủ điều kiện bàn giao</Button> : null
  );
  return (
    <>
      <PageHeader title="Quy trình bàn giao" description={data ? `${data.length} căn đã ký hợp đồng · bấm một bước để xem các căn` : undefined} actions={<div className="flex flex-wrap gap-2"><Button size="sm" disabled={!data?.length} onClick={() => exportTable('Quy-trinh-ban-giao', cols, data ?? [])}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {steps.map((s) => <StatCard key={s.key} label={s.label} value={data ? String(data.filter((r) => r.step === s.key).length) : undefined} hint={s.hint} icon={s.icon} tone="info" active={step === s.key} onClick={() => { setPicked(s.key); setSelected(new Set()); }} />)}
        {!banOnly && <StatCard label="Đã bàn giao" value={data ? String(data.filter((r) => r.step === 'DONE').length) : undefined} hint="đủ ngày bàn giao, chìa khóa" icon={KeyRound} tone="success" active={step === 'DONE'} onClick={() => { setPicked('DONE'); setSelected(new Set()); }} />}
      </div>
      {/* read only: a row opens the unit's handover panel; the step's action works on the ticked units */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} rowKey={(r) => r.contractId} paging="local" loading={!data} wide onRowClick={(r) => setOpen(r.contractId)}
        selection={!banOnly && ['K1', 'K2', 'K3', 'K4'].includes(step) ? { selected, onChange: setSelected } : undefined}
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}{ledger.picker(undefined)}{action}</div>} emptyText="Không có căn nào ở bước này" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <BanHandoverSheet contractId={open} onChanged={reload} />}</Sheet>
      <Dialog open={planning} onOpenChange={setPlanning}>{planning && <PlanDialog ids={[...selected]} onDone={() => { setPlanning(false); setSelected(new Set()); reload(); }} />}</Dialog>
    </>
  );
}

/** Their «Lập kế hoạch bàn giao»: from a day and a start time, one unit every so many minutes, so many a day. */
function PlanDialog({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const [from, setFrom] = useState('');
  const [start, setStart] = useState('08:30');
  const [minutes, setMinutes] = useState('45');
  const [perDay, setPerDay] = useState('10');
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api<{ planned: unknown[] }>('/api/sale/handovers/schedule', { method: 'POST', body: { contractIds: ids, from, start, minutes: Number(minutes) || 45, perDay: Number(perDay) || 10 } })
      .then((r) => { toast.success(`Đã xếp lịch ${r.planned.length} căn`); onDone(); }, fail).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Lập kế hoạch bàn giao ${ids.length} căn`} footer={<Button variant="primary" disabled={busy || !from} onClick={save}>Xếp lịch</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày bắt đầu bàn giao" htmlFor="pf"><DatePicker id="pf" value={from} onChange={setFrom} /></Field>
        <Field label="Giờ bắt đầu" htmlFor="ps"><Select id="ps" value={start} options={TIMES} onChange={setStart} /></Field>
        <Field label="Thời gian mỗi căn (phút)" htmlFor="pm"><QuantityInput id="pm" value={minutes} onChange={setMinutes} /></Field>
        <Field label="Số căn mỗi ngày" htmlFor="pd"><QuantityInput id="pd" value={perDay} onChange={setPerDay} /></Field>
      </div>
    </DialogContent>
  );
}
