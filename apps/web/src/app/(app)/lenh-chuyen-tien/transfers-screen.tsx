'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Field, formatMoney, Input, PageHeader, RowAction, RowActions, Select, Sheet, SheetContent, Skeleton, StatCard, toast, type Column, type Tone, SuggestInput } from '@home/ui';
import { Download, FilePen, Landmark, Plus, Send, Signature, Trash2, Undo2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { vnDate } from '@/lib/schedule';
import Link from 'next/link';
import { BANK_OPTIONS } from '@/lib/banks';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'DRAFT' | 'IN_APPROVAL' | 'READY' | 'SENT' | 'CANCELLED';
interface Item { id: string; requestId: string; payee: string; bank: string; accountNo: string; amount: string; content: string }
interface Order { id: string; code: string; account: string; status: Status; sentOn: string | null; count: number; total: string; approvalRequestId: string | null; items: Item[] }
interface Candidate { id: string; code: string; payee: string; purpose: string; projectCode: string | null; dueOn: string; left: string; bank: string; accountNo: string }
interface Data { orders: Order[]; candidates: Candidate[]; accounts: { value: string; label: string }[] }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, IN_APPROVAL: { label: 'Chờ ký', tone: 'warning' }, READY: { label: 'Đã ký, chờ gửi ngân hàng', tone: 'info' },
  SENT: { label: 'Đã chuyển', tone: 'success' }, CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
};
const fail = (e: Error) => toast.error(e.message);
const total = (xs: { total: string }[]) => xs.reduce((s, x) => s + Number(x.total), 0);

