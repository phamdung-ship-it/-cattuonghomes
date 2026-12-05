'use client';

import { useSeatTitles } from '@/lib/people';

/** A seat by its title («Trưởng phòng Kế toán»), its internal code only on hover. */
export function SeatName({ code }: { code: string | null | undefined }) {
  const titles = useSeatTitles();
  return code ? <span title={code}>{titles([code])}</span> : null;
}
