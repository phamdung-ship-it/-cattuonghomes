'use client';

import { api, Button, Card, CardContent, CardHeader, Field, Input, MoneyInput, PageHeader, Skeleton, toast, useData } from '@home/ui';
import { useEffect, useState } from 'react';

type Rates = Record<string, number>;
const MONEY: [string, string][] = [['baseSalary', 'Lương cơ sở (đ)'], ['personalDeduction', 'Giảm trừ bản thân (đ/tháng)'], ['dependantDeduction', 'Giảm trừ mỗi người phụ thuộc (đ/tháng)']];
const GROUPS: [string, [string, string][]][] = [
  ['Người lao động đóng', [['empSocial', 'BHXH'], ['empHealth', 'BHYT'], ['empUnemployment', 'BHTN']]],
  ['Doanh nghiệp đóng', [['erSocial', 'BHXH'], ['erHealth', 'BHYT'], ['erUnemployment', 'BHTN'], ['erUnion', 'Kinh phí công đoàn']]],
  ['Khác', [['probation', 'Lương thử việc so với lương vị trí'], ['unionUpShare', 'Phần KPCĐ nộp công đoàn cấp trên'], ['empUnion', 'Đoàn phí đoàn viên (trên lương đóng BHXH)'], ['unionDueCap', 'Trần đoàn phí so với lương cơ sở']]],
];
const pct = (v: number) => String(Math.round(v * 10000) / 100).replace('.', ',');

/** «Cấu hình tỷ lệ» of the Khối's HCNS app: insurance, union and tax figures the payroll run and the insurance sheets read. */
export function RatesScreen() {
  const { data, reload } = useData<{ canEdit: boolean; rates: Rates; defaults: Rates }>('/api/ops-records/rates');
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setForm(Object.fromEntries(Object.entries(data.rates).map(([k, v]) => [k, MONEY.some(([m]) => m === k) || k === 'capTimes' ? String(v) : pct(v)]))); }, [data]);
  if (!data) return <><PageHeader title="Cấu hình tỷ lệ" /><Skeleton className="h-96" /></>;
  const value = (k: string) => (MONEY.some(([m]) => m === k) || k === 'capTimes' ? Number(form[k]) : Number(String(form[k] ?? '').replace(',', '.')) / 100);
  const save = () => {
    setBusy(true);
    api('/api/ops-records/rates', { method: 'PUT', body: Object.fromEntries(Object.keys(data.rates).map((k) => [k, value(k)])) })
      .then(() => { toast.success('Đã lưu cấu hình tỷ lệ; áp dụng từ lần tính lương tiếp theo'); reload(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  const ro = !data.canEdit;
  return (
    <>
      <PageHeader title="Cấu hình tỷ lệ" actions={!ro && <><Button size="sm" variant="ghost" onClick={() => setForm(Object.fromEntries(Object.entries(data.defaults).map(([k, v]) => [k, MONEY.some(([m]) => m === k) || k === 'capTimes' ? String(v) : pct(v)])))}>Về mặc định</Button><Button size="sm" variant="primary" disabled={busy} onClick={save}>Lưu</Button></>} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Mức tiền" />
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {MONEY.map(([k, l]) => <Field key={k} label={l} htmlFor={k}><MoneyInput id={k} disabled={ro} value={form[k] ? Number(form[k]) : null} onChange={(v) => setForm((f) => ({ ...f, [k]: v === null ? '' : String(v) }))} /></Field>)}
            <Field label="Trần đóng bảo hiểm (lần lương cơ sở)" htmlFor="capTimes"><Input id="capTimes" inputMode="decimal" disabled={ro} value={form.capTimes ?? ''} onChange={(e) => setForm((f) => ({ ...f, capTimes: e.target.value }))} /></Field>
          </CardContent>
        </Card>
        {GROUPS.map(([title, rows]) => (
          <Card key={title}>
            <CardHeader title={`${title} (%)`} />
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {rows.map(([k, l]) => <Field key={k} label={l} htmlFor={k}><Input id={k} inputMode="decimal" disabled={ro} value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} /></Field>)}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
