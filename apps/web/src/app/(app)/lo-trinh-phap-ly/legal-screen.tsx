'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, EMPTY, Field, Input, PageHeader, RowAction, Select, Sheet, SheetClose, SheetContent, Skeleton, StatCard, toast, useData, type Column } from '@home/ui';
import { AlertTriangle, CheckCircle2, Clock, Flag, MessageSquareReply, Send, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { daysLabel, readyCount, STEP_STATUS, type Filing, type LegalLine, type Procedure, type Roadmap } from '@/lib/legal';
import { useProject, vnDate } from '@/lib/schedule';

const COLUMNS: Column<LegalLine>[] = [
  { id: 'wbs', header: 'STT', kind: 'code', value: (l) => l.wbs },
  {
    id: 'name', header: 'Thủ tục', cell: (l) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-navy" title={l.name}>{l.name}</span>
        <span className="truncate text-sm text-muted">{l.procedure?.authority ?? 'Chưa gắn thủ tục'}</span>
      </span>
    ),
  },
  { id: 'statutory', header: 'Thời hạn luật định', value: (l) => (l.procedure ? daysLabel(l.procedure) : null) },
  { id: 'promised', header: 'Kế hoạch xong', kind: 'date', value: (l) => l.promised },
  { id: 'papers', header: 'Hồ sơ', value: (l) => (l.procedure?.documents.length ? `${readyCount(l)}/${l.procedure.documents.length}` : null) },
  { id: 'filed', header: 'Lần nộp', value: (l) => { const f = l.filings.at(-1); return f ? `Lần ${f.round} · ${vnDate(f.filedOn)}` : null; }, cell: (l) => { const f = l.filings.at(-1); return f ? <span className="whitespace-nowrap tabular-nums">Lần {f.round} · {vnDate(f.filedOn)}</span> : EMPTY; } },
  { id: 'due', header: 'Hạn trả lời', kind: 'date', value: (l) => (l.filings.at(-1)?.status === 'WAITING' ? l.filings.at(-1)!.dueOn : null) },
  { id: 'status', header: 'Tình trạng', kind: 'status', cell: (l) => <Badge tone={STEP_STATUS[l.status].tone}>{STEP_STATUS[l.status].label}</Badge> },
];

/** PM-02 / QT-DA-02: each legal step of the project with its papers, filings and the authority's time to answer. */
export function LegalScreen({ canEdit, bare = false }: { canEdit: boolean; bare?: boolean }) {
  const project = useProject();
  const { data, reload: load } = useData<Roadmap>(project.code ? `/api/legal/${project.code}` : null);
  const [library, setLibrary] = useState<Procedure[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void api<{ items: Procedure[] }>('/api/legal-procedures?active=true&size=200').then((r) => setLibrary(r.items), () => undefined); }, []);
  const s = data?.summary;
  const line = data?.lines.find((l) => l.taskId === open);
  // Filing and answering need a date and a receipt or result number, so the row's step opens the step panel.
  const columns: Column<LegalLine>[] = [...COLUMNS, {
    id: 'act', header: '', kind: 'actions', cell: (l) => {
      if (!canEdit || l.status === 'done') return null;
      const waiting = l.filings.at(-1)?.status === 'WAITING';
      return <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={waiting ? 'Ghi trả lời của cơ quan' : 'Nộp hồ sơ'} icon={waiting ? <MessageSquareReply /> : <Send />} onClick={() => setOpen(l.taskId)} /></span>;
    },
  }];

  return (
    <>
      {!bare && (
        <PageHeader
          title="Lộ trình pháp lý"
          description={project.current?.name}
        />
      )}
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Bước đã xong" value={`${s!.done}/${s!.steps}`} icon={CheckCircle2} tone="success" />
            <StatCard label="Mốc đúng hạn" value={s!.onTimeRate === null ? EMPTY : `${s!.onTimeRate}%`} icon={Flag} tone={s!.onTimeRate !== null && s!.onTimeRate < 100 ? 'warning' : 'violet'} />
            <StatCard label="Đang chờ cơ quan" value={String(s!.waiting)} hint={`${s!.returned} lần bị trả hồ sơ`} icon={Clock} tone={s!.returned ? 'warning' : 'info'} />
            <StatCard label="Quá hạn cần xử lý" value={String(s!.overdue)} icon={AlertTriangle} tone={s!.overdue ? 'danger' : 'success'} />
          </div>
          {/* short list: one row per legal step of the master plan, about ten per project */}
          <DataTable columns={columns} rows={data.lines} rowKey={(l) => l.taskId} onRowClick={(l) => setOpen(l.taskId)} emptyText="Kế hoạch tổng thể chưa có bước pháp lý nào" />
        </>
      )}
      <Sheet open={!!line} onOpenChange={(v) => !v && setOpen(null)}>
        {line && data && <StepPanel line={line} library={library} today={data.today} canEdit={canEdit} onChanged={load} />}
      </Sheet>
    </>
  );
}