/** QT-TC-02 step 4–5: approved requests gathered into one bank order, signed in two layers, then sent to the bank. */
export function TransfersScreen({ canPay }: { canPay: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<Data>();
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { api<Data>('/api/finance/transfers').then(setData, fail); }, []);
  useEffect(load, [load]);
  const openId = params.get('id');
  const setOpen = (id: string | null) => router.replace(id ? `${pathname}?id=${id}` : pathname);
  const current = data?.orders.find((o) => o.id === openId) ?? null;
  const orders = data?.orders ?? [];
  const by = (s: Status) => orders.filter((o) => o.status === s);
  const columns: Column<Order>[] = [
    { id: 'code', header: 'Mã lệnh', kind: 'code', value: (o) => o.code },
    { id: 'acc', header: 'Tài khoản chi', value: (o) => o.account },
    { id: 'n', header: 'Số khoản', kind: 'number', value: (o) => String(o.count) },
    { id: 't', header: 'Tổng tiền', kind: 'number', value: (o) => formatMoney(o.total) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (o) => <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge> },
    { id: 'on', header: 'Ngày chuyển', kind: 'date', value: (o) => (o.sentOn ? vnDate(o.sentOn) : null) },
    ...(canPay ? [{
      id: 'act', header: '', kind: 'actions' as const, cell: (o: Order) => {
        const post = (path: string, ok: string) => api(`/api/finance/transfers/${o.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); load(); }, fail);
        return (
          <RowActions
            onDelete={o.status === 'DRAFT' ? () => api(`/api/finance/transfers/${o.id}`, { method: 'DELETE' }) : undefined}
            deleteQuestion={`Xoá ${o.code}?`}
            onDeleted={load}
          >
            {o.status === 'DRAFT' && <RowAction label="Trình ký" icon={<Send />} onClick={() => post('submit', 'Đã trình ký')} />}
            {o.status === 'IN_APPROVAL' && <RowAction label="Rút về" icon={<Undo2 />} onClick={() => post('withdraw', 'Đã rút về')} />}
            {(o.status === 'READY' || o.status === 'SENT') && <RowAction label="Tệp gửi ngân hàng" icon={<Download />} onClick={() => window.open(`/api/finance/transfers/${o.id}/file.xlsx`, '_blank')} />}
          </RowActions>
        );
      },
    }] : []),
  ];
  return (
    <>
      <PageHeader title="Lệnh chuyển tiền" actions={canPay && <Button size="sm" variant="primary" disabled={!data?.candidates.length} onClick={() => setAdding(true)}><Plus />Lập lệnh</Button>} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Nháp" value={String(by('DRAFT').length)} hint={formatMoney(total(by('DRAFT')))} icon={FilePen} tone="neutral" />
            <StatCard label="Chờ ký" value={String(by('IN_APPROVAL').length)} hint={formatMoney(total(by('IN_APPROVAL')))} icon={Signature} tone="warning" />
            <StatCard label="Đã ký, chờ gửi" value={String(by('READY').length)} hint={formatMoney(total(by('READY')))} icon={Send} tone="info" />
            <StatCard label="Khoản đã duyệt chưa vào lệnh" value={String(data.candidates.length)} hint={formatMoney(data.candidates.reduce((s, c) => s + Number(c.left), 0))} icon={Landmark} tone="neutral" />
          </div>
          <DataTable columns={columns} rows={orders} paging="local" rowKey={(o) => o.id} onRowClick={(o) => setOpen(o.id)} emptyText="Chưa có lệnh chuyển tiền" />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && <OrderPanel order={current} canPay={canPay} onChanged={load} onGone={() => { setOpen(null); load(); }} />}
      </Sheet>
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && data && <AddPanel data={data} onDone={(id) => { setAdding(false); load(); setOpen(id); }} />}
      </Sheet>
    </>
  );
}

function OrderPanel({ order, canPay, onChanged, onGone }: { order: Order; canPay: boolean; onChanged: () => void; onGone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [sentOn, setSentOn] = useState('');
  const [voucherNo, setVoucherNo] = useState('');
  const run = async (p: Promise<unknown>, ok: string, after = onChanged) => {
    setBusy(true);
    try { await p; toast.success(ok); after(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  const post = (path: string, body: object = {}) => api(`/api/finance/transfers/${order.id}/${path}`, { method: 'POST', body });
  const columns: Column<Item>[] = [
    { id: 'p', header: 'Người nhận', value: (i) => i.payee, footer: <b>Tổng</b> },
    { id: 'a', header: 'Số tài khoản', kind: 'code', value: (i) => i.accountNo },
    { id: 'b', header: 'Ngân hàng', value: (i) => i.bank },
    { id: 'c', header: 'Nội dung', cell: (i) => <Link href={`/de-nghi-chi/${i.requestId}`} className="text-primary hover:underline">{i.content}</Link> },
    { id: 'm', header: 'Số tiền', kind: 'number', value: (i) => formatMoney(i.amount), footer: <b>{formatMoney(order.total)}</b> },
  ];
  return (
    <SheetContent title={order.code} description={`${order.account} · ${STATUS[order.status].label}${order.sentOn ? ` · chuyển ngày ${vnDate(order.sentOn)}` : ''}`} size="xl">
      <div className="flex flex-col gap-5">
        {order.approvalRequestId && <Link href={`/phe-duyet/${order.approvalRequestId}`} className="self-start text-sm text-primary hover:underline">Xem các bước ký duyệt</Link>}
        <DataTable columns={columns} rows={order.items} rowKey={(i) => i.id} />
        {canPay && (
          <div className="flex flex-wrap items-end justify-end gap-2 border-t border-border pt-4">
            {order.status === 'DRAFT' && <Button disabled={busy} onClick={async () => { if (await confirm(`Xoá ${order.code}?`, { danger: true, confirmLabel: 'Xoá' })) await run(api(`/api/finance/transfers/${order.id}`, { method: 'DELETE' }), 'Đã xoá', onGone); }}><Trash2 />Xoá</Button>}
            {order.status === 'DRAFT' && <Button variant="primary" disabled={busy} onClick={() => run(post('submit'), 'Đã trình ký')}><Send />Trình ký</Button>}
            {order.status === 'IN_APPROVAL' && <Button disabled={busy} onClick={() => run(post('withdraw'), 'Đã rút về')}><Undo2 />Rút về</Button>}
            {(order.status === 'READY' || order.status === 'SENT') && <Button onClick={() => window.open(`/api/finance/transfers/${order.id}/file.xlsx`, '_blank')}><Download />Tệp gửi ngân hàng</Button>}
            {order.status === 'READY' && (
              <>
                <div className="w-44"><DatePicker value={sentOn} onChange={setSentOn} placeholder="Ngày chuyển" /></div>
                <div className="w-44"><Input value={voucherNo} onChange={(e) => setVoucherNo(e.target.value)} placeholder="Số chứng từ" /></div>
                <Button variant="primary" disabled={busy || !sentOn} onClick={() => run(post('sent', { sentOn, voucherNo }), 'Đã ghi chuyển tiền')}><Landmark />Đã chuyển</Button>
              </>
            )}
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function AddPanel({ data, onDone }: { data: Data; onDone: (id: string) => void }) {
  const [account, setAccount] = useState(data.accounts[0]?.value ?? '');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState<Record<string, { bank: string; accountNo: string }>>({});
  const [busy, setBusy] = useState(false);
  const rows = data.candidates;
  const chosen = useMemo(() => rows.filter((r) => picked.has(r.id)), [rows, picked]);
  const missing = chosen.filter((r) => !r.accountNo);
  const unfilled = missing.filter((r) => !(typed[r.id]?.bank && /^\d{6,24}$/.test(typed[r.id]?.accountNo ?? '')));
  const ready = !!account && chosen.length > 0 && !unfilled.length;
  // Say why the button is off instead of leaving it grey.
  const why = !account ? 'Chọn tài khoản chi' : !chosen.length ? 'Tích các khoản cần chi' : unfilled.length ? `Ghi ngân hàng và số tài khoản nhận cho ${unfilled.length} khoản bên dưới` : '';
  const columns: Column<Candidate>[] = [
    { id: 'code', header: 'Mã phiếu', kind: 'code', cell: (r) => <Link href={`/de-nghi-chi/${r.id}`} target="_blank" onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{r.code}</Link>, footer: <b>Tổng đã chọn</b> },
    { id: 'payee', header: 'Người nhận', value: (r) => r.payee },
    { id: 'acc', header: 'Tài khoản nhận', cell: (r) => (r.accountNo ? `${r.accountNo} · ${r.bank}` : <Badge tone="warning">Chưa có tài khoản</Badge>) },
    { id: 'due', header: 'Ngày cần chi', kind: 'date', value: (r) => vnDate(r.dueOn) },
    { id: 'left', header: 'Còn phải chi', kind: 'number', value: (r) => formatMoney(r.left), footer: <b>{formatMoney(chosen.reduce((s, r) => s + Number(r.left), 0))}</b> },
  ];
  const save = () => {
    setBusy(true);
    api<{ id: string }>('/api/finance/transfers', { method: 'POST', body: { account, items: chosen.map((r) => ({ requestId: r.id, ...(r.accountNo ? {} : typed[r.id]) })) } })
      .then((o) => onDone(o.id), fail).finally(() => setBusy(false));
  };
  return (
    <SheetContent title="Lập lệnh chuyển tiền" size="xl" footer={<>{why && <span className="mr-auto text-sm text-warning">{why}</span>}<Button variant="primary" disabled={busy || !ready} onClick={save}><Plus />Lập lệnh {chosen.length ? `${chosen.length} khoản` : ''}</Button></>}>
      <div className="flex flex-col gap-5">
        <Field label="Tài khoản chi" htmlFor="account">
          {data.accounts.length ? <Select id="account" value={account} options={data.accounts} onChange={setAccount} /> : <Input id="account" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Ngân hàng và số tài khoản" />}
        </Field>
        <DataTable columns={columns} rows={rows} paging="local" rowKey={(r) => r.id} selection={{ selected: picked, onChange: setPicked }} emptyText="Không có khoản đã duyệt chờ chi" />
        {missing.map((r) => (
          <div key={r.id} className="grid grid-cols-[1fr_12rem_12rem] items-end gap-3">
            <p className="pb-2 text-sm">{r.code} · {r.payee}</p>
            <Field label="Ngân hàng" htmlFor={`b-${r.id}`}><Select id={`b-${r.id}`} value={typed[r.id]?.bank || undefined} options={BANK_OPTIONS} placeholder="Chọn ngân hàng" onChange={(v) => setTyped({ ...typed, [r.id]: { bank: v, accountNo: typed[r.id]?.accountNo ?? '' } })} /></Field>
            <Field label="Số tài khoản" htmlFor={`a-${r.id}`}><Input id={`a-${r.id}`} inputMode="numeric" value={typed[r.id]?.accountNo ?? ''} onChange={(e) => setTyped({ ...typed, [r.id]: { bank: typed[r.id]?.bank ?? '', accountNo: e.target.value.replace(/\D/g, '') } })} /></Field>
          </div>
        ))}
      </div>
    </SheetContent>
  );
}
