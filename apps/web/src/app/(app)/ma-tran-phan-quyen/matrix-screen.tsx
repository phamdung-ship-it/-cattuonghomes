'use client';

import { DESK, SUBSYSTEMS } from '@/lib/modules';
import { ScreenTabs } from '@/components/screen-tabs';
import { api, fold, Badge, Button, Card, CheckMark, cn, downloadXlsx, Input, PageHeader, Skeleton, StatCard, Tabs, toast, useData } from '@home/ui';
import { Clock, Download, KeyRound, Search, ShieldCheck, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useMemo, useState } from 'react';

/** Each right with the menu screens it opens, so the grid can be searched by the names people see. */
const SCREENS_OF = (() => {
  const out = new Map<string, string[]>();
  for (const m of [DESK, ...SUBSYSTEMS]) for (const it of m.items) for (const k of (it as { perm?: string[] | null }).perm ?? []) {
    const list = out.get(k) ?? [];
    if (!list.includes(it.label)) list.push(it.label);
    out.set(k, list);
  }
  return out;
})();

interface Right { key: string; subsystem: string; feature: string; action: string; hint: string; implies: string | null }
interface Seat { code: string; title: string; department: string; departmentName: string; permissions: string[]; pending: string[] | null }
interface Matrix { subsystems: { key: string; title: string }[]; items: Right[]; positions: Seat[]; direct: boolean }

const COL = '5.75rem';
const LABEL = '19rem';

/**
 * Who may do what, in one grid: rows are the features of each subsystem with their actions, columns the seats of the
 * org chart. The rows come from the permission registry in the API, so a new feature appears here without touching this
 * screen; ticks are saved per seat through the same rights change as the seat screen (the director approves, IC-04).
 * A feature's «Xem» shows a soft tick on every seat holding another right of that feature: the API grants it with them.
 */
