'use client';

import { Badge, cn, DataTable, PageHeader, Skeleton, StatCard, Tabs, useData } from '@home/ui';
import { CircleCheck, Flag, Layers, OctagonAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { projectMonths, useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

export type BlockStatus = 'done' | 'late' | 'doing' | 'todo' | 'empty';
export interface MapBlock { code: string; group: string; name: string; total: number; done: number; review: number; status: BlockStatus }

export const BLOCK_STATUS: Record<BlockStatus, { label: string; tile: string; dot: string }> = {
  done: { label: 'Xong', tile: 'border-success/50 bg-success-soft', dot: 'bg-success' },
  doing: { label: 'Đang làm', tile: 'border-info/50 bg-info-soft', dot: 'bg-info' },
  late: { label: 'Trễ hoặc vướng', tile: 'border-danger/50 bg-danger-soft', dot: 'bg-danger' },
  todo: { label: 'Chưa bắt đầu', tile: 'border-border bg-card', dot: 'bg-border-strong' },
  empty: { label: 'Chưa nạp bước', tile: 'border-dashed border-border bg-surface', dot: 'border border-border-strong' },
};

type Phase = 'A' | 'B' | 'C' | 'Q';
interface LotRow { code: string; name: string; startMonth: number; endMonth: number; contracted: boolean; current: number | null; stages: { no: number; done: number }[] }
interface CBlock { code: string; name: string; owner: string; total: number; done: number; anchor: string | null; status: BlockStatus }
interface Phases {
  stages: { no: number; name: string; total: number }[];
  lots: LotRow[];
  c: CBlock[];
  gate: { blocks: { code: string; name: string; total: number; open: number }[]; lots: string[] };
}

const PHASES: { value: Phase; label: string }[] = [{ value: 'A', label: 'A · Chuẩn bị đầu tư' }, { value: 'B', label: 'B · Thực hiện đầu tư' }, { value: 'C', label: 'C · Kết thúc, khai thác' }, { value: 'Q', label: 'Bản đồ quản trị' }];

/** BD-01: the project's three phases. A: the Concept blocks; B: each lot down its life stages; C: the close-out blocks. */
export function MapScreen() {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const phase = (PHASES.find((p) => p.value === params.get('phase'))?.value ?? 'A') as Phase;
  const { data: a } = useData<{ loaded: boolean; blocks: MapBlock[] }>(project.code ? `/api/concept/${project.code}/map` : null);
  const { data: bc } = useData<Phases>(project.code ? `/api/concept/${project.code}/phases` : null);
  const pick = (v: Phase) => { const next = new URLSearchParams(params); next.set('phase', v); router.replace(`${pathname}?${next}`, { scroll: false }); };
  const aDone = a?.blocks.filter((b) => b.status === 'done').length ?? 0;
  const bSteps = bc ? bc.lots.reduce((s, l) => s + l.stages.reduce((x, st) => x + st.done, 0), 0) : 0;
  const bTotal = bc ? bc.lots.length * bc.stages.reduce((s, st) => s + st.total, 0) : 0;
  const cDone = bc?.c.filter((b) => b.status === 'done').length ?? 0;

  return (
    <>
      <PageHeader title="Bản đồ vòng đời" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="A · Chuẩn bị đầu tư" value={a ? `${a.blocks.length} khối` : undefined} hint={a ? `${aDone} hoàn thành, ${a.blocks.length - aDone} chưa xong` : undefined} icon={Flag} tone={a && aDone < a.blocks.length ? 'danger' : 'success'} onClick={() => pick('A')} />
        <StatCard label="B · Thực hiện đầu tư" value={bc ? `${bc.lots.length} gói × ${bc.stages.length} chặng` : undefined} hint={bc ? `${bSteps}/${bTotal} bước đã có tài liệu` : undefined} icon={Layers} tone="info" onClick={() => pick('B')} />
        <StatCard label="C · Kết thúc, khai thác" value={bc ? `${bc.c.length} khối` : undefined} hint={bc ? `${cDone} hoàn thành` : undefined} icon={CircleCheck} tone="warning" onClick={() => pick('C')} />
      </div>
      <Tabs className="mb-4" tabs={PHASES} value={phase} onChange={pick} />
      {phase === 'A' && (!a ? <Skeleton className="h-96" /> : <PhaseA blocks={a.blocks} gate={bc?.gate} project={project.code!} />)}
      {phase === 'B' && (!bc ? <Skeleton className="h-96" /> : <PhaseB data={bc} project={project.code!} t1={project.current?.t1On} />)}
      {phase === 'C' && (!bc ? <Skeleton className="h-64" /> : <PhaseC blocks={bc.c} />)}
      {phase === 'Q' && project.code && <Governance project={project.code} />}
    </>
  );
}

function Legend() {
  return (
    <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
      {(Object.keys(BLOCK_STATUS) as BlockStatus[]).map((s) => <span key={s} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', BLOCK_STATUS[s].dot)} />{BLOCK_STATUS[s].label}</span>)}
    </div>
  );
}

function PhaseA({ blocks, gate, project }: { blocks: MapBlock[]; gate?: Phases['gate']; project: string }) {
  const groups = [...new Set(blocks.map((b) => b.group))];
  return (
    <>
      {!!gate?.blocks.length && !!gate.lots.length && (
        <div className="mb-4 rounded-md border border-danger/40 bg-danger-soft p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold text-danger"><OctagonAlert className="size-4" />Cổng khởi công đang chặn {gate.lots.join(', ')}</p>
          <ul className="mt-1 flex flex-col gap-0.5 pl-6 text-text-2">
            {gate.blocks.map((b) => <li key={b.code}><Link className="underline underline-offset-2 hover:no-underline" href={`/quy-trinh?project=${project}&block=${b.code}`}><b>{b.code}</b> {b.name}: {b.total ? `còn ${b.open}/${b.total} bước` : 'chưa nạp bước'}</Link></li>)}
          </ul>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {groups.map((g) => (
          <section key={g} className="flex flex-col gap-2">
            <h3 className="rounded-md bg-table-head px-3 py-2 text-sm font-semibold text-table-head-foreground">{g}</h3>
            {blocks.filter((b) => b.group === g).map((b) => (
              <Link
                key={b.code}
                href={`/quy-trinh?project=${project}&block=${b.code}`}
                className={cn('flex flex-col gap-1 rounded-md border p-3 transition hover:border-primary hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring', BLOCK_STATUS[b.status].tile)}
              >
                <span className="flex items-center gap-2 text-xs font-semibold tabular-nums text-muted"><span className={cn('size-2 rounded-full', BLOCK_STATUS[b.status].dot)} />{b.code}</span>
                <span className="text-sm font-medium text-foreground">{b.name}</span>
                <span className="text-xs tabular-nums text-muted">
                  {b.total ? `${b.done}/${b.total} bước xong` : <>{BLOCK_STATUS.empty.label} · <span className="text-primary">Mở để nạp</span></>}
                  {b.review > 0 && <span className="text-warning"> · {b.review} cần rà lại</span>}
                </span>
              </Link>
            ))}
          </section>
        ))}
      </div>
      <Legend />
    </>
  );
}

/** One row per lot, one cell per life stage; a cell opens the lot's papers at that stage. */
function PhaseB({ data, project, t1 }: { data: Phases; project: string; t1: string | null | undefined }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[56rem] text-sm">
        <thead className="bg-table-head text-table-head-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Gói</th>
            {data.stages.map((st) => <th key={st.no} className="px-2 py-2 text-left font-semibold">{st.no}. {st.name}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {data.lots.map((l) => (
            <tr key={l.code}>
              <td className="px-3 py-2">
                <Link href={`/ho-so-goi-thau/${l.code}?project=${project}`} className="font-semibold text-navy hover:underline">{l.code}</Link>
                <span className="block max-w-56 truncate text-xs text-muted" title={l.name}>{l.name} · {projectMonths(t1, l.startMonth, l.endMonth)}</span>
              </td>
              {data.stages.map((st, i) => {
                const done = l.stages[i]!.done;
                const state: BlockStatus = done === st.total ? 'done' : l.current === st.no ? (done ? 'doing' : 'todo') : 'empty';
                return (
                  <td key={st.no} className="px-1.5 py-1.5">
                    <Link href={`/ho-so-goi-thau/${l.code}?project=${project}#giai-doan-${st.no}`} className={cn('flex items-center justify-center rounded-md border px-2 py-1.5 text-xs tabular-nums hover:shadow-sm', BLOCK_STATUS[state].tile, l.current === st.no && 'ring-2 ring-primary/50')}>
                      {done}/{st.total}
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PhaseC({ blocks }: { blocks: CBlock[] }) {
  return (
    // short list: five close-out blocks
    <DataTable
      columns={[
        { id: 'code', header: 'Khối', kind: 'code', value: (b) => b.code },
        { id: 'name', header: 'Nội dung', value: (b) => b.name },
        { id: 'owner', header: 'Người theo dõi', value: (b) => b.owner },
        { id: 'anchor', header: 'Hạn theo kế hoạch', kind: 'date', value: (b) => (b.anchor ? vnDate(b.anchor) : null) },
        { id: 'done', header: 'Việc xong', kind: 'number', value: (b) => (b.total ? `${b.done}/${b.total}` : null) },
        { id: 'status', header: 'Trạng thái', kind: 'status', cell: (b) => <Badge tone={b.status === 'done' ? 'success' : b.status === 'late' ? 'danger' : b.status === 'doing' ? 'info' : 'neutral'}>{b.status === 'todo' ? 'Chưa đến hạn' : BLOCK_STATUS[b.status].label}</Badge> },
      ]}
      rows={blocks}
      rowKey={(b) => b.code}
    />
  );
}

interface Block { key: string; label: string; value: string; alert: boolean; href: string }

/** BD-02: one block per area of the project; a block that needs a look is marked, and each opens its screen. */
function Governance({ project }: { project: string }) {
  const { data } = useData<Block[]>(`/api/control/${project}/governance`);
  if (!data) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {data.map((b) => (
        <Link key={b.key} href={b.href} className={cn('flex flex-col gap-1 rounded-lg border bg-card p-4 hover:border-primary', b.alert ? 'border-danger/60' : 'border-border')}>
          <span className="flex items-center justify-between font-semibold text-navy">{b.label}{b.alert && <OctagonAlert className="size-4 text-danger" />}</span>
          <span className="text-sm text-muted">{b.value}</span>
        </Link>
      ))}
    </div>
  );
}
