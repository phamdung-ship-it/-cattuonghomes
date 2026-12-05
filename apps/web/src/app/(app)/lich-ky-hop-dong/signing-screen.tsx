'use client';

import { Badge, Button, Card, CardContent, DataTable, DatePicker, Field, PageHeader, StatCard, Tabs, useData, type Column } from '@home/ui';
import { AlarmClock, ChevronLeft, ChevronRight, FileDown, FileSignature, Files, PhoneOff, Printer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { exportTable, useLedgerSource, useSalePlace } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Row {
  id: string; source: 'NOXH' | 'CONTRACT'; on: string; plannedOn: string | null; signedOn: string | null; project: string; projectName: string; unit: string; customer: string; phone: string; place: string; ref: string;
  number: string; kind: string; owner: string; state: 'PLANNED' | 'LATE' | 'SIGNED' | 'NOT_REACHED';
}
type Tab = '' | 'SIGNED' | 'OPEN' | 'NOT_REACHED';
const late = (on: string, today: string) => Math.round((Date.parse(today) - Date.parse(on)) / 864e5);
const tabOf = (r: Row): Tab => (r.state === 'SIGNED' ? 'SIGNED' : r.state === 'NOT_REACHED' ? 'NOT_REACHED' : 'OPEN');
const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DAY_NAME = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** «Lịch ký hợp đồng» of the Khối's app: a month calendar of signings, the overdue ones, and the tracking list by unit. */
export function SigningScreen() {
  // Their calendar opens on every project and on the whole time.
  const place = useSalePlace();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tab, setTab] = useState<Tab>('');
  const ledger = useLedgerSource();
  const { data } = useData<{ from: string | null; to: string | null; today: string; rows: Row[] }>(`/api/sale/signing?${place.query}&source=${ledger.source}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`);
  const router = useRouter();
  const rows = data?.rows ?? [];
  const today = data?.today ?? '';
  const [picked, setPicked] = useState('');
  const day = picked || today;
  const [month, setMonth] = useState('');
  const ym = month || day.slice(0, 7);
  const lateOf = (r: Row) => r.state !== 'SIGNED' && !!r.on && r.on < today;
  const shown = rows.filter((r) => !tab || tabOf(r) === tab);
  const open = (r: Row) => router.push(r.source === 'NOXH' ? '/ho-so-noxh' : `/hop-dong-ban/${r.id}`);
  const stateBadge = (r: Row) => (r.state === 'SIGNED' ? <Badge tone="success">Đã ký</Badge> : lateOf(r) ? <Badge tone="danger">{r.state === 'NOT_REACHED' ? 'Chưa liên lạc được' : 'Chưa ký'} · quá hạn {late(r.on, today)} ngày</Badge> : r.state === 'NOT_REACHED' ? <Badge tone="warning">Chưa liên lạc được</Badge> : <Badge>Chưa ký</Badge>);
  const cols: Column<Row>[] = [
    { id: 'unit', header: 'Căn hộ / Dự án', cell: (r) => <div><div className="font-medium text-navy">{r.unit || '—'}</div><div className="text-xs text-muted">{r.projectName}</div></div>, value: (r) => r.unit },
    { id: 'customer', header: 'Khách hàng', cell: (r) => <div><div>{r.customer}</div><div className="text-xs text-muted">{r.phone}</div></div>, value: (r) => r.customer },
    { id: 'kind', header: 'Loại hợp đồng', value: (r) => r.kind },
    { id: 'number', header: 'Số HĐ', kind: 'code', value: (r) => r.number || null },
    { id: 'plannedOn', header: 'Ngày dự kiến', kind: 'date', value: (r) => (r.plannedOn ? vnDate(r.plannedOn) : null) },
    { id: 'state', header: 'Tình trạng ký', kind: 'status', cell: stateBadge },
    { id: 'signedOn', header: 'Ngày ký thực tế', kind: 'date', value: (r) => (r.signedOn ? vnDate(r.signedOn) : null) },
    { id: 'place', header: 'Địa điểm ký', value: (r) => r.place || null },
    { id: 'owner', header: 'Nhân viên KD', value: (r) => r.owner || null },
  ];
  const signed = rows.filter((r) => r.state === 'SIGNED').length;
  const overdue = rows.filter(lateOf).sort((a, b) => a.on.localeCompare(b.on));
  const pct = rows.length ? Math.round((signed / rows.length) * 100) : 0;
  // The calendar: Monday first, each day with its overdue / planned / signed counts.
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const iso = (d: number) => `${ym}-${String(d).padStart(2, '0')}`;
  const onDay = (d: string) => rows.filter((r) => r.on === d);
  const move = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const today7 = rows.filter((r) => r.on === day);
  const sd = new Date(`${day}T00:00:00Z`);
  return (
    <>
      <PageHeader title="Lịch ký hợp đồng" description={`${from || to ? `${from ? `Từ ${vnDate(from)}` : ''}${to ? ` đến ${vnDate(to)}` : ''}` : 'Toàn bộ thời gian'} · theo ngày dự kiến ký · tổng ${rows.length} căn`}
        actions={<div className="flex flex-wrap gap-2"><Button size="sm" disabled={!shown.length} onClick={() => exportTable('Lich-ky-hop-dong', cols, shown)}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        {place.bar}
        {ledger.picker(undefined)}
        <Field label="Từ ngày" htmlFor="sf"><DatePicker id="sf" value={from} clearable onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="st"><DatePicker id="st" value={to} clearable onChange={setTo} /></Field>
        {(from || to) && <Button size="sm" variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Toàn bộ thời gian</Button>}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng hợp đồng" value={String(rows.length)} icon={Files} tone="info" onClick={() => setTab('')} />
        <StatCard label={`Đã ký hợp đồng · ${pct}%`} value={String(signed)} icon={FileSignature} tone="success" onClick={() => setTab('SIGNED')} />
        <StatCard label="Chưa liên lạc được" value={String(rows.filter((r) => r.state === 'NOT_REACHED').length)} icon={PhoneOff} tone="warning" onClick={() => setTab('NOT_REACHED')} />
        <StatCard label={overdue[0] ? `Quá hạn ký · lâu nhất ${late(overdue[0].on, today)} ngày` : 'Quá hạn ký'} value={String(overdue.length)} icon={AlarmClock} tone="danger" onClick={() => setTab('OPEN')} />
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-[2fr_1fr]">
        <Card><CardContent>
          <div className="mb-2 flex items-center gap-2">
            <Button size="sm" variant="ghost" aria-label="Tháng trước" onClick={() => move(-1)}><ChevronLeft /></Button>
            <span className="font-semibold text-navy">Tháng {m}/{y}</span>
            <Button size="sm" variant="ghost" aria-label="Tháng sau" onClick={() => move(1)}><ChevronRight /></Button>
            <span className="ml-auto flex gap-3 text-xs text-muted"><span className="text-danger">● Quá ngày dự kiến</span><span className="text-info">● Có lịch ký</span><span className="text-success">● Đã ký</span></span>
          </div>
          <div className="grid grid-cols-7 gap-1 text-sm">
            {WEEK.map((w) => <div key={w} className="py-1 text-center text-xs font-medium text-muted">{w}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
            {Array.from({ length: days }, (_, i) => {
              const d = iso(i + 1);
              const es = onDay(d);
              const n = (f: (r: Row) => boolean) => es.filter(f).length;
              return (
                <button key={d} type="button" onClick={() => setPicked(d)} className={`min-h-16 rounded-md border p-1 text-left ${d === day ? 'border-navy bg-info-soft' : 'border-border'} hover:bg-surface-2`}>
                  <span className={`text-xs ${d === today ? 'rounded bg-navy px-1 text-white' : 'text-muted'}`}>{i + 1}</span>
                  {n(lateOf) > 0 && <span className="block text-xs text-danger">{n(lateOf)} quá hạn</span>}
                  {n((r) => r.state !== 'SIGNED' && !lateOf(r)) > 0 && <span className="block text-xs text-info">{n((r) => r.state !== 'SIGNED' && !lateOf(r))} {d === today ? 'cần ký' : 'sắp ký'}</span>}
                  {n((r) => r.state === 'SIGNED') > 0 && <span className="block text-xs text-success">{n((r) => r.state === 'SIGNED')} đã ký</span>}
                </button>
              );
            })}
          </div>
        </CardContent></Card>
        <div className="flex flex-col gap-4">
          <Card><CardContent>
            <p className="font-semibold text-navy">{DAY_NAME[sd.getUTCDay()]}, {sd.getUTCDate()} tháng {sd.getUTCMonth() + 1}</p>
            <p className="mb-2 text-xs text-muted">{today7.length ? `${today7.length} lịch ký · ${today7.filter((r) => r.state === 'SIGNED').length} đã ký` : 'Không có lịch hẹn trong ngày này.'}</p>
            {today7.map((r) => <button key={`${r.source}-${r.id}`} type="button" onClick={() => open(r)} className="flex w-full items-center justify-between gap-2 border-b border-border py-1.5 text-left text-sm last:border-0"><span><b>{r.customer}</b><span className="block text-xs text-muted">{r.unit} · {r.projectName}</span></span>{stateBadge(r)}</button>)}
          </CardContent></Card>
          <Card><CardContent>
            <p className="mb-2 font-semibold text-navy">Nhắc nhở quá hạn ký · {overdue.length} căn</p>
            {overdue.length ? overdue.slice(0, 8).map((r) => <button key={`${r.source}-${r.id}`} type="button" onClick={() => open(r)} className="flex w-full items-center justify-between gap-2 border-b border-border py-1.5 text-left text-sm last:border-0"><span><b>{r.customer}</b><span className="block text-xs text-muted">{r.unit} · {r.projectName}</span></span><Badge tone="danger">Quá hạn {late(r.on, today)} ngày</Badge></button>)
              : <p className="text-sm text-muted">Không có hợp đồng quá hạn ký trong kỳ.</p>}
          </CardContent></Card>
        </div>
      </div>
      <h2 className="mb-2 text-base font-semibold text-navy">Danh sách theo dõi hợp đồng</h2>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: '', label: 'Tất cả', count: rows.length }, { value: 'SIGNED', label: 'Đã ký', count: signed }, { value: 'OPEN', label: 'Chưa ký', count: rows.filter((r) => tabOf(r) === 'OPEN').length }, { value: 'NOT_REACHED', label: 'Chưa liên lạc được', count: rows.filter((r) => r.state === 'NOT_REACHED').length }]} />
      {/* read only: a row opens the NOXH file list or the contract */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={shown} rowKey={(r) => `${r.source}-${r.id}`} paging="local" onRowClick={open} wide emptyText="Không có lịch ký trong khoảng thời gian này" />
    </>
  );
}
