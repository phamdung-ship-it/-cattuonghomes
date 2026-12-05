'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, SuggestInput, Tabs, Textarea, toast, useList, type Column, type Page, type Tone } from '@home/ui';
import { ArrowRightLeft, ClipboardCheck, FileDown, Pencil, Plus, Printer, Send, Trash2, X } from 'lucide-react';
import { printText } from '@/lib/print';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { loadCustomers } from '@/lib/sale';
import { useSalePlace, useSaleProject } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { LoadButton } from '@/lib/ledger';
import { SaleRecordSheet, UnitRecordLinks } from '@/components/sale-record';

/** One person of the household, with the Mẫu 4 columns the Sở Xây dựng asks for. */
type Person = {
  name: string; idNo?: string; phone?: string; relation?: string; birthDate?: string; oldIdNo?: string; idIssuedOn?: string; idIssuedBy?: string;
  job?: string; policy?: string; certifier?: string; housing?: string; province?: string; district?: string; ward?: string; income?: string;
};
type Paper = { item: string; qty: number; ok: boolean };
type Review = { step: 'FIRST' | 'CROSS' | 'ORIGINAL'; conclusion: 'PASS' | 'MISSING'; note: string; by: string; at: string };
interface NoxhFile {
  id: string; code: string; projectCode: string; project: string; unitId: string | null; customerId: string | null; kind: 'BUY' | 'RENT'; receivedOn: string; planSignOn: string | null; signPlace: string; signStatus: 'NOT_REACHED' | 'BOOKED';
  household: Person[]; target: string; items: Paper[]; supplementNote: string; supplementDue: string | null; status: Status; sxdSubmitOn: string | null; sxdResult: 'OK' | 'REFUSED' | null; sxdDocNo: string; sxdNote: string; note: string;
  sxdResultOn: string | null; certifier: string; province: string; district: string; ward: string; bookingId: string | null; booking: string | null; unitText: string; salePlan: 'RENT' | 'SALE'; bankAccount: string;
  unit: string | null; unitArea: number | null; customer: { id: string; name: string; code: string } | null; result: 'UNCHECKED' | 'OK' | 'MISSING'; papers: string; reviews: Review[]; receiver: string; m4Missing: string[];
}
type Status = 'DRAFT' | 'REVIEW' | 'APPROVED' | 'RETURNED';
const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Dự thảo', tone: 'neutral' }, REVIEW: { label: 'Chờ xét duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt SXD', tone: 'success' }, RETURNED: { label: 'Trả lại', tone: 'danger' } };
const RESULT: Record<NoxhFile['result'], { label: string; tone: Tone }> = { UNCHECKED: { label: 'Chưa kiểm tra', tone: 'neutral' }, OK: { label: 'Đủ', tone: 'success' }, MISSING: { label: 'Cần bổ sung', tone: 'warning' } };
const STEP: Record<Review['step'], string> = { FIRST: 'Kiểm tra lần 1', CROSS: 'Kiểm tra chéo', ORIGINAL: 'Đối chiếu bản gốc' };
const CONCLUSION: Record<Review['conclusion'], string> = { PASS: 'Đạt', MISSING: 'Cần bổ sung' };
const PAPERS = ['Đơn đăng ký mua / thuê nhà ở xã hội', 'CCCD chủ hộ và các thành viên', 'Giấy xác nhận đối tượng', 'Giấy xác nhận điều kiện nhà ở', 'Giấy xác nhận điều kiện thu nhập', 'Giấy đăng ký kết hôn / xác nhận tình trạng hôn nhân'];
// Their Mẫu 4 wording (meta.js M4): written as on the paper the household brings, so these are suggestions, not a closed list.
const M4 = {
  job: ['Người có công với cách mạng', 'Lao động tự do', 'Người lao động làm việc tại doanh nghiệp', 'Người làm việc trong quân nhân chuyên nghiệp, công an, quân đội nhân dân', 'Cán bộ, công chức, viên chức', 'Học sinh, sinh viên'],
  policy: ['Người có công với cách mạng theo quy định của pháp luật về ưu đãi người có công với cách mạng', 'Người thu nhập thấp tại khu vực đô thị', 'Người thu nhập thấp, hộ nghèo, cận nghèo tại khu vực đô thị',
    'Người lao động đang làm việc tại các doanh nghiệp trong và ngoài khu công nghiệp', 'Sĩ quan, hạ sĩ quan nghiệp vụ, hạ sĩ quan chuyên môn kỹ thuật, quân nhân chuyên nghiệp, công nhân trong cơ quan, đơn vị thuộc công an nhân dân và quân đội nhân dân',
    'Cán bộ, công chức, viên chức theo quy định của pháp luật về cán bộ, công chức, viên chức', 'Các đối tượng đã trả lại nhà ở công vụ theo quy định tại khoản 5 Điều 81 của Luật Nhà ở',
    'Học sinh, sinh viên các học viện, trường đại học, cao đẳng, dạy nghề; học sinh trường dân tộc nội trú công lập được sử dụng nhà ở trong thời gian học tập',
    'Hộ gia đình, cá nhân thuộc diện bị thu hồi đất và phải giải tỏa, phá dỡ nhà ở theo quy định của pháp luật mà chưa được Nhà nước bồi thường bằng nhà ở, đất ở', 'Đối tượng đã được nghỉ hưu theo chế độ'],
  housing: ['Chưa có nhà ở thuộc sở hữu của hộ gia đình', 'Có nhà ở nhưng chật chội diện tích bình quân dưới 10m2 sàn/người', 'Có nhà ở nhưng nhà ở bị hư hỏng, dột nát (hư hỏng khung - tường, mái)',
    'Có nhà ở nhưng đã bị hư hỏng khung, tường, mái nhà và diện tích khuôn viên đất của nhà ở thấp hơn tiêu chuẩn diện tích tối thiểu thuộc diện được phép cải tạo, xây dựng theo quy định của UBND cấp tỉnh',
    'Có đất ở tại địa phương nơi đăng ký hộ khẩu thường trú và diện tích khuôn viên đất phù hợp với quy hoạch xây dựng theo quy định của UBND cấp tỉnh', 'Có nhà ở nhưng thuộc diện bị giải tỏa khi Nhà nước thu hồi đất',
    'Có nhà ở gắn liền với đất khi Nhà nước thu hồi phải di chuyển chỗ ở và không còn chỗ ở nào khác trên địa bàn xã, phường, thị trấn nơi có đất thu hồi mà chưa được bồi thường về nhà ở, đất ở tái định cư', 'Khó khăn về nhà ở khác (ghi rõ nội dung)'],
  income: ['Có thu nhập bình quân hàng tháng thực nhận không quá 25 triệu đồng', 'Có thu nhập bình quân hàng tháng thực nhận không quá 50 triệu đồng'],
  relation: ['Vợ (Chồng)', 'Chồng (Vợ)', 'Con', 'Anh, chị, em', 'Cha (Mẹ)', 'Ông (Bà)', 'Cháu'],
};
const birth = (p: Person) => (p.birthDate ?? '').split('-');

