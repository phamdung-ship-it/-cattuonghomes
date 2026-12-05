'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, Field, Input, RowAction, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Check, Pencil, Plus, ShieldCheck, ShieldX, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';

interface Check { id: string; title: string; basis: string; documentRef: string; note: string; confirmedAt: string | null; confirmedBy: string | null; required: boolean }
interface Data { eligible: boolean; canConfirm: boolean; canEdit: boolean; checks: Check[] }

/** SL-02: the legal conditions to sell, each confirmed by Pháp chế against a named paper; until all are, no HĐMB is signed. A tab of «Thông báo mở bán». */
export function LaunchChecks({ project }: { project: string }) {
  const { data, reload } = useData<Data>(project ? `/api/sale/launch/${project}` : null);
  const [editing, setEditing] = useState<Check | 'new' | null>(null);
  const [confirming, setConfirming] = useState<Check | null>(null);
  const call = async (path: string, method = 'POST') => {
    try { await api(path, { method }); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Check>[] = [
    { id: 't', header: 'Điều kiện', cell: (c) => <div><div className="font-medium text-navy">{c.title}</div><div className="text-xs text-muted">{c.basis}</div></div> },
    { id: 'd', header: 'Văn bản căn cứ', optional: true, cell: (c) => (c.documentRef || c.note) && <div>{c.documentRef}{c.note && <div className="text-xs text-muted">{c.note}</div>}</div> },
    { id: 's', header: 'Xác nhận', cell: (c) => (c.confirmedAt ? <span className="text-sm">{c.confirmedBy} · {new Date(c.confirmedAt).toLocaleDateString('vi-VN')}</span> : <Badge tone="warning">Chưa xác nhận</Badge>) },
    { id: 'a', header: '', kind: 'actions', cell: (c) => (
      <>
        {data?.canConfirm && !c.confirmedAt && <RowAction label="Xác nhận" icon={<Check />} onClick={() => setConfirming(c)} />}
        {data?.canConfirm && c.confirmedAt && <RowAction label="Bỏ xác nhận" icon={<Undo2 />} onClick={async () => (await confirm('Bỏ xác nhận dòng này? Dự án sẽ không ký được hợp đồng mua bán.')) && call(`/api/sale/launch-checks/${c.id}/unconfirm`)} />}
        {data?.canEdit && !c.confirmedAt && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(c)} />}
        {data?.canEdit && !c.confirmedAt && !c.required && <RowAction label="Xoá" icon={<Trash2 />} onClick={async () => (await confirm('Xoá dòng điều kiện này?', { danger: true, confirmLabel: 'Xoá' })) && call(`/api/sale/launch-checks/${c.id}`, 'DELETE')} />}
      </>
    ) },
  ];
  return (
    <>
      {!data ? <Skeleton className="h-80" /> : (
        <>
          <div className={`mb-4 flex items-center gap-3 rounded-lg border p-4 ${data.eligible ? 'border-success bg-success-soft' : 'border-danger bg-danger-soft'}`}>
            {data.eligible ? <ShieldCheck className="size-6 text-success" /> : <ShieldX className="size-6 text-danger" />}
            <div className="flex-1 font-medium">{data.eligible ? 'Đủ điều kiện ký hợp đồng mua bán' : `Chưa đủ điều kiện: ${data.checks.filter((c) => !c.confirmedAt).length}/${data.checks.length} điều kiện chưa xác nhận. Chỉ được giữ chỗ, đặt cọc.`}</div>
            {data.canEdit && <Button size="sm" onClick={() => setEditing('new')}><Plus />Thêm điều kiện</Button>}
          </div>
          {/* short list: the fixed checklist a project passes before it opens for sale. */}
          <DataTable columns={cols} rows={data.checks} rowKey={(c) => c.id} />
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <CheckForm project={project} check={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
      <Dialog open={!!confirming} onOpenChange={(v) => !v && setConfirming(null)}>{confirming && <ConfirmForm check={confirming} onDone={() => { setConfirming(null); reload(); }} />}</Dialog>
    </>
  );
}

function CheckForm({ project, check, onDone }: { project: string; check: Check | null; onDone: () => void }) {
  const [title, setTitle] = useState(check?.title ?? '');
  const [basis, setBasis] = useState(check?.basis ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(check ? `/api/sale/launch-checks/${check.id}` : `/api/sale/launch/${project}`, { method: check ? 'PUT' : 'POST', body: { title, basis } }); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={check ? 'Sửa điều kiện' : 'Thêm điều kiện'} footer={<Button variant="primary" disabled={busy || title.trim().length < 3} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Điều kiện" htmlFor="t"><Textarea id="t" rows={2} value={title} disabled={check?.required} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Căn cứ pháp lý" htmlFor="b"><Input id="b" value={basis} onChange={(e) => setBasis(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function ConfirmForm({ check, onDone }: { check: Check; onDone: () => void }) {
  const [ref, setRef] = useState(check.documentRef);
  const [note, setNote] = useState(check.note);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/launch-checks/${check.id}/confirm`, { method: 'POST', body: { documentRef: ref, note } }); toast.success('Đã xác nhận'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Xác nhận điều kiện" description={check.title} footer={<Button variant="primary" disabled={busy || ref.trim().length < 2} onClick={save}>Xác nhận</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Văn bản căn cứ (số, ngày, cơ quan)" htmlFor="r"><Input id="r" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
