'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, RowAction, RowActions, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, SuggestInput, Tabs, Textarea, api, confirm, useData, ExcelImportSheet, toast, type Option, type Tone } from '@home/ui';
import { AlarmClock, BadgeCheck, CalendarPlus, CirclePause, FilePlus2, FileUp, ListChecks, Pencil, Play, Plus, ShieldAlert, Square, Trash2, X } from 'lucide-react';
import { Attachments } from '@/components/attachments';
import { DutyUpdates } from './registers';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Line, run } from '@/lib/legal-office';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

type Lists = {
  kinds: Record<string, string>; recurrence: Record<string, string>; basisKinds: Record<string, string>; areas: Record<string, string>; severity: Record<string, string>; evidenceKinds: Record<string, string>; channels: Record<string, string>;
  eventKinds: Record<string, string>; objectKinds: Record<string, string>; activationOps: Record<string, string>; units: Option[]; positions: (Option & { unit: string })[];
};
interface BasisRef { lawId: string; provisionId: string | null; label?: string; title?: string }
interface Duty {
  id: string; code: string | null; title: string; kind: string; authority: string; basis: string; basisKind: string; basisLabel: string; area: string; areaLabel: string; severity: string; severityLabel: string;
  recurrence: string; recurrenceLabel: string; dueOn: string; ownerSeat: string; owner: string; entityCode: string | null; entity: string | null; recordId: string | null; state: string; checklistCount: number;
  description: string; internalLeadDays: number; remindBefore: number[]; maxReminders: number; receiver: string; channel: string; formName: string; receiptRequired: boolean; schedules: Sched[];
  eventOnly: boolean; objectKind: string | null; triggerEvents: string[]; entityCodes: string[]; objectIds: string[]; activation: Cond[]; basisRefs: BasisRef[]; escalationSeat: string | null; reminderSubject: string; reminderBody: string;
}
interface Sched { code?: string; cycle: string; fixedDate?: string | null; dueDay?: number | null; monthsAfter?: number | null; daysAfter?: number | null; from?: string | null; to?: string | null; remindBefore?: number[]; internalLeadDays?: number; formName?: string; cycleLabel?: string; rule?: string }
interface Item { id?: string; name: string; evidenceKind: string; required: boolean; checkRule: string; evidenceLabel?: string }
interface PeriodRow { id: string; periodKey: string; periodLabel: string; dueOn: string; internalDueOn: string | null; receipt: { label: string; tone: Tone }; verdict: { label: string; tone: Tone }; reviewedBy: string | null; reviewedAt: string | null }
interface Cond { field: string; op: string; value?: string }
interface Detail extends Duty { escalation: string | null; triggerLabels: string[]; objectKindLabel: string | null; objectNames: string[]; activationLabels: string[]; inherited: { months?: Record<string, string> }; approvedBy: string | null; approvedAt: string | null; channelLabel: string; checklist: Item[]; periods: PeriodRow[]; versionNo: number; pending: unknown; history: { versionNo: number; at: string }[]; can: { edit: boolean; approve: boolean; generate: boolean; state: boolean; approveVersion: boolean; discardVersion: boolean } }

const SEVERITY_TONE: Record<string, Tone> = { LOW: 'neutral', MEDIUM: 'info', HIGH: 'warning', CRITICAL: 'danger' };
const STATE: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Đề xuất — chưa kích hoạt', tone: 'warning' }, paused: { label: 'Tạm dừng', tone: 'neutral' }, closed: { label: 'Kết thúc', tone: 'neutral' },
  expired: { label: 'Hiệu lực · quá hạn', tone: 'danger' }, soon: { label: 'Hiệu lực · sắp đến hạn', tone: 'warning' }, ok: { label: 'Hiệu lực', tone: 'success' }, none: { label: 'Hiệu lực', tone: 'success' },
};
const opts = (m: Record<string, string>): Option[] => Object.entries(m).map(([value, label]) => ({ value, label }));
const in30 = (d: string) => Date.parse(d) - Date.now() < 30 * 864e5;

