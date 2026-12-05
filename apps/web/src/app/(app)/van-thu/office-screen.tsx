'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { AlarmClock, FileDown, FileText, Inbox, PenLine, Plus, Reply, Search, Send, Stamp, Trash2, UserCheck } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KIND, KIND_OPTIONS, regNo, statusOf, SUPERSEDED, type LetterKind, type LetterRow } from '@/lib/office';
import { vnDate } from '@/lib/schedule';
import { ProjectName } from '@/components/project-name';

type Row = LetterRow & { assignee: string | null; createdBy: string; overdue: boolean; mine: boolean; draft: boolean };
interface Data { canRegister: boolean; canReadBooks: boolean; canAssign: boolean; letters: Row[] }
type Tab = 'in' | 'out' | 'overdue' | 'register' | 'seal';
interface BookRow { id: string; letterId: string; seq: number; number: string; kind: LetterKind | null; subject: string; counterpart: string; state: 'ISSUED' | 'NUMBERED' | 'VOID'; on: string | null; by: string; reason: string }
type Late = Row & { since: string; late: number };
interface Overdue { unassigned: Late[]; open: Late[]; signed: Late[] }
interface Seal { id: string; usedOn: string; letterId: string | null; document: string; signer: string; copies: number; by: string }

const today = () => new Date().toISOString().slice(0, 10);
const flags = (l: Row) => (
  <span className="flex flex-wrap gap-1">
    {l.urgent && <Badge tone="danger">Khẩn</Badge>}
    {l.confidential && <Badge tone="violet">Mật</Badge>}
    {l.fromState && <Badge tone="info">Cơ quan nhà nước</Badge>}
  </span>
);