/** GD-02 «Hồ sơ mua / thuê NOXH» of the Khối's app: household files checked paper by paper, then sent to the Sở Xây dựng. */
export function NoxhScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const { project: home } = useSaleProject();
  // Their list opens on every project; a new file goes to the project picked, or the one last worked on.
  const place = useSalePlace();
  const project = place.project || home;
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [kind, setKind] = useState<'BUY' | 'RENT' | 'all'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = { ...place.params, kind: kind === 'all' ? undefined : kind, status: status === 'all' ? undefined : status, from: from || undefined, to: to || undefined };
  const list = useList<NoxhFile, Page<NoxhFile> & { counts: Partial<Record<Status, number>>; targets: string[] }>('/api/sale/noxh-files', { id: 'receivedOn', dir: 'desc' }, query);
  const [open, setOpen] = useState<NoxhFile | 'new' | null>(null);
  const [shown, setShown] = useState<NoxhFile | null>(null);
  const [reviewing, setReviewing] = useState<NoxhFile | null>(null);
  const [byPerson, setByPerson] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [moving, setMoving] = useState(false);
  const c = list.data?.counts ?? {};
  // Sending a purchase file to SXD drafts its sale contract; say which one, or why none was drawn up.
  const act = (f: NoxhFile, path: string, ok: string, init?: { method?: string; body?: unknown }) => api<{ contractId?: string; warning?: string }>(`/api/sale/noxh-files/${f.id}${path}`, { method: 'POST', ...init }).then((r) => {
    toast.success(ok, r.contractId ? { description: 'Đã lập hợp đồng dự thảo cho hồ sơ.', action: { label: 'Mở hợp đồng', onClick: () => router.push(`/hop-dong-ban/${r.contractId}`) } } : undefined);
    if (r.warning) toast.warning(r.warning);
    list.reload();
  }, (e: Error) => toast.error(e.message));
  const headName = (f: NoxhFile) => f.customer?.name ?? f.household[0]?.name ?? '';
  const cols: Column<NoxhFile>[] = [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (f) => f.code, sortable: true },
    { id: 'receivedOn', header: 'Ngày nộp hồ sơ', kind: 'date', value: (f) => vnDate(f.receivedOn), sortable: true },
    { id: 'project', header: 'Dự án', value: (f) => f.project },
    { id: 'customer', header: 'Khách hàng', value: headName },
    { id: 'phone', header: 'Số điện thoại', value: (f) => f.household[0]?.phone || null },
    { id: 'unit', header: 'Mã căn hộ', value: (f) => f.unit ?? '' },
    { id: 'policy', header: 'Đối tượng chính sách được hưởng NOXH', value: (f) => f.household[0]?.policy || f.target || null },
    { id: 'papers', header: 'Danh mục giấy tờ', kind: 'number', value: (f) => f.papers },
    { id: 'result', header: 'Kết quả kiểm tra', kind: 'status', cell: (f) => <Badge tone={RESULT[f.result].tone}>{RESULT[f.result].label}</Badge> },
    { id: 'supplementDue', header: 'Hạn bổ sung', kind: 'date', value: (f) => vnDate(f.supplementDue) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (f) => <div className="flex flex-col items-start gap-1"><Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>{f.sxdResult === 'REFUSED' && <Badge tone="danger">Không đủ điều kiện</Badge>}</div> },
    { id: 'print', header: 'Biên bản giao nhận', cell: (f) => <span onClick={(e) => e.stopPropagation()}><Button size="sm" variant="ghost" onClick={() => printReceipt(f)}><Printer />In</Button></span> },
    { id: 'act', header: '', kind: 'actions', cell: (f) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label={canEdit ? 'Sửa' : 'Xem'} icon={<Pencil />} onClick={() => setOpen(f)} />
        {canEdit && (f.status === 'DRAFT' || f.status === 'REVIEW') && <RowAction label="Ghi bước kiểm tra" icon={<ClipboardCheck />} onClick={() => setReviewing(f)} />}
        {canEdit && f.status === 'DRAFT' && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => api(`/api/sale/noxh-files/${f.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, (e: Error) => toast.error(e.message))} />}
      </span>
    ) },
  ];
  const people = (list.rows ?? []).reduce((t, f) => t + f.household.length, 0);
  // Their Mẫu 4: one row per person of each household, the household's own facts on its first row.
  const persons = (list.rows ?? []).flatMap((f, n) => (f.household.length ? f.household : [{ name: headName(f) } as Person]).map((m, i) => ({ key: `${f.id}:${i}`, file: f, m, first: i === 0, tt: list.paging.page * list.paging.pageSize + n + 1 })));
  type P = (typeof persons)[number];
  const personCols: Column<P>[] = [
    { id: 'tt', header: 'TT', kind: 'number', value: (p) => (p.first ? p.tt : null) },
    { id: 'receivedOn', header: 'Ngày nộp hồ sơ', kind: 'date', value: (p) => (p.first ? vnDate(p.file.receivedOn) : null) },
    { id: 'project', header: 'Tên dự án', value: (p) => (p.first ? p.file.project : null) },
    { id: 'name', header: 'Họ và Tên', value: (p) => p.m.name },
    { id: 'phone', header: 'Số điện thoại', value: (p) => p.m.phone || null },
    { id: 'bday', header: 'Ngày sinh', kind: 'number', value: (p) => birth(p.m)[2] || null },
    { id: 'bmonth', header: 'Tháng sinh', kind: 'number', value: (p) => birth(p.m)[1] || null },
    { id: 'byear', header: 'Năm sinh', kind: 'number', value: (p) => birth(p.m)[0] || null },
    { id: 'oldIdNo', group: 'Thông tin cư dân', header: 'Số CMND', value: (p) => p.m.oldIdNo || null },
    { id: 'idNo', group: 'Thông tin cư dân', header: 'Số CCCD', value: (p) => p.m.idNo || null },
    { id: 'job', header: 'Nghề nghiệp', value: (p) => p.m.job || null },
    { id: 'policy', header: 'Đối tượng chính sách được hưởng nhà ở xã hội', value: (p) => p.m.policy || null },
    { id: 'certifier', header: 'Cơ quan xác nhận về đối tượng', value: (p) => p.m.certifier || null },
    { id: 'housing', header: 'Điều kiện nhà ở', value: (p) => p.m.housing || null },
    { id: 'province', group: 'Nơi ở hiện tại (thường xuyên sinh sống)', header: 'Tỉnh', value: (p) => p.m.province || null },
    { id: 'district', group: 'Nơi ở hiện tại (thường xuyên sinh sống)', header: 'Huyện/ Thành phố', value: (p) => p.m.district || null },
    { id: 'ward', group: 'Nơi ở hiện tại (thường xuyên sinh sống)', header: 'Thị trấn/xã', value: (p) => p.m.ward || null },
    { id: 'income', header: 'Điều kiện thu nhập', value: (p) => p.m.income || null },
    { id: 'relation', header: 'Quan hệ với chủ hộ', value: (p) => p.m.relation || (p.first ? 'Chủ hộ' : null) },
    { id: 'unit', group: 'Thông tin căn hộ dự kiến mua/thuê mua', header: 'Số căn', value: (p) => (p.first ? p.file.unit : null) },
    { id: 'area', group: 'Thông tin căn hộ dự kiến mua/thuê mua', header: 'Diện tích (m²)', kind: 'number', value: (p) => (p.first ? p.file.unitArea : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => (p.first ? <Badge tone={STATUS[p.file.status].tone}>{STATUS[p.file.status].label}</Badge> : null) },
  ];
  const pickedFiles = [...new Set([...picked].map((k) => k.split(':')[0]!))];
  const mau4 = `/api/sale/noxh-files/mau4.xlsx?${new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString()}`;
  return (
    <>
      <PageHeader title="Hồ sơ mua / thuê NOXH" actions={<>
        {canEdit && <Button size="sm" variant="primary" disabled={!project} onClick={() => setOpen('new')}><Plus />Tạo hồ sơ</Button>}
        {canEdit && place.project && kind !== 'all' && <LoadButton<{ created: number }> label="Nhập file Mẫu 4" path={`/api/sale/noxh-files/import?project=${place.project}&kind=${kind}`} describe={(r, f) => `${f}: thêm ${r.created} hồ sơ dự thảo`} onDone={list.reload} />}
        <Button size="sm" asChild disabled={!list.rows?.length}><a href={mau4}><FileDown />Xuất file Mẫu 4</a></Button>
        <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
      </>} />
      <Tabs className="mb-1" value={kind} onChange={setKind} tabs={[{ value: 'all', label: 'Tất cả' }, { value: 'BUY', label: 'Hồ sơ mua' }, { value: 'RENT', label: 'Hồ sơ thuê' }]} />
      <Tabs className="mb-3" value={status} onChange={setStatus} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: Object.values(c).reduce((t, n) => t + (n ?? 0), 0) },
        ...(['DRAFT', 'REVIEW', 'APPROVED', 'RETURNED'] as const).map((k) => ({ value: k, label: STATUS[k].label, count: c[k] ?? 0 })),
      ]} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        {place.bar}
        <Field label="Ngày nộp từ" htmlFor="nf"><DatePicker id="nf" value={from} clearable onChange={setFrom} /></Field>
        <Field label="đến" htmlFor="nt2"><DatePicker id="nt2" value={to} clearable onChange={setTo} /></Field>
        <span className="pb-2 text-sm text-muted">{list.data?.total ?? 0} hộ · {people} người</span>
      </div>
      <Tabs className="mb-2" value={byPerson ? 'person' : 'file'} onChange={(v) => { setByPerson(v === 'person'); setPicked(new Set()); }} tabs={[{ value: 'file', label: 'Theo hộ' }, { value: 'person', label: 'Bảng tổng hợp Mẫu 4' }]} />
      {byPerson ? (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={personCols} rows={persons} rowKey={(p) => p.key} loading={list.loading} paging={list.paging} onRowClick={(p) => setShown(p.file)} wide
          selection={canEdit ? { selected: picked, onChange: setPicked } : undefined}
          actions={canEdit && picked.size > 0 ? <Button size="sm" variant="primary" onClick={() => setMoving(true)}><ArrowRightLeft />Chuyển trạng thái ({pickedFiles.length} hồ sơ)</Button> : undefined}
          search={{ ...list.search, placeholder: 'Tìm mã hồ sơ, đối tượng…' }} emptyText="Không có hồ sơ" />
      ) : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(f) => f.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={setShown} wide
        search={{ ...list.search, placeholder: 'Tìm mã hồ sơ, đối tượng…' }} emptyText={status === 'all' || status === 'DRAFT' ? 'Chưa có hồ sơ — bấm «Tạo hồ sơ»' : 'Không có hồ sơ'} />}
      {shown && (
        <SaleRecordSheet open onClose={() => setShown(null)} title={`${shown.code} · ${headName(shown)}`} description={STATUS[shown.status].label}
          entity="noxh" id={shown.id} ownerType="salenoxh" canAttach={canEdit}
          actions={<>
            <Button onClick={() => { setOpen(shown); setShown(null); }}><Pencil />{canEdit ? 'Sửa' : 'Xem biểu mẫu'}</Button>
            {canEdit && (shown.status === 'DRAFT' || shown.status === 'REVIEW') && <Button onClick={() => setReviewing(shown)}><ClipboardCheck />Ghi bước kiểm tra</Button>}
            {canEdit && (shown.status === 'DRAFT' || shown.status === 'RETURNED') && <Button variant="primary" onClick={() => { act(shown, '/submit', 'Đã trình xét duyệt'); setShown(null); }}><Send />Trình xét duyệt</Button>}
            <Button onClick={() => printReceipt(shown)}><Printer />In biên bản giao nhận hồ sơ</Button>
            {shown.unitId && shown.unit && <UnitRecordLinks unit={{ id: shown.unitId, code: shown.unit }} />}
          </>}>
          <NoxhInfo f={shown} />
        </SaleRecordSheet>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <NoxhForm project={project} targets={list.data?.targets ?? []} file={open === 'new' ? null : open} canEdit={canEdit} onDone={() => { setOpen(null); list.reload(); }} onResult={(f, result) => act(f, '/result', result === 'OK' ? 'Đã ghi: đủ điều kiện' : 'Đã ghi: không đủ điều kiện', { body: { result } }).then(() => setOpen(null))} />}
      </Sheet>
      <Dialog open={!!reviewing} onOpenChange={(v) => !v && setReviewing(null)}>{reviewing && <ReviewForm file={reviewing} onDone={() => { setReviewing(null); setShown(null); list.reload(); }} />}</Dialog>
      <Dialog open={moving} onOpenChange={setMoving}>{moving && <BulkForm ids={pickedFiles} onDone={(contracts) => {
        setMoving(false); setPicked(new Set()); list.reload();
        if (contracts) toast.success(`Đã lập ${contracts} hợp đồng dự thảo`, { action: { label: 'Mở danh sách hợp đồng', onClick: () => router.push('/hop-dong-can-ho') } });
      }} />}</Dialog>
    </>
  );
}

/** Their «Chuyển trạng thái» on the Mẫu 4 table; without a new status it only writes the day sent to the Sở. */
function BulkForm({ ids, onDone }: { ids: string[]; onDone: (contracts: number) => void }) {
  const [status, setStatus] = useState<'' | 'DRAFT' | 'REVIEW' | 'APPROVED'>('REVIEW');
  const [sxdSubmitOn, setSubmit] = useState('');
  const [result, setResult] = useState<'' | 'OK' | 'REFUSED'>('');
  const [on, setOn] = useState('');
  const [docNo, setDocNo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ n: number; contracts?: number; warnings: string[] }>('/api/sale/noxh-files/status', { method: 'POST', body: {
        ids, ...(status && { status }), ...(sxdSubmitOn && { sxdSubmitOn }), ...(status === 'APPROVED' && { result: result || undefined, ...(on && { on }), docNo, note }),
      } });
      toast.success(`Đã cập nhật ${r.n} hồ sơ`);
      for (const w of r.warnings) toast.warning(w);
      onDone(r.contracts ?? 0);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Chuyển trạng thái · ${ids.length} hồ sơ`} footer={<Button variant="primary" disabled={busy || (!status && !sxdSubmitOn) || (status === 'APPROVED' && !result)} onClick={save}>Chuyển</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Chuyển sang" htmlFor="bs"><Select id="bs" value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: 'DRAFT', label: 'Dự thảo' }, { value: 'REVIEW', label: 'Chờ xét duyệt' }, { value: 'APPROVED', label: 'Đã duyệt SXD' }, { value: '', label: 'Giữ trạng thái — chỉ ghi ngày nộp hồ sơ SXD' }]} /></Field>
        {status !== 'DRAFT' && status !== 'APPROVED' && <Field label="Ngày nộp hồ sơ SXD" htmlFor="bd"><DatePicker id="bd" value={sxdSubmitOn} clearable onChange={setSubmit} /></Field>}
        {status === 'APPROVED' && <>
          <Field label="Kết quả xét duyệt" htmlFor="br"><Select id="br" value={result} placeholder="Chọn kết quả" onChange={(v) => setResult(v as typeof result)} options={[{ value: 'OK', label: 'Đủ điều kiện' }, { value: 'REFUSED', label: 'Không đủ điều kiện' }]} /></Field>
          <Field label="Ngày được xét duyệt" htmlFor="bo"><DatePicker id="bo" value={on} clearable onChange={setOn} /></Field>
          <Field label="Số công văn" htmlFor="bn"><Input id="bn" value={docNo} onChange={(e) => setDocNo(e.target.value)} /></Field>
          <Field label="Ghi chú duyệt SXD" htmlFor="bg"><Textarea id="bg" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </>}
      </div>
    </DialogContent>
  );
}

function ReviewForm({ file, onDone }: { file: NoxhFile; onDone: () => void }) {
  const [step, setStep] = useState<Review['step'] | ''>('');
  const [conclusion, setConclusion] = useState<Review['conclusion'] | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/noxh-files/${file.id}/review`, { method: 'POST', body: { step, conclusion, note } }); toast.success('Đã ghi bước kiểm tra'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ghi bước kiểm tra · ${file.code}`} footer={<Button variant="primary" disabled={busy || !step || !conclusion} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Bước" htmlFor="rs"><Select id="rs" value={step} placeholder="Chọn bước" onChange={(v) => setStep(v as Review['step'])} options={Object.entries(STEP).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Kết luận" htmlFor="rc"><Select id="rc" value={conclusion} placeholder="Chọn kết luận" onChange={(v) => setConclusion(v as Review['conclusion'])} options={Object.entries(CONCLUSION).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Ghi chú" htmlFor="rn"><Textarea id="rn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

/** The file read-only, in their sections: the unit, the household, the papers checked, the Sở Xây dựng result. */
function NoxhInfo({ f }: { f: NoxhFile }) {
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value || '—'}</span></div>;
  const head = (t: string) => <p className="mt-4 mb-1 text-sm font-semibold text-navy first:mt-0">{t}</p>;
  return (
    <div>
      {head('1. Thông tin căn hộ')}
      {row('Dự án', f.project)}
      {row('Mã căn hộ', f.unit)}
      {row('Diện tích thông thủy (m²)', f.unitArea?.toLocaleString('vi-VN'))}
      {row('Ngày nộp hồ sơ', vnDate(f.receivedOn))}
      {row('Hình thức', f.kind === 'RENT' ? `Thuê${f.salePlan === 'SALE' ? ' · Bán căn hộ (thuê theo phương án bán)' : ' · Cho thuê'}` : 'Mua')}
      {row('Lịch ký', [vnDate(f.planSignOn), f.signPlace, f.signStatus === 'BOOKED' ? 'Đã hẹn ký' : 'Chưa liên lạc được'].filter(Boolean).join(' · '))}
      {row('Phiếu giữ chỗ', f.booking)}
      {row('Số tài khoản ngân hàng', f.bankAccount)}
      {head(`2. Thông tin khách hàng (${f.household.length} người)`)}
      {f.m4Missing.length > 0 && <p className="mb-1 text-sm text-warning">Chưa khai đủ thông tin Mẫu 4: {f.m4Missing.join(', ')}</p>}
      {/* short list: one household. */}
      <DataTable noExport wide rows={f.household} rowKey={(m) => `${m.name}-${m.idNo ?? ''}`} columns={[
        { id: 'n', header: 'Họ và tên', value: (m) => m.name },
        { id: 'r', header: 'Quan hệ với chủ hộ', value: (m) => m.relation || null },
        { id: 'b', header: 'Ngày sinh', kind: 'date', value: (m) => vnDate(m.birthDate ?? null) },
        { id: 'i', header: 'Số CCCD', value: (m) => m.idNo || null },
        { id: 'p', header: 'Điện thoại', value: (m) => m.phone || null },
        { id: 'j', header: 'Nghề nghiệp', value: (m) => m.job || null },
        { id: 'o', header: 'Đối tượng chính sách', value: (m) => m.policy || null },
        { id: 'h', header: 'Điều kiện nhà ở', value: (m) => m.housing || null },
        { id: 'w', header: 'Nơi ở hiện tại', value: (m) => [m.ward, m.district, m.province].filter(Boolean).join(', ') || null },
        { id: 'c', header: 'Điều kiện thu nhập', value: (m) => m.income || null },
      ]} emptyText="Chưa ghi thành viên" />
      {head('3. Thông tin hồ sơ')}
      {row('Nhóm đối tượng', f.target)}
      {row('Kết quả kiểm tra', RESULT[f.result].label)}
      {/* short list: the papers of one file. */}
      <DataTable noExport rows={f.items} rowKey={(p) => p.item} columns={[
        { id: 'i', header: 'Giấy tờ', value: (p) => p.item },
        { id: 'q', header: 'Số lượng', kind: 'number', value: (p) => p.qty },
        { id: 'o', header: 'Tình trạng', kind: 'status', cell: (p) => <Badge tone={p.ok ? 'success' : 'warning'}>{p.ok ? 'Đạt' : 'Chưa đạt'}</Badge> },
      ]} emptyText="Chưa kiểm tra giấy tờ" />
      {f.supplementNote && row('Yêu cầu bổ sung', `${f.supplementNote}${f.supplementDue ? ` · hạn ${vnDate(f.supplementDue)}` : ''}`)}
      {f.reviews.length > 0 && <>
        {head('Các bước xét duyệt nội bộ')}
        {f.reviews.map((r, i) => <div key={i}>{row(`${STEP[r.step]} · ${new Date(r.at).toLocaleDateString('vi-VN')}`, `${CONCLUSION[r.conclusion]}${r.by ? ` · ${r.by}` : ''}${r.note ? ` · ${r.note}` : ''}`)}</div>)}
      </>}
      {head('Kết quả Sở Xây dựng')}
      {row('Ngày nộp hồ sơ SXD', vnDate(f.sxdSubmitOn))}
      {row('Kết quả xét duyệt', f.sxdResult === 'OK' ? 'Đủ điều kiện' : f.sxdResult === 'REFUSED' ? 'Không đủ điều kiện' : '')}
      {row('Ngày được xét duyệt', vnDate(f.sxdResultOn))}
      {row('Số công văn', f.sxdDocNo)}
      {row('Ghi chú duyệt SXD', f.sxdNote)}
      {row('Người tiếp nhận', f.receiver)}
      {f.note && row('Ghi chú', f.note)}
    </div>
  );
}

/** Their «In biên bản giao nhận hồ sơ»: the papers the household handed in, as checked on the file. */
function printReceipt(f: NoxhFile) {
  const head = f.household[0];
  printText(`Biên bản giao nhận hồ sơ ${f.code}`, [
    'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Độc lập – Tự do – Hạnh phúc', '', `BIÊN BẢN GIAO NHẬN HỒ SƠ ${f.kind === 'RENT' ? 'THUÊ' : 'MUA'} NHÀ Ở XÃ HỘI`, '',
    `Mã hồ sơ: ${f.code}    Ngày nộp: ${vnDate(f.receivedOn)}`,
    `Người nộp (chủ hộ): ${f.customer?.name ?? head?.name ?? ''}${head?.phone ? `    Điện thoại: ${head.phone}` : ''}`,
    `Căn hộ đăng ký: ${f.unit ?? ''}    Đối tượng: ${head?.policy || f.target}`, '', 'Danh mục giấy tờ đã nhận:',
    ...f.items.map((p, i) => `${i + 1}. ${p.item} — số lượng ${p.qty} — ${p.ok ? 'đạt' : 'chưa đạt'}`),
    ...(f.supplementNote ? ['', `Yêu cầu bổ sung: ${f.supplementNote}${f.supplementDue ? ` (hạn ${vnDate(f.supplementDue)})` : ''}`] : []),
    '', 'NGƯỜI NỘP HỒ SƠ                                    NGƯỜI TIẾP NHẬN', '(Ký, ghi rõ họ tên)                                 (Ký, ghi rõ họ tên)',
  ].join('\n'));
}

// The net area of each unit offered, so picking one fills «Diện tích thông thủy» as their form does.
const areas = new Map<string, number>();
const loadUnits = (project: string) => (q: string) => api<{ items: { id: string; code: string; floorArea?: string | number | null }[] }>(`/api/sale/units?project=${project}&size=20&q=${encodeURIComponent(q)}`).then((r) => r.items.map((u) => {
  if (u.floorArea) areas.set(u.id, Number(u.floorArea));
  return { value: u.id, label: u.code };
}));
const loadBookings = (project: string) => (q: string) => api<{ items: { id: string; code: string; unit: { code: string }; customer: { name: string } }[] }>(`/api/sale/bookings?project=${project}&size=20&q=${encodeURIComponent(q)}`).then((r) => r.items.map((b) => ({ value: b.id, label: `${b.customer.name} · căn ${b.unit.code}`, hint: b.code })));

/** One person's Mẫu 4 row, laid out as a card: the householder's and each member's are the same columns. */
function PersonCard({ p, n, ro, onChange, onRemove }: { p: Person; n: number; ro: boolean; onChange: (p: Person) => void; onRemove?: () => void }) {
  const head = n === 0;
  const set = (patch: Partial<Person>) => onChange({ ...p, ...patch });
  const id = (k: string) => `m4-${n}-${k}`;
  const text = (k: keyof Person, label: string, opts?: readonly string[]) => (
    <Field label={label} htmlFor={id(k)}>{opts && !ro ? <SuggestInput id={id(k)} value={p[k] ?? ''} options={opts} onChange={(v) => set({ [k]: v })} /> : <Input id={id(k)} value={p[k] ?? ''} disabled={ro} onChange={(e) => set({ [k]: e.target.value })} />}</Field>
  );
  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">{head ? 'Chủ hộ' : p.name || 'Thành viên'}</span>{onRemove && !ro && <Button size="sm" variant="ghost" onClick={onRemove}><X />Bỏ</Button>}</div>
      <div className="grid gap-2 sm:grid-cols-4">
        {text('name', 'Họ và Tên')}
        {text('phone', 'Số điện thoại')}
        <Field label="Ngày sinh" htmlFor={id('b')}><DatePicker id={id('b')} value={p.birthDate ?? ''} disabled={ro} clearable onChange={(v) => set({ birthDate: v || undefined })} /></Field>
        {head ? <Field label="Quan hệ với chủ hộ" htmlFor={id('r')}><Input id={id('r')} value="Chủ hộ" disabled /></Field>
          : <Field label="Quan hệ với chủ hộ" htmlFor={id('r')}>{ro ? <Input id={id('r')} value={p.relation ?? ''} disabled /> : <Select id={id('r')} value={p.relation ?? ''} placeholder="Chọn quan hệ" options={M4.relation.map((v) => ({ value: v, label: v }))} onChange={(v) => set({ relation: v })} />}</Field>}
        {text('oldIdNo', 'Số CMND')}
        {text('idNo', 'Số CCCD')}
        {!head && <Field label="Ngày cấp CCCD" htmlFor={id('io')}><DatePicker id={id('io')} value={p.idIssuedOn ?? ''} disabled={ro} clearable onChange={(v) => set({ idIssuedOn: v || undefined })} /></Field>}
        {!head && text('idIssuedBy', 'Nơi cấp CCCD')}
        {text('job', 'Nghề nghiệp', M4.job)}
        <div className="sm:col-span-3">{text('policy', 'Đối tượng chính sách được hưởng nhà ở xã hội', M4.policy)}</div>
        {text('certifier', 'Cơ quan xác nhận về đối tượng')}
        <div className="sm:col-span-3">{text('housing', 'Điều kiện nhà ở (mô tả đúng hiện trạng nhà ở được VPĐKĐĐ xác nhận)', M4.housing)}</div>
        {text('province', 'Nơi ở hiện tại — Tỉnh')}
        {text('district', 'Huyện / Thành phố')}
        {text('ward', 'Thị trấn / xã / phường')}
        <div className="sm:col-span-4">{text('income', 'Điều kiện thu nhập (mô tả theo đúng nội dung Giấy xác nhận)', M4.income)}</div>
      </div>
    </div>
  );
}

function NoxhForm({ project, targets, file, canEdit, onDone, onResult }: { project: string; targets: string[]; file: NoxhFile | null; canEdit: boolean; onDone: () => void; onResult: (f: NoxhFile, result: 'OK' | 'REFUSED') => void }) {
  const locked = !!file && (file.status === 'REVIEW' || file.status === 'APPROVED');
  const [f, setF] = useState({
    kind: file?.kind ?? 'BUY', receivedOn: file?.receivedOn ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), unitId: file?.unitId ?? null, unit: file?.unit ?? null, unitArea: file?.unitArea ?? null,
    customerId: file?.customerId ?? null, customer: file?.customer?.name ?? null, planSignOn: file?.planSignOn ?? '', signPlace: file?.signPlace ?? '', signStatus: file?.signStatus ?? 'NOT_REACHED', target: file?.target ?? '',
    supplementNote: file?.supplementNote ?? '', supplementDue: file?.supplementDue ?? '', note: file?.note ?? '', sxdSubmitOn: file?.sxdSubmitOn ?? '', sxdResultOn: file?.sxdResultOn ?? '',
    bookingId: file?.bookingId ?? null, booking: file?.booking ?? null, unitText: file?.unitText ?? '', salePlan: file?.salePlan ?? 'RENT', bankAccount: file?.bankAccount ?? '',
  });
  const [people, setPeople] = useState<Person[]>(file?.household.length ? file.household : [{ name: '', relation: 'Chủ hộ', province: 'Bắc Ninh' }]);
  const [papers, setPapers] = useState<Paper[]>(file?.items.length ? file.items : PAPERS.map((item) => ({ item, qty: 1, ok: false })));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ro = !canEdit || locked;
  const where = file?.projectCode ?? project;
  const save = () => api(file ? `/api/sale/noxh-files/${file.id}` : '/api/sale/noxh-files', { method: file ? 'PUT' : 'POST', body: {
    projectCode: where, unitId: f.unitId, customerId: f.customerId, kind: f.kind, receivedOn: f.receivedOn, planSignOn: f.planSignOn || null, signPlace: f.signPlace, signStatus: f.signStatus,
    household: people.filter((p) => p.name.trim()).map((p, i) => (i ? p : { ...p, relation: 'Chủ hộ' })), target: f.target, items: papers.filter((p) => p.item.trim()), supplementNote: f.supplementNote, supplementDue: f.supplementDue || null, note: f.note,
    sxdSubmitOn: f.sxdSubmitOn || null, sxdResultOn: f.sxdResultOn || null, bookingId: f.bookingId, unitText: f.unitText, salePlan: f.salePlan, bankAccount: f.bankAccount,
  } });
  return (
    <RecordSheet size="xl" title={file ? `Hồ sơ ${file.code}` : 'Tạo hồ sơ mua / thuê NOXH'} description={file ? STATUS[file.status].label : undefined} readOnly={!canEdit} onSave={save} saved="Đã lưu hồ sơ" onDone={onDone}
      actions={canEdit && (file?.status === 'REVIEW' && canEdit ? <><Button size="sm" onClick={() => onResult(file, 'OK')}>SXD: đủ điều kiện</Button><Button size="sm" onClick={() => onResult(file, 'REFUSED')}>SXD: không đủ điều kiện</Button></> : undefined)}>
      <h3 className="text-sm font-semibold text-navy">1. Thông tin căn hộ</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mã căn hộ" htmlFor="nu"><SearchSelect id="nu" value={f.unitId} label={f.unit} load={loadUnits(where)} disabled={ro} clearable onChange={(v, o) => set({ unitId: v, unit: o?.label ?? null, unitArea: v ? areas.get(v) ?? null : null })} placeholder="Tìm mã căn…" /></Field>
        <Field label="Diện tích thông thủy (m²)" htmlFor="na"><Input id="na" value={f.unitArea?.toLocaleString('vi-VN') ?? ''} disabled /></Field>
        <Field label="Ngày nộp hồ sơ" htmlFor="nr"><DatePicker id="nr" value={f.receivedOn} disabled={ro} onChange={(v) => set({ receivedOn: v })} /></Field>
        <Field label="Hình thức" htmlFor="nk">{ro ? <Input id="nk" value={f.kind === 'BUY' ? 'Mua' : 'Thuê'} disabled /> : <Select id="nk" value={f.kind} options={[{ value: 'BUY', label: 'Mua' }, { value: 'RENT', label: 'Thuê' }]} onChange={(v) => set({ kind: v as 'BUY' | 'RENT' })} />}</Field>
        {f.kind === 'RENT' && <Field label="Phương án" htmlFor="npa">{ro ? <Input id="npa" value={f.salePlan === 'SALE' ? 'Bán căn hộ (thuê theo phương án bán)' : 'Cho thuê'} disabled /> : <Select id="npa" value={f.salePlan} options={[{ value: 'RENT', label: 'Cho thuê' }, { value: 'SALE', label: 'Bán căn hộ (thuê theo phương án bán)' }]} onChange={(v) => set({ salePlan: v as 'RENT' | 'SALE' })} />}</Field>}
        {!f.unitId && <Field label="Mã căn hộ ngoài danh mục" htmlFor="nut"><Input id="nut" value={f.unitText} disabled={ro} placeholder="VD CTS-L-0511" onChange={(e) => set({ unitText: e.target.value })} /></Field>}
      </div>
      <h3 className="text-sm font-semibold text-navy">Lịch ký</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Ngày dự kiến ký" htmlFor="ns"><DatePicker id="ns" value={f.planSignOn} disabled={!canEdit} clearable onChange={(v) => set({ planSignOn: v })} /></Field>
        <Field label="Địa điểm ký" htmlFor="np"><Input id="np" value={f.signPlace} disabled={!canEdit} onChange={(e) => set({ signPlace: e.target.value })} /></Field>
        <Field label="Tình trạng lịch ký" htmlFor="nss">{canEdit ? <Select id="nss" value={f.signStatus} options={[{ value: 'NOT_REACHED', label: 'Chưa liên lạc được' }, { value: 'BOOKED', label: 'Đã hẹn ký' }]} onChange={(v) => set({ signStatus: v as 'NOT_REACHED' | 'BOOKED' })} /> : <Input id="nss" value={f.signStatus === 'BOOKED' ? 'Đã hẹn ký' : 'Chưa liên lạc được'} disabled />}</Field>
      </div>
      <h3 className="text-sm font-semibold text-navy">Thông tin tài khoản</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Khách hàng" htmlFor="nc"><SearchSelect id="nc" value={f.customerId} label={f.customer} load={loadCustomers} disabled={ro} clearable onChange={(v, o) => set({ customerId: v, customer: o?.label ?? null })} placeholder="Tìm tên, số điện thoại…" /></Field>
        <Field label="Phiếu giữ chỗ" htmlFor="nbk"><SearchSelect id="nbk" value={f.bookingId} label={f.booking} load={loadBookings(where)} disabled={ro} clearable onChange={(v, o) => set({ bookingId: v, booking: o?.label ?? null })} placeholder="Tìm mã phiếu, căn, khách…" /></Field>
        <Field label="Số tài khoản ngân hàng" htmlFor="nba"><Input id="nba" value={f.bankAccount} disabled={ro} onChange={(e) => set({ bankAccount: e.target.value })} /></Field>
      </div>
      <h3 className="text-sm font-semibold text-navy">2. Thông tin khách hàng</h3>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted">2.1 Thông tin chủ hộ</p>
        {people[0] && <PersonCard p={people[0]} n={0} ro={ro} onChange={(p) => setPeople([p, ...people.slice(1)])} />}
        <p className="text-xs font-medium text-muted">2.2 Thành viên hộ gia đình (ngoài chủ hộ)</p>
        {people.slice(1).map((p, i) => <PersonCard key={i} p={p} n={i + 1} ro={ro} onChange={(x) => setPeople(people.map((y, j) => (j === i + 1 ? x : y)))} onRemove={() => setPeople(people.filter((_, j) => j !== i + 1))} />)}
        {!ro && <Button size="sm" variant="ghost" className="self-start" onClick={() => setPeople([...people, { name: '', relation: '' }])}><Plus />Thêm thành viên</Button>}
      </div>
      <h3 className="text-sm font-semibold text-navy">3. Thông tin hồ sơ</h3>
      <Field label="Nhóm đối tượng" htmlFor="nt">{ro ? <Input id="nt" value={f.target} disabled /> : <Select id="nt" value={f.target} placeholder="Chọn nhóm đối tượng" options={[...new Set([...targets, ...(f.target ? [f.target] : [])])].map((v) => ({ value: v, label: v }))} onChange={(v) => set({ target: v })} />}</Field>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Danh mục giấy tờ</span>
        {papers.map((p, i) => (
          <div key={i} className="grid items-center gap-2 sm:grid-cols-[auto_1fr_5rem]">
            <Checkbox checked={p.ok} disabled={ro} onChange={(v) => setPapers(papers.map((x, j) => (j === i ? { ...x, ok: v } : x)))}>Đủ</Checkbox>
            <Input aria-label="Giấy tờ" value={p.item} disabled={ro} onChange={(e) => setPapers(papers.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))} />
            <Input aria-label="Số lượng" inputMode="numeric" value={String(p.qty)} disabled={ro} onChange={(e) => setPapers(papers.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value.replace(/\D/g, '') || 0) } : x)))} />
          </div>
        ))}
        {!ro && <Button size="sm" variant="ghost" className="self-start" onClick={() => setPapers([...papers, { item: '', qty: 1, ok: false }])}><Plus />Thêm giấy tờ</Button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Yêu cầu bổ sung" htmlFor="nb"><Textarea id="nb" rows={2} value={f.supplementNote} disabled={ro} onChange={(e) => set({ supplementNote: e.target.value })} /></Field>
        <Field label="Hạn bổ sung" htmlFor="nd"><DatePicker id="nd" value={f.supplementDue} disabled={ro} clearable onChange={(v) => set({ supplementDue: v })} /></Field>
      </div>
      {file?.sxdSubmitOn && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Ngày nộp hồ sơ SXD" htmlFor="nsx"><DatePicker id="nsx" value={f.sxdSubmitOn} disabled={!canEdit} onChange={(v) => set({ sxdSubmitOn: v })} /></Field>
          <Field label="Ngày được xét duyệt" htmlFor="nsr"><DatePicker id="nsr" value={f.sxdResultOn} disabled={!canEdit || !file.sxdResult} clearable onChange={(v) => set({ sxdResultOn: v })} /></Field>
          <Field label="Kết quả xét duyệt" htmlFor="nsk"><Input id="nsk" disabled value={file.sxdResult ? (file.sxdResult === 'OK' ? 'Đủ điều kiện' : 'Không đủ điều kiện') : 'Chờ kết quả'} /></Field>
        </div>
      )}
    </RecordSheet>
  );
}
