'use client';

import { api, Badge, Button, confirm, DataTable, downloadXlsx, PageHeader, Select, Skeleton, StatCard, toast, type Column, type Tone } from '@home/ui';
import { Award, BadgeCheck, Download, HardHat, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fiscalQuarterOf, fiscalYearOf } from '@/lib/workplan';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Figures { slipDays: number; ncrs: number; severe: number; lateFixes: number; safety: number }
interface Row {
  contractor: string; lots: string[]; figures: Figures; points: { schedule: number; quality: number; fixing: number; safety: number }; score: number; grade: string;
  confirmed: { score: number; grade: string; at: string } | null;
}
const GRADE: Record<string, Tone> = { Tốt: 'success', Khá: 'info', 'Trung bình': 'warning', Kém: 'danger' };

function periods(): { value: string; label: string }[] {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  let y = fiscalYearOf(today), q = fiscalQuarterOf(today);
  const out = [];
  for (let i = 0; i < 6; i++) {
    const from = 4 + (q - 1) * 3, year = from > 12 ? y + 1 : y, m = ((from - 1) % 12) + 1;
    out.push({ value: `${y}-Q${q}`, label: `Quý ${q}: tháng ${m}–${m + 2}/${year}` });
    if (--q === 0) { q = 4; y--; }
  }
  return out;
}

/** HD-07: each construction contractor's quarter, scored from the record. */
export function RatingsScreen({ canConfirm }: { canConfirm: boolean }) {
  const project = useProject();
  const options = useMemo(periods, []);
  const [period, setPeriod] = useState(options[0]!.value);
  const [rows, setRows] = useState<Row[]>();
  const load = useCallback(() => {
    if (project.code) api<{ rows: Row[] }>(`/api/contractor-ratings?project=${project.code}&period=${period}`).then((r) => setRows(r.rows), (e: Error) => toast.error(e.message));
  }, [project.code, period]);
  useEffect(load, [load]);

  async function confirmRow(r: Row) {
    if (!(await confirm(`Xác nhận ${r.score} điểm, xếp loại ${r.grade} cho ${r.contractor}?`))) return;
    await api('/api/contractor-ratings/confirm', { method: 'POST', body: { projectCode: project.code, period, contractor: r.contractor } }).then(() => { toast.success('Đã xác nhận'); load(); }, (e: Error) => toast.error(e.message));
  }
  const score = (r: Row) => r.confirmed?.score ?? r.score;
  const grade = (r: Row) => r.confirmed?.grade ?? r.grade;
  const columns: Column<Row>[] = [
    { id: 'c', header: 'Nhà thầu', value: (r) => r.contractor },
    { id: 'lots', header: 'Gói', filter: true, kind: 'code', value: (r) => r.lots.join(', ') },
    { id: 'slip', header: 'Trễ tiến độ', kind: 'number', cell: (r) => (r.figures.slipDays ? <Link href={`/tien-do-goi?project=${project.code}`} className="text-link">{r.figures.slipDays} ngày</Link> : '—') },
    { id: 'ncr', header: 'Phiếu không phù hợp', kind: 'number', cell: (r) => (r.figures.ncrs ? <Link href={`/nghiem-thu?project=${project.code}`} className="text-link">{r.figures.ncrs}{r.figures.severe ? ` (${r.figures.severe} nặng)` : ''}</Link> : '—') },
    { id: 'fix', header: 'Phiếu khắc phục quá hạn', kind: 'number', value: (r) => (r.figures.lateFixes || '—') },
    { id: 'safe', header: 'Sự cố an toàn', kind: 'number', value: (r) => (r.figures.safety || '—') },
    { id: 'score', header: 'Điểm', kind: 'number', cell: (r) => <span className="flex flex-col items-end"><b>{score(r)}</b><span className="whitespace-nowrap text-xs text-muted">Tiến độ {r.points.schedule} · Chất lượng {r.points.quality} · Khắc phục {r.points.fixing} · An toàn {r.points.safety}</span></span> },
    { id: 'grade', header: 'Xếp loại', filter: true, kind: 'status', cell: (r) => <Badge tone={GRADE[grade(r)] ?? 'neutral'}>{grade(r)}</Badge> },
    { id: 'ok', header: '', kind: 'actions', cell: (r) => (r.confirmed ? <span className="text-sm text-muted">Đã xác nhận</span> : canConfirm ? <Button size="sm" onClick={() => confirmRow(r)}><BadgeCheck />Xác nhận</Button> : null) },
  ];
  return (
    <>
      <PageHeader title="Đánh giá nhà thầu" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<div className="w-full sm:w-80"><Select value={period} options={options} onChange={setPeriod} /></div>} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Nhà thầu thi công" value={String(rows.length)} icon={HardHat} tone="info" />
            <StatCard label="Điểm trung bình" value={rows.length ? String(Math.round(rows.reduce((s, r) => s + score(r), 0) / rows.length)) : '—'} icon={Award} tone="neutral" />
            <StatCard label="Xếp loại kém" value={String(rows.filter((r) => grade(r) === 'Kém').length)} icon={TriangleAlert} tone={rows.some((r) => grade(r) === 'Kém') ? 'danger' : 'neutral'} />
            <StatCard label="Đã xác nhận" value={`${rows.filter((r) => r.confirmed).length}/${rows.length}`} icon={BadgeCheck} tone="success" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={rows} paging="local"
            rowKey={(r) => r.contractor}
            actions={<Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx(`Danh-gia-nha-thau-${period}`, ['Nhà thầu', 'Gói', 'Trễ tiến độ (ngày)', 'Phiếu không phù hợp', 'Trong đó nặng', 'Phiếu khắc phục quá hạn', 'Sự cố an toàn', 'Điểm tiến độ', 'Điểm chất lượng', 'Điểm khắc phục', 'Điểm an toàn', 'Tổng điểm', 'Xếp loại', 'Đã xác nhận'], rows.map((r) => [r.contractor, r.lots.join(', '), r.figures.slipDays, r.figures.ncrs, r.figures.severe, r.figures.lateFixes, r.figures.safety, r.points.schedule, r.points.quality, r.points.fixing, r.points.safety, score(r), grade(r), r.confirmed ? 'Có' : null]))}><Download />Xuất Excel</Button>}
            emptyText="Dự án chưa có hợp đồng thi công đã ký"
          />
        </>
      )}
    </>
  );
}
