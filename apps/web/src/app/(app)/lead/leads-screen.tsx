'use client';

import { api, Badge, Button, Checkbox, DataTable, DateTimePicker, Dialog, DialogContent, EMPTY, Field, formatDate, formatDateTime, Input, MoneyInput, PageHeader, RecordSheet, RowAction, RowActions, SearchSelect, Select, Sheet, Skeleton, StatCard, Textarea, toast, useData, useList, type Column, type Page } from '@home/ui';
import { CheckCircle2, Filter, MessageSquarePlus, PencilLine, PhoneOff, Plus, UserCheck, UserPlus, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { readLast } from '@/lib/schedule';
import { INTERACTION_KIND, INTERACTION_OPTIONS, LEAD_SOURCE, loadUnitOptions, LEAD_STATUS, LEAD_STATUS_OPTIONS, SOURCE_OPTIONS, type LeadMeta } from '@/lib/sale';

interface Lead {
  id: string; code: string; name: string; phone: string; email: string; source: string; status: string; score: number;
  projectCode: string | null; campaignId: string | null; agentId: string | null; assignedToId: string | null; budget: number | null;
  interest: string; note: string; lostReason: string; consent: boolean; consentAt: string | null; duplicateOf: string | null; customerId: string | null;
  createdAt: string; agent: string | null; campaign: string | null; assignee: string | null; late: boolean;
  group: string | null; qualifyBy: string | null; screenedAt: string | null; doNotContact: boolean; viaForm: boolean; qualifyLate: boolean;
}
interface Interaction { id: string; kind: string; content: string; outcome: string; at: string; nextAt: string | null; by: string }
type Detail = Lead & { interactions: Interaction[]; customer: { code: string; name: string } | null };
type LeadPage = Page<Lead> & { kpi: { total: number; assigned: number; qualified: number; converted: number } };

/** SL-03 «Lead»: the funnel with its round-robin assignment; a sàn account sees only its own leads. */
const GROUP_OPTIONS = [{ value: 'A', label: 'Nhóm A · đang thuê, người thuê có thể mua' }, { value: 'B', label: 'Nhóm B · đang thuê' }, { value: 'C', label: 'Nhóm C · trống, dễ bán' }, { value: 'D', label: 'Nhóm D · trống, khó bán' }];
const pending = (l: Lead) => l.status === 'NEW' && !!l.qualifyBy && !l.screenedAt;

export function LeadsScreen({ canEdit, agent, canScreen = false, canLift = false }: { canEdit: boolean; agent: boolean; canScreen?: boolean; canLift?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const list = useList<Lead, LeadPage>('/api/sale/leads', { id: 'createdAt', dir: 'desc' });
  const { data: meta } = useData<LeadMeta>('/api/sale/leads/meta');
  const [open, setOpen] = useState<string | 'new' | null>(params.get('id'));
  const [interacting, setInteracting] = useState<Lead | null>(null);
  const [screening, setScreening] = useState<Lead | null>(null);
  const close = () => { setOpen(null); if (params.get('id')) router.replace('/lead'); list.reload(); };
  const status = list.filter('status');
  const kpi = list.data?.kpi;
  const show = (s: string[]) => status.onChange(status.value.join() === s.join() ? [] : s);

  const columns: Column<Lead>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (l) => l.code },
    { id: 'name', header: 'Khách hàng', sortable: true, cell: (l) => <div><div className="font-medium text-navy">{l.name}</div><div className="text-xs text-muted">{[l.phone, l.email].filter(Boolean).join(' · ')}</div></div> },
    { id: 'source', header: 'Nguồn', value: (l) => LEAD_SOURCE[l.source] },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => (
      <div className="flex flex-col items-start gap-1">
        <Badge tone={pending(l) ? 'warning' : undefined}>{pending(l) ? 'Chờ sàng lọc' : LEAD_STATUS[l.status]}</Badge>
        {l.qualifyLate ? <Badge tone="danger">Quá hạn sàng lọc</Badge> : l.late && <Badge tone="danger">Quá hạn liên hệ</Badge>}
        {l.doNotContact && <span className="text-xs text-muted">Không liên hệ tiếp thị</span>}
      </div>
    ) },
    { id: 'score', header: 'Điểm', kind: 'number', sortable: true, value: (l) => l.score },
    { id: 'budget', header: 'Ngân sách', kind: 'money', value: (l) => l.budget },
    { id: 'assignee', header: 'Phụ trách', value: (l) => l.assignee ?? l.agent ?? 'Chưa phân' },
    { id: 'createdAt', header: 'Ngày tạo', kind: 'date', sortable: true, value: (l) => formatDate(l.createdAt) },
    ...(canEdit ? [{
      id: 'act', header: '', kind: 'actions' as const, cell: (l: Lead) => (
        <RowActions
          // An interaction marks the lead contacted, which the server then refuses to delete.
          onDelete={!l.customerId && ['NEW', 'ASSIGNED'].includes(l.status) ? () => api(`/api/sale/leads/${l.id}`, { method: 'DELETE' }) : undefined}
          deleteQuestion={`Xoá khách tiềm năng ${l.code}?`}
          onDeleted={list.reload}
        >
          {canScreen && pending(l) && <RowAction label="Sàng lọc" icon={<Filter />} onClick={() => setScreening(l)} />}
          <RowAction label="Ghi tương tác" icon={<MessageSquarePlus />} onClick={() => setInteracting(l)} />
          {!l.customerId && l.status !== 'LOST' && <RowAction label="Chuyển thành khách hàng" icon={<UserCheck />} onClick={() => convert(l.id)} />}
        </RowActions>
      ),
    }] : []),
  ];

  async function convert(id: string) {
    try {
      const r = await api<{ customerId: string }>(`/api/sale/leads/${id}/convert`, { method: 'POST' });
      toast.success('Đã chuyển thành khách hàng');
      if (agent) { list.reload(); return; }
      router.push(`/khach-hang/${r.customerId}`);
    } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <>
      <PageHeader title="Khách tiềm năng" actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm khách tiềm năng</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng khách tiềm năng" value={kpi ? String(kpi.total) : undefined} icon={Users} tone="info" onClick={() => status.onChange([])} active={!status.value.length} />
        <StatCard label="Đã phân bổ" value={kpi ? String(kpi.assigned) : undefined} icon={UserPlus} tone="neutral" onClick={() => show(['ASSIGNED'])} active={status.value.join() === 'ASSIGNED'} />
        <StatCard label="Tiềm năng" value={kpi ? String(kpi.qualified) : undefined} icon={UserCheck} tone="neutral" onClick={() => show(['QUALIFIED'])} active={status.value.join() === 'QUALIFIED'} />
        <StatCard label="Đã chốt" value={kpi ? String(kpi.converted) : undefined} icon={CheckCircle2} tone="neutral" onClick={() => show(['CONVERTED'])} active={status.value.join() === 'CONVERTED'} />
      </div>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(l) => l.id}
        loading={list.loading}
        onRowClick={(l) => setOpen(l.id)}
        search={{ ...list.search, placeholder: 'Tìm tên, mã, số điện thoại, email…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: LEAD_STATUS_OPTIONS, ...status },
          ...(agent ? [] : [{ id: 'screen', label: 'Sàng lọc', options: [{ value: 'pending', label: 'Chờ sàng lọc' }], ...list.filter('screen') }]),
          { id: 'source', label: 'Nguồn', options: SOURCE_OPTIONS, ...list.filter('source') },
          ...(agent ? [] : [{ id: 'assignee', label: 'Phụ trách', options: meta?.staff ?? [], ...list.filter('assignee') }, { id: 'agent', label: 'Đại lý', options: meta?.agents ?? [], ...list.filter('agent') }]),
          { id: 'project', label: 'Dự án', options: meta?.projects ?? [], ...list.filter('project') },
          { id: 'campaign', label: 'Chiến dịch', options: meta?.campaigns ?? [], ...list.filter('campaign') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có khách tiềm năng nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open && meta && <LeadSheet id={open === 'new' ? null : open} meta={meta} canEdit={canEdit} agent={agent} canScreen={canScreen} canLift={canLift} onDone={close} />}
      </Sheet>
      <Dialog open={!!screening} onOpenChange={(v) => !v && setScreening(null)}>
        {screening && <ScreenForm lead={screening} onDone={() => { setScreening(null); list.reload(); }} />}
      </Dialog>
      <Sheet open={!!interacting} onOpenChange={(v) => !v && setInteracting(null)}>
        {interacting && <InteractionForm lead={interacting} onDone={() => { setInteracting(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function LeadSheet({ id, meta, canEdit, agent, canScreen, canLift, onDone }: { id: string | null; meta: LeadMeta; canEdit: boolean; agent: boolean; canScreen: boolean; canLift: boolean; onDone: () => void }) {
  const router = useRouter();
  const { data, reload } = useData<Detail>(id ? `/api/sale/leads/${id}` : null);
  const [interacting, setInteracting] = useState(false);
  const [step, setStep] = useState<'screen' | 'source' | null>(null);
  if (id && !data) return <RecordSheet title="Nhật ký tư vấn – liên hệ" onDone={onDone}><Skeleton className="h-96" /></RecordSheet>;
  if (data && interacting) return <InteractionForm lead={data} onDone={() => { setInteracting(false); reload(); }} />;

  async function convert(l: Detail) {
    try {
      const r = await api<{ customerId: string }>(`/api/sale/leads/${l.id}/convert`, { method: 'POST' });
      toast.success('Đã chuyển thành khách hàng');
      if (agent) { reload(); return; }
      router.push(`/khach-hang/${r.customerId}`);
    } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <LeadForm
      // Re-mounts after an interaction or a conversion so the form never saves back the status it opened with.
      key={data ? `${data.id}:${data.status}:${data.interactions.length}` : 'new'}
      lead={data ?? null}
      meta={meta}
      readOnly={!canEdit}
      agent={agent}
      onDone={onDone}
      actions={data && (
        <>
          {canScreen && pending(data) && <Button variant="primary" onClick={() => setStep('screen')}><Filter />Sàng lọc</Button>}
          <Button onClick={() => setInteracting(true)}><MessageSquarePlus />Ghi tương tác</Button>
          {!data.customerId && data.status !== 'LOST' && <Button onClick={() => convert(data)}><UserCheck />Chuyển thành khách hàng</Button>}
          {canEdit && !agent && data.projectCode && meta.ban.includes(data.projectCode) && <Button onClick={() => setStep('source')}><PencilLine />Đề nghị sửa nguồn</Button>}
          {canEdit && !agent && (!data.doNotContact || canLift) && <Button onClick={() => dnc(data)}><PhoneOff />{data.doNotContact ? 'Bỏ đánh dấu không liên hệ' : 'Khách yêu cầu không liên hệ'}</Button>}
          <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>
            {step === 'screen' && <ScreenForm lead={data} onDone={() => { setStep(null); reload(); }} />}
            {step === 'source' && <SourceForm lead={data} onDone={() => setStep(null)} />}
          </Dialog>
        </>
      )}
    />
  );

  async function dnc(l: Detail) {
    try { await api(`/api/sale/leads/${l.id}/do-not-contact`, { method: 'POST', body: { on: !l.doNotContact } }); toast.success(l.doNotContact ? 'Đã bỏ đánh dấu' : 'Đã đánh dấu không liên hệ'); reload(); } catch (e) { toast.error((e as Error).message); }
  }
}

/** QT-03 step 5: need, means and timing checked; a qualified lead goes to a consultant by product group. */
function ScreenForm({ lead, onDone }: { lead: Pick<Lead, 'id' | 'name' | 'group'>; onDone: () => void }) {
  const [f, setF] = useState({ qualified: 'yes', group: lead.group ?? '', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/leads/${lead.id}/screen`, { method: 'POST', body: { qualified: f.qualified === 'yes', group: f.group || null, note: f.note } });
      toast.success(f.qualified === 'yes' ? 'Đã đạt chuẩn và phân cho tư vấn' : 'Đã ghi không đạt chuẩn');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Sàng lọc · ${lead.name}`} footer={<Button variant="primary" loading={busy} disabled={f.note.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Kết quả" htmlFor="sq"><Select id="sq" value={f.qualified} options={[{ value: 'yes', label: 'Đạt chuẩn: có nhu cầu, đủ tài chính, đồng ý tư vấn' }, { value: 'no', label: 'Không đạt chuẩn' }]} onChange={(v) => setF({ ...f, qualified: v })} /></Field>
        <Field label="Nhóm hàng quan tâm" htmlFor="sg"><Select id="sg" value={f.group} options={[{ value: '', label: 'Chưa rõ' }, ...GROUP_OPTIONS]} onChange={(v) => setF({ ...f, group: v })} /></Field>
        <Field label="Nhu cầu, khả năng tài chính, thời điểm mua" htmlFor="sn"><Textarea id="sn" rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}

/** QT-03 step 4: the source is fixed; a correction is a request the Giám đốc Ban decides. */
function SourceForm({ lead, onDone }: { lead: Pick<Lead, 'id' | 'source'>; onDone: () => void }) {
  const [f, setF] = useState({ source: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/leads/${lead.id}/source`, { method: 'POST', body: f }); toast.success('Đã gửi đề nghị cho Giám đốc Ban'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Đề nghị sửa nguồn khách" footer={<Button variant="primary" loading={busy} disabled={!f.source || f.reason.trim().length < 5} onClick={save}>Gửi đề nghị</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Nguồn hiện tại" htmlFor="so"><Input id="so" value={LEAD_SOURCE[lead.source] ?? lead.source} disabled /></Field>
        <Field label="Nguồn đúng" htmlFor="sn2"><Select id="sn2" value={f.source} options={SOURCE_OPTIONS.filter((o) => o.value !== lead.source)} onChange={(v) => setF({ ...f, source: v })} /></Field>
        <Field label="Lý do" htmlFor="sr"><Textarea id="sr" rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}

function LeadForm({ lead, meta, readOnly, agent, actions, onDone }: { lead: Detail | null; meta: LeadMeta; readOnly: boolean; agent: boolean; actions?: React.ReactNode; onDone: () => void }) {
  const [f, setF] = useState({
    name: lead?.name ?? '', phone: lead?.phone ?? '', email: lead?.email ?? '', source: lead?.source ?? (agent ? 'AGENT' : 'WALK_IN'), status: lead?.status ?? '',
    projectCode: lead ? (lead.projectCode ?? '') : meta.projects.some((p) => p.value === readLast()) ? readLast()! : '', campaignId: lead?.campaignId ?? '', agentId: lead?.agentId ?? '', assignedToId: lead?.assignedToId ?? '',
    budget: lead?.budget ?? null as number | null, interest: lead?.interest ?? '', note: lead?.note ?? '', consent: lead?.consent ?? false, lostReason: lead?.lostReason ?? '', group: lead?.group ?? '',
  });
  const ban = !!f.projectCode && meta.ban.includes(f.projectCode);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const statuses = LEAD_STATUS_OPTIONS.filter((o) => o.value !== 'CONVERTED' || lead?.status === 'CONVERTED');

  async function save() {
    const body = {
      name: f.name, phone: f.phone, email: f.email || undefined, source: f.source, projectCode: f.projectCode || null, campaignId: f.campaignId || null,
      budget: f.budget, interest: f.interest, note: f.note, consent: f.consent, ...(ban && { group: f.group || null }),
      ...(!agent && { agentId: f.agentId || null, ...(f.assignedToId && { assignedToId: f.assignedToId }) }),
      ...(lead && f.status !== 'CONVERTED' && { status: f.status, lostReason: f.lostReason }),
    };
    if (lead) return api(`/api/sale/leads/${lead.id}`, { method: 'PATCH', body });
    const r = await api<{ duplicate: { code: string; name: string } | null; merged?: boolean }>('/api/sale/leads', { method: 'POST', body });
    if (r.merged) toast.warning('Khách đang được chăm sóc: đã gộp vào hồ sơ cũ và báo người phụ trách');
    else if (r.duplicate) toast.warning(`Trùng khách đã có: ${r.duplicate.code} · ${r.duplicate.name}`);
  }

  return (
    <RecordSheet
      title={lead ? `${lead.code} · ${lead.name}` : 'Thêm khách tiềm năng'}
      description={lead ? [lead.duplicateOf && `Trùng ${lead.duplicateOf}`, lead.customer && agent && `Khách hàng ${lead.customer.code}`].filter(Boolean).join(' · ') || undefined : undefined}
      size="lg"
      readOnly={readOnly}
      canSave={f.name.trim().length >= 2 && f.phone.replace(/\D/g, '').length >= 9 && (f.status !== 'LOST' || !!f.lostReason.trim())}
      onSave={save}
      saved={lead ? 'Đã lưu khách tiềm năng' : 'Đã thêm khách tiềm năng'}
      onDelete={lead && !lead.customerId && !lead.interactions.length ? () => api(`/api/sale/leads/${lead.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={lead ? `Xoá khách tiềm năng ${lead.code}?` : undefined}
      actions={!readOnly && (actions)}
      onDone={onDone}
    >
      {lead?.customer && lead.customerId && !agent && <Link href={`/khach-hang/${lead.customerId}`} className="mb-3 inline-block text-sm text-link">Hồ sơ khách hàng {lead.customer.code} · {lead.customer.name}</Link>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Họ tên khách" htmlFor="ln"><Input id="ln" autoFocus={!lead} value={f.name} disabled={readOnly} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Điện thoại" htmlFor="lp"><Input id="lp" inputMode="tel" value={f.phone} disabled={readOnly} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Email" htmlFor="le"><Input id="le" type="email" value={f.email} disabled={readOnly} onChange={(e) => set({ email: e.target.value })} /></Field>
        {!agent && (lead && ban
          ? <Field label="Nguồn (đã khóa)" htmlFor="ls"><Input id="ls" value={LEAD_SOURCE[f.source] ?? f.source} disabled /></Field>
          : <Field label="Nguồn" htmlFor="ls"><Select id="ls" value={f.source} options={SOURCE_OPTIONS} onChange={(v) => set({ source: v })} /></Field>)}
        {ban && <Field label="Nhóm hàng quan tâm" htmlFor="lg"><Select id="lg" value={f.group} options={[{ value: '', label: 'Chưa rõ' }, ...GROUP_OPTIONS]} onChange={(v) => set({ group: v })} /></Field>}
        <Field label="Dự án quan tâm" htmlFor="lpj"><Select id="lpj" value={f.projectCode} options={[{ value: '', label: 'Chưa xác định' }, ...meta.projects]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Chiến dịch" htmlFor="lc"><Select id="lc" value={f.campaignId} options={[{ value: '', label: 'Không thuộc chiến dịch' }, ...meta.campaigns]} onChange={(v) => set({ campaignId: v })} /></Field>
        <Field label="Ngân sách" htmlFor="lb"><MoneyInput id="lb" value={f.budget} disabled={readOnly} onChange={(v) => set({ budget: v })} /></Field>
        <Field label="Sản phẩm quan tâm" htmlFor="li"><Input id="li" value={f.interest} disabled={readOnly} placeholder="Căn 2 phòng ngủ, tầng trung" onChange={(e) => set({ interest: e.target.value })} /></Field>
        {!agent && (
          <>
            <Field label="Đại lý" htmlFor="la"><Select id="la" value={f.agentId} options={[{ value: '', label: 'Khối tự bán' }, ...meta.agents]} onChange={(v) => set({ agentId: v })} /></Field>
            <Field label="Phụ trách" htmlFor="lu"><Select id="lu" value={f.assignedToId} placeholder="Tự phân bổ" options={meta.staff} onChange={(v) => set({ assignedToId: v })} /></Field>
          </>
        )}
        {lead && f.status !== 'CONVERTED' && <Field label="Trạng thái" htmlFor="lst"><Select id="lst" value={f.status} options={statuses} onChange={(v) => set({ status: v })} /></Field>}
        {f.status === 'LOST' && <Field label="Lý do thất bại" htmlFor="ll"><Input id="ll" value={f.lostReason} disabled={readOnly} onChange={(e) => set({ lostReason: e.target.value })} /></Field>}
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="lno"><Textarea id="lno" rows={2} value={f.note} disabled={readOnly} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
      <Checkbox checked={f.consent} disabled={readOnly} onChange={(v) => set({ consent: v })}>Khách đồng ý cho xử lý dữ liệu cá nhân</Checkbox>
      {lead && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-navy">Lịch sử tương tác</h3>
          {lead.interactions.length ? (
            <ul className="flex flex-col gap-2">
              {lead.interactions.map((i) => (
                <li key={i.id} className="rounded-md border border-border px-3 py-2 text-sm">
                  <div className="flex justify-between gap-2 text-xs text-muted"><span>{INTERACTION_KIND[i.kind]} · {i.by}</span><span>{formatDateTime(i.at)}</span></div>
                  <div className="whitespace-pre-line">{i.content}</div>
                  {(i.outcome || i.nextAt) && <div className="text-xs text-muted">{[i.outcome, i.nextAt && `Hẹn lại ${formatDateTime(i.nextAt)}`].filter(Boolean).join(' · ')}</div>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">{EMPTY}</p>}
        </div>
      )}
    </RecordSheet>
  );
}

function InteractionForm({ lead, onDone }: { lead: Pick<Lead, 'id' | 'name'>; onDone: () => void }) {
  const [f, setF] = useState({ kind: 'CALL', content: '', outcome: '', nextAt: '', unitId: null as string | null, unit: null as string | null, commitment: '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  return (
    <RecordSheet
      title={`Ghi tương tác · ${lead.name}`}
      canSave={f.content.trim().length >= 2}
      onSave={() => api(`/api/sale/leads/${lead.id}/interactions`, { method: 'POST', body: { kind: f.kind, content: f.content, outcome: f.outcome, nextAt: f.nextAt ? `${f.nextAt}:00+07:00` : null, unitId: f.unitId, commitment: f.commitment } })}
      saved="Đã ghi tương tác"
      onDone={onDone}
    >
      <Field label="Hình thức" htmlFor="ik"><Select id="ik" value={f.kind} options={INTERACTION_OPTIONS} onChange={(v) => set({ kind: v })} /></Field>
      <Field label="Nội dung" htmlFor="ic"><Textarea id="ic" rows={3} autoFocus value={f.content} onChange={(e) => set({ content: e.target.value })} /></Field>
      <Field label="Kết quả" htmlFor="io"><Input id="io" value={f.outcome} onChange={(e) => set({ outcome: e.target.value })} /></Field>
      <Field label="Căn liên quan" htmlFor="iu"><SearchSelect id="iu" value={f.unitId} label={f.unit} load={loadUnitOptions} clearable onChange={(v, o) => set({ unitId: v, unit: o?.label ?? null })} placeholder="Tìm mã căn…" /></Field>
      <Field label="Cam kết của khách" htmlFor="icm"><Input id="icm" value={f.commitment} onChange={(e) => set({ commitment: e.target.value })} /></Field>
      <Field label="Hẹn lại" htmlFor="in"><DateTimePicker id="in" value={f.nextAt} clearable onChange={(v) => set({ nextAt: v })} /></Field>
    </RecordSheet>
  );
}
