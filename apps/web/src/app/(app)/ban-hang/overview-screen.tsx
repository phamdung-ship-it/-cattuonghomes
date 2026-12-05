'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, DataTable, Select, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { AlarmClock, ArrowRight, BellRing, Building2, CalendarCheck, CalendarDays, CalendarPlus, FileSignature, HandCoins, Printer, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { dong, money, useSaleProject } from '@/lib/sales';

interface Project {
  code: string; name: string; units: number; sold: number; saleValue: number; contracts: number; contractValue: number; paid: number; remaining: number;
  next12: number; after: number; debt: number; overdue: number; late: number;
  /** Sales taken over from the debt workbooks, before the Khối's app: shown apart from its figures. */
  ledger?: { contracts: number; units: number; value: number; paid: number; remaining: number; overdue: number };
}
interface Board { project: string; block: string; available: number; holding: number; sold: number; leased: number; other: number; ledger?: number }
interface Data {
  at: string; projects: Project[]; months: { month: string; amount: number }[]; board: Board[];
  month: { ym: string; from: string; to: string; plan: number; actual: number; yearPlan: number; yearActual: number }; due7: number; blocks: string[];
}

// The period picker's months: a year ahead down to two years back, newest first, as the Khối's selects.
const THIS_MONTH = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const MONTHS = Array.from({ length: 37 }, (_, i) => {
  const d = new Date(Date.UTC(Number(THIS_MONTH.slice(0, 4)), Number(THIS_MONTH.slice(5)) - 1 + 12 - i, 1)).toISOString().slice(0, 7);
  return { value: d, label: `Tháng ${d.slice(5)}/${d.slice(0, 4)}` };
});
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '0%');
const pct1 = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '0%');
// Their «Cơ cấu» bar of a building: sold, held or deposited, free, not on sale. Leased units can still be sold, so they count as free.
const MIX = [{ key: 'sold', label: 'Đã bán (đã ký HĐ / bàn giao)', cls: 'bg-success' }, { key: 'holding', label: 'Giữ chỗ / đặt cọc', cls: 'bg-warning' }, { key: 'free', label: 'Còn bán', cls: 'bg-info' }, { key: 'other', label: 'Chưa mở bán', cls: 'bg-border-strong' }, { key: 'ledger', label: 'Bán theo sổ công nợ (trước khi có app)', cls: 'bg-violet' }] as const;
type Mix = Record<(typeof MIX)[number]['key'], number>;
const mixOf = (b: Board): Mix => ({ sold: b.sold, holding: b.holding, free: b.available + b.leased, other: b.other, ledger: b.ledger ?? 0 });
function MixBar({ parts }: { parts: { value: number; cls: string; label: string }[] }) {
  const all = parts.reduce((t, x) => t + x.value, 0);
  return <div className="flex h-2.5 w-40 overflow-hidden rounded-full bg-surface-2">{all > 0 && parts.map((x) => x.value > 0 && <span key={x.label} title={`${x.label}: ${x.value.toLocaleString('vi-VN')}`} className={x.cls} style={{ width: `${(x.value / all) * 100}%` }} />)}</div>;
}
type BoardRow = Mix & { project: string; block: string; raw: string | null; total: boolean };
interface Work { kind: string; level: string }
const total = (xs: Project[], k: keyof Project) => xs.reduce((t, p) => t + Number(p[k]), 0);
const n0 = (v: number) => v.toLocaleString('vi-VN');
/** Their `data-drill`: a figure that opens the list behind it. */
function Drill({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="text-link tabular-nums hover:underline" href={href}>{children}</Link>;
}

/** A numbered part of the screen, as the Khối's «Tổng quan điều hành» lays them out. */
function Part({ n, title, hint, icon, children }: { n: number; title: string; hint: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-3 flex items-center gap-2" title={hint}>
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{n}</span>
        <h2 className="flex items-center gap-1.5 text-lg font-semibold text-navy [&_svg]:size-5">{icon}{title}</h2>
      </div>
      {children}
    </section>
  );
}

/** «Tổng quan điều hành» of the Khối's sales app: five parts over every project or the one picked. */
export function OverviewScreen() {
  const { projects } = useSaleProject();
  const [project, setProject] = useState('');
  const [block, setBlock] = useState('');
  const [from, setFrom] = useState(`${THIS_MONTH.slice(0, 4)}-01`);
  const [to, setTo] = useState(THIS_MONTH);
  const { data } = useData<Data>(`/api/sale/overview?project=${project}&block=${encodeURIComponent(block)}&from=${from}&to=${to}`);
  const router = useRouter();
  // The list behind a figure, narrowed to the project (and block) of the row or of the picker.
  const at = (path: string, code = project, blk = block) => { const q = new URLSearchParams({ ...(code && { project: code }), ...(code && blk && { block: blk }) }).toString(); return q ? `${path}?${q}` : path; };
  const picker = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-56"><Select value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={(v) => { setProject(v); setBlock(''); }} /></div>
      <div className="w-40"><Select value={block} options={[{ value: '', label: 'Tất cả tòa' }, ...(data?.blocks ?? []).map((b) => ({ value: b, label: `Tòa ${b}` }))]} onChange={setBlock} /></div>
      <span className="text-sm text-muted">Kỳ từ</span>
      <div className="w-40"><Select value={from} options={MONTHS} onChange={setFrom} /></div>
      <span className="text-sm text-muted">đến</span>
      <div className="w-40"><Select value={to} options={MONTHS} onChange={setTo} /></div>
    </div>
  );
  if (!data) return <><div className="mb-4">{picker}</div><Skeleton className="h-96" /></>;
  const P = data.projects;
  const saleValue = total(P, 'saleValue'), paid = total(P, 'paid'), contractValue = total(P, 'contractValue'), remaining = total(P, 'remaining');
  const debt = total(P, 'debt'), overdue = total(P, 'overdue'), m = data.month;
  const [y] = m.ym.split('-');
  const mm = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`;
  const ml = m.from === m.to ? mm(m.from) : `${mm(m.from)} – ${mm(m.to)}`;
  // short list: one row per project or building. read only: a board row opens the board.
  const revenueCols: Column<Project>[] = [
    { id: 'name', header: 'Dự án', value: (p) => `${p.code} · ${p.name}`, footer: 'Tổng' },
    { id: 'sold', header: 'Căn đã bán / tổng căn', value: (p) => `${p.sold} / ${p.units}`, cell: (p) => <Drill href={at('/hop-dong-ban', p.code, '')}>{`${p.sold} / ${p.units}`}</Drill>, footer: `${total(P, 'sold')} / ${total(P, 'units')}` },
    { id: 'saleValue', header: 'Được thu toàn dự án', kind: 'money', value: (p) => p.saleValue, footer: n0(saleValue) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (p) => p.paid, cell: (p) => <Drill href={at('/thu-tien', p.code, '')}>{n0(p.paid)}</Drill>, footer: n0(paid) },
    { id: 'left', header: 'Còn được thu', kind: 'money', value: (p) => p.saleValue - p.paid, footer: n0(saleValue - paid) },
    { id: 'rate', header: 'Đã thu / được thu', kind: 'number', value: (p) => pct(p.paid, p.saleValue), footer: pct(paid, saleValue) },
  ];
  const forecastCols: Column<Project>[] = [
    { id: 'name', header: 'Dự án', value: (p) => `${p.code} · ${p.name}`, footer: 'Tổng' },
    { id: 'contracts', header: 'HĐ', kind: 'number', value: (p) => p.contracts, cell: (p) => <Drill href={at('/hop-dong-ban', p.code, '')}>{n0(p.contracts)}</Drill>, footer: n0(total(P, 'contracts')) },
    { id: 'contractValue', header: 'Giá trị HĐ', kind: 'money', value: (p) => p.contractValue, cell: (p) => <Drill href={at('/hop-dong-ban', p.code, '')}>{n0(p.contractValue)}</Drill>, footer: n0(contractValue) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (p) => p.paid, cell: (p) => <Drill href={at('/thu-tien', p.code, '')}>{n0(p.paid)}</Drill>, footer: n0(paid) },
    { id: 'remaining', header: 'Còn phải thu', kind: 'money', value: (p) => p.remaining, cell: (p) => <Drill href={at('/tien-do-thanh-toan', p.code, '')}>{n0(p.remaining)}</Drill>, footer: n0(remaining) },
    { id: 'next12', header: 'Dự kiến thu 12 tháng', kind: 'money', value: (p) => p.next12, footer: n0(total(P, 'next12')) },
    { id: 'after', header: 'Sau 12 tháng / chưa có ngày', kind: 'money', value: (p) => p.after, footer: n0(total(P, 'after')) },
  ];
  const units = (r: Mix) => r.sold + r.holding + r.free + r.other + r.ledger;
  const lg = (k: keyof NonNullable<Project['ledger']>) => P.reduce((t, p) => t + (p.ledger?.[k] ?? 0), 0);
  const ledgerCols: Column<Project>[] = [
    { id: 'name', header: 'Dự án', value: (p) => `${p.code} · ${p.name}`, footer: 'Tổng' },
    { id: 'units', header: 'Căn đã bán', kind: 'number', value: (p) => p.ledger?.units ?? 0, footer: n0(lg('units')) },
    { id: 'contracts', header: 'HĐ', kind: 'number', value: (p) => p.ledger?.contracts ?? 0, cell: (p) => <Drill href={`${at('/hop-dong-can-ho', p.code, '')}${p.code ? '&' : '?'}source=ledger`}>{n0(p.ledger?.contracts ?? 0)}</Drill>, footer: n0(lg('contracts')) },
    { id: 'value', header: 'Giá trị HĐ', kind: 'money', value: (p) => p.ledger?.value ?? 0, footer: n0(lg('value')) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (p) => p.ledger?.paid ?? 0, footer: n0(lg('paid')) },
    { id: 'remaining', header: 'Còn phải thu', kind: 'money', value: (p) => p.ledger?.remaining ?? 0, footer: n0(lg('remaining')) },
    { id: 'overdue', header: 'Quá hạn chưa thu', kind: 'money', value: (p) => p.ledger?.overdue ?? 0, footer: n0(lg('overdue')) },
  ];
  const boardCols: Column<BoardRow>[] = [
    { id: 'b', header: 'Tòa', cell: (r) => <span className={r.total ? 'font-semibold' : ''}>{r.block}</span> },
    { id: 'units', header: 'Tổng căn', kind: 'number', value: (r) => units(r) },
    { id: 'sold', header: 'Đã bán', kind: 'number', value: (r) => r.sold, cell: (r) => <Drill href={at('/hop-dong-ban', r.project, r.raw ?? '')}>{n0(r.sold)}</Drill> },
    { id: 'holding', header: 'Giữ chỗ / cọc', kind: 'number', value: (r) => r.holding, cell: (r) => <Drill href={at('/booking', r.project, r.raw ?? '')}>{n0(r.holding)}</Drill> },
    { id: 'free', header: 'Còn bán', kind: 'number', value: (r) => r.free },
    { id: 'other', header: 'Chưa mở bán', kind: 'number', value: (r) => r.other },
    ...(lg('units') ? [{ id: 'ledger', header: 'Bán theo sổ công nợ', kind: 'number' as const, value: (r: BoardRow) => r.ledger }] : []),
    { id: 'rate', header: 'Tiêu thụ', kind: 'number', value: (r) => pct1(r.sold, units(r)) },
    { id: 'mix', header: 'Cơ cấu', cell: (r) => <MixBar parts={MIX.map((x) => ({ value: r[x.key], cls: x.cls, label: x.label }))} /> },
  ];
  const byProject = [...new Set(data.board.map((b) => b.project))].map((code) => {
    const rows: BoardRow[] = data.board.filter((b) => b.project === code).map((b) => ({ ...mixOf(b), project: code, raw: b.block, block: b.block ? `Tòa ${b.block}` : 'Chưa xếp tòa', total: false }));
    const sum = MIX.reduce((t, x) => ({ ...t, [x.key]: rows.reduce((a, r) => a + r[x.key], 0) }), {} as Mix);
    return { code, name: P.find((p) => p.code === code)?.name ?? '', rows: [...rows, { ...sum, project: code, raw: null, block: `Cộng ${code}`, total: true }], sum };
  });
  const debtCols: Column<Project>[] = [
    { id: 'name', header: 'Dự án', value: (p) => `${p.code} · ${p.name}`, footer: 'Tổng' },
    { id: 'debt', header: 'Còn phải thu', kind: 'money', value: (p) => p.debt, cell: (p) => <Drill href={at('/tien-do-thanh-toan', p.code, '')}>{n0(p.debt)}</Drill>, footer: n0(debt) },
    { id: 'overdue', header: 'Quá hạn chưa thu', kind: 'money', value: (p) => p.overdue, cell: (p) => <Drill href={at('/tien-do-thanh-toan', p.code, '')}><span className={p.overdue ? 'font-medium text-danger' : ''}>{n0(p.overdue)}</span></Drill>, footer: n0(overdue) },
    { id: 'late', header: 'Khách chậm TT', kind: 'number', value: (p) => p.late, footer: n0(total(P, 'late')) },
    { id: 'notDue', header: 'Chưa đến hạn', kind: 'money', value: (p) => Math.max(0, p.debt - p.overdue), footer: n0(Math.max(0, debt - overdue)) },
    { id: 'mix', header: 'Cơ cấu', cell: (p) => <MixBar parts={[{ value: p.overdue, cls: 'bg-danger', label: 'Quá hạn chưa thu' }, { value: Math.max(0, p.debt - p.overdue), cls: 'bg-info', label: 'Chưa đến hạn' }]} /> },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {picker}
        <span className="ml-auto text-sm text-muted">Cập nhật {new Date(data.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button>
      </div>
      <Part n={1} title="Doanh thu toàn dự án" icon={<Building2 />} hint="Căn đã bán lấy giá trị hợp đồng, căn chưa bán lấy giá trên bảng hàng (hoặc giá ước tính), tại thời điểm hiện tại">
        <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Được thu toàn dự án" value={money(saleValue) || '0'} hint={`${total(P, 'units')} căn trên bảng hàng`} icon={Building2} tone="info"  onClick={() => router.push(at('/hop-dong-ban'))} />
          <StatCard label="Đã thu" value={money(paid) || '0'} hint={`${pct(paid, saleValue)} được thu toàn dự án`} icon={Wallet} tone="success" onClick={() => router.push(at('/thu-tien'))} />
          <StatCard label="Còn được thu" value={money(saleValue - paid) || '0'} hint={`${pct(saleValue - paid, saleValue)} được thu toàn dự án`} icon={HandCoins} tone="violet"  onClick={() => router.push(at('/cong-no-khach-hang'))} />
          <StatCard label="Căn đã bán / tổng căn" value={`${total(P, 'sold')} / ${total(P, 'units')}`} hint={`${pct(total(P, 'sold'), total(P, 'units'))} số căn toàn dự án`} icon={FileSignature} tone="neutral" onClick={() => router.push(at('/bang-hang'))} />
        </div>
        <Card><CardHeader title="Theo dự án" /><CardContent><DataTable columns={revenueCols} rows={P} rowKey={(p) => p.code} emptyText="Chưa có sản phẩm" /></CardContent></Card>
      </Part>
      <Part n={2} title="Dự kiến thu 12 tháng tới" icon={<CalendarPlus />} hint="Theo lịch các đợt thanh toán của hợp đồng đã ký, tính đến hôm nay. Hợp đồng nạp từ tệp công nợ chưa có lịch đợt nên phần chưa đến hạn nằm ở «Sau 12 tháng / chưa có ngày»">
        <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Tổng giá trị hợp đồng đã ký" value={money(contractValue) || '0'} hint={`${total(P, 'contracts')} hợp đồng hiệu lực`} icon={FileSignature} tone="info" onClick={() => router.push(at('/hop-dong-ban'))} />
          <StatCard label="Đã thu" value={money(paid) || '0'} hint={`${pct(paid, contractValue)} giá trị hợp đồng`} icon={Wallet} tone="success"  onClick={() => router.push(at('/thu-tien'))} />
          <StatCard label="Còn phải thu" value={money(remaining) || '0'} hint={`${pct(remaining, contractValue)} giá trị hợp đồng`} icon={HandCoins} tone="violet" onClick={() => router.push(at('/cong-no-khach-hang'))} />
          <StatCard label="Dự kiến thu 12 tháng tới" value={money(total(P, 'next12')) || '0'} hint={`đến ${data.months.at(-1)!.month.slice(5)}/${data.months.at(-1)!.month.slice(0, 4)}`} icon={CalendarDays} tone="warning"  onClick={() => router.push(at('/tien-do-thanh-toan'))} />
        </div>
        <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
          <Card><CardHeader title="Theo dự án" /><CardContent><DataTable columns={forecastCols} rows={P.filter((p) => p.contracts)} rowKey={(p) => p.code} emptyText="Chưa có hợp đồng đã ký" /></CardContent></Card>
          <Card>
            <CardHeader title="Dự kiến thu từng tháng" description="Tháng này gồm cả phần đã đến hạn chưa thu" />
            <CardContent><BarsChart data={data.months.map((x) => ({ m: `${x.month.slice(5)}/${x.month.slice(2, 4)}`, amount: x.amount }))} x="m" series={[{ key: 'amount', label: 'Dự kiến thu' }]} format={dong} height={240} /></CardContent>
          </Card>
        </div>
      </Part>
      {lg('contracts') > 0 && (
        <Card className="mb-6">
          <CardHeader title="Theo sổ công nợ (trước khi có app)" description="Hợp đồng nạp từ sổ công nợ trước khi có app Kinh doanh: không tính vào các số trên" />
          <CardContent><DataTable columns={ledgerCols} rows={P.filter((p) => p.ledger?.contracts)} rowKey={(p) => p.code} /></CardContent>
        </Card>
      )}
      <Part n={3} title="Bảng hàng" icon={<Building2 />} hint="Tình trạng căn tại thời điểm hiện tại">
        <div className="flex flex-col gap-3">
          {byProject.map((p) => (
            <Card key={p.code}>
              <CardHeader title={`${p.code} · ${p.name}`} description={`${units(p.sum).toLocaleString('vi-VN')} căn · đã bán ${p.sum.sold.toLocaleString('vi-VN')} · còn bán ${p.sum.free.toLocaleString('vi-VN')}`}
                actions={<Button size="sm" variant="ghost" asChild><Link href={at('/bang-hang', p.code, '')}>Mở bảng hàng<ArrowRight /></Link></Button>} />
              <CardContent><DataTable columns={boardCols} rows={p.rows} rowKey={(r) => r.block} emptyText="Chưa có sản phẩm" /></CardContent>
            </Card>
          ))}
          {!byProject.length && <Card><CardContent><p className="text-sm text-muted">Chưa có sản phẩm</p></CardContent></Card>}
          <div className="flex flex-wrap gap-4 text-xs text-muted">{MIX.map((x) => <span key={x.key} className="flex items-center gap-1.5"><i className={`size-2.5 rounded-sm ${x.cls}`} />{x.label}</span>)}</div>
        </div>
      </Part>
      <Part n={4} title={`Kế hoạch thu ${m.from === m.to ? 'tháng' : 'kỳ'} ${ml}`} icon={<CalendarCheck />} hint="Thực thu trong kỳ so với kế hoạch thu đã duyệt của kỳ và của năm">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label={`Kế hoạch thu ${ml}`} value={money(m.plan) || '0'} hint="theo kế hoạch thu đã duyệt" icon={CalendarCheck} tone="info" onClick={() => router.push(at('/tien-do-thanh-toan'))} />
          <StatCard label="Thực thu trong kỳ" value={money(m.actual) || '0'} hint="phiếu thu trong kỳ" icon={Wallet} tone="success" onClick={() => router.push(at('/thu-tien'))} />
          <StatCard label="So với kế hoạch kỳ" value={m.plan ? pct(m.actual, m.plan) : '—'} hint={m.plan ? undefined : 'kỳ này chưa có kế hoạch thu được duyệt'} icon={CalendarDays} tone="violet"  onClick={() => router.push(at('/ke-hoach-thu-kd'))} />
          <StatCard label="So với kế hoạch năm" value={m.yearPlan ? pct(m.yearActual, m.yearPlan) : '—'} hint={`thu ${money(m.yearActual) || '0'} / ${money(m.yearPlan) || '0'} năm ${y}`} icon={CalendarPlus} tone="neutral"  onClick={() => router.push(at('/ke-hoach-thu-kd'))} />
        </div>
      </Part>
      <Part n={5} title="Công nợ còn phải thu đến thời điểm hiện tại" icon={<AlarmClock />} hint="Các khoản đã đến hạn theo lịch thanh toán mà khách chưa thanh toán">
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Quá hạn chưa thu" value={money(overdue) || '0'} hint={`${total(P, 'late')} khách chậm thanh toán · ${pct(overdue, debt)} số còn phải thu`} icon={AlarmClock} tone={overdue ? 'danger' : 'success'} onClick={() => router.push(at('/tien-do-thanh-toan'))} />
          <StatCard label="Sắp đến hạn (7 ngày tới)" value={money(data.due7) || '0'} hint="cần nhắc khách thanh toán" icon={BellRing} tone="warning" onClick={() => router.push(at('/tien-do-thanh-toan'))} />
          <StatCard label="Chưa đến hạn" value={money(Math.max(0, debt - overdue)) || '0'} hint={`tổng còn phải thu ${money(debt) || '0'}`} icon={CalendarDays} tone="info" onClick={() => router.push(at('/cong-no-khach-hang'))} />
        </div>
        <Card><CardHeader title="Công nợ theo dự án" /><CardContent><DataTable columns={debtCols} rows={P.filter((p) => p.debt > 0)} rowKey={(p) => p.code} emptyText="Không còn công nợ" /></CardContent></Card>
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted"><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-danger" />Quá hạn chưa thu</span><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-info" />Chưa đến hạn</span></div>
      </Part>
      <Progress project={project} />
    </>
  );
}

/** Their two closing panels: how files, contracts and hand-overs stand, and the backlog of work by kind. */
function Progress({ project }: { project: string }) {
  const q = project ? `&project=${project}` : '';
  const { data: noxh } = useData<{ counts: Record<string, number> }>(`/api/sale/noxh-files?size=1${q}`);
  const { data: contracts } = useData<{ counts: Record<string, number> }>(`/api/sale/contracts?size=1&source=app${q}`);
  const { data: handover } = useData<{ stages: Record<string, number> }>(`/api/sale/handovers?size=1&source=app${q}`);
  const { data: work } = useData<{ kinds: Record<string, string>; items: Work[] }>('/api/sale/my-day?all=1');
  const n = (r: Record<string, number> | undefined, ...ks: string[]) => ks.reduce((t, k) => t + (r?.[k] ?? 0), 0);
  const figures: [number, string, string][] = [
    [n(noxh?.counts, 'DRAFT', 'RETURNED'), 'Hồ sơ NOXH đang xử lý', '/ho-so-noxh'], [n(noxh?.counts, 'REVIEW'), 'Hồ sơ chờ xét duyệt', '/ho-so-noxh'], [n(noxh?.counts, 'APPROVED'), 'Hồ sơ đạt', '/ho-so-noxh'],
    [n(contracts?.counts, 'DRAFT', 'LEGAL_REVIEW'), 'HĐ dự thảo / rà soát', '/hop-dong-ban'], [n(contracts?.counts, 'READY'), 'HĐ chờ ký', '/lich-ky-hop-dong'], [n(contracts?.counts, 'SIGNED'), 'HĐ đã ký', '/hop-dong-ban'],
    [n(handover?.stages, 'DATE'), 'Chờ hẹn khách (đủ điều kiện)', '/ban-giao-so'], [n(handover?.stages, 'BOOKED'), 'Đã hẹn khách', '/ban-giao-so'], [n(handover?.stages, 'TERMS', 'DATE', 'BOOKED'), 'Đã ký, chưa bàn giao', '/ban-giao-so'],
  ];
  const kinds = work ? Object.entries(work.kinds).map(([k, l]) => ({ k, l, n: work.items.filter((w) => w.kind === k).length, red: work.items.filter((w) => w.kind === k && w.level === 'r').length })).filter((x) => x.n) : [];
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_24rem]">
      <Card>
        <CardHeader title="Tiến độ hồ sơ – hợp đồng – bàn giao" />
        <CardContent>
          <div className="grid grid-cols-3 gap-3">
            {figures.map(([v, l, href]) => (
              <Link key={l} href={href} className="rounded-lg border border-border p-3 hover:bg-surface-2">
                <div className="text-2xl font-semibold text-navy">{v.toLocaleString('vi-VN')}</div>
                <div className="text-sm text-muted">{l}</div>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Cảnh báo tồn đọng" actions={<Button size="sm" variant="ghost" asChild><Link href="/viec-kinh-doanh">Xem tất cả<ArrowRight /></Link></Button>} />
        <CardContent>
          {kinds.length ? kinds.map((x) => (
            <Link key={x.k} href="/viec-kinh-doanh" className="flex items-center gap-3 border-b border-border py-2 text-sm last:border-0">
              <span className={`flex size-7 items-center justify-center rounded-full text-xs font-semibold ${x.red ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{x.n}</span>{x.l}
            </Link>
          )) : <p className="text-sm text-muted">Không có việc tồn đọng</p>}
        </CardContent>
      </Card>
    </div>
  );
}
