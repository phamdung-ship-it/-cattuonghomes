'use client';

import { Badge, Card, CardContent, CardHeader, cn, DataTable, formatMoneyShort, PageHeader, RowAction, Skeleton, StatCard, Tabs, useData, type Column } from '@home/ui';
import { BellRing, Diamond, ExternalLink, HandCoins, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ALERT_LEVEL, COLOR, type Color, type Milestone } from '@/lib/milestones';
import { APPROVAL, type DocRow } from '@/lib/register';
import { useProject, vnDate } from '@/lib/schedule';
import { BoardScreen } from './board-screen';
import { ScreenTabs } from '@/components/screen-tabs';

interface Front {
  today: string;
  info: { code: string; name: string; entity: string | null; investor: string | null; location: string | null; director: string | null; tmdt: number | null; contracts: number | null; startsOn: string | null; endsOn: string | null; works: number; lots: number; planned: number | null; actual: number | null; status: { text: string; light: Color } | null };
  kpi: { done: number; total: number; criticalDone: number; criticalTotal: number; overdue: number; overdueLegal: number; overdueCommit: number; commitment: { committed: number; tmdt: number | null; pct: number | null } | null; red: number; open: number; unassigned: number; redUnassigned: number };
  phases: { code: string; name: string; light: Color; text: string; late: number; done: number; total: number; current: boolean; milestones: string[] }[];
  attention: Milestone[];
  mine: { checks: number; approvals: number; returned: number; alerts: number };
  redAlerts: { id: string; code: string; content: string; rule: string; objectLabel: string; dueOn: string | null; assigned: boolean }[];
  openAlerts: { id: string; code: string; level: string; content: string; objectLabel: string; dueOn: string | null; assigned: boolean }[];
}
interface Lot { code: string; name: string; contractor: string | null; budget: string | null; startMonth: number; endMonth: number }
type Tab = 'overview' | 'lots' | 'docs' | 'alerts' | 'plan';