/** CTG One SCR-P05-01 «Nghĩa vụ tuân thủ»: two tabs, Đang áp dụng | Đề xuất / chờ duyệt; a proposed duty opens no period. */
export function Duties({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useData<Lists & { items: Duty[]; canApprove: boolean }>('/api/legal/duties');
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<'active' | 'proposed' | 'updates'>('active');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<Duty | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const active = data.items.filter((d) => d.state !== 'pending');
  const proposed = data.items.filter((d) => d.state === 'pending');
  const openId = params.get('duty');
  const show = (d: Duty) => router.replace(`/ho-so-phap-ly?duty=${d.id}`);
  const approveMany = async () => {
    const ids = picked.size ? [...picked] : undefined;
    if (!(await confirm(ids ? `Duyệt & kích hoạt ${ids.length} nghĩa vụ đã chọn? Các kỳ được sinh ngay.` : `Duyệt & kích hoạt tất cả ${proposed.length} nghĩa vụ đang chờ? Các kỳ được sinh ngay.`, { confirmLabel: 'Duyệt & kích hoạt' }))) return;
    if (await run(() => api('/api/legal/duty-approvals', { method: 'POST', body: { ids } }), 'Đã duyệt & kích hoạt, đã sinh kỳ')) { setPicked(new Set()); reload(); }
  };
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Đang áp dụng" value={String(active.filter((d) => d.state !== 'closed').length)} icon={ListChecks} tone="success" onClick={() => setTab('active')} active={tab === 'active'} />
        <StatCard label="Đề xuất / chờ duyệt — chưa kích hoạt" value={String(proposed.length)} icon={AlarmClock} tone="warning" onClick={() => setTab('proposed')} active={tab === 'proposed'} />
        <StatCard label="Mức cao / nghiêm trọng (đang áp dụng)" value={String(active.filter((d) => d.state !== 'closed' && ['HIGH', 'CRITICAL'].includes(d.severity)).length)} icon={ShieldAlert} tone="danger" />
        <StatCard label="Có kỳ tới hạn trong 30 ngày" value={String(active.filter((d) => !['closed', 'paused'].includes(d.state) && in30(d.dueOn)).length)} icon={CalendarPlus} tone="info" />
      </div>
      {canEdit && <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'active', label: 'Đang áp dụng', count: active.length }, { value: 'proposed', label: 'Đề xuất / chờ duyệt', count: proposed.length },
        { value: 'updates', label: 'Cập nhật theo pháp luật' },
      ]} />}
      {tab === 'updates' && <DutyUpdates onOpen={(d) => router.replace(`/ho-so-phap-ly?duty=${d.id}`)} />}
      {tab === 'proposed' && <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">Nghĩa vụ chưa được Trưởng phòng duyệt kích hoạt: chưa sinh kỳ, không gửi yêu cầu, không nhắc hạn.</p>}
      {(tab === 'active' || tab === 'proposed') && <DataTable
        actions={canEdit ? <div className="flex gap-2">
          {tab === 'proposed' && data.canApprove && proposed.length > 0 && <Button size="sm" variant="primary" onClick={approveMany}><BadgeCheck />{picked.size ? `Duyệt & kích hoạt ${picked.size} nghĩa vụ` : `Duyệt & kích hoạt tất cả (${proposed.length})`}</Button>}
          <Button size="sm" onClick={() => setImporting(true)}><FileUp />Nhập Excel</Button><Button size="sm" variant={tab === 'proposed' && data.canApprove ? 'secondary' : 'primary'} onClick={() => setEditing('new')}><Plus />Thêm nghĩa vụ</Button></div> : undefined}
        selection={tab === 'proposed' && data.canApprove ? { selected: picked, onChange: setPicked } : undefined}
        columns={[
          { id: 'code', header: 'Mã', kind: 'code', value: (d) => d.code ?? '' },
          { id: 'title', header: 'Tên nghĩa vụ', cell: (d) => <div className="font-medium text-navy">{d.title}</div>, value: (d) => d.title },
          { id: 'basis', header: 'Căn cứ', cell: (d) => <div><div>{d.basisLabel}</div>{d.basisRefs.length > 0 && <div className="text-xs text-muted">{d.basisRefs.map((r) => r.label).join('; ')}</div>}</div>, value: (d) => d.basisLabel },
          { id: 'entity', header: 'Pháp nhân', value: (d) => d.entityCode ?? 'Toàn Khối' },
          { id: 'cycle', header: 'Chu kỳ', value: (d) => d.recurrenceLabel },
          { id: 'due', header: 'Hạn kỳ tới', cell: (d) => <span className={d.state === 'expired' ? 'font-medium text-danger' : d.state === 'soon' ? 'font-medium text-warning' : ''}>{d.state === 'closed' ? '' : d.eventOnly ? 'Theo sự kiện' : vnDate(d.dueOn)}</span>, value: (d) => d.dueOn },
          { id: 'owner', header: 'Đầu mối', value: (d) => d.owner },
          { id: 'sev', header: 'Mức quan trọng', cell: (d) => <Badge tone={SEVERITY_TONE[d.severity]}>{d.severityLabel}</Badge>, value: (d) => d.severityLabel },
          { id: 'st', header: 'Trạng thái', kind: 'status', cell: (d) => <Badge tone={STATE[d.state]?.tone}>{STATE[d.state]?.label}</Badge>, value: (d) => STATE[d.state]?.label ?? '' },
          { id: 'act', header: '', kind: 'actions', cell: (d) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              {d.state === 'pending' && data.canApprove && <RowAction label="Duyệt & kích hoạt" icon={<BadgeCheck />} onClick={async () => { if (await run(() => api(`/api/legal/duties/${d.id}/approve`, { method: 'POST' }), 'Đã duyệt & kích hoạt, đã sinh kỳ')) reload(); }} />}
              {canEdit && <RowActions onEdit={() => setEditing(d)} onDelete={() => api(`/api/legal/duties/${d.id}`, { method: 'DELETE' })} deleteQuestion="Xoá nghĩa vụ này?" onDeleted={reload} />}
            </span>
          ) },
        ]}
        rows={tab === 'active' ? active : proposed} paging="local" rowKey={(d) => d.id} onRowClick={show} emptyText="Chưa có nghĩa vụ nào" />}
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title="Nhập thư viện tuân thủ từ Excel" description="Sheet Theo dõi tuân thủ: mỗi dòng thành một nghĩa vụ đề xuất, chờ Trưởng phòng duyệt. Cột nhận theo tên tiêu đề." base="/api/legal/compliance-import" onDone={() => { setImporting(false); reload(); }} />}
      </Sheet>
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.replace('/ho-so-phap-ly')}>
        {openId && <DutySheet id={openId} onEdit={(d) => setEditing(d)} onChanged={reload} />}
      </Sheet>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <DutyForm duty={editing === 'new' ? null : editing} lists={data} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

