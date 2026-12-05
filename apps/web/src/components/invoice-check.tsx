'use client';

import { api, Badge, Button, formatMoney, toast, useData } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { Loader2, ScanText } from 'lucide-react';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Invoice { number: string; series: string; issuedOn: string | null; sellerName: string; sellerTaxCode: string; total: string; issues: string[] }
interface Data { amount: string; invoiced: string; canRead: boolean; files: { fileId: string; name: string; invoice: Invoice | null }[] }

/** AI-04: each attached paper read as an invoice and checked against the request. */
export function InvoiceCheck({ spendId, version }: { spendId: string; version: number }) {
  const { data, reload } = useData<Data>(`/api/finance/spends/${spendId}/invoices?v=${version}`);
  const [busy, setBusy] = useState<string | null>(null);
  // A paper nobody may read and that has no reading only repeats the attachment list above.
  const files = data?.files.filter((f) => f.invoice || data.canRead) ?? [];
  if (!data || !files.length) return null;
  const read = async (fileId: string) => {
    setBusy(fileId);
    try { await api(`/api/finance/spends/${spendId}/invoices/${fileId}/read`, { method: 'POST' }); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const short = BigInt(data.invoiced) > 0n && BigInt(data.invoiced) < BigInt(data.amount);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="font-medium text-navy">Kiểm tra hoá đơn</p>
      {files.map((f) => (
        <div key={f.fileId} className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2 last:border-0">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{f.name}</p>
            {f.invoice && (
              <>
                <p className="text-muted">Số {f.invoice.number}{f.invoice.series && ` · ký hiệu ${f.invoice.series}`}{f.invoice.issuedOn && ` · ${vnDate(f.invoice.issuedOn)}`} · {f.invoice.sellerName} · MST {f.invoice.sellerTaxCode || '—'} · {formatMoney(f.invoice.total)}</p>
                {f.invoice.issues.map((i) => <Badge key={i} tone="danger" className="mt-1 mr-1">{i}</Badge>)}
              </>
            )}
          </div>
          <AiButton ready={data.canRead} size="sm" disabled={!!busy} onClick={() => read(f.fileId)}>{busy === f.fileId ? <Loader2 className="animate-spin" /> : <ScanText />}{f.invoice ? 'Đọc lại' : 'Đọc hoá đơn'}</AiButton>
        </div>
      ))}
      {BigInt(data.invoiced) > 0n && <p className="text-right">Tổng hoá đơn <b className="tabular-nums">{formatMoney(data.invoiced)}</b>{short && <Badge tone="warning" className="ml-2">Thấp hơn số đề nghị</Badge>}</p>}
    </div>
  );
}
