'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, Dialog, DialogContent, Field, fold, Input, PageHeader, prompt, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { FileDown, FilePen, FileStack, ListPlus, Loader2, LockKeyhole, LockKeyholeOpen, Pencil, Printer, RefreshCw, Save, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { DOC_KINDS } from '@/lib/legal-plan';
import { useProject, vnDate } from '@/lib/schedule';

interface Draft {
  id: string; stepId: string | null; itemId: string | null; step: string | null; kind: string; number: string; issuer: string; unit: string; place: string; dateText: string; subject: string; authority: string;
  recipients: string[]; bases: string[]; body: string; receivers: string[]; signerTitle: string; status: 'DRAFT' | 'FINAL'; version: number; updatedAt: string; blanks: number; templateId: string | null;
}
interface Pending { id: string; name: string; docKind: string | null; step: { id: string; name: string; seq: string | null; planStart: string | null; planEnd: string | null } }
interface Data { drafts: Draft[]; pending: Pending[]; canEdit: boolean }

const kindName = (k: string) => DOC_KINDS.find((x) => x.value === k)?.label ?? k;
const STATUS = { DRAFT: { label: 'Nháp', tone: 'info' as const }, FINAL: { label: 'Đã chốt', tone: 'success' as const } };
const FILTERS = [{ value: 'DRAFT', label: 'Nháp' }, { value: 'FINAL', label: 'Đã chốt' }, { value: 'ALL', label: 'Tất cả' }];

/** SCR-T5-25 «Dự thảo văn bản»: what the steps in progress need drafted today, and the drafts with their blanks left. */
export function DraftsScreen() {
  const project = useProject();
  const base = project.code ? `/api/projects/${project.code}/legal-plan/drafts` : null;
  const { data, reload } = useData<Data>(base);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const openId = params.get('id');
  const open = (id: string | null) => { const n = new URLSearchParams(params); if (id) n.set('id', id); else n.delete('id'); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const [filter, setFilter] = useState('DRAFT');
  const [dialog, setDialog] = useState<'fill' | 'template' | null>(null);
  const [q, setQ] = useState('');
  const rows = useMemo(() => { const t = fold(q.trim()); return data?.drafts.filter((d) => (filter === 'ALL' || d.status === filter) && (!t || fold(`${d.subject} ${d.step ?? ''} ${d.number}`).includes(t))); }, [data, filter, q]);
  const compose = async (p: Pending) => { try { const r = await api<{ id: string }>(base!, { method: 'POST', body: { itemId: p.id } }); toast.success('Đã lập dự thảo'); reload(); open(r.id); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<Draft>[] = [
    { id: 'kind', header: 'Loại', value: (d) => kindName(d.kind) },
    { id: 'subject', header: 'Trích yếu', value: (d) => d.subject },
    { id: 'step', header: 'Bước', value: (d) => d.step },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (d) => <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge> },
    { id: 'blanks', header: 'Chỗ cần bổ sung', kind: 'number', cell: (d) => (d.blanks ? <Badge tone="warning">Còn {d.blanks} chỗ</Badge> : '—') },
    { id: 'updated', header: 'Cập nhật', kind: 'date', value: (d) => vnDate(d.updatedAt.slice(0, 10)) },
    { id: 'act', header: '', kind: 'actions', cell: (d) => <RowAction label={d.status === 'DRAFT' ? 'Mở dự thảo' : 'Xem văn bản'} icon={<Pencil />} onClick={() => open(d.id)} /> },
  ];
  return (
    <>
      <PageHeader title="Dự thảo văn bản" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={data?.canEdit && base && <>
        <Button size="sm" onClick={() => setDialog('fill')}><ListPlus />Thông tin điền mẫu</Button>
        <Button size="sm" variant="primary" onClick={() => setDialog('template')}><FileStack />Soạn từ mẫu</Button>
      </>} />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Văn bản cần soạn" description={`${data.pending.length} văn bản của các bước đang làm`} />
            <CardContent className="flex flex-col divide-y divide-border p-0">
              {data.pending.length ? data.pending.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1"><b className="block truncate text-sm text-navy">{p.name}</b><span className="block truncate text-xs text-muted">{p.step.seq ? `${p.step.seq}. ` : ''}{p.step.name} · {vnDate(p.step.planStart)} → {vnDate(p.step.planEnd)}</span></span>
                  {p.docKind && <Badge tone="neutral">{kindName(p.docKind)}</Badge>}
                  {data.canEdit && <Button size="sm" onClick={() => compose(p)}><FilePen />Soạn dự thảo</Button>}
                </div>
              )) : <p className="px-4 py-3 text-sm text-muted">Không có văn bản nào cần soạn.</p>}
            </CardContent>
          </Card>
          <DataTable columns={columns} rows={rows} rowKey={(d) => d.id} onRowClick={(d) => open(d.id)} paging="local" search={{ value: q, onChange: setQ, placeholder: 'Tìm trích yếu, bước, số hiệu…' }}
            filters={[{ id: 'status', label: 'Trạng thái', options: FILTERS, value: [filter], onChange: (v) => setFilter(v.at(-1) ?? 'ALL') }]} emptyText="Chưa có dự thảo nào" />
        </div>
      )}
      <Dialog open={!!dialog} onOpenChange={(v) => !v && setDialog(null)}>
        {dialog === 'fill' && base && <FillValues base={base} onDone={() => setDialog(null)} />}
        {dialog === 'template' && base && data && <FromTemplate base={base} pending={data.pending} onDone={(id) => { setDialog(null); reload(); open(id); }} />}
      </Dialog>
      <Sheet open={!!openId} onOpenChange={(v) => !v && open(null)}>
        {openId && base && data && <Editor key={openId} base={base} draft={data.drafts.find((d) => d.id === openId)} canEdit={data.canEdit} onChanged={reload} onClose={() => open(null)} />}
      </Sheet>
    </>
  );
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

