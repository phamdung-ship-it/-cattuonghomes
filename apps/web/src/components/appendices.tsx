'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, RowAction, Select, Textarea, toast, type Column, type Option } from '@home/ui';
import { ExternalLink, FileSignature, Pencil, Plus, RotateCcw, Send, Trash2, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { Attachments } from './attachments';

/** HD-06: a contract's appendices with their quick actions, shown on the contract's record. */
export function Appendices({ contractId, canEdit }: { contractId: string; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Appendix[]>();
  const [open, setOpen] = useState<{ kind: 'form' | 'sign'; row: Appendix | null } | null>(null);
  const load = useCallback(() => { api<Appendix[]>(`/api/contract-appendices?contract=${contractId}`).then(setRows, (e: Error) => toast.error(e.message)); }, [contractId]);
  useEffect(load, [load]);
  const done = () => { setOpen(null); load(); };
  const post = (a: Appendix, path: string, ok: string) => api(`/api/contract-appendices/${a.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); load(); }, (e: Error) => toast.error(e.message));

  function actions(a: Appendix) {
    const out: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean }[] = [];
    if (a.requestId && a.status !== 'DRAFT') out.push({ label: 'Xem hồ sơ duyệt', icon: <ExternalLink />, run: () => router.push(`/phe-duyet/${a.requestId}`) });
    if (!canEdit) return out;
    if (a.status === 'DRAFT' || a.status === 'REJECTED') {
      out.push({ label: 'Trình duyệt', icon: <Send />, run: async () => { if (await confirm(`Trình duyệt phụ lục ${a.number}?`)) await post(a, 'submit', 'Đã trình duyệt'); } });
      out.push({ label: 'Sửa', icon: <Pencil />, run: () => setOpen({ kind: 'form', row: a }) });
      out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá phụ lục ${a.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/contract-appendices/${a.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, (e: Error) => toast.error(e.message)); } });
    }
    if (a.status === 'PENDING') out.push({ label: 'Rút về', icon: <Undo2 />, run: async () => { if (await confirm(`Rút phụ lục ${a.number} về nháp?`)) await post(a, 'withdraw', 'Đã rút về'); } });
    if (a.status === 'APPROVED') out.push({ label: 'Ghi đã ký', icon: <FileSignature />, run: () => setOpen({ kind: 'sign', row: a }) });
    if (a.status === 'SIGNED') out.push({ label: 'Huỷ ghi đã ký', icon: <RotateCcw />, run: async () => { if (await confirm(`Đưa phụ lục ${a.number} về «Đã duyệt, chờ ký»?`)) await post(a, 'unsign', 'Đã huỷ ghi đã ký'); } });
    return out;
  }

  const columns: Column<Appendix>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (a) => a.number },
    { id: 'content', header: 'Nội dung', value: (a) => a.content },
    { id: 'change', header: 'Thay đổi thiết kế', value: (a) => (a.designChange ? `Số ${a.designChange.number} · ${a.designChange.title}` : null) },
    { id: 'value', header: 'Giá trị', kind: 'money', value: (a) => Number(a.value) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={APPENDIX_STATUS[a.status].tone}>{APPENDIX_STATUS[a.status].label}</Badge> },
    { id: 'signed', header: 'Ngày ký', kind: 'date', value: (a) => (a.signedOn ? vnDate(a.signedOn) : null) },
    { id: 'at', header: 'Cập nhật', kind: 'datetime', value: (a) => a.updatedAt },
    { id: 'act', header: '', kind: 'actions', cell: (a) => <span className="flex justify-end">{actions(a).map((x) => <RowAction key={x.label} label={x.label} icon={x.icon} onClick={x.run} danger={x.danger} />)}</span> },
  ];
  return (
    <section>
      <h3 className="mb-1.5 text-sm font-semibold text-navy">Phụ lục hợp đồng</h3>
      {/* short list: a contract has a handful of appendices */}
      <DataTable columns={columns} rows={rows} loading={!rows} rowKey={(a) => a.id} actions={canEdit && <Button size="sm" onClick={() => setOpen({ kind: 'form', row: null })}><Plus />Thêm phụ lục</Button>} emptyText="Chưa có phụ lục" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open?.kind === 'form' && <AppendixForm contractId={contractId} row={open.row} onDone={done} />}
        {open?.kind === 'sign' && open.row && <SignAppendix row={open.row} onDone={done} />}
      </Dialog>
    </section>
  );
}

export type AppendixStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SIGNED';
export interface Appendix { id: string; contractId: string; designChangeId: string | null; number: string; value: string; content: string; status: AppendixStatus; signedOn: string | null; requestId: string | null; updatedAt: string; designChange: { number: number; title: string } | null }

export const APPENDIX_STATUS: Record<AppendixStatus, { label: string; tone: 'neutral' | 'warning' | 'info' | 'danger' | 'success' }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt, chờ ký', tone: 'info' },
  REJECTED: { label: 'Bị trả lại', tone: 'danger' }, SIGNED: { label: 'Đã ký', tone: 'success' },
};

async function run(call: () => Promise<unknown>, ok: string, onDone: () => void, setBusy: (v: boolean) => void) {
  setBusy(true);
  try {
    await call();
    toast.success(ok);
    onDone();
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    setBusy(false);
  }
}

/** HD-06: a new appendix (on a picked contract, or the lot's one prefilled from a design change), or a draft fixed. */
export function AppendixForm({ contracts, contractId, row, prefill, onDone }: {
  contracts?: Option[]; contractId?: string; row?: Appendix | null; prefill?: { designChangeId: string; value: number; content: string }; onDone: () => void;
}) {
  const [contract, setContract] = useState(contractId ?? row?.contractId ?? contracts?.[0]?.value ?? '');
  const [number, setNumber] = useState(row?.number ?? '');
  const [value, setValue] = useState<number | null>(row ? Number(row.value) : prefill?.value ?? null);
  const [content, setContent] = useState(row?.content ?? prefill?.content ?? '');
  const [busy, setBusy] = useState(false);
  const save = () => run(
    () => (row
      ? api(`/api/contract-appendices/${row.id}`, { method: 'PATCH', body: { number, value: String(value), content } })
      : api('/api/contract-appendices', { method: 'POST', body: { contractId: contract, designChangeId: prefill?.designChangeId ?? null, number, value: String(value), content } })),
    row ? 'Đã lưu phụ lục' : 'Đã lập phụ lục nháp', onDone, setBusy,
  );
  return (
    <DialogContent title={row ? `Phụ lục ${row.number}` : 'Lập phụ lục hợp đồng'} size="lg" footer={<Button variant="primary" disabled={busy || !contract || !number.trim() || value === null} onClick={save}>Lưu</Button>}>
      {!row && contracts && <Field label="Hợp đồng" htmlFor="contract"><Select id="contract" value={contract || undefined} options={contracts} onChange={setContract} placeholder="Chọn hợp đồng" /></Field>}
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field label="Số phụ lục" htmlFor="number"><Input id="number" autoFocus value={number} onChange={(e) => setNumber(e.target.value)} placeholder="PL01" /></Field>
        <Field label="Giá trị" htmlFor="value"><MoneyInput id="value" allowNegative value={value} onChange={setValue} /></Field>
      </div>
      <Field label="Nội dung" htmlFor="content"><Textarea id="content" rows={3} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
    </DialogContent>
  );
}

/** Marks an approved appendix signed, with the signed paper attached first. */
export function SignAppendix({ row, onDone }: { row: Appendix; onDone: () => void }) {
  const [signedOn, setSignedOn] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent
      title={`Ghi đã ký phụ lục ${row.number}`}
      size="lg"
      footer={<Button variant="primary" disabled={busy || !signedOn} onClick={() => run(() => api(`/api/contract-appendices/${row.id}/sign`, { method: 'POST', body: { signedOn } }), 'Đã ghi phụ lục đã ký', onDone, setBusy)}>Ghi đã ký</Button>}
    >
      <Field label="Ngày ký" htmlFor="signed"><DatePicker id="signed" value={signedOn} onChange={setSignedOn} /></Field>
      <section>
        <h3 className="mb-1.5 text-sm font-semibold text-navy">Bản phụ lục đã ký</h3>
        <Attachments ownerType="appendix" ownerId={row.id} canEdit />
      </section>
    </DialogContent>
  );
}
