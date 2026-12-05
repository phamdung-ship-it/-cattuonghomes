'use client';

import { api, Badge, Button, buttonVariants, DataTable, Dialog, DialogContent, downloadXlsx, formatDateTime, PageHeader, RecordSheet, RowAction, Sheet, Tabs, toast, useData, useList, type Column, type Page, type Tone } from '@home/ui';
import { BadgeCheck, Download, Eye, FileDown, FileSpreadsheet, Loader2, Send, Upload } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';

interface Template { key: string; title: string; owner: string; when: string; file: string; canLoad: boolean; count: number | null }
interface Issue { row: number; message: string }
interface Result { rows: number; created: number; updated: number; unchanged: number; errors: Issue[]; warnings: Issue[]; loaded?: boolean }

const fileUrl = (t: Template, filled = false) => `/api/data-templates/${t.key}/file${filled ? '?filled=1' : ''}`;

/** The 19 templates of «Bộ mẫu nhập liệu»: hand a blank one out, load a filled one back, or download what the app holds to fix and reload. */
export function DataTemplatesScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get('tab') === 'lo' ? 'batches' : 'templates';
  const show = (v: string) => router.replace(`${pathname}${v === 'batches' ? '?tab=lo' : ''}`, { scroll: false });
  return (
    <>
      <PageHeader title="Nạp dữ liệu từ Excel" actions={<a href="/api/data-templates/all.zip" className={buttonVariants({ size: 'sm' })}><FileSpreadsheet />Tải cả bộ mẫu</a>} />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={show} tabs={[{ value: 'templates', label: 'Mẫu nhập' }, { value: 'batches', label: 'Lô nhập' }]} />
      {tab === 'templates' ? <Templates onBatch={() => show('batches')} /> : <Batches openId={params.get('id')} />}
    </>
  );
}

