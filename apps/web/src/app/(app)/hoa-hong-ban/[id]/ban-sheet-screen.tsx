'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatDateTime, formatMoney, Input, MoneyInput, PageHeader, RowAction, Skeleton, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { ArrowLeft, CheckCheck, Banknote, MessageSquareReply, RefreshCw, Send, Trash2, Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { today } from '@/lib/sales';
import { CostLine, monthLabel, SHEET_STATUS, type Cost } from '../ban-commissions-screen';

interface Line { id: string; kind: string; kindLabel: string; payee: string; head: boolean; ref: string; base: string; rate: number; amount: string; complaint: string; answer: string; confirmedAt: string | null; invoiceNo: string }
interface Person { key: string; name: string; total: string; lines: number; complaints: number }
interface Detail {
  id: string; month: string; status: string; total: string; complainBy: string | null; approvalRequestId: string | null; headRequestId: string | null; lines: Line[]; people: Person[];
  points: { userId: string; name: string; points: number }[]; pointsFromKpi: boolean; openComplaints: number; cost: Cost;
  can: { edit: boolean; publish: boolean; answer: boolean; submit: boolean; check: boolean; pay: boolean };
}
type Tab = 'people' | 'lines' | 'points';

/** One month's BM-15 for the Ban: lines by person, complaints and answers, KPI points, and the steps to payment. */
export function BanSheetScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: s, reload } = useData<Detail>(`/api/sale/ban-commissions/${id}`);
  const [tab, setTab] = useState<Tab>('people');
  const [busy, setBusy] = useState(false);
  const [answering, setAnswering] = useState<Line | null>(null);
  const [paying, setPaying] = useState(false);
  if (!s) return <Skeleton className="h-96" />;
  const act = async (path: string, done: string, method = 'POST') => {
    setBusy(true);
    try { await api(`/api/sale/ban-commissions/${id}${path}`, { method }); toast.success(done); if (method === 'DELETE') router.push('/hoa-hong-ban'); else reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const people: Column<Person>[] = [
    { id: 'name', header: 'Người nhận', value: (p) => p.name, footer: 'Tổng cộng' },
    { id: 'lines', header: 'Số dòng', kind: 'number', value: (p) => p.lines },
    { id: 'complaints', header: 'Khiếu nại chờ trả lời', kind: 'number', value: (p) => p.complaints || null },
    { id: 'total', header: 'Thực nhận', kind: 'money', value: (p) => p.total, footer: formatMoney(s.total) },
  ];
  const lines: Column<Line>[] = [
    { id: 'kind', header: 'Khoản', value: (l) => l.kindLabel },
    { id: 'payee', header: 'Người nhận', cell: (l) => <span>{l.payee}{l.head ? ' · Tổng giám đốc duyệt' : ''}</span> },
    { id: 'ref', header: 'Căn cứ', value: (l) => l.ref },
    { id: 'rate', header: 'Tỷ lệ', kind: 'number', value: (l) => (l.rate ? `${l.rate.toLocaleString('vi-VN')} %` : null) },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (l) => l.amount },
    { id: 'complaint', header: 'Khiếu nại', cell: (l) => (l.complaint ? <div><div className="truncate">{l.complaint}</div>{l.answer ? <div className="text-xs text-muted">Trả lời: {l.answer}</div> : <Badge tone="warning">Chờ trả lời</Badge>}</div> : l.kind === 'AGENT_FEE' ? (l.confirmedAt ? `Đại lý đã xác nhận · hóa đơn ${l.invoiceNo}` : 'Chờ đại lý xác nhận') : '—') },
    { id: 'act', header: '', kind: 'actions', cell: (l) => (s.can.answer && l.complaint && !l.answer ? <RowAction label="Trả lời khiếu nại" icon={<MessageSquareReply />} onClick={() => setAnswering(l)} /> : null) },
  ];
  return (
    <>
      <PageHeader title={`Bảng hoa hồng ${monthLabel(s.month).toLowerCase()}`} description={SHEET_STATUS[s.status]?.label + (s.status === 'PUBLISHED' && s.complainBy ? ` · khiếu nại đến ${formatDateTime(s.complainBy)}` : '')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => router.push('/hoa-hong-ban')}><ArrowLeft />Danh sách</Button>
            {s.can.edit && <Button size="sm" disabled={busy} onClick={() => act('/recalc', 'Đã tính lại')}><RefreshCw />Tính lại</Button>}
            {s.can.publish && <Button size="sm" variant="primary" disabled={busy} onClick={() => act('/publish', 'Đã công bố cho từng người')}><Megaphone />Công bố</Button>}
            {s.can.submit && <Button size="sm" variant="primary" disabled={busy} onClick={() => act('/submit', 'Đã trình Giám đốc Ban và Tổng giám đốc')}><Send />Trình duyệt</Button>}
            {s.can.check && <Button size="sm" variant="primary" disabled={busy} onClick={() => act('/check', 'Đã kiểm tra chứng từ')}><CheckCheck />Kiểm tra chứng từ</Button>}
            {s.can.pay && <Button size="sm" variant="primary" onClick={() => setPaying(true)}><Banknote />Ghi đã chi</Button>}
            {s.can.edit && <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { if (await confirm('Xoá bảng đang lập?', { danger: true, confirmLabel: 'Xoá' })) await act('', 'Đã xoá', 'DELETE'); }}><Trash2 />Xoá</Button>}
            {s.approvalRequestId && <Link className="self-center text-sm text-link underline" href={`/phe-duyet/${s.approvalRequestId}`}>Duyệt phần nhân sự</Link>}
            {s.headRequestId && <Link className="self-center text-sm text-link underline" href={`/phe-duyet/${s.headRequestId}`}>Duyệt phần Giám đốc Ban</Link>}
          </div>
        } />
      <CostLine cost={s.cost} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'people', label: 'Theo người' }, { value: 'lines', label: 'Chi tiết', count: s.openComplaints || undefined }, { value: 'points', label: 'Điểm KPI quỹ hỗ trợ' }]} />
      {tab === 'people' && <DataTable columns={people} rows={s.people} rowKey={(p) => p.key} paging="local" emptyText="Tháng này chưa có giao dịch đạt mốc" />}
      {tab === 'lines' && <DataTable columns={lines} rows={s.lines} rowKey={(l) => l.id} paging="local" emptyText="Tháng này chưa có giao dịch đạt mốc" />}
      {tab === 'points' && <Points sheet={s} onSaved={reload} />}
      <Dialog open={!!answering} onOpenChange={(v) => !v && setAnswering(null)}>{answering && <AnswerForm line={answering} onDone={() => { setAnswering(null); reload(); }} />}</Dialog>
      <Dialog open={paying} onOpenChange={setPaying}>{paying && <PaidForm id={id} onDone={() => { setPaying(false); reload(); }} />}</Dialog>
    </>
  );
}