/** SCR-P05-02: tabs Nội dung | Lịch & phạm vi | Checklist hồ sơ | Các kỳ, and the head's buttons. */
function DutySheet({ id, onEdit, onChanged }: { id: string; onEdit: (d: Duty) => void; onChanged: () => void }) {
  const router = useRouter();
  const { data: d, reload } = useData<Detail>(`/api/legal/duties/${id}`);
  const [tab, setTab] = useState<'info' | 'schedule' | 'checklist' | 'forms' | 'periods'>('info');
  if (!d) return <SheetContent title="Nghĩa vụ"><Skeleton className="h-64" /></SheetContent>;
  const act = async (path: string, ok: string, body?: object) => { if (await run(() => api(`/api/legal/duties/${id}/${path}`, { method: 'POST', body }), ok)) { reload(); onChanged(); } };
  const setState = async (state: string, q: string) => { if (await confirm(q, { confirmLabel: 'Đồng ý' })) await act('state', 'Đã đổi trạng thái nghĩa vụ', { state }); };
  return (
    <SheetContent title={d.title} description={[d.code, d.basisLabel, d.areaLabel].filter(Boolean).join(' · ')} size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        {d.can.edit && <Button onClick={() => onEdit(d)}><Pencil />Sửa</Button>}
        {d.can.generate && <Button onClick={() => act('generate', 'Đã sinh thêm kỳ (nếu có)')}><CalendarPlus />Sinh thêm kỳ</Button>}
        {d.can.state && d.state === 'ACTIVE' && <Button onClick={() => setState('PAUSED', 'Tạm dừng nghĩa vụ? Các kỳ đã sinh giữ nguyên lịch sử.')}><CirclePause />Tạm dừng</Button>}
        {d.can.state && d.state === 'PAUSED' && <Button onClick={() => setState('ACTIVE', 'Áp dụng lại nghĩa vụ?')}><Play />Áp dụng lại</Button>}
        {d.can.state && (d.state === 'ACTIVE' || d.state === 'PAUSED') && <Button variant="danger" onClick={() => setState('ENDED', 'Kết thúc nghĩa vụ? Các kỳ đã sinh giữ nguyên lịch sử.')}><Square />Kết thúc</Button>}
        {d.can.approve && <Button variant="primary" onClick={() => act('approve', 'Đã duyệt & kích hoạt, đã sinh kỳ')}><BadgeCheck />Duyệt & kích hoạt</Button>}
        {d.can.discardVersion && <Button onClick={() => act('version/discard', 'Đã bỏ phiên bản đang soạn')}><X />Bỏ phiên bản mới</Button>}
        {d.can.approveVersion && <Button variant="primary" onClick={() => act('version/approve', `Đã duyệt phiên bản ${d.versionNo + 1}`)}><BadgeCheck />Duyệt phiên bản mới</Button>}
      </div>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Badge tone={{ PROPOSED: 'warning', ACTIVE: 'success', PAUSED: 'neutral', ENDED: 'neutral' }[d.state] as Tone}>{{ PROPOSED: 'Đề xuất — chưa kích hoạt', ACTIVE: 'Hiệu lực', PAUSED: 'Tạm dừng', ENDED: 'Kết thúc' }[d.state]}</Badge>
        <Badge tone={SEVERITY_TONE[d.severity]}>{d.severityLabel}</Badge>
      </div>
      {!!d.pending && <p className="mb-3 rounded-lg bg-info-soft px-3 py-2 text-sm text-info">Đang soạn phiên bản {d.versionNo + 1} — phiên bản {d.versionNo} vẫn áp dụng tới khi Trưởng phòng duyệt phiên bản mới.</p>}
      {d.history.length > 0 && <p className="mb-3 text-xs text-muted">Phiên bản {d.versionNo}; các bản trước: {d.history.map((h) => `phiên bản ${h.versionNo} (đến ${new Date(h.at).toLocaleDateString('vi-VN')})`).join(', ')}.</p>}
      {d.state === 'PROPOSED' && <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">Chưa kích hoạt: chưa có lịch kỳ, không gửi yêu cầu bằng chứng.</p>}
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'info', label: 'Nội dung' }, { value: 'schedule', label: 'Lịch & phạm vi', count: d.schedules.length || undefined },
        { value: 'checklist', label: 'Checklist hồ sơ', count: d.checklist.length }, ...(d.can.edit ? [{ value: 'forms' as const, label: 'Biểu mẫu' }] : []), { value: 'periods', label: 'Các kỳ', count: d.periods.length },
      ]} />
      {tab === 'info' && (
        <Card><CardContent>
          <Line label="Mã">{d.code}</Line>
          <Line label="Loại căn cứ">{d.basisLabel}</Line>
          <Line label="Lĩnh vực">{d.areaLabel}</Line>
          <Line label="Pháp nhân">{d.entityCodes.length ? d.entityCodes.join(', ') : d.entityCode ?? 'Toàn Khối'}</Line>
          <Line label="Đầu mối">{d.owner}</Line>
          <Line label="Leo thang khi hết lượt nhắc / quá hạn">{`${d.escalation ?? 'Quản lý trực tiếp của đầu mối'}, Trưởng phòng`}</Line>
          <Line label="Mẫu thư nhắc">{d.reminderSubject ? `Riêng: ${d.reminderSubject}` : 'Mẫu chung ở Thông số Pháp chế'}</Line>
          <Line label="Chu kỳ">{d.recurrenceLabel}</Line>
          <Line label="Hạn kỳ tới (pháp định)">{vnDate(d.dueOn)}</Line>
          <Line label="Hạn nội bộ">{`Trước hạn pháp định ${d.internalLeadDays} ngày`}</Line>
          <Line label="Lịch nhắc">{d.remindBefore.length ? `Trước hạn ${d.remindBefore.join(', ')} ngày; quá hạn nhắc lại mỗi 3 ngày` : ''}</Line>
          <Line label="Ngưỡng nhắc tự động">{`${d.maxReminders} lần, sau đó báo Trưởng phòng`}</Line>
          <Line label="Căn cứ">{[...d.basisRefs.map((r) => r.label), d.basis].filter(Boolean).join('; ') || '—'}</Line>
          <Line label="Nộp cho">{d.authority || '—'}</Line>
          <Line label="Người duyệt">{d.approvedBy ? `${d.approvedBy} · ${vnDate(d.approvedAt!.slice(0, 10))}` : 'Chưa duyệt'}</Line>
          {d.description && <p className="mt-2 whitespace-pre-wrap text-sm">{d.description}</p>}
        </CardContent></Card>
      )}
      {tab === 'schedule' && (
        <div className="flex flex-col gap-3">
          <Card><CardContent>
            <Line label="Nơi nhận">{d.receiver || '—'}</Line>
            <Line label="Kênh nộp">{d.channelLabel || '—'}</Line>
            <Line label="Biểu mẫu">{d.formName || '—'}</Line>
            <Line label="Biên nhận">{d.receiptRequired ? 'Bắt buộc số biên nhận và ngày nộp' : 'Không bắt buộc'}</Line>
            <Line label="Áp dụng cho">{d.objectKindLabel ? (d.objectNames.length ? d.objectNames.join(', ') : `Từng ${d.objectKindLabel.toLowerCase()} đang theo dõi`) : d.entityCodes.length ? `Từng pháp nhân: ${d.entityCodes.join(', ')}` : 'Pháp nhân'}</Line>
            {d.activationLabels.length > 0 && <Line label="Điều kiện kích hoạt">{d.activationLabels.join('; ')}</Line>}
            <Line label="Sự kiện phát sinh kỳ">{d.triggerLabels.join(', ') || '—'}</Line>
          </CardContent></Card>
          {d.inherited.months && <Card><CardHeader title="Lịch sử nộp kế thừa" /><CardContent className="grid grid-cols-5 gap-2 text-sm">
            {Object.entries(d.inherited.months).sort().map(([m, v]) => <div key={m} className="rounded-lg border border-border p-2 text-center"><div className="text-xs text-muted">Tháng {Number(m)}</div><div>{v}</div></div>)}
          </CardContent></Card>}
          <DataTable
            columns={[
              { id: 'code', header: 'Mã lịch', kind: 'code', value: (s) => s.code ?? '' },
              { id: 'cycle', header: 'Chu kỳ', value: (s) => s.cycleLabel ?? '' },
              { id: 'rule', header: 'Hạn nộp', value: (s) => s.rule ?? '' },
              { id: 'form', header: 'Biểu mẫu riêng', value: (s) => s.formName ?? '' },
              { id: 'remind', header: 'Nhắc trước', value: (s) => (s.remindBefore ?? []).map((n) => `${n} ngày`).join(', ') },
              { id: 'apply', header: 'Áp dụng', value: (s) => [s.from && vnDate(s.from), s.to && vnDate(s.to)].filter(Boolean).join(' – ') },
            ]}
            rows={d.schedules} rowKey={(s) => s.code ?? s.cycle} emptyText="Không khai lịch riêng: một hạn theo chu kỳ, tự chuyển kỳ khi kết luận" />
        </div>
      )}
      {tab === 'checklist' && (
        <DataTable
          columns={[
            { id: 'n', header: '#', kind: 'number', value: (m) => d.checklist.indexOf(m) + 1 },
            { id: 'name', header: 'Thành phần hồ sơ', value: (m) => m.name },
            { id: 'kind', header: 'Loại', value: (m) => m.evidenceLabel ?? '' },
            { id: 'req', header: 'Bắt buộc', cell: (m) => (m.required ? <Badge tone="danger">Bắt buộc</Badge> : <Badge tone="neutral">Không bắt buộc</Badge>) },
            { id: 'rule', header: 'Cách kiểm', value: (m) => m.checkRule },
          ]}
          rows={d.checklist} rowKey={(m) => m.id ?? m.name} emptyText="Chưa có checklist: kỳ chỉ cần một lần nộp có biên nhận hoặc tệp" />
      )}
      {tab === 'forms' && <div className="flex flex-col gap-2"><p className="text-sm text-muted">Biểu mẫu, mẫu báo cáo của nghĩa vụ. Tải bản mới thì bản cũ vẫn giữ trong lịch sử tệp.</p><Attachments ownerType="compliance" ownerId={d.id} canEdit={d.can.edit} /></div>}
      {tab === 'periods' && (
        <DataTable
          columns={[
            { id: 'k', header: 'Kỳ', value: (p) => p.periodLabel },
            { id: 'i', header: 'Hạn nội bộ', value: (p) => (p.internalDueOn ? vnDate(p.internalDueOn) : '') },
            { id: 'd', header: 'Hạn pháp định', value: (p) => vnDate(p.dueOn) },
            { id: 'r', header: 'Tiếp nhận hồ sơ', cell: (p) => <Badge tone={p.receipt.tone}>{p.receipt.label}</Badge> },
            { id: 'v', header: 'Kết luận tuân thủ', cell: (p) => <div><Badge tone={p.verdict.tone}>{p.verdict.label}</Badge>{p.reviewedBy && <div className="text-xs text-muted">{p.reviewedBy}</div>}</div> },
          ]}
          rows={d.periods} paging="local" rowKey={(p) => p.id} onRowClick={(p) => router.push(`/ky-tuan-thu?id=${p.id}`)} emptyText="Chưa sinh kỳ nào" />
      )}
    </SheetContent>
  );
}

