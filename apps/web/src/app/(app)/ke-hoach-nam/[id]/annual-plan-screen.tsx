'use client';

import { api, Badge, Button, buttonVariants, Card, CardContent, CardHeader, confirm, DataTable, ExcelImportSheet, Field, MoneyInput, PageHeader, prompt, Sheet, Skeleton, StatCard, Tabs, toast, type Column } from '@home/ui';
import { Banknote, CheckCheck, Download, FileInput, FileSpreadsheet, Landmark, Save, Send, TrendingUp, Undo2, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { amount, FISCAL_MONTHS, PLAN_STATUS, type PlanStatus } from '@/lib/finance';

type Grid = Record<string, number[]>;
interface Model { opening: number; cashIn: Grid; cashOut: Grid; revenue: Grid; costs: Grid; balanceSheet: Record<string, number> }
interface Plan { id: string; code: string; entityName: string; fiscalYear: number; version: number; status: PlanStatus; waitingOn: { label: string } | null; canEdit: boolean; opening: string; cashIn: Record<string, string[]>; cashOut: Record<string, string[]>; revenue: Record<string, string[]>; costs: Record<string, string[]>; balanceSheet: Record<string, string> }
interface Rows { cashIn: Record<string, string>; cashOut: Record<string, string>; revenue: Record<string, string>; costs: Record<string, string>; balanceSheet: Record<string, string> }
type Sheet = 'cashIn' | 'cashOut' | 'revenue' | 'costs' | 'budget' | 'pnl' | 'bs';

const ASSET_KEYS = ['asset_st_investments', 'asset_receivables', 'asset_inventory', 'asset_fixed', 'asset_other'];
const toNum = (g: Record<string, string[]>): Grid => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map(Number)]));
const toStr = (g: Grid) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map((x) => String(Math.round(x || 0)))]));
const col = (g: Grid) => Array.from({ length: 12 }, (_, i) => Object.values(g).reduce((s, r) => s + (r[i] ?? 0), 0));
const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);

/** The Khối's annualComputed, live as the sheets are typed; the server computes the same before it lets the plan go. */
function compute(m: Model) {
  const cashIn = col(m.cashIn), cashOut = col(m.cashOut), revenue = col(m.revenue), costs = col(m.costs);
  const opening: number[] = [], closing: number[] = [];
  for (let i = 0; i < 12; i++) { opening.push(i ? closing[i - 1]! : m.opening); closing.push(opening[i]! + cashIn[i]! - cashOut[i]!); }
  const bs = (k: string) => m.balanceSheet[k] ?? 0;
  const assets = closing[11]! + sum(ASSET_KEYS.map(bs));
  const sources = sum(Object.keys(m.balanceSheet).filter((k) => !ASSET_KEYS.includes(k)).map(bs));
  return { cashIn, cashOut, revenue, costs, opening, closing, net: cashIn.map((v, i) => v - cashOut[i]!), profit: revenue.map((v, i) => v - costs[i]!), assets, sources, difference: assets - sources };
}

