'use client';

import { api, Badge, Button, Card, CardContent, Checkbox, confirm, DataTable, fold, DatePicker, Field, Input, MultiSelect, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Textarea, useData, type Tone } from '@home/ui';
import { ExternalLink, Loader2, Megaphone, Pencil, Plus, ScanSearch, Trash2 } from 'lucide-react';
import { scanDrafts } from '@/lib/legal-scan';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { Line, run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';
import { numbered } from '@/lib/legal-table';

interface Row {
  id: string; title: string; kind: string; kindLabel: string; agency: string; fields: string[]; fieldLabel: string; watched: boolean; session: string;
  postedOn: string | null; commentDue: string | null; daysLeft: number | null; status: string; statusLabel: string; storedStatus: string;
  source: string; sourceLabel: string; sourceUrl: string; summary: string; note: string; law: { id: string; number: string } | null; inBulletin: boolean;
  docKindLabel: string; files: { name: string; url: string }[]; auto: boolean;
}
interface Data { canEdit: boolean; kinds: Record<string, string>; statuses: Record<string, string>; sources: Record<string, string>; fields: { code: string; name: string; watched: boolean }[]; items: Row[] }

const TONE: Record<string, Tone> = { OPEN: 'info', CLOSED: 'neutral', SUBMITTED: 'violet', PASSED: 'success', STOPPED: 'danger' };
const options = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));
const loadLaws = async (q: string) => (await api<{ items: { id: string; number: string; title: string }[] }>(`/api/legal/laws?q=${encodeURIComponent(q)}`)).items.slice(0, 30).map((l) => ({ value: l.id, label: `${l.number} · ${l.title}` }));

function Due({ r }: { r: Row }) {
  if (!r.commentDue) return <span className="text-faint">—</span>;
  return <span className="flex items-center gap-1.5">{vnDate(r.commentDue)}{r.daysLeft !== null && r.daysLeft <= 7 && <Badge tone={r.daysLeft <= 2 ? 'danger' : 'warning'}>{r.daysLeft === 0 ? 'hôm nay' : `còn ${r.daysLeft} ngày`}</Badge>}</span>;
}

