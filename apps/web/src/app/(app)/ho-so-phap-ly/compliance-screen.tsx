'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RowActions, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, api, confirm, useData, type Option } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { BookOpen, CheckCircle2, Plus, Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { Line, run } from '@/lib/legal-office';
import { Duties } from './duties';
import { useEntities } from '@/lib/loans';
import { loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

type Tab = 'ho-so' | 'tuan-thu' | 'phap-luat' | 'viec';
interface Rec { id: string; kind: string; kindLabel: string; name: string; entityCode: string | null; entity: string | null; number: string; issuer: string; issuedOn: string | null; expiresOn: string | null; ownerSeat: string; owner: string; keeper: string; revoked: boolean; note: string; state: string }
interface LawTask { id: string; ownerSeat: string; owner: string; content: string; dueOn: string; doneAt: string | null; doneNote: string; late: boolean }
interface Law { id: string; title: string; number: string; issuer: string; issuedOn: string | null; effectiveOn: string | null; summary: string; impact: string; status: string; statusLabel: string; tasks: LawTask[] }
interface Mine { id: string; content: string; dueOn: string; doneAt: string | null; late: boolean; lawChange: { title: string; number: string; summary: string; impact: string } }

const STATE: Record<string, { label: string; tone: 'danger' | 'warning' | 'success' | 'neutral' }> = {
  expired: { label: 'Đã quá hạn', tone: 'danger' }, soon: { label: 'Sắp đến hạn', tone: 'warning' }, ok: { label: 'Còn hiệu lực', tone: 'success' }, none: { label: 'Không thời hạn', tone: 'neutral' }, revoked: { label: 'Đã thu hồi', tone: 'neutral' }, closed: { label: 'Đã xong', tone: 'neutral' }, pending: { label: 'Chờ duyệt', tone: 'warning' },
};

// One's v3 menu splits these registers across three parents; each route shows only its own tabs (One's tabCua).
export const COMPLIANCE_VIEWS = {
  law: { path: '/phap-luat-moi', title: 'Văn bản mới phát hiện', tabs: [{ value: 'phap-luat' as Tab, label: 'Văn bản mới phát hiện' }, { value: 'viec' as Tab, label: 'Việc rà soát được giao' }] },
  licence: { path: '/giay-phep', title: 'Giấy phép & điều kiện', tabs: [{ value: 'ho-so' as Tab, label: 'Giấy phép, chứng chỉ, con dấu' }] },
  duties: { path: '/ho-so-phap-ly', title: 'Nghĩa vụ tuân thủ', tabs: [{ value: 'tuan-thu' as Tab, label: 'Nghĩa vụ tuân thủ' }] },
};
export type ComplianceView = keyof typeof COMPLIANCE_VIEWS;

/** LG-03 «Hồ sơ pháp lý doanh nghiệp & tuân thủ»: licences and seals, the compliance calendar, new laws and the review tasks they hand out. */
export function ComplianceScreen({ full, canEdit, view }: { full: boolean; canEdit: boolean; view: ComplianceView }) {
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get('tab') as Tab | null;
  const v = COMPLIANCE_VIEWS[view];
  // Outside Pháp chế a seat still owns duties (Kế toán trưởng's reports) and gets their bells, so it sees those too.
  const tabs = full ? v.tabs : [{ value: 'tuan-thu' as Tab, label: 'Nghĩa vụ tuân thủ của tôi' }, { value: 'viec' as Tab, label: 'Việc rà soát được giao' }];
  const tab: Tab = tabs.find((t) => t.value === wanted)?.value ?? (full ? tabs[0]!.value : 'viec');
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  return (
    <>
      <PageHeader title={full ? v.title : 'Việc pháp lý của tôi'} />
      {tabs.length > 1 && <Tabs className="mb-4" value={tab} onChange={(t) => router.replace(`${v.path}?tab=${t}`)} tabs={tabs} />}
      {tab === 'ho-so' && <Records canEdit={canEdit} seats={seats} />}
      {tab === 'tuan-thu' && <Duties canEdit={canEdit} />}
      {tab === 'phap-luat' && <Laws canEdit={canEdit} seats={seats} />}
      {tab === 'viec' && <MyTasks />}
    </>
  );
}

function Records({ canEdit, seats }: { canEdit: boolean; seats: Option[] }) {
  const { data, reload } = useData<{ items: Rec[]; kinds: Record<string, string> }>('/api/legal/records');
  const [open, setOpen] = useState<Rec | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  return (
    <>
      <DataTable
        actions={canEdit ? <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm hồ sơ</Button> : undefined}
        columns={[
          { id: 'name', header: 'Hồ sơ', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{[r.kindLabel, r.entity].filter(Boolean).join(' · ')}</div></div> },
          { id: 'number', header: 'Số, nơi cấp', cell: (r) => <div>{r.number}<div className="text-xs text-muted">{r.issuer}</div></div> },
          { id: 'exp', header: 'Hết hạn', cell: (r) => <span className={r.state === 'expired' ? 'font-medium text-danger' : r.state === 'soon' ? 'font-medium text-warning' : ''}>{r.expiresOn ? vnDate(r.expiresOn) : '—'}</span> },
          { id: 'owner', header: 'Phụ trách', cell: (r) => <div>{r.owner}{r.keeper && <div className="text-xs text-muted">Giữ: {r.keeper}</div>}</div> },
          { id: 'st', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={STATE[r.state]!.tone}>{STATE[r.state]!.label}</Badge> },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (canEdit ? <RowActions onEdit={() => setOpen(r)} onDelete={() => api(`/api/legal/records/${r.id}`, { method: 'DELETE' })} deleteQuestion="Xoá hồ sơ này?" onDeleted={reload} /> : null) },
        ]}
        rows={data.items} paging="local" rowKey={(r) => r.id} onRowClick={(r) => setOpen(r)} emptyText="Chưa có hồ sơ nào" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <RecordForm rec={open === 'new' ? null : open} kinds={data.kinds} seats={seats} canEdit={canEdit} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function RecordForm({ rec, kinds, seats, canEdit, onDone }: { rec: Rec | null; kinds: Record<string, string>; seats: Option[]; canEdit: boolean; onDone: () => void }) {
  const entities = useEntities();
  const [f, setF] = useState({ kind: rec?.kind ?? 'LICENSE', name: rec?.name ?? '', entityCode: rec?.entityCode ?? '', number: rec?.number ?? '', issuer: rec?.issuer ?? '', issuedOn: rec?.issuedOn ?? '', expiresOn: rec?.expiresOn ?? '', ownerSeat: rec?.ownerSeat ?? 'HOME-ADM-02', keeper: rec?.keeper ?? '', revoked: rec?.revoked ?? false, note: rec?.note ?? '' });
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(rec ? `/api/legal/records/${rec.id}` : '/api/legal/records', { method: rec ? 'PATCH' : 'POST', body: { ...f, entityCode: f.entityCode || null, issuedOn: f.issuedOn || null, expiresOn: f.expiresOn || null } }), 'Đã lưu');
    setBusy(false);
    if (ok) onDone();
  };
  const remove = async () => { if (rec && (await confirm('Xoá hồ sơ này?', { confirmLabel: 'Xoá', danger: true })) && (await run(() => api(`/api/legal/records/${rec.id}`, { method: 'DELETE' }), 'Đã xoá'))) onDone(); };
  return (
    <SheetContent title={rec ? rec.name : 'Thêm hồ sơ pháp lý'} size="lg" footer={canEdit ? <div className="flex gap-2">{rec && <Button variant="danger" onClick={remove}>Xoá</Button>}<Button variant="primary" disabled={busy || f.name.trim().length < 2} onClick={save}>Lưu</Button></div> : undefined}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Loại" htmlFor="k"><Select id="k" value={f.kind} options={Object.entries(kinds).map(([value, label]) => ({ value, label }))} onChange={set('kind')} /></Field>
        <Field label="Pháp nhân" htmlFor="e"><Select id="e" value={f.entityCode} options={entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <div className="md:col-span-2"><Field label="Tên hồ sơ" htmlFor="n"><Input id="n" value={f.name} disabled={!canEdit} onChange={(e) => set('name')(e.target.value)} /></Field></div>
        <Field label="Số" htmlFor="no"><Input id="no" value={f.number} disabled={!canEdit} onChange={(e) => set('number')(e.target.value)} /></Field>
        <Field label="Nơi cấp" htmlFor="is"><Input id="is" value={f.issuer} disabled={!canEdit} onChange={(e) => set('issuer')(e.target.value)} /></Field>
        <Field label="Ngày cấp" htmlFor="io"><DatePicker id="io" value={f.issuedOn} disabled={!canEdit} onChange={set('issuedOn')} /></Field>
        <Field label="Ngày hết hạn" htmlFor="eo"><DatePicker id="eo" value={f.expiresOn} disabled={!canEdit} onChange={set('expiresOn')} /></Field>
        <Field label="Người phụ trách" htmlFor="o"><Select id="o" value={f.ownerSeat} options={seats} onChange={set('ownerSeat')} /></Field>
        <Field label="Người giữ bản gốc, con dấu" htmlFor="kp"><Input id="kp" value={f.keeper} disabled={!canEdit} onChange={(e) => set('keeper')(e.target.value)} /></Field>
        <div className="md:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} disabled={!canEdit} onChange={(e) => set('note')(e.target.value)} /></Field></div>
        {rec && <Checkbox checked={f.revoked} disabled={!canEdit} onChange={set('revoked')}>Đã thu hồi, hết giá trị</Checkbox>}
      </div>
      {rec && <div className="mt-4"><Attachments ownerType="legalrecord" ownerId={rec.id} canEdit={canEdit} /></div>}
    </SheetContent>
  );
}

function Laws({ canEdit, seats }: { canEdit: boolean; seats: Option[] }) {
  const { data, reload } = useData<{ items: Law[]; status: Record<string, string>; ai: boolean }>('/api/legal/law-changes');
  const [open, setOpen] = useState<Law | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const current = open && open !== 'new' ? data.items.find((l) => l.id === open.id) ?? open : open;
  return (
    <>
      <DataTable
        actions={canEdit ? <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi nhận văn bản mới</Button> : undefined}
        columns={[
          { id: 't', header: 'Văn bản', cell: (r) => <div><div className="font-medium text-navy">{r.title}</div><div className="text-xs text-muted">{[r.number, r.issuer].filter(Boolean).join(' · ')}</div></div> },
          { id: 'e', header: 'Hiệu lực', value: (r) => (r.effectiveOn ? vnDate(r.effectiveOn) : '') },
          { id: 'k', header: 'Việc rà soát', cell: (r) => <span className={r.tasks.some((k) => k.late) ? 'font-medium text-danger' : ''}>{r.tasks.filter((k) => k.doneAt).length}/{r.tasks.length}</span> },
          { id: 's', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={r.status === 'DONE' || r.status === 'NO_IMPACT' ? 'neutral' : 'info'}>{r.statusLabel}</Badge> },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (canEdit ? <RowActions onEdit={() => setOpen(r)} /> : null) },
        ]}
        rows={data.items} paging="local" rowKey={(r) => r.id} onRowClick={(r) => setOpen(r)} emptyText="Chưa ghi nhận văn bản nào" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {current && <LawSheet law={current === 'new' ? null : current} status={data.status} ai={data.ai} canEdit={canEdit} seats={seats} onSaved={(close) => { reload(); if (close) setOpen(null); }} />}
      </Sheet>
    </>
  );
}

