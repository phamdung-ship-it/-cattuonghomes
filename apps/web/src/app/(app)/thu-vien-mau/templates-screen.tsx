'use client';

import { Badge, Button, Card, CardContent, DataTable, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, api, confirm, prompt, toast, useData, type Column, type Option } from '@home/ui';
import { Ban, FilePlus2, Flag, FolderOpen, Plus, Scale, Send, Trash2, Undo2, Upload } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { GROUP_OPTIONS, run, TEMPLATE_TONE } from '@/lib/legal-office';
import { loadSeats, seatOptions } from '@/lib/people';
import { PrintTemplates } from './print-templates';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';

interface Brief { id: string; version: number; status: string; statusLabel: string; updatedAt: string }
interface Item {
  code: string; group: string; kind: string; kindLabel: string; name: string; current: Brief | null; working: Brief | null; versions: Brief[]; seats: string[]; usable: boolean;
  origin: string; originLabel: string; form: string; formLabel: string; legalFormLabel: string; basisLaw: string; basisArticle: string; status: string; needsUpdate: boolean; updateReasons: string[]; rejectNote: string; mine: boolean; articles: number;
}
interface Data {
  canEdit: boolean; kinds: Record<string, Record<string, string>>; origins: Record<string, string>; forms: Record<string, string>; lawFormKinds: Record<string, string>; counts: Record<string, number>;
  placeholders: { A: { key: string; label: string }[]; other: { key: string; label: string }[] }; items: Item[];
}
interface Full extends Brief { group: string; kind: string; body: string; seats: string[]; note: string; name?: string; origin: string; form: string; legalFormKind: string | null; basisLawId: string | null; basisArticle: string; rejectNote: string }

type Tab = '' | 'OFFICIAL' | 'PENDING' | 'LAW' | 'USER' | 'UPDATE' | 'APPENDIX' | 'FRAME' | 'PRINT';
const TABS: { value: Tab; label: string; legal?: boolean }[] = [
  { value: '', label: 'Tất cả' }, { value: 'OFFICIAL', label: 'Mẫu chính thức' }, { value: 'PENDING', label: 'Chờ xử lý', legal: true }, { value: 'LAW', label: 'Mẫu pháp luật' },
  { value: 'USER', label: 'Người dùng đăng ký' }, { value: 'UPDATE', label: 'Mẫu cần cập nhật', legal: true }, { value: 'APPENDIX', label: 'Phụ lục & biên bản mẫu' }, { value: 'FRAME', label: 'Khung thể thức' }, { value: 'PRINT', label: 'Mẫu biểu Khối' },
];
const opts = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));
const loadLaws = async (q: string) => (await api<{ items: { id: string; number: string; title: string }[] }>(`/api/legal/laws?q=${encodeURIComponent(q)}`)).items.slice(0, 30).map((l) => ({ value: l.id, label: `${l.number} · ${l.title}` }));

