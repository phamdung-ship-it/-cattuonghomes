'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Field, FilePicker, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { Check, CircleCheck, FileUp, ListChecks, Paperclip, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import type { MapBlock } from '../ban-do/map-screen';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'done' | 'review' | 'waiting' | 'overdue' | 'todo';
interface Step {
  id: string; code: string | null; sourceCode: string | null; name: string; doer: string | null; papers: string | null; template: string | null; days: number | null;
  after: (string | null)[]; startsOn: string | null; endsOn: string | null; doneOn: string | null; doneNote: string | null; files: number; note: string | null;
  review: boolean; status: Status; waitingOn: string | null;
}
interface Contact { id: string; grp: string; organization: string; name: string; title: string; phone: string | null; email: string | null }
interface Steps { block?: { code: string; name: string; group: string }; canEdit: boolean; contacts: Contact[]; steps: Step[] }
interface SheetReport { sheet: string; blocks: string[]; steps: number; renumbered: string[]; relinked: string[]; error?: string }
interface ImportReport { sheets: SheetReport[]; ignored: string[]; steps: number; applied: boolean }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  done: { label: 'Xong', tone: 'success' }, review: { label: 'Cần rà lại', tone: 'warning' }, waiting: { label: 'Chờ bước trước', tone: 'neutral' },
  overdue: { label: 'Quá hạn', tone: 'danger' }, todo: { label: 'Cần làm', tone: 'info' },
};
const statusLabel = (s: Step) => (s.status === 'waiting' && s.waitingOn ? `Chờ bước ${s.waitingOn}` : STATUS[s.status].label);
const range = (a: string | null, b: string | null) => (!a ? '—' : a === b ? vnDate(a) : `${vnDate(a)} – ${vnDate(b)}`);

const REPORT_COLUMNS: Column<SheetReport>[] = [
  { id: 'sheet', header: 'Trang', value: (r) => r.sheet },
  { id: 'blocks', header: 'Khối', kind: 'code', value: (r) => r.blocks.join(', ') },
  { id: 'steps', header: 'Số bước', kind: 'number', value: (r) => r.steps },
  {
    id: 'check', header: 'Cần xem',
    cell: (r) => (
      <span className="flex flex-col text-sm text-muted">
        {r.error && <span className="text-danger">{r.error}</span>}
        {r.renumbered.length > 0 && <span>Đổi mã vì trùng: {r.renumbered.join(', ')}</span>}
        {r.relinked.length > 0 && <span>Bước trước không hợp lệ, nối vào bước liền trước: {r.relinked.join(', ')}</span>}
        {!r.error && !r.renumbered.length && !r.relinked.length && '–'}
      </span>
    ),
  },
];

type ContractStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
interface Consult { id: string; number: string | null; name: string; contractor: string; value: string; paid: string; remaining: string | null; status: ContractStatus; issues: string[] }
// Same labels and tones as «Sổ hợp đồng».
const CONTRACT: Record<ContractStatus, { label: string; tone: Tone }> = { DRAFT: { label: 'Dự kiến ký', tone: 'neutral' }, ACTIVE: { label: 'Hiệu lực', tone: 'success' }, SUSPENDED: { label: 'Dừng, chờ thanh lý', tone: 'danger' }, CLOSED: { label: 'Đã thanh lý', tone: 'info' } };
const CONSULT_COLUMNS: Column<Consult>[] = [
  { id: 'name', header: 'Hợp đồng', value: (c) => c.name },
  { id: 'contractor', header: 'Đơn vị tư vấn', value: (c) => c.contractor },
  { id: 'value', header: 'Giá trị', kind: 'money', value: (c) => Number(c.value) },
  { id: 'remaining', header: 'Còn phải trả', kind: 'money', value: (c) => (c.remaining === null ? null : Number(c.remaining)) },
  { id: 'status', header: 'Tình trạng', kind: 'status', cell: (c) => <span className="flex flex-wrap gap-1"><Badge tone={CONTRACT[c.status].tone}>{CONTRACT[c.status].label}</Badge>{c.issues.length > 0 && <Badge tone="danger" title={c.issues.join('\n')}>Cần đối chiếu</Badge>}</span> },
];

const COLUMNS: Column<Step>[] = [
  { id: 'code', header: 'Mã', kind: 'code', value: (s) => s.code ?? '—' },
  { id: 'name', header: 'Bước', value: (s) => s.name },
  { id: 'doer', header: 'Đơn vị', value: (s) => s.doer ?? '—' },
  { id: 'days', header: 'Số ngày', kind: 'number', value: (s) => s.days ?? 0 },
  { id: 'after', header: 'Bước trước', kind: 'code', value: (s) => s.after.join(', ') || '–' },
  { id: 'plan', header: 'Kế hoạch', kind: 'date', value: (s) => range(s.startsOn, s.endsOn) },
  { id: 'template', header: 'Tệp mẫu', cell: (s) => (s.template ? <Badge tone="info" title={s.template}>Có mẫu</Badge> : '–') },
  { id: 'output', header: 'Tệp đã thực hiện', cell: (s) => (s.files ? <Badge tone="success">{s.files} tệp</Badge> : s.doneNote ? <span className="text-sm">{s.doneNote}</span> : '–') },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge tone={STATUS[s.status].tone}>{statusLabel(s)}</Badge> },
];

