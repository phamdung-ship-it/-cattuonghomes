'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, downloadXlsx, formatMoney, formatMoneyShort, PageHeader, Sheet, Skeleton, StatCard, toast, useData, type Column, type Tone } from '@home/ui';
import { FileSpreadsheet, FolderKanban, HandCoins, ShieldAlert, Wallet } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { labelOf, STAGES } from '@/lib/catalog';
import { vnDate } from '@/lib/schedule';
import { ProjectForm, type Project } from './project-form';
import { ScreenTabs } from '@/components/screen-tabs';

type MilestoneState = 'blocked' | 'late' | 'planned';
interface Milestone { code: string | null; name: string; on: string; state: MilestoneState }
interface Row {
  code: string; name: string; fullName: string; stage: string; t1On: string | null; months: number | null; template: string | null;
  next: Milestone | null; upcoming: Milestone[]; blocked: { lot: string; startOn: string; missing: string[] }[]; overdue: number; gaps: string[];
}
interface Overview { today: string; templates: { active: number; total: number }; projects: Row[] }
interface BoardRow {
  code: string; name: string; shortCode: string; phases: { code: string; name: string }[]; contracts: number; registerOnly: number; missingValue: number;
  value: string | null; handedDown: string | null; paid: string | null; paidPct: number | null; milestones: number; plannedDue: number | null; completed: number; red: number;
}
interface Board { asOf: string; money: boolean; rows: BoardRow[]; total: { projects: number; value: string | null; paid: string | null; paidPct: number | null; red: number; registerOnly: number; missingValue: number } }
type Line = BoardRow & Partial<Pick<Row, 'blocked' | 'gaps' | 'stage' | 'template'>>;
const pct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`);
const share = (a: number | null, b: number) => (a === null || !b ? null : Math.round((a / b) * 1000) / 10);
function Bar({ value }: { value: number | null }) {
  return value === null ? <span className="text-muted">—</span> : <span className="flex min-w-24 items-center gap-2"><span className="h-1.5 flex-1 rounded-full bg-surface-2"><span className="block h-1.5 rounded-full bg-primary" style={{ width: `${Math.min(100, value)}%` }} /></span><span className="tabular-nums">{pct(value)}</span></span>;
}

const STAGE_TONE: Record<string, Tone> = { PREPARING: 'neutral', IN_PROGRESS: 'info', COMPLETED: 'success' };
const open = (code: string, path = '/tong-quan') => `${path}?project=${code}`;

/** Layout of the Khối app's «Bảng điều hành Tập đoàn» (SCR-CM-22): four cards, one project table, the calculation note. */
export function KhoiScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<Overview>('/api/khoi/overview');
  const [asOf, setAsOf] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const query = new URLSearchParams({ ...(asOf && { asOf }), ...(picked.length && { project: picked.join(',') }) }).toString();
  const board = useData<Board>(`/api/khoi/board${query ? `?${query}` : ''}`);
  const [editing, setEditing] = useState<Project | null>(null);

  async function edit(code: string) {
    try {
      const page = await api<{ items: Project[] }>(`/api/projects?q=${encodeURIComponent(code)}&pageSize=50`);
      const p = page.items.find((x) => x.code === code);
      if (p) setEditing(p);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  // «Master data dự án» → MD-01 lands here with the project's sheet open.
  const editParam = params.get('edit');
  useEffect(() => { if (editParam) void edit(editParam); }, [editParam]);

  const b = board.data;
  const columns: Column<Line>[] = [
    { id: 'project', header: 'Dự án', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.name}</b><span className="text-xs text-muted">{r.shortCode}</span></span>, footer: <b>Tổng Tập đoàn · {b?.total.projects ?? 0} dự án</b> },
    { id: 'phase', header: 'Giai đoạn đang làm', cell: (r) => { const p = r.phases[r.phases.length - 1]; return p ? <Badge tone="info" title={r.phases.map((x) => `${x.code} ${x.name}`).join('\n')}>{p.name}</Badge> : r.stage ? <Badge tone={STAGE_TONE[r.stage] ?? 'neutral'}>{labelOf(STAGES, r.stage)}</Badge> : null; } },
    { id: 'value', header: 'Giá trị hợp đồng', kind: 'money', cell: (r) => (r.value === null ? null : <span className="flex flex-col items-end"><span className="tabular-nums">{formatMoneyShort(Number(r.value))}</span><span className="text-xs text-muted">{r.contracts} hợp đồng cấp chủ đầu tư</span></span>), footer: b?.total.value ? <b>{formatMoneyShort(Number(b.total.value))}</b> : undefined },
    { id: 'paid', header: 'Đã thanh toán', kind: 'money', cell: (r) => (r.paid === null ? null : <span className="tabular-nums">{formatMoneyShort(Number(r.paid))}</span>), footer: b?.total.paid ? <b>{formatMoneyShort(Number(b.total.paid))}</b> : undefined },
    { id: 'paidPct', header: '% đã thanh toán', cell: (r) => <Bar value={r.paidPct} />, footer: <Bar value={b?.total.paidPct ?? null} /> },
    { id: 'progress', header: '% tiến độ KH / TT', cell: (r) => (r.milestones ? <span className="flex flex-col"><span>KH {pct(share(r.plannedDue, r.milestones))}</span><span>TT <b>{pct(share(r.completed, r.milestones))}</b></span><span className="text-xs text-muted">{r.completed}/{r.milestones} mốc hoàn thành</span></span> : <span className="text-xs text-muted">Chưa có mốc áp dụng</span>) },
    { id: 'red', header: 'Cảnh báo', kind: 'status', cell: (r) => (r.red ? <Badge tone="danger">{r.red}</Badge> : <span className="text-muted">0</span>), footer: b ? <Badge tone={b.total.red ? 'danger' : 'neutral'}>{b.total.red}</Badge> : undefined },
  ];

  const rows = data?.projects ?? [];
  const lines: Line[] = (b?.rows ?? []).map((r) => ({ ...r, ...rows.find((x) => x.code === r.code) }));
  const exportXlsx = () => downloadXlsx('Bang-dieu-hanh-Khoi', ['Dự án', 'Mã', 'Giai đoạn đang làm', 'Giá trị hợp đồng', 'Số hợp đồng cấp chủ đầu tư', 'Giao lại (không cộng)', 'Đã thanh toán', '% đã thanh toán', '% kế hoạch', '% thực tế', 'Mốc hoàn thành', 'Mốc áp dụng', 'Cảnh báo Đỏ đang mở'],
    (b?.rows ?? []).map((r) => [r.name, r.shortCode, r.phases.map((p) => p.code).join(', '), r.value, r.contracts, r.handedDown, r.paid, r.paidPct, share(r.plannedDue, r.milestones), share(r.completed, r.milestones), r.completed, r.milestones, r.red]));
  return (
    <>
      <PageHeader
        title="Bảng điều hành Tập đoàn"
        description={b ? `Các dự án trong phạm vi được phân công, số liệu tại ${vnDate(b.asOf)}. Giá trị hợp đồng chỉ cộng hợp đồng cấp chủ đầu tư.` : undefined}
        actions={<Button size="sm" onClick={exportXlsx} disabled={!b}><FileSpreadsheet />Xuất Excel</Button>}
      />
      <ScreenTabs />
      {!data || !b ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Dự án trong phạm vi" value={`${b.total.projects} dự án`} hint="Theo phân công của bạn" icon={FolderKanban} tone="info" />
            <StatCard label="Giá trị hợp đồng" value={b.money ? formatMoneyShort(Number(b.total.value ?? 0)) : '—'} hint={b.money && b.total.value ? `${formatMoney(b.total.value)} · không cộng hợp đồng giao lại` : 'Không cộng hợp đồng giao lại'} icon={Wallet} tone="success" />
            <StatCard label="Đã thanh toán" value={b.money && b.total.paid ? formatMoneyShort(Number(b.total.paid)) : '—'} hint={`${pct(b.total.paidPct)} giá trị hợp đồng`} icon={HandCoins} tone="violet" />
            <StatCard label="Cảnh báo Đỏ đang mở" value={`${b.total.red} cảnh báo`} hint="Cộng các dự án trong phạm vi" icon={ShieldAlert} tone={b.total.red ? 'danger' : 'success'} onClick={() => router.push('/canh-bao-du-an')} />
          </div>
          <Card>
            <CardContent>
              {/* short list: the Khối runs a handful of projects. read only: a row opens the project overview, as on theirs. */}
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={columns}
                actions={<span className="flex items-center gap-2"><span className="text-sm text-muted">Tại ngày</span><span className="w-40"><DatePicker value={asOf} onChange={setAsOf} placeholder="Hôm nay" clearable /></span></span>}
                rows={lines}
                rowKey={(r) => r.code}
                filters={[{ id: 'project', label: 'Dự án: tất cả trong phạm vi', options: rows.map((r) => ({ value: r.code, label: r.name })), value: picked, onChange: setPicked }]}
                onRowClick={(r) => router.push(open(r.code))}
                emptyText="Chưa có dự án nào"
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Ghi chú cách tính" />
            <CardContent>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                <li>Giá trị hợp đồng chỉ cộng hợp đồng cấp chủ đầu tư — không cộng hợp đồng giao lại.</li>
                <li>% tiến độ kế hoạch = số mốc có ngày theo Concept dự án đến ngày xem ÷ tổng mốc áp dụng; % thực tế = số mốc hoàn thành ÷ tổng mốc áp dụng.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      )}
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ProjectForm row={editing} readOnly={!canEdit} onDone={() => { setEditing(null); reload(); }} />}
      </Sheet>
    </>
  );
}
