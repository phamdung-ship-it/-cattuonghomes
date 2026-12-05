'use client';

import { api, Badge, Button, DataTable, DatePicker, DialogContent, Dialog, Field, fold, Input, PageHeader, RowAction, Select, Skeleton, Tabs, Textarea, toast, useData, type Tone } from '@home/ui';
import { BookOpen, CalendarRange, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CsvButton, numbered } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';
import { Summary, type Period } from '../ky-tuan-thu/periods-screen';
import { monthRange } from '../phap-che/executive-screen';

interface Row { id: string; code: string; version: number; current: boolean; kind: string; kindLabel: string; title: string; periodFrom: string; periodTo: string; status: string; statusLabel: string; publishedAt: string | null; createdBy: string; approvedBy: string }
interface List { canWrite: boolean; kinds: Record<string, string>; statuses: Record<string, string>; sections: [string, string][]; figureRows: [string, string][]; items: Row[] }
export interface Split { da: number; cho: number }
export type Figures = Record<string, Split & { rate?: number | null; failed?: number }>;
export const REPORT_TONE: Record<string, Tone> = { DRAFT: 'neutral', PENDING: 'warning', APPROVED: 'success', RETURNED: 'danger' };

/** SCR-P06-03 «Báo cáo điều hành»: the reports to the leadership, and the compliance summary of the periods. */
export function ReportsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState('reports');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const { data } = useData<List>('/api/legal/executive/reports');
  const { data: periods } = useData<{ items: Period[] }>(tab === 'compliance' ? '/api/legal/periods' : null);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => !q || fold(`${r.code} ${r.title}`).includes(fold(q))), [data, q]);
  if (!data) return <><PageHeader title="Báo cáo điều hành" /><Skeleton className="h-96" /></>;
  const open = (r: Row) => router.push(`/bao-cao-phap-che/${r.id}`);
  const columns = numbered<Row>(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => (r.version > 1 ? `${r.code} (bản ${r.version})` : r.code), cell: (r) => <span className={r.current ? '' : 'text-faint line-through'}>{r.version > 1 ? `${r.code} (bản ${r.version})` : r.code}</span> },
    { id: 'title', header: 'Báo cáo', value: (r) => r.title },
    { id: 'kind', header: 'Loại', value: (r) => r.kindLabel, filter: true },
    { id: 'period', header: 'Kỳ', value: (r) => `${vnDate(r.periodFrom)} – ${vnDate(r.periodTo)}` },
    { id: 'status', header: 'Duyệt', kind: 'status', value: (r) => r.statusLabel, cell: (r) => <Badge tone={REPORT_TONE[r.status]}>{r.statusLabel}</Badge> },
    { id: 'pub', header: 'Phát hành', kind: 'date', value: (r) => r.publishedAt },
    { id: 'by', header: 'Người lập', value: (r) => r.createdBy },
    { id: 'ap', header: 'Người duyệt', value: (r) => r.approvedBy },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Mở" icon={<BookOpen />} onClick={() => open(r)} /></span> },
  ]);
  return (
    <>
      <PageHeader title="Báo cáo điều hành" actions={<Button size="sm" onClick={() => router.push('/bao-cao-phap-che/tuan-thang')}><CalendarRange />Báo cáo tuần, tháng</Button>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'reports', label: 'Báo cáo điều hành', count: data.items.length }, { value: 'compliance', label: 'Tuân thủ' }]} />
      {tab === 'compliance' ? (periods ? <Summary items={periods.items} onOpen={(p) => router.push(`/ky-tuan-thu?id=${p.id}`)} /> : <Skeleton className="h-64" />) : (
        <DataTable
          search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tên báo cáo…' }}
          actions={<div className="flex gap-2">{data.canWrite && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập báo cáo</Button>}<CsvButton name="bao-cao-dieu-hanh" columns={columns} rows={rows} /></div>}
          rows={rows}
          rowKey={(r) => r.id}
          paging="local"
          onRowClick={open}
          emptyText="Chưa có báo cáo"
          columns={columns}
        />
      )}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <ReportForm list={data} onDone={(id) => { setAdding(false); router.push(`/bao-cao-phap-che/${id}`); }} />}</Dialog>
    </>
  );
}

export interface ReportInput { id?: string; kind: string; title: string; periodFrom: string; periodTo: string; summary: string; content: Record<string, string>; approved?: boolean }