function LawSheet({ law, status, ai, canEdit, seats, onSaved }: { law: Law | null; status: Record<string, string>; ai: boolean; canEdit: boolean; seats: Option[]; onSaved: (close: boolean) => void }) {
  const [f, setF] = useState({ title: law?.title ?? '', number: law?.number ?? '', issuer: law?.issuer ?? '', issuedOn: law?.issuedOn ?? '', effectiveOn: law?.effectiveOn ?? '', summary: law?.summary ?? '', impact: law?.impact ?? '', status: law?.status ?? 'NEW' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState({ ownerSeat: '', content: '', dueOn: '' });
  const router = useRouter();
  const toLibrary = async () => {
    let id = '';
    if (await run(async () => { id = (await api<{ id: string }>(`/api/legal/law-changes/${law!.id}/to-library`, { method: 'POST' })).id; })) router.push(`/tra-cuu-phap-luat/${id}`);
  };
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(law ? `/api/legal/law-changes/${law.id}` : '/api/legal/law-changes', { method: law ? 'PATCH' : 'POST', body: { ...f, issuedOn: f.issuedOn || null, effectiveOn: f.effectiveOn || null } }), 'Đã lưu');
    setBusy(false);
    if (ok) onSaved(!law);
  };
  const summarise = async () => {
    setBusy(true);
    try {
      const a = await api<{ title: string; summary: string; impact: string; effectiveOn: string | null }>('/api/legal/law-changes/ai-summary', { method: 'POST', body: { text } });
      setF((x) => ({ ...x, title: x.title || a.title, summary: a.summary, impact: a.impact, effectiveOn: x.effectiveOn || a.effectiveOn || '' }));
    } catch (e) { await run(() => Promise.reject(e)); } finally { setBusy(false); }
  };
  const addTask = async () => {
    if (!law) return;
    if (await run(() => api(`/api/legal/law-changes/${law.id}/tasks`, { method: 'POST', body: task }), 'Đã giao việc')) { setTask({ ownerSeat: '', content: '', dueOn: '' }); onSaved(false); }
  };
  return (
    <SheetContent title={law ? law.title : 'Ghi nhận văn bản pháp luật mới'} size="xl" footer={canEdit ? <div className="flex gap-2">{law && <Button disabled={!law.number.trim()} title={law.number.trim() ? undefined : 'Ghi số hiệu trước'} onClick={toLibrary}><BookOpen />Đưa vào tra cứu</Button>}<Button variant="primary" disabled={busy || f.title.trim().length < 3} onClick={save}>Lưu</Button></div> : undefined}>
      <div className="flex flex-col gap-4">
        {canEdit && (
          <Card>
            <CardHeader title="AI tóm tắt văn bản" actions={<AiButton ready={!!ai} size="sm" disabled={busy || text.trim().length < 50} onClick={summarise}><Sparkles />Tóm tắt</AiButton>} />
            <CardContent><Textarea aria-label="Nội dung văn bản" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Dán toàn văn" /></CardContent>
          </Card>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2"><Field label="Tên văn bản" htmlFor="t"><Input id="t" value={f.title} disabled={!canEdit} onChange={(e) => set('title')(e.target.value)} /></Field></div>
          <Field label="Số hiệu" htmlFor="n"><Input id="n" value={f.number} disabled={!canEdit} onChange={(e) => set('number')(e.target.value)} /></Field>
          <Field label="Cơ quan ban hành" htmlFor="i"><Input id="i" value={f.issuer} disabled={!canEdit} onChange={(e) => set('issuer')(e.target.value)} /></Field>
          <Field label="Ngày ban hành" htmlFor="io"><DatePicker id="io" value={f.issuedOn} disabled={!canEdit} onChange={set('issuedOn')} /></Field>
          <Field label="Ngày hiệu lực" htmlFor="eo"><DatePicker id="eo" value={f.effectiveOn} disabled={!canEdit} onChange={set('effectiveOn')} /></Field>
          <div className="md:col-span-2"><Field label="Nội dung thay đổi" htmlFor="s"><Textarea id="s" rows={6} value={f.summary} disabled={!canEdit} onChange={(e) => set('summary')(e.target.value)} /></Field></div>
          <div className="md:col-span-2"><Field label="Ảnh hưởng tới Khối" htmlFor="im"><Textarea id="im" rows={4} value={f.impact} disabled={!canEdit} onChange={(e) => set('impact')(e.target.value)} /></Field></div>
          {law && <Field label="Tình trạng" htmlFor="st"><Select id="st" value={f.status} options={Object.entries(status).map(([value, label]) => ({ value, label }))} onChange={set('status')} /></Field>}
        </div>
        {law && (
          <Card>
            <CardHeader title="Việc rà soát đã giao" />
            <CardContent className="flex flex-col gap-2">
              {law.tasks.map((k) => <Line key={k.id} label={k.owner}><span className={k.late ? 'text-danger' : ''}>{k.content} · hạn {vnDate(k.dueOn)}{k.doneAt ? ` · xong ${new Date(k.doneAt).toLocaleDateString('vi-VN')}${k.doneNote ? `: ${k.doneNote}` : ''}` : ''}</span></Line>)}
              {canEdit && (
                <div className="grid gap-2 md:grid-cols-[14rem_1fr_10rem_auto] md:items-end">
                  <Field label="Giao cho" htmlFor="ks"><Select id="ks" value={task.ownerSeat} options={seats} onChange={(v) => setTask((x) => ({ ...x, ownerSeat: v }))} placeholder="Chọn vị trí" /></Field>
                  <Field label="Việc cần rà soát" htmlFor="kc"><Input id="kc" value={task.content} onChange={(e) => setTask((x) => ({ ...x, content: e.target.value }))} /></Field>
                  <Field label="Hạn" htmlFor="kd"><DatePicker id="kd" value={task.dueOn} onChange={(v) => setTask((x) => ({ ...x, dueOn: v }))} /></Field>
                  <Button disabled={!task.ownerSeat || task.content.trim().length < 3 || !task.dueOn} onClick={addTask}>Giao việc</Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </SheetContent>
  );
}

function MyTasks() {
  const { data, reload } = useData<Mine[]>('/api/legal/law-tasks/mine');
  const [doing, setDoing] = useState<Mine | null>(null);
  const [note, setNote] = useState('');
  if (!data) return <Skeleton className="h-64" />;
  const finish = async () => { if (doing && (await run(() => api(`/api/legal/law-tasks/${doing.id}/done`, { method: 'POST', body: { note } }), 'Đã báo xong'))) { setDoing(null); setNote(''); reload(); } };
  return (
    <>
      <DataTable columns={[
        { id: 'l', header: 'Văn bản', cell: (r) => <div><div className="font-medium text-navy">{r.lawChange.title}</div><div className="text-xs text-muted">{r.lawChange.number}</div></div> },
        { id: 'c', header: 'Việc cần rà soát', value: (r) => r.content },
        { id: 'd', header: 'Hạn', cell: (r) => <span className={r.late ? 'font-medium text-danger' : ''}>{vnDate(r.dueOn)}</span> },
        { id: 's', header: '', cell: (r) => (r.doneAt ? <Badge tone="neutral">Đã xong</Badge> : <Button size="sm" onClick={() => setDoing(r)}><CheckCircle2 />Báo xong</Button>) },
      ]} rows={data} paging="local" rowKey={(r) => r.id} emptyText="Không có việc nào được giao" />
      <Dialog open={!!doing} onOpenChange={(v) => !v && setDoing(null)}>
        {doing && (
          <DialogContent title={doing.lawChange.title} footer={<Button variant="primary" onClick={finish}>Báo xong</Button>}>
            <div className="flex flex-col gap-3 text-sm">
              {doing.lawChange.summary && <p className="whitespace-pre-wrap">{doing.lawChange.summary}</p>}
              {doing.lawChange.impact && <p className="whitespace-pre-wrap text-muted">{doing.lawChange.impact}</p>}
              <Field label="Kết quả rà soát" htmlFor="n"><Textarea id="n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
