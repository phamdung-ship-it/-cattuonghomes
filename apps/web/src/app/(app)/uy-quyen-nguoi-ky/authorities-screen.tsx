'use client';

import { api, Badge, Button, Card, Checkbox, CardContent, CardHeader, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, MultiSelect, PageHeader, prompt, RowAction, RowActions, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, useData, type Column, type Option } from '@home/ui';
import { AlarmClock, BadgeCheck, Ban, KeyRound, Plus, ShieldCheck, ShieldX } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { AUTHORITY_STATE } from '@/lib/entities';
import { Line, run, todayVn } from '@/lib/legal-office';
import { CsvButton, numbered } from '@/lib/legal-table';
import { useEntities } from '@/lib/loans';
import { loadPeople, loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Authority {
  id: string; code: string; number: string; entityCode: string; entity: string; grantor: string; granteeId: string | null; granteeName: string; scope: string;
  amountLimit: number | null; validFrom: string; validTo: string | null; revokedOn: string | null; revokeReason: string; state: string;
  kind: string; kindLabel: string; granteeSeat: string | null; maySubdelegate: boolean; verified: boolean; createdById: string; docKinds: string[]; docKindLabels: string[];
}
interface ListData { canEdit: boolean; canVerify: boolean; me: string; kinds: Record<string, string>; docKinds: Record<string, string>; today: string; items: Authority[] }
const options = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));
type Filter = 'all' | 'live' | 'soon' | 'expired' | 'revoked';
interface Check { ok: boolean; basis: string; message: string }

