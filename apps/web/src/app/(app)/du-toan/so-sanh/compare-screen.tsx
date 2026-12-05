'use client';

import { Card, Checkbox, cn, DataTable, downloadXlsx, Button, PageHeader, Skeleton, useData, type Column } from '@home/ui';
import { FileSpreadsheet } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { money, periodLabel, quantity } from '@/lib/design-track';

interface Cell { quantity: number | null; unitPrice: number | null; amount: number | null; dQuantity: number; dAmount: number; fromQuantity: number | null; fromPrice: number | null }
interface Row { key: string; code: string; name: string; unit: string; base: { quantity: number; unitPrice: number | null; amount: number | null } | null; others: Cell[]; differs: boolean }
interface Result { estimates: { id: string; code: string; name: string; sourceLabel: string; pricePeriod: string; beforeTax: number | null; afterTax: number | null }[]; rows: Row[]; totals: { dAmount: number; fromQuantity: number; fromPrice: number }[] | null; top: Row[]; summary: string[]; prices: boolean }
const signed = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${money(n)}`);
const tone = (n: number | null) => (n === null || Math.abs(n) < 0.5 ? '' : n > 0 ? 'text-danger' : 'text-success');

/** SCR-T3 «So sánh dự toán»: the first estimate is the base; each difference splits into quantity, price and the rate-based rest. */
export function CompareScreen() {
  const params = useSearchParams();
  const ids = params.get('ids') ?? '';
  const { data: r } = useData<Result>(ids ? `/api/estimates/compare?ids=${ids}` : null);
  const [onlyDiff, setOnlyDiff] = useState(true);
  if (!r) return <><PageHeader title="So sánh dự toán" /><Skeleton className="h-96" /></>;
  const [base, ...others] = r.estimates;
  const rows = r.rows.filter((x) => !onlyDiff || x.differs);
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (x) => x.code || null },
    { id: 'name', header: 'Tên công tác', value: (x) => x.name },
    { id: 'unit', header: 'Đơn vị', value: (x) => x.unit },
    { id: 'bq', header: `KL ${base!.code}`, kind: 'number', value: (x) => quantity(x.base?.quantity) },
    ...(r.prices ? [{ id: 'ba', header: `TT ${base!.code}`, kind: 'number' as const, value: (x: Row) => money(x.base?.amount) }] : []),
    ...others.flatMap((o, i) => [
      { id: `q${i}`, header: `KL ${o.code}`, kind: 'number' as const, value: (x: Row) => quantity(x.others[i]!.quantity) },
      { id: `dq${i}`, header: 'Chênh KL', kind: 'number' as const, cell: (x: Row) => <span className={tone(x.others[i]!.dQuantity)}>{x.others[i]!.dQuantity ? `${x.others[i]!.dQuantity > 0 ? '+' : ''}${quantity(x.others[i]!.dQuantity)}` : '—'}</span> },
      ...(r.prices ? [
        { id: `a${i}`, header: `TT ${o.code}`, kind: 'number' as const, value: (x: Row) => money(x.others[i]!.amount) },
        { id: `da${i}`, header: 'Chênh tiền', kind: 'number' as const, cell: (x: Row) => <span className={tone(x.others[i]!.dAmount)}>{signed(x.others[i]!.dAmount)}</span> },
        { id: `fq${i}`, header: 'Do khối lượng', kind: 'number' as const, value: (x: Row) => signed(x.others[i]!.fromQuantity) },
        { id: `fp${i}`, header: 'Do đơn giá', kind: 'number' as const, value: (x: Row) => signed(x.others[i]!.fromPrice) },
      ] : []),
    ]),
  ];
  const exportXlsx = () => downloadXlsx('so-sanh-du-toan', columns.map((c) => c.header), rows.map((x) => [x.code, x.name, x.unit, x.base?.quantity ?? null, ...(r.prices ? [x.base?.amount ?? null] : []), ...x.others.flatMap((c) => [c.quantity, c.dQuantity, ...(r.prices ? [c.amount, c.dAmount, c.fromQuantity, c.fromPrice] : [])])]));
  return (
    <>
      <PageHeader title="So sánh dự toán" description={`Gốc: ${base!.code}`} actions={<Button onClick={exportXlsx}><FileSpreadsheet />Xuất Excel</Button>} />
      <div className="mb-4 grid gap-3" style={{ gridTemplateColumns: `repeat(${r.estimates.length}, minmax(0, 1fr))` }}>
        {r.estimates.map((e, i) => (
          <Card key={e.id} className={cn('p-3 text-sm', i === 0 && 'border-primary')}>
            <Link href={`/du-toan/chi-tiet/${e.id}`} className="font-semibold text-primary hover:underline">{e.code}</Link>
            <div className="truncate text-muted">{e.name}</div>
            <div className="text-muted">{e.sourceLabel || '—'} · {periodLabel(e.pricePeriod)}</div>
            {r.prices && <div className="mt-1">Trước thuế <b className="text-navy">{money(e.beforeTax)}</b> · Sau thuế <b className="text-navy">{money(e.afterTax)}</b></div>}
            {i > 0 && r.totals && <div className="mt-1 text-xs">Do khối lượng {signed(r.totals[i - 1]!.fromQuantity)} · do đơn giá {signed(r.totals[i - 1]!.fromPrice)} · chi phí theo tỷ lệ {signed((e.beforeTax ?? 0) - (base!.beforeTax ?? 0) - r.totals[i - 1]!.dAmount)}</div>}
          </Card>
        ))}
      </div>
      {r.summary.map((s) => <p key={s} className="mb-1 text-sm text-text-2">{s}</p>)}
      {r.top.length > 0 && <Card className="my-4 p-3 text-sm"><h3 className="mb-1 font-semibold text-navy">10 dòng chênh nhiều nhất</h3>{r.top.map((x) => <p key={x.key}>{x.code || '—'} · {x.name}: <span className={tone(x.others[0]!.dAmount)}>{r.prices ? signed(x.others[0]!.dAmount) : `${quantity(x.others[0]!.dQuantity)} ${x.unit}`}</span></p>)}</Card>}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={rows} rowKey={(x) => x.key} paging="local" actions={<Checkbox checked={onlyDiff} onChange={setOnlyDiff}>Chỉ dòng chênh</Checkbox>} emptyText="Hai dự toán không có dòng chênh" />
    </>
  );
}