/** QT-HC-01: the register of letters in and out, the week's overdue list and the seal book. */
/** `title`: «Soạn văn bản» when reached from the legal menu, where the customer's app names it so; it opens on letters out. */
export function OfficeScreen({ title = 'Văn thư', start = 'in' }: { title?: string; start?: Tab } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const { data, reload } = useData<Data>(`/api/office/letters${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  const office = !!(data?.canRegister || data?.canAssign);
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || start);
  const [filter, setFilter] = useState<'all' | 'NEW' | 'OPEN' | 'SIGNED' | 'late'>('all');
  const [registering, setRegistering] = useState(false);

  const rows = useMemo(() => (data?.letters ?? []).filter((l) => (tab === 'in' ? l.direction === 'IN' : l.direction === 'OUT')).filter((l) => (filter === 'all' ? true : filter === 'late' ? l.overdue : l.status === filter)), [data, tab, filter]);
  const count = (f: (l: Row) => boolean) => String(data?.letters.filter(f).length ?? 0);
  const pick = (t: Tab, f: typeof filter) => { setTab(t); setFilter(f); };

  const inCols: Column<Row>[] = [
    { id: 'seq', header: 'Số đến', kind: 'code', value: (l) => regNo(l) },
    { id: 'received', header: 'Ngày đến', kind: 'date', value: (l) => vnDate(l.receivedOn ?? l.issuedOn) },
    { id: 'number', header: 'Số, ký hiệu', kind: 'code', value: (l) => l.number || '—' },
    { id: 'from', header: 'Nơi gửi', value: (l) => l.counterpart },
    { id: 'subject', header: 'Trích yếu', cell: (l) => <div><div>{l.subject}</div>{flags(l)}</div> },
    { id: 'project', header: 'Dự án', kind: 'code', cell: (l) => <ProjectName code={l.projectCode} />, value: (l) => l.projectCode ?? '' },
    { id: 'assignee', header: 'Người xử lý', value: (l) => l.assignee ?? '' },
    { id: 'due', header: 'Hạn xử lý', kind: 'date', value: (l) => vnDate(l.replyDue) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => (l.overdue ? <Badge tone="danger">{l.status === 'NEW' ? 'Quá hạn phân công, chờ Văn thư giao người' : `Quá hạn xử lý${l.assignee ? `, chờ ${l.assignee}` : ''}`}</Badge> : <Badge tone={statusOf(l).tone}>{statusOf(l).label}</Badge>) },
    {
      id: 'act', header: '', kind: 'actions', cell: (l) => (l.status === 'OPEN' && (data?.canRegister || l.mine) ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Soạn văn bản trả lời" icon={<Reply />} onClick={() => router.push(`/van-thu/soan?reply=${l.id}`)} /></span>
      ) : null),
    },
  ];
  const outCols: Column<Row>[] = [
    { id: 'number', header: 'Số, ký hiệu', kind: 'code', value: (l) => l.number || '' },
    { id: 'issued', header: 'Ngày', kind: 'date', value: (l) => vnDate(l.issuedOn) },
    { id: 'kind', header: 'Loại', value: (l) => KIND[l.kind] },
    { id: 'to', header: 'Nơi nhận', value: (l) => l.counterpart },
    { id: 'subject', header: 'Trích yếu', cell: (l) => <div><div>{l.subject}</div>{flags(l)}{l.supersededMode && <Badge tone="warning">{SUPERSEDED[l.supersededMode]}</Badge>}</div> },
    { id: 'by', header: 'Người soạn', value: (l) => l.createdBy },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => (l.overdue ? <Badge tone="danger">Quá hạn phát hành</Badge> : <Badge tone={statusOf(l).tone}>{statusOf(l).label}</Badge>) },
    {
      id: 'act', header: '', kind: 'actions', cell: (l) => (l.draft ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowAction label="Trình ký" icon={<Send />} onClick={async () => {
            if (!(await confirm(`Trình ký ${KIND[l.kind].toLowerCase()} gửi ${l.counterpart}?`, { confirmLabel: 'Trình ký' }))) return;
            await api(`/api/office/letters/${l.id}/submit`, { method: 'POST' }).then(() => { toast.success('Đã trình ký'); reload(); }, (e: Error) => toast.error(e.message));
          }} />
          <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => {
            if (!(await confirm('Xoá dự thảo này?', { danger: true, confirmLabel: 'Xoá' }))) return;
            await api(`/api/office/letters/${l.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message));
          }} />
        </span>
      ) : null),
    },
  ];

  const exportRows = () => downloadXlsx(
    tab === 'in' ? 'So-van-ban-den' : 'So-van-ban-di',
    tab === 'in' ? ['Số đến', 'Ngày đến', 'Số, ký hiệu', 'Ngày văn bản', 'Nơi gửi', 'Trích yếu', 'Tóm tắt', 'Dự án', 'Người xử lý', 'Hạn xử lý', 'Trạng thái'] : ['Số, ký hiệu', 'Ngày', 'Loại', 'Nơi nhận', 'Trích yếu', 'Người soạn', 'Trạng thái'],
    rows.map((l) => (tab === 'in'
      ? [regNo(l), vnDate(l.receivedOn), l.number, vnDate(l.issuedOn), l.counterpart, l.subject, l.summary, l.projectCode, l.assignee, vnDate(l.replyDue), statusOf(l).label]
      : [l.number, vnDate(l.issuedOn), KIND[l.kind], l.counterpart, l.subject, l.createdBy, statusOf(l).label])),
  );

  const tabs: { value: Tab; label: string }[] = [
    { value: 'in', label: 'Văn bản đến' }, { value: 'out', label: 'Văn bản đi' },
    ...(office ? [{ value: 'overdue' as const, label: 'Quá hạn' }] : []),
    ...(data?.canReadBooks ? [{ value: 'register' as const, label: 'Sổ số' }, { value: 'seal' as const, label: 'Sổ dấu' }] : []),
  ];
  return (
    <>
      <PageHeader
        title={title}
        actions={
          <div className="flex flex-wrap gap-2">
            {(tab === 'in' || tab === 'out') && <Button size="sm" disabled={!data} onClick={exportRows}><FileDown />Xuất Excel</Button>}
            <Button size="sm" onClick={() => router.push('/van-thu/soan')}><PenLine />Soạn văn bản đi</Button>
            {data?.canRegister && <Button size="sm" variant="primary" onClick={() => setRegistering(true)}><Plus />Vào sổ văn bản đến</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Chờ phân công" value={count((l) => l.status === 'NEW')} icon={Inbox} tone="info" onClick={() => pick('in', 'NEW')} active={tab === 'in' && filter === 'NEW'} />
            <StatCard label="Đang xử lý" value={count((l) => l.status === 'OPEN')} icon={UserCheck} tone="warning" onClick={() => pick('in', 'OPEN')} active={tab === 'in' && filter === 'OPEN'} />
            <StatCard label="Chờ phát hành" value={count((l) => l.status === 'SIGNED')} icon={Send} tone="violet" onClick={() => pick('out', 'SIGNED')} active={tab === 'out' && filter === 'SIGNED'} />
            <StatCard label="Quá hạn" value={count((l) => l.overdue)} icon={AlarmClock} tone={data.letters.some((l) => l.overdue) ? 'danger' : 'success'} onClick={() => (office ? pick('overdue', 'all') : pick('in', 'late'))} active={tab === 'overdue' || filter === 'late'} />
          </div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <Tabs tabs={tabs} value={tab} onChange={(t) => pick(t, 'all')} />
            {(tab === 'in' || tab === 'out') && (
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <Input aria-label="Tìm văn bản" className="pl-9" placeholder="Tìm theo số, nơi gửi, nội dung…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            )}
          </div>
          {tab === 'in' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={inCols} rows={rows} paging="local" rowKey={(l) => l.id} onRowClick={(l) => router.push(`/van-thu/${l.id}`)} emptyText={query ? 'Không tìm thấy văn bản' : 'Chưa có văn bản đến'} />}
          {tab === 'out' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={outCols} rows={rows} paging="local" rowKey={(l) => l.id} onRowClick={(l) => router.push(`/van-thu/${l.id}`)} emptyText={query ? 'Không tìm thấy văn bản' : 'Chưa có văn bản đi'} />}
          {tab === 'overdue' && <OverdueTab />}
          {tab === 'register' && <RegisterTab />}
          {tab === 'seal' && <SealTab canEdit={!!data?.canRegister} />}
        </>
      )}
      <Dialog open={registering} onOpenChange={setRegistering}>{registering && <RegisterIn onDone={(id) => { setRegistering(false); router.push(`/van-thu/${id}`); }} />}</Dialog>
    </>
  );
}

/** QT-HC-01 step 5: what is late this week, in three lists, for the weekly report. */
function OverdueTab() {
  const router = useRouter();
  const { data } = useData<Overdue>('/api/office/overdue');
  if (!data) return <Skeleton className="h-64" />;
  const cols = (who: string, from: string): Column<Late>[] => [
    { id: 'no', header: 'Số', kind: 'code', value: (l) => l.number || regNo(l) },
    { id: 'cp', header: 'Nơi gửi, nhận', value: (l) => l.counterpart },
    { id: 'subject', header: 'Trích yếu', value: (l) => l.subject },
    { id: 'who', header: who, value: (l) => (who === 'Người soạn' ? l.createdBy : l.assignee ?? '') },
    { id: 'since', header: from, kind: 'date', value: (l) => vnDate(l.since) },
    { id: 'late', header: 'Trễ', kind: 'number', cell: (l) => <Badge tone="danger">{l.late} ngày</Badge> },
  ];
  const all = [...data.unassigned.map((l) => ['Chưa phân công', l] as const), ...data.open.map((l) => ['Quá hạn xử lý', l] as const), ...data.signed.map((l) => ['Chưa phát hành', l] as const)];
  const go = (l: Late) => router.push(`/van-thu/${l.id}`);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <Button size="sm" disabled={!all.length} onClick={() => downloadXlsx(`Van-ban-qua-han-${today()}`, ['Nhóm', 'Số', 'Nơi gửi, nhận', 'Trích yếu', 'Người xử lý', 'Người soạn', 'Từ ngày', 'Trễ (ngày)'], all.map(([g, l]) => [g, l.number || regNo(l), l.counterpart, l.subject, l.assignee, l.createdBy, vnDate(l.since), l.late]))}><FileDown />Xuất báo cáo tuần</Button>
      </div>
      {/* read only: the weekly overdue report; each row opens the letter, where it is handled */}
      <section><h3 className="mb-2 text-sm font-semibold text-navy">Chưa phân công trong ngày ({data.unassigned.length})</h3><DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols('Người xử lý', 'Ngày đến')} rows={data.unassigned} paging="local" rowKey={(l) => l.id} onRowClick={go} emptyText="Không có" /></section>
      <section><h3 className="mb-2 text-sm font-semibold text-navy">Quá hạn xử lý ({data.open.length})</h3><DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols('Người xử lý', 'Hạn xử lý')} rows={data.open} paging="local" rowKey={(l) => l.id} onRowClick={go} emptyText="Không có" /></section>
      <section><h3 className="mb-2 text-sm font-semibold text-navy">Đã ký, chưa phát hành ({data.signed.length})</h3><DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols('Người soạn', 'Hạn phát hành')} rows={data.signed} paging="local" rowKey={(l) => l.id} onRowClick={go} emptyText="Không có" /></section>
    </div>
  );
}

