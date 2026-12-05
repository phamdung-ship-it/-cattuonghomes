'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, EMPTY, Field, FilePicker, Input, MultiSelect, PageHeader, Popover, PopoverContent, PopoverTrigger, RecordSheet, Select, Sheet, Skeleton, StatCard, Tabs, toast, useList, withRowActions, type Column, type Option } from '@home/ui';
import { AlertTriangle, CalendarCheck, CalendarRange, CalendarX, Diamond, Download, FileSpreadsheet, FileUp, ListPlus, Plus, Sparkles, TrendingUp, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { loadSeats, seatOptions } from '@/lib/people';
import { LINK_OPTIONS, linkText, percent, STATE_LABEL, STATE_OPTIONS, STATE_TONE, TRACK_LABEL, TRACK_OPTIONS, useProject, vnDate, type LinkType, type Overview, type PlanRow, type Track } from '@/lib/schedule';
import { BaselinesView } from './baselines-view';
import { Gantt } from './gantt';
import { PhaseView } from './phase-view';
import { SCurve } from './s-curve';
import { ScreenTabs } from '@/components/screen-tabs';

type View = 'phases' | 'list' | 'gantt' | 'curve' | 'baselines';

/** Filters another screen hands over in the link, e.g. a lot from the overview or a seat's open work. */
interface Focus { lot?: string; owner?: string; due?: 'overdue' | 'open' }
const DUE_LABEL = { overdue: 'Quá hạn', open: 'Đang mở' } as const;

export function PlanScreen({ canEdit, canBaseline }: { canEdit: boolean; canBaseline: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const due = params.get('due');
  const focus: Focus = { lot: params.get('lot') ?? undefined, owner: params.get('owner') ?? undefined, due: due === 'overdue' || due === 'open' ? due : undefined };
  const focused = !!(focus.lot || focus.owner || focus.due);
  const openId = params.get('task');
  const [view, setView] = useState<View>(focused || openId || params.get('view') === 'list' ? 'list' : params.get('view') === 'baselines' ? 'baselines' : 'phases');
  function clearFocus() {
    const next = new URLSearchParams(params);
    for (const k of ['lot', 'owner', 'due', 'view', 'task']) next.delete(k);
    router.replace(`${pathname}?${next}`, { scroll: false });
  }
  const [phase, setPhase] = useState<Track | null>(null);
  const [overview, setOverview] = useState<Overview>();
  const [version, setVersion] = useState(0);
  const [sheet, setSheet] = useState<'layOut' | 'import' | null>(null);
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // Cleared only on a project change: a reload after a Gantt drag must keep the chart and its scroll in place.
  useEffect(() => setOverview(undefined), [project.code]);
  useEffect(() => {
    if (!project.code) return;
    api<Overview>(`/api/schedule/${project.code}/overview`).then(setOverview, (e: Error) => toast.error(e.message));
  }, [project.code, version]);

  async function skeleton() {
    try {
      const r = await api<{ created: number }>(`/api/schedule/${project.code}/skeleton`, { method: 'POST' });
      toast.success(`Đã dựng khung ${r.created} dòng`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const f = overview?.forecast;
  const empty = overview && overview.tasks.length === 0;
  const done = () => { setSheet(null); reload(); };
  return (
    <>
      <PageHeader
        title="Kế hoạch tổng thể"
        description={project.current?.name}
        actions={
          <>
            {canEdit && !!overview?.counts.undated && <Button onClick={() => setSheet('layOut')}><CalendarRange />Xếp lịch dự kiến</Button>}
            {canEdit && project.code && <Button onClick={() => setSheet('import')}><FileUp />Nhập từ file</Button>}
            {project.code && !empty && <ExportMenu project={project.code} />}
          </>
        }
      />
      <ScreenTabs />
      <Sheet open={!!sheet} onOpenChange={(v) => !v && setSheet(null)}>
        {sheet === 'layOut' && project.code && overview && <LayOutForm project={project.code} today={overview.today} onDone={done} />}
        {sheet === 'import' && project.code && <ImportForm project={project.code} replacing={!empty} onDone={done} />}
      </Sheet>
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && project.code && overview && <TaskForm project={project.code} row={editing} all={overview.tasks} onDone={() => { setEditing(null); reload(); }} />}
      </Sheet>
      {!project.code || !overview ? <Skeleton className="h-64" /> : empty ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-6 py-14 text-center shadow-card">
          <Sparkles className="size-8 text-primary" />
          <p className="max-w-xl text-base text-text-2">Dự án chưa có kế hoạch.</p>
          {canEdit ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={skeleton}><Sparkles />Dựng khung kế hoạch</Button>
              <Button onClick={() => setSheet('import')}><FileUp />Nhập từ MS Project / Excel</Button>
            </div>
          ) : <p className="text-sm text-muted">Chờ Phòng Quản lý dự án lập kế hoạch.</p>}
        </div>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Thực tế so với kế hoạch" value={`${percent(f?.actual)} / ${percent(f?.planned)}`} hint={f?.spi !== null && f?.spi !== undefined ? (f.spi < 1 ? `Chậm ${Math.round((1 - f.spi) * 100)}% so với kế hoạch đến hôm nay` : 'Kịp kế hoạch đến hôm nay') : 'Kế hoạch đến hôm nay'} icon={TrendingUp} tone={f && f.actual + 5 < f.planned ? 'danger' : 'success'} />
            <StatCard label="Dự báo hoàn thành" value={f?.forecastFinish ? vnDate(f.forecastFinish) : f ? vnDate(f.finish) : undefined} hint={`Kế hoạch ${f ? vnDate(f.finish) : '—'}${f?.forecastFinish && f.forecastFinish > f.finish ? ` · trễ ${Math.round((Date.parse(f.forecastFinish) - Date.parse(f.finish)) / 86_400_000)} ngày` : ''}`} icon={CalendarCheck} tone={f?.forecastFinish && f.forecastFinish > f.finish ? 'danger' : 'success'} />
            <StatCard label="Việc chậm" value={String(overview.counts.late)} hint={overview.baseline ? `So với kế hoạch gốc lần ${overview.baseline.version}` : 'Chưa chốt kế hoạch gốc'} icon={AlertTriangle} tone={overview.counts.late ? 'danger' : 'success'}
              onClick={overview.counts.late ? () => { const next = new URLSearchParams(params); next.set('due', 'overdue'); router.replace(`${pathname}?${next}`, { scroll: false }); setView('list'); } : undefined} />
            <StatCard label="Việc chưa có ngày" value={String(overview.counts.undated)} icon={CalendarX} tone={overview.counts.undated ? 'warning' : 'success'} />
          </div>
          <Tabs
            className="mb-4"
            value={view}
            onChange={setView}
            tabs={[
              { value: 'phases', label: 'Giai đoạn' },
              // Counted as the project overview counts: work lines, not group headings or milestones.
              { value: 'list', label: 'Danh sách công việc', count: overview.tasks.filter((t) => !t.summary && !t.milestone).length },
              { value: 'gantt', label: 'Biểu đồ thanh ngang' },
              { value: 'curve', label: 'Đường cong S' },
              { value: 'baselines', label: 'Kế hoạch gốc' },
            ]}
          />
          {view === 'phases' && <PhaseView tasks={overview.tasks} today={overview.today} onOpen={(t) => { setPhase(t); setView('list'); }} />}
          {view === 'list' && <TaskList project={project.code} overview={overview} canEdit={canEdit} onChanged={reload} phase={phase} onClearPhase={() => setPhase(null)} focus={focused ? focus : null} onClearFocus={clearFocus} openId={openId} />}
          {view === 'gantt' && <Gantt tasks={overview.tasks} today={overview.today} canEdit={canEdit} onOpen={(t) => canEdit && setEditing(t)} onChanged={reload} />}
          {view === 'curve' && <SCurve project={project.code} today={overview.today} />}
          {view === 'baselines' && <BaselinesView project={project.code} canBaseline={canBaseline} onChanged={reload} />}
        </>
      )}
    </>
  );
}

function ExportMenu({ project }: { project: string }) {
  const item = 'flex items-center gap-2 rounded-md px-3 py-2 text-sm text-navy hover:bg-surface';
  return (
    <Popover>
      <PopoverTrigger asChild><Button><Download />Tải về</Button></PopoverTrigger>
      <PopoverContent align="end">
        <a className={item} href={`/api/schedule/${project}/export?format=xml`} download><Download className="size-4" />MS Project (.xml)</a>
        <a className={item} href={`/api/schedule/${project}/export?format=xlsx`} download><FileSpreadsheet className="size-4" />Excel (.xlsx)</a>
      </PopoverContent>
    </Popover>
  );
}

const days = (n: number | null) => (n === null ? EMPTY : `${n} ngày`);

function TaskList({ project, overview, canEdit, onChanged, phase, onClearPhase, focus, onClearFocus, openId }: {
  project: string; overview: Overview; canEdit: boolean; onChanged: () => void; phase: Track | null; onClearPhase: () => void; focus: Focus | null; onClearFocus: () => void; openId: string | null;
}) {
  const list = useList<PlanRow>(`/api/schedule/${project}/tasks`, { id: 'sortOrder', dir: 'asc' }, { track: phase ?? undefined, ...focus });
  const ownerTitle = focus?.owner ? overview.tasks.find((t) => t.ownerPosition === focus.owner)?.ownerTitle ?? focus.owner : null;
  const focusLabel = focus && [focus.lot && `Gói ${focus.lot}`, ownerTitle, focus.due && DUE_LABEL[focus.due]].filter(Boolean).join(' · ');
  const [open, setOpen] = useState<PlanRow | 'new' | null>(null);
  const [picking, setPicking] = useState<PlanRow | null>(null);
  const changed = () => { list.reload(); onChanged(); };
  // Keyed on the link only: a reload after saving must not open the line again.
  useEffect(() => {
    const row = openId && canEdit ? overview.tasks.find((t) => t.id === openId) : undefined;
    if (row) setOpen(row);
  }, [openId]);

  const columns: Column<PlanRow>[] = [
    { id: 'wbs', header: 'STT', kind: 'code', value: (t) => t.wbs },
    {
      id: 'name', header: 'Công việc', cell: (t) => (
        <span className={t.summary ? 'flex items-center gap-1.5 font-semibold text-navy' : 'flex items-center gap-1.5 text-text-2'} style={{ paddingLeft: `${t.depth * 1.25}rem` }}>
          {t.milestone && <Diamond className="size-3.5 shrink-0 fill-current text-violet" aria-label="Mốc" />}
          <span className="truncate" title={t.name}>{t.name}</span>
        </span>
      ),
    },
    { id: 'duration', header: 'Thời lượng', kind: 'number', cell: (t) => (t.milestone ? 'Mốc' : days(t.duration)) },
    { id: 'startsOn', header: 'Bắt đầu', kind: 'date', value: (t) => t.startsOn },
    { id: 'endsOn', header: 'Kết thúc', kind: 'date', value: (t) => t.endsOn },
    { id: 'links', header: 'Việc trước', kind: 'code', value: (t) => t.links.map(linkText).join(', ') || null },
    { id: 'owner', header: 'Phụ trách', value: (t) => t.ownerTitle ?? t.ownerPosition },
    { id: 'progress', header: 'Thực tế / KH', kind: 'number', cell: (t) => (t.startsOn ? `${percent(t.progress)} / ${percent(t.plannedNow)}` : EMPTY) },
    {
      id: 'state', header: 'Tình trạng', kind: 'status', cell: (t) => (
        <span className="flex gap-1">
          <Badge tone={STATE_TONE[t.state]}>{STATE_LABEL[t.state]}</Badge>
          {t.timing?.critical && t.state !== 'done' && <Badge tone="danger">Găng</Badge>}
        </span>
      ),
    },
  ];
  const withActions = withRowActions(columns, canEdit, {
    onEdit: setOpen,
    onDelete: (t) => api(`/api/schedule/tasks/${t.id}`, { method: 'DELETE' }),
    deleteQuestion: (t) => `Xoá «${t.name}»${t.summary ? ' cùng các dòng bên dưới' : ''}?`,
    onDeleted: changed,
  });

  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withActions}
        rows={list.rows}
        rowKey={(t) => t.id}
        loading={list.loading}
        onRowClick={canEdit ? setOpen : undefined}
        search={{ ...list.search, placeholder: 'Tìm số thứ tự, công việc, mã công trình…' }}
        filters={[
          ...(phase ? [] : [{ id: 'track', label: 'Giai đoạn', options: TRACK_OPTIONS, ...list.filter('track') }]),
          { id: 'state', label: 'Tình trạng', options: STATE_OPTIONS, ...list.filter('state') },
        ]}
        actions={
          <>
            {phase && <Button size="sm" variant="ghost" onClick={onClearPhase}>{TRACK_LABEL[phase]}<X /></Button>}
            {focusLabel && <Button size="sm" variant="ghost" onClick={onClearFocus}>{focusLabel}<X /></Button>}
            {canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm công việc</Button>}
          </>
        }
        paging={list.paging}
        emptyText="Không có công việc nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && (
          <TaskForm
            project={project}
            row={open === 'new' ? null : open}
            all={overview.tasks}
            onPickItems={open !== 'new' && open.track === 'CONSTRUCTION' && open.depth === 0 ? () => { setPicking(open); setOpen(null); } : undefined}
            onDone={() => { setOpen(null); changed(); }}
          />
        )}
      </Sheet>
      <Sheet open={!!picking} onOpenChange={(v) => !v && setPicking(null)}>
        {picking && <ItemPicker project={project} parent={picking} have={overview.tasks.filter((t) => t.parentId === picking.id).map((t) => t.itemCode ?? '')} onDone={() => { setPicking(null); changed(); }} />}
      </Sheet>
    </>
  );
}