const newSchedule = (): Sched => ({ cycle: 'MONTHLY', dueDay: 15, monthsAfter: 1, daysAfter: null, remindBefore: [10, 5], from: null });
const numList = (s: string) => s.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0);

/** The duty with its checklist and schedules — saved as a proposal until the head approves it. */
function DutyForm({ duty, lists, onDone }: { duty: Duty | null; lists: Lists; onDone: () => void }) {
  const entities = useEntities();
  const { data: settings } = useData<{ reminderSubject: string; reminderBody: string }>('/api/legal/settings');
  const { data: detail } = useData<Detail>(duty ? `/api/legal/duties/${duty.id}` : null);
  const [f, setF] = useState({
    title: duty?.title ?? '', kind: duty?.kind ?? 'REPORT', basisKind: duty?.basisKind ?? 'LAW', area: duty?.area ?? 'GENERAL', severity: duty?.severity ?? 'MEDIUM', entityCode: duty?.entityCode ?? '',
    ownerSeat: duty?.ownerSeat ?? 'HOME-ADM-02', authority: duty?.authority ?? '', basis: duty?.basis ?? '', recurrence: duty?.recurrence ?? 'QUARTERLY', dueOn: duty?.dueOn ?? '',
    internalLeadDays: String(duty?.internalLeadDays ?? 5), remindBefore: (duty?.remindBefore ?? [10, 5]).join(', '), maxReminders: String(duty?.maxReminders ?? 3),
    receiver: duty?.receiver ?? '', channel: duty?.channel ?? '', formName: duty?.formName ?? '', receiptRequired: duty?.receiptRequired ?? false, description: duty?.description ?? '',
    ownerUnit: lists.positions.find((p) => p.value === (duty?.ownerSeat ?? 'HOME-ADM-02'))?.unit ?? '', escalationSeat: duty?.escalationSeat ?? '', objectKind: duty?.objectKind ?? '',
    ownTemplate: !!duty?.reminderSubject, reminderSubject: duty?.reminderSubject ?? '', reminderBody: duty?.reminderBody ?? '',
  });
  const [events, setEvents] = useState<string[]>(duty?.triggerEvents ?? []);
  const [scope, setScope] = useState<{ entityCodes: string[]; objectIds: string[]; activation: Cond[] }>({ entityCodes: duty?.entityCodes ?? [], objectIds: duty?.objectIds ?? [], activation: duty?.activation ?? [] });
  const { data: objects } = useData<{ fields: string[]; items: { id: string; code: string; kind: string; name: string; active: boolean }[] }>('/api/legal/compliance-objects');
  const [refs, setRefs] = useState<BasisRef[]>(duty?.basisRefs ?? []);
  const [schedules, setSchedules] = useState<Sched[]>(duty?.schedules ?? []);
  const [items, setItems] = useState<Item[] | null>(duty ? null : [{ name: '', evidenceKind: 'REPORT', required: true, checkRule: '' }]);
  const list = items ?? detail?.checklist ?? [];
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const setItem = (i: number, patch: Partial<Item>) => setItems(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const setSched = (i: number, patch: Partial<Sched>) => setSchedules((x) => x.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const [busy, setBusy] = useState(false);
  if (duty && !detail && !items) return <DialogContent title="Nghĩa vụ"><Skeleton className="h-64" /></DialogContent>;
  const save = async () => {
    setBusy(true);
    const { ownerUnit: _u, ownTemplate, ...rest } = f;
    const body = {
      ...rest, entityCode: scope.entityCodes.length ? null : f.entityCode || null, escalationSeat: f.escalationSeat || null, objectKind: f.objectKind || null, triggerEvents: events,
      entityCodes: scope.entityCodes, objectIds: f.objectKind ? scope.objectIds : [], activation: f.objectKind ? scope.activation.filter((c) => c.field) : [],
      basisRefs: refs.map(({ lawId, provisionId }) => ({ lawId, provisionId })), reminderSubject: ownTemplate ? f.reminderSubject : '', reminderBody: ownTemplate ? f.reminderBody : '', dueOn: schedules.length ? undefined : f.dueOn, internalLeadDays: Number(f.internalLeadDays || 0), maxReminders: Number(f.maxReminders || 0), remindBefore: numList(f.remindBefore),
      schedules: schedules.map(({ cycleLabel: _c, rule: _r, ...s }) => ({ ...s, fixedDate: s.cycle === 'ONCE' ? s.fixedDate || null : null, dueDay: s.daysAfter !== null && s.daysAfter !== undefined ? null : s.dueDay, from: s.from || null, to: s.to || null })),
      checklist: list.filter((m) => m.name.trim()).map(({ id: _i, evidenceLabel: _e, ...m }) => m),
    };
    const ok = await run(async () => {
      const r = await api<{ pending?: boolean }>(duty ? `/api/legal/duties/${duty.id}` : '/api/legal/duties', { method: duty ? 'PATCH' : 'POST', body });
      toast.success(r.pending ? 'Đã lập phiên bản mới — chờ Trưởng phòng duyệt; bản hiện hành vẫn áp dụng.' : duty ? 'Đã lưu nghĩa vụ' : 'Đã lưu — chờ Trưởng phòng duyệt & kích hoạt');
    });
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <DialogContent title={duty ? `Nghĩa vụ ${duty.code ?? ''}` : 'Thêm nghĩa vụ tuân thủ'} description="Chỉ sau khi Trưởng phòng duyệt & kích hoạt mới sinh kỳ và gửi yêu cầu." size="xl"
      footer={<Button variant="primary" disabled={busy || f.title.trim().length < 2 || (!schedules.length && !f.dueOn)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-3"><Field label="Tên nghĩa vụ" htmlFor="t"><Input id="t" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
          <Field label="Loại" htmlFor="k"><Select id="k" value={f.kind} options={opts(lists.kinds)} onChange={set('kind')} /></Field>
          <Field label="Loại căn cứ" htmlFor="bk"><Select id="bk" value={f.basisKind} options={opts(lists.basisKinds)} onChange={set('basisKind')} /></Field>
          <Field label="Lĩnh vực" htmlFor="ar"><Select id="ar" value={f.area} options={opts(lists.areas)} onChange={set('area')} /></Field>
          {scope.entityCodes.length ? (
            <Field label="Pháp nhân" htmlFor="pe"><Input id="pe" disabled value="Nhiều pháp nhân (chọn ở «Phạm vi áp dụng»)" /></Field>
          ) : <Field label="Pháp nhân" htmlFor="pe"><Select id="pe" value={f.entityCode} options={entities} onChange={set('entityCode')} placeholder="Toàn Khối" /></Field>}
          <Field label="Đơn vị đầu mối" htmlFor="ou"><Select id="ou" value={f.ownerUnit} options={lists.units} onChange={(v) => setF((x) => ({ ...x, ownerUnit: v, ownerSeat: lists.positions.find((p) => p.unit === v)?.value ?? '' }))} /></Field>
          <Field label="Chức danh đầu mối (nhận yêu cầu)" htmlFor="o"><Select id="o" value={f.ownerSeat} options={lists.positions.filter((p) => p.unit === f.ownerUnit)} onChange={set('ownerSeat')} /></Field>
          <Field label="Leo thang tới" htmlFor="es"><Select id="es" value={f.escalationSeat} options={[{ value: '', label: 'Quản lý trực tiếp của đầu mối' }, ...lists.positions.map((p) => ({ value: p.value, label: `${lists.units.find((u) => u.value === p.unit)?.label ?? p.unit} · ${p.label}` }))]} onChange={set('escalationSeat')} /></Field>
          <Field label="Mức quan trọng" htmlFor="sv"><Select id="sv" value={f.severity} options={opts(lists.severity)} onChange={set('severity')} /></Field>
          {!schedules.length && <Field label="Chu kỳ" htmlFor="r"><Select id="r" value={f.recurrence} options={opts(lists.recurrence).filter((o) => o.value !== 'IRREGULAR')} onChange={set('recurrence')} /></Field>}
          {!schedules.length && <Field label="Hạn kỳ đầu (pháp định)" htmlFor="d"><DatePicker id="d" value={f.dueOn} onChange={set('dueOn')} /></Field>}
          <Field label="Hạn nội bộ: trước hạn pháp định (ngày)" htmlFor="il"><Input id="il" inputMode="numeric" value={f.internalLeadDays} onChange={(e) => set('internalLeadDays')(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Nhắc trước hạn (ngày, cách nhau dấu phẩy)" htmlFor="rb"><Input id="rb" value={f.remindBefore} onChange={(e) => set('remindBefore')(e.target.value)} /></Field>
          <Field label="Số lần nhắc tự động tối đa" htmlFor="mr"><Input id="mr" inputMode="numeric" value={f.maxReminders} onChange={(e) => set('maxReminders')(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Nộp cho cơ quan" htmlFor="a"><Input id="a" value={f.authority} onChange={(e) => set('authority')(e.target.value)} /></Field>
          <Field label="Nơi nhận" htmlFor="rc"><Input id="rc" value={f.receiver} onChange={(e) => set('receiver')(e.target.value)} /></Field>
          <Field label="Kênh nộp" htmlFor="ch"><Select id="ch" value={f.channel} options={opts(lists.channels)} onChange={set('channel')} placeholder="Chọn kênh" /></Field>
          <Field label="Biểu mẫu" htmlFor="fm"><Input id="fm" value={f.formName} onChange={(e) => set('formName')(e.target.value)} /></Field>
          <div className="flex items-end pb-2"><Checkbox checked={f.receiptRequired} onChange={set('receiptRequired')}>Bắt buộc số biên nhận + ngày nộp</Checkbox></div>
          <Field label="Áp dụng cho" htmlFor="ob"><Select id="ob" value={f.objectKind} options={[{ value: '', label: 'Pháp nhân' }, ...opts(lists.objectKinds).map((o) => ({ ...o, label: `Từng ${o.label.toLowerCase()}` }))]} onChange={set('objectKind')} /></Field>
          <div className="md:col-span-2"><Field label="Sự kiện phát sinh kỳ (cần lịch «Bất thường»)" htmlFor="ev"><MultiSelect id="ev" value={events} options={opts(lists.eventKinds)} onChange={setEvents} placeholder="Không theo sự kiện" /></Field></div>
          <div className="md:col-span-3"><Field label="Phạm vi áp dụng: nhiều pháp nhân (mỗi pháp nhân một kỳ)" htmlFor="pes"><MultiSelect id="pes" value={scope.entityCodes} options={entities} onChange={(v) => setScope((x) => ({ ...x, entityCodes: v }))} placeholder="Một pháp nhân hoặc toàn Khối như trên" /></Field></div>
          {f.objectKind && <div className="md:col-span-3"><Field label={`Chọn ${lists.objectKinds[f.objectKind]?.toLowerCase() ?? ''} áp dụng (mỗi nơi một kỳ)`} htmlFor="obs"><MultiSelect id="obs" value={scope.objectIds} options={(objects?.items ?? []).filter((o) => o.kind === f.objectKind && o.active).map((o) => ({ value: o.id, label: o.name, hint: o.code }))} onChange={(v) => setScope((x) => ({ ...x, objectIds: v }))} placeholder="Mọi nơi đang theo dõi" /></Field></div>}
          {f.objectKind && (
            <div className="md:col-span-3 flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm font-medium text-navy">Điều kiện kích hoạt (theo thuộc tính, phải thoả tất cả)<Button size="sm" variant="ghost" onClick={() => setScope((x) => ({ ...x, activation: [...x.activation, { field: '', op: 'EQ', value: '' }] }))}><Plus />Thêm điều kiện</Button></div>
              {!scope.activation.length && <p className="text-xs text-muted">Không có điều kiện: áp dụng mọi nơi đã chọn.</p>}
              {scope.activation.map((c, i) => {
                const put = (patch: Partial<Cond>) => setScope((x) => ({ ...x, activation: x.activation.map((y, j) => (j === i ? { ...y, ...patch } : y)) }));
                return (
                  <div key={i} className="grid grid-cols-[1fr_10rem_1fr_auto] items-end gap-2">
                    <Field label="Thuộc tính" htmlFor={`af-${i}`}><Select id={`af-${i}`} value={c.field} options={[...new Set([...(objects?.fields ?? []), ...(c.field ? [c.field] : [])])].map((v) => ({ value: v, label: v }))} onChange={(v) => put({ field: v })} placeholder={objects?.fields.length ? 'Chọn thuộc tính' : 'Chưa có thuộc tính nào ở Dự án / cơ sở'} /></Field>
                    <Field label="Phép so" htmlFor={`ao-${i}`}><Select id={`ao-${i}`} value={c.op} options={opts(lists.activationOps)} onChange={(v) => put({ op: v })} /></Field>
                    {c.op === 'HAS' || c.op === 'NOT_HAS' ? <div /> : <Field label="Giá trị" htmlFor={`av-${i}`}><Input id={`av-${i}`} value={c.value ?? ''} onChange={(e) => put({ value: e.target.value })} /></Field>}
                    <Button size="icon" variant="ghost" aria-label="Bỏ điều kiện" onClick={() => setScope((x) => ({ ...x, activation: x.activation.filter((_, j) => j !== i) }))}><X /></Button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="md:col-span-3"><Field label="Mô tả" htmlFor="ds"><Textarea id="ds" rows={2} value={f.description} onChange={(e) => set('description')(e.target.value)} /></Field></div>
        </div>
        <BasisPicker refs={refs} onChange={setRefs} text={f.basis} onText={set('basis')} />
        <Card>
          <CardHeader title="Thư nhắc" actions={<Checkbox checked={f.ownTemplate} onChange={(v) => setF((x) => ({ ...x, ownTemplate: v, reminderSubject: x.reminderSubject || settings?.reminderSubject || '', reminderBody: x.reminderBody || settings?.reminderBody || '' }))}>Mẫu thư riêng cho nghĩa vụ này</Checkbox>} />
          <CardContent className="flex flex-col gap-2">
            {f.ownTemplate ? (
              <>
                <Field label="Tiêu đề" htmlFor="ms"><Input id="ms" value={f.reminderSubject} onChange={(e) => set('reminderSubject')(e.target.value)} /></Field>
                <Field label="Nội dung" htmlFor="mb"><Textarea id="mb" rows={5} value={f.reminderBody} onChange={(e) => set('reminderBody')(e.target.value)} /></Field>
                <p className="text-xs text-muted">Chỗ điền: {'{nghia_vu}'}, {'{ky}'}, {'{han}'}, {'{noi_nop}'}, {'{can_cu}'}, {'{phu_trach}'}</p>
              </>
            ) : <p className="text-sm text-muted">Dùng mẫu chung ở Thông số Pháp chế. Mẫu riêng được duyệt cùng nghĩa vụ.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Lịch nộp" description="Để trống: một hạn theo chu kỳ ở trên. Mỗi lịch sinh kỳ riêng (tuần, tháng, quý…)." actions={<Button size="sm" onClick={() => setSchedules((x) => [...x, newSchedule()])}><Plus />Thêm lịch</Button>} />
          <CardContent className="flex flex-col gap-2">
            {schedules.map((s, i) => {
              const byDays = s.daysAfter !== null && s.daysAfter !== undefined;
              return (
                <div key={i} className="grid items-end gap-2 rounded-lg border border-border p-2 md:grid-cols-[9rem_12rem_1fr_9rem_9rem_auto]">
                  <Field label="Chu kỳ" htmlFor={`sc${i}`}><Select id={`sc${i}`} value={s.cycle} options={opts(lists.recurrence)} onChange={(v) => setSched(i, { cycle: v })} /></Field>
                  {s.cycle === 'ONCE' ? <div className="md:col-span-2"><Field label="Ngày hạn" htmlFor={`sf${i}`}><DatePicker id={`sf${i}`} value={s.fixedDate ?? ''} onChange={(v) => setSched(i, { fixedDate: v })} /></Field></div> : (
                    <>
                      <Field label="Cách tính hạn" htmlFor={`sr${i}`}><Select id={`sr${i}`} value={byDays ? 'DAYS' : 'DAY'} options={[{ value: 'DAY', label: 'Ngày … của tháng thứ … sau kỳ' }, { value: 'DAYS', label: '… ngày sau cuối kỳ / sự kiện' }]} onChange={(v) => setSched(i, v === 'DAYS' ? { daysAfter: 5, dueDay: null } : { daysAfter: null, dueDay: 15, monthsAfter: 1 })} /></Field>
                      {byDays ? <Field label="Số ngày" htmlFor={`sd${i}`}><Input id={`sd${i}`} inputMode="numeric" value={String(s.daysAfter ?? '')} onChange={(e) => setSched(i, { daysAfter: Number(e.target.value.replace(/[^\d-]/g, '') || 0) })} /></Field> : (
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Ngày" htmlFor={`sn${i}`}><Input id={`sn${i}`} inputMode="numeric" value={String(s.dueDay ?? '')} onChange={(e) => setSched(i, { dueDay: Number(e.target.value.replace(/\D/g, '')) || null })} /></Field>
                          <Field label="Tháng thứ … sau kỳ" htmlFor={`sm${i}`}><Input id={`sm${i}`} inputMode="numeric" value={String(s.monthsAfter ?? 0)} onChange={(e) => setSched(i, { monthsAfter: Number(e.target.value.replace(/\D/g, '') || 0) })} /></Field>
                        </div>
                      )}
                    </>
                  )}
                  <Field label="Nhắc trước (ngày)" htmlFor={`sb${i}`}><Input id={`sb${i}`} value={(s.remindBefore ?? []).join(', ')} onChange={(e) => setSched(i, { remindBefore: numList(e.target.value) })} /></Field>
                  <Field label="Bắt đầu áp dụng" htmlFor={`sa${i}`}><DatePicker id={`sa${i}`} value={s.from ?? ''} onChange={(v) => setSched(i, { from: v || null })} clearable /></Field>
                  <Button variant="ghost" onClick={() => setSchedules((x) => x.filter((_, j) => j !== i))}>Bỏ</Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Checklist hồ sơ" actions={<Button size="sm" onClick={() => setItems([...list, { name: '', evidenceKind: 'REPORT', required: true, checkRule: '' }])}><Plus />Thêm thành phần</Button>} />
          <CardContent className="flex flex-col gap-2">
            {list.map((m, i) => (
              <div key={i} className="grid items-end gap-2 md:grid-cols-[1fr_12rem_1fr_8rem_auto]">
                <Field label="Thành phần hồ sơ" htmlFor={`ci${i}`}><Input id={`ci${i}`} value={m.name} onChange={(e) => setItem(i, { name: e.target.value })} /></Field>
                <Field label="Loại" htmlFor={`ck${i}`}><Select id={`ck${i}`} value={m.evidenceKind} options={opts(lists.evidenceKinds)} onChange={(v) => setItem(i, { evidenceKind: v })} /></Field>
                <Field label="Cách kiểm" htmlFor={`cr${i}`}><Input id={`cr${i}`} value={m.checkRule} onChange={(e) => setItem(i, { checkRule: e.target.value })} /></Field>
                <div className="pb-2"><Checkbox checked={m.required} onChange={(v) => setItem(i, { required: v })}>Bắt buộc</Checkbox></div>
                <Button variant="ghost" onClick={() => setItems(list.filter((_, j) => j !== i))}>Bỏ</Button>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </DialogContent>
  );
}

/** CTG One «Căn cứ»: verified texts and articles picked from the law library; free text only for a text not in it. */
function BasisPicker({ refs, onChange, text, onText }: { refs: BasisRef[]; onChange: (r: BasisRef[]) => void; text: string; onText: (v: string) => void }) {
  const [law, setLaw] = useState<Option | null>(null);
  const [adding, setAdding] = useState(false);
  const { data: articles } = useData<Option[]>(law ? `/api/legal/law-picker/${law.value}/articles` : null);
  const add = (provision: Option | null) => {
    if (!law) return;
    const number = law.label.split(' — ')[0];
    onChange([...refs.filter((r) => !(r.lawId === law.value && r.provisionId === (provision?.value ?? null))), { lawId: law.value, provisionId: provision?.value ?? null, label: [provision?.label.split('. ')[0], number].filter(Boolean).join(', '), title: law.label }]);
  };
  return (
    <Card>
      <CardHeader title="Căn cứ pháp lý" description="Chọn văn bản đã xác minh trong Tra cứu pháp luật, có thể chọn đến điều." />
      <CardContent className="flex flex-col gap-2">
        {refs.map((r, i) => (
          <div key={`${r.lawId}-${r.provisionId}`} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
            <span><span className="font-medium text-navy">{r.label}</span>{r.title && <span className="text-muted"> · {r.title.split(' — ').slice(1).join(' — ')}</span>}</span>
            <Button size="sm" variant="ghost" onClick={() => onChange(refs.filter((_, j) => j !== i))}><X />Bỏ</Button>
          </div>
        ))}
        <div className="grid items-end gap-2 md:grid-cols-[1fr_1fr_auto]">
          <Field label="Văn bản" htmlFor="bl"><SearchSelect id="bl" value={law?.value ?? null} label={law?.label} load={(q) => api<Option[]>(`/api/legal/law-picker?q=${encodeURIComponent(q)}`)} onChange={(_, o) => setLaw(o)} placeholder="Tìm số hiệu, tên văn bản" /></Field>
          <Field label="Điều (không bắt buộc)" htmlFor="ba">{law ? <Select id="ba" value="" options={articles ?? []} onChange={(v) => add(articles?.find((a) => a.value === v) ?? null)} placeholder="Chọn điều để thêm" /> : <Input id="ba" disabled value="" placeholder="Chọn văn bản trước" />}</Field>
          <Button disabled={!law} onClick={() => add(null)}><Plus />Thêm cả văn bản</Button>
        </div>
        <div><Button size="sm" variant="secondary" onClick={() => setAdding(true)}><FilePlus2 />Văn bản chưa có trong kho? Thêm văn bản mới</Button></div>
        <Field label="Ghi chú căn cứ khác" htmlFor="b"><Input id="b" value={text} onChange={(e) => onText(e.target.value)} /></Field>
      </CardContent>
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && <NewLaw onDone={(o) => { setAdding(false); setLaw(o); onChange([...refs, { lawId: o.value, provisionId: null, label: o.label.split(' — ')[0]!, title: o.label }]); }} />}
      </Dialog>
    </Card>
  );
}

/** A text the library lacks, added from the duty form; Pháp chế checks it later in Tra cứu pháp luật. */
function NewLaw({ onDone }: { onDone: (o: Option) => void }) {
  const { data: opts } = useData<{ types: Option[]; issuers: string[] }>('/api/legal/law-picker/options');
  const [f, setF] = useState({ number: '', title: '', docType: 'DECREE', issuer: '', issuedOn: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>('/api/legal/laws', { method: 'POST', body: { ...f, issuedOn: f.issuedOn || null } });
      toast.success('Đã thêm văn bản vào kho, chờ Pháp chế xác minh');
      onDone({ value: id, label: `${f.number.trim()} — ${f.title.trim()} (chưa xác minh)` });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Thêm văn bản pháp luật mới" footer={<Button variant="primary" disabled={busy || f.number.trim().length < 2 || f.title.trim().length < 3} onClick={save}>Thêm và chọn làm căn cứ</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Số hiệu" htmlFor="nl-n"><Input id="nl-n" value={f.number} placeholder="VD: 15/2021/NĐ-CP" onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
        <Field label="Loại văn bản" htmlFor="nl-t"><Select id="nl-t" value={f.docType} options={opts?.types ?? []} onChange={(v) => setF({ ...f, docType: v })} /></Field>
        <div className="md:col-span-2"><Field label="Tên văn bản" htmlFor="nl-ti"><Input id="nl-ti" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        <Field label="Cơ quan ban hành" htmlFor="nl-i"><SuggestInput id="nl-i" value={f.issuer} options={opts?.issuers ?? []} placeholder="Chọn hoặc gõ cơ quan" onChange={(v) => setF({ ...f, issuer: v })} /></Field>
        <Field label="Ngày ban hành" htmlFor="nl-d"><DatePicker id="nl-d" clearable value={f.issuedOn} onChange={(v) => setF({ ...f, issuedOn: v })} /></Field>
      </div>
    </DialogContent>
  );
}
