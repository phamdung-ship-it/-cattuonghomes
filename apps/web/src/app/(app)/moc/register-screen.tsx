'use client';

import { api, Badge, Button, Card, cn, DataTable, DatePicker, downloadXlsx, fold, PageHeader, RowAction, Select, Skeleton, StatCard, Tabs, toast, useData, type Column, type Sort } from '@home/ui';
import { CircleCheck, ExternalLink, FileDown, Gavel, ListPlus, RefreshCw, Target, TriangleAlert } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { PHASES } from '@/lib/legal-plan';
import { COLOR, type Color, type Milestone } from '@/lib/milestones';
import { useProject, vnDate } from '@/lib/schedule';
import { MilestonesScreen } from './milestones-screen';

interface Data { today: string; wbs: { code: string; name: string; version: number } | null; milestones: Milestone[]; canEdit: boolean; canUpdate: boolean }
type View = 'table' | 'timeline' | 'plan';
const VIEWS: { value: View; label: string }[] = [{ value: 'table', label: 'Bảng' }, { value: 'timeline', label: 'Dòng thời gian' }, { value: 'plan', label: 'Mốc kế hoạch thi công' }];
/** Their quick filters, one «Tình huống» filter instead of a row of chips; «Mốc găng» was a toggle. */
const CHIPS: { key: string; label: string; test: (m: Milestone, today: string) => boolean }[] = [
  { key: 'due', label: 'Thuộc kỳ đánh giá', test: (m) => m.due },
  { key: 'missing', label: 'Thiếu dữ liệu', test: (m) => m.applicable && !m.complete },
  { key: 'legal', label: 'Quá hạn luật định', test: (m) => m.overdueLegal },
  { key: 'concept', label: 'Đến hạn theo Concept', test: (m, t) => !!m.plannedOn && m.plannedOn <= t && m.status !== 'DONE' },
  { key: 'next30', label: '30 ngày tới', test: (m, t) => !!m.plannedOn && m.plannedOn >= t && Date.parse(m.plannedOn) - Date.parse(t) <= 30 * 864e5 },
  { key: 'critical', label: 'Mốc găng', test: (m) => m.critical },
];
const d = (v: string | null) => (v ? vnDate(v) : '—');
const COUNTS: [Color | 'NA', string][] = [['RED', 'Đỏ'], ['YELLOW', 'Vàng'], ['NO_DATA', 'Chưa có dữ liệu'], ['GREEN', 'Đúng kế hoạch'], ['DONE', 'Hoàn thành'], ['NOT_DUE', 'Chưa thuộc kỳ đánh giá'], ['NA', 'Không áp dụng']];
const inCount = (m: Milestone, c: Color | 'NA') => (c === 'NA' ? !m.applicable : m.applicable && m.color === c);

/** Four cards that answer «what needs me»; each narrows the list, a second click clears it. The seven colours stay in the «Màu» filter. */
const CARDS: { key: string; label: string; icon: typeof Target; test: (m: Milestone) => boolean }[] = [
  { key: 'risk', label: 'Trễ hoặc có nguy cơ trễ', icon: TriangleAlert, test: (m) => m.applicable && (m.color === 'RED' || m.color === 'YELLOW') },
  { key: 'overdue', label: 'Quá hạn luật định, cam kết', icon: Gavel, test: (m) => m.overdueLegal || m.overdueCommit },
  { key: 'due', label: 'Thuộc kỳ đánh giá', icon: Target, test: (m) => m.due },
  { key: 'done', label: 'Hoàn thành', icon: CircleCheck, test: (m) => m.applicable && m.color === 'DONE' },
];

function SummaryCards({ list, picked, onPick }: { list: Milestone[]; picked?: string; onPick?: (k: string) => void }) {
  const n = (t: (m: Milestone) => boolean) => list.filter(t).length;
  const applicable = n((m) => m.applicable);
  const hint: Record<string, string> = {
    risk: `${n((m) => m.applicable && m.color === 'RED')} đỏ · ${n((m) => m.applicable && m.color === 'YELLOW')} vàng`,
    overdue: `${n((m) => m.overdueLegal)} luật định · ${n((m) => m.overdueCommit)} cam kết`,
    due: `${n((m) => m.due && m.applicable && !m.complete)} mốc thiếu dữ liệu`,
    done: `trên ${applicable} mốc áp dụng`,
  };
  const tone = (k: string, v: number) => (k === 'done' ? 'success' : k === 'due' ? 'info' : v ? 'danger' : 'success');
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {CARDS.map((c) => { const v = n(c.test); return <StatCard key={c.key} label={c.label} value={String(v)} hint={hint[c.key]} icon={c.icon} tone={tone(c.key, v)} active={picked === c.key} onClick={onPick && (() => onPick(c.key))} />; })}
    </div>
  );
}

