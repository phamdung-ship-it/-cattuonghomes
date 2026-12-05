'use client';

import { api, Button, Checkbox, DataTable, DatePicker, DateTimePicker, Dialog, DialogContent, downloadXlsx, Field, formatDate, formatDateTime, Input, PageHeader, RowAction, SearchSelect, Select, Textarea, toast, useList, type Column } from '@home/ui';
import { FileDown, NotebookPen, Plus, UserPlus, UserSearch, Printer } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { INTERACTION_KIND, INTERACTION_OPTIONS, loadUnitOptions } from '@/lib/sale';
import { useSaleProject } from '@/lib/sales';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordSheet } from '@/components/sale-record';

// Their «Kết quả» choices; rows loaded from their app keep the key.
const OUTCOME: Record<string, string> = { da_lien_he: 'Đã liên hệ', chua_lien_he: 'Chưa phản hồi', hen_lai: 'Hẹn lại', quan_tam: 'Quan tâm', tu_choi: 'Từ chối' };
const OUTCOME_OPTIONS = Object.entries(OUTCOME).map(([value, label]) => ({ value, label }));

interface Row { id: string; at: string; kind: string; content: string; outcome: string; by: string; leadId: string | null; who: string; phone: string; project: string; units: string; unit: string; commitment: string; nextAt: string | null }

/** KH-02 «Nhật ký tư vấn – liên hệ» of the Khối's app: every contact with a lead or customer, newest first. */
export function ContactLogScreen({ canLog }: { canLog: boolean }) {
  const { project, projects } = useSaleProject();
  const [scope, setScope] = useState('');
  const [mine, setMine] = useState(false);
  const list = useList<Row>('/api/sale/interactions', { id: 'at', dir: 'desc' }, { project: scope || undefined, mine: mine ? 'true' : undefined });
  const [logging, setLogging] = useState(false);
  const router = useRouter();
  const [shown, setShown] = useState<Row | null>(null);
  const open = (r: Row) => r.leadId && router.push(`/lead?id=${r.leadId}`);
  const cols: Column<Row>[] = [
    { id: 'at', header: 'Ngày liên hệ', kind: 'date', value: (r) => formatDateTime(r.at), sortable: true },
    { id: 'who', header: 'Khách hàng', cell: (r) => <div><div>{r.who}</div><div className="text-xs text-muted">{r.phone}</div></div> },
    { id: 'units', header: 'Căn hộ', value: (r) => r.units || r.unit || null },
    { id: 'project', header: 'Dự án', value: (r) => (r.project ? projects?.find((p) => p.value === r.project)?.label ?? r.project : null) },
    { id: 'kind', header: 'Kênh', value: (r) => INTERACTION_KIND[r.kind] ?? r.kind },
    { id: 'content', header: 'Nội dung trao đổi', value: (r) => r.content },
    { id: 'outcome', header: 'Kết quả', value: (r) => OUTCOME[r.outcome] ?? r.outcome },
    { id: 'commitment', header: 'Cam kết của khách', value: (r) => r.commitment || null },
    { id: 'nextAt', header: 'Ngày nhắc tiếp', kind: 'date', value: (r) => (r.nextAt ? formatDate(r.nextAt) : null) },
    { id: 'by', header: 'Người liên hệ', value: (r) => r.by },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (r.leadId ? <RowAction label="Mở khách tiềm năng" icon={<UserSearch />} onClick={() => open(r)} /> : null) },
  ];
  return (
    <>
      <PageHeader title="Nhật ký tư vấn – liên hệ" description={list.data ? `${list.data.total} nhật ký` : undefined} actions={<>
        <ProcessButtons title="Nhật ký tư vấn – liên hệ" steps={['Khách liên hệ qua Website, Messenger, Zalo, Hotline hoặc trực tiếp', 'Ghi nhật ký: kênh, nội dung trao đổi, kết quả, ngày nhắc tiếp', 'Khách mới chưa có hồ sơ: «Thêm khách trực tiếp / Hotline»', 'Đến ngày nhắc tiếp, việc hiện ở «Việc của tôi»']} />
        {canLog && <Button size="sm" asChild><Link href="/lead"><UserPlus />Thêm khách trực tiếp / Hotline</Link></Button>}
        <Button size="sm" disabled={!list.data?.total} onClick={() => list.all().then((rows) => downloadXlsx('Nhat-ky-tu-van', ['Ngày liên hệ', 'Khách hàng', 'Điện thoại', 'Căn hộ', 'Dự án', 'Kênh', 'Nội dung trao đổi', 'Kết quả', 'Căn liên quan', 'Cam kết của khách', 'Người liên hệ'], rows.map((r) => [formatDateTime(r.at), r.who, r.phone, r.units, r.project, INTERACTION_KIND[r.kind] ?? r.kind, r.content, OUTCOME[r.outcome] ?? r.outcome, r.unit, r.commitment, r.by])), (e: Error) => toast.error(e.message))}><FileDown />Xuất file</Button>
        <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
        {canLog && <Button size="sm" variant="primary" onClick={() => setLogging(true)}><Plus />Tạo nhật ký</Button>}
      </>} />
      
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="w-60"><Select value={scope} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={setScope} /></div>
        <Checkbox checked={mine} onChange={setMine}>Của tôi</Checkbox>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={setShown} wide
        search={{ ...list.search, placeholder: 'Tìm khách, số điện thoại, nội dung…' }} emptyText="Chưa có nhật ký nào. Bấm «Tạo nhật ký» để bắt đầu." />
      {shown && (
        <SaleRecordSheet open onClose={() => setShown(null)} title={`${shown.who} · ${formatDateTime(shown.at)}`} description={shown.phone} entity="contactlog" id={shown.id}
          actions={shown.leadId && <Button size="sm" onClick={() => open(shown)}><UserSearch />Mở khách tiềm năng</Button>}>
          {([['Ngày liên hệ', formatDateTime(shown.at)], ['Khách hàng', shown.who], ['Căn liên quan', shown.units || shown.unit], ['Kênh', INTERACTION_KIND[shown.kind] ?? shown.kind], ['Nội dung', shown.content], ['Kết quả', OUTCOME[shown.outcome] ?? shown.outcome], ['Cam kết của khách', shown.commitment], ['Ngày nhắc tiếp', shown.nextAt ? formatDate(shown.nextAt) : ''], ['Người liên hệ', shown.by]] as const).map(([k, v]) => (
            <div key={k} className="grid grid-cols-[10rem_1fr] gap-2 py-1 text-sm"><span className="text-muted">{k}</span><span className="whitespace-pre-wrap">{v || '—'}</span></div>
          ))}
        </SaleRecordSheet>
      )}
      <Dialog open={logging} onOpenChange={setLogging}>{logging && <LogForm project={project} onDone={() => { setLogging(false); list.reload(); }} />}</Dialog>
    </>
  );
}

