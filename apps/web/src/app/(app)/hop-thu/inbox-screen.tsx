'use client';

import { Button, Card, CardContent, Input, PageHeader } from '@home/ui';
import { MessageCircle, PlugZap, Search } from 'lucide-react';
import Link from 'next/link';

/** «Hộp thư Zalo · Messenger» of the Khối's app. Home has no Zalo OA or Facebook Page connected, so the box says so
 * instead of pretending; contacts are logged by hand in «Nhật ký tư vấn – liên hệ» meanwhile. */
export function InboxScreen() {
  return (
    <>
      <PageHeader title="Hộp thư Zalo · Messenger" description="Tin nhắn khách gửi qua Zalo OA và Facebook Messenger" />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <Card>
          <CardContent>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <Input aria-label="Tìm hội thoại" className="pl-9" placeholder="Tìm khách, số điện thoại…" disabled />
            </div>
            <p className="py-10 text-center text-sm text-muted">Chưa có hội thoại</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <PlugZap className="size-10 text-warning" />
              <h2 className="text-lg font-semibold text-navy">Chưa kết nối Zalo/Facebook</h2>
              <p className="max-w-md text-sm text-text-2">ERP chưa được nối với Zalo OA và Facebook Page của Cát Tường, nên chưa nhận và trả lời tin nhắn tại đây. Trong lúc chờ kết nối, ghi lại từng lần khách liên hệ ở Nhật ký tư vấn – liên hệ.</p>
              <Button size="sm" asChild><Link href="/lead"><MessageCircle />Mở Nhật ký tư vấn – liên hệ</Link></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
