'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { CheckCheck, ClipboardCheck, Download, FileSearch, FileWarning, Link2, Link2Off, ShieldQuestion } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

export type Step = 'BEFORE_SIGNING' | 'ADVANCE' | 'PAYMENT' | 'ACCEPTANCE' | 'SETTLEMENT' | 'LIQUIDATION';
export const STEP: Record<Step, string> = { BEFORE_SIGNING: 'Trước ký', ADVANCE: 'Tạm ứng', PAYMENT: 'Thanh toán', ACCEPTANCE: 'Nghiệm thu kỳ', SETTLEMENT: 'Quyết toán', LIQUIDATION: 'Thanh lý' };
type Handling = 'BLOCK' | 'WARN' | 'NONE';
export const HANDLING: Record<Handling, { label: string; tone: Tone }> = { BLOCK: { label: 'Chặn', tone: 'danger' }, WARN: { label: 'Cảnh báo', tone: 'warning' }, NONE: { label: 'Đạt', tone: 'success' } };
const RESULT_TONE: Record<string, Tone> = { MET: 'success', MISSING: 'danger', COPY_FAILED: 'danger', AWAITING_CONFIRMATION: 'warning', NOT_APPLICABLE: 'neutral' };

interface Row {
  id: string; code: string; step: Step; stepLabel: string; contract: { id: string; number: string | null; name: string; contractor: string }; historical: boolean;
  stage: { code: string; label: string }; settlement: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  result: string; resultLabel: string; handling: Handling; lineCount: number; unmetCount: number; percent: number; missing: string[];
}
interface Page { items: Row[]; total: number; contracts: { id: string; number: string | null; name: string }[]; tabs: { value: string; label: string; count: number }[]; stats: { checks: number; complete: number; incomplete: number; missingRequired: number; contracts: number; activeContracts: number; blockedContracts: number; settlementRecords: number | null } | null }
interface Line {
  id: string; voucherCode: string; voucherName: string; level: 'REQUIRED' | 'CONDITIONAL'; onMissing: 'BLOCK' | 'WARN'; condition: string; applicability: 'APPLIES' | 'NOT_APPLICABLE' | null; applicabilityReason: string;
  confirmedBy: string | null; file: { id: string; name: string } | null; documentRef: string | null; documentOn: string | null; attachedBy: string | null;
  originalCheck: 'MATCH' | 'MISMATCH' | 'NO_ORIGINAL' | null; originalNote: string; originalBy: string | null; result: string; resultLabel: string; late: boolean;
  can: { attach: boolean; detach: boolean; confirm: boolean; original: boolean };
}
interface Detail extends Row { lines: Line[] }
const SETTLEMENT: Record<string, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' } };
const ORIGINAL: Record<string, string> = { MATCH: 'Khớp', MISMATCH: 'Không khớp', NO_ORIGINAL: 'Không có bản gốc' };

/**
 * SCR-T5-06 «Kiểm tra bộ chứng từ hợp đồng», and its two views on one step: A3 «Hồ sơ đính kèm nghiệm thu» (ACCEPTANCE)
 * and A4 «Hồ sơ quyết toán» (SETTLEMENT), each with the cards the Khối's screen shows.
 */
