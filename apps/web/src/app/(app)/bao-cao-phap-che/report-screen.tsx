'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, DataTable, Delta, PageHeader, Skeleton, Tabs, useData } from '@home/ui';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Figures, Standing } from '../phap-che/dashboard-screen';
import { dong } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Data extends Standing { kind: 'WEEK' | 'MONTH'; from: string; to: string; now: Figures; before: Figures }
const shift = (kind: 'WEEK' | 'MONTH', from: string, n: number) => {
  const d = new Date(`${from}T00:00:00Z`);
  if (kind === 'WEEK') d.setUTCDate(d.getUTCDate() + 7 * n); else d.setUTCMonth(d.getUTCMonth() + n);
  return kind === 'WEEK' ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 7);
};
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);

/**
 * BC-W-05 «Báo cáo pháp lý – hợp đồng tuần» (Monday 8:00, to BOD-01) and BC-M-05 «Báo cáo pháp chế và tuân thủ tháng»
 * (the 5th, ADM-01 approves): the period's figures beside the one before, then what stands open.
 */
export function LegalReport() {
  const router = useRouter();
  const [kind, setKind] = useState<'WEEK' | 'MONTH'>('WEEK');
  const [period, setPeriod] = useState('');
  const { data } = useData<Data>(`/api/legal/report?kind=${kind}${period ? `&period=${period}` : ''}`);
  type Row = { label: string; now: string; before: string; change?: { now: number; before: number; upIsGood: boolean }; href?: string };
  const row = (label: string, now: string | number, before: string | number, change?: [number | null, number | null, boolean?], href?: string): Row => ({
    label, now: String(now), before: String(before), href,
    change: change && change[0] !== null && change[1] !== null ? { now: change[0], before: change[1], upIsGood: change[2] ?? true } : undefined,
  });
  const table = (title: string, rows: Row[]) => (
    <Card>
      <CardHeader title={title} />
      <CardContent>
        {/* short list: the sections of one week's legal report. */}
        {/* read only: a row opens the register its figure counts */}
        <DataTable columns={[
          { id: 'l', header: 'Chỉ tiêu', value: (r) => r.label },
          { id: 'n', header: kind === 'WEEK' ? 'Tuần này' : 'Tháng này', value: (r) => r.now },
          { id: 'b', header: kind === 'WEEK' ? 'Tuần trước' : 'Tháng trước', value: (r) => r.before },
          { id: 'c', header: 'Thay đổi', cell: (r) => (r.change ? <Delta {...r.change} /> : null) },
        ]} rows={rows} rowKey={(r) => r.label} onRowClick={(r) => r.href && router.push(r.href)} />
      </CardContent>
    </Card>
  );
  const compare = data && [
    { label: 'Yêu cầu rà soát', now: data.now.reviews.requested, before: data.before.reviews.requested },
    { label: 'Lượt kết luận', now: data.now.reviews.concluded, before: data.before.reviews.concluded },
    { label: 'Đủ điều kiện ký', now: data.now.reviews.cleared, before: data.before.reviews.cleared },
    { label: 'Hợp đồng đã ký', now: data.now.signed.construction + data.now.signed.sale, before: data.before.signed.construction + data.before.signed.sale },
    { label: 'Vụ việc mới', now: data.now.cases.opened, before: data.before.cases.opened },
    { label: 'Vụ việc kết thúc', now: data.now.cases.closed, before: data.before.cases.closed },
  ];
  return (
    <>
      <PageHeader title={kind === 'WEEK' ? 'Báo cáo pháp lý – hợp đồng tuần' : 'Báo cáo pháp chế và tuân thủ tháng'} actions={<Button size="sm" onClick={() => window.print()}><Printer />In</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ value: 'WEEK', label: 'Tuần' }, { value: 'MONTH', label: 'Tháng' }]} value={kind} onChange={(k) => { setKind(k); setPeriod(''); }} />
        {data && (
          <div className="flex items-center gap-2">
            <Button size="sm" aria-label="Kỳ trước" onClick={() => setPeriod(shift(kind, data.from, -1))}><ChevronLeft /></Button>
            <span className="text-sm font-medium">{vnDate(data.from)} – {vnDate(data.to)}</span>
            <Button size="sm" aria-label="Kỳ sau" onClick={() => setPeriod(shift(kind, data.from, 1))}><ChevronRight /></Button>
          </div>
        )}
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="xl:col-span-2">
            <CardHeader title={kind === 'WEEK' ? 'Tuần này so với tuần trước' : 'Tháng này so với tháng trước'} />
            <CardContent>
              <BarsChart data={compare!} x="label" series={[{ key: 'before', label: kind === 'WEEK' ? 'Tuần trước' : 'Tháng trước' }, { key: 'now', label: kind === 'WEEK' ? 'Tuần này' : 'Tháng này' }]} height={240} />
            </CardContent>
          </Card>
          {table('Hợp đồng', [
            row('Yêu cầu rà soát mới', data.now.reviews.requested, data.before.reviews.requested, [data.now.reviews.requested, data.before.reviews.requested], '/ra-soat-phap-ly'),
            row('Lượt kết luận', data.now.reviews.concluded, data.before.reviews.concluded, [data.now.reviews.concluded, data.before.reviews.concluded], '/ra-soat-phap-ly'),
            row('Rà soát đúng hạn', pct(data.now.reviews.onTimeRate), pct(data.before.reviews.onTimeRate), [data.now.reviews.onTimeRate, data.before.reviews.onTimeRate], '/ra-soat-phap-ly'),
            row('Đủ điều kiện ký', data.now.reviews.cleared, data.before.reviews.cleared, [data.now.reviews.cleared, data.before.reviews.cleared], '/ra-soat-phap-ly'),
            row('Hợp đồng dự án đã ký', data.now.signed.construction, data.before.signed.construction, [data.now.signed.construction, data.before.signed.construction], '/so-hop-dong'),
            row('Hợp đồng mua bán đã ký', data.now.signed.sale, data.before.signed.sale, [data.now.signed.sale, data.before.signed.sale], '/hop-dong-ban'),
          ])}
          {table('Tranh chấp – tuân thủ', [
            row('Vụ việc mới', data.now.cases.opened, data.before.cases.opened, [data.now.cases.opened, data.before.cases.opened, false], '/tranh-chap'),
            row('Vụ việc kết thúc', data.now.cases.closed, data.before.cases.closed, [data.now.cases.closed, data.before.cases.closed], '/tranh-chap'),
            row('Chi phí pháp lý trong kỳ', dong(data.now.cases.cost) || '0', dong(data.before.cases.cost) || '0', [Number(data.now.cases.cost), Number(data.before.cases.cost), false], '/tranh-chap'),
            row('Nghĩa vụ tuân thủ đã thực hiện', `${data.now.duties.onTime}/${data.now.duties.done} đúng hạn`, `${data.before.duties.onTime}/${data.before.duties.done} đúng hạn`, undefined, '/ho-so-phap-ly?tab=tuan-thu'),
            row('Văn bản pháp luật mới', data.now.laws.added, data.before.laws.added, [data.now.laws.added, data.before.laws.added]),
          ])}
          {kind === 'WEEK' && (
            <Card>
              <CardHeader title="Mốc pháp lý tuần tới" />
              <CardContent>
                <DataTable columns={[{ id: 'p', header: 'Dự án', value: (r) => r.project }, { id: 'n', header: 'Thủ tục', value: (r) => r.name }, { id: 'd', header: 'Hạn', value: (r) => vnDate(r.endsOn) }]} rows={data.nextWeek} rowKey={(r) => r.id} emptyText="Không có" />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader title="Hồ sơ đang tại cơ quan nhà nước" />
            <CardContent>
              <DataTable columns={[
                { id: 'n', header: 'Thủ tục', cell: (r) => <div>{r.name}<div className="text-xs text-muted">{r.project}</div></div> },
                { id: 'a', header: 'Cơ quan', value: (r) => r.authority },
                { id: 'd', header: 'Hạn trả lời', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{r.dueOn ? vnDate(r.dueOn) : ''}</span> },
              ]} rows={data.filings} rowKey={(r) => r.id} emptyText="Không có" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Hợp đồng chờ rà soát, chờ ký" />
            <CardContent>
              <DataTable columns={[
                { id: 's', header: 'Văn bản', cell: (r) => <Link className="text-link" href={`/ra-soat-phap-ly?id=${r.id}`}>{r.subject}</Link> },
                { id: 'd', header: 'Hạn', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{vnDate(r.dueOn)}</span> },
                { id: 't', header: 'Trạng thái', value: (r) => r.statusLabel },
              ]} rows={data.reviews} rowKey={(r) => r.id} emptyText="Không có" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Khiếu nại – tranh chấp đang mở" />
            <CardContent>
              <DataTable columns={[
                { id: 't', header: 'Vụ việc', cell: (r) => <Link className="text-link" href={`/tranh-chap?id=${r.id}`}>{r.title}</Link> },
                { id: 'c', header: 'Bên liên quan', value: (r) => r.counterparty },
                { id: 'v', header: 'Giá trị', kind: 'money', value: (r) => (r.value ? Number(r.value) : null) },
                { id: 's', header: 'Giai đoạn', value: (r) => r.stageLabel },
              ]} rows={data.cases} rowKey={(r) => r.id} emptyText="Không có" />
            </CardContent>
          </Card>
          {kind === 'MONTH' && (
            <>
              <Card>
                <CardHeader title="Tuân thủ điều kiện mở bán" />
                <CardContent>
                  <DataTable columns={[{ id: 'p', header: 'Dự án', value: (r) => r.project }, { id: 'c', header: 'Điều kiện đã xác nhận', cell: (r) => <span className={r.confirmed < r.total ? 'text-warning' : ''}>{r.confirmed}/{r.total}</span> }]} rows={data.launch} rowKey={(r) => r.project} emptyText="Chưa có dự án mở bán" />
                </CardContent>
              </Card>
              <Card>
                <CardHeader title="Bảo lãnh sắp hết hạn" />
                <CardContent>
                  <DataTable columns={[
                    { id: 'n', header: 'Bảo lãnh', cell: (r) => <Link className="text-link" href={r.link}>{r.number || 'Không số'}</Link> },
                    { id: 'p', header: 'Bên', value: (r) => r.party },
                    { id: 'a', header: 'Giá trị', kind: 'money', value: (r) => (r.amount ? Number(r.amount) : null) },
                    { id: 'e', header: 'Hết hạn', value: (r) => vnDate(r.expiresOn) },
                  ]} rows={data.guarantees} rowKey={(r) => r.id} emptyText="Không có" />
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </>
  );
}
