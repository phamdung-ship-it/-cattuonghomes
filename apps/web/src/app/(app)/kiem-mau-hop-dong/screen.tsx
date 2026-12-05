'use client';

import { api, Badge, Button, Checkbox, DataTable, Field, formatMoney, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { ClipboardCheck, Lock, Plus } from 'lucide-react';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Audit { id: string; code: string; projectCode: string | null; createdAt: string; population: number; required: number; actual: number; checked: number; wrong: number; status: string; closedAt: string | null }
interface Line {
  id: string; mandatory: boolean; partyA: string; taxCode: string; signedOn: string; signer: string; recheck: boolean; original: string; note: string; checkedAt: string | null;
  contract: { number: string | null; name: string; kind: string; contractor: string; signedOn: string | null; value: string } | null;
}
const FIELDS = [{ key: 'partyA', label: 'Bên A' }, { key: 'taxCode', label: 'MST' }, { key: 'signedOn', label: 'Ngày ký' }, { key: 'signer', label: 'Người ký' }] as const;
const MARK = [{ value: '', label: 'Chưa kiểm' }, { value: 'OK', label: 'Đúng' }, { value: 'WRONG', label: 'Sai' }];
const mark = (v: string): { label: string; tone: Tone } => (v === 'OK' ? { label: 'Đúng', tone: 'success' } : v === 'WRONG' ? { label: 'Sai', tone: 'danger' } : { label: '—', tone: 'neutral' });

/** SCR-T5-16 «Kiểm mẫu hợp đồng»: Pháp chế checks a drawn sample for legal entity, tax code, date and signer. */
export function SampleAuditsScreen() {
  const project = useProject();
  const list = useList<Audit>('/api/contract-sample-audits', { id: 'createdAt', dir: 'desc' });
  const [open, setOpen] = useState<string | null>(null);
  const create = () => project.code && api<{ id: string }>('/api/contract-sample-audits', { method: 'POST', body: { project: project.code } }).then((a) => { toast.success('Đã tạo đợt kiểm'); list.reload(); setOpen(a.id); }, (e: Error) => toast.error(e.message));
  const columns: Column<Audit>[] = [
    { id: 'code', header: 'Mã đợt', kind: 'code', sortable: true, value: (a) => a.code },
    { id: 'createdAt', header: 'Ngày tạo', kind: 'datetime', sortable: true, value: (a) => a.createdAt },
    { id: 'population', header: 'D tại ngày tạo', kind: 'number', value: (a) => a.population },
    { id: 'size', header: 'Cỡ mẫu yêu cầu / thực', kind: 'number', value: (a) => `${a.required} / ${a.actual}` },
    { id: 'checked', header: 'Đã kiểm', kind: 'number', value: (a) => `${a.checked}/${a.actual}` },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={a.status === 'CLOSED' ? 'success' : 'info'}>{a.status === 'CLOSED' ? 'Đã chốt' : 'Đang kiểm'}</Badge> },
    { id: 'wrong', header: 'HĐ sai còn mở', kind: 'number', cell: (a) => (a.wrong ? <Badge tone="danger">{a.wrong}</Badge> : null) },
    { id: 'closedAt', header: 'Ngày chốt', kind: 'datetime', value: (a) => a.closedAt },
    { id: 'act', header: '', kind: 'actions', cell: (a) => <RowAction label="Kiểm mẫu" icon={<ClipboardCheck />} onClick={() => setOpen(a.id)} /> },
  ];
  return (
    <>
      <PageHeader title="Kiểm mẫu hợp đồng" actions={project.code && <Button variant="primary" size="sm" onClick={create}><Plus />Tạo đợt kiểm {project.code}</Button>} />
      <ScreenTabs />
      <DataTable columns={columns} rows={list.rows} rowKey={(a) => a.id} loading={list.loading} onRowClick={(a) => setOpen(a.id)}
        // no search: a handful of audits per project, read by project and state.
        filters={[
          { id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') },
          { id: 'status', label: 'Trạng thái', options: [{ value: 'OPEN', label: 'Đang kiểm' }, { value: 'CLOSED', label: 'Đã chốt' }], ...list.filter('status') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có đợt kiểm mẫu" />
      <Sheet open={!!open} onOpenChange={(v) => { if (!v) { setOpen(null); list.reload(); } }}>{open && <AuditSheet id={open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function AuditSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: a, reload } = useData<Audit & { lines: Line[] }>(`/api/contract-sample-audits/${id}`);
  const [line, setLine] = useState<Line | null>(null);
  if (!a) return <RecordSheet title="Đợt kiểm mẫu" readOnly onDone={onDone}><p className="text-sm text-muted">Đang tải…</p></RecordSheet>;
  if (line) return <LineForm auditId={id} line={line} onDone={() => { setLine(null); reload(); }} />;
  const open = a.status === 'OPEN';
  return (
    <RecordSheet title={`Đợt ${a.code}`} description={`${a.actual} hợp đồng trong ${a.population}`} size="lg" readOnly={!open} onDone={onDone}
      actions={open && <Button size="sm" onClick={() => api(`/api/contract-sample-audits/${id}/close`, { method: 'POST' }).then(() => { toast.success('Đã chốt đợt kiểm'); onDone(); }, (e: Error) => toast.error(e.message))}><Lock />Chốt đợt</Button>}>
      {/* short list: the drawn sample, a few contracts */}
      <DataTable<Line>
        columns={[
          { id: 'contract', header: 'HĐ', cell: (l) => <span className="flex flex-col"><b>{l.contract?.number ?? '—'}</b><span className="text-xs text-muted">{l.contract?.name} · {l.contract && formatMoney(l.contract.value)}</span></span> },
          { id: 'mandatory', header: 'Nhóm bắt buộc', kind: 'status', cell: (l) => (l.mandatory ? <Badge tone="violet">Bắt buộc</Badge> : null) },
          ...FIELDS.map((f) => ({ id: f.key, header: f.label, kind: 'status' as const, cell: (l: Line) => <Badge tone={mark(l[f.key]).tone}>{mark(l[f.key]).label}</Badge> })),
          { id: 'note', header: 'Ghi chú', value: (l) => l.note || null },
          { id: 'act', header: '', kind: 'actions', cell: (l) => (open ? <RowAction label="Kiểm" icon={<ClipboardCheck />} onClick={() => setLine(l)} /> : null) },
        ]}
        rows={a.lines} rowKey={(l) => l.id} onRowClick={open ? setLine : undefined} emptyText="Không có hợp đồng" />
    </RecordSheet>
  );
}

function LineForm({ auditId, line, onDone }: { auditId: string; line: Line; onDone: () => void }) {
  const [f, setF] = useState({ partyA: line.partyA, taxCode: line.taxCode, signedOn: line.signedOn, signer: line.signer, recheck: line.recheck, original: line.original, note: line.note });
  return (
    <RecordSheet title={`Kiểm ${line.contract?.number ?? ''}`} description={line.contract ? `${line.contract.contractor} · ký ${vnDate(line.contract.signedOn)}` : undefined}
      onSave={() => api(`/api/contract-sample-audits/${auditId}/lines/${line.id}`, { method: 'PATCH', body: f })} saved="Đã ghi kết quả kiểm" onDone={onDone}>
      {FIELDS.map((x) => <Field key={x.key} label={x.label} htmlFor={`m-${x.key}`}><Select id={`m-${x.key}`} value={f[x.key]} options={MARK} onChange={(v) => setF((s) => ({ ...s, [x.key]: v }))} /></Field>)}
      <Field label="Văn bản gốc" htmlFor="m-orig"><Input id="m-orig" value={f.original} onChange={(e) => setF((s) => ({ ...s, original: e.target.value }))} /></Field>
      <Field label="Ghi chú" htmlFor="m-note"><Textarea id="m-note" rows={2} value={f.note} onChange={(e) => setF((s) => ({ ...s, note: e.target.value }))} /></Field>
      <Checkbox checked={f.recheck} onChange={(v) => setF((s) => ({ ...s, recheck: v }))}>Cần kiểm lại</Checkbox>
    </RecordSheet>
  );
}
