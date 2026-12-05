'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, RowActions, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, toast, useData, type Option, type Tone } from '@home/ui';
import { AlarmClock, BadgeCheck, Ban, FileBadge, Pencil, Plus, ShieldX, Upload } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { FileLink } from '@/components/file-link';
import { Line, run, todayVn } from '@/lib/legal-office';
import { loadPeople, loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Lic {
  id: string; code: string | null; kind: string; kindLabel: string; licenceType: string | null; typeLabel: string | null; name: string; entityCode: string | null; entity: string | null; number: string; issuer: string;
  issuedOn: string | null; validFrom: string | null; expiresOn: string | null; revokedOn: string | null; ownerSeat: string; owner: string; keeper: string; revoked: boolean; note: string; conditionsText: string;
  expiry: string; files: number; verified: boolean; conditions: number; notMet: number; unassessed: number;
}
interface ListData { canEdit: boolean; canVerify: boolean; kinds: Record<string, string>; types: Record<string, string>; expiry: Record<string, string>; conditionStatus: Record<string, string>; entities: Option[]; items: Lic[] }
interface Ev { id: string; description: string; validTo: string | null; result: string; resultLabel: string; live: boolean; by: string; checkedBy: string | null; files: { id: string; name: string }[]; certificate: { code: string; verified: boolean } | null }
interface Cond { id: string; def: { code: string } | null; title: string; kind: string; evidenceRequired: string; basis: string; state: string; stateLabel: string; nextReviewOn: string | null; note: string; evidence: Ev[] }
interface Detail extends Omit<Lic, 'conditions'> { verifiedBy: string | null; verifiedAt: string | null; versionNo: number; pending: Record<string, unknown> | null; history: { versionNo: number; at: string }[]; conditions: Cond[]; can: { edit: boolean; verify: boolean; discard: boolean; revoke: boolean; conditions: boolean } }

const LICENCE_KINDS = ['LICENSE', 'CERTIFICATE', 'REGISTRATION'];
const EXPIRY_TONE: Record<string, Tone> = { VALID: 'success', SOON: 'warning', EXPIRED: 'danger', NO_END: 'info', REVOKED: 'danger' };
const STATE_TONE: Record<string, Tone> = { UNASSESSED: 'warning', MET: 'success', NOT_MET: 'danger', EVIDENCE_EXPIRED: 'danger', NA: 'neutral' };
type Filter = 'all' | 'SOON' | 'EXPIRED' | 'notMet';

/** CTG One SCR-P04-04 «Giấy phép & điều kiện»: licences, their expiry and the conditions they must keep meeting. */
export function LicencesScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<ListData>('/api/legal/licences');
  const [tab, setTab] = useState<'licences' | 'other' | 'people' | 'catalogue'>('licences');
  const [filter, setFilter] = useState<Filter>('all');
  const [entity, setEntity] = useState('');
  const [editing, setEditing] = useState<Lic | 'new' | null>(null);
  const openId = params.get('mo');
  const rows = useMemo(() => (data?.items ?? []).filter((r) => (tab === 'licences') === LICENCE_KINDS.includes(r.kind)).filter((r) => !entity || r.entityCode === entity)
    .filter((r) => filter === 'all' || (filter === 'notMet' ? r.notMet > 0 : !r.revoked && r.expiry === filter)), [data, tab, entity, filter]);
  if (!data) return <><PageHeader title="Giấy phép & điều kiện" /><Skeleton className="h-96" /></>;
  const live = data.items.filter((r) => LICENCE_KINDS.includes(r.kind) && !r.revoked);
  const card = (f: Filter) => () => { setTab('licences'); setFilter(filter === f ? 'all' : f); };
  const show = (r: Lic) => router.push(`/giay-phep?mo=${r.id}`);
  return (
    <>
      <PageHeader title="Giấy phép & điều kiện" actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm giấy phép</Button> : undefined} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Giấy phép hiện hành" value={String(live.length)} icon={FileBadge} tone="neutral" onClick={card('all')} active={filter === 'all'} />
        <StatCard label="Sắp hết hạn" value={String(live.filter((r) => r.expiry === 'SOON').length)} hint={`${live.filter((r) => r.expiry === 'SOON' && !r.verified).length} chờ xác minh`} icon={AlarmClock} tone="warning" onClick={card('SOON')} active={filter === 'SOON'} />
        <StatCard label="Hết hạn" value={String(live.filter((r) => r.expiry === 'EXPIRED').length)} icon={ShieldX} tone="danger" onClick={card('EXPIRED')} active={filter === 'EXPIRED'} />
        <StatCard label="Có điều kiện không đáp ứng" value={String(live.filter((r) => r.notMet > 0).length)} hint="Có tệp chưa phải đáp ứng" icon={Ban} tone="danger" onClick={card('notMet')} active={filter === 'notMet'} />
      </div>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'licences', label: 'Giấy phép', count: data.items.filter((r) => LICENCE_KINDS.includes(r.kind)).length },
        { value: 'people', label: 'Chứng chỉ cá nhân' },
        { value: 'catalogue', label: 'Danh mục điều kiện' },
        { value: 'other', label: 'Con dấu, quy chế & hồ sơ khác', count: data.items.filter((r) => !LICENCE_KINDS.includes(r.kind)).length },
      ]} />
      {tab === 'people' && <Certificates />}
      {tab === 'catalogue' && <Catalogue />}
      {(tab === 'licences' || tab === 'other') && <DataTable
        actions={<div className="w-56"><Select id="lf-entity" value={entity} options={[{ value: '', label: 'Mọi pháp nhân' }, ...data.entities]} onChange={setEntity} placeholder="Mọi pháp nhân" /></div>}
        columns={[
          { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code ?? '' },
          { id: 'entity', header: 'Pháp nhân', value: (r) => r.entityCode ?? '' },
          { id: 'type', header: 'Loại', value: (r) => r.typeLabel ?? r.kindLabel },
          { id: 'number', header: 'Số', value: (r) => r.number },
          { id: 'name', header: 'Tên giấy phép', cell: (r) => <div className="font-medium text-navy">{r.name}</div>, value: (r) => r.name },
          { id: 'to', header: 'Hạn', value: (r) => (r.expiresOn ? vnDate(r.expiresOn) : 'Không thời hạn') },
          { id: 'exp', header: 'Tình trạng hạn', kind: 'status', cell: (r) => <Badge tone={EXPIRY_TONE[r.expiry]}>{data.expiry[r.expiry]}</Badge>, value: (r) => data.expiry[r.expiry] },
          { id: 'cond', header: 'Điều kiện', cell: (r) => (r.conditions ? <span className="whitespace-nowrap">{r.conditions}{r.notMet > 0 && <span className="ml-1 text-xs text-danger">· {r.notMet} không đáp ứng</span>}{r.unassessed > 0 && <span className="ml-1 text-xs text-warning">· {r.unassessed} chưa đánh giá</span>}</span> : <span className="text-muted">—</span>) },
          { id: 'file', header: 'Tệp gốc', cell: (r) => <Badge tone={r.files ? 'info' : 'warning'}>{r.files ? 'Có' : 'Thiếu'}</Badge>, value: (r) => (r.files ? 'Có' : 'Thiếu') },
          { id: 'ver', header: 'Xác minh', kind: 'status', cell: (r) => <Badge tone={r.verified ? 'success' : 'warning'}>{r.verified ? 'Đã xác minh' : 'Chờ xác minh'}</Badge>, value: (r) => (r.verified ? 'Đã xác minh' : 'Chờ xác minh') },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              <RowAction label="Mở giấy phép" icon={<FileBadge />} onClick={() => show(r)} />
              {data.canEdit && !r.revoked && <RowActions onEdit={() => setEditing(r)} onDelete={() => api(`/api/legal/records/${r.id}`, { method: 'DELETE' })} deleteQuestion="Xoá giấy phép này?" onDeleted={reload} />}
            </span>
          ) },
        ]}
        rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={show} emptyText="Chưa có giấy phép nào" />}
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/giay-phep')}>
        {openId && <LicenceSheet id={openId} onEdit={(r) => setEditing(r)} onChanged={reload} />}
      </Sheet>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <LicenceForm row={editing === 'new' ? null : editing} lists={data} onDone={(id) => { setEditing(null); reload(); if (id) router.push(`/giay-phep?mo=${id}`); }} />}
      </Dialog>
    </>
  );
}

