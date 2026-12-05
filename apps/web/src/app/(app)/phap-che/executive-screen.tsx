'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Field, PageHeader, Select, Skeleton, Popover, PopoverContent, PopoverTrigger, useData } from '@home/ui';
import { ChevronDown, Info } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { todayVn } from '@/lib/legal-office';
import { LegalDashboard } from './dashboard-screen';

interface Split { da: number; cho: number }
interface Kpi extends Split { code: string; name: string; note: string | null; how: string; linkDa: string; linkCho: string }
interface Data {
  at: string; from: string; to: string; entity: string | null; entities: { code: string; name: string }[]; kpis: Kpi[];
  byEntity: { code: string; name: string; licences: Split; cases: number; conditions: Split; risks: Split }[];
  byArea: { entity: string; area: string; areaLabel: string; dueSoon: number; overdue: number; received: number; complied: number; failed: number }[];
  impacts: { id: string; code: string; title: string; confirmedAt: string | null; items: number; high: number }[];
}

export const monthRange = (back = 0): [string, string] => {
  const [y, m] = todayVn().split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 - back, 1)), last = new Date(Date.UTC(y, m - back, 0));
  return [first.toISOString().slice(0, 10), last.toISOString().slice(0, 10)];
};
const ALARM = new Set(['OVERDUE', 'CONDITIONS', 'RISKS', 'LICENCES']);

/** Two numbers, each its own link to the source list: verified in bold, waiting for verification in amber. */
function KpiCard({ k }: { k: Kpi }) {
  return (
    <Card className="bg-kpi p-4">
      <p className="line-clamp-2 text-sm font-medium text-text-2">{k.name}</p>
      <div className="mt-1 flex items-baseline gap-3">
        <Link href={k.linkDa} className={`text-2xl font-bold tabular-nums hover:underline ${k.da > 0 && ALARM.has(k.code) ? 'text-danger' : 'text-navy'}`} title="Danh sách hồ sơ đã xác minh">{k.da}</Link>
        <Link href={k.linkCho} className="rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning hover:underline" title="Danh sách hồ sơ chờ xác minh">{k.cho} chờ xác minh</Link>
      </div>
      <div className="mt-1 text-xs text-muted">Đã xác minh{k.note ? ` · ${k.note}` : ''}</div>
      <div className="mt-1 inline-flex items-center gap-1 text-xs text-faint" title={k.how}><Info className="size-3" />Cách tính</div>
    </Card>
  );
}

const Pair = ({ v }: { v: Split }) => <span className="whitespace-nowrap"><b>{v.da}</b>{v.cho ? <span className="ml-1 text-xs text-warning">· {v.cho} chờ</span> : null}</span>;

