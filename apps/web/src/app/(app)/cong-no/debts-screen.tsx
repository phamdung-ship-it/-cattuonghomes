'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, PageHeader, RecordSheet, RowAction, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Tone } from '@home/ui';
import { CheckCheck, CircleAlert, Download, FileQuestion, Scale } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SPEND_KIND, today, type SpendKind } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { StatementsTab } from './statements-tab';
import { ProjectName } from '@/components/project-name';

interface Row {
  contractId: string; projectCode: string; lotCode: string | null; number: string; name: string; contractor: string; erp: string | null; gap: string | null; state: 'match' | 'gap' | 'missing';
  misa: { id: string; asOf: string; amount: string; confirmedAt: string | null; confirmedBy: string | null; note: string } | null;
}
const STATE: Record<Row['state'], { label: string; tone: Tone }> = { match: { label: 'Khớp', tone: 'success' }, gap: { label: 'Lệch', tone: 'danger' }, missing: { label: 'Chưa có số MISA', tone: 'neutral' } };

type Tab = 'misa' | 'statements' | 'aging';

/** FI-04 with BC6 «Công nợ Aging» beside it. */
export function DebtsScreen() {
  const asked = useSearchParams().get('tab');
  const [tab, setTab] = useState<Tab>(asked === 'statements' || asked === 'misa' ? asked : 'aging');
  return (
    <>
      <PageHeader title="Công nợ Aging" />
      <Tabs className="mb-4" tabs={[{ value: 'aging', label: 'Tuổi nợ' }, { value: 'misa', label: 'Đối chiếu MISA' }, { value: 'statements', label: 'Biên bản đối chiếu' }]} value={tab} onChange={setTab} />
      {tab === 'misa' ? <Reconcile /> : tab === 'statements' ? <StatementsTab /> : <Aging />}
    </>
  );
}

type Bucket = 'current' | 'd30' | 'd60' | 'd90' | 'over90';
const BUCKET: Record<Bucket, { label: string; tone: Tone }> = {
  current: { label: 'Chưa đến hạn', tone: 'success' }, d30: { label: '1-30 ngày', tone: 'info' }, d60: { label: '31-60 ngày', tone: 'warning' }, d90: { label: '61-90 ngày', tone: 'danger' }, over90: { label: 'Trên 90 ngày', tone: 'danger' },
};
interface AgeRow { id: string; code: string; kind: SpendKind; projectCode: string | null; payee: string; purpose: string; dueOn: string; bucket: Bucket; left: string }
interface AgeData { asOf: string; rows: AgeRow[]; buckets: Record<Bucket, string>; total: string; overdue: string }