/** Spec v3 §5.2 «Ủy quyền & người ký»: powers of attorney to sign for an entity, their end dates and revocations (PN-04). */
export function AuthoritiesScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<ListData>('/api/signing-authorities');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<Authority | 'new' | null>(null);
  const openId = params.get('id');
  const rows = useMemo(() => (data?.items ?? []).filter((a) => filter === 'all' || (filter === 'live' ? a.state === 'active' || a.state === 'soon' : a.state === filter)), [data, filter]);
  if (!data) return <><PageHeader title="Ủy quyền & người ký" /><Skeleton className="h-96" /></>;
  const count = (...s: string[]) => data.items.filter((a) => s.includes(a.state)).length;
  const revoke = async (a: Authority) => {
    const reason = await prompt(`Lý do thu hồi ủy quyền số ${a.number}`, { title: 'Thu hồi ủy quyền', confirmLabel: 'Thu hồi', danger: true });
    if (reason && await run(() => api(`/api/signing-authorities/${a.id}/revoke`, { method: 'POST', body: { revokedOn: todayVn() < a.validFrom ? a.validFrom : todayVn(), reason } }), 'Đã thu hồi ủy quyền')) reload();
  };
  const show = (a: Authority) => router.push(`/uy-quyen-nguoi-ky?id=${a.id}`);
  const columns: Column<Authority>[] = numbered(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (a) => a.code },
    { id: 'number', header: 'Số ủy quyền', kind: 'code', value: (a) => a.number },
    { id: 'entity', header: 'Pháp nhân', value: (a) => a.entityCode },
    { id: 'kind', header: 'Hình thức', value: (a) => a.kindLabel },
    { id: 'grantor', header: 'Người giao quyền', value: (a) => a.grantor },
    { id: 'grantee', header: 'Người / vị trí được giao', cell: (a) => <div><div className="font-medium text-navy">{a.granteeName}</div>{a.granteeSeat && <div className="text-xs text-muted">Theo vị trí {a.granteeSeat}</div>}{a.maySubdelegate && <div className="text-xs text-muted">Được ủy quyền lại</div>}</div>, value: (a) => a.granteeName },
    { id: 'scope', header: 'Phạm vi', value: (a) => a.scope, cell: (a) => <div><span className="block truncate">{a.scope}</span><span className="text-xs text-muted">{a.docKindLabels.length ? a.docKindLabels.join(', ') : 'Mọi loại văn bản'}</span></div> },
    { id: 'limit', header: 'Hạn mức', kind: 'money', optional: true, value: (a) => a.amountLimit },
    { id: 'term', header: 'Thời hạn', value: (a) => `${vnDate(a.validFrom)} – ${a.validTo ? vnDate(a.validTo) : 'không thời hạn'}` },
    { id: 'state', header: 'Hiệu lực', kind: 'status', value: (a) => AUTHORITY_STATE[a.state]?.label, cell: (a) => <Badge tone={AUTHORITY_STATE[a.state]?.tone}>{AUTHORITY_STATE[a.state]?.label}</Badge> },
    { id: 'verified', header: 'Xác minh', kind: 'status', cell: (a) => <Badge tone={a.verified ? 'success' : 'warning'}>{a.verified ? 'Đã xác minh' : 'Chờ xác minh'}</Badge>, value: (a) => (a.verified ? 'Đã xác minh' : 'Chờ xác minh') },
    {
      id: 'act', header: 'Thao tác', kind: 'actions', cell: (a) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {data.canVerify && !a.verified && a.state !== 'revoked' && a.createdById !== data.me && <RowAction label="Xác minh" icon={<BadgeCheck />} onClick={async () => { if (await run(() => api(`/api/signing-authorities/${a.id}/verify`, { method: 'POST' }), 'Đã xác minh, ủy quyền thành căn cứ ký')) reload(); }} />}
          {data.canEdit && a.state !== 'revoked' ? (
            <>
              {a.state !== 'pending' && <RowAction label="Thu hồi" icon={<Ban />} danger onClick={() => revoke(a)} />}
              <RowActions onEdit={() => setEditing(a)} onDelete={() => api(`/api/signing-authorities/${a.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá ủy quyền số ${a.number}?`} deleteBlocked={a.validFrom <= data.today ? 'Ủy quyền đã có hiệu lực, hãy thu hồi.' : undefined} onDeleted={reload} />
            </>
          ) : <RowAction label="Xem" icon={<KeyRound />} onClick={() => show(a)} />}
        </span>
      ),
    },
  ]);
  const card = (f: Filter) => () => setFilter(filter === f ? 'all' : f);
  return (
    <>
      <PageHeader title="Ủy quyền & người ký" actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm ủy quyền</Button> : undefined} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Còn hiệu lực" value={String(count('active', 'soon'))} icon={ShieldCheck} tone="success" onClick={card('live')} active={filter === 'live'} />
        <StatCard label="Sắp hết hạn (30 ngày)" value={String(count('soon'))} icon={AlarmClock} tone="warning" onClick={card('soon')} active={filter === 'soon'} />
        <StatCard label="Đã hết hạn" value={String(count('expired'))} icon={ShieldX} tone="danger" onClick={card('expired')} active={filter === 'expired'} />
        <StatCard label="Đã thu hồi" value={String(count('revoked'))} icon={Ban} tone="neutral" onClick={card('revoked')} active={filter === 'revoked'} />
      </div>
      <SignerCheck docKinds={data.docKinds} />
      <Tabs className="mb-3" value={filter} onChange={setFilter} tabs={[
        { value: 'all', label: 'Tất cả', count: data.items.length }, { value: 'live', label: 'Còn hiệu lực', count: count('active', 'soon') },
        { value: 'soon', label: 'Sắp hết hạn', count: count('soon') }, { value: 'expired', label: 'Đã hết hạn', count: count('expired') }, { value: 'revoked', label: 'Đã thu hồi', count: count('revoked') },
      ]} />
      <DataTable columns={columns} rows={rows} rowKey={(a) => a.id} paging="local" onRowClick={show} actions={<CsvButton name="uy-quyen" columns={columns} rows={rows} />} emptyText="Chưa có ủy quyền nào" />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/uy-quyen-nguoi-ky')}>
        {openId && <AuthoritySheet row={data.items.find((a) => a.id === openId)} canEdit={data.canEdit} />}
      </Sheet>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <AuthorityForm row={editing === 'new' ? null : editing} kinds={data.kinds} docKinds={data.docKinds} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function AuthoritySheet({ row: a, canEdit }: { row: Authority | undefined; canEdit: boolean }) {
  if (!a) return <SheetContent title="Ủy quyền"><p className="text-sm text-muted">Không tìm thấy ủy quyền.</p></SheetContent>;
  return (
    <SheetContent title={`Ủy quyền số ${a.number}`} description={a.entity} size="lg">
      <div className="flex flex-col gap-4">
        <div>
          <Line label="Hiệu lực"><Badge tone={AUTHORITY_STATE[a.state]?.tone}>{AUTHORITY_STATE[a.state]?.label}</Badge></Line>
          <Line label="Xác minh"><Badge tone={a.verified ? 'success' : 'warning'}>{a.verified ? 'Đã xác minh — là căn cứ ký' : 'Chờ Trưởng phòng xác minh'}</Badge></Line>
          <Line label="Hình thức">{a.kindLabel}{a.maySubdelegate ? ' · được ủy quyền lại' : ''}</Line>
          <Line label="Bên ủy quyền">{a.grantor}</Line>
          <Line label="Người được ủy quyền">{a.granteeName}</Line>
          <Line label="Loại văn bản">{a.docKindLabels.length ? a.docKindLabels.join(', ') : 'Mọi loại văn bản'}</Line>
          <Line label="Hạn mức">{a.amountLimit ? `${a.amountLimit.toLocaleString('vi-VN')} đồng` : 'Không giới hạn'}</Line>
          <Line label="Thời hạn">{vnDate(a.validFrom)} – {a.validTo ? vnDate(a.validTo) : 'không thời hạn'}</Line>
          {a.revokedOn && <Line label="Thu hồi">{vnDate(a.revokedOn)} · {a.revokeReason}</Line>}
        </div>
        <Card><CardHeader title="Phạm vi ủy quyền" /><CardContent><p className="whitespace-pre-wrap text-sm">{a.scope}</p></CardContent></Card>
        <Attachments ownerType="signingauthority" ownerId={a.id} canEdit={canEdit && a.state !== 'revoked'} />
      </div>
    </SheetContent>
  );
}

