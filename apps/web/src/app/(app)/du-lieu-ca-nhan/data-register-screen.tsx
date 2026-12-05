'use client';

import { Badge, Button, Checkbox, DataTable, DatePicker, DateTimePicker, Field, Input, MultiSelect, PageHeader, RecordSheet, RowAction, RowActions, Select, Sheet, Skeleton, StatCard, SuggestInput, Tabs, Textarea, api, useData, type Option, type Tone } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { Archive, BadgeCheck, ClipboardCheck, Fingerprint, Plus, RotateCcw, ShieldAlert, ShieldQuestion, Siren } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { run } from '@/lib/legal-office';
import { numbered } from '@/lib/legal-table';
import { useEntities } from '@/lib/loans';
import { loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Activity {
  id: string; code: string; kind: string; kindLabel: string; title: string; systemName: string; entityCode: string | null; entity: string | null; ownerSeat: string | null; owner: string | null;
  purpose: string; dataCategories: string[]; sensitive: boolean; legalBasis: string; processor: string; retention: string; licenceUntil: string | null; obligations: string;
  retiredAt: string | null; verified: boolean; verifiedBy: string | null; canVerify: boolean; assessments: number; aiLevel: string | null; aiFindings: string;
}
interface Assessment { id: string; activityId: string; kind: string; kindLabel: string; submittedOn: string | null; findings: string; activity: { code: string; title: string } }
interface Incident {
  id: string; code: string; activityId: string | null; entityCode: string | null; entity: string | null; occurredAt: string | null; detectedAt: string; description: string; affected: number | null;
  status: string; statusLabel: string; agencyNotifiedAt: string | null; subjectsNotifiedAt: string | null; activity: { code: string; title: string } | null;
}
interface Data { canEdit: boolean; kinds: Record<string, string>; assessmentKinds: Record<string, string>; incidentStatus: Record<string, string>; activities: Activity[]; assessments: Assessment[]; incidents: Incident[] }
type Tab = 'hoat-dong' | 'danh-gia' | 'checklist' | 'su-co';
type Filter = 'live' | 'verified' | 'sensitive' | 'unverified' | 'retired';

const opts = (m: Record<string, string>): Option[] => Object.entries(m).map(([value, label]) => ({ value, label }));
const CATEGORIES = ['Họ tên', 'Ngày sinh', 'Giới tính', 'Số CCCD, hộ chiếu', 'Số điện thoại', 'Email', 'Địa chỉ', 'Tài khoản ngân hàng', 'Thông tin lương, thu nhập', 'Hình ảnh, video', 'Vị trí', 'Thông tin sức khỏe', 'Dữ liệu sinh trắc học', 'Lịch sử giao dịch'].map((c) => ({ value: c, label: c }));
const BASES = ['Sự đồng ý của chủ thể dữ liệu', 'Thực hiện hợp đồng với chủ thể dữ liệu', 'Thực hiện nghĩa vụ theo quy định pháp luật', 'Bảo vệ tính mạng, sức khỏe trong tình huống khẩn cấp', 'Phục vụ hoạt động của cơ quan nhà nước'];
const AI_TONE: Record<string, Tone> = { LOW: 'neutral', MEDIUM: 'warning', HIGH: 'danger' };
const AI_LABEL: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' };
const INCIDENT_TONE: Record<string, Tone> = { NEW: 'danger', HANDLING: 'warning', NOTIFIED: 'info', CLOSED: 'success' };
/** «yyyy-mm-ddThh:mm» in Vietnam time, as the picker reads and writes it. */
const local = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 16).replace(' ', 'T') : '');
const toIso = (v: string) => (v ? `${v}:00+07:00` : null);
const vnTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Spec v3 SCR-P05-08 «Dữ liệu cá nhân, phần mềm, AI»: processing activities, impact assessments, breaches and notices. */
export function DataRegisterScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (['hoat-dong', 'danh-gia', 'checklist', 'su-co'] as Tab[]).find((t) => t === params.get('tab')) ?? 'hoat-dong';
  const { data, reload } = useData<Data>('/api/legal/data-register');
  const [filter, setFilter] = useState<Filter>('live');
  const [activity, setActivity] = useState<Activity | 'new' | null>(null);
  const [assessment, setAssessment] = useState<Assessment | 'new' | null>(null);
  const [incident, setIncident] = useState<Incident | 'new' | null>(null);
  useEffect(() => {
    const id = params.get('id');
    if (!id || !data) return;
    const a = data.activities.find((x) => x.id === id); if (a) setActivity(a);
    const i = data.incidents.find((x) => x.id === id); if (i) setIncident(i);
  }, [params, data]);
  if (!data) return <><PageHeader title="Dữ liệu cá nhân, phần mềm, AI" /><Skeleton className="h-96" /></>;
  const live = data.activities.filter((a) => !a.retiredAt);
  const match: Record<Filter, (a: Activity) => boolean> = { live: (a) => !a.retiredAt, verified: (a) => !a.retiredAt && a.verified, sensitive: (a) => !a.retiredAt && a.sensitive, unverified: (a) => !a.retiredAt && !a.verified, retired: (a) => !!a.retiredAt };
  const activities = data.activities.filter(match[filter]);
  const openIncidents = data.incidents.filter((x) => x.status !== 'CLOSED');
  const go = (t: Tab) => router.replace(`/du-lieu-ca-nhan?tab=${t}`);
  const pick = (f: Filter) => () => { setFilter(f); go('hoat-dong'); };
  const closeAll = () => { setActivity(null); setAssessment(null); setIncident(null); if (params.get('id')) router.replace(`/du-lieu-ca-nhan?tab=${tab}`); };
  const done = () => { closeAll(); reload(); };
  const activityOptions = live.map((a) => ({ value: a.id, label: `${a.code} – ${a.title}` }));
  const add = data.canEdit && (
    tab === 'hoat-dong' ? <Button size="sm" variant="primary" onClick={() => setActivity('new')}><Plus />Thêm hoạt động</Button>
      : tab === 'danh-gia' ? <Button size="sm" variant="primary" disabled={!live.length} onClick={() => setAssessment('new')}><Plus />Thêm hồ sơ đánh giá</Button>
      : <Button size="sm" variant="primary" onClick={() => setIncident('new')}><Plus />Ghi nhận sự cố</Button>
  );
  return (
    <>
      <PageHeader title="Dữ liệu cá nhân, phần mềm, AI" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Hoạt động xử lý đã duyệt" value={String(live.filter((a) => a.verified).length)} icon={BadgeCheck} tone="success" onClick={pick('verified')} active={tab === 'hoat-dong' && filter === 'verified'} />
        <StatCard label="Hồ sơ đánh giá tác động" value={String(data.assessments.length)} icon={ClipboardCheck} tone="neutral" onClick={() => go('danh-gia')} active={tab === 'danh-gia'} />
        <StatCard label="Đang sử dụng" value={String(live.length)} icon={Fingerprint} tone="info" onClick={pick('live')} active={tab === 'hoat-dong' && filter === 'live'} />
        <StatCard label="Có dữ liệu nhạy cảm" value={String(live.filter((a) => a.sensitive).length)} icon={ShieldAlert} tone="warning" onClick={pick('sensitive')} active={tab === 'hoat-dong' && filter === 'sensitive'} />
        <StatCard label="Chưa xác minh" value={String(live.filter((a) => !a.verified).length)} icon={ShieldQuestion} tone="violet" onClick={pick('unverified')} active={tab === 'hoat-dong' && filter === 'unverified'} />
        <StatCard label="Sự cố chưa đóng" value={String(openIncidents.length)} icon={Siren} tone="danger" onClick={() => go('su-co')} active={tab === 'su-co'} />
      </div>
      <Tabs className="mb-3" value={tab} onChange={go} tabs={[
        { value: 'hoat-dong' as Tab, label: 'Hoạt động xử lý dữ liệu', count: live.length },
        { value: 'danh-gia' as Tab, label: 'Đánh giá tác động', count: data.assessments.length },
        { value: 'checklist' as Tab, label: 'Checklist Luật 91/2025/QH15' },
        { value: 'su-co' as Tab, label: 'Sự cố & thông báo', count: openIncidents.length },
      ]} />
      {tab === 'checklist' && <Checklist />}
      {tab === 'hoat-dong' && (
        <DataTable
          actions={add}
          columns={numbered(activities, [
            { id: 'code', header: 'Mã', kind: 'code', value: (a) => a.code },
            { id: 'title', header: 'Hệ thống / hoạt động', cell: (a) => <div><div className="font-medium text-navy">{a.title}</div>{a.systemName && <div className="text-xs text-muted">{a.systemName}</div>}{a.sensitive && <Badge tone="danger">Dữ liệu nhạy cảm</Badge>}</div>, value: (a) => a.title },
            { id: 'kind', header: 'Loại', value: (a) => a.kindLabel },
            { id: 'entity', header: 'Pháp nhân · đơn vị', value: (a) => [a.entity, a.owner].filter(Boolean).join(' · ') },
            { id: 'purpose', header: 'Mục đích', cell: (a) => <div className="truncate">{a.purpose}</div>, value: (a) => a.purpose },
            { id: 'categories', header: 'Loại DLCN', cell: (a) => <div className="truncate">{a.dataCategories.join(', ')}</div>, value: (a) => a.dataCategories.join(', ') },
            { id: 'basis', header: 'Cơ sở xử lý', cell: (a) => <div className="truncate">{a.legalBasis || '—'}</div>, value: (a) => a.legalBasis },
            { id: 'processor', header: 'Bên xử lý', value: (a) => a.processor },
            { id: 'licence', header: 'Bản quyền đến', kind: 'date', value: (a) => a.licenceUntil },
            { id: 'dg', header: 'Đánh giá', value: (a) => (a.assessments ? String(a.assessments) : '') },
            { id: 'ai', header: 'Phát hiện AI (chưa xác minh)', cell: (a) => (a.aiLevel ? <div><Badge tone={AI_TONE[a.aiLevel]}>{AI_LABEL[a.aiLevel]}</Badge><div className="truncate text-xs text-muted">{a.aiFindings}</div></div> : <span className="text-muted">—</span>), value: (a) => a.aiFindings },
            { id: 'st', header: 'Xác minh', kind: 'status', cell: (a) => (a.retiredAt ? <Badge tone="neutral">Ngưng sử dụng</Badge> : <Badge tone={a.verified ? 'success' : 'warning'}>{a.verified ? 'Đã xác minh' : 'Chờ xác minh'}</Badge>), value: (a) => (a.verified ? 'Đã xác minh' : 'Chờ xác minh') },
            { id: 'act', header: 'Thao tác', kind: 'actions', cell: (a) => (data.canEdit ? (
              <RowActions onEdit={() => setActivity(a)} onDelete={() => api(`/api/legal/data-activities/${a.id}`, { method: 'DELETE' })} deleteQuestion="Xoá hoạt động này?" onDeleted={reload}>
                {a.canVerify && <RowAction label="Xác minh" icon={<BadgeCheck />} onClick={async () => { if (await run(() => api(`/api/legal/data-activities/${a.id}/verify`, { method: 'POST' }), 'Đã xác minh')) reload(); }} />}
              </RowActions>
            ) : null) },
          ])}
          rows={activities} paging="local" rowKey={(a) => a.id} onRowClick={(a) => setActivity(a)}
          emptyText="Chưa có hoạt động nào" />
      )}
      {tab === 'danh-gia' && (
        <DataTable
          actions={add}
          columns={numbered(data.assessments, [
            { id: 'act', header: 'Hoạt động', cell: (x) => <div><div className="font-medium text-navy">{x.activity.title}</div><div className="text-xs text-muted">{x.activity.code}</div></div>, value: (x) => x.activity.title },
            { id: 'kind', header: 'Loại', value: (x) => x.kindLabel },
            { id: 'find', header: 'Phát hiện', cell: (x) => <div className="truncate">{x.findings || '—'}</div>, value: (x) => x.findings },
            { id: 'on', header: 'Nộp cơ quan', kind: 'date', value: (x) => x.submittedOn },
            { id: 'row', header: '', kind: 'actions', cell: (x) => (data.canEdit ? <RowActions onEdit={() => setAssessment(x)} onDelete={() => api(`/api/legal/data-assessments/${x.id}`, { method: 'DELETE' })} deleteQuestion="Xoá hồ sơ đánh giá này?" onDeleted={reload} /> : null) },
          ])}
          rows={data.assessments} paging="local" rowKey={(x) => x.id} onRowClick={(x) => setAssessment(x)}
          emptyText="Chưa có hồ sơ đánh giá tác động" />
      )}
      {tab === 'su-co' && (
        <DataTable
          actions={add}
          columns={numbered(data.incidents, [
            { id: 'code', header: 'Mã', kind: 'code', value: (x) => x.code },
            { id: 'desc', header: 'Mô tả', cell: (x) => <div><div className="truncate">{x.description}</div><div className="text-xs text-muted">{[x.entity, x.activity?.title].filter(Boolean).join(' · ')}</div></div>, value: (x) => x.description },
            { id: 'det', header: 'Phát hiện', value: (x) => vnTime(x.detectedAt) },
            { id: 'aff', header: 'Số chủ thể (ước)', value: (x) => (x.affected === null ? '' : x.affected.toLocaleString('vi-VN')) },
            { id: 'ag', header: 'Báo cơ quan', value: (x) => vnTime(x.agencyNotifiedAt) },
            { id: 'sub', header: 'Báo chủ thể', value: (x) => vnTime(x.subjectsNotifiedAt) },
            { id: 'st', header: 'Trạng thái', kind: 'status', cell: (x) => <Badge tone={INCIDENT_TONE[x.status] ?? 'neutral'}>{x.statusLabel}</Badge>, value: (x) => x.statusLabel },
            { id: 'row', header: '', kind: 'actions', cell: (x) => (data.canEdit ? <RowActions onEdit={() => setIncident(x)} onDelete={() => api(`/api/legal/data-incidents/${x.id}`, { method: 'DELETE' })} deleteQuestion="Xoá sự cố này?" onDeleted={reload} /> : null) },
          ])}
          rows={data.incidents} paging="local" rowKey={(x) => x.id} onRowClick={(x) => setIncident(x)}
          emptyText="Chưa ghi nhận sự cố nào" />
      )}
      <Sheet open={!!activity} onOpenChange={(v) => !v && closeAll()}>{activity && <ActivityForm a={activity === 'new' ? null : activity} kinds={data.kinds} canEdit={data.canEdit} onDone={done} />}</Sheet>
      <Sheet open={!!assessment} onOpenChange={(v) => !v && closeAll()}>{assessment && <AssessmentForm x={assessment === 'new' ? null : assessment} kinds={data.assessmentKinds} activities={activityOptions} canEdit={data.canEdit} onDone={done} />}</Sheet>
      <Sheet open={!!incident} onOpenChange={(v) => !v && closeAll()}>{incident && <IncidentForm x={incident === 'new' ? null : incident} statuses={data.incidentStatus} activities={activityOptions} canEdit={data.canEdit} onDone={done} />}</Sheet>
    </>
  );
}