interface LinkDraft { id: string; type: LinkType; lag: string }

/** Ids above and below a line: neither can be its predecessor. */
function family(all: PlanRow[], id: string) {
  const below = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of all) if (t.parentId && below.has(t.parentId) && !below.has(t.id)) { below.add(t.id); grew = true; }
  }
  for (let p = all.find((t) => t.id === id)?.parentId; p; p = all.find((t) => t.id === p)?.parentId ?? null) below.add(p);
  return below;
}

export function TaskForm({ project, row, all, onPickItems, onDone }: { project: string; row: PlanRow | null; all: PlanRow[]; onPickItems?: () => void; onDone: () => void }) {
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { void loadSeats().then((s) => setSeats(seatOptions(s)), () => undefined); }, []);
  const [form, setForm] = useState({
    name: row?.name ?? '', track: row?.track ?? ('CONSTRUCTION' as Track), ownerPosition: row?.ownerPosition ?? '',
    duration: row?.duration === null || row?.duration === undefined || row.summary ? '' : String(row.duration),
    constraintOn: row?.constraintOn ?? '', milestone: row?.milestone ?? false,
    weight: row?.weight === null || row?.weight === undefined ? '' : String(row.weight),
  });
  const [links, setLinks] = useState<LinkDraft[]>((row?.links ?? []).map((k) => ({ id: k.id, type: k.type, lag: String(k.lag) })));
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const blocked = row ? family(all, row.id) : new Set<string>();
  const others: Option[] = all.filter((t) => !blocked.has(t.id)).map((t) => ({ value: t.id, label: `${t.wbs} · ${t.name}` }));
  const summary = !!row?.summary;
  const lagOk = links.every((k) => /^-?\d+$/.test(k.lag.trim() || '0'));
  const body = {
    name: form.name, ownerPosition: form.ownerPosition || null, constraintOn: form.constraintOn || null,
    links: links.filter((k) => k.id).map((k) => ({ id: k.id, type: k.type, lag: Number(k.lag.trim() || '0') })),
    ...(!summary && {
      milestone: form.milestone,
      duration: form.milestone ? 0 : form.duration.trim() ? Number(form.duration) : null,
      weight: form.weight === '' ? null : Number(form.weight.replace(',', '.')),
    }),
  };
  const t = row?.timing;
  return (
    <RecordSheet
      title={row ? `${row.wbs} · ${row.name}` : 'Thêm công việc'}
      description={row ? `${TRACK_LABEL[row.track]}${row.workName ? ` · ${row.workName}` : ''}` : undefined}
      size="lg"
      canSave={!!form.name.trim() && lagOk && (form.milestone || !form.duration.trim() || /^\d+$/.test(form.duration.trim()))}
      onSave={() => (row ? api(`/api/schedule/tasks/${row.id}`, { method: 'PATCH', body }) : api(`/api/schedule/${project}/tasks`, { method: 'POST', body: { ...body, track: form.track } }))}
      saved={row ? 'Đã lưu công việc' : 'Đã thêm công việc'}
      actions={onPickItems && <Button onClick={onPickItems}><ListPlus />Thêm hạng mục</Button>}
      onDone={onDone}
    >
      {row?.startsOn && (
        <p className="rounded-md bg-surface px-3 py-2 text-sm text-text-2">
          {vnDate(row.startsOn)} → {vnDate(row.endsOn)}
          {t && (t.critical ? ' · nằm trên đường găng' : ` · được trễ ${t.float} ngày làm việc`)}
          {row.actualStart && ` · thực tế bắt đầu ${vnDate(row.actualStart)}`}
          {row.actualFinish && `, xong ${vnDate(row.actualFinish)}`}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Tên công việc" htmlFor="name"><Input id="name" autoFocus={!row} value={form.name} onChange={(e) => set('name', e.target.value)} /></Field></div>
        {!row && <Field label="Nhóm" htmlFor="track"><Select id="track" value={form.track} options={TRACK_OPTIONS} onChange={(v) => set('track', v as Track)} /></Field>}
        <Field label="Vị trí phụ trách" htmlFor="owner"><Select id="owner" value={form.ownerPosition} options={[{ value: '', label: 'Chưa giao' }, ...seats]} onChange={(v) => set('ownerPosition', v)} /></Field>
        {!summary && !form.milestone && (
          <Field label="Thời lượng (ngày làm việc)" htmlFor="duration"><Input id="duration" inputMode="numeric" value={form.duration} onChange={(e) => set('duration', e.target.value.replace(/\D/g, ''))} /></Field>
        )}
        <Field label="Bắt đầu không sớm hơn" htmlFor="constraintOn"><DatePicker id="constraintOn" value={form.constraintOn} clearable onChange={(v) => set('constraintOn', v)} /></Field>
        {!summary && <div className="flex items-end pb-2"><Checkbox checked={form.milestone} onChange={(v) => set('milestone', v)}>Là mốc</Checkbox></div>}
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-navy">Việc trước</span>
        {links.map((k, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_12rem_5rem_auto]">
            <Select aria-label="Việc trước" value={k.id} options={others} placeholder="Chọn việc" onChange={(v) => setLinks(links.map((x, j) => (j === i ? { ...x, id: v } : x)))} />
            <Button size="icon" variant="ghost" aria-label="Bỏ việc trước" className="sm:order-last" onClick={() => setLinks(links.filter((_, j) => j !== i))}><X /></Button>
            <Select aria-label="Kiểu liên kết" value={k.type} options={LINK_OPTIONS} onChange={(v) => setLinks(links.map((x, j) => (j === i ? { ...x, type: v as LinkType } : x)))} />
            <Input aria-label="Trễ (ngày)" title="Trễ (ngày)" inputMode="numeric" value={k.lag} placeholder="Trễ (ngày)" onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, lag: e.target.value.replace(/[^\d-]/g, '') } : x)))} />
          </div>
        ))}
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setLinks([...links, { id: '', type: 'FS', lag: '0' }])}><Plus />Thêm việc trước</Button>
      </div>
      {!summary && <Field label="Tỷ trọng trong tiến độ (để trống: theo số ngày)" htmlFor="weight"><Input id="weight" inputMode="decimal" value={form.weight} onChange={(e) => set('weight', e.target.value)} /></Field>}
    </RecordSheet>
  );
}

