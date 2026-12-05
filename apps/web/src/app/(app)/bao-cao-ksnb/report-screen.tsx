'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, DataTable, Delta, DonutChart, downloadXlsx, formatDate, PageHeader, Skeleton, Tabs, useData } from '@home/ui';
import { ChevronLeft, ChevronRight, FileSpreadsheet, Printer } from 'lucide-react';
import { useState } from 'react';
import { ACTION_STATUS, PLAN_STATUS } from '@/lib/control';

type Kind = 'MONTH' | 'QUARTER' | 'YEAR';
interface Figures {
  alerts: { detected: number; byRule: { rule: string; label: string; count: number }[]; cleared: number; violations: number };
  checks: { concluded: number; material: number; list: { id: string; code: string; title: string; material: boolean }[] };
  findings: { total: number; high: number; medium: number; low: number };
  actions: { created: number; due: number; closed: number; rate: number | null };
  risks: { created: number; high: number };
}
interface Data {
  kind: Kind; period: string; prevPeriod: string; from: string; to: string; now: Figures; before: Figures;
  highRisks: { id: string; title: string; score: number | null; measure: string; owner: string | null; reported: boolean }[];
  outstanding: { id: string; content: string; check: string; owner: string; dueOn: string; status: string; late: boolean }[];
  plan: { year: number; status: string | null; items: number; done: number };
  nextPlan: { year: number; status: string | null; items: number };
}

