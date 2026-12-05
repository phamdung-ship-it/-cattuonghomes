'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { BadgeCheck, ChevronLeft, ChevronRight, CookingPot, HandCoins, Pencil, Plus, Trash2, Undo2, Utensils, Wallet } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { shiftMonth, thisMonth, vnMonth } from '@/lib/payroll';
import { loadPeople } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Registration {
  id: string; month: string; kind: 'STAFF' | 'GUEST'; userId: string | null; name: string; code: string; guest: string; department: string; days: number[]; dayQty: Record<string, number>;
  meals: number; amount: number; paidAt: string | null; mine: boolean;
}
interface Day { day: string; served: number; unitPrice: number; cost: number }
interface Month { month: string; canRun: boolean; mealPrice: number; asked: Record<string, number>; rows: Registration[]; days: Day[]; totals: { registered: number; billed: number; paid: number; unpaid: number; served: number; spent: number; balance: number } }

const fail = (e: Error) => toast.error(e.message);
const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const weekday = (m: string, d: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, d)).getUTCDay();

/** «Quản lý suất ăn» of the Khối's HCNS app: SA01 monthly registration, SA04-N meals served, the kitchen's spend and what came in. */
export function MealsScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'reg' | 'kitchen'>(params.get('tab') === 'thu-chi' ? 'kitchen' : 'reg');
  const [month, setMonth] = useState(thisMonth());
  const { data, reload } = useData<Month>(`/api/meals/${month}`);
  const [form, setForm] = useState<Registration | 'new' | null>(null);
  const [dayForm, setDayForm] = useState<string | null>(null);
  const [priceForm, setPriceForm] = useState(false);
  const paid = (r: Registration, yes: boolean) => api(`/api/meals/${r.id}/paid`, { method: 'POST', body: { paid: yes } }).then(() => { toast.success(yes ? 'Đã ghi nhận thu tiền' : 'Đã huỷ ghi nhận thu tiền'); reload(); }, fail);
  const cols: Column<Registration>[] = [
    { id: 'month', header: 'Tháng / năm đăng ký', value: (r) => vnMonth(r.month) },
    { id: 'name', header: 'Họ tên', value: (r) => (r.kind === 'GUEST' ? 'Khách' : `${r.name}${r.code ? ` · ${r.code}` : ''}`) },
    { id: 'guest', header: 'Đoàn khách / ghi chú', value: (r) => r.guest },
    { id: 'dept', header: 'Phòng ban', value: (r) => r.department },
    { id: 'meals', header: 'Tổng số ngày / suất đăng ký', kind: 'number', value: (r) => r.meals },
    { id: 'amount', header: 'Tiền ăn', kind: 'money', value: (r) => (r.kind === 'GUEST' ? null : r.amount) },
    // One state per row (02/12 bug log: a «Chờ» badge beside a «Đã thanh toán» button read as two states).
    { id: 'pay', header: 'Thanh toán', kind: 'status', value: (r) => (r.kind === 'GUEST' ? null : r.paidAt ? `Đã thanh toán ${new Date(r.paidAt).toLocaleDateString('vi-VN')}` : 'Chưa thanh toán'), cell: (r) => (r.kind === 'GUEST' ? null : r.paidAt ? <Badge tone="success">Đã thanh toán {new Date(r.paidAt).toLocaleDateString('vi-VN')}</Badge> : <Badge tone="warning">Chưa thanh toán</Badge>) },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <>
          {data?.canRun && r.kind === 'STAFF' && !r.paidAt && <RowAction label="Ghi nhận đã thu" icon={<BadgeCheck />} onClick={() => paid(r, true)} />}
          {data?.canRun && r.paidAt && <RowAction label="Huỷ ghi nhận thu" icon={<Undo2 />} onClick={async () => { if (await confirm('Huỷ ghi nhận đã thu tiền của đăng ký này?')) paid(r, false); }} />}
          {!r.paidAt && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setForm(r)} />}
          {!r.paidAt && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm('Xoá đăng ký này?')) await api(`/api/meals/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, fail); }} />}
        </>
      ),
    },
  ];
  const dayRows: Day[] = data ? Array.from({ length: daysIn(month) }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return data.days.find((x) => x.day === d) ?? { day: d, served: 0, unitPrice: data.mealPrice, cost: 0 }; }).filter((d) => weekday(month, Number(d.day.slice(8))) !== 0 || d.served) : [];
  const dayCols: Column<Day>[] = [
    { id: 'day', header: 'Ngày', kind: 'date', value: (d) => `${WEEKDAY[weekday(month, Number(d.day.slice(8)))]} ${vnDate(d.day)}` },
    { id: 'asked', header: 'Suất đăng ký', kind: 'number', value: (d) => data?.asked[String(Number(d.day.slice(8)))] ?? 0 },
    { id: 'served', header: 'Suất thực phục vụ', kind: 'number', value: (d) => d.served },
    { id: 'price', header: 'Đơn giá', kind: 'money', value: (d) => d.unitPrice },
    { id: 'cost', header: 'Chi bếp', kind: 'money', value: (d) => d.cost },
    { id: 'act', header: '', kind: 'actions', cell: (d) => (data?.canRun ? <RowAction label="Sửa" icon={<Pencil />} onClick={() => setDayForm(d.day)} /> : null) },
  ];
  return (
    <>
      <PageHeader
        title={tab === 'reg' ? 'Đăng ký suất ăn tháng' : 'Quản lý suất ăn và thu chi'}
        description={data && `${data.rows.length} đăng ký · ${data.totals.registered} suất`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><ChevronLeft /></Button>
            <span className="font-semibold text-navy">{vnMonth(month)}</span>
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><ChevronRight /></Button>
            {tab === 'kitchen' && data && <Button size="sm" onClick={() => setPriceForm(true)}><HandCoins />Đơn giá {formatMoney(data.mealPrice)}</Button>}
            {tab === 'reg' && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Tạo mới</Button>}
          </div>
        }
      />
      {data?.canRun && <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'reg', label: 'Đăng ký suất ăn tháng' }, { value: 'kitchen', label: 'Quản lý suất ăn và thu chi' }]} />}
      {!data ? <Skeleton className="h-64" /> : tab === 'reg' ? (
        // short list: one month of canteen registrations, a row per person.
        <DataTable columns={cols} rows={data.rows} rowKey={(r) => r.id} emptyText="Chưa có đăng ký trong tháng" />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Suất đăng ký" value={String(data.totals.registered)} hint={`Thực phục vụ ${data.totals.served} suất`} icon={Utensils} tone="info" />
            <StatCard label="Tiền ăn đã thu" value={formatMoney(data.totals.paid)} hint={`Chưa thu ${formatMoney(data.totals.unpaid)}`} icon={HandCoins} tone="success" />
            <StatCard label="Chi bếp" value={formatMoney(data.totals.spent)} icon={CookingPot} tone="warning" />
            <StatCard label="Chênh lệch thu – chi" value={formatMoney(data.totals.balance)} icon={Wallet} tone={data.totals.balance < 0 ? 'danger' : 'success'} />
          </div>
          {/* short list: the days of one month. */}
          <DataTable columns={dayCols} rows={dayRows} rowKey={(d) => d.day} emptyText="Chưa có ngày nào" />
        </>
      )}
      {form && data && <RegistrationForm month={month} row={form === 'new' ? null : form} kitchen={data.canRun} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      {dayForm && data && <DayForm row={dayRows.find((d) => d.day === dayForm)!} asked={data.asked[String(Number(dayForm.slice(8)))] ?? 0} onClose={() => setDayForm(null)} onSaved={() => { setDayForm(null); reload(); }} />}
      {priceForm && data && <PriceForm price={data.mealPrice} onClose={() => setPriceForm(false)} onSaved={() => { setPriceForm(false); reload(); }} />}
    </>
  );
}

function RegistrationForm({ month, row, kitchen, onClose, onSaved }: { month: string; row: Registration | null; kitchen: boolean; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<'STAFF' | 'GUEST'>(row?.kind ?? 'STAFF');
  const [userId, setUserId] = useState<string | null>(row?.userId ?? null);
  const [guest, setGuest] = useState(row?.guest ?? '');
  const [days, setDays] = useState<number[]>(row ? (row.kind === 'GUEST' ? Object.keys(row.dayQty).map(Number) : row.days) : []);
  const [qty, setQty] = useState(row?.kind === 'GUEST' ? String(Object.values(row.dayQty)[0] ?? 1) : '1');
  const [busy, setBusy] = useState(false);
  const n = daysIn(month);
  const toggle = (d: number) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]);
  const ok = days.length > 0 && (kind === 'STAFF' || (guest.trim().length > 0 && Number(qty) > 0));
  const save = () => {
    setBusy(true);
    const body = { month, kind, userId: kind === 'STAFF' && kitchen ? userId : null, guest, days: kind === 'STAFF' ? days : [], dayQty: kind === 'GUEST' ? Object.fromEntries(days.map((d) => [String(d), Number(qty)])) : {} };
    api(row ? `/api/meals/${row.id}` : '/api/meals', { method: row ? 'PATCH' : 'POST', body }).then(() => { toast.success('Đã lưu đăng ký'); onSaved(); }, fail).finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Đăng ký suất ăn ${vnMonth(month).toLowerCase()}`} size="lg" footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {kitchen && <Field label="Đăng ký cho" htmlFor="kind"><Select id="kind" value={kind} onChange={(v) => setKind(v as 'STAFF' | 'GUEST')} options={[{ value: 'STAFF', label: 'Nhân viên' }, { value: 'GUEST', label: 'Khách' }]} /></Field>}
          {kitchen && kind === 'STAFF' && <Field label="Họ tên" htmlFor="who"><SearchSelect id="who" value={userId} label={row?.name} load={loadPeople} onChange={(v) => setUserId(v)} placeholder="Để trống: đăng ký cho tôi" clearable /></Field>}
          {kind === 'GUEST' && <Field label="Đoàn khách / ghi chú" htmlFor="guest"><Input id="guest" value={guest} onChange={(e) => setGuest(e.target.value)} /></Field>}
          {kind === 'GUEST' && <Field label="Số suất mỗi ngày" htmlFor="qty"><Input id="qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} /></Field>}
        </div>
        <Field label={kind === 'GUEST' ? 'Ngày khách ăn' : 'Ngày đăng ký'} htmlFor="days">
          <div id="days" className="grid grid-cols-7 gap-1">
            {Array.from({ length: n }, (_, i) => i + 1).map((d) => (
              <Button key={d} type="button" size="sm" variant={days.includes(d) ? 'primary' : 'secondary'} disabled={weekday(month, d) === 0} onClick={() => toggle(d)}>
                {d} <span className="text-xs opacity-70">{WEEKDAY[weekday(month, d)]}</span>
              </Button>
            ))}
          </div>
        </Field>
        <p className="text-sm text-muted">Tổng: {kind === 'GUEST' ? days.length * (Number(qty) || 0) : days.length} suất</p>
      </DialogContent>
    </Dialog>
  );
}