interface FillValue { key: string; label: string; description: string; example: string; value: string; suggested: string }

/** «Thông tin điền mẫu»: the project's blanks every template reuses; empty ones take what the project record says. */
function FillValues({ base, onDone }: { base: string; onDone: () => void }) {
  const { data } = useData<FillValue[]>(`${base}/fill-values`);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const v = values ?? Object.fromEntries((data ?? []).map((f) => [f.key, f.value]));
  async function save() {
    setBusy(true);
    try {
      await api(`${base}/fill-values`, { method: 'PUT', body: { values: v } });
      toast.success('Đã lưu thông tin điền mẫu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Thông tin điền mẫu" size="lg" footer={<Button variant="primary" disabled={!data || busy} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Save />}Lưu</Button>}>
      {!data ? <Skeleton className="h-64" /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((f) => (
            <Field key={f.key} label={f.label} htmlFor={`fv-${f.key}`}>
              <Input id={`fv-${f.key}`} value={v[f.key] ?? ''} placeholder={f.suggested || f.example} onChange={(e) => setValues({ ...v, [f.key]: e.target.value })} />
            </Field>
          ))}
        </div>
      )}
    </DialogContent>
  );
}

/** «Soạn từ mẫu»: pick one of the library's templates, optionally for a paper a step still needs. */
function FromTemplate({ base, pending, onDone }: { base: string; pending: Pending[]; onDone: (id: string) => void }) {
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [itemId, setItemId] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async (q: string) => (await api<{ items: { id: string; code: string; name: string; kind: string }[] }>(`${base}/templates?usable=true&size=30&q=${encodeURIComponent(q)}`)).items.map((t) => ({ value: t.id, label: t.name, hint: t.code }));
  async function go() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>(base, { method: 'POST', body: { templateId, ...(itemId && { itemId }) } });
      toast.success('Đã lập dự thảo từ mẫu');
      onDone(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Soạn từ mẫu" footer={<Button variant="primary" disabled={!templateId || busy} onClick={go}>{busy ? <Loader2 className="animate-spin" /> : <FilePen />}Lập dự thảo</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Mẫu văn bản" htmlFor="tpl"><SearchSelect id="tpl" value={templateId} load={load} onChange={(v) => setTemplateId(v)} placeholder="Tìm mã, tên mẫu…" /></Field>
        <Field label="Cho hồ sơ của bước" htmlFor="item"><Select id="item" value={itemId} onChange={setItemId} placeholder="Không gắn bước" options={[{ value: '', label: 'Không gắn bước' }, ...pending.map((p) => ({ value: p.id, label: `${p.step.seq ? `${p.step.seq}. ` : ''}${p.step.name} · ${p.name}` }))]} /></Field>
      </div>
    </DialogContent>
  );
}

