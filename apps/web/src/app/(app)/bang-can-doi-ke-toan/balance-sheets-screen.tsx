'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, ExcelImportSheet, Field, MoneyInput, PageHeader, RecordSheet, Select, Sheet, StatCard, useList, withRowActions, type Column, type Page } from '@home/ui';
import { Coins, Download, FileInput, Landmark, Plus, Receipt, Scale } from 'lucide-react';
import { useState } from 'react';
import { amount } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

type Summary = Record<'currentAssets' | 'longAssets' | 'totalAssets' | 'liabilities' | 'equity' | 'totalSources' | 'difference' | 'receivablesInternal' | 'payablesInternal', string>;
interface Sheet_ { id: string; entityCode: string; entityName: string; reportDate: string; sourceFile: string; data: Record<string, string>; summary: Summary }
interface List extends Page<Sheet_> { canEdit: boolean; consolidated: { assets: string; liabilities: string; equity: string; difference: string }; fields: { assets: [string, string][]; sources: [string, string][] } }

const thisYear = new Date().getFullYear();
const YEARS = [0, 1, 2, 3].map((i) => String(thisYear - i)).map((y) => ({ value: y, label: `Năm ${y}` }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }));
const balancedTone = (d: string) => (Math.abs(Number(d)) <= 1 ? 'success' : 'danger');

