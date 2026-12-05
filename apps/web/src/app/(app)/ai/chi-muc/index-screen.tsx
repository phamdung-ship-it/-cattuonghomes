'use client';

import { api, Badge, Button, DataTable, formatDateTime, PageHeader, RecordSheet, RowAction, Sheet, Tabs, toast, useData, useList, type Column, type Page, type Tone } from '@home/ui';
import { Eye, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Source { id: string; ref: string; kind: string; title: string; projectCode: string | null; href: string; validFrom: string | null; validTo: string | null; security: string; status: string; reason: string; chunkCount: number; indexedAt: string | null }
interface Run { id: string; code: string; trigger: string; requestedBy: string | null; added: number; removed: number; deferred: number; errors: number; sources: number; chunks: number; version: number; startedAt: string; finishedAt: string | null }

const KIND: Record<string, string> = { PROJECT_DOC: 'Văn bản dự án', LAW: 'Văn bản pháp luật', HANDBOOK: 'Sổ tay tiêu chuẩn', CATALOG: 'Danh mục dùng chung' };
const SECURITY: Record<string, string> = { PUBLIC: 'Công khai', INTERNAL: 'Nội bộ', RESTRICTED: 'Hạn chế' };
const STATUS: Record<string, { label: string; tone: Tone }> = {
  LOADED: { label: 'Đã nạp', tone: 'success' }, PENDING: { label: 'Chờ nạp', tone: 'neutral' }, EXPIRED: { label: 'Đã đánh dấu hết hiệu lực', tone: 'warning' }, REMOVED: { label: 'Đã gỡ', tone: 'neutral' },
  DEFERRED: { label: 'Hoãn', tone: 'warning' }, INELIGIBLE: { label: 'Không đủ điều kiện', tone: 'neutral' }, ERROR: { label: 'Lỗi nạp', tone: 'danger' },
};

/** SCR-AI-03 «Chỉ mục tri thức»: the sources the assistant may quote, their chunks and the index runs. */
export function IndexScreen() {
  const [tab, setTab] = useState<'sources' | 'runs'>('sources');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  async function rerun() {
    setBusy(true);
    try {
      const r = await api<Run>('/api/ai-admin/index-runs', { method: 'POST' });
      toast.success(`Đã nạp ${r.code}: ${r.added} mới, ${r.removed} gỡ`);
      setVersion((v) => v + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title="Chỉ mục tri thức" actions={<Button variant="primary" size="sm" disabled={busy} onClick={rerun}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}Chạy lại toàn bộ</Button>} />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'sources', label: 'Nguồn' }, { value: 'runs', label: 'Lần nạp' }]} />
      {tab === 'sources' ? <Sources key={version} /> : <Runs key={version} />}
    </>
  );
}

function Sources() {
  const project = useProject();
  const list = useList<Source, Page<Source> & { counts: Record<string, number>; needsRegression: boolean }>('/api/ai-admin/sources', { id: 'title', dir: 'asc' });
  const [open, setOpen] = useState<string | null>(null);
  const columns: Column<Source>[] = [
    { id: 'title', header: 'Tiêu đề', sortable: true, cell: (s) => <span className="flex flex-col"><span className="font-medium">{s.title}</span>{s.projectCode && <span className="text-xs text-muted">Dự án {s.projectCode}</span>}</span> },
    { id: 'kind', header: 'Loại nguồn', value: (s) => KIND[s.kind] ?? s.kind },
    { id: 'valid', header: 'Hiệu lực', value: (s) => (s.validFrom || s.validTo ? `${vnDate(s.validFrom)}${s.validTo ? ` – ${vnDate(s.validTo)}` : ''}` : null) },
    { id: 'security', header: 'Mức bảo mật', value: (s) => SECURITY[s.security] ?? s.security },
    { id: 'status', header: 'Trạng thái chỉ mục', kind: 'status', cell: (s) => <Badge tone={STATUS[s.status]?.tone ?? 'neutral'}>{STATUS[s.status]?.label ?? s.status}</Badge> },
    { id: 'reason', header: 'Lý do', value: (s) => s.reason || null },
    { id: 'chunkCount', header: 'Số đoạn', kind: 'number', sortable: true, value: (s) => s.chunkCount },
    { id: 'indexedAt', header: 'Lần nạp gần nhất', kind: 'datetime', sortable: true, value: (s) => s.indexedAt },
    { id: 'act', header: '', kind: 'actions', cell: (s) => <span onClick={(e) => e.stopPropagation()}><RowAction label="Xem các đoạn" icon={<Eye />} onClick={() => setOpen(s.id)} /></span> },
  ];
  const c = list.data?.counts ?? {};
  return (
    <>
      {list.data?.needsRegression && <p className="mb-3"><Link href="/ai/bo-cau-hoi?tab=lan" className="text-warning hover:underline"><Badge tone="warning">Cần chạy lại bộ câu hỏi chuẩn</Badge></Link></p>}
      <DataTable columns={columns} rows={list.rows} rowKey={(s) => s.id} loading={list.loading} onRowClick={(s) => setOpen(s.id)}
        search={{ ...list.search, placeholder: 'Tìm tiêu đề nguồn…' }}
        filters={[
          { id: 'kind', label: 'Loại nguồn', options: Object.entries(KIND).map(([value, label]) => ({ value, label })), ...list.filter('kind') },
          { id: 'status', label: 'Trạng thái chỉ mục', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: `${s.label}${c[value] ? ` (${c[value]})` : ''}` })), ...list.filter('status') },
          { id: 'security', label: 'Mức bảo mật', options: Object.entries(SECURITY).map(([value, label]) => ({ value, label })), ...list.filter('security') },
          { id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa nạp nguồn nào · bấm «Chạy lại toàn bộ»" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <SourceSheet id={open} onDone={() => setOpen(null)} />}</Sheet>
    </>
  );
}

function SourceSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: s, reload } = useData<Source & { chunks: { id: string; code: string; position: number; text: string; active: boolean }[] }>(`/api/ai-admin/sources/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  async function toggle(chunk: { id: string; active: boolean }) {
    setBusy(chunk.id);
    try {
      await api(`/api/ai-admin/chunks/${chunk.id}`, { method: 'PATCH', body: { active: !chunk.active } });
      toast.success(chunk.active ? 'Đã đánh dấu đoạn lỗi' : 'Đã dùng lại đoạn');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <RecordSheet title={s?.title ?? 'Nguồn'} description={s ? `${KIND[s.kind] ?? s.kind} · ${STATUS[s.status]?.label ?? s.status}` : undefined} size="lg" readOnly onDone={onDone}
      actions={s?.href ? <Link href={s.href} className="text-sm text-primary hover:underline">Mở bản ghi gốc</Link> : undefined}>
      {!s ? <Loader2 className="size-4 animate-spin" /> : s.chunks.length === 0 ? <p className="text-sm text-muted">Nguồn chưa có đoạn nào</p> : (
        <ul className="flex flex-col gap-2">
          {s.chunks.map((c) => (
            <li key={c.id} className="rounded-md border border-border p-3 text-sm">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted">{c.code} · vị trí {c.position + 1}</span>
                <span className="flex items-center gap-2">
                  <Badge tone={c.active ? 'success' : 'neutral'}>{c.active ? 'Đang dùng' : 'Tạm loại'}</Badge>
                  <Button size="sm" disabled={busy === c.id} onClick={() => toggle(c)}>{busy === c.id && <Loader2 className="animate-spin" />}{c.active ? 'Đánh dấu đoạn lỗi' : 'Dùng lại'}</Button>
                </span>
              </div>
              <p className="whitespace-pre-line">{c.text}</p>
            </li>
          ))}
        </ul>
      )}
    </RecordSheet>
  );
}

function Runs() {
  const list = useList<Run>('/api/ai-admin/index-runs', { id: 'version', dir: 'desc' });
  const columns: Column<Run>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'trigger', header: 'Kích hoạt', value: (r) => (r.trigger === 'AUTO' ? 'Tự động' : 'Yêu cầu') },
    { id: 'requestedBy', header: 'Người yêu cầu', value: (r) => r.requestedBy },
    { id: 'added', header: 'Nạp mới', kind: 'number', value: (r) => r.added },
    { id: 'removed', header: 'Gỡ', kind: 'number', value: (r) => r.removed },
    { id: 'deferred', header: 'Hoãn', kind: 'number', value: (r) => r.deferred },
    { id: 'errors', header: 'Lỗi', kind: 'number', value: (r) => r.errors },
    { id: 'sources', header: 'Nguồn đã nạp', kind: 'number', value: (r) => r.sources },
    { id: 'chunks', header: 'Đoạn đang dùng', kind: 'number', value: (r) => r.chunks },
    { id: 'version', header: 'Phiên bản chỉ mục', kind: 'number', sortable: true, value: (r) => r.version },
    { id: 'startedAt', header: 'Bắt đầu – kết thúc', sortable: true, value: (r) => `${formatDateTime(r.startedAt)}${r.finishedAt ? ` – ${formatDateTime(r.finishedAt).slice(-5)}` : ' · đang chạy'}` },
  ];
  return (
    // read only: an index run is a log line.
    // no search: runs are read by date and trigger.
    <DataTable columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading}
      filters={[{ id: 'trigger', label: 'Kích hoạt', options: [{ value: 'AUTO', label: 'Tự động' }, { value: 'REQUEST', label: 'Yêu cầu' }], ...list.filter('trigger') }]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có lần nạp nào" />
  );
}
