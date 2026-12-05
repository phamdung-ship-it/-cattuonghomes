'use client';

import { api, Badge, Button, DataTable, Field, PageHeader, prompt, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, toast, useData, type Column, type Tone } from '@home/ui';
import { Bot, Check, CornerUpLeft, Eye, FilePen, ListChecks, Pause, Play, Sparkles, UserCog, Zap } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Markdown } from '@/components/chat/markdown';
import { Line } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

interface Staff {
  code: string; name: string; owner: string; ownerTitle: string; ownerNote: string; risk: string;
  role: string; duties: string[]; data: string; outputs: string; kpi: string; limits: string;
  level: string; maxAutonomy: string; active: boolean; pausedBy: string | null; pausedAt: string | null; note: string;
  canEdit: boolean; canRaise: boolean; lines: number; whole: number; drafts: number; open: number; works: number; toReview: number;
}
interface Job { staff: string; key: string; name: string; hour: number; weekday: number | null }
interface Work {
  id: string; code: string; staffCode: string; staffName: string; title: string; checked: number; flagged: number; status: string; trigger: string;
  createdAt: string; reviewedAt: string | null; note: string; canReview: boolean; body?: string; links?: { label: string; href: string }[]; reviewedByName?: string; triggeredByName?: string;
}
const WORK_STATE: Record<string, { label: string; tone: Tone }> = {
  NEW: { label: 'Chờ xem', tone: 'warning' }, ACCEPTED: { label: 'Đã duyệt', tone: 'success' }, RETURNED: { label: 'Đã trả lại', tone: 'danger' }, NOTHING: { label: 'Không có gì', tone: 'neutral' },
};
const WEEKDAY = ['', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật'];
const when = (j: Job) => `${j.weekday ? `${WEEKDAY[j.weekday]} hằng tuần` : 'Hằng ngày'}, ${j.hour}:00`;
const stamp = (d: string) => new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
interface DigitalStaff { total: number; rows: Staff[]; waiting: number; unchangedRate: number | null }

const DEPARTMENT: Record<string, string> = {
  BOD: 'Ban Giám đốc', PMO: 'Quản lý dự án', FIN: 'Kế toán – Tài chính', ADM: 'Hành chính – Tổng hợp', SAL: 'Kinh doanh', IC: 'Kiểm soát nội bộ',
};
const departmentOf = (s: Staff) => DEPARTMENT[s.owner.split('-')[1] ?? ''] ?? s.owner;
const LEVEL: Record<string, string> = { L0: 'L0 – Gợi ý', L1: 'L1 – Soạn nháp, người xác nhận', L2: 'L2 – Tự động trong giới hạn' };

const columnsFor = (open: (s: Staff) => void): Column<Staff>[] => [
  { id: 'name', header: 'Nhân sự số', value: (s) => s.name, cell: (s) => <b className="text-navy">{s.name}</b> },
  { id: 'code', header: 'Mã', kind: 'code', value: (s) => s.code },
  { id: 'department', header: 'Phòng ban', kind: 'status', value: departmentOf },
  { id: 'owner', header: 'Vị trí phụ trách', value: (s) => s.ownerTitle },
  { id: 'level', header: 'Tự chủ (hiện / tối đa)', kind: 'code', value: (s) => `${s.level} / ${s.maxAutonomy}` },
  { id: 'state', header: 'Trạng thái', kind: 'status', value: (s) => (s.active ? 'Đang chạy' : 'Tạm dừng'), cell: (s) => <Badge tone={s.active ? 'success' : 'warning'}>{s.active ? 'Đang chạy' : 'Tạm dừng'}</Badge> },
  { id: 'review', header: 'Chờ xem', kind: 'number', value: (s) => s.toReview || null },
  { id: 'works', header: 'Đã làm', kind: 'number', value: (s) => s.works || null },
  { id: 'act', header: '', kind: 'actions', cell: (s) => <RowAction icon={<UserCog />} label="Hồ sơ" onClick={() => open(s)} /> },
];

/** Phụ lục I: the thirteen digital staff, who answers for each, how far each may act alone; QC-14 lets the owner stop one at once. */
export function DigitalStaffScreen() {
  const router = useRouter();
  const work = useSearchParams().get('work');
  const { data, reload } = useData<DigitalStaff>('/api/digital-staff');
  const { data: works, reload: reloadWorks } = useData<Work[]>('/api/digital-staff-work');
  const { data: jobs } = useData<Job[]>('/api/digital-staff-work/jobs');
  const [tab, setTab] = useState<'staff' | 'work'>(work ? 'work' : 'staff');
  const [openCode, setOpenCode] = useState<string | null>(null);
  if (!data) return <><PageHeader title="Nhân sự số" /><Skeleton className="h-96" /></>;
  const running = data.rows.filter((s) => s.active).length;
  const opened = data.rows.find((s) => s.code === openCode);
  const refresh = () => { reload(); reloadWorks(); };
  const showWork = (id: string | null) => router.replace(id ? `/nhan-su-so?work=${id}` : '/nhan-su-so', { scroll: false });
  const workCols: Column<Work>[] = [
    { id: 'at', header: 'Lúc', kind: 'date', value: (w) => w.createdAt, cell: (w) => stamp(w.createdAt) },
    { id: 'staff', header: 'Nhân sự số', value: (w) => w.staffName, cell: (w) => <b className="text-navy">{w.staffName}</b> },
    { id: 'title', header: 'Việc', value: (w) => w.title },
    { id: 'flagged', header: 'Cần xem', kind: 'number', value: (w) => w.flagged || null },
    { id: 'checked', header: 'Đã kiểm', kind: 'number', value: (w) => w.checked },
    { id: 'state', header: 'Trạng thái', kind: 'status', value: (w) => WORK_STATE[w.status]?.label, cell: (w) => <Badge tone={WORK_STATE[w.status]?.tone}>{WORK_STATE[w.status]?.label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (w) => <RowAction icon={<Eye />} label="Xem" onClick={() => showWork(w.id)} /> },
  ];
  return (
    <>
      <PageHeader title="Nhân sự số" />
      
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Đang chạy" value={`${running} / ${data.rows.length}`} hint={running < data.rows.length ? `${data.rows.length - running} tạm dừng` : 'Không có tạm dừng'} icon={Bot} tone={running < data.rows.length ? 'warning' : 'success'} />
        <StatCard label="Bản nháp chờ xem" value={String(data.waiting)} icon={FilePen} tone="warning" onClick={() => setTab('work')} />
        <StatCard label="Việc đã làm" value={String(works?.length ?? 0)} icon={ListChecks} tone="info" onClick={() => setTab('work')} />
        <StatCard label="Tỷ lệ được duyệt" value={data.unchangedRate === null ? 'Chưa có' : `${data.unchangedRate.toLocaleString('vi-VN')}%`} icon={Sparkles} tone="success" />
      </div>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'staff', label: 'Nhân sự số', count: data.rows.length }, { value: 'work', label: 'Việc đã làm', count: works?.length }]} />
      {tab === 'staff'
        // short list: thirteen rows, fixed by Phụ lục I
        ? <DataTable columns={columnsFor((s) => setOpenCode(s.code))} rows={data.rows} rowKey={(s) => s.code} onRowClick={(s) => setOpenCode(s.code)} />
        : <DataTable columns={workCols} rows={works ?? []} rowKey={(w) => w.id} paging="local" onRowClick={(w) => showWork(w.id)} emptyText="Chưa có việc nào. Mở một nhân sự số và bấm «Chạy ngay» để chạy thử." />}
      {opened && <StaffSheet staff={opened} jobs={(jobs ?? []).filter((j) => j.staff === opened.code)} recent={(works ?? []).filter((w) => w.staffCode === opened.code).slice(0, 5)} onOpenWork={(id) => { setOpenCode(null); showWork(id); }} onClose={() => setOpenCode(null)} onSaved={refresh} />}
      {work && <WorkSheet id={work} onClose={() => showWork(null)} onDone={refresh} />}
    </>
  );
}

