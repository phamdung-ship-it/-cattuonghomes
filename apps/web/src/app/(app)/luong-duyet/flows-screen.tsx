'use client';

import { api, Badge, Button, DataTable, Field, Input, MultiSelect, PageHeader, QuantityInput, RecordSheet, RowAction, Select, Sheet, Textarea, useData, useList, type Column, type Option, type Page } from '@home/ui';
import { GitBranch, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { MODULES } from '@/lib/milestones';
import { vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Step { no?: number; name: string; roles: string[]; deadline: number | null; unit: string | null }
interface Flow {
  code: string; name: string; module: string; entity: string; hasMoney: boolean; legalEffect: boolean; entryRoles: string[]; steps: Step[]; approverRole: string | null;
  deadline: number | null; deadlineUnit: string | null; escalation: string; thresholdParams: string[]; version: number; validFrom: string | null; inUse: boolean; ruleCode: string | null; requestId: string | null;
}
interface Seats { titles: Record<string, string>; roles: Record<string, string> }
interface List extends Page<Flow> { modules: { value: string; count: number }[]; seats: Seats; canPropose: boolean }
interface Detail extends Flow {
  requiredLink: string; valueAttribute: string; history: { version: number; at: string; reason: string }[]; proposal: unknown; running: number;
  rule: { code: string; name: string; tiers: { maxAmount: string | null; maxPercent: string | null; either: boolean; steps: string[] }[] } | null; request: { id: string; status: string } | null; seats: Seats;
}

const UNIT: Record<string, string> = { NGAY_LAM_VIEC: 'ngày làm việc', NGAY_LICH: 'ngày lịch' };
const YES_NO = [{ value: 'true', label: 'Có' }, { value: 'false', label: 'Không' }];
const seatText = (s: Seats | undefined, codes: string[]) => codes.map((c) => s?.titles[c] ?? (c === 'THEO_THAM_QUYEN' ? 'Theo thẩm quyền' : c)).join(', ');
const escalationText = (s: Seats | undefined, e: string) => e.split('>').filter(Boolean).map((r) => s?.titles[s.roles[r] ?? ''] ?? r).join(' → ');
const deadline = (n: number | null, u: string | null) => (n ? `${n} ${UNIT[u ?? ''] ?? 'ngày'}` : null);

/** SCR-CM-18 «Luồng duyệt và cấu hình»: the Khối's flow per record type, and the line of our matrix that runs it. */
export function FlowsScreen() {
  const list = useList<Flow, List>('/api/record-flows', { id: 'code', dir: 'asc' });
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(params.get('ma'));
  const s = list.data?.seats;
  const columns: Column<Flow>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (f) => f.code },
    { id: 'name', header: 'Tên · nhóm chức năng', cell: (f) => <span className="flex flex-col"><span>{f.name}</span><span className="text-xs text-muted">{MODULES[f.module] ?? f.module}</span></span> },
    { id: 'entry', header: 'Nhập', value: (f) => seatText(s, f.entryRoles) || null },
    { id: 'steps', header: 'Kiểm tra', value: (f) => f.steps.map((x) => `${x.name}: ${seatText(s, x.roles)}`).join(' · ') || null },
    { id: 'approver', header: 'Duyệt', value: (f) => (f.approverRole ? seatText(s, [f.approverRole]) : null) },
    { id: 'deadline', header: 'Hạn mỗi bước', value: (f) => deadline(f.steps[0]?.deadline ?? f.deadline, f.steps[0]?.unit ?? f.deadlineUnit) },
    { id: 'escalation', header: 'Chuyển cấp', value: (f) => escalationText(s, f.escalation) || null },
    { id: 'legal', header: 'Pháp lý', kind: 'status', cell: (f) => (f.legalEffect ? <Badge tone="violet">Có hiệu lực pháp lý</Badge> : null) },
    { id: 'rule', header: 'Ma trận phê duyệt', cell: (f) => (f.ruleCode ? <Link href={`/ma-tran-duyet?q=${f.ruleCode}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{f.ruleCode}</Link> : <span className="text-xs text-muted">Chưa gắn</span>) },
    { id: 'state', header: 'Đang dùng', kind: 'status', cell: (f) => <Badge tone={f.inUse ? 'success' : 'neutral'}>{f.inUse ? `Đang dùng · v${f.version}` : 'Không dùng'}</Badge> },
    { id: 'valid', header: 'Hiệu lực', kind: 'date', value: (f) => (f.validFrom ? `từ ${vnDate(f.validFrom.slice(0, 10))}` : null) },
    { id: 'request', header: 'Đề nghị', kind: 'status', cell: (f) => (f.requestId ? <Badge tone="warning">Có đề nghị thay đổi</Badge> : null) },
    { id: 'act', header: '', kind: 'actions', cell: (f) => <RowAction label="Xem luồng" icon={<GitBranch />} onClick={() => setOpen(f.code)} /> },
  ];
  return (
    <>
      <PageHeader title="Luồng duyệt và cấu hình" />
      <ScreenTabs />
      <DataTable
        columns={columns} rows={list.rows} rowKey={(f) => f.code} loading={list.loading} onRowClick={(f) => setOpen(f.code)}
        search={{ ...list.search, placeholder: 'Tìm mã, loại hồ sơ…' }}
        filters={[
          { id: 'module', label: 'Phân hệ', options: (list.data?.modules ?? []).map((m) => ({ value: m.value, label: `${MODULES[m.value] ?? m.value} (${m.count})` })), ...list.filter('module') },
          { id: 'money', label: 'Có giá trị tiền', options: YES_NO, ...list.filter('money') },
          { id: 'legal', label: 'Hiệu lực pháp lý', options: YES_NO, ...list.filter('legal') },
          { id: 'mapped', label: 'Gắn ma trận duyệt', options: YES_NO, ...list.filter('mapped') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có luồng duyệt"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <FlowSheet code={open} canPropose={!!list.data?.canPropose} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function FlowSheet({ code, canPropose, onDone }: { code: string; canPropose: boolean; onDone: () => void }) {
  const { data: f } = useData<Detail>(`/api/record-flows/${code}`);
  const [editing, setEditing] = useState(false);
  if (!f) return <RecordSheet title={code} readOnly onDone={onDone}><p className="text-sm text-muted">Đang tải…</p></RecordSheet>;
  if (editing) return <ProposalForm f={f} onDone={onDone} />;
  const pending = f.request?.status === 'PENDING';
  return (
    <RecordSheet title={`${f.code} · ${f.name}`} description={`Phiên bản ${f.version}${f.validFrom ? ` · hiệu lực từ ${vnDate(f.validFrom)}` : ''}`} readOnly={!canPropose || pending} onDone={onDone}
      actions={canPropose && !pending && <Button size="sm" onClick={() => setEditing(true)}><Pencil />Đề nghị thay đổi</Button>}>
      <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted">Nhập</dt><dd>{seatText(f.seats, f.entryRoles) || '—'}</dd>
        {f.steps.map((x, i) => <Fragment key={i}><dt className="text-muted">Bước {i + 1}: {x.name}</dt><dd>{seatText(f.seats, x.roles)}{deadline(x.deadline, x.unit) ? ` · hạn ${deadline(x.deadline, x.unit)}` : ''}</dd></Fragment>)}
        <dt className="text-muted">Duyệt</dt><dd>{f.approverRole ? seatText(f.seats, [f.approverRole]) : '—'}{deadline(f.deadline, f.deadlineUnit) ? ` · hạn ${deadline(f.deadline, f.deadlineUnit)}` : ''}</dd>
        <dt className="text-muted">Chuyển cấp</dt><dd>{escalationText(f.seats, f.escalation) || '—'}</dd>
        {f.thresholdParams.length > 0 && <><dt className="text-muted">Tham số ngưỡng</dt><dd>{f.thresholdParams.join(', ')}</dd></>}
        {f.requiredLink && <><dt className="text-muted">Liên kết bắt buộc</dt><dd>{f.requiredLink}</dd></>}
      </dl>
      {f.rule ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <p className="font-medium text-navy">Ma trận phê duyệt: <Link href={`/ma-tran-duyet?q=${f.rule.code}`} className="text-primary hover:underline">{f.rule.code} · {f.rule.name}</Link></p>
          <ul className="mt-1 list-disc pl-5 text-text-2">{f.rule.tiers.map((t, i) => <li key={i}>{t.maxAmount ? `≤ ${Number(t.maxAmount).toLocaleString('vi-VN')} đ` : 'Mọi giá trị'}{t.maxPercent ? ` ${t.either ? 'hoặc' : 'và'} ≤ ${t.maxPercent}%` : ''}: {t.steps.map((x) => (x.startsWith('CHECK:') ? `kiểm soát ${f.seats.titles[x.slice(6)] ?? x.slice(6)}` : f.seats.titles[x] ?? x)).join(' → ')}</li>)}</ul>
          {f.running > 0 && <p className="mt-1 text-xs text-muted">{f.running} hồ sơ đang chạy theo phiên bản hiện hành</p>}
        </div>
      ) : <p className="text-sm text-muted">Chưa gắn dòng nào của ma trận phê duyệt.</p>}
      {pending && <p className="text-sm"><Link href={`/phe-duyet/${f.request!.id}`} className="text-primary hover:underline">Đề nghị thay đổi đang chờ duyệt</Link></p>}
      {f.history.length > 0 && <div className="text-sm"><p className="font-medium text-navy">Lịch sử phiên bản</p><ul className="list-disc pl-5 text-text-2">{f.history.map((h) => <li key={h.version}>Phiên bản {h.version} · thay ngày {new Date(h.at).toLocaleDateString('vi-VN')}{h.reason ? `: ${h.reason}` : ''}</li>)}</ul></div>}
    </RecordSheet>
  );
}

function ProposalForm({ f, onDone }: { f: Detail; onDone: () => void }) {
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => setSeats(Object.entries(f.seats.titles).map(([value, label]) => ({ value, label }))), [f.seats]);
  const [entryRoles, setEntry] = useState(f.entryRoles);
  const [steps, setSteps] = useState<Step[]>(f.steps.map((s) => ({ name: s.name, roles: s.roles, deadline: s.deadline, unit: s.unit })));
  const [approverRole, setApprover] = useState(f.approverRole ?? '');
  const [escalation, setEscalation] = useState(f.escalation);
  const [reason, setReason] = useState('');
  const setStep = (i: number, patch: Partial<Step>) => setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const units = Object.entries(UNIT).map(([value, label]) => ({ value, label }));
  return (
    <RecordSheet title={`Đề nghị thay đổi ${f.code}`} description={f.name} canSave={reason.trim().length >= 5 && steps.every((s) => s.roles.length && s.name.trim())}
      onSave={() => api(`/api/record-flows/${f.code}/proposals`, { method: 'POST', body: { entryRoles, steps, approverRole: approverRole || null, deadline: f.deadline, deadlineUnit: f.deadlineUnit, escalation, reason } })} saved="Đã gửi đề nghị" onDone={onDone}>
      <Field label="Vị trí được nhập" htmlFor="f-entry"><MultiSelect id="f-entry" value={entryRoles} options={seats} onChange={setEntry} /></Field>
      {steps.map((s, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-md border border-border p-3">
          <div className="flex items-end gap-2">
            <Field label={`Bước ${i + 1}`} htmlFor={`f-s${i}`}><Input id={`f-s${i}`} value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} /></Field>
            <Button size="sm" variant="ghost" aria-label="Bỏ bước" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
          <Field label="Vị trí kiểm tra" htmlFor={`f-r${i}`}><MultiSelect id={`f-r${i}`} value={s.roles} options={seats} onChange={(v) => setStep(i, { roles: v })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Hạn" htmlFor={`f-d${i}`}><QuantityInput id={`f-d${i}`} value={s.deadline === null ? '' : String(s.deadline)} onChange={(v) => setStep(i, { deadline: v ? Number(v) : null })} /></Field>
            <Field label="Đơn vị" htmlFor={`f-u${i}`}><Select id={`f-u${i}`} value={s.unit ?? 'NGAY_LAM_VIEC'} options={units} onChange={(v) => setStep(i, { unit: v })} /></Field>
          </div>
        </div>
      ))}
      {steps.length < 6 && <Button size="sm" className="self-start" onClick={() => setSteps((all) => [...all, { name: 'Kiểm tra', roles: [], deadline: 3, unit: 'NGAY_LAM_VIEC' }])}><Plus />Thêm bước</Button>}
      <Field label="Vị trí duyệt" htmlFor="f-app"><Select id="f-app" value={approverRole} options={seats} onChange={setApprover} /></Field>
      <Field label="Thứ tự chuyển cấp" htmlFor="f-esc"><Select id="f-esc" value={escalation} options={[{ value: '', label: 'Không chuyển cấp' }, { value: 'GDDA>LD', label: escalationText(f.seats, 'GDDA>LD') }, { value: 'LD', label: escalationText(f.seats, 'LD') }, { value: 'GDDA', label: escalationText(f.seats, 'GDDA') }]} onChange={setEscalation} /></Field>
      <Field label="Lý do" htmlFor="f-why"><Textarea id="f-why" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </RecordSheet>
  );
}
