'use client';

import { api, Badge, Button, confirm, prompt, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Option } from '@home/ui';
import { AlarmClock, Ban, CheckCheck, Download, Forward, Inbox, Pencil, Plus, Trash2, Wrench } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'NEW' | 'SENT' | 'FIXED' | 'CLOSED' | 'CANCELLED';
type Severity = 'NORMAL' | 'URGENT';
interface Claim {
  cancelReason: string;
  id: string; number: number; lotCode: string; location: string; description: string; reportedBy: string; severity: Severity; status: Status;
  dueOn: string; overdue: boolean; dueToday: boolean; contract: { number: string | null; contractor: string } | null; createdBy: string; createdAt: string;
}
interface ContractRow {
  id: string; number: string | null; name: string; lotCode: string | null; contractor: string; value: string; retentionRate: number | null; retention: number | null;
  warrantyMonths: number | null; handedOverOn: string | null; endsOn: string | null; releaseOn: string | null; endingSoon: boolean;
}

const STATUS: Record<Status, string> = { NEW: 'Mới', SENT: 'Đã chuyển nhà thầu', FIXED: 'Đã sửa', CLOSED: 'Đã đóng', CANCELLED: 'Đã huỷ' };
const SEVERITY: Record<Severity, string> = { NORMAL: 'Thường · 7 ngày làm việc', URGENT: 'Khẩn · 2 ngày làm việc' };
const SEVERITIES: Option[] = (Object.keys(SEVERITY) as Severity[]).map((value) => ({ value, label: SEVERITY[value] }));
type Filter = Status | 'overdue' | null;
type Tab = 'claims' | 'contracts';
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase();

