'use client';

import { Badge, Card, formatDate, PageHeader, Skeleton, useData } from '@home/ui';
import { Megaphone } from 'lucide-react';
import Link from 'next/link';

interface Row { id: string; code: string; title: string; intro: string; version: number; items: number; drafts: number; publishedAt: string; seen: boolean }

/** Legal spec v3 §1 «Bản tin pháp luật»: every account reads the published issues, newest first; unread ones say so. */
export function BulletinsScreen() {
  const { data } = useData<{ items: Row[] }>('/api/legal/bulletins');
  return (
    <>
      <PageHeader title="Bản tin pháp luật" />
      {!data ? <Skeleton className="h-64" /> : !data.items.length ? (
        <Card className="p-6 text-sm text-muted">Chưa có bản tin nào được phát hành.</Card>
      ) : (
        <div className="flex max-w-4xl flex-col gap-3">
          {data.items.map((b) => (
            <Link key={b.id} href={`/ban-tin-phap-luat/${b.id}`} className="block rounded-lg border border-border bg-card p-4 shadow-card hover:bg-primary-soft">
              <div className="flex flex-wrap items-center gap-2">
                <Megaphone className="size-4 text-primary" />
                <span className="font-semibold text-navy">{b.title}</span>
                {!b.seen && <Badge tone="danger">Mới</Badge>}
                {b.version > 1 && <Badge tone="warning">Đính chính</Badge>}
                <span className="ml-auto text-xs text-muted">{formatDate(b.publishedAt)} · {b.items + b.drafts} văn bản</span>
              </div>
              {b.intro && <p className="mt-1 line-clamp-2 text-sm text-text-2">{b.intro}</p>}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