const TITLE: Record<Kind, string> = { MONTH: 'Báo cáo kiểm soát nội bộ tháng', QUARTER: 'Báo cáo rủi ro và tuân thủ quý', YEAR: 'Báo cáo kiểm soát nội bộ năm' };
const label = (kind: Kind, p: string) => (kind === 'MONTH' ? `Tháng ${p.slice(5)}/${p.slice(0, 4)}` : kind === 'QUARTER' ? `Quý ${p.slice(6)}/${p.slice(0, 4)}` : `Năm ${p}`);
function shift(kind: Kind, p: string, n: number): string {
  if (kind === 'YEAR') return String(Number(p) + n);
  if (kind === 'QUARTER') { const i = Number(p.slice(0, 4)) * 4 + Number(p.slice(6)) - 1 + n; return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`; }
  const i = Number(p.slice(0, 4)) * 12 + Number(p.slice(5)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
const RATE = 'Tỷ lệ đúng hạn';
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);

/** BC-M-06 (day 10), BC-Q-03 (day 15) and BC-Y-04 (15 January), each beside the period before. */
export function ControlReportScreen() {
  const [kind, setKind] = useState<Kind>('MONTH');
  const [period, setPeriod] = useState('');
  const { data } = useData<Data>(`/api/control/reports?kind=${kind}${period ? `&period=${period}` : ''}`);
  // The fourth element says whether a rise is good; it colours the «Thay đổi» column and is not exported.
  const rows = (d: Data) => [
    ['Cảnh báo tự động phát sinh', d.now.alerts.detected, d.before.alerts.detected, false],
    ...d.now.alerts.byRule.map((r) => [`· ${r.label}`, r.count, d.before.alerts.byRule.find((b) => b.rule === r.rule)?.count ?? 0, false]),
    ['Cảnh báo kết luận không vi phạm', d.now.alerts.cleared, d.before.alerts.cleared, true],
    ['Cảnh báo kết luận vi phạm', d.now.alerts.violations, d.before.alerts.violations, false],
    ['Cuộc kiểm tra đã kết luận', d.now.checks.concluded, d.before.checks.concluded, true],
    ['Vụ việc trọng yếu', d.now.checks.material, d.before.checks.material, false],
    ['Phát hiện', d.now.findings.total, d.before.findings.total, false],
    ['· mức cao', d.now.findings.high, d.before.findings.high, false],
    ['Kiến nghị mới', d.now.actions.created, d.before.actions.created, false],
    ['Kiến nghị đến hạn', d.now.actions.due, d.before.actions.due, false],
    ['Kiến nghị đóng đúng hạn', d.now.actions.closed, d.before.actions.closed, true],
    [RATE, pct(d.now.actions.rate), pct(d.before.actions.rate), true],
    ['Rủi ro mới nhận diện', d.now.risks.created, d.before.risks.created, false],
    ['· rủi ro cao', d.now.risks.high, d.before.risks.high, false],
  ] as [string, string | number, string | number, boolean][];
  const change = (d: Data, r: [string, string | number, string | number, boolean]) => {
    const [now, before] = r[0] === RATE ? [d.now.actions.rate, d.before.actions.rate] : [r[1], r[2]];
    return typeof now === 'number' && typeof before === 'number' ? <Delta now={now} before={before} upIsGood={r[3]} /> : null;
  };

  const exportXlsx = (d: Data) => downloadXlsx(TITLE[d.kind].replace(/\s+/g, '-'), ['Chỉ tiêu', label(d.kind, d.period), label(d.kind, d.prevPeriod)], [
    ...rows(d).map(([l, n, b]) => [l, n, b]),
    [],
    ['Rủi ro cao đang theo dõi', 'Điểm', 'Chủ rủi ro', 'Biện pháp', 'Đã báo cáo Tập đoàn'],
    ...d.highRisks.map((r) => [r.title, r.score, r.owner, r.measure, r.reported ? 'Có' : 'Chưa']),
    [],
    ['Kiến nghị tồn đọng', 'Cuộc kiểm tra', 'Chịu trách nhiệm', 'Hạn', 'Trạng thái'],
    ...d.outstanding.map((a) => [a.content, a.check, a.owner, formatDate(a.dueOn), a.late ? 'Quá hạn' : ACTION_STATUS[a.status]]),
  ]);

  return (
    <>
      <PageHeader title="Báo cáo kiểm soát nội bộ" actions={data && <div className="flex gap-2"><Button size="sm" onClick={() => exportXlsx(data)}><FileSpreadsheet />Xuất Excel</Button><Button size="sm" onClick={() => window.print()}><Printer />In</Button></div>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ value: 'MONTH', label: 'Tháng' }, { value: 'QUARTER', label: 'Quý' }, { value: 'YEAR', label: 'Năm' }]} value={kind} onChange={(k) => { setKind(k); setPeriod(''); }} />
        {data && (
          <div className="flex items-center gap-2">
            <Button size="sm" aria-label="Kỳ trước" onClick={() => setPeriod(shift(kind, data.period, -1))}><ChevronLeft /></Button>
            <span className="text-sm font-medium">{label(data.kind, data.period)} · {formatDate(data.from)} – {formatDate(data.to)}</span>
            <Button size="sm" aria-label="Kỳ sau" onClick={() => setPeriod(shift(kind, data.period, 1))}><ChevronRight /></Button>
            {!period && <span className="text-sm text-muted">kỳ đã kết thúc gần nhất</span>}
          </div>
        )}
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader title="So với kỳ trước" description={`${label(data.kind, data.period)} và ${label(data.kind, data.prevPeriod)}`} />
            <CardContent>
              <BarsChart
                data={[
                  { k: 'Cảnh báo phát sinh', now: data.now.alerts.detected, before: data.before.alerts.detected },
                  { k: 'Kiểm tra kết luận', now: data.now.checks.concluded, before: data.before.checks.concluded },
                  { k: 'Phát hiện', now: data.now.findings.total, before: data.before.findings.total },
                  { k: 'Kiến nghị mới', now: data.now.actions.created, before: data.before.actions.created },
                  { k: 'Kiến nghị đóng đúng hạn', now: data.now.actions.closed, before: data.before.actions.closed },
                  { k: 'Rủi ro mới', now: data.now.risks.created, before: data.before.risks.created },
                ]}
                x="k" horizontal height={280}
                series={[{ key: 'before', label: label(data.kind, data.prevPeriod) }, { key: 'now', label: label(data.kind, data.period) }]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Phát hiện theo mức độ" description={label(data.kind, data.period)} />
            <CardContent>
              <DonutChart data={[{ label: 'Cao', value: data.now.findings.high }, { label: 'Trung bình', value: data.now.findings.medium }, { label: 'Thấp', value: data.now.findings.low }]} total={{ value: String(data.now.findings.total), label: 'phát hiện' }} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={TITLE[data.kind]} />
            <CardContent>
              {/* short list: the fixed indicators of the report. */}
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={[
                { id: 'l', header: 'Chỉ tiêu', value: (r) => r[0] },
                { id: 'n', header: label(data.kind, data.period), kind: 'number', value: (r) => r[1] },
                { id: 'b', header: label(data.kind, data.prevPeriod), kind: 'number', value: (r) => r[2] },
                { id: 'c', header: 'Thay đổi', cell: (r) => change(data, r) },
              ]} rows={rows(data)} rowKey={(r) => r[0]} />
            </CardContent>
          </Card>
          <div className="grid content-start gap-4">
            <Card>
              <CardHeader title="Kế hoạch kiểm soát" />
              <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
                <div><div className="text-xs text-muted">Năm {data.plan.year}</div>{data.plan.status ? `${PLAN_STATUS[data.plan.status]} · ${data.plan.done}/${data.plan.items} nội dung đã kết luận` : 'Chưa lập'}</div>
                {data.kind !== 'MONTH' && <div><div className="text-xs text-muted">Năm {data.nextPlan.year}</div>{data.nextPlan.status ? `${PLAN_STATUS[data.nextPlan.status]} · ${data.nextPlan.items} nội dung` : 'Chưa lập'}</div>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Cuộc kiểm tra đã kết luận" />
              <CardContent>
                {/* short list: the checks concluded in one period. */}
                <DataTable
                  // no export: the screen has its own Excel button
                  noExport
                  columns={[
                  { id: 'c', header: 'Mã', kind: 'code', value: (c) => c.code },
                  { id: 't', header: 'Cuộc kiểm tra', value: (c) => c.title },
                  { id: 'm', header: 'Trọng yếu', value: (c) => (c.material ? 'Có' : null) },
                ]} rows={data.now.checks.list} rowKey={(c) => c.id} emptyText="Không có" />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader title="Rủi ro cao đang theo dõi" />
            <CardContent>
              {/* short list: open high risks. */}
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={[
                { id: 't', header: 'Rủi ro', value: (r) => r.title },
                { id: 's', header: 'Điểm', kind: 'number', value: (r) => r.score },
                { id: 'o', header: 'Chủ rủi ro', value: (r) => r.owner },
                { id: 'm', header: 'Biện pháp', cell: (r) => (r.measure ? r.measure : <span className="text-danger">Chưa có biện pháp</span>) },
              ]} rows={data.highRisks} rowKey={(r) => r.id} emptyText="Không có" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Kiến nghị tồn đọng" />
            <CardContent>
              {/* short list: capped at 100 by the API. */}
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                columns={[
                { id: 'c', header: 'Kiến nghị', cell: (a) => <div><div>{a.content}</div><div className="text-xs text-muted">{a.check} · {a.owner}</div></div> },
                { id: 'd', header: 'Hạn', kind: 'date', cell: (a) => <span className={a.late ? 'text-danger' : ''}>{formatDate(a.dueOn)}</span> },
                { id: 's', header: 'Trạng thái', value: (a) => (a.late ? 'Quá hạn' : ACTION_STATUS[a.status]) },
              ]} rows={data.outstanding} rowKey={(a) => a.id} emptyText="Không có" />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
