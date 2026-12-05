'use client';

import { api } from '@home/ui';
import { BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/** The header way onto the desk's «Chờ tôi duyệt», with how many wait; counted again on each page change. */
export function ApprovalsButton() {
  const [count, setCount] = useState(0);
  const path = usePathname();
  useEffect(() => { api<{ total: number }>('/api/approvals?size=1').then((r) => setCount(r.total), () => {}); }, [path]);
  const label = count ? `${count} hồ sơ chờ tôi duyệt` : 'Hồ sơ chờ tôi duyệt';
  return (
    <Link href="/phe-duyet" aria-label={label} title={label} className="relative rounded-md p-1.5 text-rail-text hover:bg-rail-hover hover:text-rail-strong">
      <BadgeCheck className="size-5" />
      {count > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-on-danger">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