interface Item { code: string; name: string }

function ItemPicker({ project, parent, have, onDone }: { project: string; parent: PlanRow; have: string[]; onDone: () => void }) {
  const [items, setItems] = useState<Option[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    void api<{ items: Item[] }>('/api/standard-items?active=true&size=100').then((p) => setItems(p.items.filter((i) => !have.includes(i.code)).map((i) => ({ value: i.code, label: i.name, hint: i.code }))), () => undefined);
  }, [have]);
  return (
    <RecordSheet
      title="Thêm hạng mục"
      description={parent.name}
      canSave={picked.length > 0}
      onSave={() => api(`/api/schedule/${project}/items`, { method: 'POST', body: { parentId: parent.id, itemCodes: picked } })}
      saved={`Đã thêm ${picked.length} hạng mục`}
      actions={<Button onClick={() => setPicked(items.map((i) => i.value))}><ListPlus />Chọn tất cả</Button>}
      onDone={onDone}
    >
      <Field label="Hạng mục từ thư viện chuẩn" htmlFor="items"><MultiSelect id="items" value={picked} options={items} onChange={setPicked} placeholder="Chọn hạng mục…" /></Field>
    </RecordSheet>
  );
}

/** Dates every undated line from the usual durations and links, starting on one day PMO picks. */
function LayOutForm({ project, today, onDone }: { project: string; today: string; onDone: () => void }) {
  const [startsOn, setStartsOn] = useState(today);
  return (
    <RecordSheet
      title="Xếp lịch dự kiến"
      description="Dòng đã có thời lượng, việc trước hay ngày bắt đầu giữ nguyên."
      canSave={!!startsOn}
      onSave={() => api(`/api/schedule/${project}/lay-out`, { method: 'POST', body: { startsOn } })}
      saved="Đã xếp lịch"
      onDone={onDone}
    >
      <Field label="Bắt đầu từ ngày" htmlFor="layStart"><DatePicker id="layStart" value={startsOn} onChange={setStartsOn} /></Field>
    </RecordSheet>
  );
}

