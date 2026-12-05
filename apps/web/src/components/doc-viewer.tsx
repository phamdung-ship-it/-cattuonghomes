'use client';

import { Button, Skeleton } from '@home/ui';
import { Download, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const IMAGE = /^image\/(png|jpeg|webp|gif)$/;

/**
 * A paper shown in the page itself. PDFs are drawn by pdf.js rather than left to the browser's own viewer, which
 * some browsers and embedded views lack (they offer «download / Open» instead of the page).
 */
export function DocViewer({ fileId, name, mime, className, page: goTo }: { fileId: string; name: string; mime: string; className?: string; page?: number }) {
  const url = `/api/files/${fileId}/download?inline=1`;
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pages, setPages] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (mime !== 'application/pdf' || !box.current) return;
    const host = box.current;
    let cancelled = false;
    setPages(null);
    setFailed(null);
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc ||= new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const doc = await pdfjs.getDocument({ url, withCredentials: true }).promise;
        if (cancelled) return;
        host.replaceChildren();
        setPages(doc.numPages);
        // Sharp on high-density screens: draw at device pixels, show at CSS pixels.
        const ratio = window.devicePixelRatio || 1;
        for (let n = 1; n <= doc.numPages && !cancelled; n++) {
          const page = await doc.getPage(n);
          const fit = (host.clientWidth - 24) / page.getViewport({ scale: 1 }).width;
          const viewport = page.getViewport({ scale: fit * zoom * ratio });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / ratio}px`;
          canvas.className = 'mx-auto mb-3 block bg-white shadow-sm';
          canvas.setAttribute('aria-label', `${name}, trang ${n}`);
          host.append(canvas);
          await page.render({ canvas, viewport }).promise;
          if (n === goTo) canvas.scrollIntoView({ block: 'start' });
        }
      } catch (e) {
        if (!cancelled) setFailed((e as { status?: number }).status === 404 ? 'Tệp gốc không còn trên máy chủ, cần nạp lại.' : 'Không hiển thị được tệp này.');
      }
    })();
    return () => { cancelled = true; };
  }, [url, mime, name, zoom, goTo]);

  const download = <a href={`/api/files/${fileId}/download`} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Download className="size-4" />Tải về</a>;
  if (IMAGE.test(mime)) return <div className={className}><img src={url} alt={name} className="mx-auto max-w-full" /></div>;
  if (mime !== 'application/pdf' || failed) {
    return <div className={`flex items-center justify-center ${className ?? ''}`}>{failed ? <span className="flex flex-col items-center gap-2 text-sm text-muted">{failed}{download}</span> : download}</div>;
  }
  return (
    <div className={`flex flex-col ${className ?? ''}`}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-sm text-muted">
        <span>{pages === null ? 'Đang mở…' : `${pages} trang`}</span>
        <span className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Thu nhỏ" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}><Minus /></Button>
          <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button size="sm" variant="ghost" aria-label="Phóng to" disabled={zoom >= 2.5} onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}><Plus /></Button>
          {download}
        </span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-auto bg-surface-2 p-3">
        {pages === null && <Skeleton className="absolute inset-3" />}
        <div ref={box} />
      </div>
    </div>
  );
}