export function VoucherChecksScreen({ title, step }: { title: string; step?: Step }) {
  const project = useProject();
  const params = useSearchParams();
  const [tab, setTab] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const list = useList<Row, Page>('/api/document-checks', { id: 'code', dir: 'asc' }, { project: project.code ?? undefined, step, tab: tab || undefined, incomplete: incomplete ? 'true' : undefined });
  const settling = step === 'SETTLEMENT';
  const [open, setOpen] = useState<string | null>(params.get('phieu'));
  const st = list.data?.stats;
  const columns: Column<Row>[] = [
    { id: 'contract', header: 'Hợp đồng', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.contract.number ?? r.contract.name}</b><span className="text-xs text-muted">{r.contract.contractor}</span></span> },
    ...(step ? [] : [{ id: 'step', header: 'Bước', value: (r: Row) => r.stepLabel }]),
    ...(settling ? [
      { id: 'stage', header: 'Giai đoạn thực hiện', kind: 'status', cell: (r: Row) => <Badge tone="info">{r.stage.label}</Badge> },
      { id: 'settlement', header: 'Quyết toán hợp đồng', kind: 'status', cell: (r: Row) => (r.settlement ? <Badge tone={SETTLEMENT[r.settlement]!.tone}>{SETTLEMENT[r.settlement]!.label}</Badge> : <span className="text-xs text-muted">Chưa có bản ghi quyết toán</span>) },
    ] satisfies Column<Row>[] : []),
    { id: 'code', header: 'Phiếu', kind: 'code', value: (r) => r.code },
    { id: 'result', header: 'Kết quả', kind: 'status', cell: (r) => <Badge tone={RESULT_TONE[r.result] ?? 'neutral'}>{r.resultLabel}</Badge> },
    { id: 'percent', header: '% đủ', kind: 'number', value: (r) => `${r.percent}%` },
    { id: 'missing', header: 'Dòng bắt buộc còn thiếu', value: (r) => (r.missing.length ? r.missing.join(', ') : null) },
    { id: 'handling', header: 'Xử lý', kind: 'status', cell: (r) => <span className="flex gap-1"><Badge tone={HANDLING[r.handling].tone}>{HANDLING[r.handling].label}</Badge>{r.historical && <Badge tone="neutral">Lịch sử</Badge>}</span> },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở phiếu" icon={<FileSearch />} onClick={() => setOpen(r.id)} /> },
  ];
  return (
    <>
      <PageHeader title={title} />
      <ScreenTabs />
      {st && (
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {step === 'SETTLEMENT' ? (
            <>
              <StatCard label="Hợp đồng tới quyết toán" value={String(st.contracts)} icon={ClipboardCheck} tone="info" />
              <StatCard label="Đã có checklist" value={String(st.checks)} icon={CheckCheck} tone="success" />
              <StatCard label="Còn thiếu chứng từ" value={String(st.incomplete)} icon={FileWarning} tone={st.incomplete ? 'warning' : 'success'} />
              <StatCard label="Đã có bản ghi quyết toán" value={String(st.settlementRecords ?? 0)} icon={ClipboardCheck} tone="info" />
            </>
          ) : step === 'ACCEPTANCE' ? (
            <>
              <StatCard label="Kỳ nghiệm thu" value={String(st.checks)} icon={ClipboardCheck} tone="info" />
              <StatCard label="Đủ dòng bắt buộc" value={String(st.complete)} icon={CheckCheck} tone="success" />
              <StatCard label="Còn thiếu" value={String(st.incomplete)} icon={FileWarning} tone={st.incomplete ? 'warning' : 'success'} />
              <StatCard label="Dòng bắt buộc thiếu" value={String(st.missingRequired)} icon={FileWarning} tone={st.missingRequired ? 'warning' : 'success'} />
            </>
          ) : (
            <>
              <StatCard label="HĐ thiếu chứng từ" value={st.activeContracts ? `${Math.round((st.blockedContracts * 100) / st.activeContracts)}%` : '—'} hint={`${st.blockedContracts} / ${st.activeContracts} HĐ đang hiệu lực`} icon={FileWarning} tone={st.blockedContracts ? 'danger' : 'success'} />
              <StatCard label="Phiếu kiểm tra" value={String(st.checks)} icon={ClipboardCheck} tone="info" />
              <StatCard label="Phiếu đủ chứng từ" value={String(st.complete)} icon={CheckCheck} tone="success" />
              <StatCard label="Dòng bắt buộc thiếu" value={String(st.missingRequired)} icon={FileWarning} tone={st.missingRequired ? 'warning' : 'success'} />
            </>
          )}
        </div>
      )}
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: '', label: 'Tất cả', count: st?.checks }, ...(list.data?.tabs ?? []).map((t) => ({ value: t.value, label: t.label, count: t.count }))]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => setOpen(r.id)}
        search={{ ...list.search, placeholder: 'Tìm số hợp đồng, nhà thầu…' }}
        filters={step ? [{ id: 'contract', label: 'Hợp đồng', options: (list.data?.contracts ?? []).map((c) => ({ value: c.id, label: c.number ?? c.name })), ...list.filter('contract') }] : [{ id: 'step', label: 'Bước', options: Object.entries(STEP).map(([value, label]) => ({ value, label })), ...list.filter('step') }]}
        actions={step && <span className="flex items-center gap-3">
          <Checkbox checked={incomplete} onChange={setIncomplete}>{settling ? 'Chỉ hợp đồng còn thiếu' : 'Chỉ kỳ còn thiếu'}</Checkbox>
          <Button size="sm" disabled={!list.rows?.length} onClick={async () => downloadXlsx(settling ? 'ho-so-quyet-toan' : 'ho-so-nghiem-thu', ['Số HĐ', 'Nhà thầu', ...(settling ? ['Giai đoạn thực hiện', 'Quyết toán hợp đồng'] : []), 'Phiếu', 'Kết quả', '% đủ', 'Dòng bắt buộc còn thiếu', 'Xử lý'],
            (await list.all()).map((r) => [r.contract.number ?? r.contract.name, r.contract.contractor, ...(settling ? [r.stage.label, r.settlement ? SETTLEMENT[r.settlement]!.label : 'Chưa có bản ghi quyết toán'] : []), r.code, r.resultLabel, r.percent, r.missing.join(', '), HANDLING[r.handling].label]))}><Download />Xuất Excel</Button>
        </span>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có phiếu kiểm tra chứng từ" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CheckSheet id={open} onChanged={list.reload} />}
      </Sheet>
    </>
  );
}