function WorkSheet({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { data: w, reload } = useData<Work>(`/api/digital-staff-work/${id}`);
  const [busy, setBusy] = useState(false);
  async function act(path: 'accept' | 'return') {
    const note = path === 'return' ? await prompt('Lý do trả lại', { confirmLabel: 'Trả lại' }) : '';
    if (note === null || note === undefined) return;
    setBusy(true);
    try {
      await api(`/api/digital-staff-work/${id}/${path}`, { method: 'POST', body: { note } });
      toast.success(path === 'accept' ? 'Đã duyệt' : 'Đã trả lại');
      reload();
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={w ? `${w.staffName}: ${w.title}` : 'Việc của nhân sự số'} description={w ? `${w.code} · ${stamp(w.createdAt)} · ${w.trigger === 'MANUAL' ? `chạy thử bởi ${w.triggeredByName}` : 'chạy theo lịch'}` : undefined} size="lg"
        footer={w?.canReview && w.status === 'NEW' ? <div className="flex gap-2"><Button loading={busy} onClick={() => act('return')}><CornerUpLeft />Trả lại</Button><Button variant="primary" loading={busy} onClick={() => act('accept')}><Check />Duyệt</Button></div> : undefined}>
        {!w ? <Skeleton className="h-64" /> : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={WORK_STATE[w.status]?.tone}>{WORK_STATE[w.status]?.label}</Badge>
              <Badge tone="info">AI lập</Badge>
              {w.reviewedAt && <span className="text-xs text-muted">{w.reviewedByName}, {stamp(w.reviewedAt)}{w.note ? ` · ${w.note}` : ''}</span>}
            </div>
            <Markdown text={w.body ?? ''} staffName={() => null} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function StaffSheet({ staff: s, jobs, recent, onOpenWork, onClose, onSaved }: { staff: Staff; jobs: Job[]; recent: Work[]; onOpenWork: (id: string) => void; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  async function runNow() {
    setRunning(true);
    try {
      const done = await api<Work[]>(`/api/digital-staff-work/run/${s.code}`, { method: 'POST' });
      const found = done.reduce((n, w) => n + w.flagged, 0);
      toast.success(found ? `${s.name} đã làm xong ${done.length} việc, ${found} mục cần xem` : `${s.name} đã kiểm xong, không có gì cần xử lý`);
      onSaved();
      const first = done.find((w) => w.flagged);
      if (first) onOpenWork(first.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  }
  async function save(change: { active?: boolean; autonomy?: string; note?: string }, done: string) {
    setBusy(true);
    try {
      await api(`/api/digital-staff/${s.code}`, { method: 'PATCH', body: change });
      toast.success(done);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pause() {
    const note = await prompt(`Lý do dừng ${s.name}`, { confirmLabel: 'Dừng ngay' });
    if (note) await save({ active: false, note }, 'Đã dừng');
  }
  const top = Number(s.maxAutonomy[1]);
  const levels = ['L0', 'L1', 'L2'].filter((l, i) => i <= top && (s.canRaise || l <= s.level)).map((l) => ({ value: l, label: LEVEL[l]! }));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={s.name} description={`${s.code} · ${s.ownerTitle}`} size="lg">
        <div className="flex flex-col gap-4">
          {s.canEdit && (
            <div className="flex flex-col gap-3 rounded-md border border-border p-3">
              <Field label="Mức tự chủ" htmlFor="level">
                <Select id="level" value={s.level} options={levels} onChange={(v) => v !== s.level && save({ autonomy: v }, 'Đã đổi mức tự chủ')} />
              </Field>
              {s.active && !!jobs.length && <Button variant="primary" loading={running} onClick={runNow}><Zap />Chạy ngay</Button>}
              {s.active
                ? <Button variant="danger" loading={busy} onClick={pause}><Pause />Dừng ngay</Button>
                : <Button loading={busy} onClick={() => save({ active: true, note: '' }, 'Đã cho chạy lại')}><Play />Cho chạy lại</Button>}
            </div>
          )}
          <div>
            <Line label="Trạng thái"><Badge tone={s.active ? 'success' : 'warning'}>{s.active ? 'Đang chạy' : 'Tạm dừng'}</Badge></Line>
            {!s.active && s.pausedBy && <Line label="Dừng bởi">{s.pausedBy}{s.pausedAt ? `, ${vnDate(s.pausedAt)}` : ''}</Line>}
            {!s.active && s.note && <Line label="Lý do">{s.note}</Line>}
            <Line label="Tự chủ">{LEVEL[s.level]} (tối đa {s.maxAutonomy})</Line>
            <Line label="Phụ trách">{s.ownerNote}</Line>
            <Line label="Rủi ro">{s.risk}</Line>
          </div>
          <Part title="Việc tự chạy">{jobs.length ? <ul className="list-disc pl-5">{jobs.map((j) => <li key={j.key}>{j.name} <span className="text-muted">· {when(j)}</span></li>)}</ul> : 'Chưa có việc tự chạy.'}</Part>
          {!!recent.length && <Part title="Gần đây"><ul className="flex flex-col gap-1">{recent.map((w) => <li key={w.id}><button type="button" className="flex w-full items-center gap-2 text-left hover:text-link" onClick={() => onOpenWork(w.id)}><Badge tone={WORK_STATE[w.status]?.tone}>{WORK_STATE[w.status]?.label}</Badge><span className="flex-1 truncate">{w.title}</span><span className="text-xs text-muted">{stamp(w.createdAt)}</span></button></li>)}</ul></Part>}
          <Part title="Vai trò">{s.role}</Part>
          <Part title="Nhiệm vụ"><ul className="list-disc pl-5">{s.duties.map((d) => <li key={d}>{d}</li>)}</ul></Part>
          <Part title="Quyền dữ liệu">{s.data}</Part>
          <Part title="Đầu ra">{s.outputs}</Part>
          <Part title="KPI">{s.kpi}</Part>
          <Part title="Giới hạn">{s.limits}</Part>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="text-sm"><h3 className="mb-1 font-semibold text-navy">{title}</h3><div className="leading-6">{children}</div></section>;
}
