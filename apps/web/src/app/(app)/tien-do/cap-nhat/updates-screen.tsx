'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, fold, PageHeader, prompt, RowAction, Select, StatCard, Textarea, toast, useData, type Column } from '@home/ui';
import { Check, CircleCheck, ExternalLink, FilePen, Hourglass, PencilLine, Plus, Send, Target, Undo2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { isoWeekLabel, UPDATE_KIND, UPDATE_STATUS } from '@/lib/milestones';
import { useProject, vnDate } from '@/lib/schedule';

interface Row { id: string; code: string; kind: string; week: string | null; dataOn: string; status: string; lines: number; by: string | null; mine: boolean; appliedAt: string | null; createdAt: string }
interface Data { today: string; week: string; cards: { mineDue: number; staleForecast: number }; items: Row[]; canCreate: boolean; canApprove: boolean }

/** Weekly batches are sent by Thursday and checked by Friday of their week; an ad-hoc batch has no fixed step deadline. */
function stepDue(r: Row): string | null {
  if (r.kind !== 'WEEKLY' || !['DRAFT', 'RETURNED', 'PENDING'].includes(r.status)) return null;
  const d = new Date(`${r.dataOn}T00:00:00Z`);
  const iso = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - iso + (r.status === 'PENDING' ? 4 : 3));
  return d.toISOString().slice(0, 10);
}

/** SCR-T1-06 «Cập nhật tiến độ»: batches of milestone changes, entered weekly or ad hoc, checked by the GDDA before they apply. */
export function UpdatesScreen() {
  const project = useProject();
  const router = useRouter();
  const params = useSearchParams();
  const base = project.code ? `/api/projects/${project.code}/milestone-updates` : null;
  const { data, reload } = useData<Data>(base);
  const picked = params.get('moc');
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (picked && data?.canCreate) setCreating(true); }, [picked, data?.canCreate]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const [mine, setMine] = useState(false);
  const [week, setWeek] = useState<string[]>([]);
  const [by, setBy] = useState<string[]>([]);
  const rows = useMemo(() => { const t = fold(q.trim()); return data?.items.filter((r) => (!t || fold(`${r.code} ${r.by ?? ''}`).includes(t)) && (!kind.length || kind.includes(r.kind)) && (!status.length || status.includes(r.status)) && (!mine || r.mine)
    && (!week.length || week.includes(r.week ?? '')) && (!by.length || by.includes(r.by ?? ''))); }, [data, q, kind, status, mine, week, by]);
  const n = (...st: string[]) => data?.items.filter((r) => st.includes(r.status)).length ?? 0;
  const same = (st: string[]) => status.length === st.length && st.every((x) => status.includes(x));
  const only = (...st: string[]) => setStatus(same(st) ? [] : st);
  const open = (r: Row, edit = false) => router.push(`/tien-do/cap-nhat/${r.id}?project=${project.code}${edit ? '&nhap=1' : ''}`);
  const act = async (r: Row, path: string, ok: string, body?: object) => { try { await api(`${base}/${r.id}/${path}`, { method: 'POST', body }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const editable = (r: Row) => r.mine && (r.status === 'DRAFT' || r.status === 'RETURNED');
  const checkable = (r: Row) => !!data?.canApprove && !r.mine && r.status === 'PENDING';
  // The batch the user should carry on with: their own draft or returned one, newest first.
  const resume = data?.items.find(editable);
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã lần', kind: 'code', value: (r) => r.code },
    { id: 'kind', header: 'Loại', value: (r) => UPDATE_KIND[r.kind] ?? r.kind },
    { id: 'week', header: 'Kỳ', value: (r) => (r.week ? isoWeekLabel(r.week) : null) },
    { id: 'data', header: 'Ngày số liệu', kind: 'date', value: (r) => vnDate(r.dataOn) },
    { id: 'lines', header: 'Số dòng', kind: 'number', value: (r) => r.lines },
    { id: 'by', header: 'Người nhập', value: (r) => r.by },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={UPDATE_STATUS[r.status]!.tone}>{UPDATE_STATUS[r.status]!.label}</Badge> },
    { id: 'due', header: 'Hạn bước', kind: 'date', optional: true, value: (r) => { const due = stepDue(r); return due ? vnDate(due) : null; } },
    { id: 'applied', header: 'Thời điểm áp dụng', kind: 'date', optional: true, value: (r) => (r.appliedAt ? vnDate(r.appliedAt.slice(0, 10)) : null) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end gap-1">
        {editable(r) && <RowAction label="Nhập dòng mốc" icon={<PencilLine />} onClick={() => open(r, true)} />}
        {editable(r) && r.lines > 0 && <RowAction label="Gửi kiểm tra" icon={<Send />} onClick={() => act(r, 'submit', 'Đã gửi kiểm tra')} />}
        {checkable(r) && <RowAction label="Kiểm tra đạt và áp dụng" icon={<Check />} onClick={() => act(r, 'approve', 'Đã kiểm tra đạt và áp dụng', {})} />}
        {checkable(r) && <RowAction label="Trả lại" icon={<Undo2 />} onClick={async () => { const note = await prompt('Lý do trả lại'); if (note) await act(r, 'return', 'Đã trả lại', { note }); }} />}
        <RowAction label="Mở lần cập nhật" icon={<ExternalLink />} onClick={() => open(r)} />
      </span>
    ) },
  ];
  const pending = data?.items.filter(checkable) ?? [];
  return (
    <>
      <PageHeader title="Cập nhật tiến độ" description={data ? `${isoWeekLabel(data.week)} · gửi trước Thứ Năm 17:00 · Giám đốc dự án kiểm tra trước khi áp dụng vào mốc` : undefined}
        actions={data && (resume
          ? <Button variant="primary" onClick={() => open(resume, true)}><PencilLine />Tiếp tục nhập {resume.code}</Button>
          : pending.length
            ? <Button variant="primary" onClick={() => open(pending[0]!)}><Check />Kiểm tra {pending.length} lần chờ</Button>
            : data.canCreate && <Button variant="primary" onClick={() => setCreating(true)}><Plus />Tạo lần cập nhật</Button>)} />
      <ScreenTabs />
      {data && <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Mốc của tôi cần cập nhật" value={String(data.cards.mineDue)} hint={`${data.cards.staleForecast} mốc có ngày dự báo quá 5 ngày làm việc chưa cập nhật`} icon={Target} tone={data.cards.mineDue ? 'warning' : 'success'} onClick={data.canCreate && !resume ? () => setCreating(true) : resume ? () => open(resume, true) : undefined} />
        <StatCard label="Bước 1 · Nháp, trả lại" value={String(n('DRAFT', 'RETURNED'))} hint="Người lập nhập dòng mốc rồi gửi kiểm tra" icon={FilePen} tone={n('RETURNED') ? 'danger' : 'neutral'} active={same(['DRAFT', 'RETURNED'])} onClick={() => only('DRAFT', 'RETURNED')} />
        <StatCard label="Bước 2 · Chờ kiểm tra" value={String(n('PENDING'))} hint="Giám đốc dự án kiểm tra đạt hoặc trả lại" icon={Hourglass} tone="info" active={same(['PENDING'])} onClick={() => only('PENDING')} />
        <StatCard label="Bước 3 · Đã duyệt" value={String(n('APPROVED'))} hint="Đã áp dụng vào mốc" icon={CircleCheck} tone="success" active={same(['APPROVED'])} onClick={() => only('APPROVED')} />
      </div>}
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => open(r, editable(r))} paging="local" search={{ value: q, onChange: setQ, placeholder: 'Tìm mã lần, người nhập…' }}
        filters={[
          { id: 'kind', label: 'Loại', options: Object.entries(UPDATE_KIND).map(([value, label]) => ({ value, label })), value: kind, onChange: setKind },
          { id: 'week', label: 'Kỳ', options: [...new Set(data?.items.map((r) => r.week).filter(Boolean))].map((w) => ({ value: w!, label: isoWeekLabel(w!) })), value: week, onChange: setWeek },
          { id: 'status', label: 'Trạng thái', options: Object.entries(UPDATE_STATUS).map(([value, s]) => ({ value, label: s.label })), value: status, onChange: setStatus },
          { id: 'by', label: 'Người nhập', options: [...new Set(data?.items.map((r) => r.by).filter(Boolean))].map((b) => ({ value: b!, label: b! })), value: by, onChange: setBy },
        ]}
        actions={<>
          <Checkbox checked={mine} onChange={setMine}>Của tôi</Checkbox>
          {resume && data?.canCreate && <Button size="sm" onClick={() => setCreating(true)}><Plus />Tạo lần cập nhật khác</Button>}
        </>}
        emptyText="Chưa có lần cập nhật nào"
        emptyAction={data?.canCreate && <Button variant="primary" onClick={() => setCreating(true)}><Plus />Tạo lần cập nhật</Button>} />
      {base && data && <CreateDialog open={creating} base={base} today={data.today} picked={picked} onClose={() => setCreating(false)} onDone={(id) => router.push(`/tien-do/cap-nhat/${id}?project=${project.code}&nhap=1`)} />}
    </>
  );
}