/** The checks of one contract, for its page. */
export function ContractChecks({ project, contractId }: { project: string; contractId: string }) {
  const { data, reload } = useData<Page>(`/api/document-checks?project=${project}&contract=${contractId}&size=100`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {/* short list: one check per step and record of one contract */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={data?.items} loading={!data} rowKey={(r) => r.id} onRowClick={(r) => setOpen(r.id)} emptyText="Chưa có phiếu kiểm tra chứng từ"
        columns={[
          { id: 'step', header: 'Bước', value: (r) => r.stepLabel },
          { id: 'code', header: 'Phiếu', kind: 'code', value: (r) => r.code },
          { id: 'result', header: 'Kết quả', kind: 'status', cell: (r) => <Badge tone={RESULT_TONE[r.result] ?? 'neutral'}>{r.resultLabel}</Badge> },
          { id: 'percent', header: '% đủ', kind: 'number', value: (r) => `${r.percent}%` },
          { id: 'handling', header: 'Xử lý', kind: 'status', cell: (r) => <Badge tone={HANDLING[r.handling].tone}>{HANDLING[r.handling].label}</Badge> },
          { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở phiếu" icon={<FileSearch />} onClick={() => setOpen(r.id)} /> },
        ]} />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CheckSheet id={open} onChanged={reload} />}
      </Sheet>
    </>
  );
}

type Act = { kind: 'attach' | 'confirm' | 'original'; line: Line };

export function CheckSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: d, reload } = useData<Detail>(`/api/document-checks/${id}`);
  const [act, setAct] = useState<Act | null>(null);
  const done = () => { setAct(null); reload(); onChanged(); };
  const detach = (l: Line) => api(`/api/document-checks/lines/${l.id}/detach`, { method: 'POST', body: {} }).then(() => { toast.success('Đã bỏ gắn'); done(); }, (e: Error) => toast.error(e.message));
  const columns: Column<Line>[] = [
    { id: 'voucher', header: 'Chứng từ', cell: (l) => <span className="flex flex-col"><span>{l.voucherName}</span>{l.condition && <span className="text-xs text-muted">{l.condition}</span>}</span> },
    { id: 'level', header: 'Mức', kind: 'status', cell: (l) => <Badge tone={l.level === 'REQUIRED' ? 'info' : 'neutral'}>{l.level === 'REQUIRED' ? 'Bắt buộc' : 'Có điều kiện'}</Badge> },
    { id: 'answer', header: 'Văn bản đáp ứng', cell: (l) => (l.file || l.documentRef ? <span className="flex flex-col">{l.file ? <a className="text-primary hover:underline" href={`/api/files/${l.file.id}/download`}>{l.file.name}</a> : l.documentRef}<span className="text-xs text-muted">{[vnDate(l.documentOn), l.attachedBy].filter((x) => x && x !== '—').join(' · ')}</span></span> : null) },
    { id: 'applies', header: 'Điều kiện', value: (l) => (l.level === 'REQUIRED' ? null : l.applicability ? `${l.applicability === 'APPLIES' ? 'Áp dụng' : 'Không áp dụng'} · ${l.confirmedBy ?? ''}` : 'Chờ xác nhận') },
    { id: 'original', header: 'Đối chiếu bản gốc', value: (l) => (l.originalCheck ? `${ORIGINAL[l.originalCheck]} · ${l.originalBy ?? ''}` : null) },
    { id: 'result', header: 'Kết quả', kind: 'status', cell: (l) => <span className="flex flex-wrap gap-1"><Badge tone={RESULT_TONE[l.result] ?? 'neutral'}>{l.resultLabel}</Badge>{l.late && <Badge tone="info">Lập bổ sung</Badge>}</span> },
    {
      id: 'actions', header: '', kind: 'actions', cell: (l) => (
        <span className="flex justify-end">
          {l.can.attach && <RowAction label="Gắn chứng từ" icon={<Link2 />} onClick={() => setAct({ kind: 'attach', line: l })} />}
          {l.can.detach && <RowAction label="Bỏ gắn" icon={<Link2Off />} onClick={() => detach(l)} />}
          {l.can.confirm && <RowAction label="Xác nhận điều kiện" icon={<ShieldQuestion />} onClick={() => setAct({ kind: 'confirm', line: l })} />}
          {l.can.original && <RowAction label="Đối chiếu bản gốc" icon={<FileSearch />} onClick={() => setAct({ kind: 'original', line: l })} />}
        </span>
      ),
    },
  ];
  return (
    <SheetContent title={d ? `${d.stepLabel} · ${d.contract.number ?? d.contract.name}` : 'Phiếu kiểm tra'} description={d ? `${d.code} · ${d.contract.contractor}` : undefined} size="xl">
      {!d ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Badge tone={RESULT_TONE[d.result] ?? 'neutral'}>{d.resultLabel}</Badge>
            <Badge tone={HANDLING[d.handling].tone}>{HANDLING[d.handling].label}</Badge>
            {d.historical && <Badge tone="neutral">Lịch sử</Badge>}
            <Badge tone="info">{d.percent}% đủ</Badge>
          </div>
          {/* short list: the papers one step asks for, at most ten */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={d.lines} rowKey={(l) => l.id} />
          <Dialog open={!!act} onOpenChange={(v) => !v && setAct(null)}>
            {act?.kind === 'attach' && <AttachForm line={act.line} contractId={d.contract.id} onDone={done} />}
            {act?.kind === 'confirm' && <ConfirmForm line={act.line} onDone={done} />}
            {act?.kind === 'original' && <OriginalForm line={act.line} onDone={done} />}
          </Dialog>
        </div>
      )}
    </SheetContent>
  );
}