/** Lập / sửa báo cáo: four sections typed by hand; the period's figures are read live and frozen when saved. */
export function ReportForm({ list, initial, onDone }: { list: Pick<List, 'kinds' | 'sections' | 'figureRows'>; initial?: ReportInput; onDone: (id: string) => void }) {
  const [a, b] = monthRange(1);
  const [f, setF] = useState<ReportInput>(initial ?? { kind: 'PERIODIC', title: '', periodFrom: a, periodTo: b, summary: '', content: Object.fromEntries(list.sections.map(([k]) => [k, ''])) });
  const [busy, setBusy] = useState(false);
  const ok = f.periodFrom && f.periodTo && f.periodTo >= f.periodFrom;
  const { data: figures } = useData<Figures>(ok ? `/api/legal/executive/figures?from=${f.periodFrom}&to=${f.periodTo}` : null);
  const save = async () => {
    setBusy(true);
    try {
      const body = { kind: f.kind, title: f.title, periodFrom: f.periodFrom, periodTo: f.periodTo, summary: f.summary, content: f.content };
      const r = f.id ? await api<{ id: string; newVersion: boolean }>(`/api/legal/executive/reports/${f.id}`, { method: 'PUT', body }) : await api<{ id: string }>('/api/legal/executive/reports', { method: 'POST', body });
      toast.success('newVersion' in r && r.newVersion ? 'Đã lập phiên bản mới, gửi duyệt lại.' : 'Đã lưu báo cáo.');
      onDone(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <DialogContent title={f.id ? 'Sửa báo cáo điều hành' : 'Lập báo cáo điều hành'} description={`Nội dung nhập tay. Số liệu kỳ được chụp lại lúc lưu (tách đã xác minh, chờ xác minh) để so với kỳ trước.${f.approved ? ' Báo cáo đã duyệt: lưu sẽ lập phiên bản mới.' : ''}`} size="xl"
      footer={<Button variant="primary" disabled={busy || f.title.trim().length < 3 || !ok} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Loại" htmlFor="rp-k">{f.id ? <Input id="rp-k" value={list.kinds[f.kind] ?? f.kind} readOnly /> : <Select id="rp-k" value={f.kind} options={Object.entries(list.kinds).map(([value, label]) => ({ value, label }))} onChange={(v) => setF({ ...f, kind: v })} />}</Field>
        <Field label="Từ ngày" htmlFor="rp-f"><DatePicker id="rp-f" value={f.periodFrom} onChange={(v) => setF({ ...f, periodFrom: v })} /></Field>
        <Field label="Đến ngày" htmlFor="rp-t"><DatePicker id="rp-t" value={f.periodTo} onChange={(v) => setF({ ...f, periodTo: v })} /></Field>
        <div className="flex items-end gap-1">{[0, 1].map((n) => <Button key={n} size="sm" onClick={() => { const [x, y] = monthRange(n); setF({ ...f, periodFrom: x, periodTo: y }); }}>{n ? 'Tháng trước' : 'Tháng này'}</Button>)}</div>
        <div className="sm:col-span-4"><Field label="Tên báo cáo" htmlFor="rp-n"><Input id="rp-n" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        <div className="sm:col-span-4"><Field label="Tóm tắt cho lãnh đạo" htmlFor="rp-s"><Textarea id="rp-s" rows={2} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field></div>
        {list.sections.map(([k, label]) => (
          <div key={k} className="sm:col-span-2"><Field label={label} htmlFor={`rp-${k}`}><Textarea id={`rp-${k}`} rows={4} value={f.content[k] ?? ''} onChange={(e) => setF({ ...f, content: { ...f.content, [k]: e.target.value } })} /></Field></div>
        ))}
      </div>
      {figures && <div className="mt-3"><FigureTable rows={list.figureRows} now={figures} /></div>}
    </DialogContent>
  );
}

/** Always two columns, verified and waiting; with the previous period beside it when there is one. */
export function FigureTable({ rows, now, before }: { rows: [string, string][]; now: Figures; before?: Figures | null }) {
  return (
    <>
      {/* short list: the six figures of a period */}
      <DataTable
        rows={rows.map(([k, label]) => ({ k, label, h: now[k], t: before?.[k] }))}
        rowKey={(r) => r.k}
        emptyText="Chưa có số liệu"
        columns={[
          { id: 'l', header: 'Chỉ số', cell: (r) => <>{r.label}{r.k === 'compliance' && r.h?.rate != null ? <span className="ml-1 text-xs text-muted">(tỷ lệ {r.h.rate}%)</span> : null}</> },
          { id: 'd', header: 'Đã xác minh', kind: 'number', value: (r) => r.h?.da ?? null },
          { id: 'c', header: 'Chờ xác minh', kind: 'number', cell: (r) => <span className="text-warning">{r.h?.cho ?? '—'}</span> },
          ...(before ? [
            { id: 'p', header: 'Kỳ trước (đã / chờ)', value: (r: { t?: Split }) => (r.t ? `${r.t.da} / ${r.t.cho}` : '—') },
            { id: 'x', header: 'Chênh (đã xác minh)', kind: 'number' as const, value: (r: { h?: Split; t?: Split }) => (r.h && r.t ? r.h.da - r.t.da : null) },
          ] : []),
        ]}
      />
    </>
  );
}
