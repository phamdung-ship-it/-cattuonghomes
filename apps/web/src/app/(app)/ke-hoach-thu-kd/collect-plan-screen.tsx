'use client';

import { api, Badge, Button, DataTable, StatCard, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, MoneyInput, PageHeader, prompt, RowAction, Select, Tabs, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { CalendarClock, Check, Copy, FileDown, Percent, Plus, Printer, Save, Send, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSaleProject } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Line { id: string; contractId: string | null; projectCode: string; block: string; unitCode: string; customer: string; debtLeft: number; expected: number; expectedOn: string; week: number; basis: string; ability: string; note: string; missReason: string; actual: number; gap: number; movedFrom: string | null; moveReason: string; fundSource: string; scope: string; explain: string; ownerName: string }
interface Plan { id: string; code: string; month: string; projectCode: string; status: Status; version: number; note: string; canEdit: boolean; canApprove: boolean; lines: Line[] }
type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'RETURNED' | 'SUPERSEDED';
const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, RETURNED: { label: 'Trả lại', tone: 'danger' }, SUPERSEDED: { label: 'Đã thay bằng phiên bản sau', tone: 'neutral' } };
const BASIS = [{ value: 'SCHEDULE', label: 'Lịch hợp đồng' }, { value: 'COMMIT', label: 'Cam kết khách hàng' }, { value: 'OTHER', label: 'Khác' }];
const FUND = [{ value: 'SELF', label: 'Khách tự thanh toán' }, { value: 'BANK_LOAN', label: 'Vay ngân hàng giải ngân' }, { value: 'SUPPORT', label: 'Hỗ trợ / bên thứ ba' }, { value: 'OTHER', label: 'Khác' }];
const SCOPE = [{ value: 'SALE', label: 'Bán hàng' }, { value: 'LEASE', label: 'Cho thuê' }, { value: 'NEW', label: 'Thu bán mới' }];
const ABILITY = [{ value: 'HIGH', label: 'Cao' }, { value: 'MID', label: 'Vừa' }, { value: 'LOW', label: 'Thấp' }];
const THIS_MONTH = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const n = (v: number) => v.toLocaleString('vi-VN');