function Editor({ base, draft, canEdit, onChanged, onClose }: { base: string; draft: Draft | undefined; canEdit: boolean; onChanged: () => void; onClose: () => void }) {
  const [f, setF] = useState(() => (draft ? { ...draft, recipientsText: draft.recipients.join('\n'), basesText: draft.bases.join('\n'), receiversText: draft.receivers.join('\n') } : null));
  useEffect(() => { if (draft && !f) setF({ ...draft, recipientsText: draft.recipients.join('\n'), basesText: draft.bases.join('\n'), receiversText: draft.receivers.join('\n') }); }, [draft, f]);
  if (!f || !draft) return <SheetContent title="Dự thảo văn bản" size="xl"><Skeleton className="h-96" /></SheetContent>;
  const locked = draft.status === 'FINAL' || !canEdit;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x!, [k]: v }));
  const payload = { kind: f.kind, number: f.number, issuer: f.issuer, unit: f.unit, place: f.place, dateText: f.dateText, subject: f.subject, authority: f.authority, recipients: lines(f.recipientsText), bases: lines(f.basesText), body: f.body, receivers: lines(f.receiversText), signerTitle: f.signerTitle };
  const blanks = [f.subject, f.body, f.recipientsText, f.basesText, f.receiversText, f.number, f.dateText].join('\n').match(/\[[^\]\n]{1,200}\]/g)?.length ?? 0;
  const run = async (p: () => Promise<unknown>, ok: string, close?: boolean) => { try { await p(); toast.success(ok); onChanged(); if (close) onClose(); } catch (e) { toast.error((e as Error).message); } };
  const save = () => run(() => api(`${base}/${draft.id}`, { method: 'PATCH', body: payload }), 'Đã lưu dự thảo');
  const finalize = async () => {
    if (blanks && !(await confirm(`Văn bản còn ${blanks} chỗ cần bổ sung. Vẫn chốt?`, { confirmLabel: 'Chốt văn bản' }))) return;
    await run(async () => { await api(`${base}/${draft.id}`, { method: 'PATCH', body: payload }); await api(`${base}/${draft.id}/finalize`, { method: 'POST' }); }, 'Đã chốt văn bản');
  };
  const reopen = async () => { const r = await prompt('Lý do mở lại để sửa'); if (r) await run(() => api(`${base}/${draft.id}/reopen?reason=${encodeURIComponent(r)}`, { method: 'POST' }), 'Đã mở lại để sửa'); };
  const refill = async () => { if (await confirm('Điền lại từ mẫu? Nội dung đang sửa sẽ được thay bằng mẫu đã điền.', { confirmLabel: 'Tự điền lại' })) await run(() => api(`${base}/${draft.id}/refill`, { method: 'POST' }), 'Đã điền lại từ mẫu', true); };
  const remove = async () => { const r = await prompt('Lý do xoá dự thảo', { danger: true, confirmLabel: 'Xoá' }); if (r) await run(() => api(`${base}/${draft.id}?reason=${encodeURIComponent(r)}`, { method: 'DELETE' }), 'Đã xoá dự thảo', true); };
  const text = (k: 'number' | 'issuer' | 'unit' | 'place' | 'dateText' | 'authority' | 'signerTitle', label: string) => <Field label={label} htmlFor={`dr-${k}`}><Input id={`dr-${k}`} value={f[k]} disabled={locked} onChange={(e) => set(k, e.target.value)} /></Field>;
  return (
    <SheetContent size="xl" title={f.subject || 'Dự thảo văn bản'} description={[kindName(f.kind), draft.step, STATUS[draft.status].label, blanks ? `Còn ${blanks} chỗ cần bổ sung` : ''].filter(Boolean).join(' · ')}
      footer={<>
        {canEdit && draft.status === 'DRAFT' && <Button variant="ghost" onClick={remove}><Trash2 />Xoá nháp</Button>}
        {canEdit && draft.status === 'DRAFT' && draft.templateId && <Button variant="ghost" onClick={refill}><RefreshCw />Tự điền lại</Button>}
        <Button onClick={() => { window.location.href = `${base}/${draft.id}/docx`; }}><FileDown />Tải Word</Button>
        <Button onClick={() => window.print()}><Printer />In văn bản</Button>
        {canEdit && draft.status === 'FINAL' && <Button onClick={reopen}><LockKeyholeOpen />Mở lại để sửa</Button>}
        {!locked && <Button onClick={save}><Save />Lưu</Button>}
        {!locked && <Button variant="primary" onClick={finalize}><LockKeyhole />Chốt văn bản</Button>}
      </>}>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Loại văn bản" htmlFor="dr-kind"><Select id="dr-kind" value={f.kind} options={DOC_KINDS} onChange={(v) => !locked && set('kind', v)} /></Field>
            {text('number', 'Số, ký hiệu')}{text('issuer', 'Cơ quan chủ quản')}{text('unit', 'Cơ quan, đơn vị ban hành')}{text('place', 'Địa danh')}{text('dateText', 'Ngày tháng')}
          </div>
          <Field label="Trích yếu" htmlFor="dr-subject"><Textarea id="dr-subject" rows={2} value={f.subject} disabled={locked} onChange={(e) => set('subject', e.target.value)} /></Field>
          {text('authority', 'Thẩm quyền ban hành')}
          <Field label="Kính gửi (mỗi dòng một nơi)" htmlFor="dr-to"><Textarea id="dr-to" rows={3} value={f.recipientsText} disabled={locked} onChange={(e) => set('recipientsText', e.target.value)} /></Field>
          <Field label="Căn cứ (mỗi dòng một căn cứ)" htmlFor="dr-bases"><Textarea id="dr-bases" rows={3} value={f.basesText} disabled={locked} onChange={(e) => set('basesText', e.target.value)} /></Field>
          <Field label="Nội dung" htmlFor="dr-body"><Textarea id="dr-body" rows={12} value={f.body} disabled={locked} onChange={(e) => set('body', e.target.value)} /></Field>
          <Field label="Nơi nhận (mỗi dòng một nơi)" htmlFor="dr-cc"><Textarea id="dr-cc" rows={3} value={f.receiversText} disabled={locked} onChange={(e) => set('receiversText', e.target.value)} /></Field>
          {text('signerTitle', 'Chức vụ người ký')}
        </div>
        <Preview f={payload} />
      </div>
    </SheetContent>
  );
}

