'use client';

import { api, Badge, Button, Card, CardContent, DataTable, DateTimePicker, DatePicker, Field, Input, PageHeader, Select, Skeleton, Tabs, Textarea, toast, useData, type Tone } from '@home/ui';
import { ArrowLeft, Phone, Plus, Printer, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CallFields, callBody, emptyCall, EntrySheet, journalColumns, PROMISE_STATUSES, TotalsStrip, vnDate, type JournalRow, type JournalTotals } from '../journal';

interface NoteView { id: string; side: string; sideLabel: string; body: string; status: string; statusLabel: string; by: string; at: string; mine: boolean }
interface Thread extends NoteView { replies: NoteView[]; canMove: boolean; canClose: boolean }
interface Call {
  id: string; calledAt: string; outcome: string; promisedOn: string | null; note: string; by: string; mine: boolean;
  channelLabel: string; content: string; nextOn: string | null; answeredBy: string; response: string; promisedAmount: number | null; promiseStatus: string; promiseStatusLabel: string;
}
interface Statement {
  project: { code: string; name: string; investor: { code: string; name: string; taxCode: string | null } | null } | null;
  unitCode: string; customer: string; contractNo: string; rows: JournalRow[]; totals: JournalTotals; balance: number;
  notes: Thread[]; calls: Call[]; can: { write: boolean; call: boolean };
}
const TONE: Record<string, Tone> = { NEW: 'danger', IN_PROGRESS: 'warning', ANSWERED: 'success', CLOSED: 'neutral' };
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** «Sổ chi tiết theo mã căn»: the unit's lines with the running balance, printable, beside its notes and reminder calls. */
export function StatementScreen() {
  const params = useSearchParams();
  const project = params.get('project') ?? '', unit = params.get('unit') ?? '';
  const { data, reload } = useData<Statement>(`/api/sale/journal/unit?project=${encodeURIComponent(project)}&unit=${encodeURIComponent(unit)}`);
  const [tab, setTab] = useState<'ledger' | 'notes' | 'calls'>(params.get('tab') === 'notes' ? 'notes' : 'ledger');
  const [open, setOpen] = useState<JournalRow | 'new' | null>(null);

  const back = <Link href="/cong-no-khach-hang" className="print:hidden"><Button size="sm" variant="ghost"><ArrowLeft />Công nợ</Button></Link>;
  if (!data) return <><PageHeader title={`Sổ chi tiết căn ${unit}`} actions={back} /><Skeleton className="h-96" /></>;
  const open_ = data.notes.filter((n) => n.status !== 'CLOSED').length;

  return (
    <>
      <PageHeader title={`Sổ chi tiết căn ${data.unitCode}`} description={data.project ? `${data.project.code} · ${data.project.name}` : undefined} actions={
        <>{back}<Button size="sm" onClick={() => { setTab('ledger'); setTimeout(() => window.print(), 50); }}><Printer />In sổ</Button>
          {data.can.write && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi nhật ký</Button>}</>
      } />
      <Card className="mb-4">
        <CardContent className="grid gap-3 py-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div><div className="text-xs text-muted">Pháp nhân</div><div className="font-medium">{data.project?.investor?.name ?? '—'}</div>{data.project?.investor?.taxCode && <div className="text-xs text-muted">MST {data.project.investor.taxCode}</div>}</div>
          <div><div className="text-xs text-muted">Khách hàng</div><div className="font-medium">{data.customer || '—'}</div></div>
          <div><div className="text-xs text-muted">Số hợp đồng</div><div className="font-medium">{data.contractNo || '—'}</div></div>
          <div><div className="text-xs text-muted">Số dư công nợ</div><div className={`text-lg font-semibold tabular-nums ${data.balance > 0 ? 'text-danger' : 'text-success'}`}>{data.balance.toLocaleString('vi-VN')} đ</div></div>
        </CardContent>
      </Card>
      <Tabs className="mb-4 print:hidden" value={tab} onChange={setTab} tabs={[
        { value: 'ledger', label: 'Sổ chi tiết', count: data.rows.length }, { value: 'notes', label: 'Trao đổi Kinh doanh – Kế toán', count: open_ }, { value: 'calls', label: 'Cuộc gọi nhắc nợ', count: data.calls.length },
      ]} />

      {tab === 'ledger' && (
        <>
          <TotalsStrip t={data.totals} />
          <DataTable columns={journalColumns(false)} rows={data.rows} rowKey={(r) => r.id} paging="local" emptyText="Căn này chưa có dòng công nợ nào"
            onRowClick={data.can.write ? (r) => r.source === 'MANUAL' && setOpen(r) : undefined} />
          <p className="mt-3 hidden text-xs text-muted print:block">In ngày {new Date().toLocaleDateString('vi-VN')}</p>
        </>
      )}
      {tab === 'notes' && <Notes data={data} project={project} unit={unit} onChange={reload} />}
      {tab === 'calls' && <Calls data={data} project={project} unit={unit} onChange={reload} />}
      <EntrySheet open={open} fixed={{ project, unit }} onClose={(changed) => { setOpen(null); if (changed) reload(); }} />
    </>
  );
}

