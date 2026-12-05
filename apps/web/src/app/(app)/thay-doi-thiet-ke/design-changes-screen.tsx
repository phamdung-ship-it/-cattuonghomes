'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, fold, formatMoney, Input, MoneyInput, MultiSelect, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, type Column, type Option, type Tone } from '@home/ui';
import { Download, ExternalLink, FilePlus2, OctagonPause, Pencil, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppendixForm, APPENDIX_STATUS, type AppendixStatus } from '@/components/appendices';
import { Attachments } from '@/components/attachments';
import { useDrawingOptions } from '@/lib/design';
import { CHANGE_STAGE } from '@/lib/design-track';
import { useProject, vnDate } from '@/lib/schedule';
import { ChangeFlow, type Board, type FlowFields } from './change-flow';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
interface Change {
  id: string; projectCode: string; number: number; lotCode: string | null; title: string; reason: string; drawingIds: string[]; drawings: { id: string; code: string; revision: string }[];
  costImpact: string; scheduleDays: number; beyondAppraised: boolean; beyondNote: string; status: Status; requestId: string | null; createdById: string; createdBy: string; updatedAt: string;
  appendix: { id: string; number: string; status: AppendixStatus; contractId: string } | null;
}
export type ChangeRow = Change & FlowFields;
type Stage = keyof typeof CHANGE_STAGE;
const KIND: Record<string, string> = { MINOR: 'Nhỏ', MAJOR: 'Lớn' };
type Action = { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean; primary?: boolean };

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Bị trả lại', tone: 'danger' },
};
const days = (n: number) => (n ? `${n > 0 ? '+' : ''}${n} ngày` : '—');

