'use client';

import { useEffect } from 'react';

/** The last resort boundary: a chunk of an older build (left open across a deploy) reloads onto the new one. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = /ChunkLoadError|Loading chunk|dynamically imported module/i.test(`${error.name} ${error.message}`);
  useEffect(() => {
    if (!stale) return;
    const k = 'home-stale-reload';
    if (Date.now() - Number(sessionStorage.getItem(k) ?? 0) < 30_000) return;
    sessionStorage.setItem(k, String(Date.now()));
    location.reload();
  }, [stale]);
  return (
    <html lang="vi">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center' }}>
          <p>{stale ? 'Hệ thống vừa cập nhật phiên bản mới, đang tải lại…' : 'Có lỗi khi hiển thị trang.'}</p>
          {!stale && <button type="button" onClick={reset} style={{ marginTop: 12, padding: '8px 16px' }}>Thử lại</button>}
        </div>
      </body>
    </html>
  );
}
