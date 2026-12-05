'use client';

import { api, Button, Card, CardContent, CardHeader, DataTable, formatMoney, PageHeader, toast, useData, type Column } from '@home/ui';
import { CheckCheck, Download, FileSpreadsheet, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { SPEND_KIND, type SpendKind } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Voucher { id: string; code: string; kind: SpendKind; projectCode: string | null; payee: string; purpose: string; amount: string; dueOn: string }
type Kind = 'actuals' | 'debts' | 'balances';
const IMPORTS: { kind: Kind; title: string; what: string }[] = [
  { kind: 'actuals', title: 'Phát sinh chi phí', what: 'Theo tháng, mã dự án, nhóm chi phí hoặc phòng, khoản mục' },
  { kind: 'debts', title: 'Công nợ phải trả', what: 'Theo số hợp đồng tại một ngày' },
  { kind: 'balances', title: 'Số dư tài khoản', what: 'Theo tài khoản tại một ngày' },
];

const COLUMNS: Column<Voucher>[] = [
  { id: 'code', header: 'Số', kind: 'code', cell: (v) => <Link href={`/de-nghi-chi/${v.id}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{v.code}</Link> },
  { id: 'kind', header: 'Loại', value: (v) => SPEND_KIND[v.kind] },
  { id: 'purpose', header: 'Nội dung', value: (v) => v.purpose },
  { id: 'payee', header: 'Người nhận', value: (v) => v.payee },
  { id: 'amount', header: 'Số tiền', kind: 'number', value: (v) => formatMoney(v.amount) },
  { id: 'due', header: 'Ngày cần chi', kind: 'date', value: (v) => vnDate(v.dueOn) },
];

/** FI-07: files to and from MISA until its API is bought. */
export function MisaScreen({ canVouchers }: { canVouchers: boolean }) {
  return (
    <>
      <PageHeader title="Trao đổi MISA" actions={<Button size="sm" onClick={() => window.open('/api/finance/misa/catalogs.xlsx', '_blank')}><Download />Danh mục cho MISA</Button>} />
      <ScreenTabs />
      <div className="flex flex-col gap-5">
        {canVouchers && <Vouchers />}
        <div className="grid gap-5 xl:grid-cols-3">{IMPORTS.map((i) => <ImportCard key={i.kind} {...i} />)}</div>
      </div>
    </>
  );
}

function Vouchers() {
  const { data, reload } = useData<Voucher[]>('/api/finance/misa/vouchers');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const ids = [...picked];
  async function mark() {
    try {
      const r = await api<{ marked: number }>('/api/finance/misa/vouchers/mark', { method: 'POST', body: { ids } });
      toast.success(`Đã đánh dấu ${r.marked} chứng từ đã nhập MISA`);
      setPicked(new Set());
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <Card>
      <CardHeader title="Chứng từ chi chờ chuyển MISA" actions={<>
        <Button size="sm" disabled={!ids.length} onClick={() => window.open(`/api/finance/misa/vouchers.xlsx?ids=${ids.join(',')}`, '_blank')}><Download />Tải tệp chứng từ</Button>
        <Button size="sm" variant="primary" disabled={!ids.length} onClick={mark}><CheckCheck />Đã nhập MISA</Button>
      </>} />
      <CardContent>
        {/* short list: what was approved since the last transfer, a few dozen at most */}
        <DataTable columns={COLUMNS} rows={data} rowKey={(v) => v.id} selection={{ selected: picked, onChange: setPicked }} emptyText="Không có chứng từ nào chờ chuyển" />
      </CardContent>
    </Card>
  );
}

function ImportCard({ kind, title, what }: { kind: Kind; title: string; what: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ imported: number; errors: { row: number; message: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const r = await api<{ imported: number; errors: { row: number; message: string }[] }>(`/api/finance/misa/import/${kind}`, { method: 'POST', body: form });
      setResult(r);
      toast.success(`Đã nhập ${r.imported} dòng`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  return (
    <Card>
      <CardHeader title={title} description={what} />
      <CardContent>
        <input ref={input} type="file" hidden accept=".xlsx" onChange={(e) => upload(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => window.open(`/api/finance/misa/templates/${kind}`, '_blank')}><FileSpreadsheet />Tải mẫu</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => input.current?.click()}><Upload />Nhập tệp</Button>
        </div>
        {result && (
          <div className="mt-3 text-sm">
            <p>Đã nhập {result.imported} dòng{result.errors.length ? `, bỏ qua ${result.errors.length} dòng lỗi:` : '.'}</p>
            {result.errors.length > 0 && <ul className="ml-5 list-disc text-danger">{result.errors.slice(0, 8).map((e) => <li key={e.row}>Dòng {e.row}: {e.message}</li>)}</ul>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
