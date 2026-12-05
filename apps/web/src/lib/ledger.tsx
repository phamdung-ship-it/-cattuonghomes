'use client';

import { api, Button, Select, toast, useData } from '@home/ui';
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { ownProjects, type SaleProject } from './sales';

export interface Money { total: number; dueToDate: number; paid: number; overdue: number; remaining: number }
export type Section = 'SPA' | 'AGREEMENT' | 'LEASE' | 'SUSPENDED';
export const SECTION: Record<Section, string> = { SPA: 'Hợp đồng mua bán', AGREEMENT: 'Văn bản thỏa thuận', LEASE: 'Hợp đồng thuê', SUSPENDED: 'Văn bản tạm đóng' };

export const ALL = '';

/** «Tất cả dự án» plus every sales project; the debt and stock screens read all projects at once by default. */
export function ProjectPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useData<SaleProject[]>('/api/sale/projects?ledger=true');
  return (
    <div className="w-72">
      <Select value={value} onChange={onChange} options={[{ value: ALL, label: 'Tất cả dự án' }, ...(data ? ownProjects(data, 'BLOCK', true) : [])]} />
    </div>
  );
}

/** Sends the picked workbooks one by one; each answers with its own summary line. */
export function LoadButton<T>({ label, path, describe, onDone }: { label: string; path: string; describe: (r: T, file: string) => string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const load = async (files: FileList) => {
    setBusy(true);
    for (const f of Array.from(files)) {
      try {
        const form = new FormData();
        form.append('file', f);
        toast.success(describe(await api<T>(path, { method: 'POST', body: form }), f.name));
      } catch (e) { toast.error(`${f.name}: ${(e as Error).message}`); }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    onDone();
  };
  return (
    <>
      <input ref={input} type="file" accept=".xlsx" multiple hidden onChange={(e) => e.target.files?.length && load(e.target.files)} />
      <Button size="sm" variant="primary" loading={busy} onClick={() => input.current?.click()}><FileUp />{label}</Button>
    </>
  );
}

export const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '');