/** SCR-CM-03 «Tổng quan dự án»: phase lights, milestone KPIs, what waits on me, red alerts; our master-plan board is one tab. */
export function FrontScreen() {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (params.get('tab') ?? 'overview') as Tab;
  const pick = (t: Tab) => { const n = new URLSearchParams(params); if (t === 'overview') n.delete('tab'); else n.set('tab', t); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const { data: f } = useData<Front>(project.code ? `/api/projects/${project.code}/front` : null);
  const { data: box } = useData<{ counts: Record<string, number> }>('/api/my-box');
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'overview', label: 'Tổng quan' }, { value: 'lots', label: 'Gói thầu' }, { value: 'docs', label: 'Hồ sơ' },
    { value: 'alerts', label: 'Cảnh báo', count: f?.openAlerts.length },
    // Our master-plan board is not on their screen: it opens only from a link (?tab=plan).
    ...(tab === 'plan' ? [{ value: 'plan' as Tab, label: 'Kế hoạch tổng thể' }] : []),
  ];
  const q = `?project=${project.code}`;
  return (
    <>
      <PageHeader title="Tổng quan dự án" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {f && <ProjectCard f={f} />}
      <Tabs className="mb-4" tabs={tabs} value={tab} onChange={pick} />
      {tab === 'plan' ? <BoardScreen bare /> : !f ? <Skeleton className="h-96" /> : (
        <>
          {tab === 'overview' && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <StatCard label="Mốc đã hoàn thành" value={`${f.kpi.done}/${f.kpi.total}`} hint={`Mốc găng đạt ${f.kpi.criticalDone}/${f.kpi.criticalTotal}`} icon={Diamond} tone="success" onClick={() => router.push(`/tien-do${q}`)} />
                <StatCard label="Mốc quá hạn" value={String(f.kpi.overdue)} hint={`${f.kpi.overdueLegal} quá hạn luật định · ${f.kpi.overdueCommit} quá hạn ngày cam kết`} icon={TriangleAlert} tone={f.kpi.overdue ? 'danger' : 'success'} onClick={() => router.push(`/moc${q}`)} />
                <StatCard label="Cam kết / TMĐT" value={f.kpi.commitment ? (f.kpi.commitment.pct === null ? '—' : `${f.kpi.commitment.pct.toLocaleString('vi-VN')}%`) : 'Hạn chế'} hint={f.kpi.commitment ? `${formatMoneyShort(f.kpi.commitment.committed)}${f.kpi.commitment.tmdt ? ` / ${formatMoneyShort(f.kpi.commitment.tmdt)}` : ' · chưa có TMĐT'}` : 'Hạn chế — không hiển thị giá'} icon={HandCoins} tone="info" />
                <StatCard label="Cảnh báo Đỏ" value={String(f.kpi.red)} hint={f.kpi.unassigned ? `${f.kpi.unassigned} cảnh báo chưa giao` : 'cảnh báo đang mở'} icon={BellRing} tone={f.kpi.red ? 'danger' : 'success'} onClick={() => router.push(`/canh-bao-du-an${q}`)} />
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card className="lg:col-span-2"><CardHeader title="Mốc găng và mốc cần chú ý" description="Mốc găng, mốc quá hạn hoặc sắp đến hạn" actions={<Link href={`/tien-do${q}`} className="text-sm text-primary hover:underline">Xem đủ ở Tiến trình</Link>} /><CardContent className="p-0">
                  {/* short list: at most twelve milestones. read only: a row opens the milestone. */}
                  <DataTable
                    columns={[
                      { id: 'code', header: 'Mốc', cell: (m) => <span className="flex items-center gap-2"><span className={cn('size-2.5 shrink-0 rounded-full', COLOR[m.color].bar)} /><span><b className="text-navy">{m.code}</b> {m.name}</span></span>, value: (m) => `${m.code} ${m.name}` },
                      { id: 'phase', header: 'Giai đoạn', value: (m) => f.phases.find((p) => p.code === m.phase)?.name ?? m.phase },
                      { id: 'critical', header: 'Găng', value: (m) => (m.critical ? `Găng ${m.criticalOrder ?? ''}`.trim() : null) },
                      { id: 'planned', header: 'Kế hoạch', kind: 'date', value: (m) => vnDate(m.plannedOn) },
                      { id: 'forecast', header: 'Dự báo', kind: 'date', value: (m) => vnDate(m.forecastOn) },
                      { id: 'actual', header: 'Thực tế', kind: 'date', value: (m) => vnDate(m.actualOn) },
                      { id: 'state', header: 'Trạng thái', kind: 'status', filter: false, value: (m) => COLOR[m.color].label, cell: (m) => <Badge tone={COLOR[m.color].tone}>{m.statusLabel || COLOR[m.color].label}</Badge> },
                    ]}
                    rows={f.attention}
                    rowKey={(m) => m.id}
                    onRowClick={(m) => router.push(`/moc/${m.id}${q}`)}
                    emptyText="Không có mốc cần chú ý."
                  />
                  <p className="px-4 py-2 text-xs text-muted">«—» là chưa có giá trị: kế hoạch theo Concept dự án, dự báo theo cập nhật tiến độ, thực tế khi có văn bản chứng minh.</p>
                </CardContent></Card>
                <Card><CardHeader title="Cảnh báo mức Đỏ của dự án" description={`${f.kpi.red} cảnh báo Đỏ · ${f.kpi.open} cảnh báo đang mở`} actions={<Link href={`/canh-bao-du-an${q}`} className="text-sm text-primary hover:underline">Xem tất cả</Link>} /><CardContent className="flex flex-col gap-1 pt-0">
                  {f.kpi.redUnassigned > 0 && <span className="mb-2 w-fit"><Badge tone="warning">{f.kpi.redUnassigned} Chưa giao</Badge></span>}
                  {f.redAlerts.length ? f.redAlerts.map((a) => (
                    <Link key={a.id} href={`/canh-bao-du-an${q}&id=${a.id}`} className="flex items-start gap-3 border-b border-border py-2 text-sm last:border-0 hover:bg-surface-2">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-danger/10 text-danger"><TriangleAlert className="size-4" /></span>
                      <span className="min-w-0"><b className="block text-navy">{a.rule}</b><span className="block truncate text-xs text-muted">{[a.objectLabel || a.content, 'Đỏ', a.dueOn && `hạn ${vnDate(a.dueOn)}`].filter(Boolean).join(' · ')}</span></span>
                    </Link>
                  )) : <p className="text-sm text-muted">Không có cảnh báo Đỏ đang mở.</p>}
                </CardContent></Card>
                <Card><CardHeader title="Việc chờ tôi" description="Cùng số với Hộp việc" /><CardContent className="flex flex-col pt-0 text-sm">
                  {([['giao-toi', 'Việc được giao'], ['cho-kiem-tra', 'Chờ tôi kiểm tra'], ['cho-duyet', 'Chờ tôi duyệt'], ['tra-lai', 'Bị trả lại cho tôi'], ['de-xuat-ai', 'Đề xuất AI chờ tôi'], ['canh-bao', 'Cảnh báo giao tôi']] as const).map(([k, label]) => (
                    <Link key={k} href={`/hop-viec?tab=${k}`} className="flex items-center justify-between border-b border-border py-2.5 last:border-0 hover:bg-surface-2"><span className="text-text-2">{label}</span><b className={box?.counts[k] ? 'text-navy' : 'text-faint'}>{box?.counts[k] ?? '—'}</b></Link>
                  ))}
                </CardContent></Card>
              </div>
              <AssignedWork project={project.code!} />
            </div>
          )}
          {tab === 'lots' && <Lots />}
          {tab === 'docs' && <Docs />}
          {tab === 'alerts' && <OpenAlerts rows={f.openAlerts} />}
        </>
      )}
    </>
  );
}

