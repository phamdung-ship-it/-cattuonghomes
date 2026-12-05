'use client';

import { api, Badge, Button, Card, DataTable, Dialog, DialogContent, fold, PageHeader, RowAction, Select, toast, useData, type Column } from '@home/ui';
import { Box, FileSearch, Plus, Table2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { busy, READ_STATUS, usePoll } from '@/lib/bim';
import { DISCIPLINE } from '@/lib/design-track';
import { useProject } from '@/lib/schedule';

interface Read { id: string; code: string; status: string; stage: string; percent: number; elements: number | null; storeys: number | null; types: number | null; finishedAt: string | null; seconds: number | null; errorMessage: string | null }
interface Model { id: string; code: string; name: string; disciplines: string[]; active: boolean; fileId: string | null; fileName: string; rev: { id: string; label: string; dossier: { id: string; name: string } | null } | null; reads: Read[] }
interface List { items: Model[]; unread: number; canCreate: boolean; reader: boolean }
interface Eligible { fileId: string; name: string; size: number; revLabel: string; dossierName: string; discipline: string | null; modelId: string | null }
interface Takeoff { id: string; code: string; name: string; status: string; rev: string; sheets: number; readFinishedAt: string | null }
const TAKEOFF_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = { READING: { label: 'Đang đọc', tone: 'warning' }, WAITING: { label: 'Chờ xác nhận', tone: 'warning' }, CALCULATED: { label: 'Đã tính', tone: 'success' }, FAILED: { label: 'Lỗi', tone: 'danger' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' } };

/** SCR-T2-13 «Bóc tách khối lượng»: IFC takeoff runs and the DWG takeoffs estimated from 2D. */
export function ModelsScreen() {
  const project = useProject();
  const router = useRouter();
  const { data, reload } = useData<List>(project.code ? `/api/projects/${project.code}/bim-models` : null);
  const { data: dwg } = useData<Takeoff[]>(project.code ? `/api/projects/${project.code}/dwg-takeoffs` : null);
  const [picking, setPicking] = useState(false);
  const all = (data?.items ?? []).flatMap((m) => m.reads.map((r) => ({ ...r, model: m })));
  const [q, setQ] = useState('');
  const [st, setSt] = useState<string[]>([]);
  const [act, setAct] = useState<string[]>([]);
  const runs = all.filter((r) => (!q.trim() || fold(`${r.code} ${r.model.name} ${r.model.fileName} ${r.model.rev?.dossier?.name ?? ''}`).includes(fold(q.trim())))
    && (!st.length || st.includes(r.status)) && (!act.length || act.includes(r.model.active ? 'yes' : 'no')));
  usePoll(all.some((r) => busy(r.status)), reload, 10_000);
  const columns: Column<(typeof runs)[number]>[] = [
    { id: 'code', header: 'Lần bóc', kind: 'code', value: (r) => r.code },
    { id: 'model', header: 'Bản vẽ nguồn', cell: (r) => <div className="min-w-0"><div className="truncate">{r.model.fileName || r.model.name}</div><div className="truncate text-xs text-muted">{r.model.disciplines.map((d) => DISCIPLINE[d] ?? d).join(', ')}</div></div> },
    { id: 'rev', header: 'Hồ sơ / Rev', value: (r) => (r.model.rev ? `${r.model.rev.dossier?.name ?? ''} · ${r.model.rev.label}` : null) },
    { id: 'at', header: 'Ngày bóc', kind: 'datetime', value: (r) => r.finishedAt },
    { id: 'elements', header: 'Số cấu kiện', kind: 'number', value: (r) => r.elements },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={READ_STATUS[r.status]?.tone ?? 'neutral'} title={r.errorMessage ?? undefined}>{READ_STATUS[r.status]?.label ?? r.status}{busy(r.status) ? ` · ${Math.round(r.percent)}%` : ''}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Xem khối lượng" icon={<Table2 />} onClick={() => router.push(`/thiet-ke/mo-hinh/${r.id}`)} /> },
  ];
  const dcols: Column<Takeoff>[] = [
    { id: 'code', header: 'Lần bóc', kind: 'code', value: (t) => t.code },
    { id: 'name', header: 'Bản vẽ', cell: (t) => <div className="flex min-w-0 items-center gap-2"><span className="truncate">{t.name}</span><Badge tone="warning">Ước tính 2D</Badge></div> },
    { id: 'rev', header: 'Hồ sơ / Rev', value: (t) => t.rev || null },
    { id: 'sheets', header: 'Số bản vẽ', kind: 'number', value: (t) => t.sheets },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: (t) => <Badge tone={TAKEOFF_STATUS[t.status]?.tone ?? 'neutral'}>{TAKEOFF_STATUS[t.status]?.label ?? t.status}</Badge> },
    { id: 'at', header: 'Ngày bóc', kind: 'datetime', value: (t) => t.readFinishedAt },
    { id: 'act', header: '', kind: 'actions', cell: (t) => <RowAction label="Xem khối lượng" icon={<Table2 />} onClick={() => router.push(`/thiet-ke/mo-hinh/dwg/${t.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title="Bóc tách khối lượng" description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={data?.canCreate && <Button variant="primary" onClick={() => setPicking(true)} disabled={!data.reader} title={data.reader ? undefined : 'Máy chủ đọc mô hình chưa chạy'}><Plus />Bóc khối lượng mới</Button>} />
      {!!data?.unread && <p className="mb-3 text-sm text-text-2"><FileSearch className="mr-1 inline size-4" />{data.unread} tệp IFC đã tải vào hồ sơ thiết kế chưa bóc.</p>}
      <DataTable columns={columns} rows={data ? runs : undefined} rowKey={(r) => r.id} loading={!data} paging="local" onRowClick={(r) => router.push(`/thiet-ke/mo-hinh/${r.id}`)} emptyText="Dự án chưa có lần bóc khối lượng nào"
        search={{ value: q, onChange: setQ, placeholder: 'Tìm tên, bản vẽ…' }}
        filters={[
          { id: 'status', label: 'Tình trạng đọc', options: [...new Set(all.map((r) => r.status))].map((v) => ({ value: v, label: READ_STATUS[v]?.label ?? v })), value: st, onChange: setSt },
          { id: 'active', label: 'Đang dùng', options: [{ value: 'yes', label: 'Đang dùng' }, { value: 'no', label: 'Đã thay' }], value: act, onChange: setAct },
        ]}
        actions={!!dwg?.length && <Button size="sm" onClick={() => document.getElementById('dwg')?.scrollIntoView({ behavior: 'smooth' })}>Bóc từ bản vẽ DWG (ước tính)</Button>} />
      {!!dwg?.length && (
        <Card id="dwg" className="mt-5 p-4">
          <h3 className="mb-3 font-semibold text-navy">Bóc từ bản vẽ DWG</h3>
          <p className="mb-3 text-sm text-warning">Khối lượng ước tính từ bản vẽ 2D — cần kiểm</p>
          {/* short list: a project has a handful of DWG takeoffs */}
          <DataTable columns={dcols} rows={dwg} rowKey={(t) => t.id} onRowClick={(t) => router.push(`/thiet-ke/mo-hinh/dwg/${t.id}`)} emptyText="Chưa có lần bóc DWG" />
        </Card>
      )}
      <Dialog open={picking} onOpenChange={setPicking}>{picking && project.code && <PickFile project={project.code} onDone={(readId) => { setPicking(false); reload(); router.push(`/thiet-ke/mo-hinh/${readId}`); }} />}</Dialog>
    </>
  );
}

/** «Bóc khối lượng mới»: an IFC already uploaded to a dossier Rev; there is no direct upload here. */
function PickFile({ project, onDone }: { project: string; onDone: (readId: string) => void }) {
  const { data } = useData<Eligible[]>(`/api/projects/${project}/bim-eligible-files`);
  const [fileId, setFileId] = useState('');
  const [saving, setSaving] = useState(false);
  const start = async () => {
    setSaving(true);
    try { const r = await api<{ readId: string }>(`/api/projects/${project}/bim-models`, { method: 'POST', body: { fileId } }); toast.success('Đã xếp lần bóc vào hàng chờ'); onDone(r.readId); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <DialogContent title="Bóc khối lượng mới" footer={<Button variant="primary" loading={saving} disabled={!fileId} onClick={start}><Box />Bóc khối lượng</Button>}>
      {data && !data.length ? <p className="text-sm text-muted">Chưa có tệp IFC nào trong hồ sơ thiết kế. Tải tệp IFC vào một Rev của hồ sơ trước.</p> : (
        <Select value={fileId} onChange={setFileId} placeholder="Chọn tệp IFC" options={(data ?? []).map((f) => ({ value: f.fileId, label: `${f.name} · ${f.dossierName} · ${f.revLabel}${f.modelId ? ' (đọc lại)' : ''}` }))} />
      )}
    </DialogContent>
  );
}
