'use client';

import { api, Badge, Button, DataTable, downloadXlsx, Field, Input, PageHeader, RecordSheet, Sheet, StatCard, toast, type Column } from '@home/ui';
import { Download, GitCompare, History, Hourglass, Plus, ShieldCheck, Waypoints } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/people';
import { useProject, vnDate } from '@/lib/schedule';

interface Baseline {
  id: string;
  version: number;
  reason: string;
  createdAt: string;
  createdBy: string | null;
  lines: number;
  finish: string | null;
  milestones: { dated: number; empty: number; doneBefore: number };
}
interface Compare { a: number; b: number; rows: { id: string; name: string; a: string | null; b: string | null }[] }

const code = (b: Baseline) => `Concept dự án (Lần ${b.version})`;
const marks = (b: Baseline) => `${b.milestones.dated} / ${b.milestones.empty} / ${b.milestones.doneBefore}`;
const days = (a: string | null, b: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) : null);

/** As their «Concept dự án» (SCR-T1-05): the versions of the frozen plan, the one in force, and two compared milestone by milestone. */
export function ConceptScreen({ canBaseline }: { canBaseline: boolean }) {
  const project = useProject();
  const [rows, setRows] = useState<Baseline[]>();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [compare, setCompare] = useState<Compare | null>(null);
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState('');
  const load = () => project.code && api<Baseline[]>(`/api/schedule/${project.code}/baselines`).then(setRows, (e: Error) => toast.error(e.message));
  useEffect(() => { setRows(undefined); setCompare(null); setPicked(new Set()); void load(); }, [project.code]);

  const current = rows?.[0];
  const columns: Column<Baseline>[] = [
    { id: 'code', header: 'Số hiệu', kind: 'code', value: code },
    { id: 'kind', header: 'Loại', value: (b) => (b.version === 1 ? 'Lần 1 · Ban đầu' : `Lần ${b.version} · Điều chỉnh`) },
    { id: 'status', header: 'Trạng thái', kind: 'status', value: (b) => (b === current ? 'Bản hiệu lực' : 'Đã thay thế'), cell: (b) => <Badge tone={b === current ? 'success' : 'neutral'}>{b === current ? 'Bản hiệu lực' : 'Đã thay thế'}</Badge> },
    { id: 'wbs', header: 'Cơ cấu công việc căn cứ', kind: 'number', value: (b) => b.lines },
    { id: 'made', header: 'Ngày lập', kind: 'date', value: (b) => b.createdAt },
    { id: 'locked', header: 'Thời điểm khóa', kind: 'datetime', value: (b) => b.createdAt },
    { id: 'by', header: 'Người duyệt', value: (b) => b.createdBy },
    { id: 'reason', header: 'Lý do điều chỉnh', value: (b) => b.reason },
    { id: 'marks', header: 'Mốc có ngày / trống / HT trước', kind: 'code', value: marks },
  ];

  async function runCompare() {
    // Older first, as theirs: the left column is the version the right one changed.
    const [a, b] = rows!.filter((r) => picked.has(r.id)).sort((x, y) => x.version - y.version);
    setCompare(await api<Compare>(`/api/schedule/${project.code}/baselines/compare?a=${a!.id}&b=${b!.id}`));
  }

  return (
    <>
      <PageHeader
        title="Concept dự án"
        description={current ? `Concept dự án hiệu lực: ${code(current)} · khóa ${formatDateTime(current.createdAt)}${current.createdBy ? ` · ${current.createdBy} duyệt` : ''}` : 'Chưa khóa Concept dự án'}
        actions={<>
          <Button disabled={picked.size !== 2} onClick={() => runCompare().catch((e: Error) => toast.error(e.message))}><GitCompare />{picked.size === 2 ? 'So sánh 2 phiên bản đã chọn' : `So sánh (chọn 2 — đã chọn ${picked.size})`}</Button>
          <Button disabled={!rows?.length} onClick={() => downloadXlsx('concept-du-an', columns.map((c) => c.header), rows!.map((b) => [code(b), b.version === 1 ? 'Ban đầu' : 'Điều chỉnh', b === current ? 'Bản hiệu lực' : 'Đã thay thế', b.lines, vnDate(b.createdAt.slice(0, 10)), formatDateTime(b.createdAt), b.createdBy, b.reason, marks(b)]))}><Download />Xuất Excel</Button>
          {canBaseline && <Button variant="primary" onClick={() => { setReason(rows?.length ? '' : 'Kế hoạch tổng thể được duyệt'); setAdding(true); }}><Plus />Lập Concept dự án</Button>}
        </>}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Concept dự án hiệu lực" value={current ? `Lần ${current.version}` : '—'} hint={current ? `khóa ${formatDateTime(current.createdAt)}` : 'chưa khóa Concept dự án'} icon={ShieldCheck} tone="success" />
        <StatCard label="Mốc có ngày / để trống / HT trước" value={current ? marks(current) : '—'} hint="Theo Concept dự án đang áp dụng" icon={Waypoints} tone="info" />
        <StatCard label="Số lần điều chỉnh" value={String(Math.max((rows?.length ?? 0) - 1, 0))} hint="Số phiên bản đã duyệt − 1" icon={History} tone="violet" />
        <StatCard label="Phiên bản đang xử lý" value="Không có" hint="Bản chốt có hiệu lực ngay" icon={Hourglass} tone="neutral" />
      </div>
      {/* short list: a project is re-baselined a handful of times in its life. read only: a frozen version is never edited. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={rows}
        rowKey={(b) => b.id}
        loading={!rows}
        selection={{ selected: picked, onChange: (s) => setPicked(new Set([...s].slice(-2))) }}
        emptyText="Chưa có Concept dự án. Bấm «Lập Concept dự án» ở góc trên để đặt ngày kế hoạch cho các mốc."
      />
      {compare && (
        <div className="mt-5">
          <h2 className="mb-2 text-lg font-semibold text-navy">So sánh Concept dự án Lần {compare.a} và Lần {compare.b}</h2>
          {/* short list: one row per milestone of the project. read only: a comparison. */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={[
              { id: 'name', header: 'Mốc', value: (r) => r.name },
              { id: 'a', header: `Concept dự án Lần ${compare.a}`, kind: 'date', value: (r) => r.a },
              { id: 'b', header: `Concept dự án Lần ${compare.b}`, kind: 'date', value: (r) => r.b },
              { id: 'd', header: 'Chênh lệch (ngày)', kind: 'number', value: (r) => days(r.a, r.b) },
            ]}
            rows={compare.rows}
            rowKey={(r) => r.id}
            emptyText="Hai phiên bản không có mốc nào."
          />
        </div>
      )}
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && (
          <RecordSheet
            title={`Lập Concept dự án lần ${(current?.version ?? 0) + 1}`}
            description="Khóa kế hoạch đang lập làm mốc so sánh tiến độ từ nay."
            canSave={!!reason.trim()}
            onSave={() => api(`/api/schedule/${project.code}/baselines`, { method: 'POST', body: { reason } })}
            saved="Đã lập Concept dự án"
            onDone={() => { setAdding(false); void load(); }}
          >
            <Field label="Lý do điều chỉnh" htmlFor="reason"><Input id="reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Điều chỉnh do chậm giấy phép xây dựng" /></Field>
          </RecordSheet>
        )}
      </Sheet>
    </>
  );
}
