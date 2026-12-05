'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, formatNumber, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Textarea, toast, withRowActions, type Column, SuggestInput } from '@home/ui';
import { Download, Landmark, Plus, Wallet, WalletCards } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LoanExtras, type LoanCondition, type ProjectShare } from '@/components/loan-extras';
import { LIMIT_STATUS, useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';
import { BANKS } from '@/lib/banks';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = keyof typeof LIMIT_STATUS;
interface Limit {
  id: string; entityCode: string | null; bank: string; number: string; total: string; eligible: string | null; initialDrawn: string; drawn: string; left: string;
  asOf: string | null; expiresOn: string | null; status: Status; renewedToId: string | null; renewedTo: string | null; renewedOn: string | null; note: string;
  conditions: LoanCondition[]; projectShares: ProjectShare[];
}
interface Data { items: Limit[]; totals: { total: string; drawn: string; left: string }; canEdit: boolean }

/** FIN-19 «Khai báo hạn mức tín dụng» with FIN-21's totals: every credit line, what is drawn and what is left. */
// Table amounts without the currency sign, as the Khối's app prints them: the eleven columns fit at 1440 px.
const num = (v: string | number) => formatNumber(Number(v));
export function LimitsScreen() {
  const [data, setData] = useState<Data>();
  const [open, setOpen] = useState<Limit | 'new' | null>(null);
  const load = useCallback(() => { api<Data>('/api/finance/loans/limits').then(setData, (e: Error) => toast.error(e.message)); }, []);
  useEffect(load, [load]);
  const columns: Column<Limit>[] = [
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (l) => l.entityCode },
    { id: 'bank', header: 'Ngân hàng', value: (l) => l.bank, footer: <b>Tổng cộng (đang hiệu lực)</b> },
    { id: 'number', header: 'Số HĐ hạn mức', cell: (l) => <span><b className="text-navy">{l.number}</b>{l.note && <span className="block text-xs text-muted">{l.note}</span>}</span> },
    { id: 'total', header: 'Tổng HM cấp', kind: 'number', value: (l) => num(l.total), footer: <b>{num(data?.totals.total ?? 0)}</b> },
    { id: 'eligible', header: 'Số đủ ĐK giải ngân', kind: 'number', value: (l) => (l.eligible ? num(l.eligible) : null) },
    { id: 'drawn', header: 'Đã giải ngân', kind: 'number', cell: (l) => <span className="text-danger">{num(l.drawn)}</span>, footer: <b className="text-danger">{num(data?.totals.drawn ?? 0)}</b> },
    { id: 'asOf', header: 'Ngày số liệu', kind: 'date', value: (l) => (l.asOf ? vnDate(l.asOf) : null) },
    { id: 'left', header: 'Còn được giải ngân', kind: 'number', cell: (l) => <span className="text-success">{num(l.left)}</span>, footer: <b className="text-success">{num(data?.totals.left ?? 0)}</b> },
    { id: 'expires', header: 'Hết hạn', kind: 'date', expires: true, value: (l) => (l.expiresOn ? vnDate(l.expiresOn) : null) },
    { id: 'status', header: 'Tái tục', kind: 'status', cell: (l) => <span><Badge tone={LIMIT_STATUS[l.status].tone}>{LIMIT_STATUS[l.status].label}</Badge>{l.renewedTo && <span className="block text-xs text-muted">→ {l.renewedTo}</span>}</span> },
  ];
  return (
    <>
      <PageHeader title={`Khai báo hạn mức tín dụng${data ? ` (${data.items.length})` : ''}`} description="Quản lý ngân hàng, số HĐ hạn mức, tổng hạn mức cấp, số đã giải ngân, ngày số liệu và thời gian hết hạn." actions={<div className="flex gap-2">
        <Button size="sm" disabled={!data?.items.length} onClick={() => data && downloadXlsx('Han-muc-tin-dung', ['Pháp nhân', 'Ngân hàng', 'Số HĐ hạn mức', 'Tổng hạn mức', 'Đủ ĐK giải ngân', 'Đã giải ngân', 'Còn được giải ngân', 'Hết hạn', 'Trạng thái'], data.items.map((l) => [l.entityCode, l.bank, l.number, l.total, l.eligible, l.drawn, l.left, l.expiresOn && vnDate(l.expiresOn), LIMIT_STATUS[l.status].label]))}><Download />Xuất Excel</Button>
        {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm hạn mức</Button>}
      </div>} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Tổng HM cấp" value={formatMoney(data.totals.total)} icon={Landmark} tone="info" />
            <StatCard label="Số đã giải ngân" value={formatMoney(data.totals.drawn)} icon={Wallet} tone="danger" />
            <StatCard label="Số còn được giải ngân" value={formatMoney(data.totals.left)} icon={WalletCards} tone="success" />
          </div>
          {/* short list: the Khối holds a handful of credit lines */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (l) => api(`/api/finance/loans/limits/${l.id}`, { method: 'DELETE' }), deleteQuestion: (l) => `Xoá hạn mức ${l.number}?`, onDeleted: load })}
            rows={data.items}
            rowKey={(l) => l.id}
            onRowClick={data.canEdit ? setOpen : undefined}
            emptyText="Chưa khai báo hạn mức tín dụng"
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && data && <LimitForm row={open === 'new' ? null : data.items.find((l) => l.id === open.id) ?? open} others={data.items} canEdit={data.canEdit} onChange={load} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function LimitForm({ row, others, canEdit, onChange, onDone }: { row: Limit | null; others: Limit[]; canEdit: boolean; onChange: () => void; onDone: () => void }) {
  const entities = useEntities();
  const num = (v: string | null | undefined) => (v ? Number(v) : null);
  const [f, setF] = useState({
    entityCode: row?.entityCode ?? '', bank: row?.bank ?? '', number: row?.number ?? '', total: num(row?.total), eligible: num(row?.eligible), initialDrawn: num(row?.initialDrawn),
    asOf: row?.asOf ?? '', expiresOn: row?.expiresOn ?? '', status: row?.status ?? 'ACTIVE' as Status, renewedToId: row?.renewedToId ?? '', renewedOn: row?.renewedOn ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const str = (v: number | null) => (v === null ? null : String(v));
  const body = {
    entityCode: f.entityCode || null, bank: f.bank, number: f.number, total: str(f.total) ?? '0', eligible: str(f.eligible), initialDrawn: str(f.initialDrawn) ?? '0',
    asOf: f.asOf || null, expiresOn: f.expiresOn || null, note: f.note,
    ...(row && { status: f.status, renewedToId: f.status === 'RENEWED' ? f.renewedToId || null : null, renewedOn: f.status === 'RENEWED' ? f.renewedOn || null : null }),
  };
  return (
    <RecordSheet
      title={row ? `Sửa hạn mức ${row.number}` : 'Thêm hạn mức tín dụng'}
      canSave={!!f.bank.trim() && !!f.number.trim() && !!f.total && (f.status !== 'RENEWED' || !!f.renewedToId)}
      onSave={() => (row ? api(`/api/finance/loans/limits/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/loans/limits', { method: 'POST', body }))}
      saved="Đã lưu hạn mức"
      onDone={onDone}
    >
      <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} options={entities} onChange={(v) => set('entityCode', v)} placeholder="Chọn pháp nhân" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngân hàng" htmlFor="bank"><SuggestInput id="bank" value={f.bank} onChange={(v) => set('bank', v)} options={BANKS} placeholder="Gõ tên ngân hàng, VD: BIDV Bắc Ninh" /></Field>
        <Field label="Số HĐ hạn mức" htmlFor="number"><Input id="number" value={f.number} onChange={(e) => set('number', e.target.value)} /></Field>
        <Field label="Tổng hạn mức cấp" htmlFor="total"><MoneyInput id="total" value={f.total} onChange={(v) => set('total', v)} /></Field>
        <Field label="Số đủ điều kiện giải ngân" htmlFor="eligible"><MoneyInput id="eligible" value={f.eligible} onChange={(v) => set('eligible', v)} /></Field>
        <Field label="Đã giải ngân trước khi nhập" htmlFor="drawn"><MoneyInput id="drawn" value={f.initialDrawn} onChange={(v) => set('initialDrawn', v)} /></Field>
        <Field label="Ngày số liệu" htmlFor="asOf"><DatePicker id="asOf" value={f.asOf} onChange={(v) => set('asOf', v)} /></Field>
        <Field label="Thời gian hết hạn" htmlFor="expires"><DatePicker id="expires" value={f.expiresOn} onChange={(v) => set('expiresOn', v)} /></Field>
        {row && <Field label="Trạng thái hợp đồng" htmlFor="status"><Select id="status" value={f.status} options={(Object.keys(LIMIT_STATUS) as Status[]).map((s) => ({ value: s, label: LIMIT_STATUS[s].label }))} onChange={(v) => set('status', v as Status)} /></Field>}
      </div>
      {f.status === 'RENEWED' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hợp đồng tái tục kế tiếp" htmlFor="next"><Select id="next" value={f.renewedToId || undefined} options={others.filter((o) => o.id !== row?.id).map((o) => ({ value: o.id, label: `${o.bank} · ${o.number}` }))} onChange={(v) => set('renewedToId', v)} placeholder="Chọn hợp đồng" /></Field>
          <Field label="Ngày tái tục" htmlFor="renewedOn"><DatePicker id="renewedOn" value={f.renewedOn} onChange={(v) => set('renewedOn', v)} /></Field>
        </div>
      )}
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      {row && <LoanExtras owner="limit" id={row.id} conditions={row.conditions} shares={row.projectShares} canEdit={canEdit} onChange={onChange} />}
    </RecordSheet>
  );
}
