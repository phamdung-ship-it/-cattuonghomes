'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, Input, PageHeader, RecordSheet, Select, Sheet, Skeleton, Textarea, toast, useData, withRowActions, type Column, type Page } from '@home/ui';
import { CheckCircle2, ClipboardList, Plus, Send, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CHECK_STATUS, PLAN_STATUS, QUARTER_OPTIONS } from '@/lib/control';
import { CheckForm } from '../kiem-tra-noi-bo/checks-screen';

interface Item { id: string; title: string; area: string; quarter: number; scope: string; riskId: string | null; risk: { id: string; title: string; likelihood: number | null; severity: number | null } | null; done: boolean; checks: { id: string; code: string; status: string }[] }
interface Plan { year: number; status: 'DRAFT' | 'SUBMITTED' | 'APPROVED'; approvedRef: string; approvedOn: string | null; note: string; exists: boolean; items: Item[]; canWork: boolean }

const thisYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4));

/** IC-03 «Kế hoạch kiểm soát»: the year's checks drawn from the risk register, approved by the group's Ban Kiểm soát. */
export function PlanScreen() {
  const [year, setYear] = useState(thisYear + (new Date().getMonth() === 11 ? 1 : 0));
  const { data: plan, reload } = useData<Plan>(`/api/control/plans/${year}`);
  const [open, setOpen] = useState<Item | 'new' | null>(null);
  const [approving, setApproving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [planning, setPlanning] = useState<Item | null>(null);
  const router = useRouter();
  const years = [thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: `Năm ${y}` }));
  const draft = plan?.status === 'DRAFT';
  const canWork = !!plan?.canWork;

  const act = async (path: string, done: string) => {
    try { await api(`/api/control/plans/${year}/${path}`, { method: 'POST' }); toast.success(done); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const saveNote = async () => {
    try { await api(`/api/control/plans/${year}`, { method: 'PUT', body: { note } }); toast.success('Đã lưu ghi chú'); setNote(null); reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const columns: Column<Item>[] = [
    { id: 'quarter', header: 'Quý', value: (i) => `Quý ${i.quarter}` },
    { id: 'title', header: 'Nội dung kiểm soát', cell: (i) => <div><div className="font-medium text-navy">{i.title}</div><div className="text-xs text-muted">{i.area}{i.scope ? ` · ${i.scope}` : ''}</div></div> },
    { id: 'risk', header: 'Rủi ro liên quan', optional: true, value: (i) => (i.risk ? `${i.risk.title}${i.risk.likelihood && i.risk.severity ? ` (${i.risk.likelihood * i.risk.severity} điểm)` : ''}` : null) },
    {
      id: 'checks', header: 'Cuộc kiểm tra', cell: (i) => (
        <div className="flex flex-col items-start gap-0.5" onClick={(e) => e.stopPropagation()}>
          {i.checks.map((c) => <Link key={c.id} className="text-link" href={`/kiem-tra-noi-bo/${c.id}`}>{c.code} · {CHECK_STATUS[c.status]}</Link>)}
          {canWork ? <Button size="sm" variant="ghost" onClick={() => setPlanning(i)}><ClipboardList />Lập kế hoạch kiểm tra</Button> : !i.checks.length && '—'}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Kế hoạch kiểm soát"
        actions={<div className="flex flex-wrap gap-2">
          <Select value={String(year)} options={years} onChange={(v) => setYear(Number(v))} />
          {canWork && draft && <Button size="sm" onClick={() => setOpen('new')}><Plus />Thêm nội dung</Button>}
          {canWork && draft && <Button variant="primary" size="sm" onClick={() => act('submit', 'Đã trình Ban Kiểm soát Tập đoàn')}><Send />Trình Ban Kiểm soát</Button>}
          {canWork && plan?.status === 'SUBMITTED' && <Button variant="primary" size="sm" onClick={() => setApproving(true)}><CheckCircle2 />Ghi quyết định phê duyệt</Button>}
          {canWork && plan && !draft && <Button size="sm" onClick={() => act('return', 'Đã trả lại soạn thảo')}><Undo2 />Trả lại soạn thảo</Button>}
        </div>}
      />
      {!plan ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4">
          <Card>
            <CardHeader title={`Kế hoạch năm ${plan.year}`} actions={<Badge>{PLAN_STATUS[plan.status]}</Badge>} />
            <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
              <div><div className="text-xs text-muted">Nội dung</div>{plan.items.length} nội dung, {plan.items.filter((i) => i.done).length} đã kết luận</div>
              <div><div className="text-xs text-muted">Quyết định phê duyệt</div>{plan.approvedRef ? `${plan.approvedRef} · ${formatDate(plan.approvedOn)}` : '—'}</div>
              <div className="sm:col-span-3">
                <div className="text-xs text-muted">Ghi chú</div>
                {note === null ? (
                  <div className="flex items-start gap-2"><p className="whitespace-pre-line">{plan.note || '—'}</p>{canWork && draft && <Button size="sm" onClick={() => setNote(plan.note)}>Sửa</Button>}</div>
                ) : (
                  <div className="grid gap-2"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /><div className="flex gap-2"><Button size="sm" onClick={() => setNote(null)}>Huỷ</Button><Button size="sm" variant="primary" onClick={saveNote}>Lưu</Button></div></div>
                )}
              </div>
            </CardContent>
          </Card>
          {/* short list: one year's plan holds a few dozen items at most. */}
          <DataTable
            columns={canWork && draft ? withRowActions(columns, true, { onEdit: setOpen, onDelete: (i) => api(`/api/control/control-items/${i.id}`, { method: 'DELETE' }), deleteQuestion: (i) => `Xoá «${i.title}»?`, onDeleted: reload }) : columns}
            rows={plan.items}
            rowKey={(i) => i.id}
            onRowClick={canWork && draft ? setOpen : undefined}
            emptyText="Kế hoạch chưa có nội dung"
          />
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ItemForm year={year} item={open === 'new' ? null : open} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
      <Sheet open={!!planning} onOpenChange={(v) => !v && setPlanning(null)}>
        {planning && <CheckForm check={null} itemId={planning.id} onDone={(id) => { setPlanning(null); if (id) router.push(`/kiem-tra-noi-bo/${id}`); }} />}
      </Sheet>
      <Dialog open={approving} onOpenChange={setApproving}>
        <DialogContent title="Quyết định phê duyệt của Ban Kiểm soát">
          <ApproveForm year={year} onDone={() => { setApproving(false); reload(); }} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function ItemForm({ year, item, onDone }: { year: number; item: Item | null; onDone: () => void }) {
  const { data: risks } = useData<Page<{ id: string; title: string; score: number | null }>>('/api/control/risks?status=OPEN&size=100');
  const [f, setF] = useState({ title: item?.title ?? '', area: item?.area ?? '', quarter: String(item?.quarter ?? 1), riskId: item?.riskId ?? '', scope: item?.scope ?? '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const body = { ...f, quarter: Number(f.quarter), riskId: f.riskId || null };
  return (
    <RecordSheet
      title={item ? 'Sửa nội dung kiểm soát' : 'Thêm nội dung kiểm soát'}
      canSave={f.title.trim().length >= 2 && !!f.area.trim()}
      onSave={() => (item ? api(`/api/control/control-items/${item.id}`, { method: 'PATCH', body }) : api(`/api/control/plans/${year}/items`, { method: 'POST', body }))}
      saved="Đã lưu nội dung kiểm soát"
      onDelete={item ? () => api(`/api/control/control-items/${item.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={item ? `Xoá «${item.title}»?` : undefined}
      onDone={onDone}
    >
      <Field label="Nội dung kiểm soát" htmlFor="it"><Input id="it" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lĩnh vực" htmlFor="ia"><Input id="ia" value={f.area} onChange={(e) => set({ area: e.target.value })} /></Field>
        <Field label="Quý" htmlFor="iq"><Select id="iq" value={f.quarter} options={QUARTER_OPTIONS} onChange={(v) => set({ quarter: v })} /></Field>
      </div>
      <Field label="Rủi ro liên quan" htmlFor="ir"><Select id="ir" value={f.riskId} options={[{ value: '', label: 'Không gắn rủi ro' }, ...(risks?.items ?? []).map((r) => ({ value: r.id, label: r.score ? `${r.title} (${r.score} điểm)` : r.title }))]} onChange={(v) => set({ riskId: v })} /></Field>
      <Field label="Phạm vi" htmlFor="is"><Textarea id="is" rows={3} value={f.scope} onChange={(e) => set({ scope: e.target.value })} /></Field>
    </RecordSheet>
  );
}

function ApproveForm({ year, onDone }: { year: number; onDone: () => void }) {
  const [ref, setRef] = useState('');
  const [on, setOn] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/control/plans/${year}/approve`, { method: 'POST', body: { approvedRef: ref, approvedOn: on } }); toast.success('Đã ghi kế hoạch được phê duyệt'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3">
      <Field label="Số quyết định" htmlFor="ar"><Input id="ar" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      <Field label="Ngày quyết định" htmlFor="ao"><DatePicker id="ao" value={on} onChange={setOn} /></Field>
      <div className="flex justify-end"><Button variant="primary" loading={busy} disabled={!ref.trim() || !on} onClick={save}>Lưu</Button></div>
    </div>
  );
}
