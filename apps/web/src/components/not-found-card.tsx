'use client';

import { buttonVariants, Card, CardContent } from '@home/ui';
import { ShieldOff } from 'lucide-react';
import Link from 'next/link';

/** What pageFor's notFound() shows: a seat without the right sees the same page as for an address that does not exist. */
export function NotFoundCard() {
  return (
    <Card className="mx-auto mt-16 max-w-lg">
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        <ShieldOff className="size-10 text-faint" />
        <h1 className="text-lg font-semibold text-navy">Không có quyền hoặc không tìm thấy trang</h1>
        <p className="text-sm text-muted">Vị trí của bạn không được mở màn này, hoặc địa chỉ không còn. Cần quyền thì nhờ quản trị hệ thống cấp theo vị trí.</p>
        <Link href="/" className={buttonVariants({ variant: 'primary', size: 'sm' })}>Về trang chủ</Link>
      </CardContent>
    </Card>
  );
}
