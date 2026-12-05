'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, StatCard, Textarea, useList, type Column, type Page, type Tone } from '@home/ui';
import { BookOpen, ExternalLink, Eye, FilePlus2, FileStack, Scale } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Form {
  code: string; source: 'RFP' | 'LEGAL' | 'HANDBOOK'; name: string; shortName: string; formNumber: string; kind: string; kindLabel: string; issuingCode: string; issuingTitle: string;
  validFrom: string | null; validTo: string | null; version: string | null; tasks: { code: string; name: string }[]; validity: 'VALID' | 'EXPIRED' | 'NOT_YET'; usageNote: string; pages: string; link: string | null;
}
interface Library extends Page<Form> {
  sources: { value: string; label: string; count: number }[]; hiddenExpired: number; tasks: { code: string; name: string }[]; kinds: Record<string, string>;
  pending: { code: string; name: string; requestId: string | null }[]; canPropose: boolean;
}
interface Detail { code: string; name: string; sourceLabel: string; formNumber: string; numberPattern: string; approvalFlow: string; pages: string; usageNote: string; fields: { label: string; template: string }[] }

const VALIDITY: Record<Form['validity'], { label: string; tone: Tone }> = { VALID: { label: 'Đang dùng', tone: 'success' }, EXPIRED: { label: 'Hết hiệu lực', tone: 'neutral' }, NOT_YET: { label: 'Chưa có hiệu lực', tone: 'warning' } };
const SOURCE_TONE: Record<Form['source'], Tone> = { RFP: 'info', LEGAL: 'violet', HANDBOOK: 'success' };

