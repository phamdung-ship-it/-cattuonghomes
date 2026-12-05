'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Textarea, toast, withRowActions, type Column, type Tone, SuggestInput } from '@home/ui';
import { AlarmClock, Download, Plus, ShieldCheck, ShieldX } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GUARANTEE_KIND } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';
import { BANKS } from '@/lib/banks';
import { ScreenTabs } from '@/components/screen-tabs';

type Kind = keyof typeof GUARANTEE_KIND;
type State = 'active' | 'soon' | 'expired' | 'released';
interface Guarantee {
  id: string; kind: Kind; number: string; bank: string; party: string; amount: string; issuedOn: string | null; expiresOn: string;
  contractId: string | null; contract: string | null; projectCode: string | null; status: 'ACTIVE' | 'RELEASED'; releasedOn: string | null; note: string; state: State;
}
interface Data { items: Guarantee[]; totals: { active: string; activeCount: number; soon: string; soonCount: number; expired: string; expiredCount: number }; canEdit: boolean }
const STATE: Record<State, { label: string; tone: Tone }> = {
  active: { label: 'Còn hiệu lực', tone: 'success' }, soon: { label: 'Sắp hết hạn', tone: 'warning' }, expired: { label: 'Đã hết hạn', tone: 'danger' }, released: { label: 'Đã giải toả', tone: 'neutral' },
};

