'use client';

import { Badge, Card, CardContent, PageHeader, Skeleton, useData } from '@home/ui';
import { UserRound } from 'lucide-react';

interface Seat { code: string; title: string; department: string; departmentName: string; level: string; reportsTo: string | null; holders: { id: string; fullName: string; employeeCode: string | null }[] }

/** CCTC04 «Sơ đồ cơ cấu tổ chức» of the Khối's HCNS app, drawn from our seats and who holds each today. */
export function OrgChart() {
  const { data } = useData<{ items: Seat[]; total: number }>('/api/positions?active=true&size=100');
  if (!data) return <><PageHeader title="Sơ đồ cơ cấu tổ chức" /><Skeleton className="h-96" /></>;
  const seats = data.items;
  const codes = new Set(seats.map((s) => s.code));
  const under = (code: string | null) => seats.filter((s) => (code ? s.reportsTo === code : !s.reportsTo || !codes.has(s.reportsTo)));
  const vacant = seats.filter((s) => !s.holders.length).length;
  return (
    <>
      <PageHeader title="Sơ đồ cơ cấu tổ chức" description={`${new Set(seats.map((s) => s.department)).size} bộ phận · ${seats.length} vị trí · ${vacant} vị trí trống`} />
      <Card>
        <CardContent className="overflow-x-auto py-4">
          <ul className="space-y-3">{under(null).map((s) => <Node key={s.code} seat={s} under={under} />)}</ul>
        </CardContent>
      </Card>
    </>
  );
}

function Node({ seat, under }: { seat: Seat; under: (code: string) => Seat[] }) {
  const kids = under(seat.code);
  return (
    <li>
      <div className="inline-flex min-w-72 flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 shadow-card">
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium text-navy">{seat.title}</span>
          <Badge tone="neutral">{seat.departmentName}</Badge>
        </div>
        <div className="flex flex-wrap gap-x-3 text-sm">
          {seat.holders.length ? seat.holders.map((h) => <span key={h.id} className="inline-flex items-center gap-1"><UserRound className="size-3.5 text-muted" />{h.fullName}</span>) : <span className="text-warning">Chưa có người</span>}
        </div>
      </div>
      {kids.length > 0 && <ul className="ml-6 mt-3 space-y-3 border-l border-border pl-6">{kids.map((k) => <Node key={k.code} seat={k} under={under} />)}</ul>}
    </li>
  );
}