/** BD-03: one block's steps in Concept order, with the evidence that closes each; BD-04 loads them from the customer's file. */
export function StepsScreen({ canContracts }: { canContracts: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const map = useData<{ blocks: MapBlock[] }>(project.code ? `/api/concept/${project.code}/map` : null);
  const blocks = map.data?.blocks;
  const [open, setOpen] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const block = params.get('block') ?? blocks?.find((b) => b.total)?.code ?? 'A01';

  const { data, loading, reload } = useData<Steps>(project.code ? `/api/concept/${project.code}/steps?block=${block}` : null);
  const consult = useData<{ items: Consult[] }>(canContracts && project.code ? `/api/contracts?project=${project.code}&kind=CONSULTING&size=100` : null);
  const load = () => { map.reload(); reload(); };
  const pick = (code: string) => {
    const next = new URLSearchParams(params);
    next.set('block', code);
    router.replace(`${pathname}?${next}`);
  };
  const steps = data?.steps ?? [];
  const current = steps.find((s) => s.id === open);
  const send = (run: () => Promise<unknown>, ok: string) => run().then(() => { toast.success(ok); load(); }, (e: Error) => toast.error(e.message));
  const columns: Column<Step>[] = [...COLUMNS, {
    id: 'act', header: '', kind: 'actions', cell: (s) => (data?.canEdit && s.status !== 'done' && project.code ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Đính tệp" icon={<Paperclip />} onClick={() => setOpen(s.id)} />
        <RowAction label="Hoàn thành" icon={<CircleCheck />} blocked={s.files ? undefined : 'Chưa có tệp đã thực hiện'}
          onClick={() => send(() => api(`/api/tasks/${s.id}/done`, { method: 'POST', body: { on: new Date().toLocaleDateString('sv-SE') } }), 'Đã ghi bước hoàn thành')} />
        {s.review && <RowAction label="Đã rà, giữ nguyên" icon={<Check />} onClick={() => send(() => api(`/api/concept/${project.code}/steps/${s.id}/reviewed`, { method: 'POST' }), 'Đã xác nhận bước')} />}
      </span>
    ) : null),
  }];

  return (
    <>
      <PageHeader
        title="Quy trình theo bước"
        description={data?.block ? `${data.block.group} · ${data.block.code} ${data.block.name}` : undefined}
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <div className="w-full sm:w-80"><Select value={block} options={(blocks ?? []).map((b) => ({ value: b.code, hint: b.code, label: `${b.name}${b.total ? ` (${b.done}/${b.total})` : ''}` }))} onChange={pick} /></div>
            {data?.canEdit && <Button onClick={() => setImporting(true)}><FileUp />Nhập từ tệp Concept</Button>}
          </div>
        }
      />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Bước" value={String(steps.length)} icon={ListChecks} tone="info" />
            <StatCard label="Đã xong" value={String(steps.filter((s) => s.status === 'done').length)} icon={CircleCheck} tone="success" />
            <StatCard label="Cần rà lại" value={String(steps.filter((s) => s.status === 'review').length)} icon={TriangleAlert} tone={steps.some((s) => s.status === 'review') ? 'warning' : 'success'} />
            <StatCard label="Quá hạn" value={String(steps.filter((s) => s.status === 'overdue').length)} icon={TriangleAlert} tone={steps.some((s) => s.status === 'overdue') ? 'danger' : 'success'} />
          </div>
          {/* short list: the steps of one block, at most a few dozen */}
          <DataTable columns={columns} rows={steps} loading={loading} rowKey={(s) => s.id} onRowClick={(s) => setOpen(s.id)} emptyText="Khối này chưa có bước" emptyAction={data.canEdit && <Button variant="primary" size="sm" onClick={() => setImporting(true)}><FileUp />Nạp tệp Concept</Button>} />
          {consult.data && (
            <Card className="mt-5">
              <CardHeader title="Hợp đồng tư vấn giai đoạn chuẩn bị" actions={<Link href={`/so-hop-dong?project=${project.code}`} className="text-sm text-primary hover:underline">Mở sổ hợp đồng</Link>} />
              <CardContent>
                {/* short list: the consultancy contracts of one project, a handful */}
                {/* read only: a row opens the contract in «Sổ hợp đồng», where it is acted on */}
                <DataTable columns={CONSULT_COLUMNS} rows={consult.data.items} rowKey={(c) => c.id} onRowClick={(c) => router.push(`/so-hop-dong?contract=${c.id}`)} emptyText="Dự án chưa có hợp đồng tư vấn" />
              </CardContent>
            </Card>
          )}
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && data && project.code && <StepPanel key={current.id} project={project.code} step={current} contacts={data.contacts} canEdit={data.canEdit} onDone={load} onClose={() => { setOpen(null); load(); }} />}
      </Sheet>
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && project.code && <ImportPanel project={project.code} loaded={(blocks ?? []).some((b) => b.total)} onDone={() => { setImporting(false); load(); }} />}
      </Sheet>
    </>
  );
}