/** §5.4: who may sign for an entity on a day; the same check the signer pickers make. */
function SignerCheck({ docKinds }: { docKinds: Record<string, string> }) {
  const entities = useEntities();
  const [f, setF] = useState({ userId: '', label: '', entityCode: '', docKind: 'HOP_DONG', on: todayVn(), amount: null as number | null });
  const [result, setResult] = useState<Check | null>(null);
  const set = (k: keyof typeof f, v: unknown) => { setF((x) => ({ ...x, [k]: v })); setResult(null); };
  const check = () => run(async () => setResult(await api<Check>(`/api/signing-authorities/check?userId=${f.userId}&entityCode=${encodeURIComponent(f.entityCode)}&on=${f.on}&docKind=${f.docKind}${f.amount ? `&amount=${f.amount}` : ''}`)));
  return (
    <Card className="mb-4">
      <CardHeader title="Tra thẩm quyền ký" />
      <CardContent>
        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <Field label="Người ký" htmlFor="sc-u"><SearchSelect id="sc-u" value={f.userId || null} label={f.label || null} load={loadPeople} onChange={(v, o) => { set('userId', v ?? ''); set('label', o?.label ?? ''); }} /></Field>
          <Field label="Pháp nhân" htmlFor="sc-e"><Select id="sc-e" value={f.entityCode} options={entities} onChange={(v) => set('entityCode', v)} /></Field>
          <Field label="Loại văn bản" htmlFor="sc-k"><Select id="sc-k" value={f.docKind} options={options(docKinds)} onChange={(v) => set('docKind', v)} /></Field>
          <Field label="Ngày ký" htmlFor="sc-d"><DatePicker id="sc-d" value={f.on} onChange={(v) => set('on', v || todayVn())} /></Field>
          <Field label="Số tiền (đồng)" htmlFor="sc-a"><MoneyInput id="sc-a" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
          <Button variant="primary" disabled={!f.userId || !f.entityCode} onClick={check}>Kiểm tra</Button>
        </div>
        {result && <div className="mt-3"><Badge tone={result.ok ? 'success' : 'danger'}>{result.ok ? 'Được ký' : 'Không đủ thẩm quyền'}</Badge> <span className="text-sm">{result.message}</span></div>}
      </CardContent>
    </Card>
  );
}

