'use client';

import { api, type Option } from '@home/ui';
import { useEffect, useState } from 'react';

/** The project's drawing revisions still in use, «G01-KC-101 · B · Móng». */
export function useDrawingOptions(project: string | null): Option[] {
  const [rows, setRows] = useState<Option[]>([]);
  useEffect(() => {
    if (!project) return setRows([]);
    void api<{ id: string; code: string; revision: string; name: string; status: string }[]>(`/api/drawings?project=${project}`)
      .then((d) => setRows(d.filter((x) => x.status !== 'SUPERSEDED').map((x) => ({ value: x.id, label: `${x.code} · ${x.revision} · ${x.name}` }))), () => setRows([]));
  }, [project]);
  return rows;
}

/** Contractor names from the project's contracts of one kind; empty for someone who may not read the contract book. */
export function useContractors(project: string | null, kind: 'CONSULTING' | 'CONSTRUCTION'): Option[] {
  const [rows, setRows] = useState<Option[]>([]);
  useEffect(() => {
    if (!project) return setRows([]);
    void api<{ items: { contractor: string }[] }>(`/api/contracts?project=${project}&kind=${kind}&size=100`)
      .then((p) => setRows([...new Set(p.items.map((c) => c.contractor))].map((c) => ({ value: c, label: c }))), () => setRows([]));
  }, [project, kind]);
  return rows;
}
