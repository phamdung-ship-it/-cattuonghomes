'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, api, confirm, useData, type Tone } from '@home/ui';
import { CheckCircle2, CircleX, FilePlus2, FileSearch, Pencil, Plus, RotateCcw, Send, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Line, run } from '@/lib/legal-office';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';
import { AlertsScreen } from './alerts-screen';

interface Row { id: string; code: string; title: string; source: string; effectiveOn: string | null; status: string; statusLabel: string; createdBy: string; confirmedBy: string | null; objects: number; high: number }
interface ListData { canEdit: boolean; canConfirm: boolean; statuses: Record<string, string>; priorities: Record<string, string>; kinds: Record<string, string>; itemStatuses: Record<string, string>; suggestions: { id: string; number: string; title: string; validFrom: string | null }[]; items: Row[] }
interface Item { id: string; kind: string; kindLabel: string; refId: string; label: string; reason: string; priority: string; priorityLabel: string; action: string; status: string; statusLabel: string; link: string; confirmedBy: string | null }
interface Detail extends Row { lawId: string | null; changeSummary: string; recommendations: string; returnNote: string; confirmedAt: string | null; items: Item[]; candidates: { kind: string; refId: string; kindLabel: string; label: string; reason: string }[]; versionNo: number; history: { versionNo: number; at: string }[]; can: { edit: boolean; submit: boolean; confirm: boolean; mark: boolean; handle: boolean; revise: boolean } }

const STATUS_TONE: Record<string, Tone> = { DRAFT: 'neutral', SUBMITTED: 'violet', RETURNED: 'danger', CONFIRMED: 'success' };
const PRIORITY_TONE: Record<string, Tone> = { URGENT: 'danger', HIGH: 'warning', MEDIUM: 'info', LOW: 'neutral' };
const ITEM_TONE: Record<string, Tone> = { PROPOSED: 'neutral', CONFIRMED: 'success', SKIPPED: 'neutral', DONE: 'info' };

/**
 * CTG One SCR-P06-02 «Cảnh báo liên thông & đánh giá tác động»: the impact assessments of changed laws, then Home's own
 * list of what is running late across the registers as a second tab.
 */
export function ImpactsScreen({ canCard }: { canCard: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<'impacts' | 'registers'>('impacts');
  return (
    <>
      <PageHeader title="Cảnh báo liên thông" />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'impacts', label: 'Đánh giá tác động' }, { value: 'registers', label: 'Cảnh báo từ các sổ' }]} />
      {tab === 'impacts' ? <Impacts openId={params.get('mo')} onOpen={(id) => router.push(id ? `/canh-bao-lien-thong?mo=${id}` : '/canh-bao-lien-thong')} /> : <AlertsScreen canCard={canCard} />}
    </>
  );
}

