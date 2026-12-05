'use client';

import { api, Badge, Button, Card, CardContent, confirm, DataTable, Dialog, downloadXlsx, Field, formatMoney, PageHeader, Select, SuggestInput, Sheet, Skeleton, Tabs, toast, type Column } from '@home/ui';
import { Banknote, Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PayForm, PayManyDialog } from '@/components/pay-form';
import { kindOptions, monthLabel, monthOptions, SPEND_KIND, thisMonth, type SpendKind, type SpendStatus } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';
import { ProjectName } from '@/components/project-name';
import { ScreenTabs } from '@/components/screen-tabs';

interface Item { id: string; code: string; kind: SpendKind; projectCode: string | null; entityCode: string | null; payee: string; bankAccount: string; purpose: string; dueOn: string; carried: boolean; amount: string; paid: string; left: string; status: SpendStatus }
interface Voucher { id: string; paidOn: string; voucherNo: string; account: string; amount: string; requestId: string; code: string; kind: SpendKind; purpose: string; payee: string; projectCode: string | null; entityCode: string | null }
interface PlanLine { id: string; entityCode: string | null; category: string; counterparty: string; note: string; expectedOn: string | null; amount: string; paid: string; left: string }
interface Data { month: string; items: Item[]; vouchers: Voucher[]; planLines: PlanLine[] }
const sum = (xs: { amount?: string; left?: string }[], k: 'amount' | 'left') => xs.reduce((s, x) => s + Number(x[k] ?? 0), 0);

