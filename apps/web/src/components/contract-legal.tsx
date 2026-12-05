'use client';

import { Badge, Button, Checkbox, Dialog, DialogContent, Field, Select, Textarea, api, useData, type Option } from '@home/ui';
import { FileText, Printer, Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { printText, REVIEW_TONE, run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

interface Legal {
  needed: boolean; kind: string; body: string; template: { name: string; version: number } | null;
  review: { id: string; code: string; status: string; statusLabel: string; dueOn: string; stale: boolean } | null;
}

/** LG-01/LG-02 on a project contract: its text drawn from Pháp chế's template, and the opinion it needs before signing. */
export function ContractLegal({ contractId, title, draft, canEdit }: { contractId: string; title: string; draft: boolean; canEdit: boolean }) {
  const { data, reload } = useData<Legal>(`/api/legal/contracts/${contractId}/legal`);
  const [templates, setTemplates] = useState<Option[]>([]);
  const [templateId, setTemplate] = useState('');
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!data || !draft || !canEdit) return;
    api<Option[]>(`/api/legal/templates/usable?group=B&kind=${data.kind}`).then(setTemplates).catch(() => setTemplates([]));
  }, [data, draft, canEdit]);
  // A contract recorded as signed from the old books has no text or opinion here; nothing to show.
  if (!data || (!draft && !data.body && !data.review)) return null;
  const busyReview = data.review && ['OPEN', 'IN_APPROVAL'].includes(data.review.status);
  const draw = async () => { if (await run(() => api(`/api/legal/contracts/${contractId}/draw`, { method: 'POST', body: { templateId } }), 'Đã soạn văn bản từ mẫu')) reload(); };
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Văn bản hợp đồng, rà soát pháp lý</h3>
        {data.review && <Link href={`/ra-soat-phap-ly?id=${data.review.id}`}><Badge tone={data.review.stale ? 'danger' : REVIEW_TONE[data.review.status]}>{data.review.stale ? 'Đã sửa sau khi rà soát' : data.review.statusLabel}</Badge></Link>}
      </div>
      <p className="text-sm text-muted">
        {data.template ? `Soạn từ mẫu ${data.template.name}, phiên bản ${data.template.version}. ` : ''}
        {!draft ? '' : data.needed ? (data.review?.status === 'CLEARED' && !data.review.stale ? 'Đã có ý kiến pháp lý, đủ điều kiện ký.' : 'Cần ý kiến pháp lý đã duyệt trước khi ghi ký.') : 'Dưới ngưỡng phải rà soát pháp lý.'}
        {busyReview && data.review ? ` Hạn rà soát ${vnDate(data.review.dueOn)}.` : ''}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {draft && canEdit && templates.length > 0 && !busyReview && (
          <>
            <div className="w-72"><Select value={templateId} options={templates} onChange={setTemplate} placeholder="Chọn mẫu hợp đồng" /></div>
            <Button size="sm" disabled={!templateId} onClick={draw}><FileText />{data.body ? 'Soạn lại từ mẫu' : 'Soạn từ mẫu'}</Button>
          </>
        )}
        {data.body && <Button size="sm" onClick={() => setEditing(true)}>{draft && canEdit && !busyReview ? 'Sửa văn bản' : 'Xem văn bản'}</Button>}
        {data.body && <Button size="sm" onClick={() => printText(title, data.body)}><Printer />In</Button>}
        {draft && canEdit && !busyReview && (data.needed || data.body) && <Button size="sm" variant="primary" onClick={() => setSending(true)}><Send />Gửi rà soát pháp lý</Button>}
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>{editing && <BodyEditor contractId={contractId} body={data.body} canEdit={draft && canEdit && !busyReview} onDone={() => { setEditing(false); reload(); }} />}</Dialog>
      <Dialog open={sending} onOpenChange={setSending}>{sending && <SendReview contractId={contractId} onDone={() => { setSending(false); reload(); }} />}</Dialog>
    </section>
  );
}

function BodyEditor({ contractId, body, canEdit, onDone }: { contractId: string; body: string; canEdit: boolean; onDone: () => void }) {
  const [text, setText] = useState(body);
  const save = async () => { if (await run(() => api(`/api/legal/contracts/${contractId}/body`, { method: 'PUT', body: { body: text } }), 'Đã lưu văn bản')) onDone(); };
  return (
    <DialogContent title="Văn bản hợp đồng" size="xl" footer={canEdit ? <Button variant="primary" onClick={save}>Lưu</Button> : undefined}>
      <Textarea aria-label="Văn bản hợp đồng" rows={28} className="font-mono text-sm" value={text} disabled={!canEdit} onChange={(e) => setText(e.target.value)} />
    </DialogContent>
  );
}

function SendReview({ contractId, onDone }: { contractId: string; onDone: () => void }) {
  const [context, setContext] = useState('');
  const [complex, setComplex] = useState(false);
  const save = async () => { if (await run(() => api('/api/legal/reviews', { method: 'POST', body: { subject: '', kind: 'CONTRACT', contractId, context, complex } }), 'Đã gửi Pháp chế')) onDone(); };
  return (
    <DialogContent title="Gửi rà soát pháp lý" footer={<Button variant="primary" onClick={save}><Send />Gửi</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Bối cảnh, điểm cần lưu ý" htmlFor="c"><Textarea id="c" rows={4} value={context} onChange={(e) => setContext(e.target.value)} /></Field>
        <Checkbox checked={complex} onChange={setComplex}>Hợp đồng phức tạp (hạn 7 ngày làm việc)</Checkbox>
      </div>
    </DialogContent>
  );
}
