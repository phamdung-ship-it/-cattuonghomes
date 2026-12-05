'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, RowAction, Select, Sheet, SheetContent, StatCard, toast, useList, type Column, type Page } from '@home/ui';
import { CheckCheck, Clock, Download, FilePlus2, MessageSquareWarning, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { today } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { STATEMENT_STATUS, StatementLines, type Statement, type StatementStatus } from '@/lib/statements';

/** FI-04: the reconciliation minutes sent to each contractor and what it answered. */
export function StatementsTab() {
  const [status, setStatus] = useState<StatementStatus | ''>('');
  const list = useList<Statement, Page<Statement> & { counts: Partial<Record<StatementStatus, number>>; canIssue: boolean }>('/api/finance/debt-statements', { id: 'createdAt', dir: 'desc' }, { status: status || undefined });
  const extra = list.data;
  const [issuing, setIssuing] = useState(false);
  const [open, setOpen] = useState<Statement | null>(null);
  const columns: Column<Statement>[] = [
    { id: 'contractor', header: 'Đối tác', value: (s) => s.contractor, sortable: true },
    { id: 'asOf', header: 'Đối chiếu đến ngày', kind: 'date', value: (s) => vnDate(s.asOf), sortable: true },
    { id: 'owed', header: 'Còn phải trả theo sổ', kind: 'number', value: (s) => formatMoney(s.owed) },
    { id: 'misa', header: 'Số kế toán', kind: 'number', value: (s) => formatMoney(s.misa) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge tone={STATEMENT_STATUS[s.status].tone}>{STATEMENT_STATUS[s.status].label}</Badge>, sortable: true },
    { id: 'act', header: '', kind: 'actions', cell: (s) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Excel" icon={<Download />} onClick={() => window.open(`/api/finance/debt-statements/${s.id}/xlsx`, '_blank')} />
        {extra?.canIssue && s.status === 'PENDING' && <RowAction label="Huỷ biên bản" icon={<Trash2 />} danger onClick={async () => {
          if (!(await confirm(`Huỷ biên bản gửi ${s.contractor}?`, { danger: true, confirmLabel: 'Huỷ biên bản' }))) return;
          await api(`/api/finance/debt-statements/${s.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã huỷ biên bản'); list.reload(); }, (e: Error) => toast.error(e.message));
        }} />}
      </span>
    ) },
  ];
  const count = (s: StatementStatus) => String(extra?.counts?.[s] ?? 0);
  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Chờ xác nhận" value={count('PENDING')} icon={Clock} tone="warning" active={status === 'PENDING'} onClick={() => setStatus(status === 'PENDING' ? '' : 'PENDING')} />
        <StatCard label="Đã xác nhận" value={count('CONFIRMED')} icon={CheckCheck} tone="success" active={status === 'CONFIRMED'} onClick={() => setStatus(status === 'CONFIRMED' ? '' : 'CONFIRMED')} />
        <StatCard label="Có ý kiến" value={count('DISPUTED')} icon={MessageSquareWarning} tone="danger" active={status === 'DISPUTED'} onClick={() => setStatus(status === 'DISPUTED' ? '' : 'DISPUTED')} />
      </div>
      {extra?.canIssue && <div className="mb-3 flex justify-end"><Button size="sm" variant="primary" onClick={() => setIssuing(true)}><FilePlus2 />Lập biên bản đối chiếu</Button></div>}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} loading={list.loading} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm nhà thầu, ghi chú…' }} rowKey={(s) => s.id} onRowClick={setOpen} emptyText="Chưa lập biên bản đối chiếu nào" />
      <Dialog open={issuing} onOpenChange={setIssuing}>
        {issuing && <IssueForm onDone={(s) => { setIssuing(false); list.reload(); setOpen(s); }} />}
      </Dialog>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <StatementSheet s={open} canIssue={!!extra?.canIssue} onDeleted={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function IssueForm({ onDone }: { onDone: (s: Statement) => void }) {
  const [contractors, setContractors] = useState<string[]>();
  const [contractor, setContractor] = useState('');
  const [asOf, setAsOf] = useState(today());
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<string[]>('/api/finance/debt-statements/contractors').then(setContractors, (e: Error) => toast.error(e.message)); }, []);
  async function save() {
    setBusy(true);
    try {
      const s = await api<Statement>('/api/finance/debt-statements', { method: 'POST', body: { contractor, asOf } });
      toast.success('Đã gửi biên bản cho đối tác');
      onDone(s);
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  return (
    <DialogContent title="Lập biên bản đối chiếu công nợ" footer={<Button variant="primary" disabled={busy || !contractor || !asOf} onClick={save}>Lập và gửi</Button>}>
      <Field label="Đối tác" htmlFor="contractor"><Select id="contractor" value={contractor || undefined} options={(contractors ?? []).map((c) => ({ value: c, label: c }))} onChange={setContractor} placeholder={contractors ? 'Chọn đối tác' : 'Đang tải…'} /></Field>
      <Field label="Đối chiếu đến ngày" htmlFor="asOf"><DatePicker id="asOf" value={asOf} onChange={setAsOf} /></Field>
    </DialogContent>
  );
}

function StatementSheet({ s, canIssue, onDeleted }: { s: Statement; canIssue: boolean; onDeleted: () => void }) {
  async function remove() {
    if (!(await confirm(`Huỷ biên bản gửi ${s.contractor}?`, { danger: true, confirmLabel: 'Huỷ biên bản' }))) return;
    try { await api(`/api/finance/debt-statements/${s.id}`, { method: 'DELETE' }); toast.success('Đã huỷ biên bản'); onDeleted(); } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <SheetContent title={`Biên bản đối chiếu · ${s.contractor}`} description={`Đến ngày ${vnDate(s.asOf)}`} size="xl" footer={<div className="flex gap-2">
      {canIssue && s.status === 'PENDING' && <Button variant="ghost" onClick={remove}><Trash2 />Huỷ biên bản</Button>}
      <Button onClick={() => window.open(`/api/finance/debt-statements/${s.id}/xlsx`, '_blank')}><Download />Xuất Excel</Button>
    </div>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={STATEMENT_STATUS[s.status].tone}>{STATEMENT_STATUS[s.status].label}</Badge>
        {s.answeredAt && <span className="text-sm text-muted">ngày {vnDate(s.answeredAt.slice(0, 10))}</span>}
      </div>
      {s.partnerNote && <Field label="Ý kiến của đối tác" htmlFor="note"><p id="note" className="whitespace-pre-wrap rounded-md border border-border p-3 text-sm">{s.partnerNote}</p></Field>}
      <StatementLines s={s} />
    </SheetContent>
  );
}