/** SCR-P06-01 «Bảng điều hành»: the customer's dashboard by entity and period; our review-pace desk is the second tab. */
export function ExecutiveScreen({ canSet }: { canSet: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mf, mt] = monthRange();
  const entity = params.get('entity') ?? '', from = params.get('from') ?? mf, to = params.get('to') ?? mt;
  const [tab, setTab] = useState(params.get('tab') ?? 'overview');
  const set = (patch: Record<string, string>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) if (v) q.set(k, v); else q.delete(k);
    router.replace(`/phap-che?${q}`);
  };
  const { data } = useData<Data>(tab === 'overview' ? `/api/legal/executive/dashboard?from=${from}&to=${to}${entity ? `&entity=${entity}` : ''}` : null);
  return (
    <>
      {/* Their dashboard has no tabs: our review-pace desk sits behind «Khác», the overview is the page. */}
      <PageHeader title={tab === 'desk' ? 'Theo dõi thẩm định và hạn' : 'Bảng điều hành'} actions={
        <Popover>
          <PopoverTrigger asChild><Button variant="secondary" size="sm" aria-haspopup="menu">Khác<ChevronDown /></Button></PopoverTrigger>
          <PopoverContent align="end" className="w-64 p-1">
            <button type="button" className="w-full rounded px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => setTab(tab === 'desk' ? 'overview' : 'desk')}>{tab === 'desk' ? 'Bảng điều hành' : 'Theo dõi thẩm định và hạn'}</button>
          </PopoverContent>
        </Popover>
      } />
      {tab === 'desk' ? <LegalDashboard canSet={canSet} bare /> : (
        <>
          <Card className="mb-4">
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Field label="Pháp nhân" htmlFor="ex-e"><Select id="ex-e" value={entity} options={[{ value: '', label: 'Cả Khối' }, ...(data?.entities ?? []).map((e) => ({ value: e.code, label: `${e.code} — ${e.name}` }))]} onChange={(v) => set({ entity: v })} /></Field>
              <Field label="Kỳ từ ngày" htmlFor="ex-f"><DatePicker id="ex-f" value={from} onChange={(v) => set({ from: v })} /></Field>
              <Field label="Đến ngày" htmlFor="ex-t"><DatePicker id="ex-t" value={to} onChange={(v) => set({ to: v })} /></Field>
              <div className="flex items-end gap-2 lg:col-span-2">
                <Button size="sm" onClick={() => { const [a, b] = monthRange(); set({ from: a, to: b }); }}>Tháng này</Button>
                <Button size="sm" onClick={() => { const [a, b] = monthRange(1); set({ from: a, to: b }); }}>Tháng trước</Button>
              </div>
              <p className="text-xs text-muted sm:col-span-2 lg:col-span-5">Số liệu tại {data ? new Date(data.at).toLocaleString('vi-VN') : '…'}. Số sắp hạn, quá hạn, giấy phép, điều kiện, rủi ro tính tại hôm nay; số «trong kỳ» theo khoảng ngày đã chọn. Số chờ xác minh chưa phải kết luận.</p>
            </CardContent>
          </Card>
          {!data ? <Skeleton className="h-96" /> : (
            <>
              <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">{data.kpis.map((k) => <KpiCard key={k.code} k={k} />)}</div>
              <div className="mb-4 grid gap-4 xl:grid-cols-2">
                <Card>
                  <CardHeader title="Theo pháp nhân" />
                  <CardContent>
                    {/* short list: one row per legal entity */}
                    <DataTable rows={data.byEntity} rowKey={(r) => r.code} onRowClick={(r) => router.push(`/phap-nhan/${r.code}`)} emptyText="Chưa có pháp nhân"
                      columns={[
                        { id: 'e', header: 'Pháp nhân', value: (r) => r.code, cell: (r) => <span className="font-medium text-link">{r.code}</span> },
                        { id: 'l', header: 'GP sắp / hết hạn', kind: 'number', cell: (r) => <Pair v={r.licences} /> },
                        { id: 'c', header: 'Vụ việc mở', kind: 'number', value: (r) => r.cases },
                        { id: 'd', header: 'Điều kiện không đáp ứng', kind: 'number', cell: (r) => <Pair v={r.conditions} /> },
                        { id: 'r', header: 'Rủi ro trọng yếu', kind: 'number', cell: (r) => <Pair v={r.risks} /> },
                        // read only: the row opens the entity record
                      ]} />
                    <p className="mt-2 text-xs text-faint">Ô dạng «a · b chờ»: a đã xác minh, b chờ xác minh.</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader title="Nghĩa vụ đã duyệt theo lĩnh vực" />
                  <CardContent>
                    {/* short list: entity × field of the approved duties */}
                    <DataTable rows={data.byArea} rowKey={(r) => `${r.entity}-${r.area}`} onRowClick={() => router.push('/ky-tuan-thu')} emptyText="Chưa có nghĩa vụ đã duyệt"
                      columns={[
                        { id: 'e', header: 'Pháp nhân', value: (r) => r.entity },
                        { id: 'a', header: 'Lĩnh vực', value: (r) => r.areaLabel },
                        { id: 's', header: 'Sắp hạn 30 ngày', kind: 'number', value: (r) => r.dueSoon },
                        { id: 'o', header: 'Quá hạn', kind: 'number', value: (r) => r.overdue },
                        { id: 'n', header: 'Đã nhận – chưa kết luận', kind: 'number', value: (r) => r.received },
                        { id: 'c', header: 'Đã tuân thủ', kind: 'number', value: (r) => r.complied },
                        { id: 'f', header: 'Chưa đạt (đã kết luận)', kind: 'number', value: (r) => r.failed },
                        // read only: the row opens the compliance periods
                      ]} />
                  </CardContent>
                </Card>
              </div>
              <Card>
                <CardHeader title="Cảnh báo trọng yếu đã xác nhận" />
                <CardContent>
                  {data.impacts.length ? (
                    <ul className="divide-y divide-border text-sm">
                      {data.impacts.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                          <Link className="font-medium text-link" href={`/canh-bao-lien-thong?tab=impact&id=${a.id}`}>{a.code}</Link>
                          <span className="flex-1 text-navy">{a.title}</span>
                          <span className="text-xs text-muted">{a.items} đối tượng{a.high ? <Badge tone="danger" className="ml-1">{a.high} ưu tiên cao</Badge> : null}</span>
                          <span className="text-xs text-faint">xác nhận {a.confirmedAt ? new Date(a.confirmedAt).toLocaleDateString('vi-VN') : ''}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted">Chưa có cảnh báo nào được xác nhận.</p>}
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