function Notes({ data, project, unit, onChange }: { data: Statement; project: string; unit: string; onChange: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const post = async (body: string, parentId?: string) => {
    setBusy(true);
    try { await api('/api/sale/debt-notes', { method: 'POST', body: { projectCode: project, unitCode: unit, body, parentId } }); toast.success('Đã gửi'); onChange(); return true; }
    catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  };
  const move = async (id: string, status: 'IN_PROGRESS' | 'CLOSED') => {
    try { await api(`/api/sale/debt-notes/${id}`, { method: 'PATCH', body: { status } }); onChange(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="grid gap-2 py-4">
          <Field label="Hỏi bên kia về công nợ căn này" htmlFor="q"><Textarea id="q" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ví dụ: khách báo đã chuyển 200 triệu ngày 20/11, nhờ kiểm tra giúp" /></Field>
          <div><Button size="sm" variant="primary" disabled={busy || !text.trim()} onClick={async () => { if (await post(text)) setText(''); }}><Send />Gửi</Button></div>
        </CardContent>
      </Card>
      {!data.notes.length && <p className="text-sm text-muted">Chưa có trao đổi nào về căn này.</p>}
      {data.notes.map((n) => <ThreadCard key={n.id} n={n} busy={busy} onReply={(b) => post(b, n.id)} onMove={(s) => move(n.id, s)} />)}
    </div>
  );
}

function ThreadCard({ n, busy, onReply, onMove }: { n: Thread; busy: boolean; onReply: (body: string) => Promise<boolean>; onMove: (s: 'IN_PROGRESS' | 'CLOSED') => void }) {
  const [reply, setReply] = useState('');
  const line = (m: NoteView) => (
    <div key={m.id} className="rounded-lg bg-surface-2 px-3 py-2 text-sm">
      <div className="mb-0.5 text-xs text-muted">{m.sideLabel} · {m.by} · {when(m.at)}</div>
      <div className="whitespace-pre-wrap">{m.body}</div>
    </div>
  );
  return (
    <Card>
      <CardContent className="grid gap-2 py-4">
        <div className="flex items-center justify-between gap-2">
          <Badge tone={TONE[n.status]}>{n.statusLabel}</Badge>
          <div className="flex gap-2">
            {n.canMove && n.status === 'NEW' && <Button size="sm" variant="ghost" onClick={() => onMove('IN_PROGRESS')}>Nhận xử lý</Button>}
            {n.canClose && <Button size="sm" variant="ghost" onClick={() => onMove('CLOSED')}>Đóng</Button>}
          </div>
        </div>
        {line(n)}
        <div className="ml-6 grid gap-2">{n.replies.map(line)}</div>
        {n.status !== 'CLOSED' && (
          <div className="ml-6 flex items-end gap-2">
            <Input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Trả lời…" />
            <Button size="sm" disabled={busy || !reply.trim()} onClick={async () => { if (await onReply(reply)) setReply(''); }}><Send />Trả lời</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Calls({ data, project, unit, onChange }: { data: Statement; project: string; unit: string; onChange: () => void }) {
  const now = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const [f, setF] = useState({ calledAt: now(), outcome: '', note: '', ...emptyCall() });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/sale/debt-calls', { method: 'POST', body: { projectCode: project, unitCode: unit, calledAt: new Date(f.calledAt).toISOString(), outcome: f.outcome, note: f.note, ...callBody(f) } });
      toast.success('Đã ghi cuộc gọi'); setF({ calledAt: now(), outcome: '', note: '', ...emptyCall() }); onChange();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const mark = async (id: string, promiseStatus: string) => { try { await api(`/api/sale/debt-calls/${id}`, { method: 'PATCH', body: { promiseStatus } }); onChange(); } catch (e) { toast.error((e as Error).message); } };
  const drop = async (id: string) => { try { await api(`/api/sale/debt-calls/${id}`, { method: 'DELETE' }); onChange(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <div className="grid gap-4">
      {data.can.call && (
        <Card>
          <CardContent className="grid gap-3 py-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Giờ gọi" htmlFor="at"><DateTimePicker id="at" value={f.calledAt} onChange={(v) => setF({ ...f, calledAt: v })} /></Field>
            <Field label="Kết quả" htmlFor="o"><Input id="o" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} placeholder="Khách hẹn chuyển khoản cuối tuần" /></Field>
            <CallFields value={f} onChange={(c) => setF({ ...f, ...c })} />
            <Field label="Ghi chú" htmlFor="n"><Input id="n" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <div><Button size="sm" variant="primary" disabled={busy || !f.outcome.trim() || !f.calledAt} onClick={save}><Phone />Ghi cuộc gọi</Button></div>
          </CardContent>
        </Card>
      )}
      <DataTable rows={data.calls} rowKey={(c) => c.id} paging="local" emptyText="Chưa gọi nhắc lần nào" columns={[
        { id: 'at', header: 'Ngày giờ nhắc', kind: 'datetime', value: (c) => new Date(c.calledAt) },
        { id: 'ch', header: 'Hình thức', value: (c) => c.channelLabel },
        { id: 'ab', header: 'Người nghe máy', value: (c) => c.answeredBy },
        { id: 'o', header: 'Kết quả liên hệ', value: (c) => c.outcome },
        { id: 'ct', header: 'Nội dung nhắc', value: (c) => c.content },
        { id: 'rs', header: 'Phản hồi', value: (c) => c.response },
        { id: 'pa', header: 'Số tiền cam kết', kind: 'money', value: (c) => c.promisedAmount },
        { id: 'p', header: 'Ngày cam kết', kind: 'date', value: (c) => vnDate(c.promisedOn) },
        { id: 'ps', header: 'Tình trạng cam kết', cell: (c) => (c.promiseStatus && data.can.call ? <Select value={c.promiseStatus} onChange={(v) => mark(c.id, v)} options={PROMISE_STATUSES} /> : c.promiseStatusLabel) },
        { id: 'nx', header: 'Lịch hẹn nhắc tiếp', kind: 'date', value: (c) => vnDate(c.nextOn) },
        { id: 'n', header: 'Ghi chú', value: (c) => c.note },
        { id: 'by', header: 'Người thực hiện', value: (c) => c.by },
        { id: 'x', header: '', kind: 'actions', cell: (c) => (c.mine ? <Button size="sm" variant="ghost" aria-label="Xoá" onClick={() => drop(c.id)}><Trash2 /></Button> : null) },
      ]} />
    </div>
  );
}
