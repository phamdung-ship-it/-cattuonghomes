'use client';

import { apiUpload, Button, cn, toast } from '@home/ui';
import { Camera, FileArchive, FilePlus, FolderUp, Loader2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';

interface Dropped { file: File; path: string }

// Same cap as the API's single-file upload; a .zip goes through the archive route, which takes far more.
const MAX_FILE = 25 * 1024 * 1024;
const mb = (n: number) => `${(n / 1_048_576).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;
const names = (l: Dropped[]) => l.slice(0, 3).map((d) => d.file.name).join(', ') + (l.length > 3 ? '…' : '');

/** Folders dragged in keep their paths: the folder a paper came from tells which project and lot it belongs to. */
async function walk(entry: FileSystemEntry, out: Dropped[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, ko) => (entry as FileSystemFileEntry).file(ok, ko));
    out.push({ file, path: entry.fullPath.replace(/^\//, '') });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries hands back at most about a hundred entries per call.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, ko) => reader.readEntries(ok, ko));
    if (!batch.length) break;
    for (const e of batch) await walk(e, out);
  }
}

/** Mock-up «Hộp nạp tài liệu»: drop papers, a folder or a .zip; no project, type or folder to choose. */
export function InboxUpload({ ownerType, ownerId, archivePath, onDone }: { ownerType: string; ownerId: string; archivePath: string; onDone: () => void }) {
  const files = useRef<HTMLInputElement>(null);
  const dir = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [over, setOver] = useState(false);

  // Leaving mid-upload drops the files not yet sent; the browser asks first.
  useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [busy]);

  async function sendZip(file: File) {
    setBusy(`Đang tải ${file.name}`);
    setProgress(0);
    try {
      const form = new FormData();
      form.set('file', file);
      const r = await apiUpload<{ added: number; skipped: string[] }>(archivePath, form, (sent, total) => {
        setProgress(sent / total);
        if (sent === total) setBusy(`Đang giải nén ${file.name}`);
        else setBusy(`Đang tải ${file.name} · ${mb(sent)}/${mb(total)}`);
      });
      toast.success(`Đã giải nén ${r.added} tệp vào Hộp nạp${r.skipped.length ? `; bỏ qua ${r.skipped.length} tệp` : ''}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function send(list: Dropped[]) {
    if (!list.length) return;
    const zips = list.filter((d) => /\.zip$/i.test(d.file.name));
    const others = list.filter((d) => !/\.zip$/i.test(d.file.name));
    const tooBig = others.filter((d) => d.file.size > MAX_FILE);
    const rest = others.filter((d) => d.file.size <= MAX_FILE);
    if (tooBig.length) toast.error(`${tooBig.length} tệp lớn hơn ${mb(MAX_FILE)} chưa tải: ${names(tooBig)}. Nén thành .zip rồi tải lên.`);
    const total = rest.reduce((n, d) => n + d.file.size, 0);
    let before = 0;
    let done = 0;
    const failed: string[] = [];
    for (const [n, d] of rest.entries()) {
      const form = new FormData();
      form.set('ownerType', ownerType);
      form.set('ownerId', ownerId);
      form.set('hint', d.path.split('/').slice(0, -1).join('/'));
      form.set('file', d.file);
      const show = (sent: number) => {
        setBusy(`Đang tải ${n + 1}/${rest.length} · ${mb(before + sent)}/${mb(total)}`);
        setProgress(total ? (before + sent) / total : 1);
      };
      show(0);
      try { await apiUpload('/upload/files', form, (sent, all) => show((sent / all) * d.file.size)); done++; } catch { failed.push(d.file.name); }
      before += d.file.size;
    }
    if (rest.length) {
      if (failed.length) toast.error(`Đã tải ${done} tệp; ${failed.length} tệp không nhận: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}`);
      else toast.success(`Đã tải ${done} tệp vào Hộp nạp, đang chờ đọc`);
    }
    for (const z of zips) await sendZip(z.file);
    setBusy(null);
    setProgress(null);
    for (const r of [files, dir, zip, photo]) if (r.current) r.current.value = '';
    onDone();
  }

  const picked = (list: FileList | null) => send(Array.from(list ?? []).map((file) => ({ file, path: file.webkitRelativePath || file.name })));

  async function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (busy) return;
    const out: Dropped[] = [];
    const entries = Array.from(e.dataTransfer.items).map((i) => i.webkitGetAsEntry()).filter((x): x is FileSystemEntry => !!x);
    for (const entry of entries) await walk(entry, out);
    await send(out);
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn('flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-border-strong p-6 text-center', over && 'border-primary bg-primary-soft')}
    >
      {busy ? <Loader2 className="size-8 animate-spin text-primary" /> : <Upload className="size-8 text-muted" />}
      <p className="font-medium text-navy" aria-live="polite">{busy ?? 'Kéo tài liệu, cả thư mục hoặc tệp .zip vào đây'}</p>
      {progress !== null && (
        <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      <input ref={files} type="file" hidden multiple onChange={(e) => picked(e.target.files)} />
      <input ref={dir} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => picked(e.target.files)} />
      <input ref={zip} type="file" hidden accept=".zip" onChange={(e) => picked(e.target.files)} />
      <input ref={photo} type="file" hidden accept="image/*" capture="environment" onChange={(e) => picked(e.target.files)} />
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" variant="primary" disabled={!!busy} onClick={() => files.current?.click()}><FilePlus />Chọn tệp</Button>
        <Button size="sm" disabled={!!busy} onClick={() => dir.current?.click()}><FolderUp />Tải cả thư mục</Button>
        <Button size="sm" disabled={!!busy} onClick={() => zip.current?.click()}><FileArchive />Tải tệp nén .zip</Button>
        <Button size="sm" disabled={!!busy} onClick={() => photo.current?.click()}><Camera />Chụp ảnh giấy tờ</Button>
      </div>
    </div>
  );
}
