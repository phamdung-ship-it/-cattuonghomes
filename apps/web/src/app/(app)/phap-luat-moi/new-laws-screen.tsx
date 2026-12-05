'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, fold, Input, PageHeader, RowAction, Select, Skeleton, SuggestInput, Tabs, Textarea, toast, useData } from '@home/ui';
import { Ban, BookOpen, ClipboardList, Inbox, Loader2, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { run, todayVn } from '@/lib/legal-office';
import { CsvButton, numbered } from '@/lib/legal-table';
import { collectGazette } from '@/lib/legal-scan';

interface Row {
  id: string; number: string; title: string; summary: string; issuer: string; issuedOn: string | null; effectiveOn: string | null; docType: string | null;
  detectedLabel: string; affects: string; affectsId: string | null; fetchedAt: string | null; source: string; sourceLabel: string; detailUrl: string; pdfUrl: string; docxUrl: string;
  official: boolean; review: string; reviewNote: string; reviewedBy: string; reviewedAt: string | null; lawId: string | null;
}
interface Data { tab: string; tabs: Record<string, string>; counts: Record<string, number>; canEdit: boolean; types: Record<string, string>; issuers: string[]; items: Row[] }

const when = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * SCR-P01-01 «Văn bản mới phát hiện»: the queue of texts collected from Công báo at 06:30 and 13:30. Pháp chế checks each against
 * the original, then accepts it into the library (still to be verified there) or rejects it as unrelated or a duplicate.
 */
export function NewLawsScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState('PENDING');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [accepting, setAccepting] = useState<Row | null>(null);
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const { data, reload } = useData<Data>(`/api/legal/new-laws?review=${tab}`);
  // ?from=<run start> shows what one run brought; ?today=1 what came in today.
  const fromQ = params.get('from');
  const since = fromQ && !Number.isNaN(Date.parse(fromQ)) ? new Date(fromQ) : params.get('today') ? new Date(`${todayVn()}T00:00:00+07:00`) : null;
  const setSince = (p: Record<string, string> | null) => router.replace(`/phap-luat-moi${p ? `?${new URLSearchParams(p)}` : ''}`);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => (!since || (r.fetchedAt && new Date(r.fetchedAt) >= since)) && (!q || fold(`${r.number} ${r.title} ${r.affects}`).includes(fold(q)))), [data, q, since]);
  if (!data) return <><PageHeader title="Văn bản mới phát hiện" /><Skeleton className="h-96" /></>;
  const collect = async () => {
    setBusy(true);
    const r = await collectGazette();
    setBusy(false);
    if (r?.added) { setTab('PENDING'); setSince({ from: r.from }); }
    reload();
  };
  const pending = tab === 'PENDING';
  const columns = numbered<Row>(rows, [
    { id: 'number', header: 'Số hiệu', kind: 'code', value: (r) => r.number },
    { id: 'title', header: 'Trích yếu', cell: (r) => <span className="block truncate">{r.title}</span>, value: (r) => r.title },
    { id: 'issuedOn', header: 'Ngày ban hành', kind: 'date', value: (r) => r.issuedOn },
    { id: 'effectiveOn', header: 'Hiệu lực (gợi ý)', kind: 'date', value: (r) => r.effectiveOn },
    { id: 'detected', header: 'Loại phát hiện', kind: 'status', value: (r) => r.detectedLabel, cell: (r) => <Badge tone={r.detectedLabel === 'Mới' ? 'info' : 'warning'}>{r.detectedLabel}</Badge> },
    { id: 'affects', header: 'Văn bản bị tác động', optional: true, cell: (r) => (r.affectsId ? <Link className="text-link" href={`/tra-cuu-phap-luat/${r.affectsId}`} onClick={(e) => e.stopPropagation()}>{r.affects}</Link> : r.affects), value: (r) => r.affects },
    { id: 'fetchedAt', header: 'Thu lúc', kind: 'datetime', value: (r) => r.fetchedAt },
    { id: 'source', header: 'Nguồn', cell: (r) => (r.detailUrl ? <a className="text-link" href={r.detailUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{r.sourceLabel}</a> : r.sourceLabel), value: (r) => r.sourceLabel },
    ...(pending ? [] : [
      { id: 'by', header: 'Người kiểm', value: (r: Row) => r.reviewedBy },
      { id: 'note', header: 'Lý do', optional: true, value: (r: Row) => r.reviewNote },
    ]),
    {
      id: 'act', header: 'Thao tác', kind: 'actions', cell: (r) => (
        <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {pending && canEdit && <Button size="sm" variant="primary" onClick={() => setAccepting(r)}>Tiếp nhận</Button>}
          {pending && canEdit && <Button size="sm" onClick={() => setRejecting(r)}><Ban />Loại</Button>}
          {r.lawId && <RowAction label="Mở văn bản" icon={<BookOpen />} onClick={() => router.push(`/tra-cuu-phap-luat/${r.lawId}`)} />}
        </span>
      ),
    },
  ]);
  return (
    <>
      <PageHeader
        title="Văn bản mới phát hiện"
        description="Nguồn: Công báo Chính phủ (congbao.chinhphu.vn), tự thu lúc 6:30 và 13:30 hằng ngày. Văn bản về đây chỉ là chờ kiểm duyệt, chưa là căn cứ."
        actions={<div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => router.push('/phap-luat-moi/danh-gia')}><ClipboardList />Đánh giá tác động, việc rà soát</Button>
          {canEdit && <Button size="sm" variant="primary" disabled={busy} onClick={collect}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}Thu thập ngay</Button>}
        </div>}
      />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={Object.entries(data.tabs).map(([value, label]) => ({ value, label, count: data.counts[value] ?? 0 }))} />
      <DataTable
        search={{ value: q, onChange: setQ, placeholder: 'Tìm số hiệu, trích yếu…' }}
        actions={<div className="flex gap-2">
          {since ? <Button size="sm" onClick={() => setSince(null)}><X />{fromQ ? `Lượt quét ${when(fromQ)}` : 'Mới thu hôm nay'} · {rows.length}</Button> : <Button size="sm" onClick={() => setSince({ today: '1' })}><Inbox />Mới thu hôm nay</Button>}
          <CsvButton name="van-ban-moi" columns={columns} rows={rows} />
        </div>}
        rows={rows}
        rowKey={(r) => r.id}
        paging="local"
        onRowClick={(r) => (pending && canEdit ? setAccepting(r) : r.lawId ? router.push(`/tra-cuu-phap-luat/${r.lawId}`) : r.detailUrl ? window.open(r.detailUrl, '_blank') : undefined)}
        emptyText={pending ? 'Không có văn bản chờ kiểm duyệt' : 'Không có văn bản'}
        columns={columns}
      />
      <Dialog open={!!accepting} onOpenChange={(o) => !o && setAccepting(null)}>{accepting && <AcceptForm row={accepting} data={data} onDone={(id) => { setAccepting(null); reload(); router.push(`/tra-cuu-phap-luat/${id}`); }} />}</Dialog>
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>{rejecting && <RejectForm row={rejecting} onDone={() => { setRejecting(null); reload(); }} />}</Dialog>
    </>
  );
}

