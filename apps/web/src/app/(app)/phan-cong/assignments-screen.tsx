'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { Badge, Button, DataTable, PageHeader, RowAction, Sheet, Skeleton, Tabs, useData, type Column } from '@home/ui';
import { Plus, UserRoundCog } from 'lucide-react';
import { vnDate } from '@/lib/schedule';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { HolderForm } from '../vi-tri/positions-screen';
import { FilingTab } from './filing-tab';

type CellState = 'all' | 'lots' | 'missing' | 'none';
interface Cell { state: CellState; lots: string[]; people: string[] }
interface Row { code: string; title: string; people: string[]; cells: Record<string, Cell>; external?: boolean }
interface Holding { id: string; username: string; fullName: string; seat: string; seatTitle: string; project: string | null; projectName: string | null; lot: string | null; startsOn: string; endsOn: string | null; state: 'active' | 'future' | 'ended' }
interface Assignments { projects: { code: string; name: string }[]; rows: Row[]; holdings: Holding[] }
const STATE: Record<Holding['state'], { label: string; tone: 'success' | 'info' | 'neutral' }> = { active: { label: 'Đang hiệu lực', tone: 'success' }, future: { label: 'Chưa tới hiệu lực', tone: 'info' }, ended: { label: 'Hết hiệu lực', tone: 'neutral' } };
const HOLDING_COLUMNS: Column<Holding>[] = [
  { id: 'who', header: 'Người', cell: (h) => <span className="flex flex-col"><b className="text-navy">{h.username}</b><span className="text-xs text-muted">{h.fullName}</span></span>, value: (h) => `${h.username} ${h.fullName}` },
  { id: 'seat', header: 'Vai trò', value: (h) => h.seatTitle },
  { id: 'project', header: 'Dự án', value: (h) => (h.projectName ? `${h.projectName}${h.lot ? ` · gói ${h.lot}` : ''}` : 'Mọi dự án') },
  { id: 'valid', header: 'Hiệu lực từ – đến', value: (h) => `${vnDate(h.startsOn)} – ${h.endsOn ? vnDate(h.endsOn) : 'không thời hạn'}` },
  { id: 'state', header: 'Trạng thái', kind: 'status', value: (h) => STATE[h.state].label, cell: (h) => <Badge tone={STATE[h.state].tone}>{STATE[h.state].label}</Badge> },
];

function CellBadge({ cell }: { cell: Cell }) {
  if (cell.state === 'all') return <Badge tone="success" title={cell.people.join(', ')}>Toàn dự án</Badge>;
  if (cell.state === 'lots') return <Badge tone="info" title={cell.people.join(', ')}>{cell.lots.length > 3 ? `${cell.lots.length} gói` : cell.lots.join(', ')}</Badge>;
  if (cell.state === 'missing') return <Badge tone="danger">Chưa phân công</Badge>;
  return null;
}

/** Mock-up «Phân công theo dự án»: seats × projects from the holdings; what a person sees, approves and is given follows it. */
export function AssignmentsScreen({ canEdit, canFiling }: { canEdit: boolean; canFiling: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = canFiling && params.get('tab') === 'nop-ho-so' ? 'nop-ho-so' : params.get('tab') === 'vi-tri' ? 'vi-tri' : 'phan-cong';
  const [q, setQ] = useState('');
  const [seatF, setSeatF] = useState<string[]>([]);
  const [projF, setProjF] = useState<string[]>([]);
  const [stateF, setStateF] = useState<string[]>([]);
  const { data, reload } = useData<Assignments>('/api/khoi/assignments');
  const [adding, setAdding] = useState<{ seat: string; project: string } | null>(null);
  const header = (
    <>
      <PageHeader title="Phân công vai trò và quyền" description="Quyền theo vị trí người giữ trên từng dự án, trong thời hạn hiệu lực." actions={canEdit && <Button variant="primary" onClick={() => router.push('/vi-tri')}><Plus />Phiếu phân công</Button>} />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={[{ value: 'phan-cong', label: 'Theo người' }, { value: 'vi-tri', label: 'Theo vị trí' }, ...(canFiling ? [{ value: 'nop-ho-so', label: 'Người nộp hồ sơ theo thủ tục' }] : [])]} value={tab} onChange={(v) => { const next = new URLSearchParams(params); next.set('tab', v); router.replace(`${pathname}?${next}`); }} />
    </>
  );
  if (tab === 'nop-ho-so') return <>{header}<FilingTab /></>;
  if (!data) return <>{header}<Skeleton className="h-96" /></>;
  if (tab === 'phan-cong') {
    const needle = q.trim().toLowerCase();
    // read only: a holding is changed on «Vị trí & người giữ», where the seat and its period are kept.
    const opts = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort().map((v) => ({ value: v, label: v }));
    const shown = data.holdings.filter((h) => (!needle || `${h.username} ${h.fullName} ${h.seatTitle} ${h.projectName ?? ''}`.toLowerCase().includes(needle))
      && (!seatF.length || seatF.includes(h.seatTitle)) && (!projF.length || projF.includes(h.projectName ?? 'Mọi dự án')) && (!stateF.length || stateF.includes(h.state)));
    return <>{header}<DataTable columns={HOLDING_COLUMNS} rows={shown} rowKey={(h) => h.id} search={{ value: q, onChange: setQ, placeholder: 'Tìm kiếm…' }} paging="local" emptyText="Chưa có phân công nào"
      filters={[
        { id: 'seat', label: 'Vai trò', options: opts(data.holdings.map((h) => h.seatTitle)), value: seatF, onChange: setSeatF },
        { id: 'project', label: 'Dự án', options: opts(data.holdings.map((h) => h.projectName ?? 'Mọi dự án')), value: projF, onChange: setProjF },
        { id: 'state', label: 'Hiệu lực', options: Object.entries(STATE).map(([value, x]) => ({ value, label: x.label })), value: stateF, onChange: setStateF },
      ]} /></>;
  }
  const columns: Column<Row>[] = [
    { id: 'seat', header: 'Vị trí', cell: (r) => <span><b className="text-navy">{r.code}</b> <span className="text-muted">{r.title}</span></span> },
    { id: 'people', header: 'Người giữ', value: (r) => (r.external ? 'Chỉ thấy gói của mình' : r.people.join(', ') || null) },
    ...data.projects.map((p) => ({
      id: p.code, header: `${p.code} · ${p.name}`, kind: 'status' as const,
      cell: (r: Row) => {
        const cell = r.cells[p.code]!;
        const badge = <CellBadge cell={cell} />;
        return canEdit && !r.external && cell.state !== 'all'
          ? <button type="button" className="rounded hover:ring-2 hover:ring-primary/40" onClick={() => setAdding({ seat: r.code, project: p.code })}>{cell.state === 'none' ? <span className="text-sm text-primary">+ Phân công</span> : badge}</button>
          : badge;
      },
    })),
    ...(canEdit ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (r: Row) => (r.external ? null : <RowAction label="Đổi người" icon={<UserRoundCog />} onClick={() => router.push(`/vi-tri?seat=${r.code}`)} />) }] : []),
  ];
  return (
    <>
      {header}
      {/* short list: one row per seat, a few dozen at most */}
      <DataTable columns={columns} rows={data.rows} rowKey={(r) => r.code} emptyText="Chưa có vị trí nào được phân công" />
      <Sheet open={!!adding} onOpenChange={(v) => !v && setAdding(null)}>
        {adding && <HolderForm positionCode={adding.seat} row={null} project={adding.project} onBack={() => setAdding(null)} onDone={() => { setAdding(null); reload(); }} />}
      </Sheet>
    </>
  );
}