function LicenceSheet({ id, onEdit, onChanged }: { id: string; onEdit: (r: Lic) => void; onChanged: () => void }) {
  const { data: d, reload } = useData<Detail>(`/api/legal/licences/${id}`);
  const [adding, setAdding] = useState(false);
  const [proof, setProof] = useState<Cond | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokedOn, setRevokedOn] = useState(todayVn());
  if (!d) return <SheetContent title="Giấy phép"><Skeleton className="h-64" /></SheetContent>;
  const refresh = () => { reload(); onChanged(); };
  const post = async (path: string, ok: string, body?: object) => { if (await run(() => api(`/api/legal/licences/${path}`, { method: 'POST', body }), ok)) refresh(); };
  return (
    <SheetContent title={`${d.code ?? ''} — ${d.name}`} description="«Đáp ứng» chỉ đặt được khi có bằng chứng hợp lệ, còn hạn, đã được người khác kiểm — có tệp chưa phải là đáp ứng." size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        {d.can.edit && <Button onClick={() => onEdit(d as unknown as Lic)}><Pencil />Sửa</Button>}
        {d.can.revoke && <Button variant="danger" onClick={() => setRevoking(true)}><Ban />Thu hồi</Button>}
        {d.can.discard && <Button onClick={() => post(`${id}/version/discard`, 'Đã bỏ phiên bản đang soạn')}>Bỏ phiên bản mới</Button>}
        {d.can.verify && <Button variant="primary" onClick={() => post(`${id}/verify`, d.pending ? `Đã xác minh phiên bản ${d.versionNo + 1}` : 'Đã xác minh giấy phép')}><BadgeCheck />{d.pending ? 'Xác minh phiên bản mới' : 'Xác minh'}</Button>}
      </div>}>
      <div className="flex flex-col gap-4">
        {d.pending && <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">Đang soạn phiên bản {d.versionNo + 1}{typeof d.pending.name === 'string' ? ` («${d.pending.name}»${d.pending.expiresOn ? `, hạn ${vnDate(String(d.pending.expiresOn))}` : ''})` : ''} — phiên bản {d.versionNo} đã xác minh vẫn là căn cứ tới khi Trưởng phòng xác minh phiên bản mới.</p>}
        {d.history.length > 0 && <p className="text-xs text-muted">Phiên bản {d.versionNo}; các bản trước: {d.history.map((h) => `phiên bản ${h.versionNo} (đến ${new Date(h.at).toLocaleDateString('vi-VN')})`).join(', ')}.</p>}
        <div className="flex flex-wrap gap-2">
          <Badge tone={d.verifiedAt ? 'success' : 'warning'}>{d.verifiedAt ? 'Đã xác minh' : 'Chờ xác minh'}</Badge>
          <Badge tone={EXPIRY_TONE[d.expiry]}>{{ VALID: 'Còn hạn', SOON: 'Sắp hết hạn', EXPIRED: 'Hết hạn', NO_END: 'Không thời hạn', REVOKED: 'Đã thu hồi' }[d.expiry]}</Badge>
        </div>
        <Card><CardContent>
          <Line label="Pháp nhân">{d.entityCode ?? '—'}</Line>
          <Line label="Loại">{d.typeLabel ?? d.kindLabel}</Line>
          <Line label="Số giấy phép">{d.number || '—'}</Line>
          <Line label="Cơ quan cấp">{d.issuer || '—'}</Line>
          <Line label="Ngày cấp">{d.issuedOn ? vnDate(d.issuedOn) : '—'}</Line>
          <Line label="Hiệu lực">{`${d.validFrom ? vnDate(d.validFrom) : '—'} – ${d.expiresOn ? vnDate(d.expiresOn) : 'không thời hạn'}`}</Line>
          {d.revokedOn && <Line label="Thu hồi">{vnDate(d.revokedOn)}</Line>}
          <Line label="Người giữ bản gốc, con dấu">{d.keeper || '—'}</Line>
          <Line label="Người xác minh">{d.verifiedBy ? `${d.verifiedBy} · ${vnDate(d.verifiedAt!.slice(0, 10))}` : 'Chưa xác minh'}</Line>
          {d.conditionsText && <p className="mt-2 whitespace-pre-wrap text-sm"><span className="text-muted">Điều kiện ghi trên giấy phép: </span>{d.conditionsText}</p>}
        </CardContent></Card>
        <Card><CardHeader title="Tệp gốc" /><CardContent><Attachments ownerType="legalrecord" ownerId={d.id} canEdit={d.can.edit} onChange={onChanged} /></CardContent></Card>
        <Card>
          <CardHeader title="Điều kiện duy trì & bằng chứng" actions={d.can.conditions ? <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm điều kiện</Button> : undefined} />
          <CardContent className="flex flex-col gap-3">
            {!d.conditions.length && <p className="text-sm text-muted">Chưa gắn điều kiện duy trì.</p>}
            {d.conditions.map((c) => (
              <div key={c.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1 font-medium">{c.title}{c.def && <span className="ml-2 text-xs font-normal text-muted">{c.def.code}</span>}</span>
                  <Badge tone={c.kind === 'MANDATORY' ? 'violet' : 'neutral'}>{c.kind === 'MANDATORY' ? 'Bắt buộc' : 'Nội bộ'}</Badge>
                  <Badge tone={STATE_TONE[c.state]}>{c.stateLabel}</Badge>
                </div>
                <div className="mt-1 text-xs text-muted">Bằng chứng cần có: {c.evidenceRequired}{c.basis ? ` · Căn cứ: ${c.basis}` : ''}{c.nextReviewOn ? ` · Rà soát lại ${vnDate(c.nextReviewOn)}` : ''}</div>
                {c.state === 'EVIDENCE_EXPIRED' && <p className="mt-1 text-xs font-medium text-danger">Bằng chứng hợp lệ đã hết hạn — cần nộp bằng chứng mới và kiểm lại.</p>}
                <div className="mt-2 flex flex-col gap-1">
                  {c.evidence.map((e) => (
                    <div key={e.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={e.result === 'VALID' ? 'success' : e.result === 'INVALID' ? 'danger' : 'warning'}>{e.resultLabel}</Badge>
                      {e.result === 'VALID' && !e.live && <Badge tone="danger">Hết hạn</Badge>}
                      {e.certificate && <Badge tone={e.certificate.verified ? 'info' : 'warning'}>{e.certificate.verified ? `Chứng chỉ ${e.certificate.code}` : `Chứng chỉ ${e.certificate.code} chưa xác minh`}</Badge>}
                      <span className="flex-1">{e.description}{e.validTo ? ` (hạn ${vnDate(e.validTo)})` : ''}</span>
                      {e.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} />)}
                      <span className="text-xs text-muted">{e.by}{e.checkedBy ? ` · kiểm: ${e.checkedBy}` : ''}</span>
                      {d.can.conditions && e.result === 'UNCHECKED' && <>
                        <Button size="sm" onClick={() => post(`evidence/${e.id}/check`, 'Đã kiểm bằng chứng', { result: 'VALID' })}>Hợp lệ</Button>
                        <Button size="sm" onClick={() => post(`evidence/${e.id}/check`, 'Đã kiểm bằng chứng', { result: 'INVALID' })}>Không hợp lệ</Button>
                      </>}
                    </div>
                  ))}
                </div>
                {d.can.conditions && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button size="sm" onClick={() => setProof(c)}><Upload />Nộp bằng chứng</Button>
                    <div className="w-48"><Select id={`cs-${c.id}`} value="" options={Object.entries({ UNASSESSED: 'Chưa đánh giá', MET: 'Đáp ứng', NOT_MET: 'Không đáp ứng', NA: 'Không áp dụng' }).filter(([k]) => k !== c.state).map(([value, label]) => ({ value, label }))} onChange={(v) => v && post(`conditions/${c.id}/status`, 'Đã cập nhật trạng thái điều kiện', { status: v })} placeholder="Đặt trạng thái…" /></div>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
      <Dialog open={revoking} onOpenChange={setRevoking}>
        {revoking && (
          <DialogContent title="Thu hồi giấy phép" footer={<Button variant="danger" disabled={!revokedOn} onClick={async () => { setRevoking(false); await post(`${id}/revoke`, 'Đã ghi thu hồi', { revokedOn }); }}><Ban />Ghi thu hồi</Button>}>
            <Field label="Ngày thu hồi" htmlFor="rv"><DatePicker id="rv" value={revokedOn} onChange={setRevokedOn} /></Field>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <ConditionForm recordId={d.id} licenceType={d.licenceType} onDone={() => { setAdding(false); refresh(); }} />}</Dialog>
      <Dialog open={!!proof} onOpenChange={(v) => !v && setProof(null)}>{proof && <EvidenceForm cond={proof} onDone={() => { setProof(null); refresh(); }} />}</Dialog>
    </SheetContent>
  );
}

function LicenceForm({ row, lists, onDone }: { row: Lic | null; lists: ListData; onDone: (id?: string) => void }) {
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  const [f, setF] = useState({
    kind: row?.kind ?? 'LICENSE', licenceType: row?.licenceType ?? 'REAL_ESTATE', name: row?.name ?? '', entityCode: row?.entityCode ?? '', number: row?.number ?? '', issuer: row?.issuer ?? '',
    issuedOn: row?.issuedOn ?? '', validFrom: row?.validFrom ?? '', expiresOn: row?.expiresOn ?? '', ownerSeat: row?.ownerSeat ?? 'HOME-ADM-02', keeper: row?.keeper ?? '', conditionsText: row?.conditionsText ?? '', note: row?.note ?? '',
  });
  const [noEnd, setNoEnd] = useState(!!row && !row.expiresOn);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    let id = row?.id;
    const body = { ...f, licenceType: LICENCE_KINDS.includes(f.kind) ? f.licenceType : null, entityCode: f.entityCode || null, issuedOn: f.issuedOn || null, validFrom: f.validFrom || null, expiresOn: noEnd ? null : f.expiresOn || null };
    const ok = await run(async () => {
      const r = await api<{ id: string; pending?: boolean }>(row ? `/api/legal/licences/${row.id}` : '/api/legal/licences', { method: row ? 'PATCH' : 'POST', body });
      id = r.id;
      toast.success(r.pending ? 'Đã lập phiên bản mới — chờ xác minh; bản đã xác minh vẫn là căn cứ.' : row ? 'Đã lưu giấy phép' : 'Đã thêm giấy phép — gắn tệp gốc rồi chờ xác minh');
    });
    if (ok) onDone(row ? undefined : id);
  };
  return (
    <DialogContent title={row ? 'Sửa giấy phép' : 'Thêm giấy phép'} description={row?.verified ? 'Giấy phép đã xác minh — lưu thay đổi sẽ chờ xác minh lại.' : undefined} size="lg" footer={<Button variant="primary" disabled={f.name.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="le"><Select id="le" value={f.entityCode} options={lists.entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Nhóm hồ sơ" htmlFor="lk"><Select id="lk" value={f.kind} options={Object.entries(lists.kinds).map(([value, label]) => ({ value, label }))} onChange={set('kind')} /></Field>
        {LICENCE_KINDS.includes(f.kind) && <Field label="Loại giấy phép" htmlFor="lt"><Select id="lt" value={f.licenceType} options={Object.entries(lists.types).map(([value, label]) => ({ value, label }))} onChange={set('licenceType')} /></Field>}
        <Field label="Số giấy phép" htmlFor="ln"><Input id="ln" value={f.number} onChange={(e) => set('number')(e.target.value)} /></Field>
        <div className="md:col-span-2"><Field label="Tên giấy phép" htmlFor="lm"><Input id="lm" value={f.name} onChange={(e) => set('name')(e.target.value)} /></Field></div>
        <Field label="Cơ quan cấp" htmlFor="li"><Input id="li" value={f.issuer} onChange={(e) => set('issuer')(e.target.value)} /></Field>
        <Field label="Ngày cấp" htmlFor="lio"><DatePicker id="lio" value={f.issuedOn} onChange={set('issuedOn')} /></Field>
        <Field label="Hiệu lực từ" htmlFor="lvf"><DatePicker id="lvf" value={f.validFrom} onChange={set('validFrom')} /></Field>
        <div className="flex flex-col gap-1">
          <Field label="Thời hạn đến" htmlFor="lvt"><DatePicker id="lvt" value={f.expiresOn} onChange={set('expiresOn')} disabled={noEnd} /></Field>
          <Checkbox checked={noEnd} onChange={setNoEnd}>Không thời hạn</Checkbox>
        </div>
        <Field label="Người phụ trách" htmlFor="lo"><Select id="lo" value={f.ownerSeat} options={seats} onChange={set('ownerSeat')} /></Field>
        <Field label="Người giữ bản gốc, con dấu" htmlFor="lkp"><Input id="lkp" value={f.keeper} onChange={(e) => set('keeper')(e.target.value)} /></Field>
        <div className="md:col-span-2"><Field label="Điều kiện ghi trên giấy phép" htmlFor="lc"><Textarea id="lc" rows={3} value={f.conditionsText} onChange={(e) => set('conditionsText')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Ghi chú" htmlFor="lnt"><Textarea id="lnt" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

const KIND_OPTIONS = [{ value: 'MANDATORY', label: 'Bắt buộc (pháp luật)' }, { value: 'INTERNAL', label: 'Tiêu chuẩn nội bộ' }];
interface Def { id: string; code: string; title: string; kind: string; licenceTypes: string[]; typeLabels: string[]; evidenceRequired: string; basis: string; reviewMonths: number | null; active: boolean; used: number }

function ConditionForm({ recordId, licenceType, onDone }: { recordId: string; licenceType: string | null; onDone: () => void }) {
  const [f, setF] = useState({ defId: '', title: '', kind: 'MANDATORY', evidenceRequired: '', basis: '', nextReviewOn: '', note: '' });
  const { data: cat } = useData<{ items: Def[] }>('/api/legal/condition-catalogue');
  const defs = (cat?.items ?? []).filter((d) => d.active && (!d.licenceTypes.length || (!!licenceType && d.licenceTypes.includes(licenceType))));
  const def = defs.find((d) => d.id === f.defId);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { if (await run(() => api(`/api/legal/licences/${recordId}/conditions`, { method: 'POST', body: { ...f, defId: f.defId || null, nextReviewOn: f.nextReviewOn || null } }), 'Đã gắn điều kiện — trạng thái «Chưa đánh giá»')) onDone(); };
  return (
    <DialogContent title="Thêm điều kiện duy trì" description="Lấy từ danh mục điều kiện dùng chung, hoặc ghi riêng cho giấy phép này." footer={<Button variant="primary" disabled={!def && (f.title.trim().length < 2 || f.evidenceRequired.trim().length < 2)} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Lấy từ danh mục" htmlFor="cd"><Select id="cd" value={f.defId} options={[{ value: '', label: 'Ghi riêng cho giấy phép này' }, ...defs.map((d) => ({ value: d.id, label: d.title, hint: d.code }))]} onChange={set('defId')} /></Field></div>
        {def ? (
          <div className="md:col-span-2 text-sm">
            <Line label="Loại">{def.kind === 'MANDATORY' ? 'Bắt buộc (pháp luật)' : 'Tiêu chuẩn nội bộ'}</Line>
            <Line label="Bằng chứng cần có">{def.evidenceRequired}</Line>
            {def.basis && <Line label="Căn cứ">{def.basis}</Line>}
            {def.reviewMonths && <Line label="Chu kỳ rà soát">{def.reviewMonths} tháng</Line>}
          </div>
        ) : <>
          <div className="md:col-span-2"><Field label="Tên điều kiện" htmlFor="ct"><Input id="ct" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
          <Field label="Loại" htmlFor="ck"><Select id="ck" value={f.kind} options={KIND_OPTIONS} onChange={set('kind')} /></Field>
          <Field label="Căn cứ" htmlFor="cb"><Input id="cb" value={f.basis} onChange={(e) => set('basis')(e.target.value)} /></Field>
          <div className="md:col-span-2"><Field label="Bằng chứng cần có" htmlFor="ce"><Textarea id="ce" rows={2} value={f.evidenceRequired} onChange={(e) => set('evidenceRequired')(e.target.value)} /></Field></div>
        </>}
        <Field label="Rà soát lại ngày" htmlFor="cr"><DatePicker id="cr" value={f.nextReviewOn} onChange={set('nextReviewOn')} /></Field>
        <Field label="Ghi chú" htmlFor="cn"><Input id="cn" value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

/** A file, or a personal certificate of the register (its validity and verification then carry the evidence). */
function EvidenceForm({ cond, onDone }: { cond: Cond; onDone: () => void }) {
  const [f, setF] = useState({ description: '', validTo: '', certificateId: '' });
  const [files, setFiles] = useState<File[]>([]);
  const { data: certs } = useData<{ items: Cert[] }>('/api/legal/certificates');
  const usable = (certs?.items ?? []).filter((c) => c.expiry !== 'EXPIRED');
  const cert = usable.find((c) => c.id === f.certificateId);
  const save = async () => {
    let id = '';
    if (!(await run(async () => { id = (await api<{ id: string }>(`/api/legal/licences/conditions/${cond.id}/evidence`, { method: 'POST', body: { ...f, validTo: f.validTo || null, certificateId: f.certificateId || null } })).id; }, 'Đã nộp bằng chứng — chờ kiểm (chưa làm điều kiện «Đáp ứng»)'))) return;
    await uploadPending('legalevidence', id, files);
    onDone();
  };
  return (
    <DialogContent title="Nộp bằng chứng duy trì" description={`${cond.title} — cần: ${cond.evidenceRequired}`} footer={<Button variant="primary" disabled={cert ? false : f.description.trim().length < 2 || !files.length} onClick={save}><Upload />Nộp</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Chứng chỉ cá nhân làm bằng chứng" htmlFor="ec"><Select id="ec" value={f.certificateId} options={[{ value: '', label: 'Không — nộp tệp' }, ...usable.map((c) => ({ value: c.id, label: `${c.code} · ${c.certType} · ${c.holderName}${c.verifiedAt ? '' : ' (chưa xác minh)'}` }))]} onChange={(v) => setF((x) => ({ ...x, certificateId: v }))} /></Field>
        <Field label="Mô tả bằng chứng" htmlFor="ed"><Input id="ed" value={f.description} placeholder={cert ? `${cert.certType} — ${cert.holderName}` : ''} onChange={(e) => setF((x) => ({ ...x, description: e.target.value }))} /></Field>
        {cert ? <Line label="Hiệu lực theo chứng chỉ">{cert.validTo ? vnDate(cert.validTo) : 'Không thời hạn'}</Line> : <Field label="Bằng chứng có hiệu lực đến" htmlFor="ev"><DatePicker id="ev" value={f.validTo} onChange={(v) => setF((x) => ({ ...x, validTo: v }))} /></Field>}
        <Field label="Tệp" htmlFor="ef"><PendingFiles id="ef" files={files} onChange={setFiles} /></Field>
      </div>
    </DialogContent>
  );
}

interface Cert { id: string; code: string; holderId: string | null; holderName: string; certType: string; certNo: string; gradeScope: string; issuer: string; issuedOn: string | null; validTo: string | null; note: string; verifiedAt: string | null; verifiedBy: string | null; createdById: string; expiry: string }

/** CTG One «Chứng chỉ cá nhân»: practising certificates of the Khối's people, their expiry and verification. */
function Certificates() {
  const { data, reload } = useData<{ canEdit: boolean; canVerify: boolean; items: Cert[] }>('/api/legal/certificates');
  const [open, setOpen] = useState<Cert | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  return (
    <>
      <DataTable
        actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm chứng chỉ</Button> : undefined}
        columns={[
          { id: 'code', header: 'Mã', kind: 'code', value: (c) => c.code },
          { id: 'holder', header: 'Nhân sự', value: (c) => c.holderName },
          { id: 'type', header: 'Loại chứng chỉ', value: (c) => c.certType },
          { id: 'no', header: 'Số', value: (c) => c.certNo },
          { id: 'grade', header: 'Hạng / phạm vi', value: (c) => c.gradeScope },
          { id: 'issuer', header: 'Nơi cấp', value: (c) => c.issuer },
          { id: 'to', header: 'Hạn', value: (c) => (c.validTo ? vnDate(c.validTo) : 'Không thời hạn') },
          { id: 'exp', header: 'Tình trạng hạn', kind: 'status', cell: (c) => <Badge tone={EXPIRY_TONE[c.expiry]}>{{ VALID: 'Còn hạn', SOON: 'Sắp hết hạn', EXPIRED: 'Hết hạn', NO_END: 'Không thời hạn' }[c.expiry]}</Badge> },
          { id: 'ver', header: 'Xác minh', kind: 'status', cell: (c) => <Badge tone={c.verifiedAt ? 'success' : 'warning'}>{c.verifiedAt ? 'Đã xác minh' : 'Chờ xác minh'}</Badge>, value: (c) => (c.verifiedAt ? 'Đã xác minh' : 'Chờ xác minh') },
          { id: 'act', header: '', kind: 'actions', cell: (c) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              {data.canVerify && !c.verifiedAt && <RowAction label="Xác minh" icon={<BadgeCheck />} onClick={async () => { if (await run(() => api(`/api/legal/certificates/${c.id}/verify`, { method: 'POST' }), 'Đã xác minh chứng chỉ')) reload(); }} />}
              {data.canEdit && <RowActions onEdit={() => setOpen(c)} onDelete={() => api(`/api/legal/certificates/${c.id}`, { method: 'DELETE' })} deleteQuestion="Xoá chứng chỉ này?" onDeleted={reload} />}
            </span>
          ) },
        ]}
        rows={data.items} paging="local" rowKey={(c) => c.id} onRowClick={(c) => data.canEdit && setOpen(c)} emptyText="Chưa có chứng chỉ cá nhân nào" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <CertForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); reload(); }} />}</Dialog>
    </>
  );
}

function CertForm({ row, onDone }: { row: Cert | null; onDone: () => void }) {
  const [f, setF] = useState({ holderId: row?.holderId ?? '', holderName: row?.holderName ?? '', certType: row?.certType ?? '', certNo: row?.certNo ?? '', gradeScope: row?.gradeScope ?? '', issuer: row?.issuer ?? '', issuedOn: row?.issuedOn ?? '', validTo: row?.validTo ?? '', note: row?.note ?? '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { if (await run(() => api(row ? `/api/legal/certificates/${row.id}` : '/api/legal/certificates', { method: row ? 'PATCH' : 'POST', body: { ...f, holderId: f.holderId || null, issuedOn: f.issuedOn || null, validTo: f.validTo || null } }), row?.verifiedAt ? 'Đã lưu — chờ xác minh lại' : 'Đã lưu chứng chỉ')) onDone(); };
  return (
    <DialogContent title={row ? `Chứng chỉ ${row.code}` : 'Thêm chứng chỉ cá nhân'} size="lg" footer={<Button variant="primary" disabled={f.holderName.trim().length < 2 || f.certType.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Nhân sự" htmlFor="ch"><SearchSelect id="ch" value={f.holderId || null} label={f.holderName || null} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, holderId: v ?? '', holderName: o ? o.label.split(' · ')[0]! : x.holderName }))} clearable /></Field>
        {!f.holderId && <Field label="Họ tên (ngoài hệ thống)" htmlFor="cn"><Input id="cn" value={f.holderName} onChange={(e) => set('holderName')(e.target.value)} /></Field>}
        <Field label="Loại chứng chỉ" htmlFor="ct"><Input id="ct" value={f.certType} placeholder="Ví dụ: Chứng chỉ hành nghề giám sát xây dựng" onChange={(e) => set('certType')(e.target.value)} /></Field>
        <Field label="Số chứng chỉ" htmlFor="cno"><Input id="cno" value={f.certNo} onChange={(e) => set('certNo')(e.target.value)} /></Field>
        <Field label="Hạng / phạm vi" htmlFor="cg"><Input id="cg" value={f.gradeScope} onChange={(e) => set('gradeScope')(e.target.value)} /></Field>
        <Field label="Nơi cấp" htmlFor="ci"><Input id="ci" value={f.issuer} onChange={(e) => set('issuer')(e.target.value)} /></Field>
        <Field label="Ngày cấp" htmlFor="cio"><DatePicker id="cio" value={f.issuedOn} onChange={set('issuedOn')} /></Field>
        <Field label="Hạn đến" htmlFor="cvt"><DatePicker id="cvt" value={f.validTo} onChange={set('validTo')} placeholder="Không thời hạn" clearable /></Field>
        <div className="md:col-span-2"><Field label="Ghi chú" htmlFor="cnt"><Textarea id="cnt" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

/** CTG One business_condition: conditions written once and picked onto every licence that must meet them. */
function Catalogue() {
  const { data, reload } = useData<{ canEdit: boolean; types: Record<string, string>; items: Def[] }>('/api/legal/condition-catalogue');
  const [open, setOpen] = useState<Def | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  return (
    <>
      <DataTable
        actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm điều kiện</Button> : undefined}
        columns={[
          { id: 'code', header: 'Mã', kind: 'code', value: (d) => d.code },
          { id: 'title', header: 'Điều kiện', value: (d) => d.title },
          { id: 'kind', header: 'Loại', kind: 'status', value: (d) => (d.kind === 'MANDATORY' ? 'Bắt buộc' : 'Nội bộ'), cell: (d) => <Badge tone={d.kind === 'MANDATORY' ? 'violet' : 'neutral'}>{d.kind === 'MANDATORY' ? 'Bắt buộc' : 'Nội bộ'}</Badge> },
          { id: 'types', header: 'Loại giấy phép', value: (d) => (d.typeLabels.length ? d.typeLabels.join(', ') : 'Mọi loại') },
          { id: 'evidence', header: 'Bằng chứng cần có', value: (d) => d.evidenceRequired },
          { id: 'review', header: 'Rà soát', value: (d) => (d.reviewMonths ? `${d.reviewMonths} tháng` : '') },
          { id: 'used', header: 'Giấy phép đang dùng', kind: 'number', value: (d) => d.used },
          { id: 'active', header: 'Trạng thái', kind: 'status', cell: (d) => <Badge tone={d.active ? 'success' : 'neutral'}>{d.active ? 'Đang dùng' : 'Ngưng dùng'}</Badge>, value: (d) => (d.active ? 'Đang dùng' : 'Ngưng dùng') },
          { id: 'act', header: '', kind: 'actions', cell: (d) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              {data.canEdit && <RowActions onEdit={() => setOpen(d)} onDelete={() => api(`/api/legal/condition-catalogue/${d.id}`, { method: 'DELETE' })} deleteQuestion="Xoá điều kiện khỏi danh mục?" onDeleted={reload} />}
            </span>
          ) },
        ]}
        rows={data.items} paging="local" rowKey={(d) => d.id} onRowClick={(d) => data.canEdit && setOpen(d)} emptyText="Danh mục chưa có điều kiện nào" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <DefForm row={open === 'new' ? null : open} types={data.types} onDone={() => { setOpen(null); reload(); }} />}</Dialog>
    </>
  );
}

function DefForm({ row, types, onDone }: { row: Def | null; types: Record<string, string>; onDone: () => void }) {
  const [f, setF] = useState({ title: row?.title ?? '', kind: row?.kind ?? 'MANDATORY', licenceTypes: row?.licenceTypes ?? [] as string[], evidenceRequired: row?.evidenceRequired ?? '', basis: row?.basis ?? '', reviewMonths: row?.reviewMonths ? String(row.reviewMonths) : '', active: row?.active ?? true });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { if (await run(() => api(row ? `/api/legal/condition-catalogue/${row.id}` : '/api/legal/condition-catalogue', { method: row ? 'PATCH' : 'POST', body: { ...f, reviewMonths: f.reviewMonths ? Number(f.reviewMonths) : null } }), 'Đã lưu danh mục điều kiện')) onDone(); };
  return (
    <DialogContent title={row ? `Điều kiện ${row.code}` : 'Thêm điều kiện vào danh mục'} description={row?.used ? 'Giấy phép đã gắn điều kiện này giữ nội dung cũ; sửa ở đây áp dụng cho lần gắn sau.' : undefined} size="lg" footer={<Button variant="primary" disabled={f.title.trim().length < 2 || f.evidenceRequired.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Tên điều kiện" htmlFor="dt"><Input id="dt" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Loại" htmlFor="dk"><Select id="dk" value={f.kind} options={KIND_OPTIONS} onChange={set('kind')} /></Field>
        <Field label="Chu kỳ rà soát" htmlFor="dr"><Select id="dr" value={f.reviewMonths} options={[{ value: '', label: 'Không định kỳ' }, ...[3, 6, 12, 24, 36].map((m) => ({ value: String(m), label: `${m} tháng` }))]} onChange={set('reviewMonths')} /></Field>
        <div className="md:col-span-2"><Field label="Dùng cho loại giấy phép" htmlFor="dl"><MultiSelect id="dl" value={f.licenceTypes} options={Object.entries(types).map(([value, label]) => ({ value, label }))} onChange={set('licenceTypes')} placeholder="Mọi loại giấy phép" /></Field></div>
        <div className="md:col-span-2"><Field label="Bằng chứng cần có" htmlFor="de"><Textarea id="de" rows={2} value={f.evidenceRequired} onChange={(e) => set('evidenceRequired')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Căn cứ" htmlFor="db"><Input id="db" value={f.basis} onChange={(e) => set('basis')(e.target.value)} /></Field></div>
        {row && <Checkbox checked={f.active} onChange={set('active')}>Đang dùng</Checkbox>}
      </div>
    </DialogContent>
  );
}