/** A4 page in the Decree 30/2020 layout: header block, number and date, abstract, recipients, body, receivers and signer. */
function Preview({ f }: { f: { issuer: string; unit: string; number: string; place: string; dateText: string; subject: string; kind: string; recipients: string[]; bases: string[]; body: string; receivers: string[]; signerTitle: string; authority: string } }) {
  return (
    <div className="rounded-md border border-border bg-card p-8 font-serif text-sm leading-relaxed text-foreground shadow-card print:border-0 print:shadow-none">
      <div className="grid grid-cols-2 gap-4 text-center">
        <div><div className="uppercase">{f.issuer || '[Cơ quan chủ quản]'}</div><div className="font-bold uppercase">{f.unit || '[Đơn vị ban hành]'}</div><div className="mt-1">Số: {f.number || '…'}</div></div>
        <div><div className="font-bold">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div className="font-bold">Độc lập - Tự do - Hạnh phúc</div><div className="mt-1 italic">{f.place || '…'}, {f.dateText || 'ngày … tháng … năm …'}</div></div>
      </div>
      <div className="mt-6 text-center">{f.kind !== 'CONG_VAN' && <div className="font-bold uppercase">{kindName(f.kind)}</div>}<div className={f.kind === 'CONG_VAN' ? 'italic' : 'font-bold'}>{f.kind === 'CONG_VAN' ? `V/v ${f.subject}` : f.subject}</div></div>
      {f.authority && <p className="mt-4 text-center font-bold uppercase">{f.authority}</p>}
      {f.bases.map((b, i) => <p key={i} className="mt-1 italic">{b}</p>)}
      {f.recipients.length > 0 && <div className="mt-4 text-center">Kính gửi: {f.recipients.length === 1 ? f.recipients[0] : <ul className="inline-block text-left">{f.recipients.map((r, i) => <li key={i}>- {r}</li>)}</ul>}</div>}
      <div className="mt-4 whitespace-pre-wrap text-justify">{f.body}</div>
      <div className="mt-8 grid grid-cols-2 gap-4">
        <div className="text-xs"><b className="italic">Nơi nhận:</b>{f.receivers.map((r, i) => <div key={i}>- {r}</div>)}</div>
        <div className="text-center font-bold uppercase whitespace-pre-line">{f.signerTitle}</div>
      </div>
    </div>
  );
}
