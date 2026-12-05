'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, MultiSelect, PageHeader, RowAction, Sheet, SheetContent, Skeleton, StatCard, toast, type Column, type Option, type Tone } from '@home/ui';
import { CheckCheck, Download, FileStack, Handshake, Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
interface Paper { lotCode: string; folder: string; name: string; documentId: string }
interface Handover { id: string; number: number; title: string; lotCodes: string[]; recipient: string; papers: Paper[]; status: Status; handedOn: string | null }
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'info' }, REJECTED: { label: 'Bị trả lại', tone: 'danger' },
};
const state = (h: Handover) => (h.handedOn ? { label: 'Đã bàn giao', tone: 'success' as Tone } : STATUS[h.status]);
const fail = (e: Error) => toast.error(e.message);

/** PL-07: roads, power and water handed to the local authority, the file drawn from the lots' as-built records. */
export function HandoversScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const lots = useLots(project.code);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [rows, setRows] = useState<Handover[]>();
  const [form, setForm] = useState<Handover | 'new' | null>(null);
  const openId = params.get('id');
  const load = useCallback(() => { if (project.code) api<Handover[]>(`/api/infra-handovers?project=${project.code}`).then(setRows, fail); }, [project.code]);
  useEffect(load, [load]);
  const setOpen = (id: string | null) => router.replace(`${pathname}?project=${project.code}${id ? `&id=${id}` : ''}`);
  const current = openId ? rows?.find((r) => r.id === openId) ?? null : null;
  const columns: Column<Handover>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (h) => String(h.number) },
    { id: 't', header: 'Hạng mục bàn giao', value: (h) => h.title },
    { id: 'lots', header: 'Gói', kind: 'code', value: (h) => h.lotCodes.join(', ') },
    { id: 'r', header: 'Bên nhận', value: (h) => h.recipient },
    { id: 'on', header: 'Ngày bàn giao', kind: 'date', value: (h) => (h.handedOn ? vnDate(h.handedOn) : null) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (h) => <Badge tone={state(h).tone}>{state(h).label}</Badge> },
    // Submit stays in the panel: it is blocked until every lot has as-built drawings, which only the panel loads.
    { id: 'act', header: '', kind: 'actions', cell: (h) => (canEdit && !h.handedOn ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {h.status === 'PENDING' && <RowAction label="Rút về" icon={<RotateCcw />} onClick={() => api(`/api/infra-handovers/${h.id}/withdraw`, { method: 'POST', body: {} }).then(() => { toast.success('Đã rút về'); load(); }, fail)} />}
        {(h.status === 'DRAFT' || h.status === 'REJECTED') && (
          <>
            <RowAction label="Sửa" icon={<Pencil />} onClick={() => setForm(h)} />
            <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá hồ sơ số ${h.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/infra-handovers/${h.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, fail); }} />
          </>
        )}
      </span>
    ) : null) },
  ];
  return (
    <>
      <PageHeader title="Bàn giao hạ tầng cho địa phương" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Hồ sơ bàn giao" value={String(rows.length)} icon={FileStack} tone="info" />
            <StatCard label="Chờ duyệt" value={String(rows.filter((r) => r.status === 'PENDING').length)} icon={Send} tone="warning" />
            <StatCard label="Đã bàn giao" value={String(rows.filter((r) => r.handedOn).length)} icon={Handshake} tone="success" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={rows} paging="local"
            rowKey={(h) => h.id}
            onRowClick={(h) => setOpen(h.id)}
            actions={(
              <div className="flex gap-2">
                <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Ban-giao-ha-tang', ['Số', 'Hạng mục', 'Gói', 'Bên nhận', 'Trạng thái', 'Ngày bàn giao'], rows.map((h) => [h.number, h.title, h.lotCodes.join(', '), h.recipient, state(h).label, h.handedOn ? vnDate(h.handedOn) : null]))}><Download />Xuất Excel</Button>
                {canEdit && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Lập hồ sơ bàn giao</Button>}
              </div>
            )}
            emptyText="Chưa có hồ sơ bàn giao hạ tầng"
            emptyAction={canEdit && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Lập hồ sơ bàn giao đầu tiên</Button>}
          />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && project.code && <Panel project={project.code} row={current} canEdit={canEdit} onEdit={() => setForm(current)} onChanged={load} onGone={() => { setOpen(null); load(); }} />}
      </Sheet>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && <HandoverForm project={project.code} row={form === 'new' ? null : form} lots={lots} onDone={() => { setForm(null); load(); }} />}
      </Dialog>
    </>
  );
}

