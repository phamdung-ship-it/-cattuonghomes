'use client';

import { api, Badge, Button, DataTable, Field, formatDateTime, formatMoney, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, Textarea, toast, useData, useList, type Column, type Option, type Page } from '@home/ui';
import { AlarmClock, Gavel, Radar, RefreshCw, Search, ShieldX } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ANOMALY_STATUS, ANOMALY_STATUS_OPTIONS, SEVERITY_OPTIONS } from '@/lib/control';

interface Anomaly {
  id: string; rule: string; ruleLabel: string; title: string; detail: string; amount: string | null; link: string | null; projectCode: string | null; detectedAt: string; lastSeenAt: string;
  status: 'NEW' | 'CHECKING' | 'CLEARED' | 'VIOLATION'; conclusion: string; concludedAt: string | null; concludedBy: string | null; stale: boolean; check: { code: string; link: string } | null;
}
type AlertPage = Page<Anomaly> & { rules: Option[]; kpi: { open: number; stale: number; violations: number }; canWork: boolean };

/** IC-02 «Cảnh báo bất thường»: what the rules found in the subsystems' data, checked and concluded by internal control. */
export function AlertsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useList<Anomaly, AlertPage>('/api/control/anomalies', { id: 'detectedAt', dir: 'desc' }, {}, { status: ['NEW', 'CHECKING'] });
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const [running, setRunning] = useState(false);
  const [concluding, setConcluding] = useState<Anomaly | null>(null);
  const take = (a: Anomaly) => api(`/api/control/anomalies/${a.id}/check`, { method: 'POST' }).then(() => { toast.success('Đã nhận kiểm tra'); list.reload(); }, (e: Error) => toast.error(e.message));
  const close = () => { setOpenId(null); if (params.get('id')) router.replace('/canh-bao'); list.reload(); };
  const kpi = list.data?.kpi;
  const stale = list.filter('stale');
  const status = list.filter('status');
  const open = list.rows?.find((a) => a.id === openId);

  async function run() {
    setRunning(true);
    try {
      const r = await api<{ found: number; created: number }>('/api/control/anomalies/run', { method: 'POST' });
      toast.success(r.created ? `Có ${r.created} cảnh báo mới` : 'Không có cảnh báo mới');
      list.reload();
    } catch (e) { toast.error((e as Error).message); } finally { setRunning(false); }
  }

  const columns: Column<Anomaly>[] = [
    { id: 'detectedAt', header: 'Phát hiện', kind: 'date', sortable: true, value: (a) => formatDateTime(a.detectedAt) },
    { id: 'title', header: 'Cảnh báo', cell: (a) => <div><div className="font-medium text-navy">{a.title}</div><div className="text-xs text-muted">{a.ruleLabel}{a.projectCode ? ` · dự án ${a.projectCode}` : ''}</div></div> },
    { id: 'amount', header: 'Số tiền', kind: 'money', sortable: true, value: (a) => (a.amount ? Number(a.amount) : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={a.status === 'VIOLATION' ? 'danger' : a.stale ? 'warning' : 'neutral'}>{a.stale ? `${ANOMALY_STATUS[a.status]} · quá 3 ngày` : ANOMALY_STATUS[a.status]}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (a) => (list.data?.canWork && (a.status === 'NEW' || a.status === 'CHECKING') ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {a.status === 'NEW' && <RowAction label="Nhận kiểm tra" icon={<Search />} onClick={() => take(a)} />}
        <RowAction label="Kết luận" icon={<Gavel />} onClick={() => setConcluding(a)} />
      </span>
    ) : null) },
  ];

  return (
    <>
      <PageHeader title="Cảnh báo bất thường" actions={list.data?.canWork && <Button size="sm" loading={running} onClick={run}><RefreshCw />Quét ngay</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Chưa kết luận" value={kpi && String(kpi.open)} icon={Radar} tone="info" onClick={() => { stale.onChange([]); status.onChange(['NEW', 'CHECKING']); }} />
        <StatCard label="Quá 3 ngày chưa kết luận" value={kpi && String(kpi.stale)} icon={AlarmClock} tone={kpi?.stale ? 'warning' : 'success'} onClick={() => stale.onChange(stale.value.length ? [] : ['true'])} active={!!stale.value.length} />
        <StatCard label="Vi phạm trong tháng" value={kpi && String(kpi.violations)} icon={ShieldX} tone={kpi?.violations ? 'danger' : 'success'} onClick={() => { stale.onChange([]); status.onChange(['VIOLATION']); }} />
      </div>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(a) => a.id}
        loading={list.loading}
        onRowClick={(a) => setOpenId(a.id)}
        search={{ ...list.search, placeholder: 'Tìm cảnh báo…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: ANOMALY_STATUS_OPTIONS, ...status },
          { id: 'rule', label: 'Quy tắc', options: list.data?.rules ?? [], ...list.filter('rule') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Không có cảnh báo"
      />
      <Sheet open={!!openId} onOpenChange={(v) => !v && close()}>
        {openId && <AlertSheet id={openId} row={open} canWork={!!list.data?.canWork} onDone={close} />}
      </Sheet>
      <Sheet open={!!concluding} onOpenChange={(v) => !v && setConcluding(null)}>
        {concluding && <ConcludeForm a={concluding} onDone={() => { setConcluding(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function AlertSheet({ id, row, canWork, onDone }: { id: string; row?: Anomaly; canWork: boolean; onDone: () => void }) {
  // Opened from a notice, the alert may sit on another page of the list.
  const { data: found } = useData<AlertPage>(row ? null : `/api/control/anomalies?status=NEW,CHECKING,CLEARED,VIOLATION&size=100`);
  const a = row ?? found?.items.find((x) => x.id === id);
  const [mode, setMode] = useState<'view' | 'conclude'>('view');
  if (!a) return <RecordSheet title="Cảnh báo" onDone={onDone}><p className="text-sm text-muted">Đang tải…</p></RecordSheet>;
  if (mode === 'conclude') return <ConcludeForm a={a} onDone={onDone} />;
  const take = async () => {
    try { await api(`/api/control/anomalies/${a.id}/check`, { method: 'POST' }); toast.success('Đã nhận kiểm tra'); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  const done = a.status === 'CLEARED' || a.status === 'VIOLATION';
  return (
    <RecordSheet
      title={a.title}
      description={a.ruleLabel}
      size="lg"
      readOnly
      actions={canWork && !done && <>
        {a.status === 'NEW' && <Button onClick={take}><Search />Nhận kiểm tra</Button>}
        <Button variant="primary" onClick={() => setMode('conclude')}>Kết luận</Button>
      </>}
      onDone={onDone}
    >
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div><div className="text-xs text-muted">Phát hiện</div>{formatDateTime(a.detectedAt)}</div>
        <div><div className="text-xs text-muted">Số tiền</div>{a.amount ? formatMoney(a.amount) : '—'}</div>
        <div><div className="text-xs text-muted">Trạng thái</div><span className={a.stale ? 'text-warning' : a.status === 'VIOLATION' ? 'text-danger' : ''}>{ANOMALY_STATUS[a.status]}</span></div>
        {a.link && <div><div className="text-xs text-muted">Chứng từ</div><Link className="text-link" href={a.link}>Mở chứng từ</Link></div>}
      </div>
      <p className="whitespace-pre-line rounded-md bg-surface-2 px-3 py-2 text-sm">{a.detail}</p>
      {done && (
        <div>
          <div className="text-xs text-muted">Kết luận{a.concludedBy ? ` · ${a.concludedBy}` : ''}{a.concludedAt ? ` · ${formatDateTime(a.concludedAt)}` : ''}</div>
          <p className="whitespace-pre-line text-sm">{a.conclusion}</p>
          {a.check && <Link className="text-link text-sm" href={a.check.link}>Phát hiện trong cuộc kiểm tra {a.check.code}</Link>}
        </div>
      )}
    </RecordSheet>
  );
}

function ConcludeForm({ a, onDone }: { a: Anomaly; onDone: () => void }) {
  const { data: checks } = useData<Option[]>('/api/control/checks/options');
  const [f, setF] = useState({ result: 'CLEARED', conclusion: '', checkId: '', severity: 'MEDIUM', findingTitle: a.title });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const violation = f.result === 'VIOLATION';
  return (
    <RecordSheet
      title={`Kết luận: ${a.title}`}
      size="lg"
      canSave={f.conclusion.trim().length >= 2}
      onSave={() => api(`/api/control/anomalies/${a.id}/conclude`, { method: 'POST', body: violation ? { ...f, checkId: f.checkId || null } : { result: f.result, conclusion: f.conclusion } })}
      saved={violation ? 'Đã ghi vi phạm vào cuộc kiểm tra' : 'Đã kết luận không vi phạm'}
      onDone={onDone}
    >
      <Field label="Kết luận" htmlFor="cr"><Select id="cr" value={f.result} options={[{ value: 'CLEARED', label: 'Không vi phạm' }, { value: 'VIOLATION', label: 'Vi phạm' }]} onChange={(v) => set({ result: v })} /></Field>
      <Field label={violation ? 'Nội dung vi phạm' : 'Lý do'} htmlFor="cc"><Textarea id="cc" rows={4} value={f.conclusion} onChange={(e) => set({ conclusion: e.target.value })} /></Field>
      {violation && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ghi vào cuộc kiểm tra" htmlFor="ck"><Select id="ck" value={f.checkId} options={[{ value: '', label: 'Mở cuộc kiểm tra đột xuất mới' }, ...(checks ?? [])]} onChange={(v) => set({ checkId: v })} /></Field>
          <Field label="Mức độ" htmlFor="cs"><Select id="cs" value={f.severity} options={SEVERITY_OPTIONS} onChange={(v) => set({ severity: v })} /></Field>
          <div className="sm:col-span-2"><Field label="Tên phát hiện" htmlFor="cf"><Input id="cf" value={f.findingTitle} onChange={(e) => set({ findingTitle: e.target.value })} /></Field></div>
        </div>
      )}
    </RecordSheet>
  );
}