interface ImportPreview { lines: number; milestones: number; current: number; added: number; dropped: number; unowned: number; first: string[] }

/** Read the file first and show what changes; replacing the plan is a second, confirmed step. */
function ImportForm({ project, replacing, onDone }: { project: string; replacing: boolean; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const send = (preview: boolean) => {
    const data = new FormData();
    data.append('file', file!);
    return api<ImportPreview>(`/api/schedule/${project}/import${preview ? '?preview=true' : ''}`, { method: 'POST', body: data });
  };
  const read = async () => {
    setBusy(true);
    try { setSeen(await send(true)); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <RecordSheet
      title="Nhập kế hoạch từ file"
      description={replacing ? 'Kế hoạch hiện tại sẽ được thay toàn bộ sau khi xem trước.' : undefined}
      canSave={!!file && !!seen}
      onSave={async () => {
        if (replacing && !(await confirm(`Thay ${seen!.current} việc hiện có bằng ${seen!.lines} việc trong tệp?`, { confirmLabel: 'Thay kế hoạch' }))) throw new Error('');
        return send(false);
      }}
      saveLabel={replacing ? 'Thay kế hoạch' : 'Nhập kế hoạch'}
      saved="Đã nhập kế hoạch"
      onDone={onDone}
    >
      <Field label="Tệp MS Project (.xml) hoặc Excel (.xlsx)" htmlFor="planFile">
        <FilePicker id="planFile" accept=".xml,.xlsx" file={file} onChange={(f) => { setFile(f); setSeen(null); }} />
      </Field>
      <p className="text-sm text-muted">Tệp Excel dùng đúng mẫu của nút «Excel» trên màn này: tải kế hoạch về, sửa, rồi nạp lại.</p>
      {file && !seen && <div><Button disabled={busy} onClick={read}>Đọc tệp, xem trước</Button></div>}
      {seen && (
        <div className="rounded-lg border border-border bg-surface-2 p-3 text-sm">
          <p><b>{seen.lines}</b> việc trong tệp ({seen.milestones} mốc). Kế hoạch hiện có <b>{seen.current}</b> việc.</p>
          {replacing && <p>Thêm <b>{seen.added}</b> việc mới, bỏ <b>{seen.dropped}</b> việc không còn trong tệp; các việc trùng tên được tạo lại.</p>}
          {seen.unowned > 0 && <p className="text-warning">{seen.unowned} việc ghi người phụ trách không khớp vị trí nào, sẽ để trống.</p>}
          <p className="mt-1 text-muted">Bắt đầu bằng: {seen.first.join('; ')}</p>
        </div>
      )}
    </RecordSheet>
  );
}
