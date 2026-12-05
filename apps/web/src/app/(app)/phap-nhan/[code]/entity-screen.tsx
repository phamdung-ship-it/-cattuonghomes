'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, Skeleton, Tabs, useData, type Column } from '@home/ui';
import { ArrowLeft, BadgeCheck, FolderOpen, Plus, Power, Sparkles } from 'lucide-react';
import { PROFILE_STATE } from '../entities-screen';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments, PendingFiles } from '@/components/attachments';
import { AUTHORITY_STATE, CHANGE_TONE, fieldText, personText, type Data, type Lists } from '@/lib/entities';
import { Line, run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

interface Ver {
  id: string; kind: 'PROFILE' | 'OFFICER' | 'MEMBER'; key: string; data: Data; ended: boolean; validFrom: string; recordedAt: string;
  proof: string; proofNote: string; proofFile: { id: string; name: string } | null; change: { id: string; code: string } | null;
}
interface ChangeRow { id: string; code: string; title: string; typeLabels: string[]; filing: boolean; status: string; statusLabel: string; filedOn: string | null; effectiveOn: string | null; lines: number; createdBy: string }
interface AuthorityRow { id: string; code: string; number: string; granteeName: string; scope: string; validFrom: string; validTo: string | null; state: string }
interface Record_ {
  entity: { code: string; name: string; taxCode: string | null; active: boolean }; on: string; today: string; owners: boolean; canEdit: boolean; canAdmin: boolean; canVerify: boolean; profileState: 'NONE' | 'PENDING' | 'VERIFIED'; lists: Lists;
  profile: Ver | null; officers: Ver[]; members: Ver[] | null; history: Ver[]; changes: ChangeRow[]; authorities: AuthorityRow[];
}
type Tab = 'info' | 'officers' | 'accounting' | 'owners' | 'licences' | 'history' | 'changes' | 'on' | 'authorities';
const ACCOUNTING = ['CHIEF_ACCOUNTANT', 'ACCOUNTING_LEAD'];
interface LicenceRow { id: string; code: string | null; entityCode: string | null; name: string; typeLabel: string | null; kindLabel: string; number: string; expiresOn: string | null; expiry: string; verified: boolean }

/** Spec v3 §5.1: one entity's record by tab, read as of any day (PN-05). */
export function EntityScreen({ code }: { code: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [on, setOn] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'info');
  const [creating, setCreating] = useState(false);
  const [reading, setReading] = useState(false);
  const { data: r, reload } = useData<Record_>(`/api/legal-entities/${encodeURIComponent(code)}/record${on ? `?on=${on}` : ''}`);
  const { data: lic } = useData<{ items: LicenceRow[]; expiry: Record<string, string> }>(tab === 'licences' ? '/api/legal/licences' : null);
  if (!r) return <><PageHeader title="Pháp nhân" /><Skeleton className="h-96" /></>;
  const past = r.on !== r.today;
  const proofText = (v: Ver) => [v.proof, v.proofNote].filter(Boolean).join(' · ');
  return (
    <>
      <PageHeader
        title={r.entity.name}
        description={[r.entity.code, r.entity.taxCode && `MST ${r.entity.taxCode}`].filter(Boolean).join(' · ')}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push('/phap-nhan')}><ArrowLeft />Danh sách</Button>
          <div className="w-44"><DatePicker value={on ?? ''} onChange={(v) => setOn(v || null)} placeholder="Xem tại ngày" clearable /></div>
          <Badge tone={PROFILE_STATE[r.profileState].tone}>{PROFILE_STATE[r.profileState].label}</Badge>
          {r.canVerify && r.profileState === 'PENDING' && <Button size="sm" onClick={async () => { if (await run(() => api(`/api/legal-entities/${encodeURIComponent(code)}/verify-profile`, { method: 'POST' }), 'Đã xác minh hồ sơ')) reload(); }}><BadgeCheck />Xác minh hồ sơ</Button>}
          <Badge tone={r.entity.active ? 'success' : 'neutral'}>{r.entity.active ? 'Đang hoạt động' : 'Ngừng hoạt động'}</Badge>
          {(r.canEdit || r.canAdmin) && <Button size="sm" onClick={async () => { if (await run(() => api(`/api/legal-entities/${encodeURIComponent(code)}`, { method: 'PATCH', body: { active: !r.entity.active } }), r.entity.active ? 'Đã ngừng hoạt động' : 'Đã cho hoạt động lại')) reload(); }}><Power />{r.entity.active ? 'Ngừng hoạt động' : 'Hoạt động lại'}</Button>}
          {r.canEdit && <Button size="sm" onClick={() => setReading(true)}><Sparkles />Cập nhật từ tài liệu</Button>}
          {r.canEdit && <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Thay đổi ĐKDN</Button>}
        </div>}
      />
      {past && <div className="mb-3"><Badge tone="warning">Thông tin tại ngày {vnDate(r.on)}</Badge></div>}
      {/* CTG One SCR-P04-02 tab order and names. */}
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'info', label: 'Nhận diện' },
        { value: 'officers', label: 'Điều hành', count: r.officers.filter((v) => !ACCOUNTING.includes(v.data.role as string)).length },
        { value: 'accounting', label: 'Kế toán', count: r.officers.filter((v) => ACCOUNTING.includes(v.data.role as string)).length || undefined },
        { value: 'owners', label: 'Vốn & sở hữu' },
        { value: 'licences', label: 'Giấy phép – ngành nghề' },
        { value: 'history', label: 'Hồ sơ & lịch sử' },
        { value: 'changes', label: 'Hồ sơ thay đổi', count: r.changes.filter((c) => !['APPLIED', 'CANCELLED'].includes(c.status)).length || undefined },
        { value: 'on', label: 'Tra cứu tại ngày' },
        { value: 'authorities', label: 'Ủy quyền', count: r.authorities.length },
      ]} />

      {tab === 'info' && (
        <Card>
          <CardHeader title="Thông tin doanh nghiệp" description={r.profile ? `Hiệu lực từ ${vnDate(r.profile.validFrom)}${proofText(r.profile) ? ` · ${proofText(r.profile)}` : ''}` : undefined} />
          <CardContent>
            {r.profile ? (
              <div className="grid gap-x-8 md:grid-cols-2">
                {Object.entries(r.lists.profileFields).map(([k, def]) => (
                  <div key={k} className={k === 'businessLines' || k === 'address' ? 'md:col-span-2' : ''}>
                    <Line label={def.label}><span className="whitespace-pre-wrap">{fieldText(def, r.profile!.data[k])}</span></Line>
                  </div>
                ))}
              </div>
            ) : <p className="py-6 text-center text-sm text-muted">Chưa có thông tin đã xác nhận{past ? ' tại ngày này' : ''}.</p>}
          </CardContent>
        </Card>
      )}

      {(tab === 'officers' || tab === 'accounting') && (
        // short list: an entity has a handful of officers
        <DataTable columns={officerColumns(r)} rows={r.officers.filter((v) => ACCOUNTING.includes(v.data.role as string) === (tab === 'accounting'))} rowKey={(v) => v.key} emptyText={tab === 'accounting' ? 'Chưa có kế toán trưởng, người phụ trách kế toán đã xác nhận' : 'Chưa có người quản lý đã xác nhận'} />
      )}

      {tab === 'authorities' && (
        <Card>
          <CardHeader title="Ủy quyền ký" actions={<Button size="sm" variant="ghost" onClick={() => router.push('/uy-quyen-nguoi-ky')}>Sổ ủy quyền</Button>} />
          {/* short list: the powers of attorney of one entity */}
          <DataTable
            columns={[
              { id: 'number', header: 'Số ủy quyền', kind: 'code', value: (a) => a.number },
              { id: 'grantee', header: 'Người được ủy quyền', value: (a) => a.granteeName },
              { id: 'scope', header: 'Phạm vi', value: (a) => a.scope },
              { id: 'from', header: 'Từ ngày', value: (a) => vnDate(a.validFrom) },
              { id: 'to', header: 'Đến ngày', kind: 'date', expires: true, value: (a) => (a.validTo ? vnDate(a.validTo) : 'Không thời hạn') },
              { id: 'state', header: 'Hiệu lực', kind: 'status', cell: (a) => <Badge tone={AUTHORITY_STATE[a.state]?.tone}>{AUTHORITY_STATE[a.state]?.label}</Badge> },
            ] satisfies Column<AuthorityRow>[]}
            rows={r.authorities}
            rowKey={(a) => a.id}
            onRowClick={(a) => router.push(`/uy-quyen-nguoi-ky?id=${a.id}`)}
            emptyText="Chưa có ủy quyền ký"
          />
        </Card>
      )}

      {tab === 'licences' && (
        <div className="flex flex-col gap-4">
          <Card><CardHeader title="Ngành nghề kinh doanh" /><CardContent><p className="whitespace-pre-wrap text-sm">{r.profile ? fieldText(r.lists.profileFields.businessLines, r.profile.data.businessLines) || '—' : '—'}</p></CardContent></Card>
          <Card>
            <CardHeader title="Giấy phép & điều kiện" actions={<Button size="sm" variant="ghost" onClick={() => router.push('/giay-phep')}>Sổ giấy phép</Button>} />
            {/* short list: the licences of one entity */}
            <DataTable
              columns={[
                { id: 'code', header: 'Mã', kind: 'code', value: (l) => l.code ?? '' },
                { id: 'type', header: 'Loại', value: (l) => l.typeLabel ?? l.kindLabel },
                { id: 'name', header: 'Tên giấy phép', value: (l) => l.name },
                { id: 'number', header: 'Số', value: (l) => l.number },
                { id: 'to', header: 'Hạn', kind: 'date', expires: true, value: (l) => (l.expiresOn ? vnDate(l.expiresOn) : 'Không thời hạn') },
                { id: 'exp', header: 'Tình trạng hạn', kind: 'status', cell: (l) => <Badge tone={l.expiry === 'EXPIRED' || l.expiry === 'REVOKED' ? 'danger' : l.expiry === 'SOON' ? 'warning' : 'success'}>{lic?.expiry[l.expiry] ?? l.expiry}</Badge> },
              ] satisfies Column<LicenceRow>[]}
              rows={(lic?.items ?? []).filter((l) => l.entityCode === code)}
              rowKey={(l) => l.id}
              onRowClick={(l) => router.push(`/giay-phep?mo=${l.id}`)}
              emptyText={lic ? 'Chưa có giấy phép nào của pháp nhân này' : 'Đang tải…'}
            />
          </Card>
        </div>
      )}

      {tab === 'on' && (
        <Card>
          <CardHeader title="Tra cứu tại ngày" description="Chọn ngày để xem thông tin doanh nghiệp, người quản lý và thành viên đúng tại ngày đó." />
          <CardContent className="flex flex-col gap-3">
            <div className="w-56"><Field label="Ngày" htmlFor="on-day"><DatePicker id="on-day" value={on ?? r.today} onChange={(v) => setOn(v || null)} /></Field></div>
            {r.profile ? Object.entries(r.lists.profileFields).map(([k, def]) => <Line key={k} label={def.label}><span className="whitespace-pre-wrap">{fieldText(def, r.profile!.data[k])}</span></Line>) : <p className="text-sm text-muted">Chưa có thông tin đã xác nhận tại ngày này.</p>}
            {r.officers.map((v) => <Line key={v.key} label={r.lists.roles[v.data.role as string] ?? String(v.data.role)}>{String(v.data.name)}</Line>)}
          </CardContent>
        </Card>
      )}

      {tab === 'owners' && (
        r.members === null ? <Card><CardContent><p className="py-6 text-center text-sm text-muted">Bạn không được xem thông tin thành viên, cổ đông.</p></CardContent></Card> : (
          <div className="flex flex-col gap-3">
            <div className="text-sm">Vốn điều lệ: <b className="tabular-nums">{fieldText(r.lists.profileFields.charterCapital, r.profile?.data.charterCapital)}</b></div>
            {/* short list: an entity has a few members or major shareholders */}
            <DataTable
              columns={[
                { id: 'name', header: 'Thành viên / cổ đông', cell: (v) => <div><div className="font-medium text-navy">{String(v.data.name)}</div><div className="text-xs text-muted">{[r.lists.memberKinds[v.data.memberKind as string], v.data.idNumber && `CCCD ${v.data.idNumber}`].filter(Boolean).join(' · ')}</div></div> },
                { id: 'capital', header: 'Vốn góp', kind: 'money', value: (v) => (v.data.capital ? Number(v.data.capital) : null) },
                { id: 'pct', header: 'Tỷ lệ (%)', kind: 'number', value: (v) => (v.data.pct as number | null) ?? null },
                { id: 'shares', header: 'Số cổ phần', kind: 'number', optional: true, value: (v) => (v.data.shares ? Number(v.data.shares) : null) },
                { id: 'proof', header: 'Nguồn chứng minh', value: (v) => proofText(v) },
                { id: 'from', header: 'Hiệu lực từ', value: (v) => vnDate(v.validFrom) },
              ] satisfies Column<Ver>[]}
              rows={r.members}
              rowKey={(v) => v.key}
              emptyText="Chưa có thành viên, cổ đông đã xác nhận"
            />
          </div>
        )
      )}

      {tab === 'changes' && (
        <DataTable
          columns={[
            { id: 'code', header: 'Mã', kind: 'code', value: (c) => c.code },
            { id: 'title', header: 'Nội dung', cell: (c) => <div><div className="font-medium text-navy">{c.title}</div><div className="text-xs text-muted">{c.typeLabels.join(', ')}</div></div> },
            { id: 'filing', header: 'Hình thức', value: (c) => (c.filing ? 'Nộp cơ quan đăng ký' : 'Cập nhật không nộp') },
            { id: 'filed', header: 'Ngày nộp', optional: true, value: (c) => (c.filedOn ? vnDate(c.filedOn) : null) },
            { id: 'eff', header: 'Hiệu lực', optional: true, value: (c) => (c.effectiveOn ? vnDate(c.effectiveOn) : null) },
            { id: 'status', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={CHANGE_TONE[c.status]}>{c.statusLabel}</Badge> },
            { id: 'act', header: '', kind: 'actions', cell: (c) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Mở hồ sơ" icon={<FolderOpen />} onClick={() => router.push(`/phap-nhan/${code}/thay-doi/${c.id}`)} /></span> },
          ] satisfies Column<ChangeRow>[]}
          rows={r.changes}
          rowKey={(c) => c.id}
          paging="local"
          onRowClick={(c) => router.push(`/phap-nhan/${code}/thay-doi/${c.id}`)}
          emptyText="Chưa có hồ sơ thay đổi"
          emptyAction={r.canEdit ? <Button size="sm" onClick={() => setCreating(true)}><Plus />Thay đổi ĐKDN</Button> : undefined}
        />
      )}

      {tab === 'history' && (
        <div className="flex flex-col gap-4">
          <DataTable
            columns={[
              { id: 'from', header: 'Hiệu lực từ', value: (v) => vnDate(v.validFrom) },
              { id: 'what', header: 'Thông tin', value: (v) => (v.kind === 'PROFILE' ? 'Thông tin doanh nghiệp' : v.kind === 'OFFICER' ? 'Người quản lý' : 'Thành viên, cổ đông') },
              { id: 'content', header: 'Nội dung', cell: (v) => <span className={v.ended ? 'text-muted line-through' : ''}>{v.kind === 'PROFILE' ? profileText(v.data, r.lists) : personText(v.kind, v.data, r.lists)}</span> },
              { id: 'proof', header: 'Nguồn', value: (v) => proofText(v) },
              { id: 'change', header: 'Hồ sơ thay đổi', cell: (v) => (v.change ? <Link className="text-primary hover:underline" href={`/phap-nhan/${code}/thay-doi/${v.change.id}`}>{v.change.code}</Link> : null) },
              { id: 'at', header: 'Ghi nhận', kind: 'datetime', value: (v) => v.recordedAt },
            ] satisfies Column<Ver>[]}
            rows={r.history}
            rowKey={(v) => v.id}
            paging="local"
            emptyText="Chưa có lịch sử"
          />
          <Card><CardHeader title="Hồ sơ nguồn" /><CardContent><Attachments ownerType="legalentity" ownerId={code} canEdit={r.canEdit} /></CardContent></Card>
        </div>
      )}

      <Dialog open={reading} onOpenChange={setReading}>
        {reading && <ReadCertificate code={code} onDone={(id) => { setReading(false); reload(); if (id) router.push(`/phap-nhan/${code}/thay-doi/${id}`); }} />}
      </Dialog>
      <Dialog open={creating} onOpenChange={setCreating}>
        {creating && <NewChange code={code} lists={r.lists} onDone={(id) => { setCreating(false); reload(); router.push(`/phap-nhan/${code}/thay-doi/${id}`); }} />}
      </Dialog>
    </>
  );
}

