'use client';

import { api, Button, Card, CardContent, CardHeader, cn, DataTable, DatePicker, downloadXlsx, Field, formatMoney, PageHeader, Select, Skeleton, toast, type Column } from '@home/ui';
import { Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SPEND_KIND, today, type SpendKind } from '@/lib/finance';
import { useProject, vnDate } from '@/lib/schedule';

interface Row { key: string; cells: Record<string, string>; total: string }
interface Item { on: string; row: string; source: 'request' | 'approval' | 'loan'; code: string; group: string; label: string; amount: string; carried: string | null }
interface Plan { from: string; to: string; days: string[]; rows: Row[]; totals: Record<string, string>; total: string; items: Item[] }

const SOURCE: Record<Item['source'], string> = { request: 'Đề nghị chi đã duyệt', approval: 'Đề nghị chi đang duyệt', loan: 'Lịch trả nợ vay' };
const plus = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const money = (v: string | undefined) => (Number(v) ? formatMoney(v!) : '—');

/** FIN-15B «Kế hoạch chi theo ngày»: days across, projects down; a cell opens what makes it up. */
export function DailyScreen() {
  const project = useProject();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(plus(today(), 30));
  const [scope, setScope] = useState('');
  const [data, setData] = useState<Plan>();
  const [pick, setPick] = useState<{ row?: string; day?: string } | null>(null);
  useEffect(() => {
    if (from > to) return;
    api<Plan>(`/api/finance/daily?from=${from}&to=${to}${scope ? `&project=${scope}` : ''}`).then((d) => { setData(d); setPick(null); }, (e: Error) => toast.error(e.message));
  }, [from, to, scope]);

  const rowLabel = (k: string) => (k === 'LOAN' ? 'Trả nợ vay' : k === '' ? 'Chi phí chung của Khối' : project.options.find((o) => o.value === k)?.label ?? k);
  const cell = (row: string | undefined, day: string | undefined, v: string | undefined) => (
    <button type="button" disabled={!Number(v)} onClick={() => setPick({ row, day })} className={cn('tabular-nums', Number(v) ? 'text-primary hover:underline' : 'text-muted', pick?.row === row && pick?.day === day && 'font-bold')}>{money(v)}</button>
  );
  const columns: Column<Row>[] = data ? [
    { id: 'row', header: scope ? 'Dự án' : 'Dự án / nguồn', cell: (r) => <b className="whitespace-nowrap text-navy">{rowLabel(r.key)}</b>, footer: <b>Tổng</b> },
    ...data.days.map((d) => ({ id: d, header: short(d), kind: 'number' as const, cell: (r: Row) => cell(r.key, d, r.cells[d]), footer: cell(undefined, d, data.totals[d]) })),
    { id: 'total', header: 'Tổng', kind: 'number', cell: (r) => <b>{cell(r.key, undefined, r.total)}</b>, footer: <b>{cell(undefined, undefined, data.total)}</b> },
  ] : [];
  const detail = useMemo(() => (data && pick ? data.items.filter((i) => (pick.row === undefined || i.row === pick.row) && (pick.day === undefined || i.on === pick.day)) : []), [data, pick]);

  return (
    <>
      <PageHeader title="Kế hoạch chi theo ngày" actions={<Button size="sm" disabled={!data?.items.length} onClick={() => data && downloadXlsx('Ke-hoach-chi-theo-ngay', ['Ngày', 'Dự án / nguồn', 'Nguồn', 'Mã', 'Nhóm chi', 'Nội dung', 'Số tiền'], data.items.map((i) => [vnDate(i.on), rowLabel(i.row), SOURCE[i.source], i.code, groupOf(i), i.label, i.amount]))}><Download />Xuất Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-64"><Select id="scope" value={scope} options={[{ value: '', label: 'Toàn khối' }, ...project.options]} onChange={setScope} /></div></Field>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-5">
          {/* short list: one row per project plus loans, a column per day */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={data.rows} rowKey={(r) => r.key} emptyText="Không có khoản chi nào trong khoảng này" />
          {data.items.some((i) => i.source === 'approval') && (
            <p className="-mt-3 text-sm text-warning">
              Tổng có {formatMoney(data.items.filter((i) => i.source === 'approval').reduce((t, i) => t + Number(i.amount), 0))} của đề nghị chi còn đang duyệt, chưa chắc được chi.
            </p>
          )}
          {pick && (
            <Card>
              <CardHeader title={`Chi tiết${pick.row !== undefined ? ` · ${rowLabel(pick.row)}` : ''}${pick.day ? ` · ${vnDate(pick.day)}` : ''}`} actions={<Button size="sm" variant="ghost" onClick={() => setPick(null)}>Đóng</Button>} />
              <CardContent>
                <DataTable<Item>
                  // no export: the screen has its own Excel button
                  noExport
                  columns={[
                    { id: 'on', header: 'Ngày', kind: 'date', value: (i) => vnDate(i.on) },
                    { id: 'src', header: 'Nguồn', value: (i) => (i.carried ? `${SOURCE[i.source]} (tồn từ ${vnDate(i.carried)})` : SOURCE[i.source]) },
                    { id: 'code', header: 'Mã', kind: 'code', value: (i) => i.code },
                    { id: 'group', header: 'Nhóm chi', value: groupOf },
                    { id: 'label', header: 'Nội dung', value: (i) => i.label },
                    { id: 'amount', header: 'Số tiền', kind: 'number', value: (i) => formatMoney(i.amount) },
                  ]}
                  rows={detail}
                  paging="local"
                  rowKey={(i) => `${i.code}-${i.on}-${i.label}`}
                />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function groupOf(i: Item) {
  if (i.source === 'loan') return i.group === 'TERM' ? 'Vay trung dài hạn' : 'Vay ngắn hạn';
  return SPEND_KIND[i.group as SpendKind] ?? i.group;
}