function ActivityForm({ a, kinds, canEdit, onDone }: { a: Activity | null; kinds: Record<string, string>; canEdit: boolean; onDone: () => void }) {
  const entities = useEntities();
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  const [f, setF] = useState({
    kind: a?.kind ?? 'PERSONAL_DATA', title: a?.title ?? '', systemName: a?.systemName ?? '', entityCode: a?.entityCode ?? '', ownerSeat: a?.ownerSeat ?? '', purpose: a?.purpose ?? '',
    dataCategories: a?.dataCategories ?? [], sensitive: a?.sensitive ?? false, legalBasis: a?.legalBasis ?? '', processor: a?.processor ?? '', retention: a?.retention ?? '',
    licenceUntil: a?.licenceUntil ?? '', obligations: a?.obligations ?? '',
  });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = () => api(a ? `/api/legal/data-activities/${a.id}` : '/api/legal/data-activities', { method: a ? 'PATCH' : 'POST', body: { ...f, entityCode: f.entityCode || null, ownerSeat: f.ownerSeat || null, licenceUntil: f.licenceUntil || null } });
  const retire = async () => { if (a && (await run(() => api(`/api/legal/data-activities/${a.id}/retire`, { method: 'POST', body: { retired: !a.retiredAt } }), a.retiredAt ? 'Đã dùng lại' : 'Đã ngưng sử dụng'))) onDone(); };
  const software = f.kind === 'SOFTWARE' || f.kind === 'AI';
  return (
    <RecordSheet
      title={a ? `${a.code} · ${a.title}` : 'Thêm hoạt động xử lý dữ liệu, phần mềm, AI'} description={a ? (a.verified ? `Đã xác minh${a.verifiedBy ? ` bởi ${a.verifiedBy}` : ''}. Sửa sẽ cần xác minh lại.` : 'Chờ xác minh') : undefined}
      size="lg" readOnly={!canEdit} canSave={f.title.trim().length >= 2 && f.purpose.trim().length >= 3} onSave={save} saved="Đã lưu, chờ người thứ hai xác minh"
      actions={canEdit && (a && canEdit ? <Button onClick={retire}>{a.retiredAt ? <><RotateCcw />Dùng lại</> : <><Archive />Ngưng sử dụng</>}</Button> : undefined)} onDone={onDone}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Loại" htmlFor="da-k"><Select id="da-k" value={f.kind} options={opts(kinds)} onChange={set('kind')} /></Field>
        <Field label="Tên hệ thống" htmlFor="da-s"><Input id="da-s" value={f.systemName} disabled={!canEdit} onChange={(e) => set('systemName')(e.target.value)} placeholder="CRM bán hàng, ChatGPT Team…" /></Field>
        <div className="md:col-span-2"><Field label="Hoạt động" htmlFor="da-t"><Input id="da-t" value={f.title} disabled={!canEdit} onChange={(e) => set('title')(e.target.value)} placeholder="Quản lý thông tin khách hàng mua nhà" /></Field></div>
        <Field label="Pháp nhân" htmlFor="da-e"><Select id="da-e" value={f.entityCode || undefined} options={entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Đơn vị chủ quản" htmlFor="da-o"><Select id="da-o" value={f.ownerSeat || undefined} options={seats} onChange={set('ownerSeat')} /></Field>
        <div className="md:col-span-2"><Field label="Mục đích xử lý" htmlFor="da-p"><Textarea id="da-p" rows={2} value={f.purpose} disabled={!canEdit} onChange={(e) => set('purpose')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Loại dữ liệu cá nhân" htmlFor="da-c"><MultiSelect id="da-c" value={f.dataCategories} options={CATEGORIES} disabled={!canEdit} onChange={set('dataCategories')} /></Field></div>
        <div className="md:col-span-2"><Checkbox checked={f.sensitive} disabled={!canEdit} onChange={set('sensitive')}>Có dữ liệu cá nhân nhạy cảm</Checkbox></div>
        <div className="md:col-span-2"><Field label="Cơ sở xử lý" htmlFor="da-b"><SuggestInput id="da-b" value={f.legalBasis} options={BASES} disabled={!canEdit} onChange={set('legalBasis')} /></Field></div>
        <Field label="Bên xử lý (đối tác)" htmlFor="da-r"><Input id="da-r" value={f.processor} disabled={!canEdit} onChange={(e) => set('processor')(e.target.value)} /></Field>
        <Field label="Thời hạn lưu" htmlFor="da-l"><Input id="da-l" value={f.retention} disabled={!canEdit} onChange={(e) => set('retention')(e.target.value)} placeholder="5 năm sau khi thanh lý hợp đồng" /></Field>
        {software && <Field label="Bản quyền, hợp đồng dịch vụ đến" htmlFor="da-u"><DatePicker id="da-u" value={f.licenceUntil} disabled={!canEdit} onChange={set('licenceUntil')} clearable /></Field>}
        <div className="md:col-span-2"><Field label="Nghĩa vụ pháp lý, khuyến nghị" htmlFor="da-n"><Textarea id="da-n" rows={3} value={f.obligations} disabled={!canEdit} onChange={(e) => set('obligations')(e.target.value)} placeholder="Thông báo xử lý, lấy sự đồng ý, lập hồ sơ đánh giá tác động…" /></Field></div>
      </div>
    </RecordSheet>
  );
}

function AssessmentForm({ x, kinds, activities, canEdit, onDone }: { x: Assessment | null; kinds: Record<string, string>; activities: Option[]; canEdit: boolean; onDone: () => void }) {
  const [f, setF] = useState({ activityId: x?.activityId ?? '', kind: x?.kind ?? 'PROCESSING', submittedOn: x?.submittedOn ?? '', findings: x?.findings ?? '' });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = () => api(x ? `/api/legal/data-assessments/${x.id}` : '/api/legal/data-assessments', { method: x ? 'PATCH' : 'POST', body: { ...f, submittedOn: f.submittedOn || null } });
  return (
    <RecordSheet title={x ? `Đánh giá · ${x.activity.title}` : 'Thêm hồ sơ đánh giá tác động'} size="lg" readOnly={!canEdit} canSave={!!f.activityId} onSave={save} saved="Đã lưu hồ sơ đánh giá" onDone={onDone}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Hoạt động xử lý" htmlFor="as-a"><Select id="as-a" value={f.activityId || undefined} options={activities} onChange={set('activityId')} /></Field></div>
        <Field label="Loại" htmlFor="as-k"><Select id="as-k" value={f.kind} options={opts(kinds)} onChange={set('kind')} /></Field>
        <Field label="Ngày nộp cơ quan" htmlFor="as-d"><DatePicker id="as-d" value={f.submittedOn} disabled={!canEdit} onChange={set('submittedOn')} clearable /></Field>
        <div className="md:col-span-2"><Field label="Tóm tắt phát hiện" htmlFor="as-f"><Textarea id="as-f" rows={4} value={f.findings} disabled={!canEdit} onChange={(e) => set('findings')(e.target.value)} /></Field></div>
      </div>
      {x && <div className="mt-4"><Attachments ownerType="dataassessment" ownerId={x.id} canEdit={canEdit} /></div>}
    </RecordSheet>
  );
}

function IncidentForm({ x, statuses, activities, canEdit, onDone }: { x: Incident | null; statuses: Record<string, string>; activities: Option[]; canEdit: boolean; onDone: () => void }) {
  const entities = useEntities();
  const [f, setF] = useState({
    entityCode: x?.entityCode ?? '', activityId: x?.activityId ?? '', occurredAt: local(x?.occurredAt ?? null), detectedAt: local(x?.detectedAt ?? null), description: x?.description ?? '',
    affected: x?.affected === null || x?.affected === undefined ? '' : String(x.affected), status: x?.status ?? 'NEW', agencyNotifiedAt: local(x?.agencyNotifiedAt ?? null), subjectsNotifiedAt: local(x?.subjectsNotifiedAt ?? null),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = () => api(x ? `/api/legal/data-incidents/${x.id}` : '/api/legal/data-incidents', {
    method: x ? 'PATCH' : 'POST',
    body: {
      entityCode: f.entityCode || null, activityId: f.activityId || null, occurredAt: toIso(f.occurredAt), detectedAt: toIso(f.detectedAt), description: f.description,
      affected: f.affected === '' ? null : Number(f.affected), status: f.status, agencyNotifiedAt: toIso(f.agencyNotifiedAt), subjectsNotifiedAt: toIso(f.subjectsNotifiedAt),
    },
  });
  return (
    <RecordSheet title={x ? `Sự cố ${x.code}` : 'Ghi nhận sự cố dữ liệu cá nhân'} description="Báo cơ quan chuyên trách trong 72 giờ kể từ khi phát hiện" size="lg" readOnly={!canEdit}
      canSave={!!f.detectedAt && f.description.trim().length >= 5} onSave={save} saved="Đã lưu sự cố" onDone={onDone}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="in-e"><Select id="in-e" value={f.entityCode || undefined} options={entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Hoạt động liên quan" htmlFor="in-a"><Select id="in-a" value={f.activityId || undefined} options={activities} onChange={set('activityId')} /></Field>
        <Field label="Xảy ra lúc" htmlFor="in-o"><DateTimePicker id="in-o" value={f.occurredAt} disabled={!canEdit} onChange={set('occurredAt')} clearable /></Field>
        <Field label="Phát hiện lúc" htmlFor="in-d"><DateTimePicker id="in-d" value={f.detectedAt} disabled={!canEdit} onChange={set('detectedAt')} /></Field>
        <div className="md:col-span-2"><Field label="Mô tả" htmlFor="in-m"><Textarea id="in-m" rows={3} value={f.description} disabled={!canEdit} onChange={(e) => set('description')(e.target.value)} /></Field></div>
        <Field label="Số chủ thể bị ảnh hưởng (ước)" htmlFor="in-n"><Input id="in-n" inputMode="numeric" value={f.affected} disabled={!canEdit} onChange={(e) => set('affected')(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Trạng thái" htmlFor="in-s"><Select id="in-s" value={f.status} options={opts(statuses)} onChange={set('status')} /></Field>
        <Field label="Đã báo cơ quan lúc" htmlFor="in-g"><DateTimePicker id="in-g" value={f.agencyNotifiedAt} disabled={!canEdit} onChange={set('agencyNotifiedAt')} clearable /></Field>
        <Field label="Đã báo chủ thể lúc" htmlFor="in-j"><DateTimePicker id="in-j" value={f.subjectsNotifiedAt} disabled={!canEdit} onChange={set('subjectsNotifiedAt')} clearable /></Field>
      </div>
      {x && <div className="mt-4"><Attachments ownerType="dataincident" ownerId={x.id} canEdit={canEdit} /></div>}
    </RecordSheet>
  );
}

interface CheckData {
  canEdit: boolean; ai: boolean; requirements: Record<string, { label: string; kinds: string[] }>; results: Record<string, string>;
  activities: { id: string; code: string; title: string; kind: string; kindLabel: string; aiLevel: string | null; aiLevelLabel: string | null; aiFindings: string; aiAt: string | null }[];
  checks: { activityId: string; requirement: string; result: string; note: string; aiResult: string | null; aiNote: string; checkedBy: string | null }[];
}
const MARK: Record<string, { text: string; tone: Tone }> = { YES: { text: '✔', tone: 'success' }, NO: { text: '✕', tone: 'danger' }, UNKNOWN: { text: '?', tone: 'warning' }, NA: { text: '—', tone: 'neutral' } };

/** CTG One «Checklist đã duyệt»: requirements of Luật 91/2025/QH15 against each system — the person's mark, the AI's beside it. */
function Checklist() {
  const { data, reload } = useData<CheckData>('/api/legal/data-checklist');
  const [activityId, setActivityId] = useState('');
  if (!data) return <Skeleton className="h-64" />;
  const a = data.activities.find((x) => x.id === activityId) ?? data.activities[0];
  if (!a) return <p className="text-sm text-muted">Chưa có hoạt động xử lý dữ liệu nào đang dùng.</p>;
  const rows = Object.entries(data.requirements).filter(([, r]) => r.kinds.includes(a.kind)).map(([key, r]) => ({ key, label: r.label, ...(data.checks.find((c) => c.activityId === a.id && c.requirement === key) ?? { result: '', note: '', aiResult: null, aiNote: '', checkedBy: null }) }));
  const save = async (requirement: string, result: string) => { if (await run(() => api('/api/legal/data-checks', { method: 'POST', body: { activityId: a.id, requirement, result } }), 'Đã ghi kết quả')) reload(); };
  const aiCheck = async () => { if (await run(() => api(`/api/legal/data-activities/${a.id}/ai-check`, { method: 'POST' }), 'AI đã đối chiếu — kết quả chưa xác minh')) reload(); };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-80"><Field label="Hệ thống / hoạt động" htmlFor="ck-a"><Select id="ck-a" value={a.id} options={data.activities.map((x) => ({ value: x.id, label: `${x.code} – ${x.title}` }))} onChange={setActivityId} /></Field></div>
        {data.canEdit && <AiButton ready={!!data.ai} onClick={aiCheck}>AI phát hiện</AiButton>}
        {a.aiLevel && <span className="text-sm">AI đánh giá mức <Badge tone={AI_TONE[a.aiLevel]}>{a.aiLevelLabel}</Badge>{a.aiAt && <span className="text-xs text-muted"> · {new Date(a.aiAt).toLocaleString('vi-VN')}</span>}</span>}
      </div>
      {a.aiFindings && <p className="whitespace-pre-wrap rounded-lg bg-violet-soft px-3 py-2 text-sm">{a.aiFindings}</p>}
      {/* short list: a dozen requirements of one system */}
      <DataTable
        columns={[
          { id: 'req', header: 'Yêu cầu', value: (r) => r.label },
          { id: 'ai', header: 'AI (chưa xác minh)', cell: (r) => (r.aiResult ? <div><Badge tone={MARK[r.aiResult]?.tone}>{MARK[r.aiResult]?.text} {data.results[r.aiResult]}</Badge>{r.aiNote && <div className="text-xs text-muted">{r.aiNote}</div>}</div> : <span className="text-muted">—</span>) },
          { id: 'res', header: 'Kết luận Pháp chế', kind: 'status', cell: (r) => (r.result ? <div><Badge tone={MARK[r.result]?.tone}>{MARK[r.result]?.text} {data.results[r.result]}</Badge>{r.checkedBy && <div className="text-xs text-muted">{r.checkedBy}</div>}</div> : <Badge tone="neutral">Chưa kiểm</Badge>), value: (r) => (r.result ? data.results[r.result] : 'Chưa kiểm') },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (data.canEdit ? <div className="w-40" onClick={(e) => e.stopPropagation()}><Select id={`ck-${r.key}`} value="" options={Object.entries(data.results).map(([value, label]) => ({ value, label }))} onChange={(v) => v && save(r.key, v)} placeholder="Ghi kết luận…" /></div> : null) },
        ]}
        rows={rows} rowKey={(r) => r.key} emptyText="Không có yêu cầu nào cho loại hoạt động này" />
    </div>
  );
}
