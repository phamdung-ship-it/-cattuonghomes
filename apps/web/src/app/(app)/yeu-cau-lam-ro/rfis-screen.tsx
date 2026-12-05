'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, type Column, type Option, type Tone } from '@home/ui';
import { AlarmClock, CheckCheck, Download, MessageCircleQuestion, MessageSquareReply, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { useContractors, useDrawingOptions } from '@/lib/design';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'OPEN' | 'ANSWERED' | 'CLOSED';
interface Rfi {
  id: string; projectCode: string; number: number; lotCode: string | null; drawingId: string | null; drawing: { code: string; revision: string } | null;
  question: string; askedBy: string; answerer: string; dueOn: string; overdue: boolean; answer: string; status: Status;
  createdById: string; createdBy: string; answeredBy: string | null; closedBy: string | null; updatedAt: string;
}
interface Similar { id: string; projectCode: string; number: number; question: string; answer: string }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang mở', tone: 'warning' }, ANSWERED: { label: 'Đã trả lời', tone: 'info' }, CLOSED: { label: 'Đã đóng', tone: 'success' },
};
type Filter = Status | 'overdue' | null;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase();

/** TK-03: requests for technical clarification, each answered within five working days. */
export function RfisScreen({ me, canAsk, canAnswer }: { me: string; canAsk: boolean; canAnswer: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lots = useLots(project.code);
  const drawings = useDrawingOptions(project.code);
  const consultants = useContractors(project.code, 'CONSULTING');
  const builders = useContractors(project.code, 'CONSTRUCTION');
  const [rows, setRows] = useState<Rfi[]>();
  const [filter, setFilter] = useState<Filter>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(params.get('rfi'));
  const [form, setForm] = useState<Rfi | 'new' | null>(null);
  const [asking, setAsking] = useState<{ row: Rfi; kind: 'answer' | 'reopen' } | null>(null);

  const load = useCallback(() => {
    if (project.code) api<Rfi[]>(`/api/rfis?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);

  const close = () => {
    setOpenId(null);
    if (params.get('rfi')) router.replace(`${pathname}?project=${project.code}`);
  };
  const done = () => { setForm(null); setAsking(null); close(); load(); };
  const post = (r: Rfi, path: string, ok: string, body: object = {}) => api(`/api/rfis/${r.id}/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); done(); }, (e: Error) => toast.error(e.message));
  const mine = (r: Rfi) => r.createdById === me || canAnswer;

  function actions(r: Rfi) {
    const out: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean }[] = [];
    if (r.status === 'OPEN' && canAnswer) out.push({ label: 'Trả lời', icon: <MessageSquareReply />, run: () => setAsking({ row: r, kind: 'answer' }) });
    if (r.status === 'ANSWERED' && canAnswer) out.push({ label: 'Đóng', icon: <CheckCheck />, run: async () => { if (await confirm(`Đóng yêu cầu số ${r.number}?`)) await post(r, 'close', 'Đã đóng yêu cầu'); } });
    if (r.status !== 'OPEN' && mine(r)) out.push({ label: r.status === 'ANSWERED' ? 'Hỏi lại' : 'Mở lại', icon: <RotateCcw />, run: () => setAsking({ row: r, kind: 'reopen' }) });
    if (r.status === 'OPEN' && mine(r)) out.push({ label: 'Sửa', icon: <Pencil />, run: () => setForm(r) });
    if (r.status === 'OPEN' && !r.answer && mine(r)) {
      out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá yêu cầu số ${r.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/rfis/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); done(); }, (e: Error) => toast.error(e.message)); } });
    }
    return out;
  }

  const shown = useMemo(() => (rows ?? []).filter((r) => (filter === 'overdue' ? r.overdue : !filter || r.status === filter) && (!q.trim() || fold(`${r.number} ${r.question} ${r.askedBy} ${r.answerer} ${r.lotCode ?? ''} ${r.drawing?.code ?? ''}`).includes(fold(q.trim())))), [rows, filter, q]);
  const closable = (rows ?? []).filter((r) => picked.has(r.id) && r.status === 'ANSWERED');
  async function closeMany() {
    if (!(await confirm(`Đóng ${closable.length} yêu cầu đã trả lời?`))) return;
    const failed: string[] = [];
    for (const r of closable) await api(`/api/rfis/${r.id}/close`, { method: 'POST', body: {} }).catch((e: Error) => failed.push(e.message));
    if (failed.length) toast.error(`${failed.length}/${closable.length} yêu cầu chưa đóng được: ${failed[0]}`);
    else toast.success(`Đã đóng ${closable.length} yêu cầu`);
    setPicked(new Set());
    load();
  }
  const pick = (f: Filter) => { setFilter((cur) => (cur === f ? null : f)); };
  const count = (f: (r: Rfi) => boolean) => String((rows ?? []).filter(f).length);

  const columns: Column<Rfi>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (r) => String(r.number) },
    { id: 'lot', header: 'Gói', filter: true, kind: 'code', value: (r) => r.lotCode },
    { id: 'drawing', header: 'Bản vẽ', kind: 'code', value: (r) => (r.drawing ? `${r.drawing.code} · ${r.drawing.revision}` : null) },
    { id: 'q', header: 'Nội dung cần làm rõ', value: (r) => r.question },
    { id: 'asked', header: 'Người hỏi', value: (r) => r.askedBy },
    { id: 'answerer', header: 'Đơn vị trả lời', filter: true, value: (r) => r.answerer },
    { id: 'due', header: 'Hạn trả lời', kind: 'status', cell: (r) => (r.overdue ? <Badge tone="danger">{vnDate(r.dueOn)}</Badge> : vnDate(r.dueOn)) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
    { id: 'at', header: 'Cập nhật', kind: 'datetime', value: (r) => r.updatedAt },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(r).map((a) => <RowAction key={a.label} label={a.label} icon={a.icon} onClick={a.run} danger={a.danger} />)}</span> },
  ];
  const current = openId ? rows?.find((r) => r.id === openId) ?? null : null;

  return (
    <>
      <PageHeader title="Yêu cầu làm rõ kỹ thuật" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Đang mở" value={count((r) => r.status === 'OPEN')} icon={MessageCircleQuestion} tone="warning" onClick={() => pick('OPEN')} active={filter === 'OPEN'} />
            <StatCard label="Quá hạn" value={count((r) => r.overdue)} icon={AlarmClock} tone="danger" onClick={() => pick('overdue')} active={filter === 'overdue'} />
            <StatCard label="Đã trả lời" value={count((r) => r.status === 'ANSWERED')} icon={MessageSquareReply} tone="info" onClick={() => pick('ANSWERED')} active={filter === 'ANSWERED'} />
            <StatCard label="Đã đóng" value={count((r) => r.status === 'CLOSED')} icon={CheckCheck} tone="success" onClick={() => pick('CLOSED')} active={filter === 'CLOSED'} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={shown}
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpenId(r.id)}
            search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm nội dung, người hỏi, bản vẽ…' }}
            paging="local"
            selection={canAnswer ? { selected: picked, onChange: setPicked } : undefined}
            actions={(
              <div className="flex gap-2">
                {closable.length > 0 && <Button size="sm" onClick={closeMany}><CheckCheck />Đóng {closable.length} yêu cầu</Button>}
                <Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Yeu-cau-lam-ro', ['Số', 'Gói', 'Bản vẽ', 'Nội dung', 'Người hỏi', 'Đơn vị trả lời', 'Hạn', 'Quá hạn', 'Trạng thái', 'Trả lời'], shown.map((r) => [r.number, r.lotCode, r.drawing ? `${r.drawing.code} · ${r.drawing.revision}` : null, r.question, r.askedBy, r.answerer, vnDate(r.dueOn), r.overdue ? 'Có' : null, STATUS[r.status].label, r.answer]))}><Download />Xuất Excel</Button>
                {canAsk && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Thêm yêu cầu</Button>}
              </div>
            )}
            emptyText="Chưa có yêu cầu làm rõ nào"
          />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && close()}>
        {current && <RfiPanel row={current} canFiles={current.createdById === me || canAnswer} actions={actions(current)} />}
      </Sheet>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && <RfiForm project={project.code} row={form === 'new' ? null : form} lots={lots} drawings={drawings} consultants={consultants} builders={builders} onDone={done} />}
      </Dialog>
      <Dialog open={!!asking} onOpenChange={(v) => !v && setAsking(null)}>
        {asking && (asking.kind === 'answer'
          ? <TextDialog title={`Trả lời yêu cầu số ${asking.row.number}`} label="Nội dung trả lời" onSend={(note) => post(asking.row, 'answer', 'Đã ghi trả lời', { note })} />
          : <TextDialog title={`Hỏi lại yêu cầu số ${asking.row.number}`} label="Cần làm rõ thêm" onSend={(note) => post(asking.row, 'reopen', 'Đã mở lại yêu cầu', { note })} />)}
      </Dialog>
    </>
  );
}