/** CL-10: warranty claims routed to the lot's contractor, and each contract's warranty end and retention release. */
export function WarrantyScreen({ canRecord, canClose, canSeeContracts, canEditContracts }: { canRecord: boolean; canClose: boolean; canSeeContracts: boolean; canEditContracts: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lots = useLots(project.code);
  const [tab, setTab] = useState<Tab>('claims');
  const [rows, setRows] = useState<Claim[]>();
  const [contracts, setContracts] = useState<ContractRow[]>();
  const [filter, setFilter] = useState<Filter>(null);
  const [lotFilter, setLotFilter] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const [form, setForm] = useState<Claim | 'new' | null>(null);
  const [editing, setEditing] = useState<ContractRow | null>(null);

  const load = useCallback(() => {
    if (!project.code) return;
    api<Claim[]>(`/api/warranty?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
    if (canSeeContracts) api<ContractRow[]>(`/api/warranty/contracts?project=${project.code}`).then(setContracts, (e: Error) => toast.error(e.message));
  }, [project.code, canSeeContracts]);
  useEffect(load, [load]);

  const close = () => {
    setOpenId(null);
    if (params.get('open')) router.replace(`${pathname}?project=${project.code}`);
  };
  const done = () => { setForm(null); setEditing(null); close(); load(); };
  const post = (r: Claim, path: string, ok: string) => api(`/api/warranty/${r.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); done(); }, (e: Error) => toast.error(e.message));

  function actions(r: Claim) {
    const out: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean; primary?: boolean }[] = [];
    if (r.status === 'NEW' && canRecord) out.push({ label: 'Chuyển nhà thầu', icon: <Forward />, primary: true, run: () => post(r, 'send', 'Đã chuyển nhà thầu') });
    if (r.status === 'SENT' && canRecord) out.push({ label: 'Đã sửa', icon: <Wrench />, primary: true, run: async () => { if (await confirm(`Nhà thầu đã sửa xong yêu cầu số ${r.number}?`)) await post(r, 'fixed', 'Đã ghi đã sửa'); } });
    if (r.status === 'FIXED' && canClose) out.push({ label: 'Đóng', icon: <CheckCheck />, primary: true, run: async () => { if (await confirm(`Đóng yêu cầu bảo hành số ${r.number}?`)) await post(r, 'close', 'Đã đóng'); } });
    if ((r.status === 'NEW' || r.status === 'SENT') && canRecord) {
      out.push({ label: 'Sửa', icon: <Pencil />, run: () => setForm(r) });
      if (r.status === 'SENT') out.push({ label: 'Huỷ yêu cầu', icon: <Ban />, danger: true, run: async () => { const reason = await prompt(`Lý do huỷ yêu cầu bảo hành số ${r.number}`); if (reason) await api(`/api/warranty/${r.id}/cancel`, { method: 'POST', body: { reason } }).then(() => { toast.success('Đã huỷ yêu cầu'); done(); }, (e: Error) => toast.error(e.message)); } });
      if (r.status === 'NEW') out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá yêu cầu bảo hành số ${r.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/warranty/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); done(); }, (e: Error) => toast.error(e.message)); } });
    }
    return out;
  }

  const all = rows ?? [];
  const shown = all.filter((r) => (filter === 'overdue' ? r.overdue : !filter || r.status === filter) && (!lotFilter.length || lotFilter.includes(r.lotCode))
    && (!q.trim() || fold(`${r.number} ${r.location} ${r.description} ${r.reportedBy} ${r.contract?.contractor ?? ''}`).includes(fold(q.trim()))));
  const contractRows = (contracts ?? []).filter((c) => !lotFilter.length || lotFilter.includes(c.lotCode ?? ''));
  const pick = (f: Filter) => { setFilter((cur) => (cur === f ? null : f)); setTab('claims'); };
  const count = (f: (r: Claim) => boolean) => String(all.filter(f).length);
  const due = (r: Claim) => (r.overdue ? <Badge tone="danger">{vnDate(r.dueOn)}</Badge> : r.dueToday ? <Badge tone="danger">Hôm nay</Badge> : vnDate(r.dueOn));

  const columns: Column<Claim>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (r) => String(r.number) },
    { id: 'at', header: 'Ngày ghi', kind: 'date', value: (r) => new Date(r.createdAt) },
    { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.lotCode },
    { id: 'loc', header: 'Vị trí', value: (r) => r.location },
    { id: 'desc', header: 'Nội dung', value: (r) => r.description },
    { id: 'sev', header: 'Mức độ', kind: 'status', cell: (r) => <Badge>{r.severity === 'URGENT' ? 'Khẩn' : 'Thường'}</Badge> },
    { id: 'con', header: 'Nhà thầu', value: (r) => r.contract?.contractor ?? null },
    { id: 'due', header: 'Hạn sửa', kind: 'status', cell: (r) => (r.status === 'NEW' || r.status === 'SENT' ? due(r) : vnDate(r.dueOn)) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge>{STATUS[r.status]}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(r).map((a) => <RowAction key={a.label} label={a.label} icon={a.icon} onClick={a.run} danger={a.danger} />)}</span> },
  ];
  const contractColumns: Column<ContractRow>[] = [
    { id: 'no', header: 'Hợp đồng', kind: 'code', value: (c) => c.number ?? c.name },
    { id: 'lot', header: 'Gói', kind: 'code', value: (c) => c.lotCode },
    { id: 'con', header: 'Nhà thầu', value: (c) => c.contractor },
    { id: 'handed', header: 'Bàn giao', kind: 'date', value: (c) => vnDate(c.handedOverOn) },
    { id: 'months', header: 'Bảo hành (tháng)', kind: 'number', value: (c) => c.warrantyMonths },
    { id: 'ends', header: 'Hết bảo hành', kind: 'status', cell: (c) => (c.endingSoon ? <Badge tone="danger">{vnDate(c.endsOn)}</Badge> : vnDate(c.endsOn)) },
    { id: 'ret', header: 'Tiền giữ lại', kind: 'money', value: (c) => c.retention },
    { id: 'rel', header: 'Ngày hoàn giữ lại', kind: 'date', value: (c) => vnDate(c.releaseOn) },
    { id: 'act', header: '', kind: 'actions', cell: (c) => (canEditContracts ? <RowAction label="Sửa bảo hành" icon={<Pencil />} onClick={() => setEditing(c)} /> : null) },
  ];
  const current = openId ? rows?.find((r) => r.id === openId) ?? null : null;
  const lotFilterDef = [{ id: 'lot', label: 'Gói', options: lots, value: lotFilter, onChange: (v: string[]) => { setLotFilter(v); } }];

  return (
    <>
      <PageHeader title="Bảo hành" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Mới" value={count((r) => r.status === 'NEW')} icon={Inbox} tone="neutral" onClick={() => pick('NEW')} active={filter === 'NEW'} />
            <StatCard label="Đã chuyển nhà thầu" value={count((r) => r.status === 'SENT')} icon={Forward} tone="neutral" onClick={() => pick('SENT')} active={filter === 'SENT'} />
            <StatCard label="Quá hạn" value={count((r) => r.overdue)} icon={AlarmClock} tone="danger" onClick={() => pick('overdue')} active={filter === 'overdue'} />
            <StatCard label="Đã sửa, chờ đóng" value={count((r) => r.status === 'FIXED')} icon={Wrench} tone="neutral" onClick={() => pick('FIXED')} active={filter === 'FIXED'} />
          </div>
          {canSeeContracts && <Tabs className="mb-4" value={tab} onChange={(t) => { setTab(t); }} tabs={[{ value: 'claims', label: 'Yêu cầu bảo hành', count: all.length }, { value: 'contracts', label: 'Theo hợp đồng', count: contracts?.length }]} />}
          {tab === 'claims' ? (
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={columns}
              rows={shown}
              rowKey={(r) => r.id}
              onRowClick={(r) => setOpenId(r.id)}
              search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm vị trí, nội dung, nhà thầu…' }}
              filters={lotFilterDef}
              paging="local"
              actions={(
                <div className="flex gap-2">
                  <Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Bao-hanh', ['Số', 'Ngày ghi', 'Gói', 'Vị trí', 'Nội dung', 'Người báo', 'Mức độ', 'Nhà thầu', 'Hạn sửa', 'Quá hạn', 'Trạng thái'], shown.map((r) => [r.number, vnDate(r.createdAt.slice(0, 10)), r.lotCode, r.location, r.description, r.reportedBy || null, r.severity === 'URGENT' ? 'Khẩn' : 'Thường', r.contract?.contractor ?? null, vnDate(r.dueOn), r.overdue ? 'Có' : null, STATUS[r.status]]))}><Download />Xuất Excel</Button>
                  {canRecord && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Ghi yêu cầu</Button>}
                </div>
              )}
              emptyText="Chưa có yêu cầu bảo hành nào"
            />
          ) : (
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={contractColumns}
              rows={contractRows}
              rowKey={(c) => c.id}
              filters={lotFilterDef}
              paging="local"
              actions={<Button size="sm" disabled={!contractRows.length} onClick={() => downloadXlsx('Bao-hanh-theo-hop-dong', ['Hợp đồng', 'Gói', 'Nhà thầu', 'Giá trị', 'Tỷ lệ giữ lại (%)', 'Tiền giữ lại', 'Bàn giao', 'Bảo hành (tháng)', 'Hết bảo hành', 'Ngày hoàn giữ lại'], contractRows.map((c) => [c.number ?? c.name, c.lotCode, c.contractor, Number(c.value), c.retentionRate, c.retention, vnDate(c.handedOverOn), c.warrantyMonths, vnDate(c.endsOn), vnDate(c.releaseOn)]))}><Download />Xuất Excel</Button>}
              emptyText="Chưa có hợp đồng thi công"
            />
          )}
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && close()}>
        {current && (
          <SheetContent title={`Bảo hành số ${current.number}`} description={current.status === 'CANCELLED' ? `Đã huỷ: ${current.cancelReason}` : STATUS[current.status]} size="lg">
            <div className="flex flex-col gap-5">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {([['Gói', current.lotCode], ['Vị trí', current.location], ['Mức độ', current.severity === 'URGENT' ? 'Khẩn' : 'Thường'], ['Nhà thầu', current.contract?.contractor ?? '—'], ['Hạn sửa', vnDate(current.dueOn)], ['Người báo', current.reportedBy || '—'], ['Người ghi', current.createdBy]] as const).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className={k === 'Hạn sửa' && (current.overdue || current.dueToday) ? 'font-semibold text-danger' : undefined}>{v}</dd></div>
                ))}
              </dl>
              <p className="whitespace-pre-line text-sm">{current.description}</p>
              <section>
                <h3 className="mb-1.5 text-sm font-semibold text-navy">Ảnh, biên bản</h3>
                <Attachments ownerType="warranty" ownerId={current.id} canEdit={(canRecord || canClose) && current.status !== 'CLOSED'} />
              </section>
              {actions(current).length > 0 && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                  {actions(current).map((a) => <Button key={a.label} variant={a.danger ? 'danger' : a.primary ? 'primary' : 'secondary'} onClick={a.run}>{a.icon}{a.label}</Button>)}
                </div>
              )}
            </div>
          </SheetContent>
        )}
      </Sheet>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && <ClaimForm project={project.code} row={form === 'new' ? null : form} lots={lots} onDone={done} />}
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ContractForm row={editing} onDone={done} />}
      </Dialog>
    </>
  );
}

