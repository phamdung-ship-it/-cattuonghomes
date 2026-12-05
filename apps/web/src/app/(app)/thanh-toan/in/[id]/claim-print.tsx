'use client';

import { Badge, Button, formatDateTime, formatMoney, useData } from '@home/ui';
import { Loader2, Printer } from 'lucide-react';
import { vnDate } from '@/lib/schedule';

interface Printed {
  number: number; periodTo: string; status: string; completed: string; previous: string; current: string; recovery: string; retention: string; penalty: string; requested: string; note: string;
  lines: { code: string; name: string; unit: string; accepted: string; unitPrice: string; amount: string }[];
  contract: { number: string | null; name: string; contractor: string; lotCode: string | null; value: string; partyA: string; project: string };
  hash: string; approvedHash: string | null; matches: boolean | null; createdBy: string | null; confirmedBy: string | null; approvedBy: string | null; printedAt: string;
}

/** «In đề nghị thanh toán»: A4 portrait, printed or saved as PDF by the browser, with the SHA-256 of the approved figures. */
export function ClaimPrint({ id }: { id: string }) {
  const { data: d } = useData<Printed>(`/api/payments/claims/${id}/print`);
  if (!d) return <Loader2 className="size-5 animate-spin text-muted" />;
  const rows: [string, string, string][] = [
    ['A', 'Giá trị hoàn thành lũy kế đến kỳ này', d.completed], ['B', 'Đã thanh toán các kỳ trước', d.previous], ['C', 'Giá trị đề nghị kỳ này (A − B)', d.current],
    ['D', 'Thu hồi tạm ứng', d.recovery], ['E', 'Giữ lại', d.retention], ['F', 'Phạt, khấu trừ', d.penalty], ['G', 'Số đề nghị thanh toán (C − D − E − F)', d.requested],
  ];
  return (
    <div className="mx-auto max-w-[210mm]">
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        {d.matches === null ? <Badge tone="warning">Chưa duyệt: bản in để kiểm tra</Badge> : d.matches ? <Badge tone="success">Khớp bản đã duyệt</Badge> : <Badge tone="danger">Số liệu đã đổi sau khi duyệt</Badge>}
        <Button variant="primary" onClick={() => window.print()}><Printer />In / Tải PDF</Button>
      </div>
      <article className="bg-card p-8 text-sm print:p-0">
        <header className="mb-6 text-center">
          <p className="font-semibold uppercase">Cộng hòa xã hội chủ nghĩa Việt Nam</p>
          <p>Độc lập – Tự do – Hạnh phúc</p>
          <h1 className="mt-4 text-lg font-bold uppercase">Đề nghị thanh toán đợt {d.number}</h1>
          <p>Kỳ đến ngày {vnDate(d.periodTo)}</p>
        </header>
        <dl className="mb-4 grid grid-cols-[11rem_1fr] gap-y-1">
          <dt>Dự án</dt><dd>{d.contract.project}</dd>
          <dt>Hợp đồng</dt><dd>{d.contract.number ?? 'Chưa có số'} · {d.contract.name}</dd>
          {d.contract.lotCode && <><dt>Gói thầu</dt><dd>{d.contract.lotCode}</dd></>}
          {d.contract.partyA && <><dt>Bên giao thầu</dt><dd>{d.contract.partyA}</dd></>}
          <dt>Nhà thầu</dt><dd>{d.contract.contractor}</dd>
          <dt>Giá trị hợp đồng</dt><dd>{formatMoney(d.contract.value)}</dd>
        </dl>
        {d.lines.some((l) => Number(l.accepted)) && (
          <div className="mb-4 text-xs">
            <div className="grid grid-cols-[4rem_1fr_8rem_7rem_8rem] gap-2 border-b border-border-strong py-1 font-semibold"><span>Mã</span><span>Công tác</span><span className="text-right">Khối lượng nghiệm thu</span><span className="text-right">Đơn giá</span><span className="text-right">Thành tiền</span></div>
            {d.lines.filter((l) => Number(l.accepted)).map((l) => (
              <div key={l.code} className="grid grid-cols-[4rem_1fr_8rem_7rem_8rem] gap-2 border-b border-border py-1"><span>{l.code}</span><span>{l.name}</span><span className="text-right tabular-nums">{Number(l.accepted).toLocaleString('vi-VN')} {l.unit}</span><span className="text-right tabular-nums">{formatMoney(l.unitPrice)}</span><span className="text-right tabular-nums">{formatMoney(l.amount)}</span></div>
            ))}
          </div>
        )}
        <div className="mb-4">
          {rows.map(([k, label, v]) => <div key={k} className={`grid grid-cols-[2rem_1fr_10rem] border-b border-border py-1 ${k === 'G' ? 'font-semibold' : ''}`}><span>{k}</span><span>{label}</span><span className="text-right tabular-nums">{formatMoney(v)}</span></div>)}
        </div>
        {d.note && <p className="mb-4 whitespace-pre-line">{d.note}</p>}
        <div className="mb-8 grid grid-cols-3 gap-4 text-center">
          <div><p className="font-semibold">Người lập</p><p className="mt-12">{d.createdBy ?? ''}</p></div>
          <div><p className="font-semibold">Giám sát xác nhận khối lượng</p><p className="mt-12">{d.confirmedBy ?? ''}</p></div>
          <div><p className="font-semibold">Duyệt giá trị</p><p className="mt-12">{d.approvedBy ?? ''}</p></div>
        </div>
        <footer className="border-t border-border pt-2 text-xs text-muted">
          <p className="break-all">Mã kiểm tra SHA-256: {d.approvedHash ?? d.hash}</p>
          <p>In lúc {formatDateTime(d.printedAt)}</p>
        </footer>
      </article>
    </div>
  );
}