/** QC-10 Điều 3: every use of the seal. */
const BOOK_STATE: Record<BookRow['state'], { label: string; tone: 'success' | 'info' | 'neutral' }> = { ISSUED: { label: 'Đã phát hành', tone: 'success' }, NUMBERED: { label: 'Đã cấp số, chờ phát hành', tone: 'info' }, VOID: { label: 'Đã hủy số', tone: 'neutral' } };

/** Legal spec v3 §2.5: the year's numbers in order; a voided one stays with its reason so the run has no silent gap. */
function RegisterTab() {
  const router = useRouter();
  const year = new Date().getFullYear();
  const [y, setY] = useState(String(year));
  const { data } = useData<{ rows: BookRow[] }>(`/api/office/register?year=${y}`);
  const cols: Column<BookRow>[] = [
    { id: 'seq', header: 'Số thứ tự', kind: 'number', value: (r) => String(r.seq) },
    { id: 'number', header: 'Số, ký hiệu', kind: 'code', cell: (r) => <span className={r.state === 'VOID' ? 'text-muted line-through' : ''}>{r.number}</span>, value: (r) => r.number },
    { id: 'kind', header: 'Loại', value: (r) => (r.kind ? KIND[r.kind] : '') },
    { id: 'subject', header: 'Trích yếu', value: (r) => (r.state === 'VOID' ? `Lý do hủy: ${r.reason}` : r.subject) },
    { id: 'st', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={BOOK_STATE[r.state].tone}>{BOOK_STATE[r.state].label}</Badge>, value: (r) => BOOK_STATE[r.state].label },
    { id: 'on', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.on) },
    { id: 'by', header: 'Người cấp, hủy', value: (r) => r.by },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Mở văn bản" icon={<FileText />} onClick={() => router.push(`/van-thu/${r.letterId}`)} /></span> },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-32"><Select id="book-year" value={y} options={[year, year - 1, year - 2].map((v) => ({ value: String(v), label: `Năm ${v}` }))} onChange={setY} /></div>
        <Button size="sm" disabled={!data?.rows.length} onClick={() => downloadXlsx(`So-so-van-ban-${y}`, ['Số thứ tự', 'Số, ký hiệu', 'Loại', 'Trích yếu', 'Tình trạng', 'Ngày', 'Người cấp, hủy', 'Lý do hủy'], (data?.rows ?? []).map((r) => [r.seq, r.number, r.kind ? KIND[r.kind] : '', r.subject, BOOK_STATE[r.state].label, vnDate(r.on), r.by, r.reason]))}><FileDown />Xuất Excel</Button>
      </div>
      {!data ? <Skeleton className="h-48" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data.rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/van-thu/${r.letterId}`)} emptyText="Chưa cấp số văn bản nào trong năm" />}
    </div>
  );
}

function SealTab({ canEdit }: { canEdit: boolean }) {
  const year = new Date().getFullYear();
  const [y, setY] = useState(String(year));
  const { data, reload } = useData<Seal[]>(`/api/office/seal?year=${y}`);
  const [adding, setAdding] = useState(false);
  const cols: Column<Seal>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (s) => vnDate(s.usedOn) },
    { id: 'doc', header: 'Văn bản đóng dấu', value: (s) => s.document },
    { id: 'signer', header: 'Người ký', value: (s) => s.signer },
    { id: 'copies', header: 'Số bản', kind: 'number', value: (s) => String(s.copies) },
    { id: 'by', header: 'Văn thư', value: (s) => s.by },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-32"><Select id="seal-year" value={y} options={[year, year - 1, year - 2].map((v) => ({ value: String(v), label: `Năm ${v}` }))} onChange={setY} /></div>
        <div className="flex gap-2">
          <Button size="sm" disabled={!data?.length} onClick={() => downloadXlsx(`So-dau-${y}`, ['Ngày', 'Văn bản', 'Người ký', 'Số bản', 'Văn thư'], (data ?? []).map((s) => [vnDate(s.usedOn), s.document, s.signer, s.copies, s.by]))}><FileDown />Xuất Excel</Button>
          {canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Stamp />Ghi sổ dấu</Button>}
        </div>
      </div>
      {!data ? <Skeleton className="h-48" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data} paging="local" rowKey={(s) => s.id} emptyText="Chưa đóng dấu văn bản nào" />}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <AddSeal onDone={() => { setAdding(false); reload(); }} />}</Dialog>
    </div>
  );
}

function AddSeal({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ usedOn: today(), document: '', signer: '', copies: '1' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/office/seal', { method: 'POST', body: { ...f, copies: Number(f.copies) } }); toast.success('Đã ghi sổ dấu'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Ghi sổ dấu" footer={<Button variant="primary" disabled={busy || f.document.trim().length < 2 || f.signer.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày đóng dấu" htmlFor="su"><DatePicker id="su" value={f.usedOn} onChange={(v) => setF((x) => ({ ...x, usedOn: v }))} /></Field>
        <Field label="Số bản" htmlFor="sc"><Input id="sc" type="number" min={1} value={f.copies} onChange={(e) => setF((x) => ({ ...x, copies: e.target.value }))} /></Field>
        <div className="sm:col-span-2"><Field label="Văn bản đóng dấu" htmlFor="sd"><Input id="sd" placeholder="Hợp đồng số…, biên bản…" value={f.document} onChange={(e) => setF((x) => ({ ...x, document: e.target.value }))} /></Field></div>
        <div className="sm:col-span-2"><Field label="Người đã ký" htmlFor="ss"><Input id="ss" value={f.signer} onChange={(e) => setF((x) => ({ ...x, signer: e.target.value }))} /></Field></div>
      </div>
    </DialogContent>
  );
}

/** Step 1: the scan first; the AI fills in what the clerk leaves empty, and the page that opens shows what it read. */
function RegisterIn({ onDone }: { onDone: (id: string) => void }) {
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects?all=1');
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ receivedOn: today(), number: '', issuedOn: '', counterpart: '', subject: '', kind: 'LETTER' as LetterKind, projectCode: '', fromState: false, urgent: false, confidential: false, note: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ok = !!file || (f.counterpart.trim().length >= 2 && f.subject.trim().length >= 2);
  const save = async () => {
    setBusy('Đang vào sổ…');
    try {
      const { id, seq } = await api<{ id: string; seq: number }>('/api/office/letters/in', { method: 'POST', body: { ...f, issuedOn: f.issuedOn || null, projectCode: f.projectCode || null } });
      if (file) {
        setBusy('Đang tải bản scan…');
        const form = new FormData();
        form.set('ownerType', 'letter');
        form.set('ownerId', id);
        form.set('file', file);
        await api('/upload/files', { method: 'POST', body: form });
        setBusy('AI đang đọc văn bản…');
        try { await api(`/api/office/letters/${id}/read`, { method: 'POST' }); } catch (e) { toast.error((e as Error).message); }
      }
      toast.success(`Đã vào sổ, số đến ${seq}`);
      onDone(id);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  return (
    <DialogContent title="Vào sổ văn bản đến" size="lg" footer={<Button variant="primary" disabled={!!busy || !ok} onClick={save}>{busy ?? 'Vào sổ'}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Bản scan" htmlFor="scan">
            <div className="flex items-center gap-2">
              <Button id="scan" size="sm" onClick={() => picker.current?.click()}><Plus />{file ? 'Đổi tệp' : 'Chọn tệp'}</Button>
              <span className="truncate text-sm text-muted">{file?.name ?? 'PDF hoặc ảnh chụp văn bản'}</span>
              <input ref={picker} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          </Field>
        </div>
        <Field label="Ngày đến" htmlFor="rv"><DatePicker id="rv" value={f.receivedOn} onChange={(v) => set({ receivedOn: v })} /></Field>
        <Field label="Loại văn bản" htmlFor="kd"><Select id="kd" value={f.kind} options={KIND_OPTIONS} onChange={(v) => set({ kind: v as LetterKind })} /></Field>
        <Field label="Số, ký hiệu" htmlFor="nb"><Input id="nb" placeholder={file ? 'AI đọc từ bản scan' : ''} value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
        <Field label="Ngày văn bản" htmlFor="is"><DatePicker id="is" value={f.issuedOn} onChange={(v) => set({ issuedOn: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Nơi gửi" htmlFor="cp"><Input id="cp" placeholder={file ? 'AI đọc từ bản scan' : ''} value={f.counterpart} onChange={(e) => set({ counterpart: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="sj"><Input id="sj" placeholder={file ? 'AI đọc từ bản scan' : ''} value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field></div>
        <Field label="Dự án" htmlFor="pj"><Select id="pj" value={f.projectCode} options={[{ value: '', label: 'Không thuộc dự án' }, ...(projects ?? []).map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]} onChange={(v) => set({ projectCode: v })} /></Field>
        <div className="flex flex-wrap items-end gap-4 pb-2">
          <Checkbox checked={f.fromState} onChange={(v) => set({ fromState: v })}>Cơ quan nhà nước</Checkbox>
          <Checkbox checked={f.urgent} onChange={(v) => set({ urgent: v })}>Khẩn</Checkbox>
          <Checkbox checked={f.confidential} onChange={(v) => set({ confidential: v })}>Mật</Checkbox>
        </div>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}