function RfiPanel({ row, canFiles, actions }: { row: Rfi; canFiles: boolean; actions: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean }[] }) {
  const [similar, setSimilar] = useState<Similar[]>();
  useEffect(() => {
    if (row.status === 'OPEN') api<Similar[]>(`/api/rfis/${row.id}/similar`).then(setSimilar, () => setSimilar([]));
  }, [row.id, row.status]);
  return (
    <SheetContent title={`Yêu cầu làm rõ số ${row.number}`} description={`${STATUS[row.status].label} · hạn ${vnDate(row.dueOn)}`} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {([['Gói', row.lotCode ?? '—'], ['Bản vẽ', row.drawing ? `${row.drawing.code} · ${row.drawing.revision}` : '—'], ['Người hỏi', row.askedBy], ['Đơn vị trả lời', row.answerer], ['Người lập', row.createdBy], ['Người ghi trả lời', row.answeredBy ?? '—'], ['Người đóng', row.closedBy ?? '—']] as const).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Nội dung cần làm rõ</h3>
          <p className="whitespace-pre-line text-sm">{row.question}</p>
        </section>
        {row.answer && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Trả lời</h3>
            <p className="whitespace-pre-line text-sm">{row.answer}</p>
          </section>
        )}
        {!!similar?.length && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Đã trả lời ở yêu cầu tương tự</h3>
            <ul className="flex flex-col gap-2">
              {similar.map((s) => (
                <li key={s.id} className="rounded-md border border-border p-2 text-sm">
                  <p className="text-muted">Số {s.number} · dự án {s.projectCode}: {s.question}</p>
                  <p className="mt-1 whitespace-pre-line">{s.answer}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Tệp đính kèm</h3>
          <Attachments ownerType="rfi" ownerId={row.id} canEdit={canFiles && row.status !== 'CLOSED'} />
        </section>
        {actions.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {actions.map((a) => <Button key={a.label} variant={a.danger ? 'danger' : a.label === 'Trả lời' || a.label === 'Đóng' ? 'primary' : 'secondary'} onClick={a.run}>{a.icon}{a.label}</Button>)}
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function RfiForm({ project, row, lots, drawings, consultants, builders, onDone }: { project: string; row: Rfi | null; lots: Option[]; drawings: Option[]; consultants: Option[]; builders: Option[]; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState({ lotCode: row?.lotCode ?? '', drawingId: row?.drawingId ?? '', question: row?.question ?? '', askedBy: row?.askedBy ?? '', answerer: row?.answerer ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const body = { ...f, lotCode: f.lotCode || null, drawingId: f.drawingId || null };
      await (row ? api(`/api/rfis/${row.id}`, { method: 'PATCH', body }) : api<{ id: string }>('/api/rfis', { method: 'POST', body: { ...body, projectCode: project } }).then((r) => uploadPending('rfi', r.id, files)));
      toast.success(row ? 'Đã lưu yêu cầu' : 'Đã gửi yêu cầu làm rõ');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={row ? `Sửa yêu cầu số ${row.number}` : 'Yêu cầu làm rõ kỹ thuật'} size="lg" footer={<Button variant="primary" disabled={busy || !f.question.trim() || !f.answerer.trim()} onClick={save}>{row ? 'Lưu' : 'Gửi'}</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chung toàn dự án" /></Field>
        <Field label="Bản vẽ liên quan" htmlFor="drawing"><Select id="drawing" value={f.drawingId || undefined} options={drawings} onChange={(v) => set('drawingId', v)} placeholder="Không gắn bản vẽ" /></Field>
      </div>
      <Field label="Nội dung cần làm rõ" htmlFor="question"><Textarea id="question" rows={4} autoFocus value={f.question} onChange={(e) => set('question', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Người hỏi" htmlFor="asked">
          {builders.length ? <Select id="asked" value={f.askedBy || undefined} options={builders} onChange={(v) => set('askedBy', v)} placeholder="Tôi" /> : <Input id="asked" value={f.askedBy} onChange={(e) => set('askedBy', e.target.value)} placeholder="Tôi" />}
        </Field>
        <Field label="Đơn vị trả lời" htmlFor="answerer">
          {consultants.length ? <Select id="answerer" value={f.answerer || undefined} options={consultants} onChange={(v) => set('answerer', v)} placeholder="Chọn đơn vị tư vấn" /> : <Input id="answerer" value={f.answerer} onChange={(e) => set('answerer', e.target.value)} />}
        </Field>
      </div>
      {!row && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </DialogContent>
  );
}

function TextDialog({ title, label, onSend }: { title: string; label: string; onSend: (note: string) => Promise<unknown> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent title={title} size="md" footer={<Button variant="primary" disabled={busy || !note.trim()} onClick={() => { setBusy(true); void onSend(note).finally(() => setBusy(false)); }}>Gửi</Button>}>
      <Field label={label} htmlFor="note"><Textarea id="note" rows={5} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}