function CreateDialog({ open, base, today, picked, onClose, onDone }: { open: boolean; base: string; today: string; picked: string | null; onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ kind: 'WEEKLY', dataOn: today, prefill: picked ? 'NONE' : 'MINE', note: '' });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ id: string }>(base, { method: 'POST', body: f });
      if (picked) await api(`${base}/${r.id}/lines`, { method: 'PUT', body: { lines: picked.split(',').map((milestoneId) => ({ milestoneId, unchanged: true })) } });
      toast.success('Đã tạo lần cập nhật');
      onDone(r.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      {open && (
        <DialogContent title="Tạo lần cập nhật" footer={<Button variant="primary" disabled={busy || !f.dataOn} onClick={send}>Tạo</Button>}>
          <div className="grid gap-3">
            <Field label="Loại" htmlFor="u-kind"><Select id="u-kind" value={f.kind} options={Object.entries(UPDATE_KIND).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, kind: v }))} /></Field>
            <Field label="Ngày số liệu" htmlFor="u-on"><DatePicker id="u-on" value={f.dataOn} onChange={(v) => setF((x) => ({ ...x, dataOn: v }))} /></Field>
            {!picked && <Field label="Điền sẵn dòng mốc" htmlFor="u-pre"><Select id="u-pre" value={f.prefill} options={[{ value: 'MINE', label: 'Mốc đến kỳ của tôi' }, { value: 'ALL', label: 'Mọi mốc đến kỳ' }, { value: 'NONE', label: 'Không điền' }]} onChange={(v) => setF((x) => ({ ...x, prefill: v }))} /></Field>}
            {picked && <p className="text-sm text-text-2">{picked.split(',').length} mốc đã chọn sẽ vào lần cập nhật.</p>}
            <Field label="Ghi chú" htmlFor="u-note"><Textarea id="u-note" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