function Lots() {
  const project = useProject();
  const router = useRouter();
  const { data } = useData<{ lots: Lot[] }>(project.code ? `/api/schedule/${project.code}/board` : null);
  const columns: Column<Lot>[] = [
    { id: 'code', header: 'Gói thầu', cell: (l) => <span><b className="text-navy">{l.code}</b> {l.name}</span> },
    { id: 'contractor', header: 'Nhà thầu', value: (l) => l.contractor },
    { id: 'budget', header: 'Ngân sách', kind: 'money', value: (l) => (l.budget ? formatMoneyShort(Number(l.budget)) : null) },
    { id: 'months', header: 'Tháng kế hoạch', value: (l) => `T${l.startMonth} → T${l.endMonth}` },
    { id: 'act', header: '', kind: 'actions', cell: (l) => <RowAction label="Mở gói thầu" icon={<ExternalLink />} onClick={() => router.push(`/goi-thau?project=${project.code}&q=${l.code}`)} /> },
  ];
  // short list: a project's construction lots (G01–G09)
  return <DataTable columns={columns} rows={data?.lots} rowKey={(l) => l.code} loading={!data} onRowClick={(l) => router.push(`/goi-thau?project=${project.code}&q=${l.code}`)} emptyText="Dự án chưa có gói thầu" />;
}

