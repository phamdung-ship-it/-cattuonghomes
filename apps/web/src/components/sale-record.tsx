'use client';

import { api, Badge, Button, Sheet, SheetContent, Tabs, Textarea, toast, useData } from '@home/ui';
import { Building2, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';

export type SaleEntity = 'contract' | 'booking' | 'customer' | 'notice' | 'noxh' | 'termination' | 'title' | 'ticket' | 'agent' | 'receipt' | 'unit' | 'appendix' | 'handover' | 'lease' | 'building' | 'payment' | 'handovernotice' | 'refund' | 'pricelist' | 'contactlog' | 'customernotice';

interface Summary {
  createdAt: string | null; createdBy: string | null;
  notes: { id: string; body: string; at: string; by: string }[];
  history: { at: string; by: string; what: string }[];
  approvals: { id: string; title: string; status: string; createdAt: string; steps: { label: string; status: string; decidedAt: string | null; by: string; note: string }[] }[];
}

const when = (v: string) => new Date(v).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const STEP: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  APPROVED: { label: 'Đã duyệt', tone: 'success' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, WAITING: { label: 'Chờ duyệt', tone: 'warning' },
  REJECTED: { label: 'Từ chối', tone: 'danger' }, RETURNED: { label: 'Trả lại', tone: 'danger' }, SKIPPED: { label: 'Bỏ qua', tone: 'neutral' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
const step = (s: string) => STEP[s] ?? { label: s, tone: 'neutral' as const };

function useRecord(entity: SaleEntity, id: string) {
  return useData<Summary>(`/api/sale/records/${entity}/${id}`);
}

/** «Trao đổi»: who wrote what on the record, oldest first, and a box to add to it. */
export function SaleNotes({ entity, id }: { entity: SaleEntity; id: string }) {
  const { data, reload } = useRecord(entity, id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/records/${entity}/${id}/notes`, { method: 'POST', body: { body: note } });
      setNote('');
      reload();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      {data?.notes.length ? data.notes.map((n) => (
        <div key={n.id} className="rounded-md border border-border bg-card p-3 text-sm">
          <div className="mb-1 text-xs text-muted">{n.by} · {when(n.at)}</div>
          <div className="whitespace-pre-wrap">{n.body}</div>
        </div>
      )) : <p className="text-sm text-muted">Chưa có trao đổi nào.</p>}
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Viết trao đổi về bản ghi này…" rows={3} />
      <div className="flex justify-end"><Button size="sm" variant="primary" disabled={!note.trim() || busy} onClick={send}>Gửi</Button></div>
    </div>
  );
}

/** «Phê duyệt»: each approval request about the record with its steps, who decided and when. */
export function SaleApprovals({ entity, id }: { entity: SaleEntity; id: string }) {
  const { data } = useRecord(entity, id);
  return (
    <div className="space-y-3">
      {data?.approvals.length ? data.approvals.map((a) => (
        <div key={a.id} className="rounded-md border border-border bg-card p-3 text-sm">
          <div className="mb-2 flex items-center justify-between gap-2"><span className="font-medium">{a.title}</span><Badge tone={step(a.status).tone}>{step(a.status).label}</Badge></div>
          <ol className="space-y-1">
            {a.steps.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-text-2">
                <span>{i + 1}. {s.label}</span><Badge tone={step(s.status).tone}>{step(s.status).label}</Badge>
                {s.decidedAt && <span className="text-xs text-muted">{s.by} · {when(s.decidedAt)}</span>}
                {s.note && <span className="text-xs italic text-muted">«{s.note}»</span>}
              </li>
            ))}
          </ol>
        </div>
      )) : <p className="text-sm text-muted">Bản ghi này không qua bước phê duyệt nào.</p>}
    </div>
  );
}

/** «Lịch sử»: every change the audit log kept for the record. */
export function SaleHistory({ entity, id }: { entity: SaleEntity; id: string }) {
  const { data } = useRecord(entity, id);
  return (
    <ol className="space-y-1.5 text-sm">
      {data?.history.length ? data.history.map((h, i) => (
        <li key={i} className="flex gap-3"><span className="w-36 shrink-0 text-xs text-muted">{when(h.at)}</span><span>{h.what}{h.by ? ` · ${h.by}` : ''}</span></li>
      )) : <p className="text-muted">Chưa có thay đổi nào được ghi lại.</p>}
    </ol>
  );
}

/** «Lập … bởi …» under a record's title. */
export function SaleCreated({ entity, id }: { entity: SaleEntity; id: string }) {
  const { data } = useRecord(entity, id);
  return data?.createdAt ? <span>Lập {when(data.createdAt)}{data.createdBy ? ` bởi ${data.createdBy}` : ''}</span> : null;
}

/**
 * The tabs every record of the Khối's sales app carries: Thông tin · Tệp · Trao đổi · Phê duyệt · Lịch sử, with «Lập … bởi …»
 * on top. `ownerType` is the file owner kind when the record keeps documents.
 */
export function SaleRecordTabs({ entity, id, ownerType, canAttach = false, children }: { entity: SaleEntity; id: string; ownerType?: string; canAttach?: boolean; children: ReactNode }) {
  const { data } = useRecord(entity, id);
  const [tab, setTab] = useState<'info' | 'files' | 'notes' | 'approvals' | 'history'>('info');
  return (
    <div>
      <p className="mb-2 text-xs text-muted"><SaleCreated entity={entity} id={id} /></p>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'info' as const, label: 'Thông tin' },
        ...(ownerType ? [{ value: 'files' as const, label: 'Tệp' }] : []),
        { value: 'notes' as const, label: 'Trao đổi', count: data?.notes.length },
        { value: 'approvals' as const, label: 'Phê duyệt', count: data?.approvals.length },
        { value: 'history' as const, label: 'Lịch sử', count: data?.history.length },
      ]} />
      {tab === 'info' && children}
      {tab === 'files' && ownerType && <Attachments ownerType={ownerType} ownerId={id} canEdit={canAttach} />}
      {tab === 'notes' && <SaleNotes entity={entity} id={id} />}
      {tab === 'approvals' && <SaleApprovals entity={entity} id={id} />}
      {tab === 'history' && <SaleHistory entity={entity} id={id} />}
    </div>
  );
}

/** Their row click: a side panel with the record's tabs and the buttons its state allows, instead of jumping to another screen. */
export function SaleRecordSheet({ open, onClose, title, description, actions, ...tabs }: { open: boolean; onClose: () => void; title: string; description?: string; actions?: ReactNode } & Parameters<typeof SaleRecordTabs>[0]) {
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      {open && (
        <SheetContent title={title} description={description} size="lg" footer={actions ? <div className="flex flex-wrap justify-end gap-2">{actions}</div> : undefined}>
          <SaleRecordTabs {...tabs} />
        </SheetContent>
      )}
    </Sheet>
  );
}

/**
 * The two buttons every unit-bound record of theirs carries: «In theo mẫu» (the unit's templates filled with this record, as in
 * «In bộ hồ sơ») and «Hồ sơ căn 360°» (everyone and everything on the unit).
 */
export function UnitRecordLinks({ unit, contract, size }: { unit: { id?: string; code: string } | null | undefined; contract?: string | null; size?: 'sm' }) {
  if (!unit) return null;
  return (
    <>
      {unit.id && <Button size={size} asChild><Link href={`/ho-so-can?unit=${unit.id}${contract ? `&contract=${contract}` : ''}`}><Printer />In theo mẫu</Link></Button>}
      <Button size={size} asChild><Link href={`/ho-so-360?q=${encodeURIComponent(unit.code)}`}><Building2 />Hồ sơ căn 360°</Link></Button>
    </>
  );
}
