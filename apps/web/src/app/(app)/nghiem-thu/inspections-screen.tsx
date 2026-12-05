'use client';

import { api, Badge, Button, Card, Checkbox, confirm, DataTable, Field, formatUnit, Input, PageHeader, QuantityInput, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Option, type Tone } from '@home/ui';
import { Ban, ClipboardCheck, FileSignature, FolderOpen, Hourglass, Plus, Send, ShieldX, Trash2, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { PlaceField } from '@/components/site-fields';
import { useProject, vnDate } from '@/lib/schedule';
import { qty, useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'REQUESTED' | 'PASSED' | 'FAILED';
interface Inspection {
  id: string; number: number; lotCode: string; location: string; activity: string; quantity: string | null; kind: 'HOLD' | 'WITNESS'; status: Status;
  item: { code: string; name: string; unit: string } | null; drawing: { code: string; revision: string } | null; override: string | null; result: string;
  requestedBy: string; checkedBy: string | null; signedBy: string | null; signedAt: string | null;
  ncrNumber: string | null; ncrSevere: boolean; ncrDue: string | null; ncr: 'open' | 'overdue' | 'closed' | null; files: number;
}

const KIND: Record<Inspection['kind'], string> = { HOLD: 'Điểm dừng', WITNESS: 'Chứng kiến' };
const KINDS: Option[] = [{ value: 'HOLD', label: 'Điểm dừng' }, { value: 'WITNESS', label: 'Chứng kiến' }];
const OTHER = 'other';

function stateOf(i: Inspection): { label: string; tone: Tone } {
  if (i.status === 'REQUESTED') return { label: 'Chờ kiểm tra', tone: 'warning' };
  if (i.status === 'FAILED') return { label: 'Không đạt', tone: 'danger' };
  if (i.signedAt) return { label: 'Đã nghiệm thu', tone: 'success' };
  return i.files ? { label: 'Đạt, chờ ký biên bản', tone: 'info' } : { label: 'Đạt, chưa đính kèm biên bản', tone: 'warning' };
}

/** CL-01..CL-06 / mock-up «Kiểm tra, nghiệm thu»: requests checked against gate C-02, results, signed minutes, nonconformities. */
export function InspectionsScreen({ canRequest, canSign, canOverride }: { canRequest: boolean; canSign: boolean; canOverride: boolean }) {
  const project = useProject();
  const lots = useLots(project.code);
  const [rows, setRows] = useState<Inspection[]>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Opened from a log («Yêu cầu nghiệm thu phần này») the form comes filled; from a notification, the request itself.
  const [prefill] = useState(() => (params.get('new') ? { lotCode: params.get('lot') ?? '', location: params.get('location') ?? '', itemId: params.get('item') ?? '', quantity: params.get('qty') ?? '' } : null));
  const [open, setOpenRaw] = useState<string | 'new' | null>(params.get('new') ? 'new' : params.get('open'));
  const setOpen = (v: string | 'new' | null) => {
    setOpenRaw(v);
    if (!v && (params.get('new') || params.get('open'))) router.replace(`${pathname}?project=${project.code ?? ''}`, { scroll: false });
  };
  const load = useCallback(() => {
    if (project.code) api<{ rows: Inspection[] }>(`/api/inspections?project=${project.code}`).then((d) => setRows(d.rows), (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  const [show, setShow] = useState<'all' | 'requested' | 'tosign' | 'ncr' | 'done'>('all');
  const [q, setQ] = useState('');
  const list = rows ?? [];
  const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
  const shown = list.filter((i) => (show === 'all'
    || (show === 'requested' && i.status === 'REQUESTED')
    || (show === 'tosign' && i.status === 'PASSED' && !i.signedAt)
    || (show === 'ncr' && (i.ncr === 'open' || i.ncr === 'overdue'))
    || (show === 'done' && !!i.signedAt))
    && (!q.trim() || fold(`${i.number} ${i.lotCode} ${i.location} ${i.activity}`).includes(fold(q.trim()))));
  const toggle = (v: typeof show) => { setShow((cur) => (cur === v ? 'all' : v)); };
  const sign = (i: Inspection) => api(`/api/inspections/${i.id}/sign`, { method: 'POST', body: {} }).then(() => { toast.success(`Đã ký biên bản nghiệm thu số ${i.number}`); load(); }, (e: Error) => toast.error(e.message));
  const current = open && open !== 'new' ? list.find((i) => i.id === open) ?? null : null;
  const openNcr = list.filter((i) => i.ncr === 'open' || i.ncr === 'overdue');
  const [view, setView] = useState<'list' | 'place'>('list');
  // A location reads «công trình · tầng»; the card is the công trình, its rows the floors and activities.
  const places = [...shown.reduce((m, i) => {
    const key = `${i.lotCode} · ${i.location.split(' · ')[0]}`;
    return m.set(key, [...(m.get(key) ?? []), i]);
  }, new Map<string, Inspection[]>())].sort(([x], [y]) => x.localeCompare(y));
  const columns: Column<Inspection>[] = [
    { id: 'number', header: 'Số', kind: 'code', value: (i) => String(i.number) },
    { id: 'place', header: 'Gói · vị trí', filter: true, value: (i) => i.lotCode, cell: (i) => <span><b className="text-navy">{i.lotCode}</b> · {i.location}</span> },
    { id: 'activity', header: 'Công tác', value: (i) => i.activity },
    ...(view === 'place' ? [{ id: 'where', header: 'Vị trí', value: (i: Inspection) => i.location.split(' · ').slice(1).join(' · ') || i.location }] : []),
    { id: 'kind', header: 'Loại điểm', filter: true, value: (i) => KIND[i.kind] },
    { id: 'qty', header: 'Khối lượng', kind: 'number', value: (i) => (i.quantity ? `${qty(i.quantity)} ${formatUnit(i.item?.unit)}` : null) },
    { id: 'state', header: 'Kết quả', kind: 'status', cell: (i) => <Badge tone={stateOf(i).tone}>{stateOf(i).label}</Badge> },
    { id: 'ncr', header: 'Phiếu không phù hợp', cell: (i) => (i.ncrNumber ? <Badge tone={i.ncr === 'closed' ? 'neutral' : 'danger'}>{i.ncrNumber}{i.ncr === 'closed' ? ' · đã đóng' : i.ncr === 'overdue' ? ' · quá hạn' : ` · hạn ${vnDate(i.ncrDue)}`}</Badge> : null) },
    {
      id: 'act', header: '', kind: 'actions', cell: (i) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {canRequest && i.status === 'REQUESTED' && <RowAction label="Rút yêu cầu" danger icon={<Trash2 />} onClick={async () => { if (await confirm(`Rút yêu cầu nghiệm thu số ${i.number}?`, { danger: true, confirmLabel: 'Rút' })) await api(`/api/inspections/${i.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã rút yêu cầu'); load(); }, (e: Error) => toast.error(e.message)); }} />}
          {canSign && i.status === 'PASSED' && !i.signedAt && <RowAction label={i.files ? 'Ký biên bản nghiệm thu' : 'Chưa đính kèm biên bản đã ký'} icon={<FileSignature />} blocked={i.files ? undefined : 'Mở dòng để đính kèm biên bản đã ký trước'} onClick={() => sign(i)} />}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Kiểm tra, nghiệm thu" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Chờ kiểm tra" value={String(list.filter((i) => i.status === 'REQUESTED').length)} icon={Hourglass} tone="warning" onClick={() => toggle('requested')} active={show === 'requested'} />
            <StatCard label="Chờ ký biên bản" value={String(list.filter((i) => i.status === 'PASSED' && !i.signedAt).length)} hint="Khối lượng chưa vào thanh toán" icon={FileSignature} tone="info" onClick={() => toggle('tosign')} active={show === 'tosign'} />
            <StatCard label="Phiếu không phù hợp mở" value={String(openNcr.length)} hint={openNcr.some((i) => i.ncr === 'overdue') ? `${openNcr.filter((i) => i.ncr === 'overdue').length} quá hạn` : 'Không phiếu nào quá hạn'} icon={ShieldX} tone={openNcr.length ? 'danger' : 'success'} onClick={() => toggle('ncr')} active={show === 'ncr'} />
            <StatCard label="Đã nghiệm thu" value={String(list.filter((i) => i.signedAt).length)} icon={ClipboardCheck} tone="success" onClick={() => toggle('done')} active={show === 'done'} />
          </div>
          <Tabs className="mb-4" tabs={[{ value: 'list', label: 'Danh sách' }, { value: 'place', label: 'Theo công trình' }]} value={view} onChange={setView} />
          {view === 'place' ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {places.map(([key, items]) => (
                <Card key={key} className="p-4">
                  <h3 className="mb-3 text-sm font-semibold text-navy">{key}</h3>
                  <DataTable columns={columns.filter((c) => c.id !== 'number' && c.id !== 'qty' && c.id !== 'place')} rows={items} rowKey={(i) => i.id} onRowClick={(i) => setOpen(i.id)} />
                </Card>
              ))}
            </div>
          ) : (
          <DataTable
            columns={columns}
            rows={shown}
            paging="local"
            search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm số, gói, vị trí, công tác…' }}
            rowKey={(i) => i.id}
            onRowClick={(i) => setOpen(i.id)}
            actions={canRequest && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Yêu cầu nghiệm thu</Button>}
            emptyText="Chưa có yêu cầu nghiệm thu"
          />
          )}
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'new' && project.code && <RequestForm project={project.code} lots={lots} canOverride={canOverride} initial={prefill} onDone={() => { setOpen(null); load(); }} />}
        {current && <InspectionPanel row={current} canRequest={canRequest} canSign={canSign} onDone={load} onClose={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function RequestForm({ project, lots, canOverride, initial, onDone }: { project: string; lots: Option[]; canOverride: boolean; initial: { lotCode: string; location: string; itemId: string; quantity: string } | null; onDone: () => void }) {
  const [f, setF] = useState({ lotCode: '', location: '', itemId: '', activity: '', quantity: '', drawingId: '', kind: 'HOLD', override: '', ...initial });
  const [items, setItems] = useState<{ id: string; code: string; name: string; unit: string }[]>([]);
  const [drawings, setDrawings] = useState<Option[]>([]);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    if (!f.lotCode) return setItems([]);
    void api<typeof items>(`/api/site-logs/activities?project=${project}&lot=${f.lotCode}`).then(setItems, () => setItems([]));
  }, [project, f.lotCode]);
  useEffect(() => {
    void api<{ id: string; code: string; revision: string; name: string; lotCode: string | null }[]>(`/api/drawings?project=${project}&issued=true`)
      .then((d) => setDrawings(d.filter((x) => !f.lotCode || !x.lotCode || x.lotCode === f.lotCode).map((x) => ({ value: x.id, label: `${x.code} bản ${x.revision} · ${x.name}` }))), () => setDrawings([]));
  }, [project, f.lotCode]);
  useEffect(() => {
    if (!f.lotCode || !f.location.trim()) return setBlockers([]);
    const t = setTimeout(() => void api<string[]>(`/api/inspections/check?project=${project}&lot=${f.lotCode}&location=${encodeURIComponent(f.location)}`).then(setBlockers, () => setBlockers([])), 300);
    return () => clearTimeout(t);
  }, [project, f.lotCode, f.location]);
  const item = items.find((i) => i.id === f.itemId);
  const free = !items.length || f.itemId === OTHER;
  const blocked = blockers.length > 0;
  async function send() {
    setBusy(true);
    try {
      const r = await api<{ pending?: boolean }>('/api/inspections', {
        method: 'POST',
        body: { projectCode: project, lotCode: f.lotCode, location: f.location, itemId: free ? null : f.itemId, activity: free ? f.activity : undefined, quantity: !free && f.quantity ? f.quantity : null, drawingId: f.drawingId || null, kind: f.kind, ...(blocked && { override: f.override }) },
      });
      toast.success(r.pending ? 'Đã gửi xin ngoại lệ; yêu cầu được tạo khi Trưởng phòng QLDA duyệt' : 'Đã gửi yêu cầu nghiệm thu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SheetContent title="Yêu cầu nghiệm thu" size="lg">
      <div className="flex flex-col gap-4">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => setF((x) => ({ ...x, lotCode: v, itemId: '', drawingId: '' }))} placeholder="Chọn gói" /></Field>
        <PlaceField project={project} lot={f.lotCode} value={f.location} onChange={(v) => set('location', v)} />
        {items.length > 0 && <Field label="Công tác" htmlFor="item"><Select id="item" value={f.itemId || undefined} options={[...items.map((i) => ({ value: i.id, label: i.name, hint: i.code })), { value: OTHER, label: 'Công tác khác' }]} onChange={(v) => set('itemId', v)} placeholder="Chọn công tác trong bảng khối lượng" /></Field>}
        {free && <Field label={items.length ? 'Tên công tác' : 'Công tác'} htmlFor="activity"><Input id="activity" value={f.activity} onChange={(e) => set('activity', e.target.value)} /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          {!free && <Field label={`Khối lượng nghiệm thu${item ? ` (${formatUnit(item.unit)})` : ''}`} htmlFor="qty"><QuantityInput id="qty" value={f.quantity} onChange={(v) => set('quantity', v)} /></Field>}
          <Field label="Loại điểm" htmlFor="kind"><Select id="kind" value={f.kind} options={KINDS} onChange={(v) => set('kind', v)} /></Field>
        </div>
        <Field label="Bản vẽ thi công" htmlFor="drawing"><Select id="drawing" value={f.drawingId || undefined} options={drawings} onChange={(v) => set('drawingId', v)} placeholder={drawings.length ? 'Chọn bản vẽ đã phát hành' : 'Chưa có bản vẽ phát hành thi công'} /></Field>
        {blocked && (
          <div className="rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm">
            <p className="mb-1.5 flex items-center gap-2 font-semibold text-danger"><Ban className="size-4" />Vị trí này chưa gửi yêu cầu mới được</p>
            <ul className="ml-6 list-disc">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            <Field label={canOverride ? 'Lý do vẫn gửi' : 'Lý do xin ngoại lệ'} htmlFor="override"><Textarea id="override" rows={2} value={f.override} onChange={(e) => set('override', e.target.value)} /></Field>
          </div>
        )}
        <div className="flex justify-end">
          <Button variant="primary" disabled={busy || !f.lotCode || !f.location.trim() || (free ? !f.activity.trim() : !f.itemId) || (blocked && !f.override.trim())} onClick={send}>
            <Send />{blocked ? (canOverride ? 'Gửi kèm ngoại lệ' : 'Xin ngoại lệ (Trưởng phòng QLDA duyệt)') : 'Gửi yêu cầu'}
          </Button>
        </div>
      </div>
    </SheetContent>
  );
}

function InspectionPanel({ row, canRequest, canSign, onDone, onClose }: { row: Inspection; canRequest: boolean; canSign: boolean; onDone: () => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [severe, setSevere] = useState(false);
  const [busy, setBusy] = useState(false);
  async function post(path: string, body: object, ok: string) {
    setBusy(true);
    try {
      await api(`/api/inspections/${row.id}/${path}`, { method: 'POST', body });
      toast.success(ok);
      setNote('');
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const facts: [string, string][] = [
    ['Vị trí', `${row.lotCode} · ${row.location}`], ['Loại điểm', KIND[row.kind]],
    ...(row.quantity ? [['Khối lượng', `${qty(row.quantity)} ${formatUnit(row.item?.unit)}`] as [string, string]] : []),
    ...(row.drawing ? [['Bản vẽ', `${row.drawing.code} bản ${row.drawing.revision}`] as [string, string]] : []),
    ['Người gửi', row.requestedBy], ...(row.checkedBy ? [['Người kiểm tra', row.checkedBy] as [string, string]] : []),
    ...(row.signedBy ? [['Ký biên bản', row.signedBy] as [string, string]] : []),
    ...(row.result ? [['Kết quả', row.result] as [string, string]] : []),
    ...(row.ncrNumber ? [['Phiếu không phù hợp', `${row.ncrNumber}${row.ncrSevere ? ' (nặng)' : ''} · hạn ${vnDate(row.ncrDue)}${row.ncr === 'closed' ? ' · đã đóng' : ''}`] as [string, string]] : []),
    ...(row.override ? [['Vượt cổng', row.override] as [string, string]] : []),
  ];
  const ncrOpen = row.ncr === 'open' || row.ncr === 'overdue';
  return (
    <SheetContent title={`Số ${row.number} · ${row.activity}`} description={stateOf(row).label} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}
        </dl>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Biên bản, ảnh, bằng chứng khắc phục</h3>
          <Attachments key={row.files} ownerType="inspection" ownerId={row.id} canEdit={canRequest && !row.signedAt} onChange={onDone} />
        </section>
        {row.status === 'REQUESTED' && canRequest && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            <Field label="Nhận xét kiểm tra" htmlFor="note"><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Checkbox checked={severe} onChange={setSevere}>Lỗi nặng (hạn khắc phục 3 ngày)</Checkbox>
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={busy || !note.trim()} onClick={() => post('result', { status: 'FAILED', result: note, severe }, 'Đã ghi không đạt và lập phiếu không phù hợp')}><X />Không đạt</Button>
              <Button variant="primary" disabled={busy} onClick={() => post('result', { status: 'PASSED', result: note }, 'Đã ghi đạt')}><ClipboardCheck />Đạt</Button>
            </div>
          </section>
        )}
        {row.status === 'PASSED' && !row.signedAt && canRequest && <FromDossier id={row.id} onDone={onDone} />}
        {row.status === 'PASSED' && !row.signedAt && canSign && (
          <div className="flex justify-end border-t border-border pt-4">
            <Button variant="primary" disabled={busy || !row.files} onClick={() => post('sign', {}, 'Đã ký nghiệm thu; khối lượng được tính')}><FileSignature />Ký biên bản nghiệm thu</Button>
          </div>
        )}
        {ncrOpen && canSign && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            <Field label="Nội dung đã khắc phục" htmlFor="fix"><Textarea id="fix" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex justify-end"><Button variant="primary" disabled={busy || !note.trim()} onClick={() => post('close-ncr', { note }, `Đã đóng phiếu ${row.ncrNumber}`)}><ShieldX />Đóng phiếu</Button></div>
          </section>
        )}
      </div>
    </SheetContent>
  );
}

/** The signed minutes are often already in the dossier from the inbox: pick them instead of uploading again. */
function FromDossier({ id, onDone }: { id: string; onDone: () => void }) {
  const [papers, setPapers] = useState<{ id: string; name: string }[]>();
  const [pick, setPick] = useState<string>();
  useEffect(() => { void api<{ id: string; name: string }[]>(`/api/inspections/${id}/papers`).then((p) => { setPapers(p); setPick(p[0]?.id); }, () => setPapers([])); }, [id]);
  if (!papers?.length) return null;
  async function attach() {
    try {
      await api(`/api/inspections/${id}/papers/${pick}`, { method: 'POST' });
      toast.success('Đã đính kèm biên bản từ Kho tài liệu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-4">
      <Field label="Hoặc chọn biên bản đã nạp vào Kho tài liệu" htmlFor="paper">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1"><Select id="paper" value={pick} options={papers.map((p) => ({ value: p.id, label: p.name }))} onChange={setPick} /></div>
          <Button disabled={!pick} onClick={attach}><FolderOpen />Đính kèm</Button>
        </div>
      </Field>
    </section>
  );
}
