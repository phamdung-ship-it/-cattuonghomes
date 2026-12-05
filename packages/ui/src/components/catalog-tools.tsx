'use client';

import { api } from '../lib/api';
import { downloadCsv } from '../lib/download';
import { Badge } from './badge';
import { Button } from './button';
import { Sheet } from './dialog';
import { ExcelImportSheet } from './excel-import-sheet';
import { toast } from './toaster';
import { FileDown, FileUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';

/** The old catalogue toolbar: add, «Tải file lên» and «Tải dữ liệu xuống». */
export function CatalogTools<T>({ canEdit, add, base, title, file, header, line, onImported }: {
  canEdit: boolean;
  add: ReactNode;
  /** The list endpoint; its /import serves the template, preview and commit. */
  base: string;
  title: string;
  file: string;
  header: string[];
  line: (row: T) => (string | number | null)[];
  onImported: () => void;
}) {
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const rows: T[] = [];
      for (let page = 0; ; page++) {
        const p = await api<{ items: T[]; total: number }>(`${base}?size=100&page=${page}`);
        rows.push(...p.items);
        if (rows.length >= p.total || !p.items.length) break;
      }
      downloadCsv(file, header, rows.map(line));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canEdit && add}
      {canEdit && <Button size="sm" onClick={() => setImporting(true)}><FileUp />Tải file lên</Button>}
      <Button size="sm" loading={busy} onClick={download}><FileDown />Tải dữ liệu xuống</Button>
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title={title} base={`${base}/import`} onDone={() => { setImporting(false); onImported(); }} />}
      </Sheet>
    </>
  );
}

export const ACTIVE_OPTIONS = [{ value: 'true', label: 'Đang dùng' }, { value: 'false', label: 'Ngưng dùng' }];

export function ActiveBadge({ active }: { active: boolean }) {
  return <Badge tone={active ? 'success' : 'neutral'}>{active ? 'Đang dùng' : 'Ngưng dùng'}</Badge>;
}
