'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, formatMoney, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, toast, type Column, type Option, type Tone } from '@home/ui';
import { FileCheck2, FilePen, Files, GitCompare, Plus, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';

type Status = 'DRAFT' | 'ISSUED' | 'CHANGE' | 'SUPERSEDED';
interface Drawing { id: string; code: string; name: string; discipline: string; revision: string; lotCode: string | null; status: Status; issuedOn: string | null; note: string; files: number }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  ISSUED: { label: 'Phát hành thi công', tone: 'success' }, DRAFT: { label: 'Chờ phát hành', tone: 'warning' },
  CHANGE: { label: 'Thay đổi đang duyệt', tone: 'info' }, SUPERSEDED: { label: 'Đã thay thế', tone: 'neutral' },
};
const DISCIPLINES: Option[] = ['Kiến trúc', 'Kết cấu', 'Điện', 'Nước', 'Phòng cháy', 'Hạ tầng', 'Cơ điện'].map((v) => ({ value: v, label: v }));
type View = 'current' | 'all';

/** TK-01 / mock-up «Bản vẽ, thay đổi»: sheets by revision; only those released for construction reach the site. */
export function DrawingsScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const lots = useLots(project.code);
  const [rows, setRows] = useState<Drawing[]>();
  const [view, setView] = useState<View>('current');
  const [open, setOpen] = useState<Drawing | 'new' | null>(null);
  const load = useCallback(() => {
    if (project.code) api<Drawing[]>(`/api/drawings?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  const shown = useMemo(() => (rows ?? []).filter((d) => view === 'all' || d.status !== 'SUPERSEDED'), [rows, view]);
  const current = open && open !== 'new' ? rows?.find((d) => d.id === open.id) ?? null : null;
  const [comparing, setComparing] = useState<Drawing | null>(null);
  const revisionsOf = (d: Drawing) => (rows ?? []).filter((x) => x.code === d.code);
  const columns: Column<Drawing>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (d) => d.code },
    { id: 'name', header: 'Tên', value: (d) => d.name },
    { id: 'discipline', header: 'Bộ môn', filter: true, value: (d) => d.discipline },
    { id: 'lot', header: 'Gói', filter: true, kind: 'code', value: (d) => d.lotCode },
    { id: 'rev', header: 'Phiên bản', kind: 'code', value: (d) => d.revision },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (d) => <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge> },
    { id: 'issued', header: 'Ngày phát hành', kind: 'date', value: (d) => (d.issuedOn ? vnDate(d.issuedOn) : null) },
    { id: 'act', header: '', kind: 'actions', cell: (d) => (revisionsOf(d).length > 1 ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="So sánh phiên bản" icon={<GitCompare />} onClick={() => setComparing(d)} /></span> : null) },
  ];
  const live = (rows ?? []).filter((d) => d.status !== 'SUPERSEDED');
  return (
    <>
      <PageHeader title="Bản vẽ, thay đổi thiết kế" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Bản vẽ hiện hành" value={String(live.length)} icon={Files} tone="info" />
            <StatCard label="Phát hành thi công" value={String(live.filter((d) => d.status === 'ISSUED').length)} icon={FileCheck2} tone="success" />
            <StatCard label="Chờ phát hành" value={String(live.filter((d) => d.status === 'DRAFT').length)} icon={Send} tone="warning" />
            <StatCard label="Thay đổi đang duyệt" value={String(live.filter((d) => d.status === 'CHANGE').length)} icon={FilePen} tone="violet" />
          </div>
          <Tabs tabs={[{ value: 'current', label: 'Hiện hành' }, { value: 'all', label: 'Cả bản đã thay thế' }]} value={view} onChange={(v) => { setView(v); }} />
          <div className="mt-4">
            <DataTable
              columns={columns}
              rows={shown}
              paging="local"
              rowKey={(d) => d.id}
              onRowClick={setOpen}
              actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm bản vẽ</Button>}
              emptyText="Chưa có bản vẽ nào"
            />
          </div>
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'new' && project.code && <DrawingForm project={project.code} lots={lots} onDone={() => { setOpen(null); load(); }} />}
        {current && <DrawingPanel row={current} canEdit={canEdit} onReload={load} onChange={() => { setOpen(null); load(); }} onCompare={revisionsOf(current).length > 1 ? () => { setOpen(null); setComparing(current); } : undefined} />}
      </Sheet>
      <Dialog open={!!comparing} onOpenChange={(v) => !v && setComparing(null)}>
        {comparing && <CompareDialog row={comparing} revisions={revisionsOf(comparing)} />}
      </Dialog>
    </>
  );
}

function DrawingForm({ project, lots, onDone }: { project: string; lots: Option[]; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState({ code: '', revision: 'A', name: '', discipline: '', lotCode: '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet
      title="Thêm bản vẽ"
      canSave={!!f.code.trim() && !!f.revision.trim() && !!f.name.trim() && !!f.discipline}
      onSave={() => api<{ id: string }>('/api/drawings', { method: 'POST', body: { ...f, projectCode: project, lotCode: f.lotCode || null } }).then((r) => uploadPending('drawing', r.id, files))}
      saved="Đã thêm bản vẽ; tải tệp lên rồi phát hành"
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Field label="Mã bản vẽ" htmlFor="code"><Input id="code" value={f.code} onChange={(e) => set('code', e.target.value)} placeholder="G01-KT-101" autoFocus /></Field>
        <Field label="Phiên bản" htmlFor="rev"><Input id="rev" value={f.revision} onChange={(e) => set('revision', e.target.value)} /></Field>
      </div>
      <Field label="Tên" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bộ môn" htmlFor="discipline"><Select id="discipline" value={f.discipline || undefined} options={DISCIPLINES} onChange={(v) => set('discipline', v)} placeholder="Chọn bộ môn" /></Field>
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chung toàn dự án" /></Field>
      </div>
      {<Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </RecordSheet>
  );
}

function DrawingPanel({ row, canEdit, onReload, onChange, onCompare }: { row: Drawing; canEdit: boolean; onReload: () => void; onChange: () => void; onCompare?: () => void }) {
  const [busy, setBusy] = useState(false);
  async function status(next: 'ISSUED' | 'CHANGE', ok: string) {
    setBusy(true);
    try {
      await api(`/api/drawings/${row.id}/status`, { method: 'POST', body: { status: next } });
      toast.success(ok);
      onChange();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const open = row.status !== 'SUPERSEDED';
  return (
    <SheetContent title={`${row.code} · bản ${row.revision}`} description={STATUS[row.status].label} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {([['Tên', row.name], ['Bộ môn', row.discipline], ['Gói', row.lotCode ?? 'Chung toàn dự án'], ['Ngày phát hành', row.issuedOn ? vnDate(row.issuedOn) : '—']] as const).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Tệp bản vẽ</h3>
          <Attachments ownerType="drawing" ownerId={row.id} canEdit={canEdit && row.status === 'DRAFT'} onChange={onReload} />
        </section>
        {((canEdit && open) || onCompare) && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {onCompare && <Button onClick={onCompare}><GitCompare />So sánh phiên bản</Button>}
            {canEdit && row.status === 'ISSUED' && <Button disabled={busy} onClick={() => status('CHANGE', 'Đã chuyển sang thay đổi đang duyệt')}><FilePen />Đề nghị thay đổi thiết kế</Button>}
            {canEdit && open && row.status !== 'ISSUED' && <Button variant="primary" disabled={busy || !row.files} onClick={() => status('ISSUED', 'Đã phát hành thi công; bản cũ được thu hồi')}><Send />Phát hành thi công</Button>}
          </div>
        )}
      </div>
    </SheetContent>
  );
}

interface Side extends Drawing {
  issuedBy: string | null;
  changes: { id: string; number: number; title: string; status: string; costImpact: string; scheduleDays: number }[];
  inspections: { id: string; number: number; activity: string; location: string; status: string }[];
  rfis: { id: string; number: number; question: string; status: string }[];
}
interface Comparison { older: Side; newer: Side; impact: { cost: string; days: number; changes: number } }

const CHANGE_STATUS: Record<string, string> = { DRAFT: 'Nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Bị trả lại' };
const INSPECTION_STATUS: Record<string, string> = { REQUESTED: 'Chờ kiểm tra', PASSED: 'Đạt', FAILED: 'Không đạt' };
const RFI_STATUS: Record<string, string> = { OPEN: 'Đang mở', ANSWERED: 'Đã trả lời', CLOSED: 'Đã đóng' };

/** TK-02: two revisions of one sheet side by side; a line that differs is marked. */
function CompareDialog({ row, revisions }: { row: Drawing; revisions: Drawing[] }) {
  const options: Option[] = revisions.map((d) => ({ value: d.id, label: `Bản ${d.revision} · ${STATUS[d.status].label}` }));
  const other = revisions.find((d) => d.id !== row.id)!;
  const [a, setA] = useState(other.id);
  const [b, setB] = useState(row.id);
  const [data, setData] = useState<Comparison | null>();
  useEffect(() => {
    if (a === b) return setData(null);
    setData(undefined);
    api<Comparison>(`/api/drawings/compare?a=${a}&b=${b}`).then(setData, (e: Error) => { toast.error(e.message); setData(null); });
  }, [a, b]);
  const lines: [string, (s: Side) => string][] = [
    ['Phiên bản', (s) => s.revision], ['Trạng thái', (s) => STATUS[s.status].label], ['Ngày phát hành', (s) => (s.issuedOn ? vnDate(s.issuedOn) : '—')],
    ['Người phát hành', (s) => s.issuedBy ?? '—'], ['Tên', (s) => s.name], ['Bộ môn', (s) => s.discipline], ['Gói', (s) => s.lotCode ?? '—'], ['Mô tả thay đổi', (s) => s.note || '—'],
  ];
  return (
    <DialogContent title={`So sánh phiên bản ${row.code}`} size="xl">
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <Field label="Bản trước" htmlFor="a"><Select id="a" value={a} options={options} onChange={setA} /></Field>
        <Field label="Bản sau" htmlFor="b"><Select id="b" value={b} options={options} onChange={setB} /></Field>
      </div>
      {data === undefined ? <Skeleton className="h-48" /> : data && (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-[auto_1fr_1fr] gap-x-4 gap-y-1.5 text-sm">
            {lines.map(([k, f]) => {
              const differs = f(data.older) !== f(data.newer);
              return (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className={differs ? 'whitespace-pre-line font-semibold text-navy' : 'whitespace-pre-line'}>{f(data.older)}</dd>
                  <dd className={differs ? 'whitespace-pre-line font-semibold text-navy' : 'whitespace-pre-line'}>{f(data.newer)}</dd>
                </div>
              );
            })}
          </dl>
          <div className="grid gap-4 md:grid-cols-2">
            {[data.older, data.newer].map((s) => (
              <section key={s.id} className="flex flex-col gap-3 rounded-md border border-border p-3">
                <h3 className="text-sm font-semibold text-navy">Bản {s.revision}</h3>
                <Attachments ownerType="drawing" ownerId={s.id} canEdit={false} />
                <Refs title="Thay đổi thiết kế" items={s.changes.map((c) => `Số ${c.number} · ${c.title} · ${formatMoney(c.costImpact)}${c.scheduleDays ? ` · ${c.scheduleDays > 0 ? '+' : ''}${c.scheduleDays} ngày` : ''} · ${CHANGE_STATUS[c.status]}`)} />
                <Refs title="Yêu cầu nghiệm thu" items={s.inspections.map((i) => `Số ${i.number} · ${i.activity} · ${i.location} · ${INSPECTION_STATUS[i.status]}`)} />
                <Refs title="Yêu cầu làm rõ" items={s.rfis.map((r) => `Số ${r.number} · ${r.question.slice(0, 80)} · ${RFI_STATUS[r.status]}`)} />
              </section>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Ảnh hưởng chi phí của bản sau" value={formatMoney(data.impact.cost)} tone={Number(data.impact.cost) > 0 ? 'warning' : 'success'} />
            <StatCard label="Ảnh hưởng tiến độ" value={data.impact.days ? `${data.impact.days > 0 ? '+' : ''}${data.impact.days} ngày` : '—'} tone={data.impact.days > 0 ? 'warning' : 'success'} />
            <StatCard label="Thay đổi thiết kế đã tính" value={String(data.impact.changes)} tone="info" />
          </div>
        </div>
      )}
    </DialogContent>
  );
}

function Refs({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h4 className="mb-1 text-sm text-muted">{title}</h4>
      {items.length ? <ul className="flex flex-col gap-1 text-sm">{items.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="text-sm text-muted">—</p>}
    </div>
  );
}