function StepPanel({ project, step, contacts, canEdit, onDone, onClose }: { project: string; step: Step; contacts: Contact[]; canEdit: boolean; onDone: () => void; onClose: () => void }) {
  const [on, setOn] = useState(new Date().toLocaleDateString('sv-SE'));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const closed = step.status === 'done';

  async function send(run: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await run();
      toast.success(ok);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const facts: [string, string][] = [
    ['Đơn vị thực hiện', step.doer ?? '—'],
    ['Số ngày', String(step.days ?? '—')],
    ['Bước trước', step.after.join(', ') || '–'],
    ['Kế hoạch', range(step.startsOn, step.endsOn)],
    ...(step.sourceCode ? [['Mã trong tệp Concept', step.sourceCode] as [string, string]] : []),
    ...(step.template ? [['Tệp mẫu', step.template] as [string, string]] : []),
    ...(step.papers ? [['Hồ sơ kèm theo', step.papers] as [string, string]] : []),
    ...(step.doneOn ? [['Ngày thực tế', vnDate(step.doneOn)] as [string, string]] : []),
    ...(step.doneNote ? [['Kết quả', step.doneNote] as [string, string]] : []),
    ...(step.note ? [['Ghi chú tình trạng', step.note] as [string, string]] : []),
  ];
  return (
    <SheetContent title={`${step.code ?? ''} · ${step.name}`} description={statusLabel(step)} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line text-foreground">{v}</dd></div>)}
        </dl>
        {contacts.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Đầu mối liên hệ</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {contacts.map((c) => <li key={c.id}><span className="font-medium">{c.name}</span>{c.title && ` · ${c.title}`} · {c.organization}{c.phone && <span className="tabular-nums text-muted"> · {c.phone}</span>}</li>)}
            </ul>
          </section>
        )}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Tệp đã thực hiện</h3>
          <Attachments ownerType="task" ownerId={step.id} canEdit={canEdit && !closed} onChange={onDone} />
        </section>
        {canEdit && !closed && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              <Field label="Ngày thực tế" htmlFor="on"><DatePicker id="on" value={on} onChange={setOn} /></Field>
              <Field label="Số văn bản, kết quả" htmlFor="note"><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {step.review && <Button disabled={busy} onClick={() => send(() => api(`/api/concept/${project}/steps/${step.id}/reviewed`, { method: 'POST' }), 'Đã xác nhận bước')}><Check />Đã rà, giữ nguyên</Button>}
              <Button variant="primary" disabled={busy || !on || !step.files} onClick={() => send(() => api(`/api/tasks/${step.id}/done`, { method: 'POST', body: { note: note.trim() || undefined, on } }), 'Đã ghi bước hoàn thành')}><CircleCheck />Hoàn thành</Button>
            </div>
          </section>
        )}
      </div>
    </SheetContent>
  );
}

function ImportPanel({ project, loaded, onDone }: { project: string; loaded: boolean; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(apply: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const r = await api<ImportReport & { review?: number }>(`/api/concept/${project}/import${apply ? `?apply=1${loaded ? '&replace=1' : ''}` : ''}`, { method: 'POST', body: form });
      if (apply) {
        toast.success(`Đã nạp ${r.steps} bước, ${r.review ?? 0} bước cần rà lại`);
        onDone();
      } else setReport(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetContent title="Nhập từ tệp Concept" description="Giai đoạn A – Chuẩn bị đầu tư" size="lg">
      <div className="flex flex-col gap-4">
        <Field label="Tệp Concept của dự án (.xlsx)" htmlFor="concept">
          <FilePicker id="concept" accept=".xlsx" file={file} onChange={(f) => { setFile(f); setReport(null); }} />
        </Field>
        {report && (
          <>
            {/* short list: one row per process sheet of the workbook */}
            <DataTable columns={REPORT_COLUMNS} rows={report.sheets} rowKey={(r) => r.sheet} />
            {report.ignored.length > 0 && <p className="text-sm text-muted">Không phải trang quy trình: {report.ignored.join(', ')}</p>}
          </>
        )}
        <div className="flex justify-end gap-2">
          {!report ? <Button variant="primary" disabled={!file || busy} onClick={() => run(false)}>Đọc tệp</Button>
            : <Button variant={loaded ? 'danger' : 'primary'} disabled={busy || !report.steps} onClick={() => run(true)}>{loaded ? `Thay toàn bộ giai đoạn A (${report.steps} bước)` : `Nạp ${report.steps} bước`}</Button>}
        </div>
      </div>
    </SheetContent>
  );
}
