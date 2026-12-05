'use client';

import { api, Badge, Button, DataTable, DatePicker, Field, formatDate, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, Tabs, Textarea, toast, useData, useList, type Column, type Option } from '@home/ui';
import { Plus, Send, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { CAMPAIGN_STATUS, CHANNEL, CHANNEL_OPTIONS, type LeadMeta } from '@/lib/sale';
import { vnDate } from '@/lib/schedule';
import { today } from '@/lib/sales';

interface Campaign {
  id: string; code: string; projectCode: string | null; name: string; channel: string; budget: number; spent: number; fromOn: string; toOn: string; goalLeads: number;
  status: string; result: string; leads: number; qualified: number; converted: number; costPerLead: number | null; reportDue: string; reportLate: boolean;
}
interface Content { id: string; title: string; channel: string; body: string; status: string; campaignId: string | null; campaign: { code: string; name: string } | null; checkedAt: string | null; createdAt: string }
type Tab = 'campaigns' | 'contents';

/** SL-07 «Marketing»: campaigns with budget approval and measured results, and the content library. */
export function MarketingScreen({ canEdit, canCheck }: { canEdit: boolean; canCheck: boolean }) {
  const [tab, setTab] = useState<Tab>(canEdit || !canCheck ? 'campaigns' : 'contents');
  const { data: meta } = useData<LeadMeta>('/api/sale/leads/meta');
  return (
    <>
      <PageHeader title="Marketing" />
      <Tabs className="mb-3" tabs={[{ value: 'campaigns', label: 'Chiến dịch' }, { value: 'contents', label: 'Kho nội dung' }]} value={tab} onChange={setTab} />
      {tab === 'campaigns' ? <Campaigns canEdit={canEdit} projects={meta?.projects ?? []} /> : <Contents canEdit={canEdit} canCheck={canCheck} campaigns={meta?.campaigns ?? []} />}
    </>
  );
}

function Campaigns({ canEdit, projects }: { canEdit: boolean; projects: Option[] }) {
  const list = useList<Campaign>('/api/sale/campaigns', { id: 'fromOn', dir: 'desc' });
  const [open, setOpen] = useState<Campaign | 'new' | null>(null);
  async function act(path: string, done: string) {
    try { await api(path, { method: 'POST' }); toast.success(done); list.reload(); } catch (e) { toast.error((e as Error).message); }
  }
  const columns: Column<Campaign>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (c) => c.code },
    { id: 'name', header: 'Chiến dịch', sortable: true, cell: (c) => <div><div className="font-medium text-navy">{c.name}</div><div className="text-xs text-muted">{[CHANNEL[c.channel], c.projectCode].filter(Boolean).join(' · ')}</div></div> },
    { id: 'fromOn', header: 'Thời gian', kind: 'date', sortable: true, value: (c) => `${vnDate(c.fromOn)} – ${vnDate(c.toOn)}` },
    { id: 'budget', header: 'Ngân sách', kind: 'money', sortable: true, value: (c) => c.budget },
    { id: 'spent', header: 'Đã chi', kind: 'money', value: (c) => c.spent, cell: (c) => <span className={c.spent > c.budget ? 'font-medium text-danger' : ''}>{formatMoney(c.spent)}</span> },
    { id: 'leads', header: 'Khách tiềm năng · Đủ điều kiện · Chốt', kind: 'number', value: (c) => `${c.leads}${c.goalLeads ? `/${c.goalLeads}` : ''} · ${c.qualified} · ${c.converted}` },
    { id: 'cpl', header: 'Chi phí/lead', kind: 'money', value: (c) => c.costPerLead },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (c) => <div className="flex flex-col items-start gap-1"><Badge>{CAMPAIGN_STATUS[c.status]}</Badge>{c.reportLate && <Badge tone="danger">Quá hạn báo cáo {vnDate(c.reportDue)}</Badge>}</div> },
    ...(canEdit ? [{
      id: 'actions', header: '', kind: 'actions' as const, cell: (c: Campaign) => (
        <div className="flex justify-end">
          {c.status === 'DRAFT' && <RowAction label="Trình duyệt ngân sách" icon={<Send />} onClick={() => act(`/api/sale/campaigns/${c.id}/submit`, 'Đã trình duyệt ngân sách')} />}
          {c.status === 'IN_APPROVAL' && <RowAction label="Rút lại" icon={<Undo2 />} onClick={() => act(`/api/sale/campaigns/${c.id}/withdraw`, 'Đã rút lại')} />}
        </div>
      ),
    }] : []),
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(c) => c.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm tên, mã chiến dịch…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: Object.entries(CAMPAIGN_STATUS).map(([value, label]) => ({ value, label })), ...list.filter('status') },
          { id: 'channel', label: 'Kênh', options: CHANNEL_OPTIONS, ...list.filter('channel') },
          { id: 'project', label: 'Dự án', options: projects, ...list.filter('project') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm chiến dịch</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có chiến dịch nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CampaignForm campaign={open === 'new' ? null : open} projects={projects} readOnly={!canEdit} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function CampaignForm({ campaign, projects, readOnly, onDone }: { campaign: Campaign | null; projects: Option[]; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({
    name: campaign?.name ?? '', projectCode: campaign?.projectCode ?? '', channel: campaign?.channel ?? 'FACEBOOK', budget: campaign?.budget ?? null as number | null,
    spent: campaign?.spent ?? null as number | null, fromOn: campaign?.fromOn ?? today(), toOn: campaign?.toOn ?? '', goalLeads: campaign ? String(campaign.goalLeads || '') : '', result: campaign?.result ?? '',
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const planned = !campaign || campaign.status === 'DRAFT';
  const save = () => {
    const body = { ...f, projectCode: f.projectCode || null, budget: f.budget ?? 0, spent: f.spent ?? 0, goalLeads: Number(f.goalLeads) || 0 };
    return campaign ? api(`/api/sale/campaigns/${campaign.id}`, { method: 'PATCH', body }) : api('/api/sale/campaigns', { method: 'POST', body });
  };
  const fixed = readOnly || !planned;
  return (
    <RecordSheet
      title={campaign ? `${campaign.code} · ${campaign.name}` : 'Thêm chiến dịch'}
      size="lg"
      readOnly={readOnly}
      canSave={f.name.trim().length >= 2 && !!f.fromOn && !!f.toOn && f.toOn >= f.fromOn}
      onSave={save}
      saved={campaign ? 'Đã lưu chiến dịch' : 'Đã thêm chiến dịch'}
      onDelete={campaign && planned && !campaign.leads ? () => api(`/api/sale/campaigns/${campaign.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={campaign ? `Xoá chiến dịch ${campaign.code}?` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Tên chiến dịch" htmlFor="mn"><Input id="mn" autoFocus={!campaign} value={f.name} disabled={fixed} onChange={(e) => set({ name: e.target.value })} /></Field></div>
        <Field label="Dự án" htmlFor="mp"><Select id="mp" value={f.projectCode} options={[{ value: '', label: 'Toàn Khối' }, ...projects]} onChange={(v) => !fixed && set({ projectCode: v })} /></Field>
        <Field label="Kênh" htmlFor="mc"><Select id="mc" value={f.channel} options={CHANNEL_OPTIONS} onChange={(v) => !fixed && set({ channel: v })} /></Field>
        <Field label="Từ ngày" htmlFor="mf"><DatePicker id="mf" value={f.fromOn} disabled={fixed} onChange={(v) => set({ fromOn: v })} /></Field>
        <Field label="Đến ngày" htmlFor="mt"><DatePicker id="mt" value={f.toOn} disabled={fixed} onChange={(v) => set({ toOn: v })} /></Field>
        <Field label="Ngân sách" htmlFor="mb"><MoneyInput id="mb" value={f.budget} disabled={fixed} onChange={(v) => set({ budget: v })} /></Field>
        <Field label="Mục tiêu số khách tiềm năng" htmlFor="mg"><Input id="mg" inputMode="numeric" value={f.goalLeads} disabled={fixed} onChange={(e) => set({ goalLeads: e.target.value.replace(/\D/g, '') })} /></Field>
        {campaign && <Field label="Đã chi" htmlFor="ms"><MoneyInput id="ms" value={f.spent} disabled={readOnly} onChange={(v) => set({ spent: v })} /></Field>}
        {campaign && <div className="sm:col-span-2"><Field label={`Báo cáo kết quả (hạn ${vnDate(campaign.reportDue)})`} htmlFor="mr"><Textarea id="mr" rows={4} value={f.result} disabled={readOnly} onChange={(e) => set({ result: e.target.value })} /></Field></div>}
      </div>
    </RecordSheet>
  );
}

function Contents({ canEdit, canCheck, campaigns }: { canEdit: boolean; canCheck: boolean; campaigns: Option[] }) {
  const list = useList<Content>('/api/sale/contents', { id: 'createdAt', dir: 'desc' });
  const [open, setOpen] = useState<Content | 'new' | null>(null);
  async function clear(c: Content) {
    try { await api(`/api/sale/contents/${c.id}/check`, { method: 'POST' }); toast.success('Đã xác nhận rà soát'); list.reload(); } catch (e) { toast.error((e as Error).message); }
  }
  const columns: Column<Content>[] = [
    { id: 'title', header: 'Tiêu đề', sortable: true, cell: (c) => <div><div className="font-medium text-navy">{c.title}</div><div className="text-xs text-muted">{[CHANNEL[c.channel], c.campaign?.name].filter(Boolean).join(' · ')}</div></div> },
    { id: 'createdAt', header: 'Ngày soạn', kind: 'date', sortable: true, value: (c) => formatDate(c.createdAt) },
    { id: 'status', header: 'Pháp chế', kind: 'status', cell: (c) => <Badge>{c.status === 'CHECKED' ? `Đã rà soát ${formatDate(c.checkedAt)}` : 'Chờ rà soát'}</Badge> },
    ...(canCheck ? [{ id: 'actions', header: '', kind: 'actions' as const, cell: (c: Content) => (c.status === 'DRAFT' ? <div className="flex justify-end"><RowAction label="Xác nhận đã rà soát" icon={<ShieldCheck />} onClick={() => clear(c)} /></div> : null) }] : []),
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(c) => c.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm tiêu đề…' }}
        filters={[
          { id: 'status', label: 'Pháp chế', options: [{ value: 'DRAFT', label: 'Chờ rà soát' }, { value: 'CHECKED', label: 'Đã rà soát' }], ...list.filter('status') },
          { id: 'campaign', label: 'Chiến dịch', options: campaigns, ...list.filter('campaign') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Soạn nội dung</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có nội dung nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ContentForm content={open === 'new' ? null : open} campaigns={campaigns} readOnly={!canEdit} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function ContentForm({ content, campaigns, readOnly, onDone }: { content: Content | null; campaigns: Option[]; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({ title: content?.title ?? '', campaignId: content?.campaignId ?? '', channel: content?.channel || 'FACEBOOK', body: content?.body ?? '', brief: '' });
  const [drafting, setDrafting] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  async function draft() {
    setDrafting(true);
    try {
      const a = await api<{ title: string; body: string }>('/api/sale/contents/ai-draft', { method: 'POST', body: { campaignId: f.campaignId || null, channel: f.channel, brief: f.brief } });
      set({ title: a.title || f.title, body: a.body });
    } catch (e) { toast.error((e as Error).message); }
    setDrafting(false);
  }
  const body = { title: f.title, campaignId: f.campaignId || null, channel: f.channel, body: f.body };
  return (
    <RecordSheet
      title={content ? content.title : 'Soạn nội dung'}
      size="lg"
      readOnly={readOnly}
      canSave={f.title.trim().length >= 2 && !!f.body.trim()}
      onSave={() => (content ? api(`/api/sale/contents/${content.id}`, { method: 'PATCH', body }) : api('/api/sale/contents', { method: 'POST', body }))}
      saved="Đã lưu nội dung"
      onDelete={content ? () => api(`/api/sale/contents/${content.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={content ? `Xoá nội dung «${content.title}»?` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Chiến dịch" htmlFor="cc"><Select id="cc" value={f.campaignId} options={[{ value: '', label: 'Không thuộc chiến dịch' }, ...campaigns]} onChange={(v) => set({ campaignId: v })} /></Field>
        <Field label="Kênh" htmlFor="ch"><Select id="ch" value={f.channel} options={CHANNEL_OPTIONS} onChange={(v) => set({ channel: v })} /></Field>
      </div>
      {!readOnly && (
        <div className="flex items-end gap-2">
          <div className="flex-1"><Field label="Yêu cầu cho AI" htmlFor="cb"><Input id="cb" value={f.brief} placeholder="Giới thiệu mở bán đợt 1, nhấn mạnh vị trí và tiện ích" onChange={(e) => set({ brief: e.target.value })} /></Field></div>
          <Button loading={drafting} disabled={f.brief.trim().length < 5} onClick={draft}><Sparkles />AI soạn nháp</Button>
        </div>
      )}
      <Field label="Tiêu đề" htmlFor="ct"><Input id="ct" value={f.title} disabled={readOnly} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Nội dung" htmlFor="cbd"><Textarea id="cbd" rows={12} value={f.body} disabled={readOnly} onChange={(e) => set({ body: e.target.value })} /></Field>
    </RecordSheet>
  );
}
