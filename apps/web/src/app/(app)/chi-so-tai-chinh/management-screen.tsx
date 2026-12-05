'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { ArrowLeftRight, Banknote, Building2, Download, Gauge, HandCoins, Landmark, Percent, Scale, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { amount, monthLabel, today } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';
import { TRANSFER_STATUS } from '../giao-dich-noi-bo/intercompany-screen';

type Kind = 'kpi' | 'bank' | 'internal' | 'variance' | 'capital';
interface Bank { bank: string; cash: string; share: number | null; limit: string; drawn: string; expiresOn: string | null }
interface Transfer { id: string; code: string; month: string; fromName: string; toName: string; content: string; amount: string; actualAmount: string; diff: string; status: keyof typeof TRANSFER_STATUS }
interface Data {
  from: string; to: string;
  kpi: { cash: string; coverage: number | null; collectRate: number | null; spendRate: number | null; net: string };
  variance: { planIn: string; actualIn: string; diffIn: string; rateIn: number | null; planOut: string; actualOut: string; diffOut: string; rateOut: number | null };
  workingCapital: { receivable: string; payable: string; net: string; cash: string };
  counts: Record<'plans' | 'commitments' | 'accounts' | 'limits' | 'transfers', number>;
  banks: Bank[]; transfers: Transfer[];
}
type Line = { label: string; basis: string; value: string };

const TITLE: Record<Kind, string> = { kpi: 'Chỉ số tài chính', bank: 'Rủi ro ngân hàng', internal: 'Đối chiếu nội bộ', variance: 'Biến động dòng tiền', capital: 'Vốn lưu động' };
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);
const times = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')} lần`);

