'use client';

import { Button, DataTable, downloadXlsx, PageHeader, Select, StatCard, Tabs, useData, type Column } from '@home/ui';
import { Download, HandCoins, Landmark, ShieldCheck } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';
import { byEntity, entityOptions } from '@/lib/payroll';

type Rates = Record<string, number>;
interface Entity { code: string; name: string }
interface Month { month: string; status: string; people: number; base: number; employer: number; employee: number; insurance: number; union: number; unionUp: number; total: number }
interface Line { userId: string; code: string; name: string; entity: string | null; insuranceNo: string; base: number; emp: { social: number; health: number; unemployment: number }; er: { social: number; health: number; unemployment: number; union: number }; unionUp: number }
type Tab = 'nop' | 'bh' | 'cd';
const TITLE: Record<Tab, string> = { nop: 'Tổng hợp nộp bảo hiểm – công đoàn', bh: 'Bảng trích nộp bảo hiểm hàng tháng', cd: 'Bảng trích nộp công đoàn hàng tháng' };
const pct = (v: number | undefined) => `${String(Math.round((v ?? 0) * 10000) / 100).replace('.', ',')}%`;
const thisYear = Number(thisMonth().slice(0, 4));
const YEARS = [thisYear, thisYear - 1, thisYear - 2].map((y) => ({ value: String(y), label: `Năm ${y}` }));
const STATUS: Record<string, string> = { OPEN: 'Đang chấm công', CONFIRMING: 'Đang xác nhận công', CALCULATED: 'Đã tính lương', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', PAID: 'Đã chi lương' };

/** NOP, BH-01 and CĐ-01 of the Khối's HCNS app, drawn from our payroll runs: what goes to social insurance and the union. */
export function InsuranceScreen() {
  const router = useRouter();
  const tab = (useSearchParams().get('tab') as Tab | null) ?? 'nop';
  const switcher = <Tabs className="mb-4" value={tab} onChange={(v) => router.replace(v === 'nop' ? '/bao-hiem-cong-doan' : `/bao-hiem-cong-doan?tab=${v}`)} tabs={[{ value: 'nop', label: 'Tổng hợp nộp' }, { value: 'bh', label: 'Bảo hiểm' }, { value: 'cd', label: 'Công đoàn' }]} />;
  return tab === 'nop' ? <Summary switcher={switcher} /> : <MonthSheet tab={tab} switcher={switcher} />;
}

function Summary({ switcher }: { switcher: React.ReactNode }) {
  const router = useRouter();
  const [year, setYear] = useState(String(thisYear));
  const [entity, setEntity] = useState('');
  const { data, loading } = useData<{ months: Month[]; entities: Entity[] }>(`/api/payroll/insurance/year/${year}${entity ? `?entity=${entity}` : ''}`);
  const rows = data?.months;
  const sum = (k: keyof Month) => rows?.reduce((s, r) => s + Number(r[k]), 0) ?? 0;
  const cols: Column<Month>[] = [
    { id: 'month', header: 'Tháng', kind: 'code', value: (r) => monthLabel(r.month) },
    { id: 'people', header: 'Số NLĐ đóng BH', kind: 'number', value: (r) => r.people },
    { id: 'base', header: 'Quỹ lương đóng BH', kind: 'money', value: (r) => r.base },
    { id: 'employer', header: 'BH doanh nghiệp', kind: 'money', value: (r) => r.employer },
    { id: 'employee', header: 'BH người lao động', kind: 'money', value: (r) => r.employee },
    { id: 'insurance', header: 'Tổng BH phải nộp', kind: 'money', value: (r) => r.insurance },
    { id: 'union', header: 'KPCĐ công ty', kind: 'money', value: (r) => r.union },
    { id: 'unionUp', header: 'CĐ nộp cấp trên', kind: 'money', value: (r) => r.unionUp },
    { id: 'total', header: 'Tổng phải nộp', kind: 'money', value: (r) => r.total },
    { id: 'status', header: 'Bảng lương', kind: 'status', value: (r) => STATUS[r.status] ?? r.status },
  ];
  return (
    <>
      <PageHeader title={TITLE.nop} description={`Năm ${year}`} actions={<>
        <div className="w-56"><Select value={entity} options={entityOptions(data?.entities ?? [], [])} onChange={setEntity} /></div>
        <div className="w-36"><Select value={year} options={YEARS} onChange={setYear} /></div>
      </>} />
      {switcher}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="BH phải nộp" value={new Intl.NumberFormat('vi-VN').format(sum('insurance'))} hint="đ" icon={ShieldCheck} />
        <StatCard label="CĐ nộp cấp trên" value={new Intl.NumberFormat('vi-VN').format(sum('unionUp'))} hint="đ" icon={HandCoins} tone="violet" />
        <StatCard label="Tổng phải nộp" value={new Intl.NumberFormat('vi-VN').format(sum('total'))} hint="đ" icon={Landmark} tone="success" />
      </div>
      {/* read only: a row opens that month's insurance sheet. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} loading={loading} paging="local" rowKey={(r) => r.month} onRowClick={(r) => router.push(`/bao-hiem-cong-doan?tab=bh&month=${r.month}${entity ? `&entity=${entity}` : ''}`)} emptyText="Chưa có bảng lương nào trong năm" />
    </>
  );
}

function MonthSheet({ tab, switcher }: { tab: 'bh' | 'cd'; switcher: React.ReactNode }) {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get('month') ?? thisMonth());
  const [entity, setEntity] = useState(params.get('entity') ?? '');
  const { data, loading } = useData<{ status: string | null; rates: Rates; rows: Line[]; entities: Entity[] }>(`/api/payroll/${month}/insurance`);
  const r = data?.rates ?? {};
  const insured = data?.rows.filter((x) => x.base > 0);
  const rows = insured && byEntity(insured, entity);
  const money = (id: string, header: string, value: (l: Line) => number): Column<Line> => ({ id, header, kind: 'money', value });
  const cols: Column<Line>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (l) => l.code },
    { id: 'name', header: 'Họ và tên', value: (l) => l.name },
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (l) => l.entity ?? '', optional: true },
    { id: 'ins', header: 'Số sổ BHXH', value: (l) => l.insuranceNo, optional: true },
    money('base', 'Tiền lương đóng BH', (l) => l.base),
    ...(tab === 'bh' ? [
      money('erS', `DN BHXH (${pct(r.erSocial)})`, (l) => l.er.social), money('erH', `DN BHYT (${pct(r.erHealth)})`, (l) => l.er.health), money('erU', `DN BHTN (${pct(r.erUnemployment)})`, (l) => l.er.unemployment),
      money('empS', `NLĐ BHXH (${pct(r.empSocial)})`, (l) => l.emp.social), money('empH', `NLĐ BHYT (${pct(r.empHealth)})`, (l) => l.emp.health), money('empU', `NLĐ BHTN (${pct(r.empUnemployment)})`, (l) => l.emp.unemployment),
      money('total', 'Tổng phải nộp', (l) => l.er.social + l.er.health + l.er.unemployment + l.emp.social + l.emp.health + l.emp.unemployment),
    ] : [
      money('kp', `KPCĐ công ty trích (${pct(r.erUnion)})`, (l) => l.er.union), money('up', `Nộp cấp trên (${pct(r.unionUpShare)})`, (l) => l.unionUp), money('kept', 'Để lại công đoàn cơ sở', (l) => l.er.union - l.unionUp),
    ]),
  ];
  const total = (f: (l: Line) => number) => new Intl.NumberFormat('vi-VN').format(rows?.reduce((s, l) => s + f(l), 0) ?? 0);
  const exportXlsx = () => rows && downloadXlsx(`${tab === 'bh' ? 'trich-nop-bao-hiem' : 'trich-nop-cong-doan'}-${month}${entity ? `-${entity}` : ''}`, cols.map((c) => c.header), rows.map((l) => cols.map((c) => c.value!(l) as string | number)));
  return (
    <>
      <PageHeader title={TITLE[tab]} description={`Tháng ${monthLabel(month)}${data?.status ? ` · ${STATUS[data.status] ?? data.status}` : ' · chưa có bảng lương'}`}
        actions={<><div className="w-56"><Select value={entity} options={entityOptions(data?.entities ?? [], insured ?? [])} onChange={setEntity} /></div><div className="w-44"><Select value={month} options={monthOptions()} onChange={setMonth} /></div><Button size="sm" onClick={exportXlsx}><Download />Xuất Excel</Button></>} />
      {switcher}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Quỹ lương đóng BH" value={total((l) => l.base)} hint="đ" icon={Landmark} />
        {tab === 'bh' ? <>
          <StatCard label="Phần doanh nghiệp" value={total((l) => l.er.social + l.er.health + l.er.unemployment)} hint="đ" icon={ShieldCheck} tone="violet" />
          <StatCard label="Phần người lao động" value={total((l) => l.emp.social + l.emp.health + l.emp.unemployment)} hint="đ" icon={ShieldCheck} tone="success" />
        </> : <>
          <StatCard label="KPCĐ công ty trích" value={total((l) => l.er.union)} hint="đ" icon={HandCoins} tone="violet" />
          <StatCard label="Nộp cấp trên" value={total((l) => l.unionUp)} hint="đ" icon={HandCoins} tone="success" />
        </>}
      </div>
      {/* read only: the sheet is worked out from the payroll run; corrections are made there. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} loading={loading} paging="local" rowKey={(l) => l.userId} emptyText="Tháng này chưa tính lương" />
    </>
  );
}