/** SCR-CM-23 «Kho mẫu biểu»: every form in force from the three sources, and the proposal of a new legal form. */
export function FormsScreen() {
  const router = useRouter();
  const list = useList<Form, Library>('/api/form-library', { id: 'code', dir: 'asc' });
  const [proposing, setProposing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const d = list.data;
  const show = (f: Form) => (f.source === 'HANDBOOK' ? setOpen(f.code) : f.link ? router.push(f.link) : setOpen(f.code));
  const columns: Column<Form>[] = [
    { id: 'code', header: 'Tên mẫu', sortable: true, cell: (f) => <span className="flex flex-col"><b className="text-navy">{f.name}</b><span className="text-xs text-muted">{[f.code, f.formNumber].filter(Boolean).join(' · ')}</span></span> },
    { id: 'source', header: 'Nguồn', kind: 'status', cell: (f) => <Badge tone={SOURCE_TONE[f.source]}>{d?.sources.find((s) => s.value === f.source)?.label ?? f.source}</Badge> },
    { id: 'kind', header: 'Loại mẫu', optional: true, value: (f) => f.kindLabel },
    { id: 'issuing', header: 'Văn bản ban hành, hiệu lực', cell: (f) => (f.issuingCode ? <span className="flex flex-col"><span>{f.issuingCode}</span><span className="text-xs text-muted">{f.validFrom ? `từ ${vnDate(f.validFrom)}` : ''}{f.validTo ? ` đến ${vnDate(f.validTo)}` : ''}</span></span> : f.validFrom ? `từ ${vnDate(f.validFrom)}` : null) },
    { id: 'version', header: 'Phiên bản', value: (f) => f.version },
    { id: 'tasks', header: 'Công việc dùng mẫu', cell: (f) => (f.tasks.length ? <span className="flex flex-wrap gap-1">{f.tasks.map((t) => <Badge key={t.code} tone="neutral" title={t.name}>{t.code}</Badge>)}</span> : null) },
    { id: 'validity', header: 'Tình trạng', kind: 'status', cell: (f) => <Badge tone={VALIDITY[f.validity].tone}>{VALIDITY[f.validity].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (f) => <RowAction label={f.link && f.source !== 'HANDBOOK' ? 'Mở mẫu' : 'Xem mẫu'} icon={f.link && f.source !== 'HANDBOOK' ? <ExternalLink /> : <Eye />} onClick={() => show(f)} /> },
  ];
  return (
    <>
      <PageHeader title="Kho mẫu biểu" actions={d?.canPropose && <Button variant="primary" size="sm" onClick={() => setProposing(true)}><FilePlus2 />Đề nghị thêm mẫu pháp lý</Button>} />
      {!!d?.pending.length && (
        <p className="mb-3 flex flex-wrap gap-2 text-sm text-text-2">Đề nghị chờ duyệt: {d.pending.map((p) => (p.requestId ? <Link key={p.code} href={`/phe-duyet/${p.requestId}`} className="text-primary hover:underline">{p.code} {p.name}</Link> : <span key={p.code}>{p.code}</span>))}</p>
      )}
      {d && <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {d.sources.map((x) => <StatCard key={x.value} label={x.value === 'LEGAL' ? 'Mẫu theo văn bản pháp luật' : x.label} value={`${x.count} mẫu`} icon={x.value === 'LEGAL' ? Scale : x.value === 'RFP' ? FileStack : BookOpen} tone={SOURCE_TONE[x.value as Form['source']]}
          active={list.filter('source').value.length === 1 && list.filter('source').value[0] === x.value}
          onClick={() => { const f = list.filter('source'); f.onChange(f.value.length === 1 && f.value[0] === x.value ? [] : [x.value]); }} />)}
      </div>}
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(f) => f.code}
        loading={list.loading}
        onRowClick={show}
        search={{ ...list.search, placeholder: 'Tìm tên mẫu, số hiệu, văn bản ban hành…' }}
        filters={[
          { id: 'source', label: 'Nguồn mẫu', options: (d?.sources ?? []).map((s) => ({ value: s.value, label: `${s.label} (${s.count})` })), ...list.filter('source') },
          { id: 'kind', label: 'Loại mẫu', options: Object.entries(d?.kinds ?? {}).map(([value, label]) => ({ value, label })), ...list.filter('kind') },
          { id: 'task', label: 'Công việc', options: (d?.tasks ?? []).map((t) => ({ value: t.code, label: `${t.code} ${t.name}` })), ...list.filter('task') },
          { id: 'expired', label: d?.hiddenExpired ? `Gồm hết hiệu lực (${d.hiddenExpired} đang ẩn)` : 'Gồm hết hiệu lực', options: [{ value: 'true', label: 'Hiện mẫu hết hiệu lực' }], ...list.filter('expired') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Không có mẫu phù hợp bộ lọc"
      />
      <Sheet open={proposing} onOpenChange={setProposing}>{proposing && d && <ProposalForm kinds={d.kinds} onDone={() => { setProposing(false); list.reload(); }} />}</Sheet>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <FormDetail code={open} />}</Sheet>
    </>
  );
}

function ProposalForm({ kinds, onDone }: { kinds: Record<string, string>; onDone: () => void }) {
  const [f, setF] = useState({ name: '', shortName: '', formNumber: '', lawId: '', kind: 'KHAC', usageNote: '', reason: '' });
  const [law, setLaw] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet title="Đề nghị thêm mẫu pháp lý" canSave={f.name.trim().length >= 3 && !!f.lawId && f.reason.trim().length >= 5} onSave={() => api('/api/form-library/proposals', { method: 'POST', body: f })} saved="Đã gửi đề nghị" onDone={onDone}>
      <Field label="Tên mẫu" htmlFor="p-name"><Input id="p-name" value={f.name} onChange={(e) => set('name')(e.target.value)} /></Field>
      <Field label="Tên ngắn" htmlFor="p-short"><Input id="p-short" value={f.shortName} onChange={(e) => set('shortName')(e.target.value)} /></Field>
      <Field label="Số hiệu mẫu" htmlFor="p-no"><Input id="p-no" value={f.formNumber} placeholder="Mẫu số 01 Phụ lục I" onChange={(e) => set('formNumber')(e.target.value)} /></Field>
      <Field label="Văn bản ban hành mẫu" htmlFor="p-law"><SearchSelect id="p-law" value={f.lawId || null} label={law} load={(q) => api(`/api/legal/law-picker?q=${encodeURIComponent(q)}`)} onChange={(v, o) => { set('lawId')(v ?? ''); setLaw(o?.label ?? null); }} /></Field>
      <Field label="Loại mẫu" htmlFor="p-kind"><Select id="p-kind" value={f.kind} options={Object.entries(kinds).map(([value, label]) => ({ value, label }))} onChange={set('kind')} /></Field>
      <Field label="Cách dùng" htmlFor="p-use"><Textarea id="p-use" rows={2} value={f.usageNote} onChange={(e) => set('usageNote')(e.target.value)} /></Field>
      <Field label="Lý do" htmlFor="p-why"><Textarea id="p-why" rows={2} value={f.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>
    </RecordSheet>
  );
}

function FormDetail({ code }: { code: string }) {
  const [d, setD] = useState<Detail>();
  useEffect(() => { void api<Detail>(`/api/form-library/${encodeURIComponent(code)}`).then(setD, () => undefined); }, [code]);
  return (
    <RecordSheet title={d?.name ?? code} description={d ? `${d.sourceLabel}${d.pages ? ` · trang ${d.pages}` : ''}` : undefined} readOnly onDone={() => undefined}>
      {d && (
        <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          {d.numberPattern && <><dt className="text-muted">Số</dt><dd>{d.numberPattern}</dd></>}
          {d.approvalFlow && <><dt className="text-muted">Luồng trình</dt><dd>{d.approvalFlow}</dd></>}
          {d.usageNote && <><dt className="text-muted">Cách dùng</dt><dd>{d.usageNote}</dd></>}
          {d.fields.map((x, i) => <Fragment key={i}><dt className="text-muted">{x.label}</dt><dd className="whitespace-pre-wrap text-text-2">{x.template}</dd></Fragment>)}
        </dl>
      )}
    </RecordSheet>
  );
}