function PriceForm({ price: now, onClose, onSaved }: { price: number; onClose: () => void; onSaved: () => void }) {
  const [price, setPrice] = useState<number | null>(now);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api<{ repriced: number }>('/api/meals/price', { method: 'PUT', body: { price } })
      .then((r) => { toast.success(r.repriced ? `Đã đổi đơn giá, tính lại ${r.repriced} đăng ký chưa thanh toán` : 'Đã đổi đơn giá'); onSaved(); }, fail)
      .finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Đơn giá suất ăn" description="Áp dụng cho đăng ký mới và các đăng ký chưa thanh toán từ tháng này; ngày đã nhập đơn giá riêng giữ nguyên." footer={<Button variant="primary" disabled={busy || !price || price < 1000} onClick={save}>Lưu</Button>}>
        <Field label="Đơn giá một suất" htmlFor="meal-price"><MoneyInput id="meal-price" value={price} onChange={setPrice} /></Field>
      </DialogContent>
    </Dialog>
  );
}

function DayForm({ row, asked, onClose, onSaved }: { row: Day; asked: number; onClose: () => void; onSaved: () => void }) {
  // A day not recorded yet starts from the meals asked for, so the kitchen only corrects the difference.
  const [served, setServed] = useState(String(row.served || asked));
  const [price, setPrice] = useState<number | null>(row.unitPrice);
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); api(`/api/meals/days/${row.day}`, { method: 'PUT', body: { served: Number(served) || 0, unitPrice: price ?? 0 } }).then(() => { toast.success('Đã lưu'); onSaved(); }, fail).finally(() => setBusy(false)); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Suất ăn ngày ${vnDate(row.day)}`} footer={<Button variant="primary" disabled={busy || price === null} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Suất thực phục vụ" htmlFor="served"><Input id="served" inputMode="numeric" value={served} onChange={(e) => setServed(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Đơn giá" htmlFor="price"><MoneyInput id="price" value={price} onChange={setPrice} /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