/** SCR-T2-04 / TK-04: design changes on the Khối's five tabs, classified, halted and fixed by the consultant; approved through the matrix, then an appendix (HD-06). */
export function DesignChangesScreen({ me, canEdit, canAppendix, canClassify }: { me: string; canEdit: boolean; canAppendix: boolean; canClassify: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lots = useLots(project.code);
  const drawings = useDrawingOptions(project.code);
  const [rows, setRows] = useState<ChangeRow[]>();
  const { data: board, reload: reloadBoard } = useData<Board>(project.code ? `/api/projects/${project.code}/design-change-board` : null);
  const [contracts, setContracts] = useState<(Option & { lot: string | null })[]>([]);
  const [tab, setTab] = useState<Stage>('OPEN');
  const [openId, setOpenId] = useState<string | null>(params.get('change'));
  const [form, setForm] = useState<ChangeRow | 'new' | null>(null);
  const [appendixFor, setAppendixFor] = useState<ChangeRow | null>(null);

  const load = useCallback(() => {
    if (project.code) api<ChangeRow[]>(`/api/design-changes?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!project.code || !canAppendix) return;
    void api<{ items: { id: string; number: string | null; name: string; contractor: string; lot: { code: string } | null }[] }>(`/api/contracts?project=${project.code}&kind=CONSTRUCTION&status=ACTIVE,SUSPENDED&size=100`)
      .then((p) => setContracts(p.items.map((c) => ({ value: c.id, label: `${c.lot?.code ? `${c.lot.code} · ` : ''}${c.number ?? c.name} · ${c.contractor}`, lot: c.lot?.code ?? null }))), () => setContracts([]));
  }, [project.code, canAppendix]);

  const close = () => {
    setOpenId(null);
    if (params.get('change')) router.replace(`${pathname}?project=${project.code}`);
  };
  const done = () => { setForm(null); setAppendixFor(null); close(); load(); reloadBoard(); };
  const refresh = () => { load(); reloadBoard(); };
  const post = (c: ChangeRow, path: string, ok: string) => api(`/api/design-changes/${c.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); done(); }, (e: Error) => toast.error(e.message));

  function actions(c: ChangeRow): Action[] {
    const out: Action[] = [];
    const mine = canEdit && c.createdById === me;
    if (mine && (c.status === 'DRAFT' || c.status === 'REJECTED')) {
      out.push({ label: 'Trình duyệt', icon: <Send />, primary: true, run: async () => { if (await confirm(`Trình duyệt thay đổi số ${c.number}?`)) await post(c, 'submit', 'Đã trình duyệt'); } });
      out.push({ label: 'Sửa', icon: <Pencil />, run: () => setForm(c) });
      out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá thay đổi số ${c.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/design-changes/${c.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); done(); }, (e: Error) => toast.error(e.message)); } });
    }
    if (mine && c.status === 'PENDING') out.push({ label: 'Rút về', icon: <Undo2 />, run: async () => { if (await confirm(`Rút thay đổi số ${c.number} về nháp?`)) await post(c, 'withdraw', 'Đã rút về'); } });
    if (c.status === 'APPROVED' && canAppendix && !c.appendix) out.push({ label: 'Lập phụ lục', icon: <FilePlus2 />, primary: true, run: () => setAppendixFor(c) });
    if (c.requestId) out.push({ label: 'Xem hồ sơ duyệt', icon: <ExternalLink />, run: () => router.push(`/phe-duyet/${c.requestId}`) });
    return out;
  }

  const stage = (c: ChangeRow): Stage => (board?.[c.id]?.stage ?? 'OPEN') as Stage;
  const [q, setQ] = useState('');
  const [haltedOnly, setHaltedOnly] = useState(false);
  const shown = useMemo(() => { const t = fold(q.trim()); return (rows ?? []).filter((c) => (board?.[c.id]?.stage ?? 'OPEN') === tab && (!haltedOnly || c.halted) && (!t || fold(`${c.number} ${c.title} ${c.location ?? ''}`).includes(t))); }, [rows, board, tab, q, haltedOnly]);
  const columns: Column<ChangeRow>[] = [
    { id: 'n', header: 'Phiếu', kind: 'code', value: (c) => String(c.number) },
    { id: 'title', header: 'Nội dung thay đổi', cell: (c) => <div className="min-w-0 truncate">{c.title}</div> },
    { id: 'location', header: 'Vị trí', value: (c) => c.location || null },
    { id: 'kind', header: 'Loại', filter: true, value: (c) => (c.kind ? KIND[c.kind] : 'Chưa phân loại') },
    { id: 'stage', header: 'Bước xử lý', kind: 'status', filter: false, cell: (c) => <Badge tone={CHANGE_STAGE[stage(c)]!.tone}>{CHANGE_STAGE[stage(c)]!.label}</Badge> },
    { id: 'halted', header: 'Dừng thi công', kind: 'status', filter: false, cell: (c) => (c.halted ? <Badge tone="danger"><OctagonPause className="size-3" />Đang dừng</Badge> : null) },
    { id: 'revs', header: 'Bản vẽ đã có Rev / cần', kind: 'number', value: (c) => (board?.[c.id]?.needed ? `${board[c.id]!.adjusted} / ${board[c.id]!.needed}` : null) },
    { id: 'due', header: 'Hạn tư vấn sửa', kind: 'date', value: (c) => (c.fixDueOn ? vnDate(c.fixDueOn.slice(0, 10)) : null) },
    { id: 'found', header: 'Ngày phát hiện', kind: 'date', value: (c) => (c.foundOn ? vnDate(c.foundOn.slice(0, 10)) : null) },
    { id: 'cost', header: 'Ảnh hưởng chi phí', kind: 'money', value: (c) => Number(c.costImpact) },
    // One status column with the appraisal and appendix badges under it, so the row buttons stay in view at 1440 px.
    { id: 's', header: 'Trạng thái duyệt', kind: 'status', cell: (c) => (
      <div className="flex flex-col items-start gap-1">
        <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
        {c.beyondAppraised && <Badge tone="danger">Vượt thẩm định</Badge>}
        {c.appendix && <Badge tone={APPENDIX_STATUS[c.appendix.status].tone}>Phụ lục {c.appendix.number} · {APPENDIX_STATUS[c.appendix.status].label}</Badge>}
      </div>
    ) },
    { id: 'act', header: '', kind: 'actions', cell: (c) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(c).map((a) => <RowAction key={a.label} label={a.label} icon={a.icon} onClick={a.run} danger={a.danger} />)}</span> },
  ];
  const current = openId ? rows?.find((c) => c.id === openId) ?? null : null;
  const appendixContracts = appendixFor ? [...contracts].sort((a, b) => Number(b.lot === appendixFor.lotCode) - Number(a.lot === appendixFor.lotCode)) : [];

  return (
    <>
      <PageHeader title="Thay đổi thiết kế" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <Tabs className="mb-4" tabs={(Object.keys(CHANGE_STAGE) as Stage[]).map((s) => ({ value: s, label: CHANGE_STAGE[s]!.label, count: (rows ?? []).filter((c) => stage(c) === s).length }))} value={tab} onChange={setTab} />
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={shown}
            rowKey={(c) => c.id}
            onRowClick={(c) => setOpenId(c.id)}
            paging="local"
            search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tiêu đề, vị trí…' }}
            actions={(
              <div className="flex items-center gap-2">
                <Checkbox checked={haltedOnly} onChange={setHaltedOnly}>Đang dừng thi công</Checkbox>
                <Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Thay-doi-thiet-ke', ['Phiếu', 'Vị trí', 'Nội dung', 'Lý do', 'Loại', 'Bước xử lý', 'Dừng thi công', 'Bản vẽ', 'Ảnh hưởng chi phí', 'Ảnh hưởng tiến độ (ngày)', 'Vượt thẩm định', 'Trạng thái duyệt', 'Phụ lục'], shown.map((c) => [c.number, c.location, c.title, c.reason, c.kind ? KIND[c.kind] : '', CHANGE_STAGE[stage(c)]!.label, c.halted ? 'Có' : '', c.drawings.map((d) => `${d.code} · ${d.revision}`).join(', '), Number(c.costImpact), c.scheduleDays, c.beyondAppraised ? 'Có' : null, STATUS[c.status].label, c.appendix?.number]))}><Download />Xuất Excel</Button>
                {canEdit && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Ghi nhận thay đổi</Button>}
              </div>
            )}
            emptyText={`Không có thay đổi ${CHANGE_STAGE[tab]!.label.toLowerCase()}`}
          />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && close()}>
        {current && (
          <SheetContent title={`Thay đổi thiết kế số ${current.number}`} description={`${STATUS[current.status].label} · lập bởi ${current.createdBy}`} size="lg">
            <div className="flex flex-col gap-5">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {([['Nội dung', current.title], ['Gói', current.lotCode ?? '—'], ['Lý do', current.reason || '—'], ['Bản vẽ', current.drawings.map((d) => `${d.code} · ${d.revision}`).join(', ') || '—'], ['Ảnh hưởng chi phí', formatMoney(current.costImpact)], ['Ảnh hưởng tiến độ', days(current.scheduleDays)], ['Vượt nội dung đã thẩm định', current.beyondAppraised ? current.beyondNote : 'Không'], ['Phụ lục', current.appendix ? `${current.appendix.number} · ${APPENDIX_STATUS[current.appendix.status].label}` : '—']] as const).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>
                ))}
              </dl>
              <ChangeFlow change={current} board={board?.[current.id]} canEdit={canEdit} canClassify={canClassify} onChanged={refresh} />
              <section>
                <h3 className="mb-1.5 text-sm font-semibold text-navy">Tệp đính kèm</h3>
                <Attachments ownerType="design-change" ownerId={current.id} canEdit={canEdit && current.status !== 'APPROVED'} />
              </section>
              {actions(current).length > 0 && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                  {actions(current).map((a) => <Button key={a.label} variant={a.danger ? 'danger' : a.primary ? 'primary' : 'secondary'} onClick={a.run}>{a.icon}{a.label}</Button>)}
                </div>
              )}
            </div>
          </SheetContent>
        )}
      </Sheet>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && <ChangeForm project={project.code} row={form === 'new' ? null : form} lots={lots} drawings={drawings} onDone={done} />}
      </Dialog>
      <Dialog open={!!appendixFor} onOpenChange={(v) => !v && setAppendixFor(null)}>
        {appendixFor && <AppendixForm contracts={appendixContracts} prefill={{ designChangeId: appendixFor.id, value: Number(appendixFor.costImpact), content: appendixFor.title }} onDone={done} />}
      </Dialog>
    </>
  );
}