/** CN-03 «Kế hoạch thu tuần/tháng» of the Khối's app: the month's plan per contract, sent for approval, set against receipts. */
export function CollectPlanScreen({ canEdit }: { canEdit: boolean }) {
  const { projects } = useSaleProject();
  const [year, setYear] = useState(THIS_MONTH.slice(0, 4));
  const [mon, setMon] = useState(THIS_MONTH.slice(5));
  const [project, setProject] = useState('');
  const [block, setBlock] = useState('');
  const router = useRouter();
  const projectName = (code: string) => projects?.find((p) => p.value === code)?.label ?? code;
  const [view, setView] = useState<'month' | 'week'>('month');
  const month = `${year}-${mon}`;
  const { data: plans, reload: reloadList } = useData<{ id: string; code: string; status: Status; version: number }[]>(`/api/sale/collect-plans?month=${month}&project=${project}`);
  const [picked, setPicked] = useState('');
  const current = plans?.find((p) => p.id === picked) ?? plans?.find((p) => p.status !== 'RETURNED' && p.status !== 'SUPERSEDED') ?? plans?.[0];
  const [moving, setMoving] = useState<Line | null>(null);
  const [adding, setAdding] = useState(false);
  const { data: plan, reload } = useData<Plan>(current ? `/api/sale/collect-plans/${current.id}` : null);
  const [rows, setRows] = useState<Line[]>([]);
  useEffect(() => setRows(plan?.lines ?? []), [plan]);
  const edit = (id: string, patch: Partial<Line>) => setRows((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const run = (p: Promise<unknown>, ok: string) => p.then(() => { toast.success(ok); reloadList(); reload(); }, (e: Error) => toast.error(e.message));
  const save = () => plan && run(api(`/api/sale/collect-plans/${plan.id}`, { method: 'PUT', body: { lines: rows.map(({ id, expected, expectedOn, basis, ability, note, missReason, fundSource, scope, explain }) => ({ id, expected, expectedOn, basis, ability, note, missReason, fundSource, scope, explain })) } }), 'Đã lưu nháp');
  const ro = !plan?.canEdit || !canEdit;
  const total = (k: 'expected' | 'actual' | 'debtLeft') => rows.reduce((t, r) => t + r[k], 0);
  const blocks = [...new Set(rows.map((r) => r.block).filter(Boolean))].sort();
  const shown = block ? rows.filter((r) => r.block === block) : rows;
  const sumOf = (k: 'expected' | 'actual' | 'debtLeft' | 'gap') => n(shown.reduce((t, r) => t + r[k], 0));
  const cols: Column<Line>[] = [
    { id: 'project', header: 'Dự án', value: (r) => projectName(r.projectCode), footer: 'Tổng' },
    { id: 'block', header: 'Tòa', value: (r) => r.block },
    { id: 'unit', header: 'Mã căn', value: (r) => r.unitCode, cell: (r) => (r.contractId ? <Link className="text-navy hover:underline" href={`/hop-dong-ban/${r.contractId}`}>{r.unitCode}</Link> : r.unitCode) },
    { id: 'customer', header: 'Khách hàng', value: (r) => r.customer },
    { id: 'debt', header: 'Công nợ còn lại', kind: 'money', value: (r) => r.debtLeft, footer: sumOf('debtLeft') },
    { id: 'expected', header: 'Tiền kế hoạch', kind: 'money', footer: sumOf('expected'), value: (r) => r.expected, cell: (r) => (ro ? n(r.expected) : <MoneyInput aria-label="Số dự kiến thu" value={r.expected} onChange={(v) => edit(r.id, { expected: v ?? 0 })} />) },
    { id: 'on', header: 'Ngày dự kiến thu', kind: 'date', cell: (r) => (ro ? vnDate(r.expectedOn) : <DatePicker value={r.expectedOn} onChange={(v) => edit(r.id, { expectedOn: v })} />) },
    { id: 'basis', header: 'Căn cứ dự kiến', cell: (r) => (ro ? BASIS.find((b) => b.value === r.basis)?.label : <Select value={r.basis} options={BASIS} onChange={(v) => edit(r.id, { basis: v })} />) },
    { id: 'fund', header: 'Nguồn tiền', cell: (r) => (ro ? FUND.find((b) => b.value === r.fundSource)?.label : <Select value={r.fundSource} options={FUND} onChange={(v) => edit(r.id, { fundSource: v })} />) },
    { id: 'scope', header: 'Thuộc công nợ', cell: (r) => (ro ? SCOPE.find((b) => b.value === r.scope)?.label : <Select value={r.scope} options={SCOPE} onChange={(v) => edit(r.id, { scope: v })} />) },
    { id: 'ability', header: 'Khả năng thu', cell: (r) => (ro ? ABILITY.find((b) => b.value === r.ability)?.label : <Select value={r.ability} options={ABILITY} onChange={(v) => edit(r.id, { ability: v })} />) },
    { id: 'actual', header: 'Tiền thực hiện', kind: 'money', value: (r) => r.actual, footer: sumOf('actual') },
    { id: 'rate', header: 'Tỷ lệ hoàn thành', kind: 'number', value: (r) => (r.expected ? `${Math.round((r.actual / r.expected) * 100)}%` : null) },
    { id: 'gap', header: 'Số tiền còn lại', kind: 'money', footer: sumOf('gap'), value: (r) => r.gap, cell: (r) => <span className={r.gap < 0 ? 'text-danger' : 'text-success'}>{n(r.gap)}</span> },
    { id: 'note', header: plan?.status === 'APPROVED' ? 'Nguyên nhân chưa thu được' : 'Ghi chú', cell: (r) => (plan?.status === 'APPROVED' && canEdit
      ? <Input aria-label="Nguyên nhân chưa thu được" value={r.missReason} onChange={(e) => edit(r.id, { missReason: e.target.value })} />
      : ro ? r.note : <Input aria-label="Ghi chú" value={r.note} onChange={(e) => edit(r.id, { note: e.target.value })} />) },
    { id: 'explain', header: 'Giải trình (khi vượt công nợ)', cell: (r) => (ro ? r.explain : <Input aria-label="Giải trình" value={r.explain} onChange={(e) => edit(r.id, { explain: e.target.value })} />) },
    { id: 'owner', header: 'Nhân viên phụ trách', value: (r) => r.ownerName },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: () => (plan ? <Badge tone={STATUS[plan.status].tone}>{STATUS[plan.status].label}</Badge> : null) },
    { id: 'moved', header: 'Kế hoạch trước khi đổi lịch', cell: (r) => (r.movedFrom ? <span title={r.moveReason}>{vnDate(r.movedFrom)} · {r.moveReason}</span> : null) },
    ...(plan?.status === 'APPROVED' && canEdit ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (r: Line) => <RowAction label="Chuyển lịch" icon={<CalendarClock />} onClick={() => setMoving(r)} /> }] : []),
  ];
  const weeks = [...new Set(shown.map((r) => r.week))].sort().map((w) => ({ week: w, lines: shown.filter((r) => r.week === w) }));
  return (
    <>
      <PageHeader title="Kế hoạch thu tuần/tháng" description={plan ? `${plan.code} · ${rows.length} căn · dự kiến ${n(total('expected'))} · thực thu ${n(total('actual'))}` : 'Chưa lưu kế hoạch'} actions={<>
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx(`Ke-hoach-thu-${month}`, ['Tuần', 'Dự án', 'Tòa', 'Mã căn', 'Khách hàng', 'Công nợ còn lại', 'Số dự kiến thu', 'Ngày dự kiến thu', 'Căn cứ', 'Khả năng thu', 'Thực thu', 'Chênh lệch', 'Ghi chú'], rows.map((r) => [r.week, projectName(r.projectCode), r.block, r.unitCode, r.customer, r.debtLeft, r.expected, r.expectedOn, BASIS.find((b) => b.value === r.basis)?.label, ABILITY.find((b) => b.value === r.ability)?.label, r.actual, r.gap, r.note]))}><FileDown />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button>
        {canEdit && (!current || current.status === 'RETURNED') && <Button size="sm" variant="primary" onClick={() => run(api('/api/sale/collect-plans', { method: 'POST', body: { month, projectCode: project } }), 'Đã tạo bản kế hoạch')}><Plus />Tạo bản kế hoạch</Button>}
      </>} />
      
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={view} onChange={setView} tabs={[{ value: 'month', label: 'Theo tháng' }, { value: 'week', label: 'Theo tuần' }]} />
        <div className="w-32"><Select value={year} options={[-1, 0, 1].map((d) => String(Number(THIS_MONTH.slice(0, 4)) + d)).map((y) => ({ value: y, label: `Năm ${y}` }))} onChange={setYear} /></div>
        <div className="w-32"><Select value={mon} options={Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ value: m, label: `Tháng ${Number(m)}` }))} onChange={setMon} /></div>
        <div className="w-56"><Select aria-label="Dự án" value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={(v) => { setProject(v); setBlock(''); }} /></div>
        <div className="w-44"><Select aria-label="Tòa" value={block} options={[{ value: '', label: 'Tất cả tòa' }, ...blocks.map((b) => ({ value: b, label: `Tòa ${b}` }))]} onChange={setBlock} /></div>
        {(plans?.length ?? 0) > 1 && <div className="w-52"><Select value={current?.id ?? ''} options={plans!.map((p) => ({ value: p.id, label: `Phiên bản ${p.version} · ${STATUS[p.status].label}` }))} onChange={setPicked} /></div>}
        {plan && <Badge tone={STATUS[plan.status].tone}>{STATUS[plan.status].label}</Badge>}
        <span className="ml-auto flex gap-2">
          {plan?.canEdit && canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Tạo dòng thu bán mới</Button>}
          {plan?.canEdit && canEdit && <Button size="sm" onClick={save}><Save />Lưu nháp</Button>}
          {plan?.canEdit && canEdit && <Button size="sm" variant="primary" onClick={() => run(api(`/api/sale/collect-plans/${plan.id}/submit`, { method: 'POST' }), 'Đã gửi trình duyệt')}><Send />Gửi trình duyệt</Button>}
          {plan?.status === 'APPROVED' && canEdit && <Button size="sm" onClick={save}><Save />Lưu nguyên nhân</Button>}
          {plan?.status === 'APPROVED' && canEdit && <Button size="sm" onClick={() => api<{ id: string }>(`/api/sale/collect-plans/${plan.id}/version`, { method: 'POST' }).then((v) => { toast.success('Đã lập phiên bản mới'); setPicked(v.id); reloadList(); }, (e: Error) => toast.error(e.message))}><Copy />Lập phiên bản mới</Button>}
          {plan?.canApprove && <Button size="sm" variant="primary" onClick={() => run(api(`/api/sale/collect-plans/${plan.id}/decide`, { method: 'POST', body: { decision: 'APPROVE' } }), 'Đã duyệt kế hoạch')}><Check />Duyệt</Button>}
          {plan?.canApprove && <Button size="sm" onClick={async () => { const note = await prompt('Lý do trả lại'); if (note?.trim()) await run(api(`/api/sale/collect-plans/${plan.id}/decide`, { method: 'POST', body: { decision: 'RETURN', note } }), 'Đã trả lại'); }}><Undo2 />Trả lại</Button>}
        </span>
      </div>
      {plan && (
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Tổng kế hoạch thu" value={n(total('expected'))} hint={`Đơn vị: đồng · tháng ${Number(mon)}/${year}`} icon={CalendarClock} tone="info" />
          <StatCard label="Đã thực thu" value={n(total('actual'))} hint="đã phân bổ cho kế hoạch kỳ này" icon={Wallet} tone="success" />
          <StatCard label="Tỷ lệ hoàn thành" value={total('expected') ? `${Math.round((total('actual') / total('expected')) * 100)}%` : '0%'} hint={`còn phải thu: ${n(Math.max(0, total('expected') - total('actual')))} đ`} icon={Percent} tone="warning" />
        </div>
      )}
      {plan?.note && <Textarea className="mb-3" aria-label="Ghi chú kế hoạch" rows={2} value={plan.note} readOnly />}
      {!plan ? <p className="rounded-lg border border-dashed border-border p-10 text-center text-muted">Chưa có bản kế hoạch tháng {Number(mon)}/{year}. Bấm «Tạo bản kế hoạch»: app lấy các khoản đến hạn chưa thu của tháng, kể cả nợ quá hạn.</p>
        : view === 'month' ? <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={shown} rowKey={(r) => r.id} paging="local" wide onRowClick={(r) => ro && r.contractId && router.push(`/hop-dong-ban/${r.contractId}`)} emptyText="Không có nợ đến hạn chưa thu trong tháng" />
        : (
          <div className="flex flex-col gap-4">
            {weeks.map((w) => (
              <div key={w.week}>
                <p className="mb-2 text-sm font-semibold text-navy">Tuần {w.week} · dự kiến {n(w.lines.reduce((t, r) => t + r.expected, 0))} · thực thu {n(w.lines.reduce((t, r) => t + r.actual, 0))}</p>
                {/* short list: the lines of one week */}
                <DataTable
                  // no export: the screen has its own Excel button
                  noExport
                  columns={cols} rows={w.lines} rowKey={(r) => r.id} emptyText="Không có" />
              </div>
            ))}
          </div>
        )}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && plan && <NewSaleForm plan={plan} projects={projects ?? []} onDone={() => { setAdding(false); reload(); }} />}</Dialog>
      <Dialog open={!!moving} onOpenChange={(v) => !v && setMoving(null)}>{moving && plan && <MoveForm planId={plan.id} line={moving} onDone={() => { setMoving(null); reload(); }} />}</Dialog>
    </>
  );
}

