'use client';

import { api, Button, DataTable, Field, Input, RecordSheet, Sheet, toast, type Column } from '@home/ui';
import { Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Baseline {
  id: string;
  version: number;
  reason: string;
  createdAt: string;
  createdBy: string | null;
  lines: number;
  finish: string | null;
}

const COLUMNS: Column<Baseline>[] = [
  { id: 'version', header: 'Phiên bản', kind: 'code', value: (b) => `Lần ${b.version}` },
  { id: 'reason', header: 'Lý do', value: (b) => b.reason },
  { id: 'finish', header: 'Hoàn thành theo bản này', kind: 'date', value: (b) => b.finish },
  { id: 'lines', header: 'Số dòng', kind: 'number', value: (b) => b.lines },
  { id: 'createdBy', header: 'Người chốt', value: (b) => b.createdBy },
  { id: 'createdAt', header: 'Lúc chốt', kind: 'datetime', value: (b) => b.createdAt },
];

/** PM-05 «baseline và các phiên bản»: each approved plan frozen with its reason; the newest is the yardstick. */
export function BaselinesView({ project, canBaseline, onChanged }: { project: string; canBaseline: boolean; onChanged: () => void }) {
  const [rows, setRows] = useState<Baseline[]>();
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState('');
  const load = () => api<Baseline[]>(`/api/schedule/${project}/baselines`).then(setRows, (e: Error) => toast.error(e.message));
  useEffect(() => { void load(); }, [project]);
  return (
    <>
      {/* short list: a project is re-baselined a handful of times in its life. */}
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(b) => b.id}
        loading={!rows}
        actions={canBaseline && <Button variant="primary" size="sm" onClick={() => { setReason(rows?.length ? '' : 'Kế hoạch tổng thể được duyệt'); setAdding(true); }}><Lock />Chốt kế hoạch gốc</Button>}
        emptyText="Chưa chốt kế hoạch gốc nào. Đường cong S đang so với bản đang lập."
      />
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && (
          <RecordSheet
            title={`Chốt kế hoạch gốc lần ${(rows?.[0]?.version ?? 0) + 1}`}
            description="Tiến độ thực tế từ nay so với bản chốt này."
            canSave={!!reason.trim()}
            onSave={() => api(`/api/schedule/${project}/baselines`, { method: 'POST', body: { reason } })}
            saved="Đã chốt kế hoạch gốc"
            onDone={() => { setAdding(false); void load(); onChanged(); }}
          >
            <Field label="Lý do" htmlFor="reason"><Input id="reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Điều chỉnh do chậm giấy phép xây dựng" /></Field>
          </RecordSheet>
        )}
      </Sheet>
    </>
  );
}
