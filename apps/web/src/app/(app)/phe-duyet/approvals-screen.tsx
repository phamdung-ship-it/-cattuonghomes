'use client';

import { Ago, api, Badge, Button, DataTable, Dialog, DialogContent, Field, formatMoney, PageHeader, Tabs, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { Check, CheckCheck, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { labelOf } from '@/lib/catalog';
import { GROUP_OF, REQUEST_STATUSES, STATUS_TONE, type Subsystem } from '@/lib/approvals';
import { personLabel } from '@/lib/people';
import { ProjectName } from '@/components/project-name';

interface Request {
  id: string; title: string; docRef: string; amount: string; status: keyof typeof STATUS_TONE; createdAt: string;
  rule: { code: string; name: string }; createdBy: { fullName: string; employeeCode: string | null }; steps: { label: string }[];
  projectCode: string | null; due: string; note: string | null; needsBasis: boolean;
}
interface WorkAction { label: string; path: string; body?: object; primary?: boolean; reason?: boolean | string }
interface Work { kind: string; id: string; project: string; group: string; title: string; detail: string; amount: string | null; createdAt: string; link: string; actions: WorkAction[] }

type Box = 'waiting' | 'mine' | 'all';
type Group = 'all' | Subsystem;

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
function Due({ on }: { on: string }) {
  const days = Math.round((Date.parse(on) - Date.parse(today())) / 86_400_000);
  return <Badge tone={days < 0 ? 'danger' : days <= 1 ? 'warning' : 'neutral'} title={vnDate(on)}>{days < 0 ? `Quá ${-days} ngày` : days === 0 ? 'Hôm nay' : `Còn ${days} ngày`}</Badge>;
}

const COLUMNS: Column<Request>[] = [
  { id: 'project', header: 'Dự án', kind: 'code', cell: (r) => <ProjectName code={r.projectCode} />, value: (r) => r.projectCode },
  { id: 'rule', header: 'Loại', value: (r) => r.rule.name },
  { id: 'title', header: 'Nội dung', sortable: true, value: (r) => r.title },
  { id: 'amount', header: 'Giá trị', kind: 'money', sortable: true, value: (r) => (Number(r.amount) ? Number(r.amount) : null) },
  { id: 'createdBy', header: 'Người lập', value: (r) => personLabel(r.createdBy) },
  { id: 'createdAt', header: 'Ngày trình', sortable: true, cell: (r) => <Ago value={r.createdAt} /> },
  { id: 'note', header: 'Điểm cần lưu ý', value: (r) => r.note },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{labelOf(REQUEST_STATUSES, r.status)}</Badge> },
];

/**
 * One inbox for everything waiting on me: requests of the approval matrix (finance, project exceptions, KPI grades)
 * and the project's own sign-offs (quantities, payment value, site logs, weekly reports), split by subsystem.
 */
export function ApprovalsScreen({ viewAll }: { viewAll: boolean }) {
  const router = useRouter();
  const [box, setBox] = useState<Box>('waiting');
  const [group, setGroup] = useState<Group>('all');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rejecting, setRejecting] = useState<{ title: string; label?: string; run: (note: string) => Promise<unknown> } | null>(null);
  const project = useProject();
  const waiting = box === 'waiting';
  const rules = group === 'all' ? undefined : Object.entries(GROUP_OF).filter(([, g]) => g === group).map(([c]) => c).join(',');
  const list = useList<Request>('/api/approvals', { id: 'createdAt', dir: 'desc' }, { box, ...(rules ? { rule: rules } : {}) });
  const work = useData<Work[]>(waiting ? '/api/my-work' : null);
  // KPI turns belong to Vận hành; the rest are the project's own sign-offs.
  const projectWork = (work.data ?? []).filter((w) => group === 'all' || group === (w.kind === 'kpi' ? 'ops' : 'pm'));
  const reload = () => { list.reload(); work.reload(); setPicked(new Set()); };

  const approve = (r: Request) => (r.needsBasis
    ? setRejecting({ title: r.title, label: 'Số văn bản thẩm định hoặc nghị quyết làm căn cứ', run: (note) => api(`/api/approvals/${r.id}/approve`, { method: 'POST', body: { note } }).then(() => { toast.success('Đã duyệt'); reload(); }) })
    : api(`/api/approvals/${r.id}/approve`, { method: 'POST', body: {} }).then(() => { toast.success('Đã duyệt'); reload(); }, (e: Error) => toast.error(e.message)));
  const reject = (r: Request) => setRejecting({ title: r.title, run: (note) => api(`/api/approvals/${r.id}/reject`, { method: 'POST', body: { note } }).then(() => { toast.success('Đã từ chối'); reload(); }) });
  async function approveMany() {
    const ids = [...picked];
    const failed: string[] = [];
    for (const id of ids) await api(`/api/approvals/${id}/approve`, { method: 'POST', body: {} }).catch((e: Error) => failed.push(e.message));
    if (failed.length) toast.error(`${failed.length}/${ids.length} hồ sơ chưa duyệt được: ${failed[0]}`);
    else toast.success(`Đã duyệt ${ids.length} hồ sơ`);
    reload();
  }
  const run = (w: Work, a: WorkAction) => (a.reason
    ? setRejecting({ title: w.title, label: typeof a.reason === 'string' ? a.reason : undefined, run: (note) => api(`/api${a.path}`, { method: 'POST', body: { note } }).then(() => { toast.success(typeof a.reason === 'string' ? `${a.label}: ${w.title}` : 'Đã trả lại'); reload(); }) })
    : api(`/api${a.path}`, { method: 'POST', body: a.body ?? {} }).then(() => { toast.success(`${a.label}: ${w.title}`); reload(); }, (e: Error) => toast.error(e.message)));

  const columns: Column<Request>[] = waiting
    ? [
        ...COLUMNS.filter((c) => c.id !== 'status'),
        { id: 'due', header: 'Hạn', kind: 'status', cell: (r) => <Due on={r.due} /> },
        {
          id: 'act', header: '', kind: 'actions', cell: (r) => (
            <span className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
              <Button size="sm" onClick={() => reject(r)}><X />Từ chối</Button>
              <Button size="sm" variant="primary" onClick={() => approve(r)}><Check />Duyệt</Button>
            </span>
          ),
        },
      ]
    : COLUMNS;
  const workColumns: Column<Work>[] = [
    { id: 'project', header: 'Dự án', kind: 'code', value: (w) => w.project },
    { id: 'group', header: 'Loại', value: (w) => w.group },
    { id: 'title', header: 'Nội dung', cell: (w) => <span><span className="font-medium text-navy">{w.title}</span><span className="block text-muted">{w.detail}</span></span> },
    { id: 'amount', header: 'Giá trị', kind: 'number', value: (w) => (w.amount ? formatMoney(w.amount) : null) },
    { id: 'at', header: 'Gửi', cell: (w) => <Ago value={w.createdAt} /> },
    {
      id: 'act', header: '', kind: 'actions', cell: (w) => (
        <span className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {w.actions.map((a) => <Button key={a.label} size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={() => run(w, a)}>{a.primary ? <Check /> : <X />}{a.label}</Button>)}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Phê duyệt" />
      <Tabs
        className="mb-3"
        value={box}
        onChange={(b) => { setBox(b); setPicked(new Set()); }}
        tabs={[
          { value: 'waiting', label: 'Chờ tôi duyệt', count: waiting ? list.paging.total + (work.data?.length ?? 0) : undefined },
          { value: 'mine', label: 'Tôi đã trình' },
          { value: 'all', label: viewAll ? 'Tất cả' : 'Tôi đã tham gia' },
        ]}
      />
      <Tabs
        className="mb-4"
        value={group}
        onChange={(g) => { setGroup(g); setPicked(new Set()); }}
        tabs={[{ value: 'all', label: 'Mọi phân hệ' }, { value: 'pm', label: 'Quản lý dự án' }, { value: 'finance', label: 'Tài chính' }, { value: 'ops', label: 'Vận hành' }]}
      />
      {waiting && projectWork.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-base font-semibold text-navy">Ký, xác nhận, việc đến lượt tôi</h2>
          <DataTable columns={workColumns} rows={projectWork} rowKey={(w) => `${w.kind}-${w.id}`} onRowClick={(w) => router.push(w.link)} />
        </section>
      )}
      {waiting && projectWork.length > 0 && <h2 className="mb-2 text-base font-semibold text-navy">Hồ sơ theo ma trận phê duyệt</h2>}
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.loading}
        onRowClick={(r) => router.push(`/phe-duyet/${r.id}`)}
        selection={waiting ? { selected: picked, onChange: setPicked } : undefined}
        actions={waiting && picked.size > 0 && <Button size="sm" variant="primary" onClick={approveMany}><CheckCheck />Duyệt {picked.size} hồ sơ đã chọn</Button>}
        search={{ ...list.search, placeholder: 'Tìm nội dung, số chứng từ…' }}
        filters={[{ id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') }, ...(waiting ? [] : [{ id: 'status', label: 'Trạng thái', options: REQUEST_STATUSES, ...list.filter('status') }])]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText={waiting ? `Không có hồ sơ nào chờ bạn duyệt. Hồ sơ đã duyệt xem ở «${viewAll ? 'Tất cả' : 'Tôi đã tham gia'}».` : 'Chưa có hồ sơ nào'}
      />
      <Dialog open={!!rejecting} onOpenChange={(v) => !v && setRejecting(null)}>
        {rejecting && <Reason title={rejecting.title} label={rejecting.label} onSend={(note) => rejecting.run(note).then(() => setRejecting(null), (e: Error) => toast.error(e.message))} />}
      </Dialog>
    </>
  );
}

function Reason({ title, label, onSend }: { title: string; label?: string; onSend: (note: string) => Promise<unknown> }) {
  const [note, setNote] = useState('');
  return (
    <DialogContent title={label ?? 'Lý do từ chối, trả lại'} description={title} size="sm" footer={<Button variant="primary" disabled={!note.trim()} onClick={() => onSend(note)}>{!label && <X />}Gửi</Button>}>
      <Field label={label ?? 'Lý do'} htmlFor="why"><Textarea id="why" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}