/** FIN-08 «Thanh toán»: the payer's month — what is approved and still to pay, and the vouchers already made. */
export function PayoutsScreen({ canPay }: { canPay: boolean }) {
  const router = useRouter();
  const [month, setMonth] = useState(thisMonth());
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [payee, setPayee] = useState('');
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [many, setMany] = useState<Item[] | null>(null);
  const [data, setData] = useState<Data>();
  const [paying, setPaying] = useState<Item | null>(null);
  const [part, setPart] = useState('items');
  // HTQT «Thanh toán» on an operating, tax or loan plan line: the approved line is the approval, so it is paid at once.
  async function payLine(l: PlanLine) {
    try {
      const s = await api<{ id: string; code: string; amount: string; approvedAmount: string | null; paidAmount: string; kind: SpendKind; projectCode: string | null; entityCode: string | null; payee: string; bankAccount: string; purpose: string; dueOn: string; status: SpendStatus }>(`/api/finance/spends/from-plan/${l.id}`, { method: 'POST', body: {} });
      setPaying({ ...s, carried: false, amount: s.approvedAmount ?? s.amount, paid: s.paidAmount, left: String(Number(s.approvedAmount ?? s.amount) - Number(s.paidAmount)) });
    } catch (e) { toast.error((e as Error).message); }
  }
  const load = useCallback(() => { api<Data>(`/api/finance/payouts?month=${month}`).then(setData, (e: Error) => toast.error(e.message)); }, [month]);
  useEffect(load, [load]);

  const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
  const match = useCallback((x: { kind: SpendKind; payee: string; code: string; purpose: string; entityCode: string | null }) => (!kind || x.kind === kind) && (!entity || x.entityCode === entity) && (!payee.trim() || fold(x.payee).includes(fold(payee.trim()))) && (!q.trim() || fold(`${x.code} ${x.payee} ${x.purpose}`).includes(fold(q.trim()))), [kind, payee, q, entity]);
  const items = useMemo(() => (data?.items ?? []).filter(match), [data, match]);
  const planLines = useMemo(() => (data?.planLines ?? []).filter((l) => !entity || l.entityCode === entity), [data, entity]);
  const vouchers = useMemo(() => (data?.vouchers ?? []).filter(match), [data, match]);
  const paid = sum(vouchers, 'amount'), left = sum(items, 'left');

  const itemColumns: Column<Item>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (i) => i.code },
    { id: 'kind', header: 'Nhóm', value: (i) => SPEND_KIND[i.kind] },
    { id: 'purpose', header: 'Nội dung', value: (i) => i.purpose, footer: <b>Tổng cộng ({items.length} khoản)</b> },
    { id: 'payee', header: 'Đối tượng', value: (i) => i.payee },
    { id: 'bank', header: 'Tài khoản nhận', optional: true, value: (i) => i.bankAccount || null },
    { id: 'project', header: 'Dự án', kind: 'code', cell: (i) => <ProjectName code={i.projectCode} />, value: (i) => i.projectCode },
    { id: 'due', header: 'Ngày cần chi', kind: 'date', value: (i) => vnDate(i.dueOn) },
    { id: 'carried', header: 'Tồn', optional: true, kind: 'status', cell: (i) => (i.carried ? <Badge tone="danger">Từ tháng trước</Badge> : null) },
    { id: 'amount', header: 'Đã duyệt', kind: 'number', value: (i) => formatMoney(i.amount), footer: <b>{formatMoney(sum(items, 'amount'))}</b> },
    { id: 'paid', header: 'Đã TT', kind: 'number', value: (i) => (Number(i.paid) ? formatMoney(i.paid) : null) },
    { id: 'left', header: 'Còn lại', kind: 'number', cell: (i) => <b className="text-danger">{formatMoney(i.left)}</b>, footer: <b className="text-danger">{formatMoney(left)}</b> },
    ...(canPay ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (i: Item) => <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); setPaying(i); }}><Banknote />Thanh toán</Button> }] : []),
  ];
  const voucherColumns: Column<Voucher>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (v) => vnDate(v.paidOn) },
    { id: 'code', header: 'Phiếu', kind: 'code', value: (v) => v.code },
    { id: 'purpose', header: 'Nội dung', value: (v) => v.purpose, footer: <b>Tổng cộng ({vouchers.length} chứng từ)</b> },
    { id: 'payee', header: 'Đối tượng', value: (v) => v.payee },
    { id: 'kind', header: 'Nhóm chi', value: (v) => SPEND_KIND[v.kind] },
    { id: 'account', header: 'Tài khoản', value: (v) => v.account || null },
    { id: 'voucher', header: 'Số chứng từ', value: (v) => v.voucherNo || null },
    { id: 'amount', header: 'Số tiền', kind: 'number', value: (v) => formatMoney(v.amount), footer: <b>{formatMoney(paid)}</b> },
    ...(canPay ? [{
      id: 'act', header: '', kind: 'actions' as const,
      cell: (v: Voucher) => <Button size="sm" variant="ghost" onClick={async (e) => {
        e.stopPropagation();
        if (!(await confirm(`Huỷ chứng từ ${v.voucherNo || v.code} · ${formatMoney(v.amount)}? Đề nghị chi sẽ trở lại chờ thanh toán.`))) return;
        try { await api(`/api/finance/payouts/${v.id}`, { method: 'DELETE' }); toast.success('Đã huỷ chứng từ'); load(); } catch (err) { toast.error((err as Error).message); }
      }}>Huỷ</Button>,
    }] : []),
  ];

  return (
    <>
      <PageHeader title="Thanh toán" description={`Tháng ${monthLabel(month)}`} actions={<div className="flex gap-2">
        <div className="w-44"><Select value={month} options={monthOptions()} onChange={setMonth} /></div>
        <Button size="sm" disabled={!vouchers.length && !items.length} onClick={() => downloadXlsx(`Thanh-toan-${month}`, ['Phần', 'Ngày', 'Phiếu', 'Nội dung', 'Người nhận', 'Tài khoản', 'Loại', 'Số chứng từ', 'Số tiền'], [
          ...items.map((i) => ['Chờ chi', vnDate(i.dueOn), i.code, i.purpose, i.payee, i.bankAccount, SPEND_KIND[i.kind], '', i.left]),
          ...vouchers.map((v) => ['Đã chi', vnDate(v.paidOn), v.code, v.purpose, v.payee, v.account, SPEND_KIND[v.kind], v.voucherNo, v.amount]),
        ])}><Download />Xuất Excel</Button>
      </div>} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <Card>
            <CardContent className="grid gap-4 pt-4 sm:grid-cols-3">
              <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={entity} options={[{ value: '', label: 'Mọi pháp nhân' }, ...entities]} onChange={setEntity} placeholder="Chọn pháp nhân" /></Field>
              <Field label="Nhóm chi" htmlFor="kind"><Select id="kind" value={kind} options={[{ value: '', label: 'Mọi nhóm chi' }, ...kindOptions(true)]} onChange={setKind} placeholder="Chọn nhóm chi" /></Field>
              <Field label="Đối tượng" htmlFor="payee"><SuggestInput id="payee" value={payee} onChange={setPayee} options={[...new Set([...data.items, ...data.vouchers].map((x) => x.payee))]} placeholder="Gõ tên gợi nhớ đối tượng…" /></Field>
            </CardContent>
          </Card>
          {/* One list at a time, approved requests first: below 78 plan lines they were found only by scrolling (L40). */}
          <Card>
            <CardContent className="pt-4">
              <Tabs
                className="mb-4"
                value={part}
                onChange={setPart}
                tabs={[
                  { value: 'items', label: 'Phiếu đã duyệt - chờ thanh toán', count: items.length },
                  { value: 'plan', label: 'Kế hoạch vận hành, thuế, vay - chi thẳng', count: planLines.length },
                  { value: 'vouchers', label: 'Chứng từ đã lập', count: vouchers.length },
                ]}
              />
              {part === 'items' && (
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={itemColumns}
                rows={items}
                paging="local"
                rowKey={(i) => i.id}
                onRowClick={(i) => router.push(`/de-nghi-chi/${i.id}`)}
                search={{ value: q, onChange: setQ, placeholder: 'Tìm mã phiếu, người nhận, nội dung…' }}
                selection={canPay ? { selected: picked, onChange: setPicked } : undefined}
                actions={canPay && picked.size > 0 && <Button size="sm" variant="primary" onClick={() => setMany(items.filter((i) => picked.has(i.id)))}><Banknote />Thanh toán {picked.size} khoản</Button>}
                emptyText="Không còn khoản nào chờ thanh toán"
              />
              )}
              {part === 'plan' && (
                <DataTable
                  // no export: the screen has its own Excel button
                  noExport
                  columns={[
                    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (l) => l.entityCode },
                    { id: 'cat', header: 'Nhóm chi', value: (l) => l.category },
                    { id: 'note', header: 'Nội dung', value: (l) => l.note || null },
                    { id: 'cp', header: 'Đối tượng', value: (l) => l.counterparty || null },
                    { id: 'on', header: 'Ngày dự kiến', kind: 'date', value: (l) => (l.expectedOn ? vnDate(l.expectedOn) : null) },
                    { id: 'amount', header: 'Kế hoạch duyệt', kind: 'number', value: (l) => formatMoney(l.amount) },
                    { id: 'paid', header: 'Đã chi', kind: 'number', value: (l) => (Number(l.paid) ? formatMoney(l.paid) : null) },
                    { id: 'left', header: 'Còn lại', kind: 'number', cell: (l) => <b className={Number(l.left) > 0 ? 'text-danger' : 'text-muted'}>{formatMoney(l.left)}</b> },
                    ...(canPay ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (l: PlanLine) => <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); void payLine(l); }}><Banknote />Chi</Button> }] : []),
                  ]}
                  rows={planLines}
                  paging="local"
                  rowKey={(l) => l.id}
                  emptyText="Không có khoản kế hoạch chi thẳng"
                />
              )}
              {part === 'vouchers' && (
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={voucherColumns} rows={vouchers} paging="local" rowKey={(v) => v.id} onRowClick={(v) => router.push(`/de-nghi-chi/${v.requestId}`)} emptyText="Chưa có chứng từ trong tháng" />
              )}
            </CardContent>
          </Card>
        </div>
      )}
      <Dialog open={!!many} onOpenChange={(v) => !v && setMany(null)}>
        {many && <PayManyDialog rows={many.map((i) => ({ id: i.id, code: i.code, payee: i.payee, amount: i.amount, paidAmount: i.paid, entityCode: i.entityCode }))} onDone={() => { setMany(null); setPicked(new Set()); load(); }} />}
      </Dialog>
      <Sheet open={!!paying} onOpenChange={(v) => !v && setPaying(null)}>
        {paying && <PayForm spend={{ id: paying.id, code: paying.code, amount: paying.amount, paidAmount: paying.paid }} onDone={() => { setPaying(null); load(); }} />}
      </Sheet>
    </>
  );
}