/** Legal spec v3 §1 «Dự thảo văn bản»: drafts open for comment in the fields the Khối watches, the ones chosen for the newsletter. */
export function DraftsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<Data>('/api/legal/drafts');
  const [onlyBulletin, setOnlyBulletin] = useState(false);
  const [due, setDue] = useState<string[]>([]);
  const [everyField, setEveryField] = useState(false);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const openId = params.get('id');
  const base = useMemo(() => (data?.items ?? []).filter((r) => everyField || r.watched), [data, everyField]);
  // The Khối's «Hạn góp ý» filter: still open, ending within 7 days, or past.
  const dueOf = (r: Row) => (r.daysLeft === null ? '' : r.daysLeft < 0 ? 'Đã hết hạn' : r.daysLeft <= 7 ? 'Hết hạn trong 7 ngày' : 'Còn hạn');
  const rows = useMemo(() => base.filter((r) => (!onlyBulletin || r.inBulletin) && (!due.length || due.includes(dueOf(r))) && (!q || fold(`${r.title} ${r.agency} ${r.summary}`).includes(fold(q)))), [base, onlyBulletin, due, q]);
  if (!data) return <><PageHeader title="Dự thảo văn bản" /><Skeleton className="h-96" /></>;
  const flag = async (r: Row) => (await run(() => api(`/api/legal/drafts/${r.id}/bulletin`, { method: 'PUT', body: { on: !r.inBulletin } }), r.inBulletin ? 'Đã bỏ khỏi bản tin' : 'Đã đưa vào bản tin')) && reload();
  const remove = async (r: Row) => {
    if (!(await confirm(r.title, { title: 'Xoá dự thảo?', confirmLabel: 'Xoá', danger: true }))) return;
    if (await run(() => api(`/api/legal/drafts/${r.id}`, { method: 'DELETE' }), 'Đã xoá.')) { router.push('/du-thao-van-ban'); reload(); }
  };
  const open = data.items.find((r) => r.id === openId) ?? null;
  return (
    <>
      <PageHeader title="Dự thảo văn bản" />
      <Card>
        <CardContent>
      <div className="mb-3 flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center"><Checkbox checked={onlyBulletin} onChange={setOnlyBulletin}>Đã chọn cho bản tin</Checkbox></label>
        <label className="inline-flex items-center"><Checkbox checked={everyField} onChange={setEveryField}>Cả lĩnh vực không theo dõi</Checkbox></label>
        {data.canEdit && <span className="ml-auto"><Button size="sm" disabled={scanning} onClick={async () => { setScanning(true); await scanDrafts(); setScanning(false); reload(); }}>{scanning ? <Loader2 className="animate-spin" /> : <ScanSearch />}{scanning ? 'Đang quét…' : 'Quét dự thảo'}</Button></span>}
      </div>
      <DataTable
        search={{ value: q, onChange: setQ, placeholder: 'Tìm nhanh…' }}
        filters={[{ id: 'due', label: 'Hạn góp ý', options: ['Còn hạn', 'Hết hạn trong 7 ngày', 'Đã hết hạn'].map((v) => ({ value: v, label: v })), value: due, onChange: setDue }]}
        actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm dự thảo</Button> : undefined}
        rows={rows}
        rowKey={(r) => r.id}
        paging="local"
        onRowClick={(r) => router.push(`/du-thao-van-ban?id=${r.id}`)}
        emptyText="Không có dự thảo nào"
        emptyAction={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm dự thảo</Button> : undefined}
        columns={numbered<Row>(rows, [
          { id: 'title', header: 'Dự thảo', cell: (r) => <div className="min-w-0"><div className="font-medium text-navy">{r.title}</div>{r.docKindLabel !== 'Dự thảo' && <div className="text-xs text-muted">{r.docKindLabel}</div>}</div>, value: (r) => r.title },
          { id: 'kind', header: 'Loại', value: (r) => r.kindLabel, filter: true },
          { id: 'agency', header: 'Cơ quan chủ trì', value: (r) => r.agency, filter: true, optional: true },
          { id: 'field', header: 'Lĩnh vực', value: (r) => r.fieldLabel, filter: true, optional: true },
          { id: 'session', header: 'Kỳ họp', value: (r) => r.session, filter: true },
          { id: 'posted', header: 'Ngày đăng', kind: 'date', value: (r) => r.postedOn },
          { id: 'due', header: 'Hạn góp ý', cell: (r) => <Due r={r} />, value: (r) => r.commentDue },
          { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => r.statusLabel, cell: (r) => <Badge tone={TONE[r.status]}>{r.statusLabel}</Badge> },
          { id: 'bulletin', header: 'Bản tin', kind: 'status', value: (r) => (r.inBulletin ? 'Đã chọn' : ''), cell: (r) => (r.inBulletin ? <Badge tone="violet">Đã chọn</Badge> : null) },
          { id: 'source', header: 'Nguồn', value: (r) => r.sourceLabel, filter: true },
          {
            id: 'act', header: 'Thao tác', kind: 'actions', cell: (r) => (data.canEdit ? (
              <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                <RowAction label={r.inBulletin ? 'Bỏ khỏi bản tin' : 'Đưa vào bản tin'} icon={<Megaphone />} onClick={() => flag(r)} />
                <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} />
              </span>
            ) : null),
          },
        ])}
      />
        </CardContent>
      </Card>
      <Sheet open={!!open} onOpenChange={(v) => !v && router.push('/du-thao-van-ban')}>
        {open && (
          <SheetContent title={open.title} description={open.kindLabel} size="lg"
            footer={data.canEdit ? <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => flag(open)}><Megaphone />{open.inBulletin ? 'Bỏ khỏi bản tin' : 'Đưa vào bản tin'}</Button>
              <Button onClick={() => setEditing(open)}><Pencil />Sửa</Button>
              <Button variant="ghost" onClick={() => remove(open)}><Trash2 />Xoá</Button>
            </div> : undefined}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5"><Badge tone={TONE[open.status]}>{open.statusLabel}</Badge>{open.inBulletin && <Badge tone="violet">Đã chọn cho bản tin</Badge>}{!open.watched && <Badge tone="warning">Ngoài lĩnh vực theo dõi</Badge>}</div>
              <div>
                <Line label="Cơ quan chủ trì">{open.agency || '—'}</Line>
                <Line label="Lĩnh vực">{open.fieldLabel || '—'}</Line>
                <Line label="Kỳ họp">{open.session || '—'}</Line>
                <Line label="Ngày đăng">{vnDate(open.postedOn)}</Line>
                <Line label="Hạn góp ý"><Due r={open} /></Line>
                <Line label="Nguồn">{open.sourceUrl ? <a className="inline-flex items-center gap-1 text-link" href={open.sourceUrl} target="_blank" rel="noreferrer">{open.sourceLabel}<ExternalLink className="size-3.5" /></a> : open.sourceLabel}</Line>
                <Line label="Văn bản ban hành">{open.law ? <Link className="text-link" href={`/tra-cuu-phap-luat/${open.law.id}`}>{open.law.number}</Link> : '—'}</Line>
                {open.note && <Line label="Ghi chú">{open.note}</Line>}
                {open.files.length > 0 && <Line label="Tệp trên cổng">{open.files.map((f) => <a key={f.url} className="block text-link" href={f.url} target="_blank" rel="noreferrer">{f.name}</a>)}</Line>}
              </div>
              {open.summary && <p className="whitespace-pre-wrap text-sm">{open.summary}</p>}
              <div>
                <h3 className="mb-2 text-lg font-semibold text-navy">Tệp dự thảo</h3>
                <Attachments ownerType="lawdraft" ownerId={open.id} canEdit={data.canEdit} />
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>
      {editing && <DraftSheet meta={data} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); reload(); router.push(`/du-thao-van-ban?id=${id}`); }} />}
    </>
  );
}