/** BC6: approved payments still owed, aged from the day they were due to the report day. */
function Aging() {
  const router = useRouter();
  const [to, setTo] = useState(today());
  const [bucket, setBucket] = useState('');
  const [data, setData] = useState<AgeData>();
  useEffect(() => { api<AgeData>(`/api/finance/debts/aging?to=${to}`).then(setData, (e: Error) => toast.error(e.message)); }, [to]);
  const rows = (data?.rows ?? []).filter((r) => !bucket || r.bucket === bucket);
  const columns: Column<AgeRow>[] = [
    { id: 'code', header: 'Mã phiếu', kind: 'code', value: (r) => r.code },
    { id: 'payee', header: 'Đối tượng', cell: (r) => <span>{r.payee}<span className="block text-xs text-muted">{SPEND_KIND[r.kind]} · {r.purpose}</span></span>, footer: <b>Tổng cộng ({rows.length} khoản)</b> },
    { id: 'project', header: 'Dự án', kind: 'code', cell: (r) => <ProjectName code={r.projectCode} />, value: (r) => r.projectCode },
    { id: 'due', header: 'Ngày cần chi', kind: 'date', value: (r) => vnDate(r.dueOn) },
    { id: 'bucket', header: 'Nhóm tuổi', kind: 'status', cell: (r) => <Badge tone={BUCKET[r.bucket].tone}>{BUCKET[r.bucket].label}</Badge> },
    { id: 'left', header: 'Còn lại', kind: 'number', value: (r) => formatMoney(r.left), footer: <b>{formatMoney(rows.reduce((s, r) => s + Number(r.left), 0))}</b> },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Nhóm tuổi" htmlFor="bucket"><div className="w-48"><Select id="bucket" value={bucket} options={[{ value: '', label: 'Tất cả' }, ...(Object.keys(BUCKET) as Bucket[]).map((b) => ({ value: b, label: BUCKET[b].label }))]} onChange={setBucket} /></div></Field>
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Cong-no-aging', ['Mã phiếu', 'Đối tượng', 'Nội dung', 'Dự án', 'Ngày cần chi', 'Nhóm tuổi', 'Còn lại'], rows.map((r) => [r.code, r.payee, r.purpose, r.projectCode ?? 'Chung', vnDate(r.dueOn), BUCKET[r.bucket].label, r.left]))}><Download />Xuất Excel</Button>
      </div>
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Tổng còn lại" value={formatMoney(data.total)} hint={`${data.rows.length} khoản`} icon={Scale} tone="info" />
            {(Object.keys(BUCKET) as Bucket[]).map((b) => <StatCard key={b} label={BUCKET[b].label} value={formatMoney(data.buckets[b])} tone={BUCKET[b].tone} active={bucket === b} onClick={() => setBucket(bucket === b ? '' : b)} />)}
          </div>
          {/* read only: an aging report; recording the payment needs the request's own pay rights and form, on its page */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/de-nghi-chi/${r.id}`)} emptyText="Không còn khoản nào phải trả" />
        </>
      )}
    </>
  );
}

/** FI-04: what each contract still owes by the book, against MISA's latest figure, signed off when checked. */
function Reconcile() {
  const [data, setData] = useState<{ rows: Row[]; canConfirm: boolean }>();
  const [open, setOpen] = useState<Row | null>(null);
  const load = useCallback(() => { api<{ rows: Row[]; canConfirm: boolean }>('/api/finance/debts').then(setData, (e: Error) => toast.error(e.message)); }, []);
  useEffect(load, [load]);
  const rows = useMemo(() => [...(data?.rows ?? [])].sort((a, b) => ['gap', 'missing', 'match'].indexOf(a.state) - ['gap', 'missing', 'match'].indexOf(b.state)), [data]);
  const columns: Column<Row>[] = [
    { id: 'number', header: 'Hợp đồng', cell: (r) => <span><Link href={`/so-hop-dong?contract=${r.contractId}`} onClick={(e) => e.stopPropagation()} className="font-bold text-primary hover:underline">{r.number}</Link> <span className="text-muted">{r.projectCode}{r.lotCode ? ` · ${r.lotCode}` : ''}</span></span> },
    { id: 'contractor', header: 'Đối tác', value: (r) => r.contractor },
    { id: 'erp', header: 'Còn phải trả theo sổ', kind: 'number', value: (r) => (r.erp === null ? 'Chờ thanh lý' : formatMoney(r.erp)) },
    { id: 'misa', header: 'MISA', kind: 'number', value: (r) => (r.misa ? formatMoney(r.misa.amount) : null) },
    { id: 'gap', header: 'Chênh lệch', kind: 'number', cell: (r) => (r.gap && r.gap !== '0' ? <span className="text-danger">{formatMoney(r.gap)}</span> : null) },
    { id: 'asOf', header: 'Ngày số MISA', kind: 'date', value: (r) => (r.misa ? vnDate(r.misa.asOf) : null) },
    { id: 'state', header: 'Đối chiếu', kind: 'status', cell: (r) => (r.misa?.confirmedAt ? <Badge tone="success" title={r.misa.note}>Đã xác nhận</Badge> : <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (data?.canConfirm && r.misa && !r.misa.confirmedAt ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Xác nhận" icon={<CheckCheck />} onClick={() => setOpen(r)} /></span> : null) },
  ];
  if (!data) return <Skeleton className="h-96" />;
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Hợp đồng theo dõi" value={String(rows.length)} icon={Scale} tone="info" />
        <StatCard label="Lệch với MISA" value={String(rows.filter((r) => r.state === 'gap').length)} icon={CircleAlert} tone={rows.some((r) => r.state === 'gap') ? 'danger' : 'success'} />
        <StatCard label="Chưa có số MISA" value={String(rows.filter((r) => r.state === 'missing').length)} icon={FileQuestion} tone="neutral" />
        <StatCard label="Đã xác nhận" value={String(rows.filter((r) => r.misa?.confirmedAt).length)} icon={CheckCheck} tone="success" />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={rows}
        paging="local"
        rowKey={(r) => r.contractId}
        onRowClick={data.canConfirm ? (r) => r.misa && !r.misa.confirmedAt && setOpen(r) : undefined}
        emptyText="Chưa có hợp đồng nào đã ký"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ConfirmForm row={open} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function ConfirmForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <RecordSheet title={`Xác nhận công nợ ${row.number}`} description={`Sổ ${row.erp ? formatMoney(row.erp) : '—'} · MISA ${formatMoney(row.misa!.amount)}`}
      canSave={row.state === 'match' || !!note.trim()} onSave={() => api(`/api/finance/debts/${row.misa!.id}/confirm`, { method: 'POST', body: { note } })} saved="Đã xác nhận công nợ" onDone={onDone}>
      <Field label={row.state === 'gap' ? 'Giải thích chênh lệch' : 'Ghi chú'} htmlFor="note"><Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </RecordSheet>
  );
}