/** SCR-T1-03 «Danh sách mốc» with the timeline view (MN-44); our plan's construction milestones stay a third view. */
export function MilestoneRegister() {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = (VIEWS.find((v) => v.value === params.get('xem')?.replace('dong-thoi-gian', 'timeline').replace('ke-hoach', 'plan'))?.value ?? 'table') as View;
  const pick = (v: View) => { const n = new URLSearchParams(params); if (v === 'table') n.delete('xem'); else n.set('xem', v === 'timeline' ? 'dong-thoi-gian' : 'ke-hoach'); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const base = project.code ? `/api/projects/${project.code}/milestones` : null;
  const { data, reload } = useData<Data>(base);
  return (
    <>
      <PageHeader title="Danh sách mốc" description={data ? `Mốc áp dụng theo ${data.wbs ? `${data.wbs.name}` : 'danh sách mốc thư viện'} · 3 loại ngày: Concept dự án, dự báo, thực tế` : undefined}
        actions={<>
          {/* One tab row on the screen: the view switch is a toolbar choice, not a second row of tabs. Our plan's milestones (?xem=ke-hoach) are reachable by link only. */}
          <div className="w-44"><Select aria-label="Cách xem" value={view} options={VIEWS.filter((v) => v.value !== 'plan' || view === 'plan')} onChange={(v) => pick(v as View)} /></div>
          {view === 'table' && data?.canEdit && base && <Button size="sm" onClick={async () => { try { const r = await api<{ added: number }>(`${base}/apply-library`, { method: 'POST' }); toast.success(`Đã thêm ${r.added} mốc thư viện`); reload(); } catch (e) { toast.error((e as Error).message); } }}><ListPlus />Áp danh sách mốc thư viện</Button>}
        </>} />
      <ScreenTabs />
      {view === 'plan' ? <MilestonesScreen bare /> : !data ? <Skeleton className="h-96" /> : view === 'timeline' ? <Timeline data={data} /> : <Table data={data} />}
    </>
  );
}

function Table({ data }: { data: Data }) {
  const project = useProject();
  const router = useRouter();
  const [card, setCard] = useState('');
  const [chips, setChips] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [phase, setPhase] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const [owner, setOwner] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const t = data.today;
  const rows = useMemo(() => {
    const term = fold(q.trim());
    const cardTest = CARDS.find((c) => c.key === card)?.test;
    const L = data.milestones.filter((m) => (!cardTest || cardTest(m)) && (!colors.length || colors.some((c) => inCount(m, c as Color | 'NA'))) && chips.every((c) => CHIPS.find((x) => x.key === c)!.test(m, t))
      && (!phase.length || phase.includes(m.phase)) && (!status.length || status.includes(m.status))
      && (!owner.length || owner.includes(m.owner ?? '')) && (!term || fold(`${m.code} ${m.name} ${m.defCode}`).includes(term)));
    // Loaded whole, so the one sortable column («Lệch», the old «Quá hạn nhiều nhất» toggle) sorts here.
    return sort?.id === 'slip' ? [...L].sort((a, b) => ((a.slip ?? -1e9) - (b.slip ?? -1e9)) * (sort.dir === 'asc' ? 1 : -1)) : L;
  }, [data, card, chips, colors, q, phase, status, owner, sort, t]);
  const open = (m: Milestone) => router.push(`/moc/${m.id}?project=${project.code}`);
  const columns: Column<Milestone>[] = [
    { id: 'name', header: 'Mốc', value: (m) => `${m.code} ${m.name}`, cell: (m) => (
      <div className="min-w-0" title={`${m.code} ${m.name}`}>
        <div className="truncate"><b className="text-navy">{m.code}</b> {m.name}</div>
        <div className="flex flex-wrap gap-1">{m.critical && <Badge tone="danger">Găng {m.criticalOrder}</Badge>}{m.allowBatches && <Badge tone="neutral">đợt {m.batch}</Badge>}{m.gates.filter((g) => /^G\d/.test(g)).map((g) => <Badge key={g} tone="violet">cổng {g.slice(0, 2)}</Badge>)}</div>
      </div>
    ) },
    { id: 'planned', header: 'Concept dự án', kind: 'date', value: (m) => d(m.plannedOn) },
    { id: 'forecast', header: 'Dự báo', kind: 'date', value: (m) => (m.status === 'DONE' ? '= thực tế' : d(m.forecastOn)) },
    { id: 'actual', header: 'Thực tế', kind: 'date', value: (m) => d(m.actualOn) },
    { id: 'slip', header: 'Lệch (ngày)', kind: 'number', sortable: true, value: (m) => (m.slip === null ? null : m.slip > 0 ? `+${m.slip}` : String(m.slip)) },
    // The one place the colour reads: the colour's own words, which already name an overdue legal or committed date.
    { id: 'color', header: 'Tình trạng', kind: 'status', filter: false, value: (m) => (m.applicable ? COLOR[m.color].label : 'Không áp dụng'), cell: (m) => <Badge tone={COLOR[m.color].tone}>{m.color === 'RED' || m.color === 'YELLOW' ? m.text.replace(/^Có nguy cơ trễ — /, '') : COLOR[m.color].label}</Badge> },
    { id: 'owner', header: 'Phụ trách', optional: true, value: (m) => m.owner },
    { id: 'status', header: 'Bước thực hiện', hidden: true, value: (m) => m.statusLabel },
    { id: 'overdue', header: 'Quá hạn', hidden: true, value: (m) => (m.overdueLegal ? 'Luật định' : m.overdueCommit ? 'Cam kết' : null) },
    { id: 'legal', header: 'Hạn luật định', kind: 'date', hidden: true, value: (m) => (m.legalDeadline ? vnDate(m.legalDeadline) : null) },
    { id: 'proof', header: 'Văn bản chứng minh', hidden: true, value: (m) => (m.proof ? `${m.proof.label}${m.proof.pending ? ' (chờ kiểm tra)' : ''}` : null) },
    { id: 'updated', header: 'Cập nhật cuối', kind: 'date', hidden: true, value: (m) => (m.lastUpdateAt ? vnDate(m.lastUpdateAt.slice(0, 10)) : null) },
    { id: 'rel', header: 'Độ tin cậy', hidden: true, value: (m) => (m.reliability === 'NHAP_TRUC_TIEP' ? null : m.reliability) },
    { id: 'phase', header: 'Giai đoạn', hidden: true, value: (m) => PHASES.find((p) => p.value === m.phase)?.label ?? m.phase },
    { id: 'act', header: '', kind: 'actions', cell: (m) => <RowAction label="Mở mốc" icon={<ExternalLink />} onClick={() => open(m)} /> },
  ];
  const exportXlsx = () => downloadXlsx('Danh-sach-moc', ['Mã mốc', 'Tên', 'Giai đoạn', 'Găng', 'Concept dự án', 'Dự báo', 'Thực tế', 'Lệch', 'Màu', 'Trạng thái', 'Hạn luật định', 'Văn bản chứng minh', 'Phụ trách'],
    rows.map((m) => [m.code, m.name, PHASES.find((p) => p.value === m.phase)?.label ?? m.phase, m.critical ? `Găng ${m.criticalOrder}` : '', m.plannedOn ? vnDate(m.plannedOn) : '', m.forecastOn ? vnDate(m.forecastOn) : '', m.actualOn ? vnDate(m.actualOn) : '', m.slip, COLOR[m.color].label, m.statusLabel, m.legalDeadline ? vnDate(m.legalDeadline) : '', m.proof?.label ?? '', m.owner ?? '']));
  const owners = [...new Set(data.milestones.map((m) => m.owner).filter(Boolean))] as string[];
  const toUpdate = () => router.push(`/tien-do/cap-nhat?project=${project.code}&moc=${[...picked].join(',')}`);
  const count = (test: (m: Milestone) => boolean) => data.milestones.filter(test).length;
  return (
    <>
      <SummaryCards list={data.milestones} picked={card} onPick={(k) => setCard((x) => (x === k ? '' : k))} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={rows} rowKey={(m) => m.id} onRowClick={open} paging="local"
        sort={sort} onSortChange={setSort}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tên mốc…' }}
        filters={[
          { id: 'chips', label: 'Tình huống', options: CHIPS.map((c) => ({ value: c.key, label: `${c.label} · ${count((m) => c.test(m, t))}` })), value: chips, onChange: setChips },
          { id: 'color', label: 'Màu', options: COUNTS.map(([c, label]) => ({ value: c, label: `${label} · ${count((m) => inCount(m, c))}` })), value: colors, onChange: setColors },
          { id: 'phase', label: 'Giai đoạn', options: PHASES, value: phase, onChange: setPhase },
          { id: 'status', label: 'Bước thực hiện', options: [...new Map(data.milestones.map((m) => [m.status, m.statusLabel])).entries()].map(([value, label]) => ({ value, label })), value: status, onChange: setStatus },
          { id: 'owner', label: 'Phụ trách', options: owners.map((o) => ({ value: o, label: o })), value: owner, onChange: setOwner },
        ]}
        selection={data.canUpdate ? { selected: picked, onChange: setPicked } : undefined}
        actions={<div className="flex items-center gap-2">
          {picked.size > 0 && <Button size="sm" variant="primary" onClick={toUpdate}><RefreshCw />Tạo lần cập nhật ({picked.size})</Button>}
          <Button size="sm" onClick={exportXlsx}><FileDown />Xuất Excel</Button>
        </div>}
        emptyText="Không có mốc nào khớp bộ lọc" />
    </>
  );
}

type Scale = 'week' | 'month' | 'quarter';
const PX: Record<Scale, number> = { week: 12, month: 3, quarter: 1.2 };
const LABEL = 300;
const ROMAN = ['I', 'II', 'III', 'IV'];

/** The short state the customer's timeline writes beside each milestone. */
function state(m: Milestone): { text: string; tone: 'success' | 'danger' | 'warning' | 'neutral' } | null {
  if (m.status === 'DONE' && m.actualOn) return { text: `Hoàn thành ${vnDate(m.actualOn)}`, tone: 'success' };
  if (m.overdueLegal && m.legalDeadline) return { text: `Quá hạn luật định ${vnDate(m.legalDeadline)}`, tone: 'danger' };
  if (m.color === 'RED') return { text: 'Trễ', tone: 'danger' };
  if (m.color === 'YELLOW') return { text: 'Có nguy cơ trễ', tone: 'warning' };
  return null;
}

/** MN-44: milestones on a time scale, one lane per phase, with Concept, forecast and actual markers. */
function Timeline({ data }: { data: Data }) {
  const project = useProject();
  const router = useRouter();
  const [scale, setScale] = useState<Scale>('quarter');
  const [on, setOn] = useState(data.today);
  const [phase, setPhase] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const shown = data.milestones.filter((m) => !phase || m.phase === phase);
  const exportXlsx = () => downloadXlsx('Dong-thoi-gian-moc', ['Mã mốc', 'Tên mốc', 'Giai đoạn', 'Concept', 'Dự báo', 'Thực tế', 'Trạng thái'],
    shown.map((m) => [m.code, m.name, PHASES.find((p) => p.value === m.phase)?.label ?? m.phase, d(m.plannedOn), d(m.forecastOn), d(m.actualOn), m.applicable ? COUNTS.find(([c]) => c === m.color)?.[1] ?? COLOR[m.color].label : 'Không áp dụng']));
  const dates = data.milestones.flatMap((m) => [m.plannedOn, m.forecastOn, m.actualOn]).filter((x): x is string => !!x).concat(data.today).sort();
  const from = dates.length ? `${dates[0]!.slice(0, 4)}-${String(Math.floor((+dates[0]!.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}-01` : data.today;
  const to = dates.at(-1) ?? data.today;
  const px = PX[scale];
  const x = (v: string) => ((Date.parse(v) - Date.parse(from)) / 864e5) * px;
  // Old milestones go back years; open on today like theirs, the past is a scroll away.
  useEffect(() => { if (box.current) box.current.scrollLeft = Math.max(0, x(data.today) - box.current.clientWidth / 2 + LABEL); }, [scale, data.today]);
  if (dates.length < 2) return <Card className="p-6 text-sm text-muted">Chưa có ngày nào để vẽ dòng thời gian.</Card>;
  const width = x(to) + 160;
  const ticks: string[] = [];
  const step = scale === 'week' || scale === 'month' ? 1 : 3;
  for (let y = +from.slice(0, 4), m = +from.slice(5, 7); `${y}-${String(m).padStart(2, '0')}` <= to.slice(0, 7); m += step) { if (m > 12) { y++; m -= 12; } ticks.push(`${y}-${String(m).padStart(2, '0')}-01`); }
  const tick = (t: string) => (scale === 'quarter' ? `Quý ${ROMAN[Math.floor((+t.slice(5, 7) - 1) / 3)]} ${t.slice(0, 4)}` : `${t.slice(5, 7)}/${t.slice(0, 4)}`);
  return (
    <>
    <SummaryCards list={shown} />
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Dòng thời gian mốc</h3>
        <span className="flex flex-wrap items-center gap-2">
          <span className="w-52"><Select aria-label="Giai đoạn" value={phase} options={[{ value: '', label: 'Giai đoạn: tất cả' }, ...PHASES]} onChange={setPhase} /></span>
          <Tabs tabs={[{ value: 'week', label: 'Tuần' }, { value: 'month', label: 'Tháng' }, { value: 'quarter', label: 'Quý' }]} value={scale} onChange={setScale} />
          <span className="w-44"><DatePicker value={on} onChange={(v) => setOn(v || data.today)} placeholder="Ngày đánh giá" /></span>
          <Button size="sm" onClick={exportXlsx}><FileDown />Xuất Excel</Button>
        </span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rotate-45 border border-navy" />Concept dự án</span>
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full bg-warning" />Dự báo</span>
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full bg-success" />Thực tế</span>
        <span className="inline-flex items-center gap-1"><i className="h-3 w-0.5 bg-danger" />Hôm nay</span>
        {on !== data.today && <span className="inline-flex items-center gap-1"><i className="h-3 w-0.5 bg-primary" />Ngày đánh giá</span>}
      </div>
      <div ref={box} className="max-h-[560px] overflow-auto rounded-md border border-border">
        <div className="relative" style={{ width: width + LABEL }}>
          <div className="sticky top-0 z-10 flex h-8 border-b border-border bg-card text-xs text-muted">
            <span className="sticky left-0 z-10 flex w-[300px] shrink-0 items-center bg-card px-2 font-semibold">Mốc</span>
            {ticks.map((t) => <span key={t} className="absolute top-0 flex h-8 items-center border-l border-border pl-1" style={{ left: LABEL + x(t) }}>{tick(t)}</span>)}
          </div>
          {ticks.map((t) => <i key={t} className="pointer-events-none absolute bottom-0 top-8 w-px bg-border/60" style={{ left: LABEL + x(t) }} />)}
          {PHASES.filter((p) => !phase || p.value === phase).map((p) => {
            const L = data.milestones.filter((m) => m.phase === p.value && m.applicable);
            if (!L.length) return null;
            return (
              <div key={p.value} className="border-b border-border">
                <div className="sticky left-0 w-[300px] bg-surface-2 px-2 py-1 text-xs font-semibold text-navy">{p.label}</div>
                {L.map((m) => { const st = state(m); return (
                  <button key={m.id} type="button" onClick={() => router.push(`/moc/${m.id}?project=${project.code}`)} className="relative flex h-8 w-full items-center text-left hover:bg-surface-2"
                    title={`${m.defCode} ${m.name}. Concept: ${d(m.plannedOn)} Dự báo: ${d(m.forecastOn)} Thực tế: ${d(m.actualOn)}`}>
                    <span className="sticky left-0 z-[1] flex w-[300px] shrink-0 items-center gap-2 bg-card px-2 text-xs">
                      <span className="min-w-0 truncate"><b className="text-navy">{m.code}</b> {m.name}</span>
                      {st && <Badge tone={st.tone} className="shrink-0">{st.text}</Badge>}
                    </span>
                    {m.plannedOn && <i className="absolute size-2.5 rotate-45 border border-navy bg-card" style={{ left: LABEL + x(m.plannedOn) - 5 }} />}
                    {m.forecastOn && m.status !== 'DONE' && <i className={cn('absolute size-2.5 rounded-full', m.color === 'RED' ? 'bg-danger' : 'bg-warning')} style={{ left: LABEL + x(m.forecastOn) - 5 }} />}
                    {m.actualOn && <i className="absolute size-2.5 rounded-full bg-success" style={{ left: LABEL + x(m.actualOn) - 5 }} />}
                  </button>
                ); })}
              </div>
            );
          })}
          <i className="pointer-events-none absolute bottom-0 top-8 w-0.5 bg-danger" style={{ left: LABEL + x(data.today) }} />
          <span className="pointer-events-none absolute top-9 rounded bg-danger px-1.5 py-0.5 text-[11px] font-medium text-white" style={{ left: LABEL + x(data.today) + 4 }}>Hôm nay {vnDate(data.today)}</span>
          {on !== data.today && <i className="pointer-events-none absolute bottom-0 top-8 w-0.5 bg-primary" style={{ left: LABEL + x(on) }} />}
        </div>
      </div>
    </Card>
    </>
  );
}