/** Their «Chuyển lịch»: a new day in the month and why; the first planned day stays on the line. */
function MoveForm({ planId, line, onDone }: { planId: string; line: Line; onDone: () => void }) {
  const [to, setTo] = useState(line.expectedOn);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/collect-plans/${planId}/lines/${line.id}/move`, { method: 'POST', body: { to, reason } }); toast.success('Đã chuyển lịch'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Chuyển lịch · ${line.unitCode}`} footer={<Button variant="primary" disabled={busy || reason.trim().length < 3 || !to} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày dự kiến thu mới" htmlFor="mt"><DatePicker id="mt" value={to} onChange={setTo} /></Field>
        <Field label="Lý do đổi lịch" htmlFor="mr"><Textarea id="mr" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

/** Their «Tạo dòng thu bán mới»: units still to sell × average price × the share expected this month. */
function NewSaleForm({ plan, projects, onDone }: { plan: Plan; projects: { value: string; label: string }[]; onDone: () => void }) {
  const [projectCode, setProject] = useState(plan.projectCode || projects[0]?.value || '');
  const [units, setUnits] = useState(1);
  const [price, setPrice] = useState<number | null>(null);
  const [percent, setPercent] = useState(30);
  const [on, setOn] = useState(`${plan.month}-28`);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/collect-plans/${plan.id}/lines`, { method: 'POST', body: { projectCode, units, unitPrice: price ?? 0, percent, expectedOn: on } }); toast.success('Đã thêm dòng thu bán mới'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Tạo dòng thu bán mới" footer={<Button variant="primary" disabled={busy || !projectCode || !price || units < 1} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Dự án" htmlFor="np"><Select id="np" value={projectCode} options={projects} onChange={setProject} /></Field>
        <Field label="Số căn dự kiến bán" htmlFor="nu"><Input id="nu" type="number" min={1} value={units} onChange={(e) => setUnits(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></Field>
        <Field label="Đơn giá bình quân (đồng/căn)" htmlFor="nv"><MoneyInput id="nv" value={price} onChange={setPrice} /></Field>
        <Field label="Tỷ lệ dự kiến thu (%)" htmlFor="nr"><Input id="nr" type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} /></Field>
        <Field label="Ngày dự kiến thu" htmlFor="no"><DatePicker id="no" value={on} onChange={setOn} /></Field>
      </div>
    </DialogContent>
  );
}
