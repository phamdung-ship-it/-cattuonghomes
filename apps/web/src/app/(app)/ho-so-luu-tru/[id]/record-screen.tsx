'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, Field, PageHeader, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Flame, Lock, LockOpen, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { KIND, regNo, statusOf, type LetterRow } from '@/lib/office';
import { keepLabel, RECORD_STATE, type RecordRow } from '@/lib/records';
import { vnDate } from '@/lib/schedule';
import { RecordForm } from '../records-screen';

interface Detail extends RecordRow { canEdit: boolean; departments: { code: string; name: string }[]; letters: LetterRow[] }

/** One record file: what it holds, where the paper is, and its destruction once past its term. */
export function RecordScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: r, reload } = useData<Detail>(`/api/office/records/${id}`);
  const [open, setOpen] = useState<'edit' | 'destroy' | null>(null);
  if (!r) return <><PageHeader title="Hồ sơ lưu trữ" /><Skeleton className="h-96" /></>;
  const live = r.state !== 'DESTROYED' && r.state !== 'DESTROYING';
  const toggle = async () => {
    try { await api(`/api/office/records/${id}/close`, { method: 'POST' }); toast.success(r.closedOn ? 'Đã mở lại hồ sơ' : 'Đã đóng hồ sơ'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const remove = async () => {
    if (!(await confirm(`Xoá hồ sơ ${r.code} khỏi danh mục?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/office/records/${id}`, { method: 'DELETE' }); toast.success('Đã xoá'); router.push('/ho-so-luu-tru'); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<LetterRow>[] = [
    { id: 'dir', header: 'Chiều', value: (l) => (l.direction === 'IN' ? 'Đến' : 'Đi') },
    { id: 'no', header: 'Số', kind: 'code', value: (l) => (l.direction === 'IN' ? `${regNo(l)}${l.number ? ` · ${l.number}` : ''}` : l.number) },
    { id: 'on', header: 'Ngày', kind: 'date', value: (l) => vnDate(l.issuedOn) },
    { id: 'kind', header: 'Loại', value: (l) => KIND[l.kind] },
    { id: 'cp', header: 'Nơi gửi, nhận', value: (l) => l.counterpart },
    { id: 'sj', header: 'Trích yếu', value: (l) => l.subject },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (l) => <Badge tone={statusOf(l).tone}>{statusOf(l).label}</Badge> },
  ];
  return (
    <>
      <PageHeader
        title={`${r.code} · ${r.title}`}
        description={`${r.projectCode ? `Dự án ${r.projectCode}` : r.departments.find((d) => d.code === r.department)?.name ?? r.department} · lưu ${keepLabel(r).toLowerCase()}${r.place ? ` · ${r.place}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={RECORD_STATE[r.state].tone}>{RECORD_STATE[r.state].label}</Badge>
            {r.canEdit && live && <Button size="sm" onClick={() => setOpen('edit')}><Pencil />Sửa</Button>}
            {r.canEdit && live && <Button size="sm" onClick={toggle}>{r.closedOn ? <><LockOpen />Mở lại</> : <><Lock />Đóng hồ sơ</>}</Button>}
            {r.canEdit && r.state === 'OPEN' && r.letters.length === 0 && <Button size="sm" onClick={remove}><Trash2 />Xoá</Button>}
            {r.canEdit && r.state === 'EXPIRED' && <Button size="sm" variant="primary" onClick={() => setOpen('destroy')}><Flame />Trình huỷ</Button>}
          </div>
        }
      />
      <div className="flex flex-col gap-4">
        {(r.destroyCouncil || r.destroyedOn) && (
          <div className="rounded-lg border border-border bg-card p-4 text-sm">
            <div><span className="text-muted">Hội đồng huỷ:</span> {r.destroyCouncil}</div>
            {r.destroyedOn && <div><span className="text-muted">Đã huỷ ngày</span> {vnDate(r.destroyedOn)}</div>}
            {r.destroyRequestId && <Link className="text-primary underline" href={`/phe-duyet/${r.destroyRequestId}`}>Xem các bước duyệt</Link>}
          </div>
        )}
        <section>
          <h3 className="mb-2 text-sm font-semibold text-navy">Văn bản trong hồ sơ ({r.letters.length})</h3>
          {/* read only: the letters filed in this record; each letter's own steps and rights live on its page */}
          <DataTable columns={cols} rows={r.letters} paging="local" rowKey={(l) => l.id} onRowClick={(l) => router.push(`/van-thu/${l.id}`)} emptyText="Chưa có văn bản; lưu văn bản vào hồ sơ từ trang của văn bản" />
        </section>
        <section className="rounded-lg border border-border bg-card p-4">
          <h3 className="mb-2 text-sm font-semibold text-navy">Tài liệu khác, biên bản huỷ</h3>
          <Attachments ownerType="record" ownerId={id} canEdit={r.canEdit && r.state !== 'DESTROYED'} />
        </section>
      </div>
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'edit' && <RecordForm year={r.year} departments={r.departments} record={r} onDone={() => { setOpen(null); reload(); }} />}
        {open === 'destroy' && <Destroy id={id} onDone={() => { setOpen(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function Destroy({ id, onDone }: { id: string; onDone: () => void }) {
  const [council, setCouncil] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/records/${id}/destroy`, { method: 'POST', body: { council } }); toast.success('Đã trình Giám đốc duyệt huỷ'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Trình huỷ hồ sơ hết hạn" footer={<Button variant="primary" disabled={busy || council.trim().length < 2} onClick={save}>Trình duyệt</Button>}>
      <Field label="Thành phần hội đồng huỷ" htmlFor="cc"><Textarea id="cc" rows={3} value={council} onChange={(e) => setCouncil(e.target.value)} /></Field>
    </DialogContent>
  );
}
