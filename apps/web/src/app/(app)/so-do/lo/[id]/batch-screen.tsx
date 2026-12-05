'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, Input, PageHeader, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { BellRing, Printer, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { printText, today } from '@/lib/sales';
import { TitleActions, type Title } from '../../title-actions';
import { STEP_TONE } from '../../titles-screen';

interface Batch {
  id: string; code: string; projectCode: string; service: string; collectOn: string | null; noticeOn: string | null; investorAt: string | null; investorBy: string | null; investorNote: string; createdAt: string;
  titles: Title[]; can: { edit: boolean; investor: boolean; notice: boolean; care: boolean; confirm: boolean };
}
type Form = 'investor' | 'notice' | 'submit';

/** BM-18: one batch, its units at their step with owner and deadline, and the batch-wide steps (Pháp chế, notice, filing). */
export function BatchScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: b, reload } = useData<Batch>(`/api/sale/titles/batches/${id}`);
  const [form, setForm] = useState<Form | null>(null);
  const [q, setQ] = useState('');
  if (!b) return <Skeleton className="h-96" />;
  const needle = q.trim().toLowerCase();
  const rows = needle ? b.titles.filter((t) => `${t.unitCode} ${t.customerName} ${t.customerPhone ?? ''}`.toLowerCase().includes(needle)) : b.titles;
  const checked = b.titles.filter((t) => t.step === 'CHECKED').length;
  const drop = async () => {
    if (!(await confirm(`Xoá lô ${b.code}? Các căn trở lại danh sách làm sổ.`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/sale/titles/batches/${id}`, { method: 'DELETE' }); toast.success('Đã xoá lô'); router.push('/so-do?tab=batches'); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Title>[] = [
    { id: 'unit', header: 'Căn', kind: 'code', value: (t) => t.unitCode },
    { id: 'customer', header: 'Khách hàng', cell: (t) => <div><div>{t.customerName}</div>{t.customerPhone && <div className="text-xs text-muted">{t.customerPhone}</div>}</div> },
    { id: 'category', header: 'Phân loại', value: (t) => t.categoryLabel },
    { id: 'papers', header: 'Đủ hồ sơ', kind: 'date', value: (t) => t.papersDoneOn },
    { id: 'receipt', header: 'Phiếu tiếp nhận · hẹn', value: (t) => (t.receiptNo ? `${t.receiptNo} · ${formatDate(t.appointmentOn)}` : null) },
    { id: 'step', header: 'Bước', kind: 'status', cell: (t) => <Badge tone={STEP_TONE[t.step]}>{t.stepLabel}</Badge> },
    { id: 'seat', header: 'Người phụ trách · hạn', cell: (t) => (t.dueOn ? <span className={t.late ? 'font-medium text-danger' : ''}>{t.seat} · {formatDate(t.dueOn)}</span> : t.seat || '—') },
    { id: 'act', header: '', kind: 'actions', cell: (t) => <TitleActions t={t} can={{ title: b.can.edit, care: b.can.care, confirm: b.can.confirm }} onDone={reload} /> },
  ];
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  return (
    <>
      <PageHeader title={`Lô hồ sơ sổ đỏ ${b.code}`} description={`Dự án ${b.projectCode} · ${b.titles.length} căn`}
        actions={
          <div className="flex flex-wrap gap-2">
            {b.can.investor && <Button variant="primary" onClick={() => setForm('investor')}><ShieldCheck />Xác nhận hồ sơ chủ đầu tư</Button>}
            {b.can.notice && <Button variant="primary" onClick={() => setForm('notice')}><BellRing />Đã gửi thông báo cho khách</Button>}
            <Button onClick={() => printText(`/api/sale/titles/batches/${id}/papers`).catch((e: Error) => toast.error(e.message))}><Printer />In danh mục hồ sơ khách</Button>
            {b.can.edit && checked > 0 && <Button variant="primary" onClick={() => setForm('submit')}><Send />Nộp {checked} hồ sơ</Button>}
            {b.can.edit && !b.noticeOn && <Button variant="ghost" onClick={drop}><Trash2 />Xoá lô</Button>}
          </div>
        } />
      <div className="grid gap-4 lg:grid-cols-4">
        <Card className="lg:col-span-1">
          <CardHeader title="Lô hồ sơ" />
          <CardContent>
            {row('Ngày lập', formatDate(b.createdAt))}
            {row('Đơn vị dịch vụ', b.service || '—')}
            {row('Thu hồ sơ tập trung', b.collectOn ? formatDate(b.collectOn) : '—')}
            {row('Hồ sơ chủ đầu tư', b.investorAt ? `Pháp chế xác nhận ${formatDateTime(b.investorAt)}` : 'Chờ Pháp chế')}
            {b.investorNote && row('Ý kiến Pháp chế', b.investorNote)}
            {row('Thông báo khách', b.noticeOn ? formatDate(b.noticeOn) : '—')}
          </CardContent>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader title="Bảng theo dõi lô (BM-18)" />
          <DataTable columns={cols} rows={rows} rowKey={(t) => t.id} paging="local" search={{ value: q, onChange: setQ, placeholder: 'Tìm mã căn, khách hàng…' }} emptyText="Lô chưa có căn" />
        </Card>
      </div>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <BatchStep id={id} form={form} onDone={() => { setForm(null); reload(); }} />}</Dialog>
    </>
  );
}

function BatchStep({ id, form, onDone }: { id: string; form: Form; onDone: () => void }) {
  const [f, setF] = useState({ note: '', noticeOn: today(), submittedOn: today(), receiptNo: '', appointmentOn: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const spec: Record<Form, [string, Record<string, unknown>, boolean]> = {
    investor: ['Hồ sơ phần chủ đầu tư đã đủ', { note: f.note }, true],
    notice: ['Đã gửi thông báo và danh mục hồ sơ', { noticeOn: f.noticeOn }, !!f.noticeOn],
    submit: ['Nộp hồ sơ tại cơ quan đăng ký đất đai', { submittedOn: f.submittedOn, receiptNo: f.receiptNo, appointmentOn: f.appointmentOn }, f.receiptNo.trim().length >= 1 && !!f.appointmentOn],
  };
  const [title, payload, ok] = spec[form];
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/titles/batches/${id}/${form}`, { method: 'POST', body: payload }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={title} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {form === 'investor' && <Field label="Ý kiến" htmlFor="bn"><Textarea id="bn" rows={3} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>}
        {form === 'notice' && <Field label="Ngày gửi" htmlFor="bo"><DatePicker id="bo" value={f.noticeOn} onChange={(v) => set({ noticeOn: v })} /></Field>}
        {form === 'submit' && <>
          <Field label="Ngày nộp" htmlFor="bs"><DatePicker id="bs" value={f.submittedOn} onChange={(v) => set({ submittedOn: v })} /></Field>
          <Field label="Số phiếu tiếp nhận" htmlFor="br"><Input id="br" value={f.receiptNo} onChange={(e) => set({ receiptNo: e.target.value })} /></Field>
          <Field label="Ngày hẹn trả kết quả" htmlFor="ba"><DatePicker id="ba" value={f.appointmentOn} onChange={(v) => set({ appointmentOn: v })} /></Field>
          <p className="text-sm text-muted">Chỉ các căn đã kiểm tra chéo được nộp; căn có phiếu riêng sửa ở dòng của căn sau khi nộp.</p>
        </>}
      </div>
    </DialogContent>
  );
}
