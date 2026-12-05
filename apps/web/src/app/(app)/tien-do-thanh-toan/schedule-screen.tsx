'use client';

import { api, Badge, DataTable, DatePicker, DateTimePicker, Dialog, DialogContent, Field, RowAction, downloadXlsx, Button, Input, PageHeader, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { AlarmClock, CalendarClock, CalendarPlus, FileDown, Gavel, PhoneCall, Printer, Search, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { dueText, money, useLedgerSource, useSalePlace } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { CallFields, callBody, emptyCall } from '../cong-no-khach-hang/journal';

interface Row {
  id: string; no: number; title: string; amount: string; paidAmount: string; owed: string; dueOn: string; paidOn: string | null; late: number; band: string; fine: string;
  contract: { id: string; code: string; contractNo: string | null; projectCode: string; customer: { code: string; name: string; phone: string }; unit: string; block: string; bank: string };
  call: { on: string; outcome: string; count: number } | null;
  plan: { code: string; expected: number; on: string | null } | null;
}
interface Data { totals: { owed: string; overdue: string; fine: string; paid: string; customers: number; bands: Record<string, string> }; items: Row[]; ledgerCount: number }
interface UnitRow { id: string; row: Row; due: number; paid: number; owed: number; fine: number; late: number; lines: number }
interface RentRow { id: string; lease: string; tenant: string; units: string; no: number; fromOn: string; toOn: string; dueOn: string; amount: string; paid: string; owed: string; late: number }
type State = 'due7' | 'overdue' | 'open' | 'fine' | 'all';
const BANDS = ['1-10', '11-30', '31-90', '>90'];
const CALL_OUTCOMES = ['Hẹn trả', 'Đã trả', 'Không nghe máy', 'Khách xin gia hạn', 'Khách từ chối', 'Sai số / không liên lạc được'];

/** SL-05 «Tiến độ thanh toán»: every installment of signed contracts, what is due this week, what is late and for how long. */
export function ScheduleScreen({ canReceive, canPlan }: { canReceive: boolean; canPlan: boolean }) {
  // Their report opens on every project and every unit with something due.
  const place = useSalePlace();
  const project = place.project;
  const [state, setState] = useState<State>('all');
  const [view, setView] = useState<'unit' | 'line'>('unit');
  const [band, setBand] = useState('');
  const [part, setPart] = useState<'sale' | 'rent'>('sale');
  const { data: rent } = useData<RentRow[]>(project ? `/api/sale/rent-due?project=${project}` : null);
  const rentCols: Column<RentRow>[] = [
    { id: 'lease', header: 'Hợp đồng thuê', kind: 'code', value: (r) => r.lease },
    { id: 'tenant', header: 'Bên thuê', cell: (r) => <div><div>{r.tenant}</div><div className="text-xs text-muted">{r.units}</div></div> },
    { id: 'no', header: 'Kỳ', cell: (r) => `${r.no} · ${vnDate(r.fromOn)} – ${vnDate(r.toOn)}` },
    { id: 'due', header: 'Hạn', kind: 'date', cell: (r) => <span className={r.late > 0 ? 'font-medium text-danger' : ''}>{vnDate(r.dueOn)}</span> },
    { id: 'amount', header: 'Phải thu', kind: 'money', value: (r) => Number(r.amount) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (r) => Number(r.paid) },
    { id: 'owed', header: 'Còn nợ', kind: 'money', value: (r) => Number(r.owed) },
    { id: 'late', header: 'Quá hạn', cell: (r) => (r.late > 0 ? <Badge tone={r.late > 30 ? 'danger' : 'warning'}>{r.late} ngày</Badge> : null) },
  ];
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const ledger = useLedgerSource();
  const { data, reload } = useData<Data>(`/api/sale/schedule?${place.query}&source=${ledger.source}&state=${view === 'unit' ? 'due' : state}${band ? `&band=${encodeURIComponent(band)}` : ''}${query ? `&q=${encodeURIComponent(query)}` : ''}`);
  const router = useRouter();
  // One box searches on the server (contract, customer, phone, unit) for both views.
  const search = { value: q, onChange: setQ, placeholder: 'Tìm hợp đồng, khách, điện thoại, căn…' };
  const [calling, setCalling] = useState<Row | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
  const toPlan = () => api<{ planId: string | null; added: number }>('/api/sale/collect-plans/add', { method: 'POST', body: { month, contractIds: [...picked] } }).then((r) => {
    toast.success(r.added ? `Đã đưa ${r.added} căn vào kế hoạch thu tháng ${month.slice(5)}/${month.slice(0, 4)}` : 'Các căn đã chọn đều có trong kế hoạch thu tháng này', r.planId ? { action: { label: 'Mở kế hoạch thu', onClick: () => router.push("/ke-hoach-thu-kd") } } : undefined);
    setPicked(new Set());
    reload();
  }, (e: Error) => toast.error(e.message));
  const planText = (p: Row['plan']) => (p ? `${p.expected.toLocaleString('vi-VN')}${p.on ? ` · ${vnDate(p.on)}` : ''}` : null);
  const cols: Column<Row>[] = [
    { id: 'pj', header: 'Dự án', value: (r) => place.name(r.contract.projectCode) },
    { id: 'b', header: 'Tòa', value: (r) => r.contract.block || null },
    { id: 'u', header: 'Mã căn', kind: 'code', value: (r) => r.contract.unit },
    { id: 'kc', header: 'Mã khách hàng', kind: 'code', value: (r) => r.contract.customer.code || null },
    { id: 'k', header: 'Họ tên', value: (r) => r.contract.customer.name },
    { id: 'ph', header: 'Số điện thoại', value: (r) => r.contract.customer.phone || null },
    { id: 'c', header: 'Số hợp đồng', kind: 'code', value: (r) => r.contract.contractNo ?? r.contract.code },
    { id: 'n', header: 'Đợt / kỳ', value: (r) => `Đợt ${r.no}` },
    { id: 'ct', header: 'Nội dung', value: (r) => r.title },
    { id: 'd', header: 'Ngày đến hạn', kind: 'date', cell: (r) => <span className={r.late > 0 ? 'font-medium text-danger' : ''}>{dueText(r.dueOn)}</span> },
    { id: 'l', header: 'Số ngày quá hạn', kind: 'number', cell: (r) => (r.late > 0 ? <Badge tone={r.late > 30 ? 'danger' : 'warning'}>{r.late} ngày</Badge> : null) },
    { id: 'a', header: 'Phải thanh toán theo đợt', kind: 'money', value: (r) => Number(r.amount) },
    { id: 'p', header: 'Đã thanh toán', kind: 'money', value: (r) => Number(r.paidAmount) },
    { id: 'o', header: 'Còn phải thanh toán', kind: 'money', value: (r) => Number(r.owed) },
    { id: 'f', header: 'Lãi quá hạn còn phải thu', kind: 'money', cell: (r) => (Number(r.fine) > 0 ? <span className="text-danger">{Number(r.fine).toLocaleString('vi-VN')}</span> : null) },
    { id: 'tr', header: 'Tổng còn phải thanh toán', kind: 'money', value: (r) => Number(r.owed) + Number(r.fine) },
    { id: 'g', header: 'Nhóm nợ', value: (r) => (r.late > 0 ? `Quá hạn ${r.band} ngày` : Number(r.owed) > 0 ? 'Đến hạn' : 'Đã thu đủ') },
    { id: 'bank', header: 'Ngân hàng', value: (r) => r.contract.bank || null },
    { id: 'plan', header: 'Kế hoạch thu', value: (r) => planText(r.plan) },
    { id: 'call', header: 'Nhắc nợ gần nhất', value: (r) => (r.call ? `${vnDate(r.call.on)} · ${r.call.outcome}` : null) },
    { id: 'calls', header: 'Lịch sử nhắc nợ', kind: 'number', value: (r) => r.call?.count ?? null },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {Number(r.owed) > 0 && <RowAction label="Ghi nhắc nợ" icon={<PhoneCall />} onClick={() => setCalling(r)} />}
        {canReceive && Number(r.owed) > 0 && <RowAction label="Ghi thu" icon={<Wallet />} onClick={() => router.push(`/thu-tien?contract=${r.contract.id}`)} />}
      </span>
    ) },
  ];
  const t = data?.totals;
  // Their unit view: what fell due up to today on each unit, paid against it, still owed, the oldest lateness.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const units = Object.values((data?.items ?? []).filter((r) => r.dueOn <= today).reduce<Record<string, UnitRow>>((m, r) => {
    const u = (m[r.contract.id] ??= { id: r.contract.id, row: r, due: 0, paid: 0, owed: 0, fine: 0, late: 0, lines: 0 });
    u.due += Number(r.amount); u.paid += Number(r.paidAmount); u.owed += Number(r.owed); u.fine += Number(r.fine); u.late = Math.max(u.late, r.late); u.lines++;
    return m;
  }, {})).filter((u) => u.owed > 0 || u.fine > 0).sort((a, b) => b.late - a.late || b.owed - a.owed);
  const sumU = (k: 'due' | 'paid' | 'owed' | 'fine') => units.reduce((t, u) => t + u[k], 0).toLocaleString('vi-VN');
  const unitCols: Column<UnitRow>[] = [
    { id: 'u', header: 'Mã căn', kind: 'code', value: (u) => u.row.contract.unit, footer: `Tổng cộng · ${units.length} căn` },
    { id: 'k', header: 'Khách hàng', cell: (u) => <div><div>{u.row.contract.customer.name}</div><div className="text-xs text-muted">{u.row.contract.customer.phone}</div></div>, value: (u) => u.row.contract.customer.name },
    { id: 'due', group: 'Công nợ', header: 'Phải thu đến hạn', kind: 'money', value: (u) => u.due, footer: sumU('due') },
    { id: 'paid', group: 'Công nợ', header: 'Đã thu', kind: 'money', value: (u) => u.paid, footer: sumU('paid') },
    { id: 'owed', group: 'Công nợ', header: 'Còn phải thu', kind: 'money', value: (u) => u.owed, footer: sumU('owed') },
    { id: 'fine', group: 'Công nợ', header: 'Lãi quá hạn', kind: 'money', cell: (u) => (u.fine > 0 ? <span className="text-danger">{u.fine.toLocaleString('vi-VN')}</span> : 'Không áp dụng lãi'), footer: sumU('fine') },
    { id: 'total', group: 'Công nợ', header: 'Tổng còn phải thu', kind: 'money', value: (u) => u.owed + u.fine, footer: units.reduce((t, u) => t + u.owed + u.fine, 0).toLocaleString('vi-VN') },
    { id: 'group', group: 'Phân loại', header: 'Nhóm nợ', value: (u) => (u.late > 90 ? 'Quá hạn trên 90 ngày' : u.late > 30 ? 'Quá hạn 31–90 ngày' : u.late > 0 ? 'Quá hạn 1–30 ngày' : 'Đến hạn') },
    { id: 'late', group: 'Phân loại', header: 'Quá hạn lâu nhất', cell: (u) => (u.late > 0 ? <Badge tone={u.late > 30 ? 'danger' : 'warning'}>{u.late} ngày</Badge> : null) },
    { id: 'bank', header: 'Ngân hàng', value: (u) => u.row.contract.bank || null },
    { id: 'call', header: 'Nhắc nợ', value: (u) => (u.row.call ? `${vnDate(u.row.call.on)} · ${u.row.call.outcome}` : 'chưa nhắc') },
    { id: 'plan', header: 'Kế hoạch thu', value: (u) => planText(u.row.plan) ?? 'chưa có' },
    { id: 'act', header: 'Thao tác', kind: 'actions', cell: (u) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Ghi nhắc nợ" icon={<PhoneCall />} onClick={() => setCalling(u.row)} />
        <RowAction label="Xem chi tiết" icon={<Search />} onClick={() => { setQ(u.row.contract.unit); setView('line'); }} />
      </span>
    ) },
  ];
  const tabs: { value: State; label: string }[] = [{ value: 'due7', label: 'Đến hạn 7 ngày' }, { value: 'overdue', label: 'Quá hạn' }, { value: 'fine', label: 'Có lãi quá hạn' }, { value: 'open', label: 'Còn nợ' }, { value: 'all', label: 'Tất cả' }];
  return (
    <>
      <PageHeader title="Báo cáo công nợ đến hạn" actions={<div className="flex flex-wrap gap-2">{data && <Button size="sm" onClick={() => downloadXlsx('Tien-do-thanh-toan', ['Hợp đồng', 'Căn', 'Khách hàng', 'Điện thoại', 'Đợt', 'Hạn', 'Phải thu', 'Đã thu', 'Còn nợ', 'Số ngày quá hạn', 'Phạt chậm'], data.items.map((r) => [r.contract.contractNo ?? r.contract.code, r.contract.unit, r.contract.customer.name, r.contract.customer.phone, `${r.no}. ${r.title}`, vnDate(r.dueOn), Number(r.amount), Number(r.paidAmount), Number(r.owed), r.late, Number(r.fine)]))}><FileDown />Xuất Excel</Button>}<Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      {!t ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Phải thu đến hạn" value={money(Number(t.paid) + Number(t.owed))} hint={`Đã thu phân bổ ${money(t.paid) || '0'} · ${t.customers} khách quá hạn`} icon={CalendarClock} tone="info" onClick={() => { setState('all'); setBand(''); }} active={state === 'all'} />
            <StatCard label="Còn phải thu" value={money(t.owed)} hint={`quá hạn ${money(t.overdue) || '0'}`} icon={AlarmClock} tone={Number(t.overdue) > 0 ? 'danger' : 'success'} onClick={() => { setState('overdue'); setBand(''); }} active={state === 'overdue' && !band} />
            <StatCard label="Lãi quá hạn" value={money(t.fine)} hint="theo lãi suất quá hạn của HĐ" icon={Gavel} tone={Number(t.fine) > 0 ? 'warning' : 'success'} onClick={() => setState('fine')} active={state === 'fine'} />
            <StatCard label="Tổng còn phải thu" value={money(Number(t.owed) + Number(t.fine))} icon={Wallet} tone="violet" onClick={() => { setState('open'); setBand(''); }} />
          </div>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BANDS.map((b) => (
              <button key={b} type="button" onClick={() => { setState('overdue'); setBand(band === b ? '' : b); }} className={`rounded-lg border p-3 text-left ${band === b ? 'border-navy' : 'border-border'}`}>
                <div className="text-xs text-muted">Quá hạn {b} ngày</div>
                <div className={`font-semibold ${Number(t.bands[b] ?? 0) > 0 && (b === '31-90' || b === '>90') ? 'text-danger' : 'text-navy'}`}>{money(t.bands[b] ?? 0) || '0'}</div>
              </button>
            ))}
          </div>
          <Tabs className="mb-3" value={part} onChange={setPart} tabs={[{ value: 'sale', label: '1. Công nợ bán hàng đến hạn', count: data.items.length }, { value: 'rent', label: '2. Công nợ cho thuê đến hạn', count: rent?.length ?? 0 }]} />
          <p className="mb-2 text-sm font-medium text-navy">Đơn vị: đồng</p>
          {part === 'rent' ? <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={rentCols} rows={rent} rowKey={(r) => r.id} paging="local" loading={!rent} emptyText="Không có kỳ tiền thuê nào đến hạn chưa thu" /> : (
            <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <Tabs tabs={[{ value: 'unit' as const, label: 'Theo căn' }, { value: 'line' as const, label: 'Theo từng khoản' }]} value={view} onChange={setView} />
            {view === 'line' && <Tabs tabs={tabs} value={state} onChange={(v) => { setState(v); setBand(''); }} />}
            <div className="flex flex-wrap items-center gap-2">{place.bar}{ledger.picker(data?.ledgerCount ?? 0)}</div>
          </div>
          {view === 'unit'
            ? <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={unitCols} rows={units} paging="local" wide search={search} rowKey={(u) => u.id} onRowClick={(u) => router.push(`/hop-dong-ban/${u.id}`)}
              {...(canPlan && { selection: { selected: picked, onChange: setPicked }, actions: picked.size > 0 ? <Button size="sm" variant="primary" onClick={toPlan}><CalendarPlus />Đưa {picked.size} căn vào kế hoạch thu tháng {month.slice(5)}/{month.slice(0, 4)}</Button> : undefined })} emptyText="Không có căn nào còn nợ đến hạn" />
            : <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={cols} rows={data.items} paging="local" wide search={search} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/hop-dong-ban/${r.contract.id}`)} emptyText={state === 'due7' ? 'Không có đợt nào đến hạn trong 7 ngày' : 'Không có dữ liệu'} />}
            </>
          )}
        </>
      )}
      <Dialog open={!!calling} onOpenChange={(v) => !v && setCalling(null)}>{calling && <CallForm row={calling} onDone={() => { setCalling(null); reload(); }} />}</Dialog>
    </>
  );
}

/** Their «Nhắc nợ»: a reminder call on the unit, kept in the debt journal where Hồ sơ 360 shows it too. */
function CallForm({ row, onDone }: { row: Row; onDone: () => void }) {
  return <DebtCallForm projectCode={row.contract.projectCode} unit={row.contract.unit} description={`${row.contract.customer.name} · đợt ${row.no} còn ${Number(row.owed).toLocaleString('vi-VN')} đ`} onDone={onDone} />;
}

export function DebtCallForm({ projectCode, unit, description, onDone }: { projectCode: string; unit: string; description: string; onDone: () => void }) {
  const now = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
  const [at, setAt] = useState(now());
  const [outcome, setOutcome] = useState('');
  const [promise, setPromise] = useState(emptyCall());
  const [note, setNote] = useState('');
  const [content, setContent] = useState('');
  const [nextOn, setNextOn] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/sale/debt-calls', { method: 'POST', body: { projectCode, unitCode: unit, calledAt: new Date(at).toISOString(), outcome, note, content, nextOn: nextOn || undefined, ...callBody(promise) } });
      toast.success('Đã ghi nhắc nợ'); onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ghi nhắc nợ · căn ${unit}`} description={description} footer={<Button variant="primary" disabled={busy || !outcome.trim() || !at} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Thời điểm nhắc" htmlFor="at"><DateTimePicker id="at" value={at} onChange={setAt} /></Field>
        <Field label="Nội dung nhắc" htmlFor="ct"><Textarea id="ct" rows={2} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
        <Field label="Kết quả" htmlFor="o"><Select id="o" value={outcome} onChange={setOutcome} placeholder="Chọn kết quả" options={CALL_OUTCOMES.map((x) => ({ value: x, label: x }))} /></Field>
        <CallFields value={promise} onChange={setPromise} />
        <Field label="Lịch hẹn nhắc tiếp" htmlFor="nx"><DatePicker id="nx" clearable value={nextOn} onChange={setNextOn} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