function ClaimForm({ project, row, lots, onDone }: { project: string; row: Claim | null; lots: Option[]; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState({ lotCode: row?.lotCode ?? (lots.length === 1 ? lots[0]!.value : ''), location: row?.location ?? '', description: row?.description ?? '', reportedBy: row?.reportedBy ?? '', severity: row?.severity ?? 'NORMAL' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (row) await api(`/api/warranty/${row.id}`, { method: 'PATCH', body: { location: f.location, description: f.description, reportedBy: f.reportedBy } });
      else await api<{ id: string }>('/api/warranty', { method: 'POST', body: { ...f, projectCode: project } }).then((r) => uploadPending('warranty', r.id, files));
      toast.success(row ? 'Đã lưu yêu cầu' : 'Đã ghi yêu cầu bảo hành');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={row ? `Sửa yêu cầu số ${row.number}` : 'Yêu cầu bảo hành'} size="lg" footer={<Button variant="primary" disabled={busy || !f.lotCode || !f.location.trim() || !f.description.trim()} onClick={save}>Lưu</Button>}>
      {!row && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chọn gói" /></Field>
          <Field label="Mức độ" htmlFor="sev"><Select id="sev" value={f.severity} options={SEVERITIES} onChange={(v) => set('severity', v)} /></Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Vị trí" htmlFor="loc"><Input id="loc" value={f.location} placeholder="Căn A-12-05" onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Người báo" htmlFor="by"><Input id="by" value={f.reportedBy} onChange={(e) => set('reportedBy', e.target.value)} /></Field>
      </div>
      <Field label="Nội dung" htmlFor="desc"><Textarea id="desc" rows={4} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      {!row && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </DialogContent>
  );
}

function ContractForm({ row, onDone }: { row: ContractRow; onDone: () => void }) {
  const [handedOverOn, setHandedOverOn] = useState(row.handedOverOn ?? '');
  const [months, setMonths] = useState(row.warrantyMonths === null ? '' : String(row.warrantyMonths));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/warranty/contracts/${row.id}`, { method: 'PATCH', body: { handedOverOn: handedOverOn || null, warrantyMonths: months ? Number(months) : null } });
      toast.success('Đã lưu thời hạn bảo hành');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Bảo hành · ${row.number ?? row.name}`} description={row.contractor} size="md" footer={<Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày bàn giao, nghiệm thu" htmlFor="handed"><DatePicker id="handed" value={handedOverOn} onChange={setHandedOverOn} clearable /></Field>
        <Field label="Thời hạn bảo hành (tháng)" htmlFor="months"><Input id="months" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
    </DialogContent>
  );
}
