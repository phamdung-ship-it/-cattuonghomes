'use client';

import { api, Button, DataTable, DatePicker, ExcelImportSheet, Field, formatMoney, formatNumber, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, StatCard, Tabs, useData, useList, withRowActions, type Column, type Page } from '@home/ui';
import { FileInput, HandCoins, Plus } from 'lucide-react';
import { useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';

interface Receipt { id: string; code: string; receivedOn: string; entityCode: string; accountId: string | null; loanTransactionId: string | null; entityName: string; category: string; counterparty: string; content: string; account: string; voucherNo: string; amount: string; drawdownNo: string; loanDueOn: string | null }
interface List extends Page<Receipt> { sum: string; canEdit: boolean }
interface Options {
  groups: string[]; loanGroups: string[];
  lines: { id: string; entityCode: string | null; category: string; counterparty: string; note: string; projectCode: string | null; approved: string; left: string }[];
  accounts: { id: string; label: string; entityCode: string | null }[];
  limits: { id: string; entityCode: string | null; label: string }[];
  terms: { id: string; entityCode: string | null; label: string }[];
}

/** FIN-09 «Ghi nhận thu» of the Khối's app: money received, against an approved line of the receipts plan or by hand. */
export function CashReceiptsScreen() {
  const [month, setMonth] = useState(thisMonth());
  const list = useList<Receipt, List>('/api/finance/receipts', { id: 'receivedOn', dir: 'desc' }, { month });
  const d = list.data;
  const [open, setOpen] = useState<Receipt | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const columns: Column<Receipt>[] = [
    { id: 'receivedOn', header: 'Ngày thu', kind: 'date', sortable: true, value: (r) => vnDate(r.receivedOn) },
    { id: 'code', header: 'Số phiếu', kind: 'code', value: (r) => r.voucherNo || r.code },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entityName },
    { id: 'group', header: 'Nhóm thu', value: (r) => r.category, footer: <b>Tổng cộng ({d?.total ?? 0} phiếu)</b> },
    { id: 'party', header: 'Đối tượng', value: (r) => r.counterparty || null },
    { id: 'content', header: 'Nội dung', value: (r) => r.content || null },
    { id: 'loan', header: 'Khế ước', optional: true, value: (r) => (r.drawdownNo ? `${r.drawdownNo}${r.loanDueOn ? ` · hạn ${vnDate(r.loanDueOn)}` : ''}` : null) },
    { id: 'account', header: 'Tài khoản nhận', value: (r) => r.account },
    { id: 'amount', header: 'Số tiền', kind: 'number', sortable: true, value: (r) => formatNumber(Number(r.amount)), footer: <b>{formatNumber(Number(d?.sum ?? 0))}</b> },
  ];
  return (
    <>
      <PageHeader title="Ghi nhận thu" description={`Tháng ${monthLabel(month)}`} actions={<div className="flex gap-2">
        <div className="w-44"><Select value={month} options={monthOptions()} onChange={setMonth} /></div>
        {d?.canEdit && <Button size="sm" onClick={() => setImporting(true)}><FileInput />Tải Excel lên</Button>}
        {d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi nhận thu</Button>}
      </div>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard label="Đã thu trong tháng" value={formatMoney(d?.sum ?? '0')} icon={HandCoins} tone="success" />
        <StatCard label="Số phiếu thu" value={String(d?.total ?? '…')} icon={HandCoins} tone="info" />
      </div>
      <DataTable
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/finance/receipts/${r.id}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá phiếu thu ${r.voucherNo || r.code} · ${formatMoney(r.amount)}?`, onDeleted: list.reload })}
        rows={list.rows} onRowClick={d?.canEdit ? setOpen : undefined} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm số phiếu, đối tượng, nội dung…' }} rowKey={(r) => r.id}
        emptyText="Chưa ghi nhận khoản thu nào trong tháng. Bấm Ghi nhận thu."
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'new' && <ReceiptForm month={month} onDone={() => { setOpen(null); list.reload(); }} />}
        {open && open !== 'new' && <EditForm row={open} month={month} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title="Tải ghi nhận thu từ Excel" description="File mẫu có sẵn các khoản kế hoạch thu còn phải thu; điền Ngày thu, Số tiền, Tài khoản cho dòng đã thu." base="/api/finance/receipts/import" onDone={() => { setImporting(false); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function ReceiptForm({ month, onDone }: { month: string; onDone: () => void }) {
  const entities = useEntities();
  const project = useProject();
  const opts = useData<Options>(`/api/finance/receipts/options?month=${month}`).data;
  const [mode, setMode] = useState<'plan' | 'manual'>('plan');
  const [f, setF] = useState({
    planLineId: '', entityCode: '', category: '', projectCode: '', accountId: '', receivedOn: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), amount: null as number | null,
    counterparty: '', content: '', voucherNo: '', loanKind: 'limit' as 'limit' | 'term', loanId: '', drawdownNo: '', loanDueOn: '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const line = opts?.lines.find((l) => l.id === f.planLineId);
  const entity = mode === 'plan' ? line?.entityCode ?? f.entityCode : f.entityCode;
  const category = mode === 'plan' ? line?.category ?? '' : f.category;
  const loan = !!opts && opts.loanGroups.includes(category);
  const mine = <T extends { entityCode: string | null }>(xs: T[] = []) => xs.filter((x) => !x.entityCode || x.entityCode === entity);
  const ready = !!entity && !!category && !!f.accountId && !!f.amount && !!f.receivedOn && (!loan || (!!f.loanId && !!f.drawdownNo && !!f.loanDueOn));
  const body = {
    receivedOn: f.receivedOn, amount: String(f.amount ?? 0), accountId: f.accountId, counterparty: f.counterparty, content: f.content, voucherNo: f.voucherNo,
    ...(mode === 'plan' ? { planLineId: f.planLineId, entityCode: entity || undefined } : { entityCode: f.entityCode, category: f.category, projectCode: f.projectCode || null }),
    ...(loan && { [f.loanKind === 'limit' ? 'creditLimitId' : 'termLoanId']: f.loanId, drawdownNo: f.drawdownNo, loanDueOn: f.loanDueOn }),
  };
  return (
    <RecordSheet title="Ghi nhận thu" canSave={ready} onSave={() => api('/api/finance/receipts', { method: 'POST', body })} saved="Đã ghi nhận thu" onDone={onDone}>
      <Tabs tabs={[{ value: 'plan', label: 'Thu theo kế hoạch' }, { value: 'manual', label: 'Thu thủ công' }]} value={mode} onChange={(v) => { setMode(v); setF((x) => ({ ...x, planLineId: '', accountId: '' })); }} />
      {mode === 'plan' ? (
        <Field label="Khoản kế hoạch thu đã duyệt" htmlFor="line">
          <Select id="line" value={f.planLineId || undefined} placeholder={opts?.lines.length ? 'Chọn khoản kế hoạch' : `Tháng ${monthLabel(month)} chưa có khoản kế hoạch thu đã duyệt còn phải thu`}
            options={(opts?.lines ?? []).map((l) => ({ value: l.id, label: `${l.entityCode ?? 'Chung'} · ${l.category}${l.note ? ` · ${l.note}` : ''} · còn ${formatMoney(l.left)}` }))}
            onChange={(v) => { const l = opts?.lines.find((x) => x.id === v); setF((x) => ({ ...x, planLineId: v, accountId: '', counterparty: l?.counterparty ?? x.counterparty, amount: l ? Number(l.left) : x.amount, content: x.content || l?.note || '' })); }} />
        </Field>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => setF((x) => ({ ...x, entityCode: v, accountId: '' }))} /></Field>
          <Field label="Nhóm thu" htmlFor="group"><Select id="group" value={f.category || undefined} placeholder="Chọn nhóm thu" options={(opts?.groups ?? []).map((g) => ({ value: g, label: g }))} onChange={(v) => set('category', v)} /></Field>
          <Field label="Dự án" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Không gắn dự án' }, ...project.options]} onChange={(v) => set('projectCode', v)} /></Field>
        </div>
      )}
      {mode === 'plan' && line && !line.entityCode && <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => setF((x) => ({ ...x, entityCode: v, accountId: '' }))} /></Field>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tài khoản nhận" htmlFor="account"><Select id="account" value={f.accountId || undefined} placeholder={entity ? (mine(opts?.accounts).some((a) => a.entityCode) ? 'Chọn tài khoản' : 'Pháp nhân chưa có tài khoản trong danh mục') : 'Chọn pháp nhân trước'} options={mine(opts?.accounts).filter((a) => a.entityCode).map((a) => ({ value: a.id, label: a.label }))} onChange={(v) => set('accountId', v)} /></Field>
        <Field label="Ngày thu" htmlFor="on"><DatePicker id="on" value={f.receivedOn} onChange={(v) => set('receivedOn', v)} /></Field>
        <Field label="Số tiền" htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        <Field label="Số chứng từ" htmlFor="voucher"><Input id="voucher" value={f.voucherNo} onChange={(e) => set('voucherNo', e.target.value)} placeholder="Giấy báo có, phiếu thu…" /></Field>
      </div>
      <Field label="Đối tượng" htmlFor="party"><Input id="party" value={f.counterparty} onChange={(e) => set('counterparty', e.target.value)} /></Field>
      <Field label="Nội dung" htmlFor="content"><Input id="content" value={f.content} onChange={(e) => set('content', e.target.value)} /></Field>
      {loan && (
        <div className="grid gap-4 rounded-md border border-border p-3 sm:grid-cols-2">
          <Field label="Loại hợp đồng vay" htmlFor="loanKind"><Select id="loanKind" value={f.loanKind} options={[{ value: 'limit', label: 'Hợp đồng hạn mức' }, { value: 'term', label: 'Hợp đồng vay trung dài hạn' }]} onChange={(v) => setF((x) => ({ ...x, loanKind: v as 'limit' | 'term', loanId: '' }))} /></Field>
          <Field label="Hợp đồng vay" htmlFor="loan"><Select id="loan" value={f.loanId || undefined} placeholder="Chọn hợp đồng" options={mine(f.loanKind === 'limit' ? opts?.limits : opts?.terms).map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => set('loanId', v)} /></Field>
          <Field label="Số khế ước" htmlFor="drawdown"><Input id="drawdown" value={f.drawdownNo} onChange={(e) => set('drawdownNo', e.target.value)} /></Field>
          <Field label="Ngày đến hạn trả" htmlFor="due"><DatePicker id="due" value={f.loanDueOn} onChange={(v) => set('loanDueOn', v)} /></Field>
        </div>
      )}
    </RecordSheet>
  );
}

/** «Sửa phiếu thu»: date, amount, account and the texts; the plan line, group and legal entity stay as recorded. */
function EditForm({ row, month, onDone }: { row: Receipt; month: string; onDone: () => void }) {
  const accounts = useData<Options>(`/api/finance/receipts/options?month=${month}`).data?.accounts.filter((a) => a.entityCode === row.entityCode) ?? [];
  const [f, setF] = useState({ receivedOn: row.receivedOn, amount: Number(row.amount) as number | null, accountId: row.accountId ?? '', voucherNo: row.voucherNo, counterparty: row.counterparty, content: row.content });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const loan = !!row.loanTransactionId;
  return (
    <RecordSheet title={`Phiếu thu ${row.voucherNo || row.code}`} description={`${row.entityName} · ${row.category}`} canSave={!!f.receivedOn && !!f.amount && !!f.accountId}
      onSave={() => api(`/api/finance/receipts/${row.id}`, { method: 'PATCH', body: { ...f, amount: String(f.amount ?? 0) } })}
      onDelete={() => api(`/api/finance/receipts/${row.id}`, { method: 'DELETE' })} saved="Đã lưu" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày thu" htmlFor="on"><DatePicker id="on" disabled={loan} value={f.receivedOn} onChange={(v) => set('receivedOn', v)} /></Field>
        <Field label="Số tiền" htmlFor="amount"><MoneyInput id="amount" disabled={loan} value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        <Field label="Tài khoản nhận" htmlFor="account"><Select id="account" value={f.accountId || undefined} placeholder="Chọn tài khoản" options={accounts.map((a) => ({ value: a.id, label: a.label }))} onChange={(v) => set('accountId', v)} /></Field>
        <Field label="Số chứng từ" htmlFor="voucher"><Input id="voucher" value={f.voucherNo} onChange={(e) => set('voucherNo', e.target.value)} /></Field>
      </div>
      <Field label="Đối tượng" htmlFor="party"><Input id="party" value={f.counterparty} onChange={(e) => set('counterparty', e.target.value)} /></Field>
      <Field label="Nội dung" htmlFor="content"><Input id="content" value={f.content} onChange={(e) => set('content', e.target.value)} /></Field>
    </RecordSheet>
  );
}
