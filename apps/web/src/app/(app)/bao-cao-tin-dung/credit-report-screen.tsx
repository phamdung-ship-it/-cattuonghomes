'use client';

import { api, Badge, Button, DataTable, downloadXlsx, Field, formatMoney, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Download, Landmark, Printer, TrendingDown, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LIMIT_STATUS, useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Limit { id: string; entityCode: string | null; bank: string; number: string; total: string; eligible: string | null; drawn: string; left: string; expiresOn: string | null; status: keyof typeof LIMIT_STATUS }
interface Data { items: Limit[]; totals: { total: string; drawn: string; left: string } }

/** FIN-21 «Báo cáo tình hình tín dụng»: each open credit line, what it allows, what is drawn and what is left. */
export function CreditReportScreen() {
  const [data, setData] = useState<Data>();
  const entities = useEntities();
  const [entity, setEntity] = useState('');
  useEffect(() => { api<Data>('/api/finance/loans/limits').then(setData, (e: Error) => toast.error(e.message)); }, []);
  const rows = (data?.items ?? []).filter((l) => l.status === 'ACTIVE' && (!entity || l.entityCode === entity));
  const sum = (k: 'total' | 'eligible' | 'drawn' | 'left') => rows.reduce((s, l) => s + Number(l[k] ?? 0), 0);
  const columns: Column<Limit>[] = [
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (l) => l.entityCode ?? 'Chưa gắn', footer: <b>Tổng cộng</b> },
    { id: 'bank', header: 'Ngân hàng', value: (l) => l.bank },
    { id: 'number', header: 'Số HĐ hạn mức', kind: 'code', value: (l) => l.number },
    { id: 'total', header: 'Tổng hạn mức', kind: 'number', value: (l) => formatMoney(l.total), footer: <b>{formatMoney(sum('total'))}</b> },
    { id: 'eligible', header: 'Số đủ ĐK giải ngân', kind: 'number', value: (l) => (l.eligible === null ? null : formatMoney(l.eligible)), footer: <b>{formatMoney(sum('eligible'))}</b> },
    { id: 'drawn', header: 'Đã giải ngân', kind: 'number', cell: (l) => <span className="text-danger">{formatMoney(l.drawn)}</span>, footer: <b>{formatMoney(sum('drawn'))}</b> },
    { id: 'left', header: 'Còn được giải ngân', kind: 'number', cell: (l) => <span className="text-success">{formatMoney(l.left)}</span>, footer: <b>{formatMoney(sum('left'))}</b> },
    { id: 'expires', header: 'Hết hạn', kind: 'date', cell: (l) => (l.expiresOn ? vnDate(l.expiresOn) : <Badge tone="neutral">Không thời hạn</Badge>) },
  ];
  return (
    <>
      <PageHeader title="Báo cáo tình hình tín dụng" actions={<><Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Bao-cao-tinh-hinh-tin-dung', ['Pháp nhân', 'Ngân hàng', 'Số HĐ hạn mức', 'Tổng hạn mức', 'Số đủ ĐK giải ngân', 'Đã giải ngân', 'Còn được giải ngân', 'Hết hạn'], rows.map((l) => [l.entityCode, l.bank, l.number, l.total, l.eligible, l.drawn, l.left, l.expiresOn && vnDate(l.expiresOn)]))}><Download />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />Xuất PDF</Button></>} />
      <div className="mb-4 w-72"><Field label="Phạm vi" htmlFor="scope"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></Field></div>
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Tổng hạn mức tín dụng" value={formatMoney(sum('total'))} icon={Landmark} tone="info" />
            <StatCard label="Số đã giải ngân" value={formatMoney(sum('drawn'))} icon={TrendingDown} tone="danger" />
            <StatCard label="Số còn được giải ngân" value={formatMoney(sum('left'))} icon={Wallet} tone="success" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(l) => l.id} emptyText="Chưa có hạn mức tín dụng." />
        </>
      )}
    </>
  );
}
