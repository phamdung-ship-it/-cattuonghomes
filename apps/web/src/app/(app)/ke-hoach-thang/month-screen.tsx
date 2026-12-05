'use client';

import { api, Badge, Button, Card, CardContent, DataTable, Dialog, PageHeader, Select, Sheet, Skeleton, Tabs, toast, useData, type Column } from '@home/ui';
import { CalendarPlus, ChevronLeft, ChevronRight, UserPlus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { ITEM_STATE, PLAN_STATE, shiftMonth, vnMonth, type Mine, type PlanState } from '@/lib/workplan';
import { ItemDialog } from './item-dialog';
import { ItemSheet } from './item-sheet';
import { PlanView } from './plan-view';

type Tab = 'mine' | 'helping' | 'team';
interface TeamRow { userId: string; name: string; seat: string; department: string; mine: boolean; plan: { id: string; state: PlanState; score: number | null; selfScore: number | null } | null; items: number; done: number; review: number; overdue: number }

const MINE = 'mine';

/** Phụ lục L 5.1: my month, the work I help others with, and — for a head — the team's plans. */
export function MonthScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const [month, setMonth] = useState<string | null>(params.get('month'));
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'mine');
  const [item, setItem] = useState<string | null>(params.get('item'));
  const { data, reload } = useData<Mine>(`/api/work-plans/mine${month ? `?month=${month}` : ''}`);
  const m = month ?? data?.month;
  const [busy, setBusy] = useState(false);

  const go = (n: number) => m && setMonth(shiftMonth(m, n));
  async function start() {
    setBusy(true);
    try {
      await api('/api/work-plans', { method: 'POST', body: { month: m } });
      toast.success(`Đã mở kế hoạch tháng ${vnMonth(m!)}`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    { value: 'mine' as const, label: 'Của tôi' },
    ...(data?.helping.length ? [{ value: 'helping' as const, label: 'Tôi phối hợp', count: data.helping.length }] : []),
    ...(data?.isHead ? [{ value: 'team' as const, label: 'Bộ phận tôi' }] : []),
  ];
  const helpCols: Column<Mine['helping'][number]>[] = [
    { id: 'title', header: 'Việc', value: (i) => i.title },
    { id: 'owner', header: 'Người làm chính', value: (i) => i.owner },
    { id: 'due', header: 'Hạn', kind: 'date', value: (i) => vnDate(i.dueOn) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (i) => <Badge tone={ITEM_STATE[i.state].tone}>{ITEM_STATE[i.state].label}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="Kế hoạch tháng"
        description={data?.seat ?? undefined}
        actions={m && (
          <div className="flex items-center gap-1">
            <Button size="sm" aria-label="Tháng trước" onClick={() => go(-1)}><ChevronLeft /></Button>
            <span className="min-w-28 text-center font-semibold text-navy">Tháng {vnMonth(m)}</span>
            <Button size="sm" aria-label="Tháng sau" onClick={() => go(1)}><ChevronRight /></Button>
          </div>
        )}
      />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          {tabs.length > 1 && <div className="mb-4"><Tabs<Tab> tabs={tabs} value={tabs.some((t) => t.value === tab) ? tab : 'mine'} onChange={setTab} /></div>}
          {(tab === 'mine' || !tabs.some((t) => t.value === tab)) && (data.plan
            ? <PlanView plan={data.plan} reload={reload} />
            : (
              <Card>
                <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                  <p className="text-muted">{data.seat ? `Chưa có kế hoạch tháng ${vnMonth(data.month)}.` : 'Bạn chưa giữ vị trí nào trong Khối. Kế hoạch tháng lập theo vị trí, do quản trị hệ thống gán ở mục Vị trí.'}</p>
                  {data.canCreate && <Button variant="primary" disabled={busy} onClick={start}><CalendarPlus />Lập kế hoạch tháng {vnMonth(data.month)}</Button>}
                </CardContent>
              </Card>
            ))}
          {/* read only: a helper only comments; starting, reporting and accepting belong to the owner and the head (workplan.controller can flags) */}
          {tab === 'helping' && <DataTable columns={helpCols} rows={data.helping} paging="local" rowKey={(i) => i.id} onRowClick={(i) => setItem(i.id)} emptyText="Không có việc phối hợp" />}
          {tab === 'team' && data.isHead && <TeamView month={data.month} onOpen={(id) => router.push(`/ke-hoach-thang/${id}`)} />}
        </>
      )}
      <Sheet open={!!item} onOpenChange={(v) => !v && setItem(null)}>
        {item && <ItemSheet key={item} id={item} onChanged={reload} onClose={() => setItem(null)} />}
      </Sheet>
    </>
  );
}

