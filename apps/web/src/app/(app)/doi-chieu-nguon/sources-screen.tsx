'use client';

import { api, Badge, Button, confirm, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, Skeleton, StatCard, Textarea, toast } from '@home/ui';
import { CheckCircle2, GitCompare, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Value { id: string; value: string; source: string; effectiveOn: string | null; chosen: boolean; basis: string; chosenBy: string | null; chosenAt: string | null }
interface FieldRow { field: string; values: Value[]; chosen: Value | null; conflict: boolean }
const fail = (e: Error) => toast.error(e.message);

/** BD-08: where papers disagree on a master-data field, each value with its source until one is chosen with its basis. */
export function SourcesScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const [rows, setRows] = useState<FieldRow[]>();
  const [choosing, setChoosing] = useState<{ field: string; value: Value } | null>(null);
  const [adding, setAdding] = useState<string | true | null>(null);
  const load = useCallback(() => { if (project.code) api<FieldRow[]>(`/api/source-values?project=${project.code}`).then(setRows, fail); }, [project.code]);
  useEffect(load, [load]);
  const open = (rows ?? []).filter((r) => r.conflict).length;
  return (
    <>
      <PageHeader title="Đối chiếu nguồn dữ liệu" description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Thêm giá trị</Button>} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Trường đang khác nhau" value={String(open)} icon={GitCompare} tone={open ? 'danger' : 'neutral'} />
            <StatCard label="Đã chốt giá trị" value={String(rows.filter((r) => r.chosen).length)} icon={CheckCircle2} tone="success" />
          </div>
          {rows.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong px-4 py-10 text-center text-muted">
              <GitCompare className="size-6 text-faint" />
              <p>Chưa ghi giá trị nào. Khi hai tài liệu nêu khác nhau một số liệu (diện tích, số tầng…), ghi từng giá trị kèm nguồn rồi chọn giá trị đúng.</p>
              {canEdit && <Button variant="primary" size="sm" onClick={() => setAdding(true)}><Plus />Thêm giá trị</Button>}
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {rows.map((r) => (
              <section key={r.field} className="rounded-lg border border-border bg-card p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-navy">{r.field}</h3>
                  {r.conflict ? <Badge tone="danger">Chưa chốt</Badge> : r.chosen ? <Badge tone="success">Đã chốt</Badge> : null}
                </div>
                <ul className="flex flex-col gap-2">
                  {r.values.map((v) => (
                    <li key={v.id} className="flex items-start justify-between gap-3 rounded-md border border-border p-2 text-sm">
                      <div className="min-w-0">
                        <p className={v.chosen ? 'font-semibold' : ''}>{v.value}</p>
                        <p className="text-muted">{v.source}{v.effectiveOn ? ` · hiệu lực ${vnDate(v.effectiveOn)}` : ''}</p>
                        {v.chosen && <p className="mt-1 text-muted">Căn cứ: {v.basis} · {v.chosenBy}</p>}
                      </div>
                      {canEdit && !v.chosen && (
                        <div className="flex shrink-0 gap-1">
                          <Button size="sm" onClick={() => setChoosing({ field: r.field, value: v })}>Chọn</Button>
                          <Button size="icon" variant="ghost" aria-label="Xoá" onClick={async () => { if (await confirm(`Xoá giá trị «${v.value}»?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/source-values/${v.id}`, { method: 'DELETE' }).then(load, fail); }}><Trash2 /></Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {canEdit && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAdding(r.field)}><Plus />Thêm nguồn</Button>}
              </section>
            ))}
          </div>
        </>
      )}
      <Dialog open={!!choosing} onOpenChange={(v) => !v && setChoosing(null)}>
        {choosing && <ChooseDialog field={choosing.field} value={choosing.value} onDone={() => { setChoosing(null); load(); }} />}
      </Dialog>
      <Dialog open={!!adding} onOpenChange={(v) => !v && setAdding(null)}>
        {adding && project.code && <AddDialog project={project.code} field={adding === true ? '' : adding} onDone={() => { setAdding(null); load(); }} />}
      </Dialog>
    </>
  );
}

function ChooseDialog({ field, value, onDone }: { field: string; value: Value; onDone: () => void }) {
  const [basis, setBasis] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent title={`Chốt ${field.toLowerCase()}`} description={`${value.value} · ${value.source}`} size="md"
      footer={<Button variant="primary" disabled={busy || !basis.trim()} onClick={() => { setBusy(true); api(`/api/source-values/${value.id}/choose`, { method: 'POST', body: { basis } }).then(() => { toast.success('Đã chốt giá trị'); onDone(); }, fail).finally(() => setBusy(false)); }}>Chốt</Button>}>
      <Field label="Căn cứ" htmlFor="basis"><Textarea id="basis" rows={3} autoFocus value={basis} onChange={(e) => setBasis(e.target.value)} placeholder="Quyết định, văn bản hoặc biên bản xác nhận giá trị này" /></Field>
    </DialogContent>
  );
}

function AddDialog({ project, field: given, onDone }: { project: string; field: string; onDone: () => void }) {
  const [f, setF] = useState({ field: given, value: '', source: '', effectiveOn: '' });
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent title="Thêm giá trị từ một nguồn" size="md"
      footer={<Button variant="primary" disabled={busy || !f.field.trim() || !f.value.trim() || !f.source.trim()} onClick={() => { setBusy(true); api('/api/source-values', { method: 'POST', body: { ...f, projectCode: project, effectiveOn: f.effectiveOn || null } }).then(() => { toast.success('Đã thêm'); onDone(); }, fail).finally(() => setBusy(false)); }}>Thêm</Button>}>
      <Field label="Trường" htmlFor="field"><Input id="field" disabled={!!given} value={f.field} onChange={(e) => setF({ ...f, field: e.target.value })} placeholder="Tổng mức đầu tư, Chủ đầu tư…" /></Field>
      <Field label="Giá trị" htmlFor="value"><Input id="value" autoFocus={!!given} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
        <Field label="Nguồn" htmlFor="source"><Input id="source" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="Tên tài liệu" /></Field>
        <Field label="Ngày hiệu lực" htmlFor="on"><DatePicker id="on" value={f.effectiveOn} onChange={(v) => setF({ ...f, effectiveOn: v })} clearable /></Field>
      </div>
    </DialogContent>
  );
}
