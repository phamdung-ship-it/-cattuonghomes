'use client';

import { api, Badge, Button, buttonVariants, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { CalendarCheck, Check, ChevronLeft, ChevronRight, FileDown, FilePen, Pencil, RefreshCw, Table2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { days, PERIOD_STATUS, shiftMonth, thisMonth, vnMonth } from '@/lib/payroll';
import { MonthDays, type AttendanceDay } from '@/components/month-days';
import { MonthGrid } from './month-grid';

interface Row {
  id: string; userId: string; name: string; code: string; position: string; worked: number; trip: number; paidLeave: number; unpaidLeave: number; missing: number; offSite: number;
  otWeekday: number; otWeekend: number; otHoliday: number; edited: boolean; note: string; confirmedAt: string | null; confirmedBy: string; canConfirm: boolean;
}
interface Data { period: { month: string; status: string; standardDays: number } | null; canRun: boolean; rows: Row[] }

/** OP-02 / QT-NS-02 step 1: the month's days per person, corrected by ADM-03 and confirmed by each head. */
export function TimesheetScreen() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get('month') ?? shiftMonth(thisMonth(), -1));
  const { data, reload } = useData<Data>(`/api/payroll/${month}/timesheets`);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Row | null>(null);
  const [viewing, setViewing] = useState<Row | null>(null);
  const [view, setView] = useState<'grid' | 'sum'>('grid');

  async function run(path: string, ok: string, body: object = {}) {
    try {
      await api(path, { method: 'POST', body });
      toast.success(ok);
      setPicked(new Set());
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const open = async () => { if (await confirm(`Chốt công ${vnMonth(month).toLowerCase()}? Trưởng bộ phận sẽ được báo để xác nhận.`)) await run(`/api/payroll/${month}/open`, 'Đã lập bảng công'); };

  const confirming = data?.period?.status === 'CONFIRMING';
  const cols: Column<Row>[] = [
    { id: 'name', header: 'Họ tên', cell: (r) => <div><div>{r.name}</div><div className="text-xs text-muted">{r.position}</div></div> },
    { id: 'status', header: 'Xác nhận công', kind: 'status', cell: (r) => (r.confirmedAt ? <span className="text-sm text-success">Đã xác nhận · {r.confirmedBy}</span> : <Badge tone="warning">Chờ xác nhận</Badge>) },
    { id: 'worked', header: 'Đi làm', kind: 'number', value: (r) => days(r.worked) },
    { id: 'trip', header: 'Công tác', kind: 'number', value: (r) => days(r.trip) },
    { id: 'paid', header: 'Nghỉ có lương', kind: 'number', value: (r) => days(r.paidLeave) },
    { id: 'unpaid', header: 'Không lương', kind: 'number', value: (r) => days(r.unpaidLeave) },
    { id: 'missing', header: 'Thiếu công', kind: 'number', cell: (r) => (r.missing ? <span className="text-danger">{days(r.missing)}</span> : '0') },
    { id: 'ot', header: 'Làm thêm, giờ', kind: 'number', value: (r) => days(r.otWeekday + r.otWeekend + r.otHoliday) },
    { id: 'offsite', header: 'Ngoài địa điểm', kind: 'number', value: (r) => String(r.offSite) },
    {
      id: 'row', header: '', kind: 'actions', cell: (r) => confirming && (
        <div className="flex gap-1">
          {r.canConfirm && !r.confirmedAt && <RowAction label="Xác nhận" icon={<Check />} onClick={() => run(`/api/payroll/${month}/timesheets/confirm`, 'Đã xác nhận', { ids: [r.id] })} />}
          {data?.canRun && <RowAction label="Sửa công" icon={<Pencil />} onClick={() => setEditing(r)} />}
        </div>
      ),
    },
  ];
  const confirmable = data?.rows.filter((r) => r.canConfirm && !r.confirmedAt) ?? [];
  const selected = [...picked].filter((id) => confirmable.some((r) => r.id === id));

  return (
    <>
      <PageHeader
        title="Bảng chấm công"
        description={data?.period ? `${data.rows.length} người · công chuẩn ${days(data.period.standardDays)} · ${data.rows.filter((r) => !r.confirmedAt).length} chờ xác nhận · đơn đã duyệt tự ghi vào đây` : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><ChevronLeft /></Button>
            <span className="font-semibold text-navy">{vnMonth(month)}</span>
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><ChevronRight /></Button>
            {data?.period && <Badge tone={PERIOD_STATUS[data.period.status]!.tone}>{PERIOD_STATUS[data.period.status]!.label}</Badge>}
            {data?.period && !['OPEN', 'CONFIRMING'].includes(data.period.status) && <Link className="text-sm text-link" href={`/bang-luong?month=${month}`}>Xem duyệt ở Bảng lương</Link>}
            {selected.length > 0 && <Button size="sm" variant="primary" onClick={() => run(`/api/payroll/${month}/timesheets/confirm`, `Đã xác nhận ${selected.length} người`, { ids: selected })}><Check />Xác nhận {selected.length} người</Button>}
            {data?.canRun && confirming && <Button size="sm" onClick={() => run(`/api/payroll/${month}/refresh`, 'Đã cập nhật từ chấm công và đơn')}><RefreshCw />Cập nhật</Button>}
            {data?.period && <Button size="sm" onClick={() => downloadXlsx(`Bang-cong-${month}`, ['Mã NV', 'Họ tên', 'Vị trí', 'Đi làm', 'Công tác', 'Nghỉ có lương', 'Không lương', 'Thiếu công', 'Làm thêm ngày thường', 'Làm thêm nghỉ tuần', 'Làm thêm ngày lễ', 'Ghi chú', 'Người xác nhận'], data.rows.map((r) => [r.code, r.name, r.position, r.worked, r.trip, r.paidLeave, r.unpaidLeave, r.missing, r.otWeekday, r.otWeekend, r.otHoliday, r.note, r.confirmedBy]))}><FileDown />Xuất Excel</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-64" /> : !data.period ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-muted">{vnMonth(month)} chưa chốt công.</p>
          {data.canRun && <Button variant="primary" onClick={open}><CalendarCheck />Chốt công {vnMonth(month).toLowerCase()}</Button>}
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <Button size="sm" variant={view === 'sum' ? 'primary' : 'secondary'} onClick={() => setView(view === 'sum' ? 'grid' : 'sum')}><Table2 />Tổng hợp công</Button>
            <Link href="/don-tu" className={buttonVariants({ size: 'sm', variant: 'secondary' })}><FilePen />Đơn từ</Link>
          </div>
          {view === 'grid' ? <MonthGrid month={month} onOpen={(userId) => setViewing(data.rows.find((r) => r.userId === userId) ?? null)} /> : (
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols}
            rows={data.rows} paging="local"
            rowKey={(r) => r.id}
            onRowClick={setViewing}
            selection={confirmable.length ? { selected: picked, onChange: setPicked } : undefined}
            emptyText="Không có ai trong bộ phận cần xác nhận"
          />
          )}
        </>
      )}
      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        {viewing && <RowDays month={month} row={viewing} onEdit={data?.canRun && confirming ? () => { setEditing(viewing); setViewing(null); } : undefined} />}
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && data?.period && <EditRow month={month} row={editing} standard={data.period.standardDays} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

const FIELDS = [
  ['worked', 'Đi làm'], ['trip', 'Công tác'], ['paidLeave', 'Nghỉ có lương'], ['unpaidLeave', 'Nghỉ không lương'],
  ['otWeekday', 'Làm thêm ngày thường (giờ)'], ['otWeekend', 'Làm thêm nghỉ tuần (giờ)'], ['otHoliday', 'Làm thêm ngày lễ (giờ)'],
] as const;

function EditRow({ month, row, standard, onDone }: { month: string; row: Row; standard: number; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(FIELDS.map(([k]) => [k, String(row[k])])));
  const [note, setNote] = useState(row.note);
  const [busy, setBusy] = useState(false);
  const total = Number(v.worked) + Number(v.trip) + Number(v.paidLeave) + Number(v.unpaidLeave);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/payroll/${month}/timesheets/${row.id}`, { method: 'PUT', body: { ...Object.fromEntries(FIELDS.map(([k]) => [k, Number(v[k])])), note } });
      toast.success('Đã sửa công; dòng này cần xác nhận lại');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Sửa công · ${row.name}`} description={`Công chuẩn ${days(standard)}; còn thiếu ${days(Math.max(0, standard - total))}`} footer={<Button variant="primary" disabled={busy || note.trim().length < 2 || total > standard} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label]) => <Field key={k} label={label} htmlFor={k}><Input id={k} type="number" min={0} step={0.5} value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></Field>)}
        <div className="sm:col-span-2"><Field label="Lý do sửa" htmlFor="note"><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function RowDays({ month, row, onEdit }: { month: string; row: Row; onEdit?: () => void }) {
  const { data } = useData<AttendanceDay[]>(`/api/payroll/${month}/timesheets/${row.id}/days`);
  const facts = [['Đi làm', row.worked], ['Công tác', row.trip], ['Nghỉ có lương', row.paidLeave], ['Không lương', row.unpaidLeave], ['Thiếu công', row.missing]] as const;
  return (
    <DialogContent size="lg" title={`Công ${vnMonth(month).toLowerCase()} · ${row.name}`} description={row.position} footer={onEdit && <Button variant="primary" onClick={onEdit}><Pencil />Sửa công</Button>}>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {facts.map(([label, v]) => <span key={label} className={label === 'Thiếu công' && v ? 'text-danger' : 'text-text-2'}>{label} <b className="tabular-nums">{days(v)}</b></span>)}
        {row.edited && <span className="text-warning">Đã sửa tay: {row.note}</span>}
      </div>
      {data ? <MonthDays days={data} /> : <Skeleton className="h-72" />}
    </DialogContent>
  );
}