function DraftSheet({ meta, row, onClose, onSaved }: { meta: Data; row: Row | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    title: row?.title ?? '', kind: row?.kind ?? '', agency: row?.agency ?? '', session: row?.session ?? '', postedOn: row?.postedOn ?? '', commentDue: row?.commentDue ?? '',
    status: row?.storedStatus ?? 'OPEN', source: row?.source ?? 'GOVERNMENT', sourceUrl: row?.sourceUrl ?? '', summary: row?.summary ?? '', note: row?.note ?? '',
  });
  const [fields, setFields] = useState<string[]>(row?.fields ?? []);
  const [law, setLaw] = useState<{ id: string; label: string } | null>(row?.law ? { id: row.law.id, label: row.law.number } : null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    let id = row?.id ?? '';
    const body = { ...f, fields, postedOn: f.postedOn || null, commentDue: f.commentDue || null, lawId: law?.id ?? null };
    const ok = await run(async () => {
      if (row) await api(`/api/legal/drafts/${row.id}`, { method: 'PATCH', body });
      else id = (await api<{ id: string }>('/api/legal/drafts', { method: 'POST', body })).id;
    }, row ? 'Đã lưu.' : 'Đã thêm dự thảo.');
    setBusy(false);
    if (ok) onSaved(id);
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={row ? 'Sửa dự thảo' : 'Thêm dự thảo'} size="lg" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 5 || !f.kind} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Tên dự thảo" htmlFor="d-t"><Input id="d-t" value={f.title} onChange={(e) => set('title')(e.target.value)} placeholder="Dự thảo Luật Nhà ở (sửa đổi)" /></Field></div>
          <Field label="Loại" htmlFor="d-k"><Select id="d-k" value={f.kind || undefined} options={options(meta.kinds)} onChange={set('kind')} /></Field>
          <Field label="Trạng thái" htmlFor="d-s"><Select id="d-s" value={f.status} options={options(meta.statuses)} onChange={set('status')} /></Field>
          <Field label="Cơ quan chủ trì" htmlFor="d-a"><Input id="d-a" value={f.agency} onChange={(e) => set('agency')(e.target.value)} placeholder="Bộ Xây dựng" /></Field>
          <Field label="Kỳ họp" htmlFor="d-ss"><Input id="d-ss" value={f.session} onChange={(e) => set('session')(e.target.value)} placeholder="Kỳ họp thứ 11" /></Field>
          <Field label="Ngày đăng" htmlFor="d-p"><DatePicker id="d-p" value={f.postedOn} onChange={set('postedOn')} clearable /></Field>
          <Field label="Hạn góp ý" htmlFor="d-d"><DatePicker id="d-d" value={f.commentDue} onChange={set('commentDue')} clearable /></Field>
          <div className="sm:col-span-2"><Field label="Lĩnh vực" htmlFor="d-f"><MultiSelect id="d-f" value={fields} options={meta.fields.map((x) => ({ value: x.code, label: x.name }))} onChange={setFields} placeholder="Để trống: chọn theo từ khoá" /></Field></div>
          <Field label="Nguồn" htmlFor="d-src"><Select id="d-src" value={f.source} options={options(meta.sources)} onChange={set('source')} /></Field>
          <Field label="Đường dẫn" htmlFor="d-u"><Input id="d-u" value={f.sourceUrl} onChange={(e) => set('sourceUrl')(e.target.value)} placeholder="https://chinhphu.vn/du-thao-vbqppl/…" /></Field>
          <div className="sm:col-span-2"><Field label="Văn bản ban hành" htmlFor="d-l"><SearchSelect id="d-l" value={law?.id ?? null} label={law?.label} load={loadLaws} clearable onChange={(v, o) => setLaw(v && o ? { id: v, label: o.label } : null)} placeholder="Tìm trong Tra cứu pháp luật" /></Field></div>
          <div className="sm:col-span-2"><Field label="Mô tả" htmlFor="d-m"><Textarea id="d-m" rows={4} value={f.summary} onChange={(e) => set('summary')(e.target.value)} /></Field></div>
          <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="d-n"><Textarea id="d-n" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