function officerColumns(r: Record_): Column<Ver>[] {
  return [
    { id: 'role', header: 'Chức vụ', value: (v) => r.lists.roles[v.data.role as string] ?? String(v.data.role) },
    { id: 'name', header: 'Họ tên', cell: (v) => <div><div className="font-medium text-navy">{String(v.data.name)}</div>{v.data.title ? <div className="text-xs text-muted">{String(v.data.title)}</div> : null}</div> },
    ...(r.owners ? [{ id: 'id', header: 'CCCD', kind: 'code' as const, optional: true, value: (v: Ver) => (v.data.idNumber as string) || null }] : []),
    { id: 'decision', header: 'Quyết định bổ nhiệm', optional: true, value: (v) => [v.data.decision, v.data.decisionOn && vnDate(v.data.decisionOn as string)].filter(Boolean).join(' ngày ') || null },
    { id: 'from', header: 'Hiệu lực từ', value: (v) => vnDate(v.validFrom) },
    { id: 'term', header: 'Nhiệm kỳ đến', optional: true, value: (v) => (v.data.termTo ? vnDate(v.data.termTo as string) : null) },
    { id: 'proof', header: 'Nguồn', value: (v) => v.proof },
  ];
}

function profileText(d: Data, lists: Lists) {
  return Object.entries(lists.profileFields).filter(([k]) => d[k] !== undefined && d[k] !== null && d[k] !== '').map(([k, def]) => `${def.label}: ${fieldText(def, d[k])}`).join(' · ');
}