export function MatrixScreen({ focus, canEdit }: { focus: string | null; canEdit: boolean }) {
  const router = useRouter();
  const { data, reload } = useData<Matrix>('/api/access-matrix');
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [dept, setDept] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);

  const focusDept = data?.positions.find((p) => p.code === focus)?.department;
  const shownDept = dept ?? focusDept ?? 'all';
  const departments = useMemo(() => [...new Map((data?.positions ?? []).map((p) => [p.department, p.departmentName])).entries()], [data]);
  const seats = (data?.positions ?? []).filter((p) => shownDept === 'all' || p.department === shownDept);
  const rightsOf = (s: Seat) => draft[s.code] ?? s.permissions;
  const has = (s: Seat, k: string) => rightsOf(s).includes(k);
  const impliedBy = useMemo(() => new Map((data?.items ?? []).filter((r) => r.implies).map((r) => [r.key, r.implies!])), [data]);
  const implied = (s: Seat, k: string) => !has(s, k) && rightsOf(s).some((x) => impliedBy.get(x) === k);
  const changed = Object.entries(draft).filter(([code, list]) => {
    const saved = data?.positions.find((p) => p.code === code)?.permissions ?? [];
    return list.length !== saved.length || list.some((k) => !saved.includes(k));
  });
  const cellChanged = (s: Seat, k: string) => !!draft[s.code] && draft[s.code]!.includes(k) !== s.permissions.includes(k);
  const toggle = (s: Seat, k: string) => setDraft((d) => {
    const cur = d[s.code] ?? s.permissions;
    return { ...d, [s.code]: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] };
  });
  // The menu names a screen by its own label («Sổ tiếp nhận trình ký»), not by the feature: both must find the right.
  const rows = (data?.items ?? []).filter((r) => !q || fold(`${r.feature} ${r.action} ${r.hint} ${(SCREENS_OF.get(r.key) ?? []).join(' ')}`).includes(fold(q)));

  async function save() {
    setSaving(true);
    let pending = 0;
    let applied = 0;
    for (const [code, permissions] of changed) {
      try {
        const r = await api<{ accessChange?: { status: string } }>(`/api/positions/${code}`, { method: 'PATCH', body: { permissions } });
        if (r.accessChange?.status === 'PENDING') pending++; else applied++;
      } catch (e) { toast.error(`${code}: ${(e as Error).message}`); }
    }
    setSaving(false);
    setDraft({});
    reload();
    if (applied) toast.success(`Đã áp dụng quyền mới cho ${applied} vị trí`);
    if (pending) toast.success(`Đã gửi Giám đốc Khối duyệt thay đổi quyền của ${pending} vị trí`);
  }

  // «Xuất Excel»: the grid as shown (department tab and search), one column a seat, «x» where the seat holds the right.
  const exportXlsx = () => data && downloadXlsx('Ma-tran-phan-quyen', ['Nhóm', 'Tính năng', 'Thao tác', ...seats.map((s) => s.title)],
    data.subsystems.flatMap((sub) => rows.filter((r) => r.subsystem === sub.key).map((r) => [sub.title, r.feature, r.action, ...seats.map((s) => (has(s, r.key) ? 'x' : implied(s, r.key) ? 'x (kèm quyền khác)' : ''))])));

  if (!data) return <><PageHeader title="Ma trận phân quyền" /><Skeleton className="h-[32rem]" /></>;
  const waiting = data.positions.filter((p) => p.pending).length;

  return (
    <>
      <PageHeader
        title="Ma trận phân quyền"
        description={!canEdit ? 'Quyền của từng vị trí; bạn chỉ được xem, không sửa' : data.direct ? 'Tích ô để cấp quyền cho vị trí; lưu là có hiệu lực ngay' : 'Tích ô để cấp quyền cho vị trí; thay đổi chờ Giám đốc Khối duyệt rồi mới có hiệu lực'}
        actions={<>
          <Button size="sm" onClick={() => void exportXlsx()}><Download />Xuất Excel</Button>
          {changed.length > 0 && <>
            <Button size="sm" onClick={() => setDraft({})} disabled={saving}>Bỏ thay đổi</Button>
            <Button size="sm" variant="primary" loading={saving} onClick={() => void save()}>Lưu thay đổi của {changed.length} vị trí</Button>
          </>}
        </>}
      />
      <ScreenTabs />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Vị trí đang dùng" value={String(data.positions.length)} hint={`${departments.length} phòng ban`} icon={Users} tone="info" />
        <StatCard label="Quyền theo tính năng" value={String(data.items.length)} hint={`${new Set(data.items.map((r) => r.feature)).size} tính năng · ${data.subsystems.length} nhóm`} icon={KeyRound} tone="violet" />
        <StatCard label="Thay đổi chờ duyệt" value={String(waiting)} hint={waiting ? 'Chờ Giám đốc Khối duyệt · ô viền vàng' : 'Không có'} icon={Clock} tone={waiting ? 'warning' : 'success'} onClick={waiting ? () => router.push('/phe-duyet') : undefined} />
      </div>

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Tabs value={shownDept} onChange={setDept}
          tabs={[{ value: 'all', label: 'Tất cả', count: data.positions.length }, ...departments.map(([code, name]) => ({ value: code, label: name, count: data.positions.filter((p) => p.department === code).length }))]} />
        <div className="relative w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tính năng…" />
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="max-h-[calc(100vh-17rem)] overflow-auto">
          <div className="grid w-max min-w-full" style={{ gridTemplateColumns: `${LABEL} repeat(${seats.length}, ${COL})` }}>
            <div className="sticky left-0 top-0 z-30 flex items-end border-b border-r border-border bg-table-head px-4 py-3 text-xs font-semibold uppercase tracking-wider text-table-head-foreground">Tính năng · thao tác</div>
            {seats.map((s) => (
              <div key={s.code} title={`${s.title} (${s.code})`}
                className={cn('sticky top-0 z-20 flex flex-col justify-end gap-1 border-b border-r border-border bg-table-head px-2 py-2 text-center', s.code === focus && 'bg-primary-soft')}>
                <span className="line-clamp-3 text-xs font-semibold leading-tight text-table-head-foreground">{s.title}</span>
                {s.pending && <Badge tone="warning">Chờ Giám đốc Khối duyệt</Badge>}
              </div>
            ))}

            {data.subsystems.map((sub) => {
              const items = rows.filter((r) => r.subsystem === sub.key);
              if (!items.length) return null;
              return (
                <Fragment key={sub.key}>
                  <div className="sticky left-0 z-10 flex items-center gap-2 border-b border-r border-border bg-surface-2 px-4 py-2">
                    <ShieldCheck className="size-4 text-primary" />
                    <span className="text-sm font-bold uppercase tracking-wider text-navy">{sub.title}</span>
                  </div>
                  <div className="border-b border-border bg-surface-2" style={{ gridColumn: `span ${seats.length}` }} />
                  {items.map((r, i) => {
                    const first = i === 0 || items[i - 1]!.feature !== r.feature;
                    const holders = seats.filter((s) => has(s, r.key) || implied(s, r.key)).length;
                    return (
                      <Fragment key={r.key}>
                        <div title={r.hint} className={cn('sticky left-0 z-10 flex items-center justify-between gap-3 border-r border-border bg-card px-4 py-2', first ? 'border-t' : '')}>
                          <span className="flex min-w-0 flex-col">
                            {first && <span className="truncate font-semibold text-navy">{r.feature}</span>}
                            <span className={cn('truncate text-sm', first ? 'text-text-2' : 'pl-3 text-text-2')}>{r.action}</span>
                            {first && SCREENS_OF.has(r.key) && <span className="truncate text-xs text-muted" title={SCREENS_OF.get(r.key)!.join(', ')}>Màn: {SCREENS_OF.get(r.key)!.join(', ')}</span>}
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-faint">{holders}/{seats.length}</span>
                        </div>
                        {seats.map((s) => {
                          const on = has(s, r.key);
                          const soft = implied(s, r.key);
                          const waitingHere = !!s.pending && s.pending.includes(r.key) !== s.permissions.includes(r.key);
                          return (
                            <button key={s.code} type="button" role="checkbox" aria-checked={on || soft} aria-label={`${r.feature} · ${r.action} — ${s.title}`}
                              title={soft ? 'Có sẵn vì vị trí giữ quyền khác của tính năng này' : undefined}
                              disabled={!canEdit || soft} onClick={() => toggle(s, r.key)}
                              className={cn('grid place-items-center border-r border-border transition-colors', canEdit && !soft && 'cursor-pointer hover:bg-surface-2', first && 'border-t',
                                cellChanged(s, r.key) && 'bg-primary-soft', waitingHere && 'ring-2 ring-inset ring-warning', s.code === focus && !cellChanged(s, r.key) && 'bg-primary-soft/40')}>
                              <CheckMark checked={on} implied={soft} />
                            </button>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
          </div>
        </div>
      </Card>
    </>
  );
}
