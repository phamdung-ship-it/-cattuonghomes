'use client';

import { api, Badge, Button, confirm, DataTable, Field, formatMoney, PageHeader, RowAction, Sheet, SheetContent, Skeleton, Textarea, toast, type Column } from '@home/ui';
import { Check, Download, MessageSquareWarning } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { STATEMENT_STATUS, StatementLines, type Statement } from '@/lib/statements';

/** FI-04, the contractor's side: the statements the investor sent, confirmed or answered with what is wrong. */
export function PartnerStatementsScreen() {
  const [rows, setRows] = useState<Statement[]>();
  const [open, setOpen] = useState<Statement | null>(null);
  const load = useCallback(() => { api<Statement[]>('/api/partner/debt-statements').then(setRows, (e: Error) => { toast.error(e.message); setRows([]); }); }, []);
  useEffect(load, [load]);
  const columns: Column<Statement>[] = [
    { id: 'asOf', header: 'Đối chiếu đến ngày', kind: 'date', value: (s) => vnDate(s.asOf) },
    { id: 'contracts', header: 'Số hợp đồng', kind: 'number', value: (s) => String(s.lines.length) },
    { id: 'owed', header: 'Còn phải trả', kind: 'number', value: (s) => formatMoney(s.owed) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge tone={STATEMENT_STATUS[s.status].tone}>{STATEMENT_STATUS[s.status].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (s) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {/* the row hides the lines, so agreeing from here asks first; disagreeing needs a note and stays in the sheet */}
        {s.status === 'PENDING' && <RowAction label="Xác nhận đúng" icon={<Check />} onClick={async () => {
          if (!(await confirm(`Xác nhận biên bản đối chiếu đến ngày ${vnDate(s.asOf)} là đúng?`))) return;
          await api(`/api/partner/debt-statements/${s.id}/answer`, { method: 'POST', body: { agree: true, note: s.partnerNote } }).then(() => { toast.success('Đã xác nhận biên bản'); load(); }, (e: Error) => toast.error(e.message));
        }} />}
        <RowAction label="Excel" icon={<Download />} onClick={() => window.open(`/api/partner/debt-statements/${s.id}/xlsx`, '_blank')} />
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Biên bản đối chiếu công nợ" />
      {/* short list: a contractor gets a few statements a year */}
      {!rows ? <Skeleton className="h-64" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={rows} rowKey={(s) => s.id} onRowClick={setOpen} emptyText="Chưa có biên bản đối chiếu nào · biên bản do kế toán chủ đầu tư lập ở Công nợ và gửi sang đây để xác nhận" />}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <Answer s={open} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function Answer({ s, onDone }: { s: Statement; onDone: () => void }) {
  const [note, setNote] = useState(s.partnerNote);
  const [busy, setBusy] = useState(false);
  const pending = s.status === 'PENDING';
  async function answer(agree: boolean) {
    setBusy(true);
    try {
      await api(`/api/partner/debt-statements/${s.id}/answer`, { method: 'POST', body: { agree, note } });
      toast.success(agree ? 'Đã xác nhận biên bản' : 'Đã gửi ý kiến');
      onDone();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  return (
    <SheetContent title={`Biên bản đối chiếu đến ngày ${vnDate(s.asOf)}`} description={s.contractor} size="xl" footer={<div className="flex gap-2">
      <Button onClick={() => window.open(`/api/partner/debt-statements/${s.id}/xlsx`, '_blank')}><Download />Xuất Excel</Button>
      {pending && <Button disabled={busy || !note.trim()} onClick={() => answer(false)}><MessageSquareWarning />Gửi ý kiến</Button>}
      {pending && <Button variant="primary" disabled={busy} onClick={() => answer(true)}><Check />Xác nhận đúng</Button>}
    </div>}>
      {!pending && <div className="mb-4"><Badge tone={STATEMENT_STATUS[s.status].tone}>{STATEMENT_STATUS[s.status].label}</Badge></div>}
      <StatementLines s={s} />
      <div className="mt-4">
        <Field label="Ý kiến" htmlFor="note"><Textarea id="note" rows={3} value={note} disabled={!pending} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </SheetContent>
  );
}