function ChangeForm({ project, row, lots, drawings, onDone }: { project: string; row: ChangeRow | null; lots: Option[]; drawings: Option[]; onDone: () => void }) {
  const [rec, setRec] = useState({ location: row?.location ?? '', foundOn: row?.foundOn?.slice(0, 10) ?? '', proposer: row?.proposer ?? '', currentState: row?.currentState ?? '', scopeChange: row?.scopeChange ?? '' });
  const setR = (k: keyof typeof rec, v: string) => setRec((x) => ({ ...x, [k]: v }));
  const [f, setF] = useState({
    lotCode: row?.lotCode ?? '', title: row?.title ?? '', reason: row?.reason ?? '', drawingIds: row?.drawingIds ?? [],
    costImpact: row ? Number(row.costImpact) : null as number | null, scheduleDays: row ? String(row.scheduleDays) : '', beyondAppraised: row?.beyondAppraised ?? false, beyondNote: row?.beyondNote ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  // Revisions superseded since the change was written stay linked though the picker no longer lists them.
  const options = [...drawings, ...(row?.drawings ?? []).filter((d) => !drawings.some((o) => o.value === d.id)).map((d) => ({ value: d.id, label: `${d.code} · ${d.revision}` }))];
  async function save() {
    setBusy(true);
    try {
      const body = { ...f, lotCode: f.lotCode || null, costImpact: String(f.costImpact ?? 0), scheduleDays: Number(f.scheduleDays) || 0 };
      const saved = await (row ? api<{ id: string }>(`/api/design-changes/${row.id}`, { method: 'PATCH', body }) : api<{ id: string }>('/api/design-changes', { method: 'POST', body: { ...body, projectCode: project } }));
      await api(`/api/design-changes/${saved.id}/record`, { method: 'PATCH', body: { ...rec, foundOn: rec.foundOn || null } });
      toast.success(row ? 'Đã lưu thay đổi' : 'Đã lập thay đổi nháp');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={row ? `Thay đổi thiết kế số ${row.number}` : 'Ghi nhận thay đổi'} size="lg" footer={<Button variant="primary" disabled={busy || !f.title.trim() || (f.beyondAppraised && !f.beyondNote.trim())} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chung toàn dự án" /></Field>
        <Field label="Nội dung thay đổi" htmlFor="title"><Input id="title" autoFocus value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Vị trí (trục, tầng, hạng mục)" htmlFor="loc"><Input id="loc" value={rec.location} onChange={(e) => setR('location', e.target.value)} /></Field>
        <Field label="Ngày phát hiện" htmlFor="found"><DatePicker id="found" value={rec.foundOn} onChange={(v) => setR('foundOn', v)} /></Field>
        <Field label="Bên đề xuất" htmlFor="proposer"><Input id="proposer" value={rec.proposer} onChange={(e) => setR('proposer', e.target.value)} /></Field>
      </div>
      <Field label="Mô tả hiện trạng" htmlFor="state"><Textarea id="state" rows={2} value={rec.currentState} onChange={(e) => setR('currentState', e.target.value)} /></Field>
      <Field label="Lý do" htmlFor="reason"><Textarea id="reason" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
      <Field label="Phạm vi — thông số trước → sau" htmlFor="scope"><Textarea id="scope" rows={2} value={rec.scopeChange} onChange={(e) => setR('scopeChange', e.target.value)} /></Field>
      <Field label="Bản vẽ liên quan" htmlFor="drawings"><MultiSelect id="drawings" value={f.drawingIds} options={options} onChange={(v) => set('drawingIds', v)} placeholder="Chọn phiên bản bản vẽ" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ảnh hưởng chi phí" htmlFor="cost"><MoneyInput id="cost" allowNegative value={f.costImpact} onChange={(v) => set('costImpact', v)} /></Field>
        <Field label="Ảnh hưởng tiến độ (ngày làm việc)" htmlFor="days"><Input id="days" inputMode="numeric" value={f.scheduleDays} onChange={(e) => set('scheduleDays', e.target.value.replace(/[^\d-]/g, '').replace(/(?!^)-/g, ''))} /></Field>
      </div>
      <Checkbox checked={f.beyondAppraised} onChange={(v) => set('beyondAppraised', v)}>Vượt nội dung đã thẩm định</Checkbox>
      {f.beyondAppraised && <Field label="Phần vượt nội dung đã thẩm định" htmlFor="beyond"><Textarea id="beyond" rows={2} value={f.beyondNote} onChange={(e) => set('beyondNote', e.target.value)} /></Field>}
    </DialogContent>
  );
}
