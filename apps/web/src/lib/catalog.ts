'use client';

import { api, type Option, type Page } from '@home/ui';
import { useEffect, useState } from 'react';

export const STAGES: Option[] = [
  { value: 'PREPARING', label: 'Chuẩn bị đầu tư' },
  { value: 'IN_PROGRESS', label: 'Đang thực hiện' },
  { value: 'COMPLETED', label: 'Đã hoàn thành' },
];

export const WORK_KINDS: Option[] = [
  ['CC', 'Chung cư'], ['LK', 'Liền kề'], ['XH', 'Công trình xã hội'], ['HT', 'Hạ tầng'], ['CH', 'Hạng mục chung'], ['NG', 'Khác (NG)'],
  ['TV', 'Tư vấn'], ['QL', 'Quản lý dự án'], ['DP', 'Dự phòng'], ['KH', 'Chi phí khác'], ['GP', 'Giải phóng mặt bằng'],
].map(([value, label]) => ({ value: value!, label: label!, hint: value! }));

export const labelOf = (options: Option[], value: string | null | undefined) => options.find((o) => o.value === value)?.label ?? value ?? '';

interface Coded { code: string; name: string; displayName?: string | null }

/** A pick-list item reads by name; the code follows in small print and still finds it when typed. */
export const codedOption = (r: Coded): Option => ({ value: r.code, label: r.displayName || r.name, hint: r.code });

const loader = (path: string) => async (q: string): Promise<Option[]> => {
  const page = await api<Page<Coded>>(`${path}?active=true&size=20&q=${encodeURIComponent(q)}`);
  return page.items.map(codedOption);
};

/** The name people use, after the two digits every cost code starts with. */
export const projectLabel = (p: Coded) => `${p.code} · ${p.displayName || p.name}`;
export const loadProjects = loader('/api/projects');
export const loadEntities = loader('/api/legal-entities');

/** Projects as filter options, under way first: a few dozen at most, so one page holds them. */
export function useProjectOptions(): Option[] {
  const [options, setOptions] = useState<Option[]>([]);
  useEffect(() => {
    api<Page<Coded>>('/api/projects?size=100&active=true').then((p) => setOptions(p.items.map(codedOption))).catch(() => setOptions([]));
  }, []);
  return options;
}

export const dateInput = (v: string | null | undefined) => (v ? v.slice(0, 10) : '');