function AttachForm({ line, contractId, onDone }: { line: Line; contractId: string; onDone: () => void }) {
  const { data: files } = useData<{ items: { id: string; name: string }[] }>(`/api/files?ownerType=contract&ownerId=${contractId}&size=100`);
  const [f, setF] = useState({ fileId: '', documentRef: '', documentOn: '' });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void api(`/api/document-checks/lines/${line.id}/attach`, { method: 'POST', body: { fileId: f.fileId || undefined, documentRef: f.documentRef || undefined, documentOn: f.documentOn || undefined } })
      .then(() => { toast.success('Đã gắn chứng từ'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Gắn chứng từ: ${line.voucherName}`} footer={<Button variant="primary" loading={busy} disabled={!f.fileId && !f.documentRef} onClick={save}>Gắn</Button>}>
      <Field label="Tệp trong thẻ Văn bản của hợp đồng" htmlFor="afile"><Select id="afile" value={f.fileId || undefined} options={(files?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => setF((x) => ({ ...x, fileId: v }))} placeholder="Chọn tệp" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Hoặc số văn bản" htmlFor="aref"><Input id="aref" value={f.documentRef} onChange={(e) => setF((x) => ({ ...x, documentRef: e.target.value }))} /></Field>
        <Field label="Ngày văn bản" htmlFor="aon"><DatePicker id="aon" value={f.documentOn} onChange={(v) => setF((x) => ({ ...x, documentOn: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

function ConfirmForm({ line, onDone }: { line: Line; onDone: () => void }) {
  const [f, setF] = useState({ applies: line.applicability ?? 'APPLIES', reason: line.applicabilityReason });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void api(`/api/document-checks/lines/${line.id}/confirm`, { method: 'POST', body: { applies: f.applies === 'APPLIES', reason: f.reason } })
      .then(() => { toast.success('Đã xác nhận điều kiện'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Xác nhận điều kiện: ${line.voucherName}`} description={line.condition} footer={<Button variant="primary" loading={busy} disabled={f.reason.trim().length < 5} onClick={save}>Xác nhận</Button>}>
      <Field label="Điều kiện" htmlFor="capp"><Select id="capp" value={f.applies} options={[{ value: 'APPLIES', label: 'Áp dụng cho hợp đồng này' }, { value: 'NOT_APPLICABLE', label: 'Không áp dụng' }]} onChange={(v) => setF((x) => ({ ...x, applies: v as 'APPLIES' }))} /></Field>
      <Field label="Lý do" htmlFor="creason"><Textarea id="creason" rows={2} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
    </DialogContent>
  );
}

function OriginalForm({ line, onDone }: { line: Line; onDone: () => void }) {
  const [f, setF] = useState({ result: line.originalCheck ?? 'MATCH', note: line.originalNote });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void api(`/api/document-checks/lines/${line.id}/original`, { method: 'POST', body: f })
      .then(() => { toast.success('Đã ghi đối chiếu bản gốc'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Đối chiếu bản gốc: ${line.voucherName}`} footer={<Button variant="primary" loading={busy} onClick={save}>Lưu</Button>}>
      <Field label="Kết quả" htmlFor="oresult"><Select id="oresult" value={f.result} options={Object.entries(ORIGINAL).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, result: v as 'MATCH' }))} /></Field>
      <Field label="Ghi chú" htmlFor="onote"><Textarea id="onote" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
    </DialogContent>
  );
}
