'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, toast, useData } from '@home/ui';
import { Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

interface SourceResult { source: string; name: string; read: number; added: number; updated: number; files?: number; errors: string[]; failure?: string }
export interface GazetteResult { added: number; known: number; skipped: number; detailErrors: number; from: string; error?: string }
export interface DraftsResult { from: string; sources: SourceResult[]; classified?: 'AI' | 'KEYWORDS'; linked?: number }
interface Run { id: string; kind: 'GAZETTE' | 'DRAFTS'; trigger: string; startedAt: string; finishedAt: string; result: GazetteResult & DraftsResult }
interface Status { running: { gazette: boolean; drafts: boolean }; schedule: { gazette: string[]; drafts: string[] }; sources: { code: string; name: string; url: string; kind: string }[]; runs: Run[] }

const at = (s: string) => new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** «Thu thập ngay» from Công báo; tells what came in and where to look. */
export async function collectGazette(): Promise<GazetteResult | null> {
  try {
    const r = await api<GazetteResult>('/api/legal/new-laws/collect', { method: 'POST' });
    if (r.error) toast.error(`Công báo: ${r.error}`);
    else toast.success(r.added ? `Đã thu thêm ${r.added} văn bản mới từ Công báo.` : 'Không có văn bản mới so với lần thu trước.');
    return r;
  } catch (e) {
    toast.error((e as Error).message);
    return null;
  }
}

export async function scanDrafts(): Promise<DraftsResult | null> {
  try {
    const r = await api<DraftsResult>('/api/legal/drafts/scan', { method: 'POST' });
    const added = r.sources.reduce((s, x) => s + x.added, 0);
    const failed = r.sources.filter((x) => x.failure);
    toast.success(added ? `Đã thêm ${added} dự thảo mới.` : 'Không có dự thảo mới.');
    if (failed.length) toast.error(failed.map((x) => `${x.name}: ${x.failure}`).join('; '));
    return r;
  } catch (e) {
    toast.error((e as Error).message);
    return null;
  }
}

/** SCR-P01-07 «Nguồn & lịch quét»: what is collected, when, how the last runs went, and «Quét ngay». */
export function ScanPanel({ canScan }: { canScan: boolean }) {
  const { data, reload } = useData<Status>('/api/legal/scan-status');
  const [busy, setBusy] = useState<'GAZETTE' | 'DRAFTS' | null>(null);
  const [lastFrom, setLastFrom] = useState<string | null>(null);
  const go = async (kind: 'GAZETTE' | 'DRAFTS') => {
    setBusy(kind);
    const r = kind === 'GAZETTE' ? await collectGazette() : await scanDrafts();
    if (kind === 'GAZETTE' && r && (r as GazetteResult).added) setLastFrom(r.from);
    setBusy(null);
    reload();
  };
  const last = (kind: string) => data?.runs.find((r) => r.kind === kind);
  return (
    <Card>
      <CardHeader title="Nguồn & lịch quét" />
      <CardContent className="flex flex-col gap-3 text-sm">
        {!data ? <p className="text-muted">Đang tải…</p> : (
          <>
            {[{ kind: 'GAZETTE' as const, title: 'Công báo Chính phủ', note: `Văn bản ban hành · ${data.schedule.gazette.join(' và ')} hằng ngày`, link: '/phap-luat-moi' }, { kind: 'DRAFTS' as const, title: 'Cổng lấy ý kiến dự thảo', note: `${data.sources.filter((s) => s.code !== 'GAZETTE').map((s) => s.name.replace('Cổng TTĐT ', '')).join(', ')} · ${data.schedule.drafts.join(', ')} hằng ngày`, link: '/du-thao-van-ban' }].map((s) => {
              const r = last(s.kind);
              const failures = s.kind === 'GAZETTE' ? (r?.result.error ? [r.result.error] : []) : (r?.result.sources ?? []).filter((x) => x.failure).map((x) => `${x.name}: ${x.failure}`);
              return (
                <div key={s.kind} className="rounded-md border border-border p-3">
                  <div className="font-medium text-navy">{s.title}</div>
                  <div className="text-xs text-muted">{s.note}</div>
                  {r && (
                    <div className="mt-1 text-xs">
                      Lần quét gần nhất {at(r.finishedAt)} ({r.trigger === 'MANUAL' ? 'bấm tay' : 'theo lịch'}):{' '}
                      {s.kind === 'GAZETTE' ? `${r.result.added ?? 0} văn bản mới` : `${(r.result.sources ?? []).reduce((n, x) => n + x.added, 0)} dự thảo mới, ${(r.result.sources ?? []).reduce((n, x) => n + (x.files ?? 0), 0)} tệp lưu về, ${(r.result.sources ?? []).reduce((n, x) => n + x.updated, 0)} cập nhật hạn, ${r.result.linked ?? 0} nối văn bản đã ban hành${r.result.classified === 'AI' ? ', lĩnh vực do AI xếp' : ''}`}
                      {failures.map((f) => <div key={f}><Badge tone="danger">{f}</Badge></div>)}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {canScan && <Button size="sm" disabled={!!busy || data.running[s.kind === 'GAZETTE' ? 'gazette' : 'drafts']} onClick={() => go(s.kind)}>{busy === s.kind ? <Loader2 className="animate-spin" /> : <RefreshCw />}Quét ngay</Button>}
                    {s.kind === 'GAZETTE' && lastFrom && <Link className="text-link" href={`/phap-luat-moi?from=${encodeURIComponent(lastFrom)}`}>Xem văn bản vừa thu</Link>}
                    <Link className="text-link" href={s.link}>Mở danh sách</Link>
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-muted">Chỉ đọc nguồn công khai cho phép thu tự động. Không thu từ thuvienphapluat.vn, vbpl.vn và cổng Quốc hội (chặn truy cập tự động). Văn bản về chỉ là chờ kiểm duyệt, chưa là căn cứ.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
