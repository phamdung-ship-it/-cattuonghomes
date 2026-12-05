'use client';

import { api, Badge, Button, buttonVariants, Card, CardContent, CardHeader, DataTable, DatePicker, Dialog, DialogContent, Field, PageHeader, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

/** The customer's catalogue index and our per-project master tables share the menu item «Danh mục dùng chung». */
export function MasterTabs({ value }: { value: 'catalogs' | 'shared' | 'project' }) {
  const router = useRouter();
  return <Tabs className="mb-4" value={value} onChange={(v) => router.push(v === 'project' ? '/master-data?tab=du-an' : v === 'shared' ? '/master-data?tab=tai-chinh' : '/master-data')} tabs={[{ value: 'catalogs', label: 'Danh mục dùng chung' }, { value: 'shared', label: 'Đối tượng, ngân hàng, nhóm thu chi' }, { value: 'project', label: 'Dữ liệu gốc của dự án' }]} />;
}

type State = 'ok' | 'warn' | 'bad' | 'none';
interface Table { code: string; name: string; owner: string; ownerTitle: string; state: State; note: string; href: string | null }
interface Change { id: string; tableCode: string; field: string; before: string | null; after: string | null; reason: string; impact: { tasks?: { moved: number }; milestones?: number }; by: string | null; at: string }
interface Master { project: { code: string; t1On: string | null; months: number | null }; canChangeT1: boolean; pendingT1: { id: string; t1On: string } | null; tables: Table[]; changes: Change[] }
interface Impact { from: string; to: string; tasks: { moved: number; kept: number; done: number }; milestones: { code: string | null; name: string; from: string | null; to: string | null }[] }

const STATE: Record<State, { label: string; tone: Tone }> = { ok: { label: 'Đủ', tone: 'success' }, warn: { label: 'Còn thiếu', tone: 'warning' }, bad: { label: 'Chưa nạp', tone: 'danger' }, none: { label: 'Chưa có', tone: 'neutral' } };

const COLUMNS: Column<Table>[] = [
  { id: 'name', header: 'Bảng', value: (t) => t.name, cell: (t) => (t.href ? <Link className="text-link" href={t.href}>{t.name}</Link> : t.name) },
  { id: 'owner', header: 'Chủ dữ liệu', value: (t) => t.ownerTitle },
  { id: 'note', header: 'Tình trạng', value: (t) => t.note },
  { id: 'state', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={STATE[t.state].tone}>{STATE[t.state].label}</Badge> },
];

/** MD-A / MD-B / MD-C: the project's 19 master tables, what each lacks and who fills it, and the changes that moved the plan. */
export function MasterDataScreen({ canPreview }: { canPreview: boolean }) {
  const project = useProject();
  const { data, reload } = useData<Master>(project.code ? `/api/master-data/${project.code}` : null);
  return (
    <>
      <PageHeader title="Danh mục dùng chung" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} actions={<Link href="/nap-du-lieu" className={buttonVariants({ size: 'sm' })}><FileSpreadsheet />Nạp từ Excel</Link>} />
      <ScreenTabs />
      <MasterTabs value="project" />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_24rem]">
          {/* short list: the nineteen master tables of spec 3.1 and 13.3 */}
          {/* Tables the app cannot fill yet are left out: a row nobody can act on is noise to the user. */}
          <DataTable columns={COLUMNS} rows={data.tables.filter((t) => t.state !== 'none')} rowKey={(t) => t.code} />
          <div className="flex flex-col gap-5">
            {canPreview && data.project.t1On && <T1Card key={`${data.project.code}-${data.project.t1On}-${data.pendingT1?.id}`} project={data.project.code} t1On={data.project.t1On} pending={data.pendingT1} canApply={data.canChangeT1} onDone={reload} />}
            <Card>
              <CardHeader title="Nhật ký thay đổi" />
              <CardContent>
                {!data.changes.length ? <p className="text-sm text-muted">Chưa có thay đổi nào.</p> : (
                  <ul className="flex flex-col gap-3 text-sm">
                    {data.changes.map((c) => (
                      <li key={c.id} className="flex flex-col gap-0.5">
                        <span className="font-medium">Ngày bắt đầu kế hoạch {vnDate(c.before)} → {vnDate(c.after)}</span>
                        <span className="text-muted">{c.reason}</span>
                        <span className="text-xs text-faint">{c.by ?? '—'} · {new Date(c.at).toLocaleString('vi-VN')}{c.impact.tasks ? ` · ${c.impact.tasks.moved} việc, ${c.impact.milestones ?? 0} mốc đổi ngày` : ''}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

/** Spec 3.2: a high-impact field shows what it would move before it is changed; BOD-01 applies it. */
function T1Card({ project, t1On, pending, canApply, onDone }: { project: string; t1On: string; pending: Master['pendingT1']; canApply: boolean; onDone: () => void }) {
  const [next, setNext] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader title="Ngày bắt đầu kế hoạch (T1)" />
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm">Hiện tại: <b className="tabular-nums">{vnDate(t1On)}</b></p>
        {pending && <p className="text-sm">Đề nghị đổi sang <b className="tabular-nums">{vnDate(pending.t1On)}</b> đang <Link className="text-primary hover:underline" href={`/phe-duyet/${pending.id}`}>chờ Giám đốc Khối duyệt</Link>.</p>}
        <Field label="Ngày bắt đầu mới" htmlFor="t1"><DatePicker id="t1" value={next} onChange={setNext} /></Field>
        <Button disabled={!next || next === t1On} onClick={() => setOpen(true)}>Xem trước tác động</Button>
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <T1Impact project={project} from={t1On} to={next} canApply={canApply} canAsk={!pending} onDone={() => { setOpen(false); onDone(); }} />}
      </Dialog>
    </Card>
  );
}

const MILESTONES: Column<Impact['milestones'][number]>[] = [
  { id: 'code', header: 'Mốc', kind: 'code', value: (m) => m.code ?? '—' },
  { id: 'name', header: 'Tên mốc', value: (m) => m.name },
  { id: 'from', header: 'Ngày cũ', kind: 'date', value: (m) => vnDate(m.from) },
  { id: 'to', header: 'Ngày mới', kind: 'date', value: (m) => vnDate(m.to) },
];

/** What moving T1 does, worked out on the server, then the reason and the send in the same window. */
function T1Impact({ project, from, to, canApply, canAsk, onDone }: { project: string; from: string; to: string; canApply: boolean; canAsk: boolean; onDone: () => void }) {
  const [impact, setImpact] = useState<Impact | null>(null);
  const [reason, setReason] = useState('');
  useEffect(() => {
    api<Impact>(`/api/master-data/${project}/t1/preview`, { method: 'POST', body: { t1On: to } }).then(setImpact, (e: Error) => toast.error(e.message));
  }, [project, to]);
  const send = (path: string, done: string) => api(`/api/master-data/${project}/${path}`, { method: 'POST', body: { t1On: to, reason } })
    .then(() => { toast.success(done); onDone(); }, (e: Error) => toast.error(e.message));
  const ready = reason.trim().length >= 5 && !!impact;
  return (
    <DialogContent
      title={`Đổi ngày bắt đầu ${vnDate(from)} → ${vnDate(to)}`}
      size="lg"
      footer={canApply
        ? <Button variant="primary" disabled={!ready} onClick={() => send('t1', 'Đã đổi ngày bắt đầu và tính lại kế hoạch')}>Duyệt và áp dụng</Button>
        : canAsk && <Button variant="primary" disabled={!ready} onClick={() => send('t1/request', 'Đã gửi Giám đốc Khối duyệt')}>Gửi Giám đốc Khối duyệt</Button>}
    >
      {!impact ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Đang tính các việc và mốc bị dời…</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Việc đổi ngày" value={String(impact.tasks.moved)} tone="warning" />
            <StatCard label="Việc giữ nguyên" value={String(impact.tasks.kept)} hint={`${impact.tasks.done} việc đã xong`} tone="info" />
            <StatCard label="Mốc dịch ngày" value={String(impact.milestones.length)} tone={impact.milestones.length ? 'warning' : 'success'} />
          </div>
          {impact.milestones.length > 0 && <DataTable columns={MILESTONES} rows={impact.milestones} rowKey={(m) => `${m.code}-${m.name}`} />}
          {(canApply || canAsk) && <Field label="Lý do" htmlFor="reason"><Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ít nhất 5 ký tự" /></Field>}
        </div>
      )}
    </DialogContent>
  );
}