/** CTG One «Kho mẫu hợp đồng»: the store by tab (official, pending, statutory, registered, needing update, appendices, frames), each template's versions and who may draw from it. */
export function TemplatesScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>((TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : '') as Tab);
  const group = GROUP_OPTIONS.some((g) => g.value === params.get('group')) ? params.get('group')! : '';
  const { data, reload } = useData<Data>(tab === 'FRAME' || tab === 'PRINT' ? '/api/legal/templates?store=OFFICIAL' : `/api/legal/templates?store=${tab}${group ? `&group=${group}` : ''}`);
  const [code, setCode] = useState<string | null>(params.get('code'));
  const [creating, setCreating] = useState<'new' | 'register' | null>(null);
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  const item = data?.items.find((i) => i.code === code) ?? null;
  const go = (t: Tab) => { setTab(t); setCode(null); router.replace(`/thu-vien-mau${t ? `?tab=${t}` : ''}`); };
  const tabs = TABS.filter((t) => !t.legal || data?.canEdit).map((t) => ({ value: t.value, label: t.label, count: t.value === 'FRAME' || t.value === 'PRINT' ? undefined : data?.counts[t.value || 'ALL'] || undefined }));
  const find = useQuickFind(data?.items);
  const cols: Column<Item>[] = numbered<Item>(find.rows ?? [], [
    { id: 'code', header: 'Mã', kind: 'code', value: (i) => i.code },
    { id: 'name', header: 'Tên mẫu', value: (i) => i.name, cell: (i) => <span className="font-medium text-navy">{i.name}</span> },
    { id: 'block', header: 'Khối', value: () => 'Home' },
    { id: 'kind', header: 'Loại', value: (i) => (i.form === 'CONTRACT' ? i.kindLabel : i.formLabel) },
    { id: 'origin', header: 'Nguồn mẫu', value: (i) => i.originLabel },
    { id: 'group', header: 'Phân loại', kind: 'status', value: (i) => GROUP_OPTIONS.find((g) => g.value === i.group)?.label ?? i.group },
    // Home's templates are not tied to one entity: every entity of the Khối draws from them.
    { id: 'entity', header: 'Pháp nhân', value: () => 'Dùng chung' },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (i) => i.current?.version ?? i.working?.version ?? null },
    { id: 'articles', header: 'Số điều', kind: 'number', value: (i) => i.articles },
    { id: 'status', header: 'Trạng thái', kind: 'status', value: (i) => statusOf(i).label, cell: (i) => { const st = statusOf(i); return <Badge tone={st.tone}>{st.label}</Badge>; } },
  ]);
  return (
    <>
      <PageHeader title="Kho mẫu hợp đồng" />
      <Card>
        <CardContent>
          <Tabs className="mb-3" value={tab} onChange={go} tabs={tabs} />
          {tab === 'PRINT' ? <PrintTemplates /> : tab === 'FRAME' ? <Frames /> : (
            <DataTable rows={find.rows} loading={!data} rowKey={(i) => i.code} columns={cols} paging="local" search={find.search} onRowClick={(i) => setCode(i.code)} emptyText="Không có dữ liệu."
              actions={<span className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setCreating('register')}><Upload />Đăng ký mẫu</Button>
                <Button size="sm" onClick={() => go('LAW')}><Scale />Tra mẫu pháp luật</Button>
                {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setCreating('new')}><Plus />Tạo mẫu</Button>}
                <CsvButton name="kho-mau-hop-dong" columns={cols} rows={find.rows} />
              </span>} />
          )}
        </CardContent>
      </Card>
      <Sheet open={!!item} onOpenChange={(v) => !v && setCode(null)}>
        {item && data && (
          <SheetContent title={item.name} description={`${item.code} · ${item.form === 'CONTRACT' ? item.kindLabel : item.formLabel}`} size="xl">
            <Editor key={`${item.code}-${item.working?.id ?? item.current?.id ?? item.versions[0]?.id}`} item={item} data={data} seats={seats} onChanged={reload} />
          </SheetContent>
        )}
      </Sheet>
      <Dialog open={!!creating} onOpenChange={(v) => !v && setCreating(null)}>
        {creating && data && <NewTemplate register={creating === 'register'} data={data} defaultGroup={group || 'B'} seats={seats} onDone={(c) => { setCreating(null); reload(); setCode(c); }} />}
      </Dialog>
    </>
  );
}

function statusOf(i: Item): { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'violet' } {
  if (i.status === 'REJECTED') return { label: 'Từ chối', tone: 'danger' };
  if (i.needsUpdate) return { label: 'Cần cập nhật', tone: 'warning' };
  if (i.working) return { label: i.working.statusLabel, tone: TEMPLATE_TONE[i.working.status] ?? 'info' };
  if (i.current) return { label: 'Đang áp dụng', tone: 'success' };
  return { label: i.versions[0]?.statusLabel ?? '', tone: 'neutral' };
}