/** FIN-AN01: one legal entity's annual plan, the Khối's sheets (thu, chi, doanh thu, chi phí, ngân sách, KQKD, CĐKT). */
export function AnnualPlanScreen({ id }: { id: string }) {
  const [plan, setPlan] = useState<Plan>();
  const [rows, setRows] = useState<Rows>();
  const [m, setM] = useState<Model>();
  const [sheet, setSheet] = useState<Sheet>('cashIn');
  const [dirty, setDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  const load = useCallback(() => {
    Promise.all([api<Plan>(`/api/finance/annual-plans/${id}`), api<Rows>('/api/finance/annual-plans/rows')]).then(([p, r]) => {
      setPlan(p); setRows(r); setDirty(false);
      setM({ opening: Number(p.opening), cashIn: toNum(p.cashIn), cashOut: toNum(p.cashOut), revenue: toNum(p.revenue), costs: toNum(p.costs), balanceSheet: Object.fromEntries(Object.entries(p.balanceSheet).map(([k, v]) => [k, Number(v)])) });
    }, (e: Error) => toast.error(e.message));
  }, [id]);
  useEffect(load, [load]);
  const c = useMemo(() => (m ? compute(m) : null), [m]);
  if (!plan || !rows || !m || !c) return <Skeleton className="h-96" />;

  const edit = plan.canEdit;
  const setCell = (s: 'cashIn' | 'cashOut' | 'revenue' | 'costs', key: string, i: number, v: number | null) => {
    setDirty(true);
    setM((x) => { const row = [...(x![s][key] ?? Array<number>(12).fill(0))]; row[i] = v ?? 0; return { ...x!, [s]: { ...x![s], [key]: row } }; });
  };
  const save = async () => {
    await api(`/api/finance/annual-plans/${id}`, { method: 'PATCH', body: { opening: String(Math.round(m.opening)), cashIn: toStr(m.cashIn), cashOut: toStr(m.cashOut), revenue: toStr(m.revenue), costs: toStr(m.costs), balanceSheet: Object.fromEntries(Object.entries(m.balanceSheet).map(([k, v]) => [k, String(Math.round(v || 0))])) } });
  };
  const act = async (what: () => Promise<unknown>, ok: string) => { try { await what(); toast.success(ok); load(); } catch (e) { toast.error((e as Error).message); } };
  const fy = plan.fiscalYear;

  const grid = (s: 'cashIn' | 'cashOut' | 'revenue' | 'costs') => {
    const keys = Object.entries(rows[s]);
    const columns: Column<number>[] = [
      { id: 'm', header: 'Tháng', value: (i) => FISCAL_MONTHS[i], footer: <b>Tổng năm</b> },
      ...keys.map(([key, label]) => ({
        id: key, header: label, kind: 'number' as const,
        cell: (i: number) => (edit ? <div className="w-36"><MoneyInput aria-label={`${label} ${FISCAL_MONTHS[i]}`} allowNegative value={m[s][key]?.[i] || null} onChange={(v) => setCell(s, key, i, v)} /></div> : amount(m[s][key]?.[i] ?? 0)),
        footer: <b>{amount(sum(m[s][key] ?? []))}</b>,
      })),
      { id: 'total', header: 'Tổng cộng', kind: 'number', value: (i) => amount(col(m[s])[i]), footer: <b>{amount(sum(col(m[s])))}</b> },
    ];
    // short list: the twelve months of the fiscal year
    return <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={FISCAL_MONTHS.map((_, i) => i)} rowKey={(i) => String(i)} />;
  };
  const computed = (cols: [string, number[], 'sum' | 'first' | 'last'][]) => {
    const columns: Column<number>[] = [
      { id: 'm', header: 'Tháng', value: (i) => FISCAL_MONTHS[i], footer: <b>Tổng năm</b> },
      ...cols.map(([label, xs, how]) => ({ id: label, header: label, kind: 'number' as const, value: (i: number) => amount(xs[i]), footer: <b>{amount(how === 'first' ? xs[0] : how === 'last' ? xs[11] : sum(xs))}</b> })),
    ];
    // short list: the twelve months of the fiscal year
    return <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={FISCAL_MONTHS.map((_, i) => i)} rowKey={(i) => String(i)} />;
  };
  const bsRow = (key: string) => (
    <Field key={key} label={rows.balanceSheet[key]!} htmlFor={key}>
      <MoneyInput id={key} disabled={!edit} allowNegative value={m.balanceSheet[key] || null} onChange={(v) => { setDirty(true); setM((x) => ({ ...x!, balanceSheet: { ...x!.balanceSheet, [key]: v ?? 0 } })); }} />
    </Field>
  );
  const balanced = Math.abs(c.difference) <= 1;

  return (
    <>
      <PageHeader
        title={`Kế hoạch năm ${fy}-${fy + 1} · ${plan.entityName}`}
        description={`${plan.code} · phiên bản ${plan.version}`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Badge tone={PLAN_STATUS[plan.status].tone}>{plan.waitingOn ? `Chờ ${plan.waitingOn.label}` : PLAN_STATUS[plan.status].label}</Badge>
          {/* Both files work on the saved plan: unsaved typing would be missing from the export and lost on upload. */}
          {dirty ? <Button size="sm" disabled title="Lưu trước khi xuất"><Download />Xuất Excel</Button> : <a className={buttonVariants({ size: 'sm' })} href={`/api/finance/annual-plans/${id}/export`} download><Download />Xuất Excel</a>}
          <a className={buttonVariants({ size: 'sm' })} href={`/api/finance/annual-plans/${id}/import/template`} download><FileSpreadsheet />Tải mẫu</a>
          {edit && plan.status === 'DRAFT' && <Button size="sm" disabled={dirty} title={dirty ? 'Lưu trước khi tải lên' : undefined} onClick={() => setImporting(true)}><FileInput />Tải Excel lên</Button>}
          {edit && <Button size="sm" disabled={!dirty} onClick={() => act(save, 'Đã lưu kế hoạch')}><Save />Lưu</Button>}
          {edit && <Button size="sm" variant="primary" onClick={() => act(async () => { if (dirty) await save(); if (!(await confirm('Trình kế hoạch năm để kiểm soát?'))) throw new Error('Đã huỷ'); await api(`/api/finance/annual-plans/${id}/submit`, { method: 'POST' }); }, 'Đã trình')}><Send />Trình</Button>}
          {(plan.status === 'CONTROL' || plan.status === 'APPROVAL') && <>
            <Button size="sm" variant="primary" onClick={() => act(() => api(`/api/finance/annual-plans/${id}/decide`, { method: 'POST', body: { approve: true } }), plan.status === 'CONTROL' ? 'Đã kiểm soát' : 'Đã phê duyệt')}><CheckCheck />{plan.status === 'CONTROL' ? 'Kiểm soát' : 'Phê duyệt'}</Button>
            <Button size="sm" onClick={() => act(async () => { const note = await prompt('Lý do trả lại kế hoạch'); if (!note) throw new Error('Cần ghi lý do'); await api(`/api/finance/annual-plans/${id}/decide`, { method: 'POST', body: { approve: false, note } }); }, 'Đã trả lại')}><Undo2 />Trả lại</Button>
          </>}
        </div>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Doanh thu dự kiến" value={amount(sum(c.revenue))} icon={Banknote} tone="info" />
        <StatCard label="Dòng thu, dòng chi" value={amount(sum(c.cashIn))} hint={`Chi ${amount(sum(c.cashOut))}`} icon={TrendingUp} tone="success" />
        <StatCard label="Tiền cuối kỳ" value={amount(c.closing[11])} icon={Wallet} tone="violet" />
        <StatCard label="Lợi nhuận sau thuế" value={amount(sum(c.profit))} icon={Landmark} tone="warning" />
      </div>
      <Tabs className="mb-4" value={sheet} onChange={setSheet} tabs={[
        { value: 'cashIn', label: 'Dòng thu' }, { value: 'cashOut', label: 'Dòng chi' }, { value: 'revenue', label: 'Doanh thu' }, { value: 'costs', label: 'Chi phí' },
        { value: 'budget', label: 'Ngân sách' }, { value: 'pnl', label: 'KQKD' }, { value: 'bs', label: 'Cân đối kế toán' },
      ]} />
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title={`Tải kế hoạch năm ${fy}-${fy + 1} từ Excel`} description="File theo mẫu, mỗi biểu một sheet. Dòng được chọn ghi đè vào bản nháp; dòng để trống giữ nguyên." base={`/api/finance/annual-plans/${id}/import`} onDone={() => { setImporting(false); load(); }} />}
      </Sheet>
      {(sheet === 'cashIn' || sheet === 'cashOut' || sheet === 'revenue' || sheet === 'costs') && grid(sheet)}
      {sheet === 'budget' && (
        <div className="flex flex-col gap-4">
          <div className="w-72"><Field label="Số dư tiền đầu kỳ (01/04)" htmlFor="opening"><MoneyInput id="opening" disabled={!edit} allowNegative value={m.opening || null} onChange={(v) => { setDirty(true); setM((x) => ({ ...x!, opening: v ?? 0 })); }} /></Field></div>
          {computed([['Tồn đầu kỳ', c.opening, 'first'], ['Tổng dòng thu', c.cashIn, 'sum'], ['Tổng dòng chi', c.cashOut, 'sum'], ['Dòng tiền ròng', c.net, 'sum'], ['Tồn cuối kỳ', c.closing, 'last']])}
        </div>
      )}
      {sheet === 'pnl' && computed([['Doanh thu', c.revenue, 'sum'], ['Tổng chi phí', c.costs, 'sum'], ['Lợi nhuận sau thuế', c.profit, 'sum']])}
      {sheet === 'bs' && (
        <Card>
          <CardHeader title={`Cân đối kế toán dự kiến 31/03/${fy + 1}`} actions={<Badge tone={balanced ? 'success' : 'danger'}>{balanced ? 'Đã cân đối' : `Chưa cân đối · chênh ${amount(c.difference)}`}</Badge>} />
          <CardContent>
            <div className="grid gap-6 xl:grid-cols-2">
              <div className="flex flex-col gap-3">
                <p className="text-sm font-semibold uppercase text-muted">Tài sản · {amount(c.assets)}</p>
                <Field label="Tiền và tương đương tiền (tồn cuối kỳ)" htmlFor="cash"><MoneyInput id="cash" disabled value={c.closing[11] || null} onChange={() => undefined} /></Field>
                {ASSET_KEYS.map(bsRow)}
              </div>
              <div className="flex flex-col gap-3">
                <p className="text-sm font-semibold uppercase text-muted">Nguồn vốn · {amount(c.sources)}</p>
                {Object.keys(rows.balanceSheet).filter((k) => !ASSET_KEYS.includes(k)).map(bsRow)}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}
