'use client';

import { api, type Option } from '@home/ui';
import { useEffect, useState } from 'react';

/** The project's lots as select options, «G07 · Đường trục chính». */
export function useLots(project: string | null): Option[] {
  const [lots, setLots] = useState<Option[]>([]);
  useEffect(() => {
    if (!project) return setLots([]);
    void api<{ lots: { code: string; name: string }[] }>(`/api/schedule/${project}/board`).then((b) => setLots(b.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))), () => setLots([]));
  }, [project]);
  return lots;
}

/** Quantities come as Decimal strings; shown the Vietnamese way. */
export const qty = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 }));
