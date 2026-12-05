'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, confirm, DataTable, Delta, downloadXlsx, Field, formatMoney, PageHeader, RowAction, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast } from '@home/ui';
import { Download, Plus, RefreshCw, RotateCcw, Send } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { monthLabel } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';

type Kind = 'MONTH' | 'QUARTER' | 'YEAR';
interface Row { id: string; period: string; dueOn: string; late: boolean; approvedAt: string | null; approvedBy: string | null }
interface List { kind: Kind; last: string; lastMissing: boolean; canApprove: boolean; rows: Row[] }
interface Figures {
  headcount: { seats: number; filled: number; people: number; vacant: string[] };
  movement: { joined: { name: string; seat: string; on: string }[]; left: { name: string; reason: string; on: string }[] };
  hiring: { open: number; late: string[]; hired: number };
  training: { courses: number; hours: number; cost: number };
  payroll: { gross: number; months: number; of: number };
  attendance?: { people: number; worked: number; trip: number; paidLeave: number; unpaidLeave: number; missing: number; overtime: number; offSite: number; remote: number };
  breaches?: { name: string; what: string }[];
  admin?: { purchases: number; purchaseCost: number };
  assets?: Record<string, number>;
  idp?: { due: number; done: number };
  certificates?: { name: string; certificate: string; expiresOn: string; expired: boolean; required: boolean }[];
  succession?: { seats: number; covered: number; readyNow: number; rows: { seat: string; holder: string; candidates: { name: string; readiness: string }[]; readyNow: number }[] };
  competency?: { reviewed: number; done: number; promote: number; develop: number; improve: number; rows: { name: string; seat: string; done: boolean; score: number | null; verdict: string | null }[] };
}
interface Report { id: string; kind: Kind; period: string; figures: Figures; prevPeriod: string; before: Figures; note: string; dueOn: string; approvedAt: string | null; approvedBy: string | null; canApprove: boolean }

const TITLE: Record<Kind, string> = { MONTH: 'Báo cáo nhân sự – hành chính tháng', QUARTER: 'Báo cáo nhân sự – năng lực quý', YEAR: 'Báo cáo năng lực và kế nhiệm năm' };
const label = (kind: Kind, p: string) => (kind === 'MONTH' ? `Tháng ${monthLabel(p)}` : kind === 'QUARTER' ? `Quý ${p.slice(6)} năm tài chính ${p.slice(0, 4)}` : `Năm ${p}`);
const ASSET_STATE: Record<string, string> = { IN_STOCK: 'Trong kho', IN_USE: 'Đang dùng', REPAIR: 'Đang sửa', LOST: 'Mất', DISPOSING: 'Chờ thanh lý', DISPOSED: 'Đã thanh lý' };
const fail = (e: Error) => toast.error(e.message);
const d1 = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/** BC-M-04, BC-Q-05, BC-Y-03: drafted from the staff books, ADM-01 adds the comment and sends it to the director. */
export function StaffReportsScreen({ canDraft, switcher }: { canDraft: boolean; switcher?: ReactNode }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const k = params.get('kind');
  const kind: Kind = k === 'QUARTER' || k === 'YEAR' ? k : 'MONTH';
  const openId = params.get('id');
  const [data, setData] = useState<List>();
  const load = useCallback(() => { api<List>(`/api/ops/staff-reports?kind=${kind}`).then(setData, fail); }, [kind]);
  useEffect(load, [load]);
  const post = (r: Row, path: string, ok: string) => api(`/api/ops/staff-reports/${r.id}/${path}`, { method: 'POST' }).then(() => { toast.success(ok); load(); }, fail);
  const go = (to: Kind, id?: string | null) => router.replace(`${pathname}?xem=bao-cao&kind=${to}${id ? `&id=${id}` : ''}`);
  return (
    <>
      <PageHeader title="Tổng quan Nhân sự" actions={canDraft && data?.lastMissing && <Button size="sm" variant="primary" onClick={() => api<{ id: string }>('/api/ops/staff-reports', { method: 'POST', body: { kind, period: data.last } }).then((r) => { load(); go(kind, r.id); }, fail)}><Plus />Lập báo cáo {label(kind, data.last).toLowerCase()}</Button>} />
      {switcher}
      <Tabs className="mb-4" tabs={[{ value: 'MONTH', label: 'Tháng' }, { value: 'QUARTER', label: 'Quý' }, { value: 'YEAR', label: 'Năm' }]} value={kind} onChange={(v) => go(v as Kind)} />
      {!data ? <Skeleton className="h-64" /> : (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={[
          { id: 'p', header: 'Kỳ', value: (r) => label(kind, r.period) },
          { id: 'd', header: 'Hạn gửi', kind: 'status', cell: (r) => (r.late ? <Badge tone="danger">{vnDate(r.dueOn)}</Badge> : vnDate(r.dueOn)) },
          { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => (r.approvedAt ? <Badge tone="success">Đã gửi Giám đốc</Badge> : r.late ? <Badge tone="danger">Nháp · quá hạn {Math.max(1, Math.round((Date.parse(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })) - Date.parse(r.dueOn.slice(0, 10))) / 86_400_000))} ngày</Badge> : <Badge tone="neutral">Nháp</Badge>) },
          { id: 'b', header: 'Người gửi', value: (r) => r.approvedBy },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              {!r.approvedAt && data.canApprove && <RowAction label="Gửi Giám đốc" icon={<Send />} onClick={async () => { if (await confirm('Gửi báo cáo cho Giám đốc Khối? Số liệu được chốt tại thời điểm gửi.')) await post(r, 'approve', 'Đã gửi'); }} />}
              {!r.approvedAt && canDraft && <RowAction label="Lấy lại số liệu" icon={<RefreshCw />} onClick={() => post(r, 'refresh', 'Đã lấy lại số liệu')} />}
              {r.approvedAt && data.canApprove && <RowAction label="Mở lại" icon={<RotateCcw />} onClick={async () => { if (await confirm('Mở lại báo cáo đã gửi để sửa?')) await post(r, 'reopen', 'Đã mở lại'); }} />}
            </span>
          ) },
        ]} rows={data.rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => go(kind, r.id)} emptyText="Báo cáo được lập nháp tự động khi hết kỳ" />
      )}
      <Sheet open={!!openId} onOpenChange={(v) => !v && go(kind)}>
        {openId && <ReportPanel id={openId} canDraft={canDraft} onChanged={load} />}
      </Sheet>
    </>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid grid-cols-[minmax(10rem,16rem)_1fr] gap-x-4 gap-y-1.5 text-sm">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right tabular-nums">{v}</dd></div>)}</dl>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <Card><CardHeader title={title} /><CardContent className="flex flex-col gap-3">{children}</CardContent></Card>;
}