function Docs() {
  const project = useProject();
  const router = useRouter();
  const { data } = useData<{ items: DocRow[] }>(project.code ? `/api/projects/${project.code}/register?size=15&sort=createdAt:desc` : null);
  const columns: Column<DocRow>[] = [
    { id: 'number', header: 'Số hiệu', kind: 'code', value: (r) => r.number || 'Không số' },
    { id: 'summary', header: 'Trích yếu', value: (r) => r.summary },
    { id: 'type', header: 'Loại', value: (r) => r.docTypeName },
    { id: 'issued', header: 'Ngày ban hành', kind: 'date', value: (r) => (r.issuedOn ? vnDate(r.issuedOn) : null) },
    { id: 'approval', header: 'Duyệt', kind: 'status', cell: (r) => <Badge tone={APPROVAL[r.approval].tone}>{APPROVAL[r.approval].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở văn bản" icon={<ExternalLink />} onClick={() => router.push(`/van-ban/${r.id}?project=${project.code}`)} /> },
  ];
  return (
    <Card><CardHeader title="Văn bản mới hoặc chờ duyệt" actions={<Link href={`/van-ban?project=${project.code}`} className="text-sm text-primary hover:underline">Sổ văn bản</Link>} />
      {/* short list: the fifteen newest documents */}
      <DataTable columns={columns} rows={data?.items} rowKey={(r) => r.id} loading={!data} onRowClick={(r) => router.push(`/van-ban/${r.id}?project=${project.code}`)} emptyText="Chưa có văn bản" />
    </Card>
  );
}

function OpenAlerts({ rows }: { rows: Front['openAlerts'] }) {
  const project = useProject();
  const router = useRouter();
  const open = (id: string) => router.push(`/canh-bao-du-an?project=${project.code}&id=${id}`);
  const columns: Column<Front['openAlerts'][number]>[] = [
    { id: 'level', header: 'Mức', kind: 'status', cell: (a) => <Badge tone={ALERT_LEVEL[a.level]!.tone}>{ALERT_LEVEL[a.level]!.label}</Badge> },
    { id: 'content', header: 'Cảnh báo', value: (a) => a.content },
    { id: 'object', header: 'Đối tượng', value: (a) => a.objectLabel || null },
    { id: 'due', header: 'Hạn', kind: 'date', value: (a) => (a.dueOn ? vnDate(a.dueOn) : null) },
    { id: 'assigned', header: 'Người được giao', cell: (a) => (a.assigned ? 'Đã giao' : <Badge tone="warning">Chưa giao</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (a) => <RowAction label="Mở cảnh báo" icon={<ExternalLink />} onClick={() => open(a.id)} /> },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(a) => a.id} onRowClick={(a) => open(a.id)} paging="local" emptyText="Không có cảnh báo đang mở" />;
}

interface Load { code: string; title: string; people: string[]; byProject: Record<string, number>; overdue: number; soon: number }

/** «Công việc giao» of their overview: open plan lines per seat on this project. */
function AssignedWork({ project }: { project: string }) {
  const { data } = useData<{ rows: Load[] }>('/api/khoi/workload');
  const rows = data?.rows.filter((r) => r.byProject[project]);
  const { data: box } = useData<{ counts: Record<string, number> }>('/api/my-box');
  const sum = (k: (r: Load) => number) => (rows ?? []).reduce((n, r) => n + k(r), 0);
  const tiles: [string, number | undefined, string][] = [['Đang thực hiện', rows && sum((r) => r.byProject[project] ?? 0), 'text-navy'], ['Quá hạn', rows && sum((r) => r.overdue), 'text-danger'], ['Sắp đến hạn', rows && sum((r) => r.soon), 'text-warning'], ['Chờ tôi nghiệm thu', box?.counts['cho-kiem-tra'], 'text-navy']];
  return (
    <Card><CardHeader title="Công việc giao" description="Việc gắn dự án đang chọn." actions={<Link href={`/hop-viec`} className="text-sm text-primary hover:underline">Xem tất cả</Link>} /><CardContent className="flex flex-col gap-3 p-0">
      <div className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4">{tiles.map(([label, n, c]) => <div key={label} className="rounded-md border border-border px-4 py-3"><b className={cn('text-xl', c)}>{n ?? '—'}</b><p className="text-sm text-muted">{label}</p></div>)}</div>
      {/* short list: one row per seat with work here. read only: counts. */}
      <DataTable
        columns={[
          { id: 'who', header: 'Người', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.people.join(', ') || 'Chưa có người giữ'}</b><span className="text-xs text-muted">{r.title}</span></span>, value: (r) => r.people.join(', ') },
          { id: 'open', header: 'Đang mở', kind: 'number', value: (r) => r.byProject[project] },
          // shortcut: overdue and due-soon count every project of the seat; split by project when the workload API does.
          { id: 'overdue', header: 'Quá hạn', kind: 'number', value: (r) => r.overdue },
          { id: 'soon', header: 'Sắp hạn', kind: 'number', value: (r) => r.soon },
        ]}
        rows={rows}
        rowKey={(r) => r.code}
        loading={!data}
        emptyText="Chưa có việc giao trên dự án này."
      />
      <p className="px-4 pb-3 text-xs text-muted">Số liệu dùng điều hành, không phải kết quả đánh giá cá nhân.</p>
    </CardContent></Card>
  );
}

/** Their project card above the tabs: three-column facts, the address line, six numbered phase steps and «Quản trị chung» beside them. */
function ProjectCard({ f }: { f: Front }) {
  const i = f.info;
  const pct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('vi-VN')}%`);
  const item = (label: string, value: string | number | null) => <div><p className="text-xs text-muted">{label}</p><p className="font-semibold text-navy">{value ?? '—'}</p></div>;
  const steps = f.phases.filter((p) => p.code !== 'GD7');
  const shared = f.phases.find((p) => p.code === 'GD7');
  const tone = (p: Front['phases'][number]) => (p.light === 'RED' ? 'text-danger' : p.light === 'YELLOW' ? 'text-warning' : p.light === 'DONE' || p.light === 'GREEN' ? 'text-success' : 'text-muted');
  return (
    <Card className="mb-5"><CardContent className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs text-muted">{i.code}</p><h2 className="text-lg font-bold text-navy">{i.name}</h2></div>
        {i.status && <Badge tone={COLOR[i.status.light].tone}>{i.status.text}</Badge>}
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
        {item('Pháp nhân', i.entity)}
        {item('Chủ đầu tư', i.investor)}
        {item('Ngân sách / TMĐT', i.tmdt === null ? null : formatMoneyShort(i.tmdt))}
        {item('Giá trị HĐ (hiệu lực)', i.contracts === null ? null : formatMoneyShort(i.contracts))}
        {item('Khởi công', vnDate(i.startsOn))}
        {item('Hoàn thành KH', vnDate(i.endsOn))}
        {item('Giám đốc DA', i.director)}
        {item('Tiến độ KH / TT', `${pct(i.planned)} / ${pct(i.actual)}`)}
        {item('Công trình', `${i.works} công trình · ${i.lots} gói`)}
      </div>
      <p className="text-sm"><span className="text-muted">Địa điểm: </span><span className="text-navy">{i.location ?? '—'}</span></p>
      <div className="flex flex-wrap items-start gap-4 border-t border-border pt-4">
        <ol className="flex min-w-0 flex-1">
          {steps.map((p, n) => (
            <li key={p.code} title={`${p.done}/${p.total} mốc hoàn thành${p.late ? ` · ${p.late} mốc quá hạn` : ''}`} className="relative flex flex-1 flex-col items-center gap-1 px-1 text-center text-xs">
              {n > 0 && <span className={cn('absolute right-1/2 top-3.5 h-0.5 w-full', steps[n - 1]!.light === 'NOT_DUE' || steps[n - 1]!.light === 'NOT_APPLICABLE' ? 'bg-border' : 'bg-primary')} />}
              <span className={cn('relative z-10 flex size-7 items-center justify-center rounded-full border-2 bg-card font-bold', p.light === 'DONE' ? 'border-success text-success' : p.current ? 'border-primary text-primary' : 'border-border-strong text-muted')}>{n + 1}</span>
              <b className={cn('leading-tight', p.current || p.light === 'DONE' ? 'text-primary' : 'font-normal text-muted')}>{p.name}</b>
              {p.text && <span className={tone(p)}>{p.text}</span>}
            </li>
          ))}
        </ol>
        {shared && <span className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs"><span className={cn('size-2 rounded-full', COLOR[shared.light].bar)} /><span><span className="block text-navy">{shared.name}</span><span className="text-muted">Xuyên suốt dự án</span></span></span>}
      </div>
    </CardContent></Card>
  );
}
