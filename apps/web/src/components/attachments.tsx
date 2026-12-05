'use client';

import { api, Button, cn, confirm, DataTable, toast, useList, type Column } from '@home/ui';
import { Download, FilePlus2, FolderInput, History, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { FileLink } from './file-link';
import { formatDateTime } from '@/lib/people';

export interface StoredFile {
  id: string;
  documentId: string;
  version: number;
  name: string;
  size: number;
  createdAt: string;
  uploadedBy: { fullName: string; employeeCode: string | null };
}

// Same caps as the API's upload route; design Revs take IFC models and DWG sets up to 200 MB.
const MAX_FILE = 25 * 1024 * 1024;
const MAX_MODEL = 200 * 1024 * 1024;
const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const href = (f: StoredFile) => `/api/files/${f.id}/download`;

/** The documents attached to one record, with their versions; `onMove` files a document elsewhere (project records). */
export function Attachments({ ownerType, ownerId, canEdit, onChange, onMove, rowActions }: { ownerType: string; ownerId: string; canEdit: boolean; onChange?: () => void; onMove?: (f: StoredFile) => void; rowActions?: (f: StoredFile) => ReactNode }) {
  const cap = ownerType === 'designrev' ? MAX_MODEL : MAX_FILE;
  const list = useList<StoredFile>('/api/files', { id: 'createdAt', dir: 'desc' }, { ownerType, ownerId });
  const picker = useRef<HTMLInputElement>(null);
  const [versionOf, setVersionOf] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [history, setHistory] = useState<{ documentId: string; rows: StoredFile[] } | null>(null);

  function pick(documentId: string | null) {
    setVersionOf(documentId);
    picker.current?.click();
  }

  async function upload(files: FileList | null, version: string | null = versionOf) {
    if (!files?.length) return;
    const big = Array.from(files).find((f) => f.size > cap);
    if (big) {
      if (picker.current) picker.current.value = '';
      return toast.error(`«${big.name}» lớn hơn ${cap / 1048576} MB, chưa tải lên.`);
    }
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set('ownerType', ownerType);
        form.set('ownerId', ownerId);
        if (version) form.set('documentId', version);
        form.set('file', file);
        await api('/upload/files', { method: 'POST', body: form });
      }
      toast.success(version ? 'Đã thêm phiên bản mới' : 'Đã đính kèm');
      setHistory(null);
      list.reload();
      onChange?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = '';
    }
  }

  async function remove(f: StoredFile) {
    if (!(await confirm(`Xoá «${f.name}» cùng mọi phiên bản?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await api(`/api/files/${f.id}`, { method: 'DELETE' });
      toast.success('Đã xoá tệp');
      list.reload();
      onChange?.();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function showHistory(f: StoredFile) {
    if (history?.documentId === f.documentId) return setHistory(null);
    setHistory({ documentId: f.documentId, rows: await api<StoredFile[]>(`/api/files/${f.id}/versions`) });
  }

  const columns: Column<StoredFile>[] = [
    { id: 'name', header: 'Tệp', sortable: true, cell: (f) => <FileLink id={f.id} name={f.name} /> },
    { id: 'version', header: 'Lần tải', kind: 'number', value: (f) => f.version },
    { id: 'size', header: 'Dung lượng', kind: 'number', value: (f) => size(f.size) },
    { id: 'createdAt', header: 'Tải lên', sortable: true, value: (f) => `${formatDateTime(f.createdAt)} · ${f.uploadedBy.fullName}` },
    {
      id: 'actions', header: '', kind: 'actions', cell: (f) => (
        <div className="flex justify-end gap-1">
          {rowActions?.(f)}
          <Button size="sm" variant="ghost" aria-label="Các phiên bản" onClick={() => showHistory(f)}><History /></Button>
          {canEdit && <Button size="sm" variant="ghost" aria-label="Thêm phiên bản" onClick={() => pick(f.documentId)}><FilePlus2 /></Button>}
          {canEdit && onMove && <Button size="sm" variant="ghost" aria-label="Chuyển thư mục" onClick={() => onMove(f)}><FolderInput /></Button>}
          {canEdit && <Button size="sm" variant="ghost" aria-label="Xoá" onClick={() => remove(f)}><Trash2 /></Button>}
        </div>
      ),
    },
  ];

  return (
    <section
      className={cn('flex flex-col gap-2 rounded-md', dragging && 'outline-2 outline-dashed outline-primary')}
      onDragOver={canEdit ? (e) => { e.preventDefault(); setDragging(true); } : undefined}
      onDragLeave={canEdit ? () => setDragging(false) : undefined}
      onDrop={canEdit ? (e) => { e.preventDefault(); setDragging(false); void upload(e.dataTransfer.files, null); } : undefined}
    >
      <input ref={picker} type="file" multiple={!versionOf} hidden onChange={(e) => upload(e.target.files)} />
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(f) => f.id}
        loading={list.loading}
        sort={list.sort}
        onSortChange={list.onSortChange}
        // no search: the files of one record, a handful at most
        paging={list.paging}
        actions={canEdit && <Button size="sm" loading={busy} onClick={() => pick(null)}><Upload />Đính kèm</Button>}
        emptyText={canEdit ? 'Chưa có tài liệu đính kèm. Kéo thả tệp vào đây hoặc bấm «Đính kèm».' : 'Chưa có tài liệu đính kèm'}
      />
      {history && (
        <ul className="rounded-md border border-border p-2 text-sm">
          {history.rows.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 py-1">
              <span>Lần tải {f.version} · {f.name} · {formatDateTime(f.createdAt)} · {f.uploadedBy.fullName}</span>
              <a href={href(f)} aria-label="Tải về" className="text-primary"><Download className="size-4" /></a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Files picked in a form for a record that does not exist yet; `uploadPending` sends them once the save returns its id,
 * so a new record is filed with its papers in one go instead of reopening it to attach them.
 */
export function PendingFiles({ id, files, onChange, disabled }: { id?: string; files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const big = picked.find((f) => f.size > MAX_FILE);
    if (big) toast.error(`«${big.name}» lớn hơn 25 MB, không đính kèm được.`);
    onChange([...files, ...picked.filter((f) => f.size <= MAX_FILE)]);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <input ref={picker} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      {files.map((f, i) => (
        <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-sm">
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-xs text-muted tabular-nums">{size(f.size)}</span>
          <Button type="button" variant="ghost" size="sm" aria-label={`Bỏ «${f.name}»`} disabled={disabled} onClick={() => onChange(files.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>
      ))}
      <div><Button id={id} type="button" size="sm" disabled={disabled} onClick={() => picker.current?.click()}><Upload />{files.length ? 'Thêm tệp' : 'Chọn tệp'}</Button></div>
    </div>
  );
}

/** Attaches the files of a `PendingFiles` to the record just saved; a failure is told but does not undo the save. */
export async function uploadPending(ownerType: string, ownerId: string, files: File[]) {
  try {
    for (const file of files) {
      const form = new FormData();
      form.set('ownerType', ownerType);
      form.set('ownerId', ownerId);
      form.set('file', file);
      await api('/upload/files', { method: 'POST', body: form });
    }
  } catch (e) {
    toast.error(`Đã lưu nhưng chưa đính kèm được tệp: ${(e as Error).message}`);
  }
}
