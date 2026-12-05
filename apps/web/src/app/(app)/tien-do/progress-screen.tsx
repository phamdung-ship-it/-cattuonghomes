'use client';

import { Badge, Button, Card, CardContent, CardHeader, cn, DataTable, DatePicker, PageHeader, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { Gauge, Milestone as Flag, ShieldAlert, Timer } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { COLOR, isoWeekLabel, UPDATE_STATUS, type Color, type Milestone } from '@/lib/milestones';
import { useProject, vnDate } from '@/lib/schedule';

interface Progress {
  today: string; week: string; wbs: { code: string; version: number; name: string } | null; hasBaseline: boolean;
  kpi: { onTimePct: number | null; onTime: number; dueCount: number; criticalLate: number; decisive: { id: string; code: string; defCode: string; name: string; plannedOn: string | null } | null; overdue: { total: number; legal: number; filings: number; commitments: number }; completeness: number | null };
  critical: { done: number; total: number; next: string | null; rows: Milestone[] };
  late: Milestone[]; upcoming: Milestone[];
  weekly: { week: string; updates: { code: string; status: string }[]; mineNotUpdated: number; notUpdated: number; staleForecast: number };
  report: { weekOf: string; status: string; submittedAt: string | null; decidedAt: string | null } | null;
  alerts: { id: string; code: string; content: string; raisedAt: string }[];
  gates: { gate: string; met: number; total: number; rows: { id: string; code: string; name: string; color: Color; statusLabel: string }[] }[];
  phases: { code: string; name: string; light: Color; milestones: number }[];
}
const REPORT: Record<string, string> = { DRAFT: 'Nháp', SUBMITTED: 'Chờ duyệt', APPROVED: 'Đã phát hành', RETURNED: 'Trả lại' };

/** SCR-T1-01 «Tiến trình»: progress by milestone at an evaluation day; the detailed Gantt plan stays one click away. */
export function ProgressScreen() {
  const project = useProject();
  const [on, setOn] = useState('');
  const { data: p } = useData<Progress>(project.code ? `/api/projects/${project.code}/progress${on ? `?on=${on}` : ''}` : null);
  const [gate, setGate] = useState<string | null>(null);
  const ms = (m: Milestone) => `/moc/${m.id}?project=${project.code}`;
  return (
    <>
      <PageHeader title="Tiến trình" description={p ? [p.wbs ? `${p.wbs.name}` : null, `Tuần ${p.week.slice(6)}`, p.report ? `Báo cáo tuần ${vnDate(p.report.weekOf)} (${REPORT[p.report.status] ?? p.report.status})` : null].filter(Boolean).join(' · ') : undefined}
        actions={<div className="flex items-center gap-2"><div className="w-44"><DatePicker value={on} onChange={setOn} placeholder="Ngày đánh giá" clearable /></div><Link href={`/ke-hoach?project=${project.code}`} className="inline-flex h-8 items-center rounded-md border border-border-strong bg-card px-3 text-sm text-navy hover:bg-surface-2">Kế hoạch chi tiết (Gantt)</Link></div>} />
      <ScreenTabs />
      {!p ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          {!p.hasBaseline && <Card className="border-warning/40 bg-warning-soft p-3 text-sm text-warning">Chưa có ngày Concept dự án: tỷ lệ mốc đúng hạn và số ngày trễ đường găng chưa tính được. <Link href={`/moc?project=${project.code}`} className="font-medium underline">Mở danh sách mốc</Link></Card>}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Mốc đúng hạn" value={p.kpi.onTimePct === null ? '—' : `${p.kpi.onTimePct}%`} hint={`${p.kpi.onTime}/${p.kpi.dueCount} mốc đến kỳ · dữ liệu đủ ${p.kpi.completeness === null ? '—' : `${p.kpi.completeness}%`}`} icon={Gauge} tone="success" />
            <StatCard label="Ngày trễ đường găng" value={String(p.kpi.criticalLate)} hint={`Găng đạt ${p.critical.done}/${p.critical.total}`} icon={Timer} tone={p.kpi.criticalLate > 0 ? 'danger' : 'success'} />
            <StatCard label="Mốc quyết định" value={p.kpi.decisive?.name ?? '—'} hint={p.kpi.decisive ? [p.kpi.decisive.defCode, p.kpi.decisive.plannedOn && vnDate(p.kpi.decisive.plannedOn)].filter(Boolean).join(' · ') : 'Đã đạt mọi mốc găng'} icon={Flag} tone="info" />
            <StatCard label="Hồ sơ, nghĩa vụ quá hạn" value={String(p.kpi.overdue.total)} hint={`${p.kpi.overdue.filings} hồ sơ thủ tục · ${p.kpi.overdue.legal} mốc quá hạn luật định · ${p.kpi.overdue.commitments} hạn cam kết`} icon={ShieldAlert} tone={p.kpi.overdue.total ? 'danger' : 'success'} />
          </div>
          <ProgressTable project={project.code!} phases={p.phases} />
          <Card><CardHeader title="Báo cáo tuần gần nhất" actions={<Link href={`/bao-cao-tuan?project=${project.code}`} className="text-sm text-primary hover:underline">Mở báo cáo tuần</Link>} /><CardContent className="text-sm">
            {p.report ? <p>Tuần {vnDate(p.report.weekOf)} · <Badge tone={p.report.status === 'APPROVED' ? 'success' : p.report.status === 'RETURNED' ? 'danger' : 'info'}>{REPORT[p.report.status] ?? p.report.status}</Badge>{p.report.submittedAt && ` · gửi ${vnDate(p.report.submittedAt.slice(0, 10))}`}</p> : <p className="text-muted">Chưa có báo cáo tuần.</p>}
          </CardContent></Card>
          <div className="grid grid-cols-7 gap-2">
            {p.phases.map((ph) => <div key={ph.code} className="rounded-md border border-border p-2 text-center" title={`${ph.name}: ${COLOR[ph.light].label}`}><span className={cn('mx-auto mb-1 block size-3 rounded-full', COLOR[ph.light].bar)} /><b className="block truncate text-xs text-navy">{ph.name}</b><span className="text-xs text-muted">{COLOR[ph.light].label}</span></div>)}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card><CardHeader title="Đường găng" description={`Đạt ${p.critical.done}/${p.critical.total}${p.critical.next ? ` · tiếp theo ${p.critical.next}` : ''}`} /><CardContent className="p-0">{p.critical.rows.map((m) => <Row key={m.id} m={m} href={ms(m)} />)}</CardContent></Card>
            <Card><CardHeader title="Mốc trễ, có nguy cơ trễ" /><CardContent className="p-0">{p.late.length ? p.late.map((m) => <Row key={m.id} m={m} href={ms(m)} />) : <p className="p-4 text-sm text-muted">Không có mốc trễ.</p>}</CardContent></Card>
            <Card><CardHeader title="Mốc sắp đến hạn" description="trong 30 ngày tới" /><CardContent className="p-0">{p.upcoming.length ? p.upcoming.map((m) => <Row key={m.id} m={m} href={ms(m)} />) : <p className="p-4 text-sm text-muted">Không có mốc sắp đến hạn.</p>}</CardContent></Card>
            <Card><CardHeader title="Cập nhật tuần này" description={`${isoWeekLabel(p.weekly.week)} · hạn gửi Thứ Năm 17:00`} actions={<Link href={`/tien-do/cap-nhat?project=${project.code}`} className="text-sm text-primary hover:underline">Mở cập nhật tiến độ</Link>} />
              <CardContent className="grid gap-2 text-sm">
                <p>Mốc của tôi chưa cập nhật: <b>{p.weekly.mineNotUpdated}</b></p>
                <p>Mốc của dự án chưa cập nhật: <b>{p.weekly.notUpdated}</b></p>
                <p>Dự báo đã lâu chưa cập nhật: <b>{p.weekly.staleForecast}</b></p>
                <div className="flex flex-wrap gap-2">{p.weekly.updates.map((u) => <Badge key={u.code} tone={UPDATE_STATUS[u.status]!.tone}>{u.code} · {UPDATE_STATUS[u.status]!.label}</Badge>)}</div>
              </CardContent>
            </Card>
            <Card><CardHeader title="Cảnh báo tiến độ mức Đỏ" actions={<Link href={`/canh-bao-du-an?project=${project.code}`} className="text-sm text-primary hover:underline">Rủi ro và cảnh báo</Link>} /><CardContent className="p-0">
              {p.alerts.length ? p.alerts.map((a) => <Link key={a.id} href={`/canh-bao-du-an?project=${project.code}&id=${a.id}`} className="flex gap-2 border-b border-border px-4 py-2 text-sm last:border-0 hover:bg-surface-2"><Badge tone="danger">Đỏ</Badge><span className="min-w-0 flex-1 truncate">{a.content}</span></Link>) : <p className="p-4 text-sm text-muted">Không có cảnh báo Đỏ.</p>}
            </CardContent></Card>
            <Card><CardHeader title="Cổng G2, G3" /><CardContent className="grid gap-2">
              {p.gates.map((g) => (
                <div key={g.gate}>
                  <Button size="sm" variant={gate === g.gate ? 'primary' : 'secondary'} onClick={() => setGate((x) => (x === g.gate ? null : g.gate))}>{g.gate}: {g.met}/{g.total} điều kiện đạt</Button>
                  {gate === g.gate && <ul className="mt-2">{g.rows.map((r) => <li key={r.id}><Link href={`/moc/${r.id}?project=${project.code}`} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface-2"><span className="min-w-0 flex-1 truncate"><b>{r.code}</b> {r.name}</span><Badge tone={COLOR[r.color].tone}>{r.statusLabel}</Badge></Link></li>)}</ul>}
                </div>
              ))}
            </CardContent></Card>
          </div>
        </div>
      )}
    </>
  );
}

function Row({ m, href }: { m: Milestone; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 border-b border-border px-4 py-2 text-sm last:border-0 hover:bg-surface-2">
      <span className={cn('size-2.5 shrink-0 rounded-full', COLOR[m.color].bar)} />
      <span className="min-w-0 flex-1"><span className="block truncate"><b className="text-navy">{m.code}</b> {m.name}</span><span className="block truncate text-xs text-muted">Concept {m.plannedOn ? vnDate(m.plannedOn) : '—'} · Dự báo {m.forecastOn ? vnDate(m.forecastOn) : '—'} · {m.statusLabel}</span></span>
      <Badge tone={COLOR[m.color].tone}>{m.color === 'RED' || m.color === 'YELLOW' ? m.text.replace(/^Có nguy cơ trễ — /, '') : COLOR[m.color].label}</Badge>
    </Link>
  );
}

/** Their «Bảng tiến độ»: every milestone with its three dates, filtered by phase, state and critical path. */
function ProgressTable({ project, phases }: { project: string; phases: Progress['phases'] }) {
  const router = useRouter();
  const { data } = useData<{ milestones: Milestone[] }>(`/api/projects/${project}/milestones`);
  const [q, setQ] = useState('');
  const [phase, setPhase] = useState<string[]>([]);
  const [state, setState] = useState<string[]>([]);
  const [critical, setCritical] = useState<string[]>([]);
  const needle = q.trim().toLowerCase();
  const rows = data?.milestones.filter((m) => m.applicable && (!needle || `${m.code} ${m.name}`.toLowerCase().includes(needle)) && (!phase.length || phase.includes(m.phase))
    && (!state.length || state.includes(m.color)) && (!critical.length || critical.includes(m.critical ? 'yes' : 'no')));
  const columns: Column<Milestone>[] = [
    { id: 'code', header: 'Mốc', cell: (m) => <span><b className="text-navy">{m.code}</b> {m.name}</span>, value: (m) => `${m.code} ${m.name}` },
    { id: 'critical', header: 'Găng', value: (m) => (m.critical ? `Găng ${m.criticalOrder ?? ''}`.trim() : null) },
    { id: 'planned', header: 'Kế hoạch', kind: 'date', value: (m) => vnDate(m.plannedOn) },
    { id: 'forecast', header: 'Dự báo', kind: 'date', value: (m) => vnDate(m.forecastOn) },
    { id: 'actual', header: 'Thực tế', kind: 'date', value: (m) => vnDate(m.actualOn) },
    { id: 'state', header: 'Trạng thái', kind: 'status', value: (m) => COLOR[m.color].label, cell: (m) => <Badge tone={COLOR[m.color].tone}>{m.statusLabel || COLOR[m.color].label}</Badge> },
  ];
  return (
    <Card><CardHeader title="Bảng tiến độ" /><CardContent className="p-0">
      {/* read only: a milestone is updated on its own page. */}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(m) => m.id}
        loading={!data}
        onRowClick={(m) => router.push(`/moc/${m.id}?project=${project}`)}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mốc theo mã, tên…' }}
        filters={[
          { id: 'phase', label: 'Giai đoạn', options: phases.map((ph) => ({ value: ph.code, label: ph.name })), value: phase, onChange: setPhase },
          { id: 'state', label: 'Trạng thái', options: Object.entries(COLOR).map(([value, c]) => ({ value, label: c.label })), value: state, onChange: setState },
          { id: 'critical', label: 'Mốc găng', options: [{ value: 'yes', label: 'Mốc găng' }, { value: 'no', label: 'Không găng' }], value: critical, onChange: setCritical },
        ]}
        paging="local"
        emptyText="Chưa có mốc nào."
      />
    </CardContent></Card>
  );
}
