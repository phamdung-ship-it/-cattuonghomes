'use client';

import { api, Skeleton } from '@home/ui';
import { useEffect, useState } from 'react';
import { FileLink } from './file-link';

interface Trace {
  source: { fileId: string; name: string; gone: boolean; confirmedBy: string | null; confirmedAt: string | null; fields: { key: string; label: string; value: string; page: number; confidence: number; corrected: boolean }[] } | null;
  history: { at: string; by: string; action: string }[];
}
const when = (s: string) => new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });

/** TL-05: the paper a record's values were read from, each field opening at its page, and every change since. */
export function TracePanel({ owner, id }: { owner: 'contract'; id: string }) {
  const [t, setT] = useState<Trace>();
  useEffect(() => { api<Trace>(`/api/trace?owner=${owner}&id=${id}`).then(setT, () => setT({ source: null, history: [] })); }, [owner, id]);
  if (!t) return <Skeleton className="h-16" />;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-navy">Nguồn dữ liệu và lịch sử</h3>
      {t.source ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <p>Đọc từ <FileLink id={t.source.fileId} name={t.source.name} />{t.source.confirmedBy && <span className="text-muted"> · {t.source.confirmedBy} xác nhận {t.source.confirmedAt ? when(t.source.confirmedAt) : ''}</span>}</p>
          {t.source.fields.length > 0 && (
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {t.source.fields.map((f) => (
                <li key={f.key} className="flex gap-2">
                  <span className="text-muted">{f.label}:</span>
                  <FileLink id={t.source!.fileId} name={t.source!.name} page={f.page}>{f.value} <span className="text-muted">(trang {f.page}{f.corrected ? ', đã sửa' : ''})</span></FileLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : <p className="text-sm text-muted">Nhập tay, không đọc từ tài liệu.</p>}
      {t.history.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-sm">
          {t.history.map((h, i) => <li key={i}><span className="tabular-nums text-muted">{when(h.at)}</span> · {h.by} · {h.action}</li>)}
        </ul>
      )}
    </section>
  );
}
