'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, Dialog, DialogContent, Field, PageHeader, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { CheckCheck, MessageSquareWarning, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { MONTH_STATUS, monthLabel, showValue, type KpiItem, type Sheet } from '../kpi-ban/ban-kpi-screen';

interface Mine extends Sheet { monthStatus: string }

/** QT-18 on the desk: the sheets given to me, my progress from the data, receiving them and confirming or contesting the result. */
export function MyBanKpiScreen() {
  const { data, reload } = useData<{ items: Mine[]; rules: { kpiFloor: number; kpiCap: number } }>('/api/sale/ban-kpi/mine');
  const [complain, setComplain] = useState<Mine | null>(null);
  const act = async (path: string, ok: string, body: object = {}) => { try { await api(path, { method: 'POST', body }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const header = <PageHeader title="KPI tháng của tôi" description={data ? `Lương hiệu suất: dưới ${data.rules.kpiFloor} % không chi, đến 100 % theo tỷ lệ, tối đa ${data.rules.kpiCap} %` : undefined} />;
  if (!data) return <>{header}<Skeleton className="h-96" /></>;
  if (!data.items.length) return <>{header}<Card><CardContent className="py-10 text-center text-muted">Bạn chưa được giao KPI tháng nào.</CardContent></Card></>;
  const cols: Column<KpiItem>[] = [
    { id: 'name', header: 'Chỉ tiêu', value: (i) => i.name },
    { id: 'w', header: 'Trọng số', kind: 'number', value: (i) => `${i.weight.toLocaleString('vi-VN')} %` },
    { id: 't', header: 'Kế hoạch', kind: 'number', value: (i) => showValue(i.target, i.unit) },
    { id: 'a', header: 'Thực hiện', kind: 'number', value: (i) => showValue(i.actual, i.unit) },
  ];
  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {data.items.map((s) => (
          <Card key={s.id}>
            <CardHeader title={monthLabel(s.month)} description={s.adjustNote ? `Đã điều chỉnh: ${s.adjustNote}` : undefined}
              actions={<div className="flex flex-wrap items-center gap-2">
                <Badge tone={MONTH_STATUS[s.monthStatus]?.tone}>{MONTH_STATUS[s.monthStatus]?.label}</Badge>
                {s.monthStatus === 'OPEN' && !s.ackAt && <Button size="sm" variant="primary" onClick={() => act(`/api/sale/ban-kpi/${s.id}/ack`, 'Đã xác nhận nhận chỉ tiêu')}><CheckCheck />Đã nhận chỉ tiêu</Button>}
                {s.monthStatus === 'CLOSED' && !s.confirmedAt && !s.complaint && <>
                  <Button size="sm" variant="primary" onClick={() => act(`/api/sale/ban-kpi/${s.id}/confirm`, 'Đã xác nhận kết quả')}><ThumbsUp />Xác nhận kết quả</Button>
                  <Button size="sm" onClick={() => setComplain(s)}><MessageSquareWarning />Khiếu nại</Button>
                </>}
              </div>} />
            <CardContent>
              <div className="mb-3 flex flex-wrap gap-4 text-sm text-text-2">
                <span>Điểm KPI: <b className="text-navy">{s.score ?? '—'}</b></span>
                <span>Tỷ lệ chi lương hiệu suất: <b className="text-navy">{s.payRate === null ? '—' : `${s.payRate.toLocaleString('vi-VN')} %`}</b></span>
                {s.complaint && <span>Khiếu nại: {s.complaint}{s.answer ? ` · Trả lời: ${s.answer}` : ' · chờ Giám đốc Ban'}</span>}
              </div>
              {/* short list: at most five items per sheet */}
              <DataTable columns={cols} rows={s.items} rowKey={(i) => `${s.id}-${i.name}`} />
            </CardContent>
          </Card>
        ))}
      </div>
      <Dialog open={!!complain} onOpenChange={(v) => !v && setComplain(null)}>{complain && <ComplainForm onSend={(text) => act(`/api/sale/ban-kpi/${complain.id}/confirm`, 'Đã gửi khiếu nại tới Giám đốc Ban', { complaint: text }).then(() => setComplain(null))} />}</Dialog>
    </>
  );
}

function ComplainForm({ onSend }: { onSend: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState('');
  return (
    <DialogContent title="Khiếu nại kết quả KPI" footer={<Button variant="primary" disabled={text.trim().length < 5} onClick={() => onSend(text.trim())}>Gửi</Button>}>
      <Field label="Nội dung" htmlFor="c"><Textarea id="c" rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
    </DialogContent>
  );
}
