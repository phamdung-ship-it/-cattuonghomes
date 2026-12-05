'use client';

import { api, Badge, Button, DataTable, Field, formatDate, formatDateTime, PageHeader, RecordSheet, RowAction, Sheet, Skeleton, StatCard, Textarea, toast, useData, useList, type Column, type Page } from '@home/ui';
import { AlarmClock, BellRing, CheckCircle2, ClipboardCheck, Gauge, RotateCcw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { ACTION_STATUS, ACTION_STATUS_OPTIONS, SEVERITY } from '@/lib/control';

interface Action {
  id: string; content: string; ownerSeat: string; ownerTitle: string; dueOn: string; status: 'OPEN' | 'DONE' | 'VERIFIED'; doneAt: string | null; verifiedAt: string | null;
  late: boolean; daysLate: number; mine: boolean; checkLink: string; check: { id: string; code: string; title: string }; finding: { title: string; severity: string } | null;
  updates: { at: string; by: string; name?: string; text: string }[]; verifiedBy?: string | null;
}
type ActionPage = Page<Action> & { kpi: { open: number; late: number; toVerify: number; due: number; closed: number; rate: number | null }; canWork: boolean };

/** IC-03 «Theo dõi sau kiểm soát»: recommendations followed until internal control verifies the fix. */
export function ActionsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useList<Action, ActionPage>('/api/control/actions', { id: 'dueOn', dir: 'asc' }, {}, { status: ['OPEN', 'DONE'] });
  const [open, setOpen] = useState<string | null>(params.get('id'));
  const close = () => { setOpen(null); if (params.get('id')) router.replace('/theo-doi-kien-nghi'); list.reload(); };
  const kpi = list.data?.kpi;
  const late = list.filter('late');
  const status = list.filter('status');
  const columns: Column<Action>[] = [
    { id: 'content', header: 'Kiến nghị', cell: (a) => <div><div className="font-medium text-navy">{a.content}</div><div className="text-xs text-muted">{a.check.code} · {a.check.title}</div></div> },
    { id: 'owner', header: 'Chịu trách nhiệm', value: (a) => a.ownerTitle },
    { id: 'dueOn', header: 'Hạn', kind: 'date', sortable: true, cell: (a) => <span className={a.late ? 'font-medium text-danger' : ''}>{formatDate(a.dueOn)}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={a.late ? 'danger' : 'neutral'}>{a.late ? `Quá hạn ${a.daysLate} ngày` : ACTION_STATUS[a.status]}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (a) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {/* Reporting done needs a note, so it opens the recommendation; verifying needs none. */}
          {a.mine && a.status === 'OPEN' && <RowAction label="Báo hoàn thành" icon={<CheckCircle2 />} onClick={() => setOpen(a.id)} />}
          {list.data?.canWork && a.status === 'OPEN' && <RowAction label="Nhắc" icon={<BellRing />} onClick={async () => {
            try { await api(`/api/control/actions/${a.id}/remind`, { method: 'POST' }); toast.success(`Đã nhắc ${a.ownerTitle}`); list.reload(); } catch (e) { toast.error((e as Error).message); }
          }} />}
          {list.data?.canWork && a.status === 'DONE' && <RowAction label="Xác minh, đóng" icon={<ShieldCheck />} onClick={async () => {
            try { await api(`/api/control/actions/${a.id}/verify`, { method: 'POST', body: { text: '' } }); toast.success('Đã xác minh, đóng kiến nghị'); list.reload(); } catch (e) { toast.error((e as Error).message); }
          }} />}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Theo dõi sau kiểm soát" />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Đang khắc phục" value={kpi && String(kpi.open)} icon={ClipboardCheck} tone="info" onClick={() => { late.onChange([]); status.onChange(['OPEN']); }} />
        <StatCard label="Chờ xác minh" value={kpi && String(kpi.toVerify)} icon={ShieldCheck} tone="neutral" onClick={() => { late.onChange([]); status.onChange(['DONE']); }} />
        <StatCard label="Quá hạn" value={kpi && String(kpi.late)} icon={AlarmClock} tone={kpi?.late ? 'danger' : 'success'} onClick={() => late.onChange(late.value.length ? [] : ['true'])} active={!!late.value.length} />
        <StatCard label="Đúng hạn trong tháng" value={kpi ? (kpi.rate === null ? '—' : `${kpi.rate.toLocaleString('vi-VN')}%`) : undefined} hint={kpi ? `${kpi.closed}/${kpi.due} kiến nghị đến hạn` : undefined} icon={Gauge} tone={kpi?.rate !== null && kpi?.rate !== undefined && kpi.rate < 90 ? 'warning' : 'success'} />
      </div>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(a) => a.id}
        loading={list.loading}
        onRowClick={(a) => setOpen(a.id)}
        search={{ ...list.search, placeholder: 'Tìm kiến nghị, cuộc kiểm tra…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: ACTION_STATUS_OPTIONS, ...status },
          { id: 'mine', label: 'Phạm vi', options: [{ value: 'true', label: 'Của tôi' }], ...list.filter('mine') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Không có kiến nghị nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open && <ActionSheet id={open} canWork={!!list.data?.canWork} onDone={close} />}
      </Sheet>
    </>
  );
}

/** Also opened from the «Kiến nghị» tab of a check (L50), so follow-up is reached from the check itself. */
export function ActionSheet({ id, canWork, onDone }: { id: string; canWork: boolean; onDone: () => void }) {
  const { data: a } = useData<Action>(`/api/control/actions/${id}`);
  const [text, setText] = useState('');
  if (!a) return <RecordSheet title="Kiến nghị" onDone={onDone}><Skeleton className="h-96" /></RecordSheet>;
  const post = async (path: string, done: string) => {
    try { await api(`/api/control/actions/${a.id}/${path}`, { method: 'POST', body: { text } }); toast.success(done); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  const ready = text.trim().length >= 2;
  return (
    <RecordSheet
      title={a.content}
      description={`${a.check.code} · ${a.ownerTitle}`}
      size="lg"
      readOnly
      actions={<>
        {(a.mine || canWork) && a.status !== 'VERIFIED' && <Button disabled={!ready} onClick={() => post('update', 'Đã cập nhật tiến độ')}>Cập nhật tiến độ</Button>}
        {a.mine && a.status === 'OPEN' && <Button variant="primary" disabled={!ready} onClick={() => post('done', 'Đã báo hoàn thành')}><CheckCircle2 />Báo hoàn thành</Button>}
        {canWork && a.status === 'DONE' && <Button disabled={!ready} onClick={() => post('reopen', 'Đã trả lại kiến nghị')}><RotateCcw />Chưa đạt</Button>}
        {canWork && a.status === 'DONE' && <Button variant="primary" onClick={() => post('verify', 'Đã xác minh, đóng kiến nghị')}><ShieldCheck />Xác minh, đóng</Button>}
      </>}
      onDone={onDone}
    >
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div><div className="text-xs text-muted">Hạn</div><span className={a.late ? 'font-medium text-danger' : ''}>{formatDate(a.dueOn)}{a.late ? ` · quá hạn ${a.daysLate} ngày` : ''}</span></div>
        <div><div className="text-xs text-muted">Trạng thái</div>{ACTION_STATUS[a.status]}{a.verifiedBy ? ` · ${a.verifiedBy}` : ''}</div>
        {a.finding && <div><div className="text-xs text-muted">Phát hiện</div>{a.finding.title} · {SEVERITY[a.finding.severity]}</div>}
        {canWork && <div><div className="text-xs text-muted">Cuộc kiểm tra</div><Link className="text-link" href={a.checkLink}>{a.check.code}</Link></div>}
      </div>
      {a.updates.length > 0 && (
        <ul className="grid gap-2 text-sm">
          {a.updates.map((u, i) => <li key={i} className="rounded-md bg-surface-2 px-3 py-2"><div className="text-xs text-muted">{formatDateTime(u.at)}{u.name ? ` · ${u.name}` : ''}</div><div className="whitespace-pre-line">{u.text}</div></li>)}
        </ul>
      )}
      <Attachments ownerType="controlaction" ownerId={a.id} canEdit={(a.mine || canWork) && a.status !== 'VERIFIED'} />
      {(a.mine || canWork) && a.status !== 'VERIFIED' && <Field label="Nội dung" htmlFor="at"><Textarea id="at" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
    </RecordSheet>
  );
}