function AuthorityForm({ row, kinds, docKinds, onDone }: { row: Authority | null; kinds: Record<string, string>; docKinds: Record<string, string>; onDone: () => void }) {
  const entities = useEntities();
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  const [bySeat, setBySeat] = useState(!!row?.granteeSeat);
  const [f, setF] = useState({
    kind: row?.kind ?? 'POA', docKinds: row?.docKinds ?? [] as string[], granteeSeat: row?.granteeSeat ?? '', maySubdelegate: row?.maySubdelegate ?? false,
    number: row?.number ?? '', entityCode: row?.entityCode ?? '', grantor: row?.grantor ?? '', granteeId: row?.granteeId ?? '', granteeName: row?.granteeName ?? '', scope: row?.scope ?? '',
    amountLimit: row?.amountLimit ?? null as number | null, validFrom: row?.validFrom ?? todayVn(), validTo: row?.validTo ?? '',
  });
  const [files, setFiles] = useState<File[]>([]);
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  // The grantor is usually the entity's legal representative; offered once the entity is picked.
  const pickEntity = async (code: string) => {
    set('entityCode', code);
    if (f.grantor) return;
    const r = await api<{ officers: { data: { role: string; name: string } }[] }>(`/api/legal-entities/${encodeURIComponent(code)}/record`).catch(() => null);
    const rep = r?.officers.find((o) => o.data.role === 'LEGAL_REP');
    if (rep) set('grantor', `${rep.data.name} – Người đại diện theo pháp luật`);
  };
  const save = async () => {
    const body = { ...f, granteeId: bySeat ? null : f.granteeId || null, granteeSeat: bySeat ? f.granteeSeat || null : null, amountLimit: f.amountLimit ? String(f.amountLimit) : null, validTo: f.validTo || null };
    let id = row?.id ?? '';
    const ok = await run(async () => { id = (await api<{ id: string }>(row ? `/api/signing-authorities/${row.id}` : '/api/signing-authorities', { method: row ? 'PATCH' : 'POST', body })).id; }, row ? 'Đã lưu ủy quyền' : 'Đã thêm ủy quyền');
    if (!ok) return;
    if (files.length) await uploadPending('signingauthority', id, files);
    onDone();
  };
  const ready = f.number.trim() && f.entityCode && f.grantor.trim().length > 1 && f.granteeName.trim().length > 1 && f.scope.trim().length > 2 && f.validFrom && (!bySeat || f.granteeSeat);
  return (
    <DialogContent title={row ? `Ủy quyền số ${row.number}` : 'Thêm ủy quyền'} size="lg" footer={<Button variant="primary" disabled={!ready} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số ủy quyền" htmlFor="n"><Input id="n" value={f.number} placeholder="VD: 05/2026/UQ-CT" onChange={(e) => set('number', e.target.value)} /></Field>
        <Field label="Pháp nhân" htmlFor="e"><Select id="e" value={f.entityCode} options={entities} onChange={pickEntity} /></Field>
        <Field label="Hình thức" htmlFor="k"><Select id="k" value={f.kind} options={Object.entries(kinds).map(([value, label]) => ({ value, label }))} onChange={(v) => set('kind', v)} /></Field>
        <Field label="Bên ủy quyền" htmlFor="g"><Input id="g" value={f.grantor} onChange={(e) => set('grantor', e.target.value)} /></Field>
        <div className="sm:col-span-2"><Checkbox checked={bySeat} onChange={setBySeat}>Giao theo vị trí, không gán cứng người</Checkbox></div>
        {bySeat && <Field label="Vị trí được giao" htmlFor="gs"><Select id="gs" value={f.granteeSeat} options={seats} onChange={(v) => setF((x) => ({ ...x, granteeSeat: v, granteeName: x.granteeName || (seats.find((o) => o.value === v)?.label ?? '') }))} /></Field>}
        {!bySeat && <Field label="Người được ủy quyền" htmlFor="u"><SearchSelect id="u" value={f.granteeId || null} label={f.granteeName || null} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, granteeId: v ?? '', granteeName: o ? o.label.split(' · ')[0]! : x.granteeName }))} clearable /></Field>}
        {(bySeat || !f.granteeId) && <div className="sm:col-span-2"><Field label={bySeat ? "Tên ghi trên giấy ủy quyền" : "Họ tên người được ủy quyền (ngoài hệ thống)"} htmlFor="un"><Input id="un" value={f.granteeName} onChange={(e) => set('granteeName', e.target.value)} /></Field></div>}
        <div className="sm:col-span-2"><Field label="Phạm vi ủy quyền" htmlFor="s"><Textarea id="s" rows={3} value={f.scope} onChange={(e) => set('scope', e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Loại văn bản được ký" htmlFor="dk"><MultiSelect id="dk" value={f.docKinds} options={options(docKinds)} onChange={(v) => set('docKinds', v)} placeholder="Mọi loại văn bản" /></Field></div>
        <Field label="Hạn mức (đồng)" htmlFor="l"><MoneyInput id="l" value={f.amountLimit} onChange={(v) => set('amountLimit', v)} /></Field>
        <div className="flex items-end pb-2"><Checkbox checked={f.maySubdelegate} onChange={(v) => set('maySubdelegate', v)}>Được ủy quyền lại</Checkbox></div>
        <Field label="Hiệu lực từ" htmlFor="vf"><DatePicker id="vf" value={f.validFrom} onChange={(v) => set('validFrom', v)} /></Field>
        <Field label="Đến ngày" htmlFor="vt"><DatePicker id="vt" value={f.validTo} onChange={(v) => set('validTo', v)} placeholder="Không thời hạn" clearable /></Field>
        {!row && <div className="sm:col-span-2"><Field label="Văn bản ủy quyền gốc" htmlFor="pf"><PendingFiles id="pf" files={files} onChange={setFiles} /></Field></div>}
      </div>
    </DialogContent>
  );
}