function NewChange({ code, lists, onDone }: { code: string; lists: Lists; onDone: (id: string) => void }) {
  const [types, setTypes] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [filing, setFiling] = useState(true);
  const auto = types.map((t) => lists.changeTypes[t]).join(', ');
  const save = async () => {
    let id = '';
    if (await run(async () => { id = (await api<{ id: string }>(`/api/legal-entities/${code}/changes`, { method: 'POST', body: { title: title.trim() || auto, types, filing } })).id; }, 'Đã tạo hồ sơ thay đổi')) onDone(id);
  };
  return (
    <DialogContent title="Thay đổi ĐKDN" footer={<Button variant="primary" disabled={!types.length || (title.trim() || auto).length < 3} onClick={save}>Tạo hồ sơ</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Loại thay đổi" htmlFor="types"><MultiSelect id="types" value={types} options={Object.entries(lists.changeTypes).map(([value, label]) => ({ value, label }))} onChange={(v) => { setTypes(v); setFiling(!(v.length === 1 && (v[0] === 'MEMBERS' || v[0] === 'INFO'))); }} /></Field>
        <Field label="Tiêu đề" htmlFor="title"><Input id="title" value={title} placeholder={auto || 'VD: Tăng vốn điều lệ'} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Checkbox checked={filing} onChange={setFiling}>Nộp hồ sơ tại cơ quan đăng ký kinh doanh</Checkbox>
      </div>
    </DialogContent>
  );
}

interface Reading {
  readable: boolean; reason: string; file?: { id: string; name: string };
  fields: { key: string; label: string; current: string; value: string; page: number; same: boolean; error: string | null }[];
  officers: { role: string; roleLabel: string; name: string; title: string; idNumber: string; page: number; known: boolean }[];
  members: { name: string; memberKind: string; capital: string; pct: number; idNumber: string; page: number; known: boolean }[];
}

/**
 * CTG One «Cập nhật từ tài liệu»: the AI reads the registration certificate; the person ticks what to take and it becomes
 * a «Thay đổi ĐKDN» draft — nothing reaches the record before that change is confirmed.
 */
function ReadCertificate({ code, onDone }: { code: string; onDone: (changeId?: string) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Reading | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const read = async () => {
    setBusy(true);
    await run(async () => {
      const form = new FormData();
      form.set('ownerType', 'legalentity'); form.set('ownerId', code); form.set('file', files[0]!);
      const f = await api<{ id: string }>('/upload/files', { method: 'POST', body: form });
      const a = await api<Reading>(`/api/legal-entities/${encodeURIComponent(code)}/read-certificate`, { method: 'POST', body: { fileId: f.id } });
      setR(a);
      setPick(new Set([...a.fields.filter((x) => !x.same && !x.error).map((x) => `f:${x.key}`), ...a.officers.filter((x) => !x.known).map((_, i) => `o:${i}`), ...a.members.filter((x) => !x.known).map((_, i) => `m:${i}`)]));
    });
    setBusy(false);
  };
  const toggle = (k: string) => setPick((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const make = async () => {
    if (!r?.file) return;
    let id = '';
    const proof = { proofSource: 'ERC', proofFileId: r.file.id };
    const ok = await run(async () => {
      id = (await api<{ id: string }>(`/api/legal-entities/${code}/changes`, { method: 'POST', body: { title: 'Cập nhật theo giấy chứng nhận đăng ký doanh nghiệp', types: ['INFO'], filing: false } })).id;
      for (const f of r.fields) if (pick.has(`f:${f.key}`)) await api(`/api/legal-entity-changes/${id}/lines`, { method: 'POST', body: { kind: 'PROFILE', action: 'SET', field: f.key, value: f.value, proofNote: `Trang ${f.page}`, ...proof } });
      for (const [i, o] of r.officers.entries()) if (pick.has(`o:${i}`)) await api(`/api/legal-entity-changes/${id}/lines`, { method: 'POST', body: { kind: 'OFFICER', action: 'ADD', role: o.role, name: o.name, title: o.title, idNumber: o.idNumber, proofNote: `Trang ${o.page}`, ...proof } });
      for (const [i, m] of r.members.entries()) if (pick.has(`m:${i}`)) await api(`/api/legal-entity-changes/${id}/lines`, { method: 'POST', body: { kind: 'MEMBER', action: 'ADD', name: m.name, memberKind: m.memberKind, capital: m.capital, pct: m.pct || null, idNumber: m.idNumber, proofNote: `Trang ${m.page}`, ...proof } });
    }, 'Đã lập hồ sơ thay đổi nháp — kiểm lại và trình xác nhận');
    if (ok) onDone(id);
  };
  return (
    <DialogContent title="Cập nhật từ tài liệu" description="AI đọc giấy chứng nhận đăng ký doanh nghiệp. Chọn các dòng muốn lấy: chúng thành hồ sơ thay đổi nháp, chưa ghi vào hồ sơ pháp nhân." size="xl"
      footer={r ? <Button variant="primary" disabled={!pick.size || !r.readable} onClick={make}>Lập hồ sơ thay đổi ({pick.size})</Button> : <Button variant="primary" disabled={!files.length || busy} onClick={read}><Sparkles />{busy ? 'Đang đọc…' : 'Đọc bằng AI'}</Button>}>
      {!r && <Field label="Giấy chứng nhận (PDF hoặc ảnh)" htmlFor="rc"><PendingFiles id="rc" files={files} onChange={(f) => setFiles(f.slice(-1))} /></Field>}
      {r && !r.readable && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">AI không đọc được tệp này: {r.reason || 'không phải giấy chứng nhận hoặc bản scan không rõ'}. Hãy nhập tay ở «Thay đổi ĐKDN».</p>}
      {r && r.readable && (
        <div className="flex flex-col gap-3">
          {/* short list: the values read from one certificate */}
          <DataTable
            columns={[
              { id: 'p', header: '', cell: (f) => (f.same || f.error ? null : <Checkbox checked={pick.has(`f:${f.key}`)} onChange={() => toggle(`f:${f.key}`)}>Lấy</Checkbox>) },
              { id: 'l', header: 'Thông tin', value: (f) => f.label },
              { id: 'c', header: 'Hiện tại', value: (f) => f.current || '—' },
              { id: 'v', header: 'AI đọc được (chưa xác minh)', cell: (f) => <div>{f.value}{f.error && <div className="text-xs text-danger">{f.error}</div>}{f.same && <div className="text-xs text-muted">Trùng hồ sơ</div>}</div> },
              { id: 'g', header: 'Nguồn', value: (f) => `Trang ${f.page}` },
            ]}
            rows={r.fields} rowKey={(f) => f.key} emptyText="Không đọc được thông tin doanh nghiệp" />
          {r.officers.length > 0 && (
            // short list: the officers named on one certificate
            <DataTable
              columns={[
                { id: 'p', header: '', cell: (o) => { const i = r.officers.indexOf(o); return o.known ? <span className="text-xs text-muted">Đã có</span> : <Checkbox checked={pick.has(`o:${i}`)} onChange={() => toggle(`o:${i}`)}>Thêm</Checkbox>; } },
                { id: 'r', header: 'Chức vụ', value: (o) => o.roleLabel },
                { id: 'n', header: 'Họ tên', value: (o) => o.name },
                { id: 't', header: 'Chức danh ghi trên giấy', value: (o) => o.title },
                { id: 'g', header: 'Nguồn', value: (o) => `Trang ${o.page}` },
              ]}
              rows={r.officers} rowKey={(o) => `${o.role}:${o.name}`} />
          )}
          {r.members.length > 0 && (
            // short list: the members named on one certificate
            <DataTable
              columns={[
                { id: 'p', header: '', cell: (m) => { const i = r.members.indexOf(m); return m.known ? <span className="text-xs text-muted">Đã có</span> : <Checkbox checked={pick.has(`m:${i}`)} onChange={() => toggle(`m:${i}`)}>Thêm</Checkbox>; } },
                { id: 'n', header: 'Thành viên / cổ đông', value: (m) => m.name },
                { id: 'c', header: 'Vốn góp', kind: 'money', value: (m) => (m.capital ? Number(m.capital) : null) },
                { id: 'pc', header: 'Tỷ lệ (%)', kind: 'number', value: (m) => m.pct || null },
                { id: 'g', header: 'Nguồn', value: (m) => `Trang ${m.page}` },
              ]}
              rows={r.members} rowKey={(m) => m.name} />
          )}
        </div>
      )}
    </DialogContent>
  );
}