function Impacts({ openId, onOpen }: { openId: string | null; onOpen: (id: string | null) => void }) {
  const { data, reload } = useData<ListData>('/api/legal/impacts');
  const [filter, setFilter] = useState<'' | 'open' | 'CONFIRMED'>('');
  const [creating, setCreating] = useState<{ lawId: string; label: string } | 'blank' | null>(null);
  const find = useQuickFind(data?.items.filter((r) => !filter || (filter === 'CONFIRMED' ? r.status === 'CONFIRMED' : r.status !== 'CONFIRMED')));
  if (!data) return <Skeleton className="h-96" />;
  const rows = find.rows ?? [];
  const columns = numbered<Row>(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'title', header: 'Đánh giá', cell: (r) => <div className="font-medium text-navy">{r.title}</div>, value: (r) => r.title },
    { id: 'source', header: 'Văn bản thay đổi', value: (r) => r.source },
    { id: 'eff', header: 'Hiệu lực', value: (r) => (r.effectiveOn ? vnDate(r.effectiveOn) : '') },
    { id: 'obj', header: 'Đối tượng', kind: 'number', cell: (r) => <span>{r.objects}{r.high > 0 && <span className="ml-1 text-xs text-danger">({r.high} cao)</span>}</span>, value: (r) => r.objects },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.statusLabel}</Badge>, value: (r) => r.statusLabel },
    { id: 'by', header: 'Người lập', value: (r) => r.createdBy },
    { id: 'cf', header: 'Người xác nhận', value: (r) => r.confirmedBy ?? '' },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Mở đánh giá" icon={<FileSearch />} onClick={() => onOpen(r.id)} /></span> },
  ]);
  return (
    <>
      {data.canEdit && data.suggestions.length > 0 && (
        <Card className="mb-4">
          <CardHeader title="Văn bản mới đã kiểm duyệt, chưa có đánh giá tác động" />
          {/* short list: the laws verified in the last 90 days without an assessment */}
          <DataTable
            columns={[
              { id: 'n', header: 'Số hiệu', kind: 'code', value: (l) => l.number },
              { id: 't', header: 'Trích yếu', value: (l) => l.title },
              { id: 'v', header: 'Hiệu lực', value: (l) => (l.validFrom ? vnDate(l.validFrom) : '') },
              { id: 'act', header: '', kind: 'actions', cell: (l) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Lập đánh giá" icon={<FileSearch />} onClick={() => setCreating({ lawId: l.id, label: `${l.number} – ${l.title}` })} /></span> },
            ]}
            rows={data.suggestions} rowKey={(l) => l.id} onRowClick={(l) => setCreating({ lawId: l.id, label: `${l.number} – ${l.title}` })} />
        </Card>
      )}
      <Tabs className="mb-3" value={filter} onChange={setFilter} tabs={[
        { value: '', label: 'Tất cả', count: data.items.length },
        ...(data.canEdit ? [{ value: 'open' as const, label: 'Đang lập / chờ xác nhận', count: data.items.filter((r) => r.status !== 'CONFIRMED').length }] : []),
        { value: 'CONFIRMED', label: 'Đã xác nhận', count: data.items.filter((r) => r.status === 'CONFIRMED').length },
      ]} />
      <DataTable
        search={find.search}
        actions={<div className="flex gap-2">
          <CsvButton name="danh-gia-tac-dong" columns={columns} rows={rows} />
          {data.canEdit && <Button size="sm" variant="primary" onClick={() => setCreating('blank')}><Plus />Lập đánh giá tác động</Button>}
        </div>}
        columns={columns}
        rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)} emptyText="Chưa có đánh giá tác động nào" />
      <Sheet open={!!openId} onOpenChange={(v) => !v && onOpen(null)}>
        {openId && <ImpactSheet id={openId} lists={data} onChanged={reload} />}
      </Sheet>
      <Dialog open={!!creating} onOpenChange={(v) => !v && setCreating(null)}>
        {creating && <ImpactForm seed={creating === 'blank' ? null : creating} onDone={(id) => { setCreating(null); reload(); if (id) onOpen(id); }} />}
      </Dialog>
    </>
  );
}

const loadLaws = async (q: string) => (await api<{ id: string; number: string; title: string }[]>(`/api/legal/impacts/laws?q=${encodeURIComponent(q)}`)).map((l) => ({ value: l.id, label: `${l.number} – ${l.title}` }));