/** «Khung thể thức»: each entity's letterhead, kept and edited at «Nhận diện & sổ số». */
function Frames() {
  const router = useRouter();
  const { data } = useData<{ items: { code: string; name: string; docCode: string; fullName: string; address: string; hasLogo: boolean }[] }>('/api/legal/letterheads');
  if (!data) return <Skeleton className="h-64" />;
  return (
    <DataTable rows={data.items} rowKey={(r) => r.code} paging="local" onRowClick={() => router.push('/nhan-dien-so-so')} emptyText="Chưa có pháp nhân nào"
      columns={[
        { id: 'code', header: 'Mã ký hiệu', kind: 'code', value: (r) => r.docCode },
        { id: 'entity', header: 'Pháp nhân', value: (r) => r.name },
        { id: 'full', header: 'Tên in trên văn bản', value: (r) => r.fullName },
        { id: 'address', header: 'Địa chỉ', value: (r) => r.address },
        { id: 'logo', header: 'Logo', kind: 'status', cell: (r) => <Badge tone={r.hasLogo ? 'success' : 'warning'}>{r.hasLogo ? 'Đã có' : 'Chưa có'}</Badge>, value: (r) => (r.hasLogo ? 'Đã có' : 'Chưa có') },
        { id: 'act', header: '', kind: 'actions', cell: () => <RowAction label="Mở Nhận diện & sổ số" icon={<FolderOpen />} onClick={() => router.push('/nhan-dien-so-so')} /> },
      ]} />
  );
}