function Points({ sheet, onSaved }: { sheet: Detail; onSaved: () => void }) {
  const [points, setPoints] = useState(Object.fromEntries(sheet.points.map((p) => [p.userId, String(p.points)])));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-commissions/${sheet.id}/points`, { method: 'PUT', body: { points: Object.fromEntries(Object.entries(points).map(([k, v]) => [k, Number(v.replace(',', '.')) || 0])) } }); toast.success('Đã chia lại quỹ hỗ trợ'); onSaved(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const typed = sheet.can.edit && !sheet.pointsFromKpi;
  const cols: Column<{ userId: string; name: string }>[] = [
    { id: 'name', header: 'Nhân sự hỗ trợ', value: (p) => p.name },
    { id: 'points', header: 'Điểm KPI tháng', cell: (p) => (typed ? <Input aria-label={`Điểm của ${p.name}`} inputMode="decimal" value={points[p.userId] ?? ''} onChange={(e) => setPoints({ ...points, [p.userId]: e.target.value })} /> : points[p.userId]) },
  ];
  return (
    <>
      <p className="mb-2 text-sm text-muted">{sheet.pointsFromKpi ? 'Điểm lấy từ KPI tháng đã chốt; tính lại bảng khi KPI thay đổi.' : 'KPI tháng chưa chốt: tạm chia đều, hoặc nhập điểm.'}</p>
      {/* short list: the support seats of Điều 17.1, four people */}
      <DataTable columns={cols} rows={sheet.points} rowKey={(p) => p.userId} actions={typed && <Button size="sm" variant="primary" loading={busy} onClick={save}>Lưu điểm và chia lại</Button>} emptyText="Chưa có người giữ các vị trí hỗ trợ" />
    </>
  );
}

function AnswerForm({ line, onDone }: { line: Line; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-commissions/lines/${line.id}/answer`, { method: 'POST', body: { answer, ...(amount !== null && { amount }) } }); toast.success('Đã trả lời'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Trả lời khiếu nại · ${line.payee}`} description={`${line.kindLabel} · ${line.ref} · ${formatMoney(line.amount)}`} footer={<Button variant="primary" loading={busy} disabled={answer.trim().length < 2} onClick={save}>Gửi trả lời</Button>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-text-2">{line.complaint}</p>
        <Field label="Trả lời" htmlFor="aa"><Textarea id="aa" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
        <Field label="Số tiền sau điều chỉnh (để trống nếu giữ nguyên)" htmlFor="am"><MoneyInput id="am" value={amount} onChange={setAmount} /></Field>
      </div>
    </DialogContent>
  );
}

function PaidForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(today());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-commissions/${id}/paid`, { method: 'POST', body: { paidOn } }); toast.success('Đã ghi chi'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Ghi đã chi cùng kỳ lương" footer={<Button variant="primary" loading={busy} onClick={save}>Lưu</Button>}>
      <Field label="Ngày chi" htmlFor="pd"><DatePicker id="pd" value={paidOn} onChange={setPaidOn} /></Field>
    </DialogContent>
  );
}