/** «Lập đánh giá tác động»: pick the changed text, see what cites it, write the summary and the plan. */
function ImpactForm({ seed, current, onDone }: { seed: { lawId: string; label: string } | null; current?: Detail; onDone: (id?: string) => void }) {
  const [law, setLaw] = useState<{ id: string; label: string } | null>(seed ? { id: seed.lawId, label: seed.label } : current?.lawId ? { id: current.lawId, label: current.source } : null);
  const [f, setF] = useState({ title: current?.title ?? (seed ? `Đánh giá tác động: ${seed.label.split(' – ')[0]}` : ''), changeSummary: current?.changeSummary ?? '', effectiveOn: current?.effectiveOn ?? '', recommendations: current?.recommendations ?? '', withRelated: true });
  const { data: related } = useData<{ label: string; kindLabel: string }[]>(!current && law ? `/api/legal/impacts/related?lawId=${law.id}` : null);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    let id = current?.id;
    const body = { ...f, lawId: law?.id ?? null, source: law?.label ?? current?.source ?? '', effectiveOn: f.effectiveOn || null };
    const ok = await run(async () => { const r = await api<{ id: string; objects?: number }>(current ? `/api/legal/impacts/${current.id}` : '/api/legal/impacts', { method: current ? 'PATCH' : 'POST', body }); id = r.id; }, current ? 'Đã lưu' : 'Đã lập đánh giá');
    if (ok) onDone(current ? undefined : id);
  };
  return (
    <DialogContent title={current ? 'Sửa đánh giá tác động' : 'Lập đánh giá tác động'} description="Danh sách đối tượng chỉ nêu liên hệ qua căn cứ pháp lý — tác động thực tế do Pháp chế ghi và Trưởng phòng xác nhận." size="lg"
      footer={<Button variant="primary" disabled={!law || f.title.trim().length < 3 || f.changeSummary.trim().length < 3} onClick={save}>{current ? 'Lưu' : 'Lập đánh giá'}</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Văn bản thay đổi (số hiệu, trích yếu)" htmlFor="il"><SearchSelect id="il" value={law?.id ?? null} label={law?.label ?? null} load={loadLaws} onChange={(v, o) => setLaw(v && o ? { id: v, label: o.label } : null)} disabled={!!current} /></Field></div>
        {!current && law && <p className="text-sm text-muted md:col-span-2">{related ? `${related.length} đối tượng có liên hệ${related.length ? `: ${related.slice(0, 6).map((r) => `${r.kindLabel} ${r.label}`).join('; ')}${related.length > 6 ? '…' : ''}` : ''}` : 'Đang tìm đối tượng có liên hệ…'}</p>}
        <div className="md:col-span-2"><Field label="Tiêu đề" htmlFor="it"><Input id="it" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Tóm tắt thay đổi" htmlFor="is"><Textarea id="is" rows={3} value={f.changeSummary} onChange={(e) => set('changeSummary')(e.target.value)} /></Field></div>
        <Field label="Ngày thay đổi có hiệu lực" htmlFor="ie"><DatePicker id="ie" value={f.effectiveOn} onChange={set('effectiveOn')} /></Field>
        {!current && <div className="flex items-end pb-2"><Checkbox checked={f.withRelated} onChange={set('withRelated')}>Đưa sẵn các đối tượng có liên hệ vào danh sách</Checkbox></div>}
        <div className="md:col-span-2"><Field label="Phương án / kiến nghị" htmlFor="ir"><Textarea id="ir" rows={3} value={f.recommendations} onChange={(e) => set('recommendations')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function ImpactSheet({ id, lists, onChanged }: { id: string; lists: ListData; onChanged: () => void }) {
  const { data: d, reload } = useData<Detail>(`/api/legal/impacts/${id}`);
  const [editing, setEditing] = useState(false);
  const [item, setItem] = useState<Item | 'new' | null>(null);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  if (!d) return <SheetContent title="Đánh giá tác động"><Skeleton className="h-64" /></SheetContent>;
  const refresh = () => { reload(); onChanged(); };
  const post = async (path: string, ok: string, body?: object) => { if (await run(() => api(`/api/legal/impacts/${id}/${path}`, { method: 'POST', body }), ok)) refresh(); };
  const mark = async (i: Item, status: string) => { if (await run(() => api(`/api/legal/impacts/items/${i.id}`, { method: 'PATCH', body: { status } }), 'Đã cập nhật')) refresh(); };
  return (
    <SheetContent title={`${d.code} — ${d.title}`} size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        {d.can.edit && <Button onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
        {d.can.submit && <Button variant="primary" onClick={() => post('submit', 'Đã gửi xác nhận')}><Send />Gửi xác nhận</Button>}
        {d.can.confirm && <Button onClick={() => setReturning(true)}><RotateCcw />Trả lại</Button>}
        {d.can.confirm && <Button variant="primary" onClick={() => post('confirm', 'Đã xác nhận cảnh báo — lãnh đạo xem được')}><ShieldCheck />Xác nhận cảnh báo trọng yếu</Button>}
        {d.can.revise && <Button onClick={async () => { if (await confirm('Lập phiên bản mới để sửa? Bản đã xác nhận được lưu lại; bản mới phải gửi xác nhận lại.', { confirmLabel: 'Lập phiên bản mới' })) await post('revise', `Đã lập phiên bản ${d.versionNo + 1}`); }}><FilePlus2 />Lập phiên bản mới</Button>}
      </div>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS_TONE[d.status]}>{d.statusLabel}</Badge><span className="text-xs text-muted">Phiên bản {d.versionNo}{d.history.length > 0 && ` · các bản trước: ${d.history.map((h) => `${h.versionNo} (${new Date(h.at).toLocaleDateString('vi-VN')})`).join(', ')}`}</span></div>
        {d.status === 'RETURNED' && d.returnNote && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">Trả lại: {d.returnNote}</p>}
        <Card><CardContent>
          <Line label="Văn bản thay đổi">{d.lawId ? <Link className="text-primary hover:underline" href={`/tra-cuu-phap-luat/${d.lawId}`}>{d.source}</Link> : d.source}</Line>
          <Line label="Ngày có hiệu lực">{d.effectiveOn ? vnDate(d.effectiveOn) : '—'}</Line>
          <Line label="Người lập">{d.createdBy}</Line>
          <Line label="Người xác nhận">{d.confirmedBy ? `${d.confirmedBy} — ${vnDate(d.confirmedAt!.slice(0, 10))}` : 'Chưa xác nhận'}</Line>
          <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
            <div><div className="mb-1 text-muted">Tóm tắt thay đổi</div><p className="whitespace-pre-wrap">{d.changeSummary}</p></div>
            <div><div className="mb-1 text-muted">Phương án / kiến nghị</div><p className="whitespace-pre-wrap">{d.recommendations || '—'}</p></div>
          </div>
        </CardContent></Card>
        <Card>
          <CardHeader title="Đối tượng bị ảnh hưởng" actions={d.can.edit ? <Button size="sm" onClick={() => setItem('new')}><Plus />Thêm đối tượng</Button> : undefined} />
          <DataTable
            columns={[
              { id: 'k', header: 'Loại', value: (i) => i.kindLabel },
              { id: 'l', header: 'Hồ sơ', cell: (i) => <Link className="text-primary hover:underline" href={i.link}>{i.label}</Link>, value: (i) => i.label },
              { id: 'r', header: 'Lý do', value: (i) => i.reason },
              { id: 'p', header: 'Ưu tiên', kind: 'status', cell: (i) => <Badge tone={PRIORITY_TONE[i.priority]}>{i.priorityLabel}</Badge>, value: (i) => i.priorityLabel },
              { id: 'a', header: 'Phương án', value: (i) => i.action },
              { id: 's', header: 'Trạng thái', kind: 'status', cell: (i) => <Badge tone={ITEM_TONE[i.status]}>{i.statusLabel}</Badge>, value: (i) => i.statusLabel },
              { id: 'c', header: 'Người xác nhận', value: (i) => i.confirmedBy ?? '' },
              { id: 'act', header: '', kind: 'actions', cell: (i) => (
                <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                  {d.can.edit && <RowAction label="Sửa lý do, ưu tiên, phương án" icon={<Pencil />} onClick={() => setItem(i)} />}
                  {d.can.mark && i.status !== 'CONFIRMED' && <RowAction label="Xác nhận bị ảnh hưởng" icon={<CheckCircle2 />} onClick={() => mark(i, 'CONFIRMED')} />}
                  {d.can.mark && i.status !== 'SKIPPED' && <RowAction label="Bỏ qua (không bị ảnh hưởng)" icon={<CircleX />} onClick={() => mark(i, 'SKIPPED')} />}
                  {d.can.handle && i.status === 'CONFIRMED' && <RowAction label="Đã xử lý" icon={<ShieldCheck />} onClick={() => mark(i, 'DONE')} />}
                </span>
              ) },
            ]}
            rows={d.items} paging="local" rowKey={(i) => i.id} emptyText="Chưa có đối tượng nào" />
        </Card>
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>{editing && <ImpactForm seed={null} current={d} onDone={() => { setEditing(false); refresh(); }} />}</Dialog>
      <Dialog open={!!item} onOpenChange={(v) => !v && setItem(null)}>{item && <ItemForm impact={d} item={item === 'new' ? null : item} priorities={lists.priorities} onDone={() => { setItem(null); refresh(); }} />}</Dialog>
      <Dialog open={returning} onOpenChange={setReturning}>
        {returning && (
          <DialogContent title="Trả lại đánh giá" footer={<Button variant="danger" disabled={note.trim().length < 5} onClick={async () => { setReturning(false); await post('return', 'Đã trả lại', { note }); }}><RotateCcw />Trả lại</Button>}>
            <Field label="Lý do" htmlFor="rn"><Textarea id="rn" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </DialogContent>
        )}
      </Dialog>
    </SheetContent>
  );
}

function ItemForm({ impact, item, priorities, onDone }: { impact: Detail; item: Item | null; priorities: Record<string, string>; onDone: () => void }) {
  const [pick, setPick] = useState('');
  const [f, setF] = useState({ reason: item?.reason ?? '', priority: item?.priority ?? 'MEDIUM', action: item?.action ?? '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const [kind, refId] = pick.split(':');
    const ok = await run(() => (item ? api(`/api/legal/impacts/items/${item.id}`, { method: 'PATCH', body: f }) : api(`/api/legal/impacts/${impact.id}/items`, { method: 'POST', body: { ...f, kind, refId } })), 'Đã lưu');
    if (ok) onDone();
  };
  return (
    <DialogContent title={item ? 'Sửa đối tượng bị ảnh hưởng' : 'Thêm đối tượng bị ảnh hưởng'} description={item ? `${item.kindLabel}: ${item.label}` : 'Chỉ nêu tác động thực tế khi đủ thông tin.'}
      footer={<Button variant="primary" disabled={f.reason.trim().length < 2 || (!item && !pick)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {!item && <Field label="Hồ sơ" htmlFor="ip"><Select id="ip" value={pick} options={impact.candidates.map((c) => ({ value: `${c.kind}:${c.refId}`, label: `${c.kindLabel}: ${c.label}` }))} onChange={(v) => { setPick(v); const c = impact.candidates.find((x) => `${x.kind}:${x.refId}` === v); if (c && !f.reason) set('reason')(c.reason); }} placeholder={impact.candidates.length ? 'Chọn hồ sơ có liên hệ' : 'Không còn hồ sơ có liên hệ'} /></Field>}
        <Field label="Lý do bị ảnh hưởng" htmlFor="ir"><Textarea id="ir" rows={2} value={f.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>
        <Field label="Mức ưu tiên" htmlFor="ipr"><Select id="ipr" value={f.priority} options={Object.entries(priorities).map(([value, label]) => ({ value, label }))} onChange={set('priority')} /></Field>
        <Field label="Phương án xử lý" htmlFor="ia"><Textarea id="ia" rows={2} value={f.action} onChange={(e) => set('action')(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
