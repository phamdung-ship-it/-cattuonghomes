'use client';

import { Badge, Card, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { FileCheck2, FileClock, NotebookPen, OctagonPause } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ASBUILT } from '@/lib/design-track';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Overview {
  briefs: Record<string, number>; revs: Record<string, number>;
  halted: { id: string; number: number; title: string; haltedAt: string | null }[];
  asBuilt: { code: string; name: string; revision: string; asBuiltState: string }[];
}

/** SCR-T2-06 «Tổng quan thiết kế»: four blocks, each opening its filtered screen. */
export function OverviewScreen() {
  const project = useProject();
  const router = useRouter();
  const { data } = useData<Overview>(project.code ? `/api/projects/${project.code}/design-overview` : null);
  const q = `?project=${project.code}`;
  if (!data) return <><PageHeader title="Tổng quan thiết kế" /><ScreenTabs /><Skeleton className="h-64" /></>;
  const b = data.briefs;
  return (
    <>
      <PageHeader title="Tổng quan thiết kế" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Nhiệm vụ đã duyệt" value={String(b.APPROVED ?? 0)} hint={`Nháp ${b.DRAFT ?? 0} · Chờ duyệt ${b.PENDING ?? 0} · Đã gửi tư vấn ${b.SENT ?? 0}`} icon={NotebookPen} tone="info" onClick={() => router.push(`/thiet-ke/nhiem-vu${q}`)} />
        <StatCard label="Rev đã phê duyệt" value={String(data.revs.APPROVED ?? 0)} hint={`Đang lập ${data.revs.DRAFTING ?? 0} · Đã nộp ${data.revs.SUBMITTED ?? 0}`} icon={FileCheck2} tone="success" onClick={() => router.push(`/thiet-ke/ho-so${q}`)} />
        <StatCard label="Thay đổi đang dừng thi công" value={String(data.halted.length)} icon={OctagonPause} tone={data.halted.length ? 'danger' : 'neutral'} onClick={() => router.push(`/thay-doi-thiet-ke${q}`)} />
        <StatCard label="Bản vẽ chờ hoàn công" value={String(data.asBuilt.length)} icon={FileClock} tone={data.asBuilt.length ? 'warning' : 'neutral'} onClick={() => router.push(`/thiet-ke/hoan-cong${q}`)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-2 font-semibold text-navy">Đang dừng thi công</h3>
          {!data.halted.length ? <p className="text-sm text-muted">Không có thay đổi nào đang dừng thi công</p> : data.halted.map((c) => (
            <Link key={c.id} href={`/thay-doi-thiet-ke${q}&change=${c.id}`} className="flex justify-between gap-2 border-b border-border py-1.5 text-sm last:border-0 hover:text-primary"><span>Số {c.number} · {c.title}</span><span className="text-muted">từ {vnDate(c.haltedAt?.slice(0, 10))}</span></Link>
          ))}
        </Card>
        <Card className="p-4">
          <h3 className="mb-2 font-semibold text-navy">Bản vẽ chờ hoàn công</h3>
          {!data.asBuilt.length ? <p className="text-sm text-muted">Không có bản vẽ chờ hoàn công</p> : data.asBuilt.map((d) => (
            <Link key={d.code} href={`/thiet-ke/hoan-cong${q}`} className="flex justify-between gap-2 border-b border-border py-1.5 text-sm last:border-0 hover:text-primary"><span className="truncate">{d.code} · {d.name}</span><Badge tone={ASBUILT[d.asBuiltState]!.tone}>{ASBUILT[d.asBuiltState]!.label}</Badge></Link>
          ))}
        </Card>
      </div>
    </>
  );
}