/** FIN-26 «Bảng CĐKT»: each legal entity's actual balance sheet per report day; the cards consolidate without internal debts. */
export function BalanceSheetsScreen() {
  const [year, setYear] = useState(String(thisYear));
  const [month, setMonth] = useState('');
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const list = useList<Sheet_, List>('/api/finance/balance-sheets', { id: 'reportDate', dir: 'desc' }, { year, month: month || undefined, entity: entity || undefined });
  const d = list.data;
  const [open, setOpen] = useState<Sheet_ | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const columns: Column<Sheet_>[] = [
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entityName },
    { id: 'block', header: 'Khối', value: () => 'Khối Home' },
    { id: 'date', header: 'Ngày báo cáo', kind: 'date', value: (r) => vnDate(r.reportDate) },
    { id: 'assets', header: 'Tổng tài sản', kind: 'number', value: (r) => amount(r.summary.totalAssets) },
    { id: 'sources', header: 'Tổng nguồn vốn', kind: 'number', value: (r) => amount(r.summary.totalSources) },
    { id: 'diff', header: 'Chênh lệch', kind: 'number', value: (r) => amount(r.summary.difference) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={balancedTone(r.summary.difference)}>{Math.abs(Number(r.summary.difference)) <= 1 ? 'Đã cân đối' : 'Chưa cân đối'}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Bảng cân đối kế toán" actions={<div className="flex gap-2">
        {d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Nhập Bảng CĐKT</Button>}
        {d?.canEdit && <Button size="sm" onClick={() => setImporting(true)}><FileInput />Tải Excel lên</Button>}
        <Button size="sm" disabled={!list.rows?.length} onClick={async () => d && downloadXlsx(`Bang-can-doi-ke-toan-${year}`, ['Pháp nhân', 'Ngày báo cáo', ...[...d.fields.assets, ...d.fields.sources].map(([, l]) => l), 'Tổng tài sản', 'Tổng nguồn vốn'], (await list.all()).map((r) => [r.entityName, vnDate(r.reportDate), ...[...d.fields.assets, ...d.fields.sources].map(([k]) => Number(r.data[k] ?? 0)), Number(r.summary.totalAssets), Number(r.summary.totalSources)]))}><Download />Excel</Button>
      </div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Năm" htmlFor="year"><div className="w-40"><Select id="year" value={year} options={YEARS} onChange={setYear} /></div></Field>
        <Field label="Tháng" htmlFor="month"><div className="w-40"><Select id="month" value={month} options={[{ value: '', label: 'Cả năm' }, ...MONTHS]} onChange={setMonth} /></div></Field>
        <Field label="Phạm vi" htmlFor="entity"><div className="w-72"><Select id="entity" value={entity} options={[{ value: '', label: 'Toàn Khối' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng tài sản" value={amount(d?.consolidated.assets)} icon={Coins} tone="info" />
        <StatCard label="Nợ phải trả" value={amount(d?.consolidated.liabilities)} icon={Receipt} tone="danger" />
        <StatCard label="Vốn chủ sở hữu" value={amount(d?.consolidated.equity)} icon={Landmark} tone="success" />
        <StatCard label="Chênh lệch CĐKT" value={amount(d?.consolidated.difference)} icon={Scale} tone={balancedTone(d?.consolidated.difference ?? '0')} />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/finance/balance-sheets/${r.id}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá Bảng CĐKT ${r.entityName} ngày ${vnDate(r.reportDate)}?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm pháp nhân…' }} rowKey={(r) => r.id}
        onRowClick={setOpen} emptyText="Chưa có Bảng CĐKT trong kỳ này. Bấm Nhập Bảng CĐKT hoặc Tải Excel lên."
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && d && <SheetForm row={open === 'new' ? null : open} fields={d.fields} canEdit={d.canEdit} entities={entities} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
      <Sheet open={importing} onOpenChange={setImporting}>{importing && <ExcelImportSheet title="Tải Bảng CĐKT từ Excel" description="Mỗi dòng là một pháp nhân và một ngày báo cáo; cột theo chỉ tiêu của file mẫu. Ngày đã có thì số liệu được thay." base="/api/finance/balance-sheets/import" onDone={() => { setImporting(false); list.reload(); }} />}</Sheet>
    </>
  );
}

function SheetForm({ row, fields, canEdit, entities, onDone }: { row: Sheet_ | null; fields: List['fields']; canEdit: boolean; entities: { value: string; label: string }[]; onDone: () => void }) {
  const [f, setF] = useState({ entityCode: row?.entityCode ?? '', reportDate: row?.reportDate ?? '', data: Object.fromEntries(Object.entries(row?.data ?? {}).map(([k, v]) => [k, Number(v)])) as Record<string, number> });
  const n = (k: string) => f.data[k] ?? 0;
  const assets = n('cash') + n('short_investments') + n('receivables_total') + n('inventory_total') + n('current_other') + n('fixed_assets') + n('investment_property') + n('long_investments') + n('long_other');
  const sources = n('short_borrowings') + n('trade_payables') + n('customer_advances_internal') + n('tax_payables') + n('employee_payables') + n('unearned_revenue') + n('short_other') + n('long_borrowings') + n('long_accrued') + n('long_debt_other') + n('owner_equity') + n('retained_earnings') + n('retained_earnings_book') + n('equity_other');
  const input = ([k, label]: [string, string]) => (
    <Field key={k} label={label} htmlFor={k}><MoneyInput id={k} disabled={!canEdit} allowNegative value={f.data[k] || null} onChange={(v) => setF((x) => ({ ...x, data: { ...x.data, [k]: v ?? 0 } }))} /></Field>
  );
  const body = { entityCode: f.entityCode, reportDate: f.reportDate, data: Object.fromEntries(Object.entries(f.data).filter(([, v]) => v).map(([k, v]) => [k, String(Math.round(v))])) };
  return (
    <RecordSheet size="lg" title={row ? `Bảng CĐKT ${row.entityName} ngày ${vnDate(row.reportDate)}` : 'Nhập Bảng CĐKT'} readOnly={!canEdit} canSave={!!f.entityCode && !!f.reportDate}
      onSave={() => (row ? api(`/api/finance/balance-sheets/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/balance-sheets', { method: 'POST', body }))}
      onDelete={row && canEdit ? () => api(`/api/finance/balance-sheets/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu Bảng CĐKT" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => setF((x) => ({ ...x, entityCode: v }))} /></Field>
        <Field label="Ngày báo cáo" htmlFor="date"><DatePicker id="date" value={f.reportDate} onChange={(v) => setF((x) => ({ ...x, reportDate: v }))} /></Field>
      </div>
      <p className="text-sm"><Badge tone={Math.abs(assets - sources) <= 1 ? 'success' : 'danger'}>{Math.abs(assets - sources) <= 1 ? 'Đã cân đối' : `Chênh ${amount(assets - sources)}`}</Badge> Tổng tài sản {amount(assets)} · Tổng nguồn vốn {amount(sources)}</p>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-3"><p className="text-sm font-semibold uppercase text-muted">Tài sản</p>{fields.assets.map(input)}</div>
        <div className="flex flex-col gap-3"><p className="text-sm font-semibold uppercase text-muted">Nguồn vốn</p>{fields.sources.map(input)}</div>
      </div>
    </RecordSheet>
  );
}
