'use client';

import { api, Badge, Button, DataTable, Field, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, useList, withRowActions, type Column, type Page } from '@home/ui';
import { CircleCheck, FilePen, Hourglass, Plus, ShieldCheck, SquarePen, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { amount, fiscalYearOf, fiscalYearOptions, PLAN_STATUS, thisMonth, type PlanStatus } from '@/lib/finance';
import { useEntities } from '@/lib/loans';

export interface AnnualRow {
  id: string; code: string; entityCode: string; entityName: string; fiscalYear: number; version: number; note: string; status: PlanStatus; waitingOn: { label: string } | null;
  totals: { cashIn: string; cashOut: string; net: string; closing: string; revenue: string; profit: string; difference: string };
}
interface List extends Page<AnnualRow> { counts: Record<PlanStatus, number>; canEdit: boolean }

const ICON = { DRAFT: FilePen, CONTROL: ShieldCheck, APPROVAL: Hourglass, APPROVED: CircleCheck, REJECTED: XCircle };

/** FIN-AN01 «KH năm từng đơn vị»: each legal entity's plan for the fiscal year, in versions, controlled then approved. */
export function AnnualPlansScreen() {
  const router = useRouter();
  const [year, setYear] = useState(String(fiscalYearOf(thisMonth())));
  const [entity, setEntity] = useState('');
  const [status, setStatus] = useState<PlanStatus | ''>('');
  const [creating, setCreating] = useState(false);
  const entities = useEntities();
  const list = useList<AnnualRow, List>('/api/finance/annual-plans', { id: 'entity', dir: 'asc' }, { year, entity: entity || undefined, status: status || undefined });
  const d = list.data;
  const open = (r: AnnualRow) => router.push(`/ke-hoach-nam/${r.id}`);
  const columns: Column<AnnualRow>[] = [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (r) => r.code },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entityName },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (r) => `v${r.version}` },
    { id: 'in', header: 'Tổng dòng thu', kind: 'number', value: (r) => amount(r.totals.cashIn) },
    { id: 'out', header: 'Tổng dòng chi', kind: 'number', value: (r) => amount(r.totals.cashOut) },
    { id: 'closing', header: 'Tiền cuối kỳ', kind: 'number', value: (r) => amount(r.totals.closing) },
    { id: 'profit', header: 'Lợi nhuận sau thuế', kind: 'number', value: (r) => amount(r.totals.profit) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={PLAN_STATUS[r.status].tone}>{r.waitingOn ? `Chờ ${r.waitingOn.label}` : PLAN_STATUS[r.status].label}</Badge> },
    { id: 'open', header: '', kind: 'actions', cell: (r) => <RowAction label={r.status === 'DRAFT' || r.status === 'REJECTED' ? 'Sửa' : 'Xem'} icon={<SquarePen />} onClick={() => open(r)} /> },
  ];
  const editable = (r: AnnualRow) => r.status === 'DRAFT' || r.status === 'REJECTED';
  return (
    <>
      <PageHeader title="Kế hoạch tài chính năm từng đơn vị" actions={d?.canEdit && <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Lập kế hoạch năm</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Năm tài chính" htmlFor="year"><div className="w-48"><Select id="year" value={year} options={fiscalYearOptions()} onChange={setYear} /></div></Field>
        <Field label="Pháp nhân" htmlFor="entity"><div className="w-72"><Select id="entity" value={entity} options={[{ value: '', label: 'Tất cả pháp nhân' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {(Object.keys(PLAN_STATUS) as PlanStatus[]).map((s) => <StatCard key={s} label={PLAN_STATUS[s].label} value={String(d?.counts[s] ?? '…')} icon={ICON[s]} tone={PLAN_STATUS[s].tone} active={status === s} onClick={() => setStatus(status === s ? '' : s)} />)}
      </div>
      <DataTable
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: open, onDelete: (r) => api(`/api/finance/annual-plans/${r.id}`, { method: 'DELETE' }), deleteBlocked: (r) => (editable(r) ? undefined : 'Chỉ xoá được kế hoạch nháp hoặc bị từ chối'), deleteQuestion: (r) => `Xoá ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã hồ sơ, pháp nhân…' }}
        rowKey={(r) => r.id} onRowClick={open} emptyText="Chưa có kế hoạch năm nào. Bấm Lập kế hoạch năm để bắt đầu."
      />
      <Sheet open={creating} onOpenChange={setCreating}>{creating && <NewPlan year={year} entities={entities} onDone={(id) => router.push(`/ke-hoach-nam/${id}`)} />}</Sheet>
    </>
  );
}

function NewPlan({ year, entities, onDone }: { year: string; entities: { value: string; label: string }[]; onDone: (id: string) => void }) {
  const [f, setF] = useState({ entityCode: '', fiscalYear: year });
  return (
    <RecordSheet title="Lập kế hoạch năm" canSave={!!f.entityCode}
      onSave={() => api<{ id: string }>('/api/finance/annual-plans', { method: 'POST', body: { entityCode: f.entityCode, fiscalYear: Number(f.fiscalYear) } })}
      saved="Đã tạo, nhập số liệu từng biểu" onDone={(r) => onDone((r as { id: string }).id)}>
      <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} options={entities} placeholder="Chọn pháp nhân" onChange={(v) => setF((x) => ({ ...x, entityCode: v }))} /></Field>
      <Field label="Năm tài chính" htmlFor="fy"><Select id="fy" value={f.fiscalYear} options={fiscalYearOptions()} onChange={(v) => setF((x) => ({ ...x, fiscalYear: v }))} /></Field>
    </RecordSheet>
  );
}
