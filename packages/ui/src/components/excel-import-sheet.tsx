'use client';

import { api } from '../lib/api';
import { Badge } from './badge';
import { Button, buttonVariants } from './button';
import { DataTable, type Column } from './data-table';
import { SheetClose, SheetContent } from './dialog';
import { toast } from './toaster';
import { Download, FileUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';

interface Row {
  row: number;
  status: 'ok' | 'error';
  errors: string[];
  labels: { entity?: string; item?: string; month?: string; content?: string; amount?: number | null };
}

const COLUMNS: Column<Row>[] = [
  { id: 'row', header: 'Dòng', kind: 'number', value: (r) => r.row },
  { id: 'status', header: 'Kết quả', kind: 'status', cell: (r) => <Badge tone={r.status === 'ok' ? 'success' : 'danger'}>{r.status === 'ok' ? 'Hợp lệ' : 'Lỗi'}</Badge> },
  { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (r) => r.labels.entity },
  {
    id: 'content', header: 'Nội dung / lỗi',
    cell: (r) => (r.status === 'error' ? <span className="text-danger" title={r.errors.join('\n')}>{r.errors.join(' · ')}</span> : [r.labels.item, r.labels.month, r.labels.content].filter(Boolean).join(' · ')),
  },
  { id: 'amount', header: 'Số tiền', kind: 'money', value: (r) => r.labels.amount },
];

/**
 * The old «Tải Excel lên»: download the template, pick a file, see every row checked by the same
 * rules as the form, then bring in the rows you tick. Rows the server still refuses stay listed.
 */
export function ExcelImportSheet({ title, description, base, params = {}, extra, onDone }: {
  title: string;
  description?: string;
  /** e.g. /api/receipts/import, serving /template, /preview and /commit. */
  base: string;
  /** Sent with the file: the screen's month and year. */
  params?: Record<string, string>;
  extra?: ReactNode;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const form = (f: File, more: Record<string, string> = {}) => {
    const data = new FormData();
    data.set('file', f);
    for (const [k, v] of Object.entries({ ...params, ...more })) data.set(k, v);
    return data;
  };

  async function choose(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setRows(null);
    setBusy(true);
    try {
      const res = await api<{ rows: Row[] }>(`${base}/preview`, { method: 'POST', body: form(f) });
      setRows(res.rows);
      setSelected(new Set(res.rows.filter((r) => r.status === 'ok').map((r) => String(r.row))));
    } catch (e) {
      toast.error((e as Error).message);
      setFile(null);
    }
    setBusy(false);
  }

  const picked = rows?.filter((r) => r.status === 'ok' && selected.has(String(r.row))) ?? [];

  async function commit() {
    if (!file || !rows) return;
    setBusy(true);
    try {
      const res = await api<{ created: number; failed: { row: number; message: string }[] }>(`${base}/commit`, { method: 'POST', body: form(file, { rows: picked.map((r) => r.row).join(',') }) });
      if (res.created) toast.success(`Đã nhập ${res.created} dòng`);
      if (!res.failed.length) return onDone();
      const why = new Map(res.failed.map((f) => [f.row, f.message]));
      const done = new Set(picked.filter((r) => !why.has(r.row)).map((r) => r.row));
      setRows(rows.filter((r) => !done.has(r.row)).map((r) => (why.has(r.row) ? { ...r, status: 'error', errors: [why.get(r.row)!] } : r)));
      setSelected(new Set());
      toast.error(`${res.failed.length} dòng chưa nhập được, xem lý do trong danh sách`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  }

  const count = (s: Row['status']) => rows?.filter((r) => r.status === s).length ?? 0;

  return (
    <SheetContent
      size="lg"
      title={title}
      description={description}
      footer={
        <>
          <SheetClose asChild><Button>Đóng</Button></SheetClose>
          <Button variant="primary" loading={busy && !!rows} disabled={!picked.length} onClick={commit}>Nhập {picked.length} dòng</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {extra}
        <div className="flex flex-wrap items-center gap-2">
          <label className={buttonVariants({ variant: 'primary' })}>
            <FileUp />
            {file ? 'Chọn file khác' : 'Chọn file Excel'}
            <input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <a className={buttonVariants({ variant: 'ghost' })} href={`${base}/template`} download>
            <Download />
            Tải file mẫu
          </a>
          {file && <span className="truncate text-sm text-muted">{file.name}</span>}
        </div>
        {rows && (
          <>
            <p className="text-base text-text-2">
              {rows.length} dòng: <span className="font-semibold text-success">{count('ok')} hợp lệ</span>
              {count('error') > 0 && <> · <span className="font-semibold text-danger">{count('error')} lỗi</span> (sửa trong file rồi chọn lại)</>}
            </p>
            <DataTable columns={COLUMNS.filter((c) => (c.id !== 'entity' && c.id !== 'amount') || rows.some((r) => (c.id === 'entity' ? r.labels.entity : r.labels.amount) != null))} rows={rows} rowKey={(r) => String(r.row)} selection={{ selected, onChange: setSelected }} emptyText="File không có dòng dữ liệu nào" />
          </>
        )}
        {busy && !rows && <p className="text-base text-muted">Đang đọc file…</p>}
      </div>
    </SheetContent>
  );
}