function ReportPanel({ id, canDraft, onChanged }: { id: string; canDraft: boolean; onChanged: () => void }) {
  const [r, setR] = useState<Report>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api<Report>(`/api/ops/staff-reports/${id}`).then((x) => { setR(x); setNote(x.note); }, fail); }, [id]);
  useEffect(load, [load]);
  if (!r) return <SheetContent title="Báo cáo nhân sự" size="xl"><Skeleton className="h-96" /></SheetContent>;
  const f = r.figures;
  const draft = !r.approvedAt;
  const run = async (p: Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await p; toast.success(ok); load(); onChanged(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };

  const parts: { title: string; facts: [string, string][]; body?: ReactNode }[] = [];
  const staffing = { title: 'Định biên – hiện hữu', facts: [['Vị trí định biên', String(f.headcount.seats)], ['Vị trí có người', String(f.headcount.filled)], ['Số người', String(f.headcount.people)], ['Vị trí trống', f.headcount.vacant.join(', ') || 'Không']] as [string, string][] };
  const movement = {
    title: 'Biến động', facts: [['Vào làm', String(f.movement.joined.length)], ['Nghỉ việc', String(f.movement.left.length)]] as [string, string][],
    body: (f.movement.joined.length > 0 || f.movement.left.length > 0) && (
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={[{ id: 'n', header: 'Họ tên', value: (x) => x.name }, { id: 'k', header: 'Biến động', value: (x) => x.kind }, { id: 'o', header: 'Ngày', kind: 'date', value: (x) => vnDate(x.on) }, { id: 'w', header: 'Vị trí / lý do', value: (x) => x.what }]}
        rows={[...f.movement.joined.map((j) => ({ name: j.name, kind: 'Vào làm', on: j.on, what: j.seat })), ...f.movement.left.map((l) => ({ name: l.name, kind: 'Nghỉ việc', on: l.on, what: l.reason }))]} rowKey={(x) => `${x.kind}${x.name}${x.on}`} />
    ),
  };
  const hiring = { title: 'Tuyển dụng', facts: [['Đang tuyển (người)', String(f.hiring.open)], ['Đã nhận việc trong kỳ', String(f.hiring.hired)], ['Quá hạn cần người', f.hiring.late.join(', ') || 'Không']] as [string, string][] };
  const training = { title: 'Đào tạo', facts: [['Khoá học kết thúc trong kỳ', String(f.training.courses)], ['Số giờ', d1(f.training.hours)], ['Chi phí', formatMoney(f.training.cost)]] as [string, string][] };
  const payroll = { title: 'Chi phí nhân sự', facts: [['Tổng thu nhập trên bảng lương', formatMoney(f.payroll.gross)], ['Số tháng đã tính lương', `${f.payroll.months}/${f.payroll.of}`]] as [string, string][] };
  const idp = f.idp && { title: 'Kế hoạch phát triển cá nhân', facts: [['Mục tiêu đến hạn trong kỳ', String(f.idp.due)], ['Đã hoàn thành', String(f.idp.done)]] as [string, string][] };
  const certs = f.certificates && {
    title: 'Chứng chỉ', facts: [['Hết hạn hoặc hết hạn trong 90 ngày', String(f.certificates.length)]] as [string, string][],
    body: f.certificates.length > 0 && <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={[{ id: 'n', header: 'Họ tên', value: (c) => c.name }, { id: 'c', header: 'Chứng chỉ', value: (c) => c.certificate }, { id: 'e', header: 'Hết hạn', kind: 'status', cell: (c) => (c.expired ? <Badge tone="danger">{vnDate(c.expiresOn)}</Badge> : vnDate(c.expiresOn)) }]} rows={f.certificates} rowKey={(c) => `${c.name}${c.certificate}`} />,
  };
  const succession = f.succession && {
    title: 'Kế nhiệm', facts: [['Vị trí chủ chốt', String(f.succession.seats)], ['Đã có người kế nhiệm', String(f.succession.covered)], ['Có người sẵn sàng ngay', String(f.succession.readyNow)]] as [string, string][],
    body: <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={[{ id: 's', header: 'Vị trí', value: (x) => x.seat }, { id: 'h', header: 'Đang giữ', value: (x) => x.holder }, { id: 'c', header: 'Người kế nhiệm', cell: (x) => (x.candidates.length ? x.candidates.map((c) => `${c.name} (${c.readiness.toLowerCase()})`).join(', ') : <Badge tone="warning">Chưa có</Badge>) }]} rows={f.succession.rows} rowKey={(x) => x.seat} />,
  };

  if (r.kind === 'MONTH') {
    const a = f.attendance!;
    parts.push(staffing, movement, {
      title: 'Chấm công, làm thêm', facts: [['Người có bảng công', String(a.people)], ['Công đi làm', d1(a.worked)], ['Công tác', d1(a.trip)], ['Làm từ xa (ngày)', String(a.remote)], ['Nghỉ có lương', d1(a.paidLeave)], ['Nghỉ không lương', d1(a.unpaidLeave)], ['Thiếu công', d1(a.missing)], ['Làm thêm (giờ)', d1(a.overtime)], ['Chấm công ngoài địa điểm', String(a.offSite)]],
    }, payroll, hiring, training, {
      title: 'Vi phạm nội quy', facts: [['Đơn trái quy định NQ-01', String(f.breaches!.length)]],
      body: f.breaches!.length > 0 && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={[{ id: 'n', header: 'Họ tên', value: (b) => b.name }, { id: 'w', header: 'Nội dung', value: (b) => b.what }]} rows={f.breaches!.map((b, i) => ({ ...b, i }))} rowKey={(b) => String(b.i)} />,
    }, { title: 'Chi phí hành chính', facts: [['Đơn mua sắm đã đặt', String(f.admin!.purchases)], ['Giá trị', formatMoney(f.admin!.purchaseCost)]] }, {
      title: 'Tài sản', facts: Object.entries(f.assets!).map(([s, n]) => [ASSET_STATE[s] ?? s, String(n)] as [string, string]),
    });
  } else if (r.kind === 'QUARTER') {
    parts.push(staffing, movement, hiring, idp!, certs!, succession!, payroll);
  } else {
    const c = f.competency!;
    parts.push({
      title: 'Kết quả đánh giá năng lực', facts: [['Người được đánh giá', String(c.reviewed)], ['Đã hoàn tất', String(c.done)], ['Đủ điều kiện xét nâng bậc', String(c.promote)], ['Đạt, cần kế hoạch phát triển', String(c.develop)], ['Cần cải thiện', String(c.improve)]],
      body: c.rows.length > 0 && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={[{ id: 'n', header: 'Họ tên', value: (x) => x.name }, { id: 's', header: 'Vị trí', value: (x) => x.seat }, { id: 'p', header: 'Điểm', kind: 'number', value: (x) => (x.score === null ? null : d1(x.score)) }, { id: 'v', header: 'Kết luận', value: (x) => x.verdict ?? (x.done ? null : 'Đang đánh giá') }]} rows={c.rows} rowKey={(x) => `${x.name}${x.seat}`} />,
    }, idp!, succession!, staffing, movement);
  }
  const b = r.before;
  const compare: { label: string; now: number; before: number; up: boolean; money?: boolean }[] = [
    { label: 'Số người', now: f.headcount.people, before: b.headcount.people, up: true },
    { label: 'Vị trí có người', now: f.headcount.filled, before: b.headcount.filled, up: true },
    { label: 'Vào làm', now: f.movement.joined.length, before: b.movement.joined.length, up: true },
    { label: 'Nghỉ việc', now: f.movement.left.length, before: b.movement.left.length, up: false },
    { label: 'Đang tuyển (người)', now: f.hiring.open, before: b.hiring.open, up: false },
    { label: 'Đã nhận việc', now: f.hiring.hired, before: b.hiring.hired, up: true },
    ...(r.kind === 'MONTH' && f.attendance && b.attendance ? [{ label: 'Làm thêm (giờ)', now: f.attendance.overtime, before: b.attendance.overtime, up: false }, { label: 'Thiếu công', now: f.attendance.missing, before: b.attendance.missing, up: false }] : []),
    ...(f.idp && b.idp ? [{ label: 'Mục tiêu phát triển hoàn thành', now: f.idp.done, before: b.idp.done, up: true }] : []),
    { label: 'Tổng thu nhập trên bảng lương', now: f.payroll.gross, before: b.payroll.gross, up: false, money: true },
  ];
  const closing = r.kind === 'YEAR' ? 'Đề xuất nâng bậc, bổ nhiệm' : 'Nhận xét và đề xuất';

  const excel = () => downloadXlsx(`Bao-cao-nhan-su-${r.period}`, ['Phần', 'Mục', 'Giá trị'], [
    ...parts.flatMap((p, i) => p.facts.map(([k, v]) => [`${i + 1}. ${p.title}`, k, v])),
    [`${parts.length + 1}. ${closing}`, note, null],
  ]);
  return (
    <SheetContent
      title={`${TITLE[r.kind]} – ${label(r.kind, r.period).toLowerCase()}`}
      description={draft ? `Nháp · hạn gửi ${vnDate(r.dueOn)}` : `Đã gửi ${vnDate(r.approvedAt!.slice(0, 10))} · ${r.approvedBy ?? ''}`}
      size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button onClick={excel}><Download />Xuất Excel</Button>
        {draft && canDraft && <Button disabled={busy} onClick={() => run(api(`/api/ops/staff-reports/${id}/refresh`, { method: 'POST' }), 'Đã lấy lại số liệu')}><RefreshCw />Lấy lại số liệu</Button>}
        {draft && canDraft && <Button disabled={busy || note === r.note} onClick={() => run(api(`/api/ops/staff-reports/${id}`, { method: 'PATCH', body: { note } }), 'Đã lưu')}>Lưu</Button>}
        {draft && r.canApprove && <Button variant="primary" disabled={busy || note !== r.note} onClick={async () => { if (await confirm('Gửi báo cáo cho Giám đốc Khối? Số liệu được chốt tại thời điểm gửi.')) await run(api(`/api/ops/staff-reports/${id}/approve`, { method: 'POST' }), 'Đã gửi'); }}><Send />Gửi Giám đốc</Button>}
        {!draft && r.canApprove && <Button disabled={busy} onClick={async () => { if (await confirm('Mở lại báo cáo đã gửi để sửa?')) await run(api(`/api/ops/staff-reports/${id}/reopen`, { method: 'POST' }), 'Đã mở lại'); }}><RotateCcw />Mở lại</Button>}
      </div>}
    >
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader title="So với kỳ trước" description={`${label(r.kind, r.period)} và ${label(r.kind, r.prevPeriod).toLowerCase()}`} />
          <CardContent className="flex flex-col gap-4">
            <BarsChart data={compare.filter((c) => !c.money).map(({ label, now, before }) => ({ label, now, before }))} x="label" horizontal series={[{ key: 'before', label: 'Kỳ trước' }, { key: 'now', label: 'Kỳ này' }]} height={Math.max(200, compare.length * 34)} />
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[
              { id: 'l', header: 'Chỉ tiêu', value: (c) => c.label },
              { id: 'n', header: 'Kỳ này', kind: 'number', value: (c) => (c.money ? formatMoney(c.now) : d1(c.now)) },
              { id: 'b', header: 'Kỳ trước', kind: 'number', value: (c) => (c.money ? formatMoney(c.before) : d1(c.before)) },
              { id: 'c', header: 'Thay đổi', cell: (c) => <Delta now={c.now} before={c.before} upIsGood={c.up} /> },
            ]} rows={compare} rowKey={(c) => c.label} />
          </CardContent>
        </Card>
        {parts.map((p, i) => <Section key={p.title} title={`${i + 1}. ${p.title}`}><Facts rows={p.facts} />{p.body}</Section>)}
        <Field label={`${parts.length + 1}. ${closing}`} htmlFor="note"><Textarea id="note" rows={5} disabled={!draft || !canDraft} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </SheetContent>
  );
}