function AcceptForm({ row, data, onDone }: { row: Row; data: Data; onDone: (lawId: string) => void }) {
  const [f, setF] = useState({
    number: row.number, title: row.title, docType: row.docType ?? 'DECREE', issuer: row.issuer || (/NĐ-CP/.test(row.number) ? 'Chính phủ' : /QĐ-TTg/.test(row.number) ? 'Thủ tướng Chính phủ' : /\/QH\d+/.test(row.number) ? 'Quốc hội' : ''),
    issuedOn: row.issuedOn ?? '', validFrom: row.effectiveOn ?? '', sourceUrl: row.detailUrl, checkedSource: '', checkedOn: '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const ok = f.number.trim().length >= 2 && f.title.trim().length >= 3 && (row.official || (f.checkedSource.trim() && f.checkedOn));
  const save = async () => {
    setBusy(true);
    try {
      const got = await api<{ id: string; articles: number; pdf: boolean }>(`/api/legal/new-laws/${row.id}/accept`, { method: 'POST', body: { ...f, issuedOn: f.issuedOn || null, validFrom: f.validFrom || null, checkedOn: f.checkedOn || null, checkedSource: f.checkedSource || undefined } });
      toast.success(`Đã tiếp nhận. Văn bản chờ xác minh trước khi dùng làm căn cứ.${got.articles ? ` Đã lấy bản gốc từ Công báo, tách ${got.articles} điều.` : got.pdf ? ' Bản gốc PDF có ở đường dẫn Công báo.' : ''}`);
      onDone(got.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <DialogContent title="Tiếp nhận văn bản mới" description="Kiểm số hiệu, trích yếu, loại, cơ quan, ngày hiệu lực so với bản gốc trước khi tiếp nhận." size="lg" footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>{busy && <Loader2 className="animate-spin" />}Tiếp nhận</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số hiệu" htmlFor="a-n"><Input id="a-n" value={f.number} onChange={(e) => set('number')(e.target.value)} /></Field>
        <Field label="Loại văn bản" htmlFor="a-t"><Select id="a-t" value={f.docType} options={Object.entries(data.types).map(([value, label]) => ({ value, label }))} onChange={set('docType')} /></Field>
        <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="a-ti"><Textarea id="a-ti" rows={3} value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Cơ quan ban hành" htmlFor="a-i"><SuggestInput id="a-i" value={f.issuer} options={data.issuers} onChange={set('issuer')} placeholder="Chọn hoặc ghi tên cơ quan" /></Field>
        <Field label="Ngày ban hành" htmlFor="a-d"><DatePicker id="a-d" value={f.issuedOn} onChange={set('issuedOn')} clearable /></Field>
        <Field label="Hiệu lực từ" htmlFor="a-v"><DatePicker id="a-v" value={f.validFrom} onChange={set('validFrom')} clearable /></Field>
        <Field label="Đường dẫn bản gốc" htmlFor="a-u"><Input id="a-u" value={f.sourceUrl} onChange={(e) => set('sourceUrl')(e.target.value)} /></Field>
        {!row.official && (
          <>
            <Field label="Nguồn chính thức đã đối chiếu" htmlFor="a-cs"><SuggestInput id="a-cs" value={f.checkedSource} options={['Công báo (congbao.chinhphu.vn)', 'Cơ sở dữ liệu quốc gia về VBQPPL (vbpl.vn)', 'Bản gốc có dấu']} onChange={set('checkedSource')} /></Field>
            <Field label="Ngày đối chiếu" htmlFor="a-co"><DatePicker id="a-co" value={f.checkedOn} onChange={set('checkedOn')} /></Field>
          </>
        )}
      </div>
    </DialogContent>
  );
}

function RejectForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [duplicate, setDuplicate] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/new-laws/${row.id}/reject`, { method: 'POST', body: { reason, duplicate } }), duplicate ? 'Đã đánh dấu trùng.' : 'Đã loại văn bản.');
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <DialogContent title={`Loại văn bản ${row.number}`} description="Văn bản không liên quan hoặc đã có trong hệ thống. Ghi lý do để tra lại sau." footer={<Button variant="primary" disabled={busy || reason.trim().length < 3} onClick={save}>Loại</Button>}>
      <div className="grid gap-3">
        <Checkbox checked={duplicate} onChange={setDuplicate}>Trùng văn bản đã có</Checkbox>
        <Field label="Lý do" htmlFor="r-n"><Textarea id="r-n" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