function Panel({ project, row, canEdit, onEdit, onChanged, onGone }: { project: string; row: Handover; canEdit: boolean; onEdit: () => void; onChanged: () => void; onGone: () => void }) {
  const draft = row.status === 'DRAFT' || row.status === 'REJECTED';
  const [papers, setPapers] = useState<Paper[]>();
  const [handedOn, setHandedOn] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (draft) api<Paper[]>(`/api/infra-handovers/papers?project=${project}&lots=${row.lotCodes.join(',')}`).then(setPapers, () => setPapers([]));
    else setPapers(row.papers);
  }, [draft, project, row.lotCodes, row.papers]);
  const run = async (p: Promise<unknown>, ok: string, after = onChanged) => {
    setBusy(true);
    try { await p; toast.success(ok); after(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  const post = (path: string, body: object = {}) => api(`/api/infra-handovers/${row.id}/${path}`, { method: 'POST', body });
  const missing = draft && papers ? row.lotCodes.filter((l) => !papers.some((p) => p.lotCode === l && p.folder === 'Bản vẽ hoàn công')) : [];
  return (
    <SheetContent title={`Bàn giao số ${row.number}: ${row.title}`} description={`${row.recipient} · ${state(row).label}`} size="lg">
      <div className="flex flex-col gap-5">
        {missing.length > 0 && <p className="rounded-md border border-danger/40 p-3 text-sm text-danger">Gói {missing.join(', ')} chưa có bản vẽ hoàn công trong kho tài liệu.</p>}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Tài liệu trong hồ sơ</h3>
          {!papers ? <Skeleton className="h-24" /> : (
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[{ id: 'l', header: 'Gói', kind: 'code', value: (p: Paper) => p.lotCode }, { id: 'f', header: 'Thư mục', value: (p: Paper) => p.folder }, { id: 'n', header: 'Tệp', value: (p: Paper) => p.name }]}
              rows={papers}
              rowKey={(p) => p.documentId}
              emptyText="Chưa có tài liệu hoàn công của các gói này"
            />
          )}
        </section>
        {(row.status === 'APPROVED' || row.handedOn) && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Biên bản bàn giao đã ký</h3>
            <Attachments ownerType="infra-handover" ownerId={row.id} canEdit={canEdit && !row.handedOn} />
          </section>
        )}
        {canEdit && !row.handedOn && (
          <div className="flex flex-wrap items-end justify-end gap-2 border-t border-border pt-4">
            {draft && <Button disabled={busy} onClick={onEdit}><Pencil />Sửa</Button>}
            {draft && <Button variant="danger" disabled={busy} onClick={async () => { if (await confirm(`Xoá hồ sơ số ${row.number}?`, { danger: true, confirmLabel: 'Xoá' })) await run(api(`/api/infra-handovers/${row.id}`, { method: 'DELETE' }), 'Đã xoá', onGone); }}><Trash2 />Xoá</Button>}
            {draft && <Button variant="primary" disabled={busy || missing.length > 0} onClick={() => run(post('submit'), 'Đã trình duyệt')}><Send />Trình duyệt</Button>}
            {row.status === 'PENDING' && <Button disabled={busy} onClick={() => run(post('withdraw'), 'Đã rút về')}><RotateCcw />Rút về</Button>}
            {row.status === 'APPROVED' && (
              <>
                <div className="w-48"><DatePicker value={handedOn} onChange={setHandedOn} placeholder="Ngày bàn giao" /></div>
                <Button variant="primary" disabled={busy || !handedOn} onClick={() => run(post('handed', { handedOn }), 'Đã ghi bàn giao')}><CheckCheck />Đã bàn giao</Button>
              </>
            )}
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function HandoverForm({ project, row, lots, onDone }: { project: string; row: Handover | null; lots: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ title: row?.title ?? '', recipient: row?.recipient ?? '', lotCodes: row?.lotCodes ?? [] });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await (row ? api(`/api/infra-handovers/${row.id}`, { method: 'PATCH', body: f }) : api('/api/infra-handovers', { method: 'POST', body: { ...f, projectCode: project } }));
      toast.success('Đã lưu hồ sơ bàn giao');
      onDone();
    } catch (e) { fail(e as Error); } finally { setBusy(false); }
  }
  return (
    <DialogContent title={row ? `Sửa hồ sơ số ${row.number}` : 'Lập hồ sơ bàn giao hạ tầng'} size="md" footer={<Button variant="primary" disabled={busy || !f.title.trim() || !f.recipient.trim() || !f.lotCodes.length} onClick={save}>Lưu</Button>}>
      <Field label="Hạng mục bàn giao" htmlFor="title"><Input id="title" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Đường nội bộ, điện chiếu sáng…" /></Field>
      <Field label="Gói có hồ sơ hoàn công" htmlFor="lots"><MultiSelect id="lots" value={f.lotCodes} options={lots} onChange={(v) => setF({ ...f, lotCodes: v })} /></Field>
      <Field label="Bên nhận" htmlFor="recipient"><Input id="recipient" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} placeholder="UBND xã, công ty điện lực…" /></Field>
    </DialogContent>
  );
}