const loadLeads = (q: string) => api<{ items: { id: string; code: string; name: string; phone: string }[] }>(`/api/sale/leads?size=20&q=${encodeURIComponent(q)}`).then((r) => r.items.map((l) => ({ value: l.id, label: `${l.code} · ${l.name} · ${l.phone}` })));

function LogForm({ project, onDone }: { project: string; onDone: () => void }) {
  const [lead, setLead] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [kind, setKind] = useState('CALL');
  const [content, setContent] = useState('');
  const [outcome, setOutcome] = useState('');
  const [unit, setUnit] = useState<{ id: string | null; label: string | null }>({ id: null, label: null });
  const [commitment, setCommitment] = useState('');
  const [at, setAt] = useState(new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 16).replace(' ', 'T'));
  const [nextAt, setNextAt] = useState('');
  const save = () => api(`/api/sale/leads/${lead}/interactions`, { method: 'POST', body: { kind, content, outcome, unitId: unit.id, commitment, at: `${at}:00+07:00`, nextAt: nextAt || null } }).then(() => { toast.success('Đã ghi nhật ký'); onDone(); }, (e: Error) => toast.error(e.message));
  return (
    <DialogContent title="Tạo nhật ký" description={project ? undefined : undefined} footer={<Button variant="primary" disabled={!lead || content.trim().length < 2 || !outcome} onClick={save}><NotebookPen />Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Khách hàng" htmlFor="ll"><SearchSelect id="ll" value={lead} label={label} load={loadLeads} onChange={(v, o) => { setLead(v); setLabel(o?.label ?? null); }} placeholder="Tìm tên, số điện thoại…" /></Field>
        <Field label="Ngày liên hệ" htmlFor="la"><DateTimePicker id="la" value={at} onChange={setAt} /></Field>
        <Field label="Kênh" htmlFor="lk"><Select id="lk" value={kind} options={INTERACTION_OPTIONS} onChange={setKind} /></Field>
        <Field label="Nội dung" htmlFor="lc"><Textarea id="lc" rows={3} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
        <Field label="Kết quả" htmlFor="lo"><Select id="lo" value={outcome} options={OUTCOME_OPTIONS} placeholder="Chọn kết quả" onChange={setOutcome} /></Field>
        <Field label="Căn liên quan" htmlFor="lu"><SearchSelect id="lu" value={unit.id} label={unit.label} load={loadUnitOptions} clearable onChange={(v, o) => setUnit({ id: v, label: o?.label ?? null })} placeholder="Tìm mã căn…" /></Field>
        <Field label="Cam kết của khách" htmlFor="lcm"><Input id="lcm" value={commitment} onChange={(e) => setCommitment(e.target.value)} placeholder="Đặt cọc trong tuần…" /></Field>
        <Field label="Ngày nhắc tiếp" htmlFor="ln"><DatePicker id="ln" value={nextAt} clearable onChange={setNextAt} /></Field>
      </div>
    </DialogContent>
  );
}
