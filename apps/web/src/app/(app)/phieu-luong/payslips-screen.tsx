'use client';

import { Badge, Card, CardContent, formatMoney, PageHeader, Skeleton, useData } from '@home/ui';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { SlipLines } from '@/components/slip-lines';
import { PERIOD_STATUS, vnMonth, type PayLine } from '@/lib/payroll';

interface Slip { month: string; gross: number; net: number; status: string; paidAt: string | null; lines: PayLine[] }

/** OP-02: the person's own e-payslips, once the month is approved. */
export function PayslipsScreen() {
  const { data } = useData<Slip[]>('/api/payroll/me/slips');
  const [picked, setPicked] = useState<string | null>(useSearchParams().get('month'));
  const current = data?.find((s) => s.month === picked) ?? data?.[0];
  return (
    <>
      <PageHeader title="Phiếu lương của tôi" />
      {!data ? <Skeleton className="h-64" /> : !data.length ? <p className="rounded-lg border border-border bg-card p-8 text-center text-muted">Chưa có phiếu lương nào</p> : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <ul className="flex flex-col gap-1">
            {data.map((s) => (
              <li key={s.month}>
                <button type="button" onClick={() => setPicked(s.month)} className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm ${current?.month === s.month ? 'border-primary bg-surface-2' : 'border-border'}`}>
                  <span>{vnMonth(s.month)}</span>
                  <span className="tabular-nums text-muted">{formatMoney(s.net)}</span>
                </button>
              </li>
            ))}
          </ul>
          {current && (
            <Card>
              <CardContent className="flex flex-col gap-3 p-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-navy">{vnMonth(current.month)}</h2>
                  <Badge tone={PERIOD_STATUS[current.status]!.tone}>{current.status === 'PAID' ? 'Đã chi' : 'Chờ chi'}</Badge>
                </div>
                <SlipLines lines={current.lines} />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