/** BC4, BC5, BC7, BC8 and BC10 of the Khối's management suite, one figure set read five ways. */
export function ManagementScreen({ kind }: { kind: Kind }) {
  const [from, setFrom] = useState(`${today().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today());
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [d, setD] = useState<Data>();
  useEffect(() => { setD(undefined); api<Data>(`/api/finance/management/suite?from=${from}&to=${to}${entity ? `&entity=${entity}` : ''}`).then(setD, (e: Error) => toast.error(e.message)); }, [from, to, entity]);
  const lineCols: Column<Line>[] = [{ id: 'l', header: 'Chỉ tiêu', value: (r) => r.label }, { id: 'b', header: 'Công thức', value: (r) => r.basis }, { id: 'v', header: 'Kết quả', kind: 'number', value: (r) => r.value }];
  const lines = (rows: Line[]) => (
    // short list: a few computed figures
    <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={lineCols} rows={rows} rowKey={(r) => r.label} />
  );
  const exportRows = (): [string[], (string | number | null)[][]] => {
    if (!d) return [[], []];
    if (kind === 'bank') return [['Ngân hàng', 'Tiền gửi', 'Tỷ trọng', 'Hạn mức', 'Dư nợ', 'Hết hạn'], d.banks.map((b) => [b.bank, Number(b.cash), b.share, Number(b.limit), Number(b.drawn), b.expiresOn && vnDate(b.expiresOn)])];
    if (kind === 'internal') return [['Mã', 'Tháng', 'Bên chuyển', 'Bên nhận', 'Nội dung', 'Kế hoạch', 'Thực hiện', 'Chênh lệch'], d.transfers.map((t) => [t.code, monthLabel(t.month), t.fromName, t.toName, t.content, Number(t.amount), Number(t.actualAmount), Number(t.diff)])];
    if (kind === 'variance') return [['Chỉ tiêu', 'Kế hoạch', 'Thực hiện', 'Chênh lệch', 'Tỷ lệ'], [['Thu', Number(d.variance.planIn), Number(d.variance.actualIn), Number(d.variance.diffIn), d.variance.rateIn], ['Chi', Number(d.variance.planOut), Number(d.variance.actualOut), Number(d.variance.diffOut), d.variance.rateOut]]];
    if (kind === 'capital') return [['Thành phần', 'Giá trị'], [['Phải thu quản trị', Number(d.workingCapital.receivable)], ['Phải trả quản trị', Number(d.workingCapital.payable)], ['Vốn lưu động ròng', Number(d.workingCapital.net)]]];
    return [['Chỉ số', 'Kết quả'], [['Tiền hiện có', Number(d.kpi.cash)], ['Đảm bảo cam kết (lần)', d.kpi.coverage], ['Tỷ lệ thực thu (%)', d.kpi.collectRate], ['Tỷ lệ thực chi (%)', d.kpi.spendRate], ['Dòng tiền thuần', Number(d.kpi.net)]]];
  };

  const body = () => {
    if (!d) return <Skeleton className="h-96" />;
    if (kind === 'kpi') return <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tiền hiện có" value={amount(d.kpi.cash)} icon={Wallet} tone="info" />
        <StatCard label="Đảm bảo cam kết" value={times(d.kpi.coverage)} icon={Gauge} tone={d.kpi.coverage === null || d.kpi.coverage >= 1 ? 'success' : 'danger'} />
        <StatCard label="Tỷ lệ thực thu" value={pct(d.kpi.collectRate)} icon={Percent} tone="success" />
        <StatCard label="Tỷ lệ thực chi" value={pct(d.kpi.spendRate)} icon={Percent} tone="warning" />
      </div>
      {lines([
        { label: 'Dòng tiền thuần', basis: 'Thực thu - Thực chi', value: amount(d.kpi.net) },
        { label: 'Khả năng đảm bảo', basis: 'Tiền hiện có / Cam kết chi', value: times(d.kpi.coverage) },
        { label: 'Tỷ lệ thực thu', basis: 'Thực thu / Kế hoạch thu đã duyệt', value: pct(d.kpi.collectRate) },
        { label: 'Tỷ lệ thực chi', basis: 'Thực chi / Kế hoạch chi đã duyệt', value: pct(d.kpi.spendRate) },
      ])}
    </>;
    if (kind === 'bank') {
      const sum = (k: 'cash' | 'limit' | 'drawn') => d.banks.reduce((s, b) => s + Number(b[k]), 0);
      const cols: Column<Bank>[] = [
        { id: 'bank', header: 'Ngân hàng', value: (b) => b.bank, footer: <b>Tổng cộng</b> },
        { id: 'cash', header: 'Tiền gửi', kind: 'number', value: (b) => amount(b.cash), footer: <b>{amount(sum('cash'))}</b> },
        { id: 'share', header: 'Tỷ trọng', kind: 'number', value: (b) => pct(b.share) },
        { id: 'limit', header: 'Hạn mức', kind: 'number', value: (b) => amount(b.limit), footer: <b>{amount(sum('limit'))}</b> },
        { id: 'drawn', header: 'Dư nợ', kind: 'number', value: (b) => amount(b.drawn), footer: <b>{amount(sum('drawn'))}</b> },
        { id: 'exp', header: 'Hết hạn', kind: 'date', value: (b) => (b.expiresOn ? vnDate(b.expiresOn) : null) },
      ];
      return <>
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Tiền tại ngân hàng" value={amount(sum('cash'))} icon={Building2} tone="info" />
          <StatCard label="Tổng hạn mức" value={amount(sum('limit'))} icon={Landmark} tone="success" />
          <StatCard label="Dư nợ" value={amount(sum('drawn'))} icon={Banknote} tone="danger" />
        </div>
        {/* read only: a report, few banks */}
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={d.banks} paging="local" rowKey={(b) => b.bank} emptyText="Không có số dư tài khoản hay hạn mức trong phạm vi đã chọn." />
      </>;
    }
    if (kind === 'internal') {
      const planned = d.transfers.reduce((s, t) => s + Number(t.amount), 0), done = d.transfers.reduce((s, t) => s + Number(t.actualAmount), 0);
      const cols: Column<Transfer>[] = [
        { id: 'code', header: 'Mã', kind: 'code', value: (t) => t.code },
        { id: 'from', header: 'Bên chuyển', value: (t) => t.fromName },
        { id: 'to', header: 'Bên nhận', value: (t) => t.toName },
        { id: 'content', header: 'Nội dung', value: (t) => t.content || null },
        { id: 'plan', header: 'Kế hoạch', kind: 'number', value: (t) => amount(t.amount) },
        { id: 'actual', header: 'Thực hiện', kind: 'number', value: (t) => amount(t.actualAmount) },
        { id: 'diff', header: 'Chênh lệch', kind: 'number', value: (t) => amount(t.diff) },
        { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</Badge> },
      ];
      return <>
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Kế hoạch luân chuyển" value={amount(planned)} icon={ArrowLeftRight} tone="info" />
          <StatCard label="Đã thực hiện" value={amount(done)} icon={HandCoins} tone="success" />
          <StatCard label="Còn lại" value={amount(planned - done)} icon={Scale} tone={planned - done ? 'warning' : 'success'} />
        </div>
        {/* read only: transfers are edited on Giao dịch nội bộ */}
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={d.transfers} paging="local" rowKey={(t) => t.id} emptyText="Không có giao dịch nội bộ trong phạm vi đã chọn." />
      </>;
    }
    if (kind === 'variance') {
      type V = { label: string; plan: string; actual: string; diff: string; rate: number | null };
      const rows: V[] = [{ label: 'Thu', plan: d.variance.planIn, actual: d.variance.actualIn, diff: d.variance.diffIn, rate: d.variance.rateIn }, { label: 'Chi', plan: d.variance.planOut, actual: d.variance.actualOut, diff: d.variance.diffOut, rate: d.variance.rateOut }];
      const cols: Column<V>[] = [{ id: 'l', header: 'Chỉ tiêu', value: (r) => r.label }, { id: 'p', header: 'Kế hoạch', kind: 'number', value: (r) => amount(r.plan) }, { id: 'a', header: 'Thực hiện', kind: 'number', value: (r) => amount(r.actual) }, { id: 'd', header: 'Chênh lệch', kind: 'number', value: (r) => amount(r.diff) }, { id: 'r', header: 'Tỷ lệ', kind: 'number', value: (r) => pct(r.rate) }];
      return <>
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Kế hoạch thu" value={amount(d.variance.planIn)} icon={TrendingUp} tone="info" />
          <StatCard label="Thực thu" value={amount(d.variance.actualIn)} icon={TrendingUp} tone="success" />
          <StatCard label="Kế hoạch chi" value={amount(d.variance.planOut)} icon={TrendingDown} tone="warning" />
          <StatCard label="Thực chi" value={amount(d.variance.actualOut)} icon={TrendingDown} tone="danger" />
        </div>
        {/* short list: in and out */}
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={rows} rowKey={(r) => r.label} />
      </>;
    }
    return <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Phải thu quản trị" value={amount(d.workingCapital.receivable)} icon={HandCoins} tone="info" />
        <StatCard label="Phải trả, cam kết" value={amount(d.workingCapital.payable)} icon={Banknote} tone="danger" />
        <StatCard label="Vốn lưu động ròng" value={amount(d.workingCapital.net)} icon={Scale} tone={Number(d.workingCapital.net) >= 0 ? 'success' : 'warning'} />
        <StatCard label="Tiền hiện có" value={amount(d.workingCapital.cash)} icon={Wallet} tone="violet" />
      </div>
      {lines([
        { label: 'Phải thu quản trị', basis: 'Kế hoạch thu đã duyệt - Thực thu', value: amount(d.workingCapital.receivable) },
        { label: 'Phải trả quản trị', basis: 'Đề xuất chi đã duyệt - Đã thanh toán', value: amount(d.workingCapital.payable) },
        { label: 'Vốn lưu động ròng', basis: 'Phải thu - Phải trả', value: amount(d.workingCapital.net) },
      ])}
    </>;
  };

  return (
    <>
      <PageHeader title={TITLE[kind]} actions={<Button size="sm" disabled={!d} onClick={() => { const [h, r] = exportRows(); downloadXlsx(`${TITLE[kind]}-${from}-${to}`, h, r); }}><Download />Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="entity"><div className="w-72"><Select id="entity" value={entity} options={[{ value: '', label: 'Toàn Khối' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {d && <p className="mb-4 text-sm text-muted">{d.counts.plans} kế hoạch đã duyệt · {d.counts.commitments} cam kết chi · {d.counts.accounts} tài khoản · {d.counts.limits} hạn mức · {d.counts.transfers} giao dịch nội bộ</p>}
      {body()}
    </>
  );
}