function Editor({ item, data, seats, onChanged }: { item: Item; data: Data; seats: Option[]; onChanged: () => void }) {
  const shown = item.working ?? item.current ?? item.versions[0]!;
  const { data: t, reload } = useData<Full>(`/api/legal/templates/${shown.id}`);
  const [name, setName] = useState(item.name);
  const [body, setBody] = useState('');
  const [allowed, setAllowed] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [meta, setMeta] = useState({ origin: 'CTG', form: 'CONTRACT', legalFormKind: '', basisLawId: '', basisArticle: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (t) { setBody(t.body); setAllowed(t.seats); setNote(t.note); setMeta({ origin: t.origin, form: t.form, legalFormKind: t.legalFormKind ?? '', basisLawId: t.basisLawId ?? '', basisArticle: t.basisArticle }); } }, [t]);
  if (!t) return <Skeleton className="h-96" />;
  const draft = t.status === 'DRAFT';
  const editable = data.canEdit && draft;
  const fields = item.group === 'A' ? data.placeholders.A : data.placeholders.other;
  const act = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); const done = await run(fn, ok); setBusy(false); if (done) { reload(); onChanged(); } };
  const patch = { name, body, seats: allowed, note, ...meta, legalFormKind: meta.origin === 'LAW' ? meta.legalFormKind || null : null, basisLawId: meta.basisLawId || null };
  const save = () => act(() => api(`/api/legal/templates/${t.id}`, { method: 'PATCH', body: patch }), 'Đã lưu bản nháp');
  const submit = async () => { await run(() => api(`/api/legal/templates/${t.id}`, { method: 'PATCH', body: patch })); await act(() => api(`/api/legal/templates/${t.id}/submit`, { method: 'POST' }), 'Đã trình ban hành'); };
  const reject = async () => { const why = await prompt('Lý do từ chối', { title: 'Từ chối mẫu đăng ký', confirmLabel: 'Từ chối' }); if (why) await act(() => api(`/api/legal/templates/${t.id}/reject`, { method: 'POST', body: { note: why } }), 'Đã từ chối mẫu đăng ký'); };
  const flag = async () => { const why = await prompt('Vì sao mẫu cần cập nhật', { title: 'Đánh dấu cần cập nhật', confirmLabel: 'Đánh dấu' }); if (why) await act(() => api(`/api/legal/templates/${t.id}/flag`, { method: 'POST', body: { note: why } }), 'Đã đánh dấu cần cập nhật'); };
  const unflag = () => act(() => api(`/api/legal/templates/${t.id}/flag`, { method: 'POST', body: { note: '' } }), 'Đã bỏ đánh dấu');
  const newVersion = () => act(() => api('/api/legal/templates', { method: 'POST', body: { code: item.code, group: item.group, kind: item.kind, name, body: t.body, seats: t.seats, note: '' } }), 'Đã lập phiên bản mới để sửa');
  const remove = async () => { if (await confirm('Xoá bản nháp này?', { confirmLabel: 'Xoá', danger: true })) await act(() => api(`/api/legal/templates/${t.id}`, { method: 'DELETE' }), 'Đã xoá bản nháp'); };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1"><Field label="Tên mẫu" htmlFor="n"><Input id="n" value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} /></Field></div>
        <Badge tone={TEMPLATE_TONE[t.status]}>{t.statusLabel} · phiên bản {t.version}</Badge>
        {editable && <Button disabled={busy} onClick={save}>Lưu nháp</Button>}
        {editable && <Button variant="primary" disabled={busy} onClick={submit}><Send />Trình ban hành</Button>}
        {editable && item.origin === 'USER' && t.version === 1 && <Button disabled={busy} onClick={reject}><Ban />Từ chối</Button>}
        {editable && <Button variant="danger" disabled={busy} onClick={remove}><Trash2 /></Button>}
        {data.canEdit && t.status === 'ACTIVE' && !item.working && <Button disabled={busy} onClick={flag}><Flag />Cần cập nhật</Button>}
        {data.canEdit && t.status === 'IN_APPROVAL' && <Button disabled={busy} onClick={() => act(() => api(`/api/legal/templates/${t.id}/withdraw`, { method: 'POST' }), 'Đã rút lại')}><Undo2 />Rút lại</Button>}
        {data.canEdit && t.status === 'ACTIVE' && !item.working && <Button disabled={busy} onClick={newVersion}><FilePlus2 />Lập phiên bản mới</Button>}
      </div>
      {t.rejectNote && t.status === 'REJECTED' && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">Pháp chế từ chối: {t.rejectNote}</p>}
      {item.needsUpdate && t.status === 'ACTIVE' && (
        <div className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          Cần cập nhật: {item.updateReasons.join('; ')}. Lập phiên bản mới để sửa.{data.canEdit && item.updateReasons.length && <Button size="sm" variant="ghost" className="ml-2" disabled={busy} onClick={unflag}>Bỏ đánh dấu</Button>}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Nguồn mẫu" htmlFor="mo">{editable ? <Select id="mo" value={meta.origin} options={opts(data.origins).filter((o) => o.value !== 'USER' || meta.origin === 'USER')} onChange={(v) => setMeta((m) => ({ ...m, origin: v }))} /> : <Input id="mo" disabled value={data.origins[meta.origin] ?? meta.origin} />}</Field>
        <Field label="Dạng" htmlFor="mf">{editable ? <Select id="mf" value={meta.form} options={opts(data.forms)} onChange={(v) => setMeta((m) => ({ ...m, form: v }))} /> : <Input id="mf" disabled value={data.forms[meta.form] ?? meta.form} />}</Field>
        {meta.origin === 'LAW' && <Field label="Phân loại mẫu pháp luật" htmlFor="ml">{editable ? <Select id="ml" value={meta.legalFormKind} options={opts(data.lawFormKinds)} onChange={(v) => setMeta((m) => ({ ...m, legalFormKind: v }))} placeholder="Chọn phân loại" /> : <Input id="ml" disabled value={data.lawFormKinds[meta.legalFormKind] ?? ''} />}</Field>}
        {meta.origin === 'LAW' && <div className="md:col-span-2"><Field label="Văn bản ban hành mẫu" htmlFor="mb"><SearchSelect id="mb" value={meta.basisLawId || null} label={item.basisLaw || null} load={loadLaws} disabled={!editable} onChange={(v) => setMeta((m) => ({ ...m, basisLawId: v ?? '' }))} clearable /></Field></div>}
        {meta.origin === 'LAW' && <Field label="Phụ lục / điều" htmlFor="ma"><Input id="ma" value={meta.basisArticle} disabled={!editable} placeholder="VD: Phụ lục II" onChange={(e) => setMeta((m) => ({ ...m, basisArticle: e.target.value }))} /></Field>}
      </div>
      <Field label="Ai được dùng mẫu này" htmlFor="seats"><MultiSelect id="seats" value={allowed} options={seats} onChange={setAllowed} disabled={!editable} placeholder="Mọi vị trí" /></Field>
      <div className="grid gap-4 xl:grid-cols-[1fr_16rem]">
        <Textarea aria-label="Nội dung mẫu" rows={28} className="font-mono text-sm" value={body} disabled={!editable} onChange={(e) => setBody(e.target.value)} />
        <div className="flex flex-col gap-1">
          <div className="mb-1 text-sm font-medium text-navy">Trường tự điền</div>
          {fields.map((p) => (
            <button key={p.key} type="button" disabled={!editable} onClick={() => setBody((b) => `${b}{{${p.key}}}`)} className="flex justify-between rounded px-2 py-1 text-left text-sm hover:bg-surface-2 disabled:cursor-default">
              <span>{p.label}</span><code className="text-xs text-muted">{`{{${p.key}}}`}</code>
            </button>
          ))}
        </div>
      </div>
      {editable && <Field label="Ghi chú thay đổi" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      {item.versions.length > 1 && <p className="text-xs text-muted">Các phiên bản: {item.versions.map((v) => `${v.version} (${v.statusLabel.toLowerCase()}, ${new Date(v.updatedAt).toLocaleDateString('vi-VN')})`).join(' · ')}</p>}
    </div>
  );
}

function NewTemplate({ register, data, defaultGroup, seats, onDone }: { register: boolean; data: Data; defaultGroup: string; seats: Option[]; onDone: (code: string) => void }) {
  const [group, setGroup] = useState(defaultGroup);
  const kinds = data.kinds[group] ?? {};
  const options = useMemo(() => Object.entries(kinds).map(([value, label]) => ({ value, label })), [kinds]);
  const [kind, setKind] = useState(options[0]?.value ?? '');
  const [form, setForm] = useState('CONTRACT');
  const [origin, setOrigin] = useState('CTG');
  const [name, setName] = useState('');
  const [allowed, setAllowed] = useState<string[]>([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const t = register
        ? await api<{ code: string }>('/api/legal/templates/register', { method: 'POST', body: { group, kind, name, body } })
        : await api<{ code: string }>('/api/legal/templates', { method: 'POST', body: { group, kind, name, body, seats: allowed, form, origin } });
      if (register) toast.success('Đã đăng ký mẫu — chờ Pháp chế xử lý');
      onDone(t.code);
    }
    catch (e) { await run(() => Promise.reject(e)); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={register ? 'Đăng ký mẫu' : 'Tạo mẫu'} description={register ? 'Mẫu bạn đang dùng; Pháp chế kiểm trùng, phân loại rồi ban hành hoặc từ chối.' : undefined} size="lg" footer={<Button variant="primary" disabled={busy || name.trim().length < 2 || body.trim().length < 20 || !kind} onClick={save}>{register ? 'Gửi đăng ký' : 'Lưu bản nháp'}</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Nhóm hợp đồng" htmlFor="g"><Select id="g" value={group} options={GROUP_OPTIONS} onChange={(v) => { setGroup(v); setKind(Object.keys(data.kinds[v] ?? {})[0] ?? ''); }} /></Field>
          <Field label="Loại hợp đồng" htmlFor="k"><Select id="k" value={kind} options={options} onChange={(v) => { setKind(v); if (!name) setName(kinds[v] ?? ''); }} /></Field>
          {!register && <Field label="Nguồn mẫu" htmlFor="o"><Select id="o" value={origin} options={opts(data.origins).filter((x) => x.value !== 'USER')} onChange={setOrigin} /></Field>}
          {!register && <Field label="Dạng" htmlFor="f"><Select id="f" value={form} options={opts(data.forms)} onChange={setForm} /></Field>}
        </div>
        <Field label="Tên mẫu" htmlFor="n"><Input id="n" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {!register && <Field label="Ai được dùng mẫu này" htmlFor="s"><MultiSelect id="s" value={allowed} options={seats} onChange={setAllowed} placeholder="Mọi vị trí" /></Field>}
        <Field label="Nội dung" htmlFor="b"><Textarea id="b" rows={14} className="font-mono text-sm" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
