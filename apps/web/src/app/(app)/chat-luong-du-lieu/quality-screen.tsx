'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, Dialog, DialogContent, Field, PageHeader, RowAction, Select, Skeleton, StatCard, Textarea, TrendChart, api, useData, type Column, type Option } from '@home/ui';
import { BrushCleaning, CheckCheck, PencilLine, SearchCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { run } from '@/lib/legal-office';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';
import { loadSeats, seatOptions } from '@/lib/people';

interface Row { key: string; check: string; checkLabel: string; source: string; title: string; detail: string; link: string; cleanup: { at: string; seat: string; note: string } | null }
interface Data { checks: Record<string, { label: string; source: string }>; counts: Record<string, number>; canRequest: boolean; trend: ({ day: string; total: number } & Record<string, number | string>)[]; items: Row[] }

/**
 * CTG One SCR-P06-04 «Chất lượng dữ liệu & xu hướng»: gaps in the legal registers counted per check, the trend of those
 * counts, and «Yêu cầu làm sạch» to hand a row to whoever must fix it. Fixing happens on the record itself.
 */
export function QualityScreen() {
  const router = useRouter();
  const { data, reload } = useData<Data>('/api/legal/data-quality');
  const [check, setCheck] = useState<string | null>(null);
  const [asking, setAsking] = useState<Row | null>(null);
  const find = useQuickFind(check ? data?.items.filter((r) => r.check === check) : data?.items);
  const cols: Column<Row>[] = numbered<Row>(find.rows ?? [], [
          { id: 'check', header: 'Vấn đề', cell: (r) => <div className="font-medium text-navy">{r.checkLabel}</div>, value: (r) => r.checkLabel },
          { id: 'source', header: 'Loại hồ sơ', value: (r) => r.source },
          { id: 'title', header: 'Hồ sơ', value: (r) => r.title },
          { id: 'detail', header: 'Chi tiết', value: (r) => r.detail },
          { id: 'verify', header: 'Xác minh', kind: 'status', value: (r) => (r.check.startsWith('LAW_UNVERIFIED') || r.check === 'DATA_UNVERIFIED' ? 'Chờ xác minh' : null), cell: (r) => (r.check.startsWith('LAW_UNVERIFIED') || r.check === 'DATA_UNVERIFIED') && <Badge tone="warning">Chờ xác minh</Badge> },
          { id: 'clean', header: 'Làm sạch', kind: 'status', cell: (r) => (r.cleanup ? <div><Badge tone="info">Đã yêu cầu</Badge><div className="text-xs text-muted">{r.cleanup.seat} · {new Date(r.cleanup.at).toLocaleDateString('vi-VN')}</div></div> : <Badge tone="neutral">Chưa yêu cầu</Badge>), value: (r) => (r.cleanup ? 'Đã yêu cầu' : 'Chưa yêu cầu') },
          { id: 'act', header: '', kind: 'actions', cell: (r) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              {data?.canRequest && !r.cleanup && <RowAction label="Yêu cầu làm sạch" icon={<BrushCleaning />} onClick={() => setAsking(r)} />}
              <RowAction label="Mở hồ sơ để sửa" icon={<PencilLine />} onClick={() => router.push(r.link)} />
            </span>
          ) },
  ]);
  if (!data) return <><PageHeader title="Chất lượng dữ liệu" /><Skeleton className="h-96" /></>;
  // The Khối's screen always shows how much of the law library is secondary or machine-read, even at zero.
  const found = Object.keys(data.checks).filter((k) => data.counts[k] || k === 'LAW_SECONDARY' || k === 'LAW_INFERRED');
  const series = check ? [{ key: check, label: data.checks[check]!.label }] : [{ key: 'total', label: 'Tổng số bản ghi cần làm sạch' }];
  return (
    <>
      <PageHeader title="Chất lượng dữ liệu" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {found.map((k) => (
          <StatCard key={k} label={data.checks[k]!.label} hint={data.checks[k]!.source} value={String(data.counts[k])} tone={/LEFT|NO_REP|LONG|NO_BASIS|NO_ASSESSMENT|DUPLICATE/.test(k) ? 'danger' : 'warning'} onClick={() => setCheck((c) => (c === k ? null : k))} active={check === k} />
        ))}
      </div>
      <DataTable
        search={find.search}
        actions={<span className="flex gap-2">{check && <Button size="sm" onClick={() => setCheck(null)}>Bỏ lọc: {data.checks[check]!.label}</Button>}<CsvButton name="chat-luong-du-lieu" columns={cols} rows={find.rows} /></span>}
        columns={cols}
        rows={find.rows} paging="local" rowKey={(r) => r.key} onRowClick={(r) => router.push(r.link)}
        emptyText="Dữ liệu pháp lý đầy đủ, không có gì cần làm sạch" />
      <Card className="mt-4">
        <CardHeader title="Xu hướng" description={check ? data.checks[check]!.label : 'Số bản ghi cần làm sạch theo ngày, 90 ngày gần nhất'} />
        <CardContent>
          {data.trend.length > 1 ? <TrendChart data={data.trend} x="day" series={series} height={200} area /> : <p className="text-sm text-muted">Xu hướng hiện sau ngày đầu tiên có số liệu.</p>}
        </CardContent>
      </Card>
      <Dialog open={!!asking} onOpenChange={(v) => !v && setAsking(null)}>
        {asking && <CleanupForm row={asking} onDone={() => { setAsking(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function CleanupForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [seats, setSeats] = useState<Option[]>([]);
  const [seat, setSeat] = useState('HOME-ADM-02');
  const [note, setNote] = useState('');
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s))).catch(() => setSeats([])); }, []);
  const save = async () => { if (await run(() => api('/api/legal/data-quality/cleanup', { method: 'POST', body: { key: row.key, seat, note } }), 'Đã gửi yêu cầu làm sạch')) onDone(); };
  return (
    <DialogContent title="Yêu cầu làm sạch" description={`${row.checkLabel} — ${row.title}`} footer={<Button variant="primary" disabled={!seat} onClick={save}><BrushCleaning />Gửi yêu cầu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người sửa (vị trí)" htmlFor="cs"><Select id="cs" value={seat} options={seats} onChange={setSeat} /></Field>
        <Field label="Ghi chú" htmlFor="cn"><Textarea id="cn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
