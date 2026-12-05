'use client';

import { PageHeader, Skeleton, useData } from '@home/ui';
import { useSearchParams } from 'next/navigation';
import { vnMonth, type Plan } from '@/lib/workplan';
import { PlanView } from '../plan-view';

/** Someone else's month as their head (approve, hand work down, accept, confirm) or BSC sees it. */
export function PlanScreen({ id }: { id: string }) {
  const { data, reload } = useData<Plan>(`/api/work-plans/${id}`);
  const item = useSearchParams().get('item');
  return (
    <>
      <PageHeader
        title={data ? `Kế hoạch tháng ${vnMonth(data.month)}: ${data.owner}` : 'Kế hoạch tháng'}
        description={data?.seat}
      />
      {!data ? <Skeleton className="h-64" /> : <PlanView plan={data} reload={reload} openItem={item} />}
    </>
  );
}
