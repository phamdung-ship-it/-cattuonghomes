'use client';

import { BarsChart, Card, CardContent, CardHeader, DataTable, DonutChart, formatDate, formatDateTime, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { AlarmClock, ClipboardCheck, Gauge, ListChecks, Radar, Send, ShieldAlert, ShieldOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface Data {
  kpi: {
    onTime: { due: number; closed: number; rate: number | null }; onTimeYellow: boolean; staleAlerts: number; openAlerts: number; openActions: number; toVerify: number; lateActions: number;
    highRisks: number; highNoMeasure: number; unreported: number; runningChecks: number;
  };
  trend: { month: string; detected: number; violations: number; findings: number; actions: number; onTimeRate: number | null }[];
  alerts: { id: string; title: string; rule: string; detectedAt: string; stale: boolean }[];
  actions: { id: string; content: string; owner: string; check: string; daysLate: number }[];
  risks: { id: string; title: string; score: number | null; owner: string | null; noMeasure: boolean; reportDue: string | null; reportLate: boolean }[];
}

/** «Trang KSNB» (Phụ lục F §4.1): automatic alerts, recommendations and risks, with the two KSNB indicators. */
export function ControlDashboard() {
  const router = useRouter();
  const { data } = useData<Data>('/api/control/dashboard');
  if (!data) return <><PageHeader title="Tổng quan kiểm soát" /><Skeleton className="h-96" /></>;
  const k = data.kpi, tr = data.trend;
  const rateNow = tr[tr.length - 1]?.onTimeRate ?? null, rateBefore = tr[tr.length - 2]?.onTimeRate ?? null;
  const monthRows = tr.map((r) => ({ ...r, m: `T${Number(r.month.slice(5))}` }));
  const lateOpen = k.lateActions, onTrack = Math.max(0, k.openActions - k.lateActions);
  return (
    <>
      <PageHeader title="Tổng quan kiểm soát" />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Kiến nghị đúng hạn trong tháng" value={k.onTime.rate === null ? '—' : `${k.onTime.rate.toLocaleString('vi-VN')}%`} hint={`${k.onTime.closed}/${k.onTime.due} đến hạn`} change={rateNow !== null && rateBefore !== null ? { now: rateNow, before: rateBefore, vs: 'so với tháng trước', points: true } : undefined} trend={tr.flatMap((r) => (r.onTimeRate === null ? [] : [r.onTimeRate]))} icon={Gauge} tone={k.onTimeYellow ? 'warning' : 'success'} onClick={() => router.push('/theo-doi-kien-nghi')} />
        <StatCard label="Cảnh báo quá 3 ngày chưa kết luận" value={String(k.staleAlerts)} hint={`${k.openAlerts} cảnh báo đang mở`} icon={AlarmClock} tone={k.staleAlerts ? 'warning' : 'success'} onClick={() => router.push('/canh-bao')} />
        <StatCard label="Rủi ro cao chưa có biện pháp" value={String(k.highNoMeasure)} hint={`${k.highRisks} rủi ro cao`} icon={ShieldOff} tone={k.highNoMeasure ? 'danger' : 'success'} onClick={() => router.push('/so-rui-ro')} />
        <StatCard label="Chưa báo cáo Tập đoàn" value={String(k.unreported)} icon={Send} tone={k.unreported ? 'warning' : 'success'} onClick={() => router.push('/so-rui-ro')} />
        <StatCard label="Kiến nghị đang khắc phục" value={String(k.openActions)} hint={`${k.toVerify} chờ xác minh`} icon={ClipboardCheck} tone="info" onClick={() => router.push('/theo-doi-kien-nghi')} />
        <StatCard label="Kiến nghị quá hạn" value={String(k.lateActions)} icon={AlarmClock} tone={k.lateActions ? 'danger' : 'success'} onClick={() => router.push('/theo-doi-kien-nghi')} />
        <StatCard label="Cuộc kiểm tra đang chạy" value={String(k.runningChecks)} icon={ListChecks} tone="info" onClick={() => router.push('/kiem-tra-noi-bo')} />
        <StatCard label="Rủi ro cao" value={String(k.highRisks)} icon={ShieldAlert} tone={k.highRisks ? 'danger' : 'success'} onClick={() => router.push('/so-rui-ro')} />
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Cảnh báo, phát hiện và kiến nghị 6 tháng" />
          <CardContent>
            <BarsChart data={monthRows} x="m" series={[{ key: 'detected', label: 'Cảnh báo mới' }, { key: 'violations', label: 'Kết luận vi phạm' }, { key: 'findings', label: 'Phát hiện kiểm tra' }, { key: 'actions', label: 'Kiến nghị mới' }]} height={240} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Kiến nghị đang theo dõi" />
          <CardContent>
            <DonutChart
              data={[{ label: 'Đang khắc phục, còn hạn', value: onTrack }, { label: 'Quá hạn', value: lateOpen, color: 'var(--danger)' }, { label: 'Chờ xác minh', value: k.toVerify }]}
              total={{ value: String(k.openActions + k.toVerify), label: 'kiến nghị' }}
              onSelect={() => router.push('/theo-doi-kien-nghi')}
            />
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Cảnh báo chờ kết luận" actions={<Radar className="size-4 text-muted" />} />
          <CardContent>
            {/* short list: the ten oldest open alerts. */}
            <DataTable columns={[
              { id: 't', header: 'Cảnh báo', cell: (a) => <div><Link className="text-link" href={`/canh-bao?id=${a.id}`}>{a.title}</Link><div className="text-xs text-muted">{a.rule}</div></div> },
              { id: 'd', header: 'Phát hiện', cell: (a) => <span className={a.stale ? 'text-warning' : ''}>{formatDateTime(a.detectedAt)}</span> },
            ]} rows={data.alerts} rowKey={(a) => a.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Kiến nghị quá hạn" />
          <CardContent>
            {/* short list: the ten most overdue recommendations. */}
            <DataTable columns={[
              { id: 'c', header: 'Kiến nghị', cell: (a) => <div><Link className="text-link" href={`/theo-doi-kien-nghi?id=${a.id}`}>{a.content}</Link><div className="text-xs text-muted">{a.check} · {a.owner}</div></div> },
              { id: 'l', header: 'Quá hạn', cell: (a) => <span className="text-danger">{a.daysLate} ngày</span> },
            ]} rows={data.actions} rowKey={(a) => a.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Rủi ro cao" />
          <CardContent>
            {/* short list: the ten highest risks. */}
            <DataTable columns={[
              { id: 't', header: 'Rủi ro', cell: (r) => <div><Link className="text-link" href={`/so-rui-ro?id=${r.id}`}>{r.title}</Link><div className="text-xs text-muted">{r.owner ?? '—'}{r.noMeasure ? ' · ' : ''}{r.noMeasure && <span className="text-danger">chưa có biện pháp</span>}</div></div> },
              { id: 's', header: 'Điểm', kind: 'number', value: (r) => r.score },
              { id: 'r', header: 'Báo cáo Tập đoàn', cell: (r) => (r.reportDue ? <span className={r.reportLate ? 'text-danger' : 'text-warning'}>trước {formatDate(r.reportDue)}</span> : '—') },
            ]} rows={data.risks} rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