/** FI-05: guarantees from contractors and for home buyers, chased a month before they lapse. */
export function GuaranteesScreen() {
  const [kind, setKind] = useState('');
  const [state, setState] = useState<State | ''>('');
  const [data, setData] = useState<Data>();
  const [open, setOpen] = useState<Guarantee | 'new' | null>(null);
  const load = useCallback(() => { api<Data>(`/api/finance/guarantees${kind ? `?kind=${kind}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [kind]);
  useEffect(load, [load]);
  const rows = (data?.items ?? []).filter((g) => !state || g.state === state);
  const columns: Column<Guarantee>[] = [
    { id: 'number', header: 'Số bảo lãnh', cell: (g) => <span><b className="text-navy">{g.number}</b><span className="block text-xs text-muted">{GUARANTEE_KIND[g.kind]}</span></span> },
    { id: 'bank', header: 'Ngân hàng', value: (g) => g.bank },
    { id: 'party', header: 'Bên được bảo lãnh', value: (g) => g.party, footer: <b>Tổng cộng ({rows.length})</b> },
    { id: 'contract', header: 'Hợp đồng / dự án', value: (g) => [g.contract, g.projectCode].filter(Boolean).join(' · ') || null, cell: (g) => (g.contractId && g.contract
      ? <span><Link href={`/so-hop-dong?contract=${g.contractId}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{g.contract}</Link>{g.projectCode && <span className="text-muted"> · {g.projectCode}</span>}</span>
      : [g.contract, g.projectCode].filter(Boolean).join(' · ') || null) },
    { id: 'amount', header: 'Giá trị', kind: 'number', value: (g) => formatMoney(g.amount), footer: <b>{formatMoney(rows.reduce((s, g) => s + Number(g.amount), 0))}</b> },
    { id: 'issued', header: 'Ngày phát hành', kind: 'date', value: (g) => (g.issuedOn ? vnDate(g.issuedOn) : null) },
    { id: 'expires', header: 'Ngày hết hạn', kind: 'date', value: (g) => vnDate(g.expiresOn) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (g) => <Badge tone={STATE[g.state].tone}>{STATE[g.state].label}</Badge> },
  ];
  const pick = (s: State) => setState(state === s ? '' : s);
  return (
    <>
      <PageHeader title="Bảo lãnh" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Bao-lanh', ['Số bảo lãnh', 'Loại', 'Ngân hàng', 'Bên được bảo lãnh', 'Hợp đồng', 'Dự án', 'Giá trị', 'Ngày phát hành', 'Ngày hết hạn', 'Trạng thái'], rows.map((g) => [g.number, GUARANTEE_KIND[g.kind], g.bank, g.party, g.contract, g.projectCode, g.amount, g.issuedOn && vnDate(g.issuedOn), vnDate(g.expiresOn), STATE[g.state].label]))}><Download />Xuất Excel</Button>
        {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm bảo lãnh</Button>}
      </div>} />
      <ScreenTabs />
      <div className="mb-4 w-72"><Select value={kind} options={[{ value: '', label: 'Mọi loại bảo lãnh' }, ...(Object.keys(GUARANTEE_KIND) as Kind[]).map((k) => ({ value: k, label: GUARANTEE_KIND[k] }))]} onChange={setKind} /></div>
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Đang hiệu lực" value={formatMoney(data.totals.active)} hint={`${data.totals.activeCount} thư bảo lãnh`} icon={ShieldCheck} tone="info" active={state === 'active'} onClick={() => pick('active')} />
            <StatCard label="Hết hạn trong 30 ngày" value={formatMoney(data.totals.soon)} hint={`${data.totals.soonCount} thư`} icon={AlarmClock} tone={data.totals.soonCount ? 'warning' : 'success'} active={state === 'soon'} onClick={() => pick('soon')} />
            <StatCard label="Đã hết hạn, chưa giải toả" value={formatMoney(data.totals.expired)} hint={`${data.totals.expiredCount} thư`} icon={ShieldX} tone={data.totals.expiredCount ? 'danger' : 'success'} active={state === 'expired'} onClick={() => pick('expired')} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (g) => api(`/api/finance/guarantees/${g.id}`, { method: 'DELETE' }), deleteQuestion: (g) => `Xoá bảo lãnh ${g.number}?`, onDeleted: load })}
            rows={rows}
            paging="local"
            rowKey={(g) => g.id}
            onRowClick={data.canEdit ? setOpen : undefined}
            emptyText="Chưa có thư bảo lãnh"
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <GuaranteeForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); load(); }} />}</Sheet>
    </>
  );
}

function GuaranteeForm({ row, onDone }: { row: Guarantee | null; onDone: () => void }) {
  const project = useProject();
  const [f, setF] = useState({
    kind: row?.kind ?? 'PERFORMANCE' as Kind, number: row?.number ?? '', bank: row?.bank ?? '', party: row?.party ?? '', amount: row ? Number(row.amount) : null as number | null,
    issuedOn: row?.issuedOn ?? '', expiresOn: row?.expiresOn ?? '', projectCode: row?.projectCode ?? '', released: row?.status === 'RELEASED', releasedOn: row?.releasedOn ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = {
    kind: f.kind, number: f.number, bank: f.bank, party: f.party, amount: String(f.amount ?? 0), issuedOn: f.issuedOn || null, expiresOn: f.expiresOn,
    projectCode: f.projectCode || null, note: f.note, ...(row && { status: f.released ? 'RELEASED' : 'ACTIVE', releasedOn: f.released ? f.releasedOn || null : null }),
  };
  return (
    <RecordSheet
      title={row ? `Bảo lãnh ${row.number}` : 'Thêm bảo lãnh'}
      canSave={!!f.number.trim() && !!f.bank.trim() && !!f.party.trim() && !!f.amount && !!f.expiresOn}
      onSave={() => (row ? api(`/api/finance/guarantees/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/guarantees', { method: 'POST', body }))}
      saved="Đã lưu bảo lãnh"
      onDone={onDone}
    >
      <Field label="Loại bảo lãnh" htmlFor="kind"><Select id="kind" value={f.kind} options={(Object.keys(GUARANTEE_KIND) as Kind[]).map((k) => ({ value: k, label: GUARANTEE_KIND[k] }))} onChange={(v) => set('kind', v as Kind)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Số thư bảo lãnh" htmlFor="number"><Input id="number" value={f.number} onChange={(e) => set('number', e.target.value)} /></Field>
        <Field label="Ngân hàng phát hành" htmlFor="bank"><SuggestInput id="bank" value={f.bank} onChange={(v) => set('bank', v)} options={BANKS} placeholder="Gõ tên ngân hàng, VD: BIDV Bắc Ninh" /></Field>
      </div>
      <Field label={f.kind === 'BUYER' ? 'Người mua được bảo lãnh' : 'Nhà thầu được bảo lãnh'} htmlFor="party"><Input id="party" value={f.party} onChange={(e) => set('party', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Giá trị" htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        <Field label="Dự án" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Chung của Khối' }, ...project.options]} onChange={(v) => set('projectCode', v)} /></Field>
        <Field label="Ngày phát hành" htmlFor="issued"><DatePicker id="issued" value={f.issuedOn} onChange={(v) => set('issuedOn', v)} /></Field>
        <Field label="Ngày hết hạn" htmlFor="expires"><DatePicker id="expires" value={f.expiresOn} onChange={(v) => set('expiresOn', v)} /></Field>
        {row && <Field label="Tình trạng" htmlFor="status"><Select id="status" value={f.released ? 'RELEASED' : 'ACTIVE'} options={[{ value: 'ACTIVE', label: 'Đang giữ' }, { value: 'RELEASED', label: 'Đã giải toả' }]} onChange={(v) => set('released', v === 'RELEASED')} /></Field>}
        {row && f.released && <Field label="Ngày giải toả" htmlFor="releasedOn"><DatePicker id="releasedOn" value={f.releasedOn} onChange={(v) => set('releasedOn', v)} /></Field>}
      </div>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