function StepPanel({ line, library, today, canEdit, onChanged }: { line: LegalLine; library: Procedure[]; today: string; canEdit: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await write();
      toast.success(done);
      onChanged();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const patch = (body: object, done: string) => run(() => api(`/api/legal/steps/${line.taskId}`, { method: 'PATCH', body }), done);
  const p = line.procedure;
  const latest = line.filings.at(-1);
  const canFile = canEdit && latest?.status !== 'WAITING' && line.status !== 'done';
  const options = [{ value: '', label: 'Chưa gắn thủ tục' }, ...library.map((x) => ({ value: x.code, label: x.name }))];

  return (
    <SheetContent title={`${line.wbs} · ${line.name}`} description={line.ownerTitle ?? undefined} size="lg" footer={<SheetClose asChild><Button>Đóng</Button></SheetClose>}>
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2 rounded-md bg-surface px-4 py-3 text-sm text-text-2">
          {canEdit ? (
            <Field label="Thủ tục" htmlFor="procedure"><Select id="procedure" value={p?.code ?? ''} options={options} onChange={(v) => patch({ procedureCode: v || null }, 'Đã gắn thủ tục')} /></Field>
          ) : <span className="font-medium text-navy">{p?.name ?? 'Chưa gắn thủ tục'}</span>}
          {p && <span>{p.authority} · {daysLabel(p)}{p.basis && ` · ${p.basis}`}</span>}
          <span>Kế hoạch xong {vnDate(line.promised)}{line.actualFinish && ` · xong thực tế ${vnDate(line.actualFinish)}`}</span>
        </section>

        {p && p.documents.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-navy">Hồ sơ cần nộp · {readyCount(line)}/{p.documents.length} đã đủ</h3>
            {p.documents.map((d) => (
              <Checkbox key={d} checked={line.ready.includes(d)} disabled={!canEdit || busy} onChange={(v) => patch({ ready: v ? [...line.ready, d] : line.ready.filter((x) => x !== d) }, v ? 'Đã đánh dấu đủ' : 'Đã bỏ đánh dấu')}>{d}</Checkbox>
            ))}
            <div className="mt-1 border-t border-border pt-2">
              <Checkbox checked={!!line.checked} disabled={!canEdit || busy} onChange={(v) => patch({ checked: v }, v ? 'Đã ghi nhận rà soát' : 'Đã bỏ rà soát')}>
                Pháp chế đã rà soát{line.checked && ` · ${line.checked.by ?? ''} ${vnDate(line.checked.at.slice(0, 10))}`}
              </Checkbox>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-navy">Các lần nộp</h3>
          {line.filings.length === 0 && <p className="text-sm text-muted">Chưa nộp lần nào.</p>}
          {line.filings.map((f) => <FilingRow key={f.id} f={f} last={f === latest} today={today} canEdit={canEdit} busy={busy} run={run} />)}
          {canFile && <NewFiling taskId={line.taskId} today={today} busy={busy} run={run} />}
        </section>
      </div>
    </SheetContent>
  );
}

type Run = (write: () => Promise<unknown>, done: string) => Promise<boolean>;

const FILING_STATUS: Record<Filing['status'], { label: string; tone: 'info' | 'warning' | 'success' }> = {
  WAITING: { label: 'Chờ trả lời', tone: 'info' },
  RETURNED: { label: 'Yêu cầu bổ sung', tone: 'warning' },
  DONE: { label: 'Có kết quả', tone: 'success' },
};

function FilingRow({ f, last, today, canEdit, busy, run }: { f: Filing; last: boolean; today: string; canEdit: boolean; busy: boolean; run: Run }) {
  const [answering, setAnswering] = useState<'RETURNED' | 'DONE' | null>(null);
  const [on, setOn] = useState(today);
  const [text, setText] = useState('');
  const late = f.status === 'WAITING' && f.dueOn && today > f.dueOn;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold text-navy">Lần {f.round}</span>
        <span className="text-text-2">Nộp {vnDate(f.filedOn)}{f.receiptNo && ` · ${f.receiptNo}`}</span>
        {f.dueOn && <span className={late ? 'font-medium text-danger' : 'text-text-2'}>Hạn trả lời {vnDate(f.dueOn)}</span>}
        <Badge tone={late ? 'danger' : FILING_STATUS[f.status].tone}>{late ? 'Quá hạn' : FILING_STATUS[f.status].label}</Badge>
      </div>
      {f.answeredOn && <p className="text-sm text-text-2">{vnDate(f.answeredOn)} · {f.answer ?? (f.status === 'DONE' ? 'Có kết quả' : '')}</p>}
      {last && f.status === 'WAITING' && canEdit && !answering && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setAnswering('RETURNED')}>Cơ quan yêu cầu bổ sung</Button>
          <Button size="sm" variant="primary" onClick={() => setAnswering('DONE')}><CheckCircle2 />Có kết quả</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/legal/filings/${f.id}`, { method: 'DELETE' }), 'Đã bỏ lần nộp')}><Undo2 />Bỏ lần nộp</Button>
        </div>
      )}
      {answering && (
        <div className="grid gap-2 sm:grid-cols-[11rem_1fr_auto] sm:items-end">
          <Field label="Ngày" htmlFor={`on-${f.id}`}><DatePicker id={`on-${f.id}`} value={on} onChange={setOn} /></Field>
          <Field label={answering === 'DONE' ? 'Số văn bản kết quả' : 'Nội dung yêu cầu bổ sung'} htmlFor={`text-${f.id}`}>
            <Input id={`text-${f.id}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={answering === 'DONE' ? 'VD: 123/QĐ-UBND' : undefined} />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setAnswering(null)}>Huỷ</Button>
            <Button size="sm" variant="primary" loading={busy} disabled={!on || (answering === 'RETURNED' && !text.trim())}
              onClick={async () => { if (await run(() => api(`/api/legal/filings/${f.id}`, { method: 'PATCH', body: { status: answering, answeredOn: on, answer: text } }), answering === 'DONE' ? 'Đã ghi kết quả, bước này hoàn thành' : 'Đã ghi yêu cầu bổ sung')) setAnswering(null); }}>Lưu</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function NewFiling({ taskId, today, busy, run }: { taskId: string; today: string; busy: boolean; run: Run }) {
  const [on, setOn] = useState(today);
  const [receipt, setReceipt] = useState('');
  return (
    <div className="grid gap-2 rounded-md border border-dashed border-border px-3 py-3 sm:grid-cols-[11rem_1fr_auto] sm:items-end">
      <Field label="Ngày nộp" htmlFor="filedOn"><DatePicker id="filedOn" value={on} onChange={setOn} /></Field>
      <Field label="Số biên nhận" htmlFor="receipt"><Input id="receipt" value={receipt} onChange={(e) => setReceipt(e.target.value)} /></Field>
      <Button variant="primary" loading={busy} disabled={!on} onClick={() => run(() => api(`/api/legal/steps/${taskId}/filings`, { method: 'POST', body: { filedOn: on, receiptNo: receipt } }), 'Đã ghi lần nộp')}><Send />Nộp hồ sơ</Button>
    </div>
  );
}