function Templates({ onBatch }: { onBatch: () => void }) {
  const { data, reload } = useData<Template[]>('/api/data-templates');
  const [loading, setLoading] = useState<Template | null>(null);
  const columns: Column<Template>[] = [
    { id: 'file', header: 'Mẫu', value: (t) => t.title, cell: (t) => <span className="font-medium">{t.title}</span> },
    { id: 'owner', header: 'Người giữ', value: (t) => t.owner },
    { id: 'when', header: 'Áp dụng', value: (t) => t.when },
    { id: 'count', header: 'Đang có', kind: 'number', value: (t) => t.count },
    {
      id: 'actions', header: '', kind: 'actions',
      cell: (t) => (
        <div className="flex gap-1">
          <RowAction label="Tải mẫu trống" icon={<FileDown />} onClick={() => (window.location.href = fileUrl(t))} />
          {t.canLoad && <RowAction label="Tải kèm dữ liệu đang có" icon={<Download />} onClick={() => (window.location.href = fileUrl(t, true))} />}
          {t.canLoad && <RowAction label="Nạp tệp" icon={<Upload />} onClick={() => setLoading(t)} />}
        </div>
      ),
    },
  ];
  return (
    <>
      {/* short list: the fixed set of import templates. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={data} rowKey={(t) => t.key} loading={!data} onRowClick={(t) => t.canLoad && setLoading(t)} />
      <Dialog open={!!loading} onOpenChange={(v) => !v && setLoading(null)}>
        {loading && <LoadDialog key={loading.key} template={loading} onDone={() => { setLoading(null); reload(); onBatch(); }} />}
      </Dialog>
    </>
  );
}

function LoadDialog({ template, onDone }: { template: Template; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<'check' | 'load' | null>(null);

  async function send(action: 'check' | 'load', chosen: File, skipErrors = false) {
    const form = new FormData();
    form.set('file', chosen);
    setBusy(action);
    try {
      // SCR-CM-17: a checked file becomes a batch; nothing is written until the batch is approved.
      if (action === 'load') {
        const b = await api<{ code: string }>(`/api/data-templates/${template.key}/batches${skipErrors ? '?skipErrors=1' : ''}`, { method: 'POST', body: form });
        toast.success(`Đã tạo lô ${b.code} và gửi duyệt`);
        return onDone();
      }
      const r = await api<Result>(`/api/data-templates/${template.key}/check`, { method: 'POST', body: form });
      setResult(r);
    } catch (e) {
      setResult(null);
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const writes = result ? result.created + result.updated : 0;
  const footer = (
    <>
      {result && result.errors.length > 0 && writes > 0 && (
        <Button disabled={!!busy} onClick={() => send('load', file!, true)}>{busy === 'load' && <Loader2 className="animate-spin" />}Tạo lô {writes} dòng đúng, bỏ qua dòng lỗi</Button>
      )}
      <Button variant="primary" disabled={!result || result.errors.length > 0 || writes === 0 || !!busy} onClick={() => send('load', file!)}>
        {busy === 'load' ? <Loader2 className="animate-spin" /> : <Send />}{result ? `Tạo lô ${writes} dòng, gửi duyệt` : 'Tạo lô'}
      </Button>
    </>
  );
  return (
    <DialogContent title={`Nạp «${template.key} ${template.title}»`} size="lg" footer={footer}>
      <label className="flex cursor-pointer items-center gap-3">
        <span className={buttonVariants({ size: 'sm' })}><FileSpreadsheet />Chọn tệp .xlsx</span>
        <span className="truncate text-base text-muted">{file?.name ?? 'Chưa chọn tệp'}</span>
        <input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; setFile(f); setResult(null); if (f) void send('check', f); }} />
      </label>
      {busy === 'check' && <p className="mt-4 flex items-center gap-2 text-base text-muted"><Loader2 className="size-4 animate-spin" />Đang kiểm tra tệp…</p>}
      {result && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge tone="info">{result.rows} dòng</Badge>
            <Badge tone="success">{result.created} mới</Badge>
            <Badge tone="neutral">{result.updated} cập nhật</Badge>
            {result.unchanged > 0 && <Badge tone="neutral">{result.unchanged} giữ nguyên</Badge>}
            {result.errors.length > 0 && <Badge tone="danger">{result.errors.length} dòng lỗi</Badge>}
            {result.warnings.length > 0 && <Badge tone="warning">{result.warnings.length} lưu ý</Badge>}
          </div>
          {result.errors.length > 0 && (
            <Issues
              title="Dòng lỗi, chưa nạp"
              tone="text-danger"
              issues={result.errors}
              action={<Button size="sm" onClick={() => downloadXlsx(`Loi-${template.key}`, ['Dòng', 'Lỗi'], result.errors.map((e) => [e.row, e.message]))}><FileDown />Tải danh sách lỗi</Button>}
            />
          )}
          {result.warnings.length > 0 && <Issues title="Lưu ý" tone="text-warning" issues={result.warnings} />}
        </div>
      )}
    </DialogContent>
  );
}

function Issues({ title, tone, issues, action }: { title: string; tone: string; issues: Issue[]; action?: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className={`text-base font-medium ${tone}`}>{title}</p>
        {action}
      </div>
      <ul className="max-h-64 overflow-y-auto rounded-md border border-border text-base">
        {issues.map((e, i) => <li key={`${e.row}-${i}`} className="border-b border-border px-3 py-1.5 last:border-b-0"><b>Dòng {e.row}:</b> {e.message}</li>)}
      </ul>
    </div>
  );
}

interface Batch {
  id: string; code: string; template: string; title: string; projectCode: string | null; fileName: string; rowsRead: number; rowsValid: number; rowsError: number; rowsExcluded: number;
  created: number; updated: number; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DRAFT'; requestId: string | null; writtenAt: string | null; createdAt: string; createdBy: string | null;
}
const BATCH_STATUS: Record<Batch['status'], { label: string; tone: Tone }> = { PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' }, DRAFT: { label: 'Nháp', tone: 'neutral' } };

/** SCR-CM-17 «Lô nhập»: each checked file, its counts and approval, and when it was written. */
function Batches({ openId }: { openId: string | null }) {
  const list = useList<Batch, Page<Batch> & { templates: { value: string; label: string }[] }>('/api/import-batches', { id: 'createdAt', dir: 'desc' });
  const [open, setOpen] = useState<string | null>(openId);
  const columns: Column<Batch>[] = [
    { id: 'code', header: 'Mã lô', kind: 'code', sortable: true, value: (b) => b.code },
    { id: 'title', header: 'Loại lô · mẫu', cell: (b) => <span className="flex flex-col"><span>{b.title}</span><span className="text-xs text-muted">{b.template}{b.fileName ? ` · ${b.fileName}` : ''}</span></span> },
    { id: 'counts', header: 'Đọc / hợp lệ / lỗi / bị loại', cell: (b) => <span className="tabular-nums">{b.rowsRead} / {b.rowsValid} / {b.rowsError} / {b.rowsExcluded}</span> },
    { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (b) => <Badge tone={BATCH_STATUS[b.status].tone}>{BATCH_STATUS[b.status].label}</Badge> },
    { id: 'createdBy', header: 'Người lập', value: (b) => b.createdBy },
    { id: 'createdAt', header: 'Ngày', kind: 'datetime', sortable: true, value: (b) => b.createdAt },
    { id: 'writtenAt', header: 'Thời điểm ghi dữ liệu', kind: 'datetime', sortable: true, value: (b) => b.writtenAt },
    { id: 'act', header: '', kind: 'actions', cell: (b) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Xem lô" icon={<Eye />} onClick={() => setOpen(b.id)} />
        {b.requestId && <RowAction label="Mở hồ sơ duyệt" icon={<BadgeCheck />} onClick={() => { window.location.href = `/phe-duyet/${b.requestId}`; }} />}
      </span>
    ) },
  ];
  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(b) => b.id} loading={list.loading} onRowClick={(b) => setOpen(b.id)}
        search={{ ...list.search, placeholder: 'Tìm mã lô, tên tệp…' }}
        filters={[
          { id: 'mine', label: 'Lô nhập', options: [{ value: 'true', label: 'Lô nhập của tôi' }], ...list.filter('mine') },
          { id: 'status', label: 'Trạng thái duyệt', options: Object.entries(BATCH_STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
          { id: 'template', label: 'Mẫu', options: list.data?.templates ?? [], ...list.filter('template') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có lô nhập nào" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <BatchSheet id={open} onDone={() => setOpen(null)} />}</Sheet>
    </>
  );
}

function BatchSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: b } = useData<Batch & { sha256: string; report: Issue[]; request: { id: string; status: string } | null }>(`/api/import-batches/${id}`);
  return (
    <RecordSheet title={b ? `Lô ${b.code}` : 'Lô nhập'} description={b ? `${b.template} ${b.title}` : undefined} readOnly onDone={onDone}>
      {b && (
        <>
          <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-muted">Tệp nguồn</dt><dd>{b.fileName || '—'}</dd>
            {b.sha256 && <><dt className="text-muted">SHA-256</dt><dd className="break-all text-xs">{b.sha256}</dd></>}
            <dt className="text-muted">Đọc / hợp lệ</dt><dd>{b.rowsRead} / {b.rowsValid}</dd>
            <dt className="text-muted">Lỗi / bị loại</dt><dd>{b.rowsError} / {b.rowsExcluded}</dd>
            <dt className="text-muted">Mới / cập nhật</dt><dd>{b.created} / {b.updated}</dd>
            <dt className="text-muted">Trạng thái duyệt</dt><dd><Badge tone={BATCH_STATUS[b.status].tone}>{BATCH_STATUS[b.status].label}</Badge>{b.request && <> · <Link href={`/phe-duyet/${b.request.id}`} className="text-primary hover:underline">Hồ sơ duyệt</Link></>}</dd>
            <dt className="text-muted">Thời điểm ghi dữ liệu</dt><dd>{b.writtenAt ? formatDateTime(b.writtenAt) : 'Chưa ghi, chờ duyệt'}</dd>
          </dl>
          {b.report.length > 0 && <Issues title="Dòng lỗi lúc kiểm tra" tone="text-danger" issues={b.report} />}
        </>
      )}
    </RecordSheet>
  );
}
