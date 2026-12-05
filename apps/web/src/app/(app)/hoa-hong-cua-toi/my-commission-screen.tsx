'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, formatDateTime, Input, PageHeader, RowAction, Textarea, toast, useData, type Column } from '@home/ui';
import { BadgeCheck, MessageSquareWarning } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { monthLabel, SHEET_STATUS } from '../hoa-hong-ban/ban-commissions-screen';

interface Line {
  id: string; month: string; sheetStatus: string; complainBy: string | null; kind: string; kindLabel: string; ref: string; rate: number; amount: string;
  complaint: string; answer: string; confirmedAt: string | null; invoiceNo: string; canComplain: boolean; canConfirm: boolean;
}

/** Desk: each person's lines on the Ban's commission sheets, with the complaint window; an agent confirms its fee lines and files the invoice. */
export function MyCommissionScreen({ agent }: { agent: boolean }) {
  const { data, reload } = useData<Line[]>('/api/sale/ban-commissions/mine');
  const [step, setStep] = useState<{ kind: 'complain' | 'confirm'; line: Line } | null>(null);
  const cols: Column<Line>[] = [
    { id: 'month', header: 'Tháng', value: (l) => monthLabel(l.month) },
    { id: 'kind', header: 'Khoản', value: (l) => l.kindLabel },
    { id: 'ref', header: 'Căn cứ', value: (l) => l.ref },
    { id: 'rate', header: 'Tỷ lệ', kind: 'number', value: (l) => (l.rate ? `${l.rate.toLocaleString('vi-VN')} %` : null) },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (l) => l.amount },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => <Badge tone={SHEET_STATUS[l.sheetStatus]?.tone}>{SHEET_STATUS[l.sheetStatus]?.label}</Badge> },
    { id: 'note', header: agent ? 'Xác nhận' : 'Khiếu nại', cell: (l) => (agent ? (l.confirmedAt ? `Đã xác nhận · hóa đơn ${l.invoiceNo}` : '—') : l.complaint ? `${l.complaint}${l.answer ? ` · Trả lời: ${l.answer}` : ' · chờ trả lời'}` : l.canComplain && l.complainBy ? `Khiếu nại đến ${formatDateTime(l.complainBy)}` : '—') },
    {
      id: 'act', header: '', kind: 'actions', cell: (l) => (
        <>
          {l.canComplain && <RowAction label="Khiếu nại" icon={<MessageSquareWarning />} onClick={() => setStep({ kind: 'complain', line: l })} />}
          {(l.canConfirm || (agent && l.kind === 'AGENT_FEE' && l.confirmedAt)) && <RowAction label={l.canConfirm ? 'Xác nhận và gửi hóa đơn' : 'Hóa đơn'} icon={<BadgeCheck />} onClick={() => setStep({ kind: 'confirm', line: l })} />}
        </>
      ),
    },
  ];
  return (
    <>
      <PageHeader title={agent ? 'Phí môi giới của đại lý' : 'Hoa hồng của tôi'} description={agent ? 'Xác nhận từng dòng phí và đính kèm hóa đơn trước khi được chi' : undefined} />
      <DataTable columns={cols} rows={data} rowKey={(l) => l.id} loading={!data} paging="local" emptyText="Chưa có dòng hoa hồng nào được công bố" />
      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>{step && <StepForm step={step} onDone={() => { setStep(null); reload(); }} />}</Dialog>
    </>
  );
}

function StepForm({ step, onDone }: { step: { kind: 'complain' | 'confirm'; line: Line }; onDone: () => void }) {
  const l = step.line;
  const [text, setText] = useState(l.invoiceNo);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/ban-commissions/lines/${l.id}/${step.kind === 'complain' ? 'complaint' : 'confirm'}`, { method: 'POST', body: step.kind === 'complain' ? { complaint: text } : { invoiceNo: text } });
      toast.success(step.kind === 'complain' ? 'Đã gửi khiếu nại cho Kế toán Ban' : 'Đã xác nhận');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={step.kind === 'complain' ? 'Khiếu nại dòng hoa hồng' : 'Xác nhận phí và hóa đơn'} description={`${l.kindLabel} · ${l.ref}`}
      footer={l.confirmedAt && step.kind === 'confirm' ? undefined : <Button variant="primary" loading={busy} disabled={text.trim().length < (step.kind === 'complain' ? 5 : 1)} onClick={save}>Gửi</Button>}>
      <div className="flex flex-col gap-3">
        {step.kind === 'complain'
          ? <Field label="Nội dung và căn cứ" htmlFor="ct"><Textarea id="ct" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          : <>
            <Field label="Số hóa đơn" htmlFor="iv"><Input id="iv" value={text} disabled={!!l.confirmedAt} onChange={(e) => setText(e.target.value)} /></Field>
            <Attachments ownerType="salebanline" ownerId={l.id} canEdit />
          </>}
      </div>
    </DialogContent>
  );
}
