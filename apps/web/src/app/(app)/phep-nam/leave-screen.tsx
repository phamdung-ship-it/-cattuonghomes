'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, Input, Textarea, toast, downloadXlsx, PageHeader, RowAction, Select, Skeleton, useData, type Column } from '@home/ui';
import { FileDown, SlidersHorizontal, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Balance { userId: string; name: string; code: string; year: number; grade: string | null; entitled: number; carried: number; carryEnd: string | null; used: number; usedBefore: number; adjust: number; adjustReason: string; left: number }

const days = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/** CC05 «Phép năm» of the Khối's HCNS app: each person's annual leave for a year, counted as the person sees it when filing (NQ-01 Điều 4). */
export function LeaveScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const now = new Date(Date.now() + 7 * 3_600_000).getUTCFullYear();
  const [year, setYear] = useState(now);
  const { data, reload } = useData<{ year: number; rows: Balance[] }>(`/api/staff/leave-balances?year=${year}`);
  const [fixing, setFixing] = useState<Balance | null>(null);
  const rows = data?.rows ?? [];
  const cols: Column<Balance>[] = [
    { id: 'name', header: 'Nhân viên', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div>{r.code && <div className="text-xs text-muted">{r.code}</div>}</div>, value: (r) => `${r.name} ${r.code}` },
    { id: 'year', header: 'Năm', kind: 'number', value: (r) => String(r.year) },
    { id: 'carried', header: 'Tồn đầu kỳ', kind: 'number', cell: (r) => <div>{days(r.carried)}{r.carryEnd && r.carried > 0 && <div className="text-xs text-muted">dùng đến {vnDate(r.carryEnd)}</div>}</div>, value: (r) => r.carried },
    { id: 'entitled', header: 'Phép được hưởng (tự tính)', kind: 'number', value: (r) => days(r.entitled) },
    { id: 'before', header: 'Đã nghỉ trước khi dùng phần mềm', kind: 'number', value: (r) => (r.usedBefore ? days(r.usedBefore) : '—') },
    { id: 'adjust', header: 'Điều chỉnh khác (+/−)', kind: 'number', cell: (r) => (r.adjust ? <span title={r.adjustReason}>{r.adjust > 0 ? '+' : ''}{days(r.adjust)}</span> : '—'), value: (r) => r.adjust },
    { id: 'used', header: 'Đã dùng', kind: 'number', value: (r) => days(r.used) },
    { id: 'left', header: 'Còn lại', kind: 'number', cell: (r) => <span className={r.left < 0 ? 'font-semibold text-danger' : 'font-semibold text-navy'}>{days(r.left)}</span>, value: (r) => r.left },
    { id: 'use', header: 'Sử dụng phép', kind: 'status', cell: (r) => (r.left < 0 ? <Badge tone="danger">Nghỉ quá phép</Badge> : r.left === 0 ? <Badge tone="neutral">Hết phép</Badge> : <Badge tone="success">Được dùng</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <>
        {canEdit && <RowAction label="Chỉnh phép" icon={<SlidersHorizontal />} onClick={() => setFixing(r)} />}
        <RowAction label="Mở hồ sơ" icon={<UserRound />} onClick={() => router.push(`/ho-so-nhan-su/${r.userId}`)} />
      </>
    ) },
  ];
  const all = data?.rows ?? [];
  return (
    <>
      <PageHeader
        title="Phép năm"
        description={data && `${data.rows.length} dòng phép`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select className="w-32" value={String(year)} onChange={(v) => setYear(Number(v))} options={[now - 1, now, now + 1].map((y) => ({ value: String(y), label: `Năm ${y}` }))} />
            {data && <Button size="sm" onClick={() => downloadXlsx(`Phep-nam-${year}`, ['Mã NV', 'Nhân viên', 'Năm', 'Tồn đầu kỳ', 'Phép được hưởng', 'Đã dùng', 'Còn lại'], all.map((r) => [r.code, r.name, r.year, r.carried, r.entitled, r.used, r.left]))}><FileDown />Xuất Excel</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          {fixing && <FixDialog row={fixing} onClose={() => setFixing(null)} onSaved={() => { setFixing(null); reload(); }} />}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={rows} paging="local" rowKey={(r) => r.userId} onRowClick={(r) => router.push(`/ho-so-nhan-su/${r.userId}`)} emptyText="Không có ai" />
        </>
      )}
    </>
  );
}

function FixDialog({ row, onClose, onSaved }: { row: Balance; onClose: () => void; onSaved: () => void }) {
  const [usedBefore, setUsedBefore] = useState(String(row.usedBefore));
  const [adjust, setAdjust] = useState(String(row.adjust));
  const [reason, setReason] = useState(row.adjustReason);
  const [busy, setBusy] = useState(false);
  const num = (v: string) => Number(v.replace(',', '.'));
  const ok = !Number.isNaN(num(usedBefore)) && !Number.isNaN(num(adjust)) && (num(adjust) === 0 || reason.trim().length > 0);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/staff/${row.userId}/leave-adjustments/${row.year}`, { method: 'PUT', body: { usedBefore: num(usedBefore), adjust: num(adjust), reason } });
      toast.success('Đã chỉnh phép');
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Chỉnh phép ${row.year} · ${row.name}`} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Đã nghỉ trước khi dùng phần mềm (ngày)" htmlFor="before"><Input id="before" inputMode="decimal" value={usedBefore} onChange={(e) => setUsedBefore(e.target.value)} /></Field>
          <Field label="Điều chỉnh khác (+/−, ngày)" htmlFor="adjust"><Input id="adjust" inputMode="decimal" value={adjust} onChange={(e) => setAdjust(e.target.value)} /></Field>
        </div>
        <Field label="Lý do điều chỉnh" htmlFor="reason"><Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </DialogContent>
    </Dialog>
  );
}