/** The head's month: who has planned, how far each is, what waits for acceptance; work is handed down from here. */
function TeamView({ month, onOpen }: { month: string; onOpen: (planId: string) => void }) {
  const { data, reload } = useData<{ rows: TeamRow[] }>(`/api/work-plans/team?month=${month}`);
  const [assign, setAssign] = useState(false);
  const [scope, setScope] = useState<string | null>(null);
  const rows = data?.rows ?? [];
  const mine = rows.filter((r) => r.mine);
  // Those who oversee the whole Khối see everyone; they start on the people they manage and pick another department to look further.
  const scopes = [...(mine.length ? [{ value: MINE, label: 'Người tôi quản lý' }] : []), ...[...new Set(rows.map((r) => r.department))].map((d) => ({ value: d, label: d }))];
  const current = scope ?? scopes[0]?.value ?? MINE;
  const shown = current === MINE ? mine : rows.filter((r) => r.department === current);
  const cols: Column<TeamRow>[] = [
    { id: 'name', header: 'Người', value: (r) => r.name, cell: (r) => <span className="flex flex-col"><span className="font-medium text-foreground">{r.name}</span><span className="text-xs text-muted">{r.seat}</span></span> },
    { id: 'plan', header: 'Kế hoạch tháng', kind: 'status', cell: (r) => (r.plan ? <Badge tone="neutral">{PLAN_STATE[r.plan.state].label}</Badge> : <span className="text-sm text-faint">Chưa lập</span>) },
    {
      id: 'done', header: 'Tiến độ', cell: (r) => (r.items ? (
        <span className="flex items-center gap-2">
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-foreground/10"><span className="block h-full rounded-full bg-primary" style={{ width: `${(r.done / r.items) * 100}%` }} /></span>
          <span className="text-xs text-muted">{r.done}/{r.items} việc</span>
        </span>
      ) : null),
    },
    { id: 'review', header: 'Chờ nghiệm thu', kind: 'number', value: (r) => (r.review ? String(r.review) : '') },
    { id: 'overdue', header: 'Quá hạn', kind: 'number', cell: (r) => (r.overdue ? <span className="font-semibold text-danger">{r.overdue}</span> : null) },
    { id: 'score', header: 'Điểm tháng', kind: 'number', value: (r) => (r.plan?.score != null ? String(r.plan.score) : r.plan?.selfScore != null ? `${r.plan.selfScore} (tự chấm)` : '') },
  ];
  if (!data) return <Skeleton className="h-48" />;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {scopes.length > 1 && <div className="w-64"><Select id="scope" value={current} options={scopes} onChange={setScope} /></div>}
        <Button className="ml-auto" variant="primary" disabled={!mine.length} onClick={() => setAssign(true)}><UserPlus />Giao việc</Button>
      </div>
      {/* read only: a person's month in figures; approving needs the plan's approval request, which only the plan page loads */}
      <DataTable columns={cols} rows={shown} paging="local" rowKey={(r) => r.userId} onRowClick={(r) => r.plan && onOpen(r.plan.id)} emptyText="Chưa có ai thuộc bộ phận của bạn" />
      <Dialog open={assign} onOpenChange={setAssign}>
        {assign && <ItemDialog month={month} goals={[]} team={mine.map((r) => ({ value: r.userId, label: `${r.name} · ${r.seat}` }))} onDone={() => { setAssign(false); reload(); }} />}
      </Dialog>
    </>
  );
}
