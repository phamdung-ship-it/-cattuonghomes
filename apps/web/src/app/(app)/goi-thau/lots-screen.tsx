'use client';

import { api, Badge, Button, DataTable, DatePicker, Field, Input, MoneyInput, PageHeader, RecordSheet, Sheet, useData, withRowActions, type Column } from '@home/ui';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { projectMonths, useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

export interface Lot {
  code: string; name: string; scope: string; dependency: string; startMonth: number; endMonth: number; budget: string | null;
  contractor: string | null; startOrderedOn: string | null;
  planDecisionRef: string | null; planDecidedOn: string | null; stepsDone: number;
}

const columnsFor = (t1: string | null | undefined): Column<Lot>[] => [
  { id: 'code', header: 'Mã gói', kind: 'code', value: (l) => l.code },
  { id: 'name', header: 'Tên gói thầu', value: (l) => l.name },
  { id: 'scope', header: 'Phạm vi', value: (l) => l.scope || null },
  { id: 'months', header: 'Thời gian', kind: 'code', value: (l) => projectMonths(t1, l.startMonth, l.endMonth) },
  { id: 'budget', header: 'Ngân sách', optional: true, kind: 'money', value: (l) => (l.budget === null ? null : Number(l.budget)) },
  { id: 'contractor', header: 'Nhà thầu', filter: true, optional: true, value: (l) => l.contractor },
  // Rule NT-01: a lot is only planned until its contractor selection plan is approved.
  { id: 'plan', header: 'Kế hoạch lựa chọn nhà thầu', kind: 'status', cell: (l) => (l.planDecisionRef ? <Badge tone="success">{l.planDecisionRef}</Badge> : <Badge tone="neutral">Dự kiến</Badge>) },
  { id: 'life', header: 'Vòng đời', kind: 'number', cell: (l) => <Link href={`/ho-so-goi-thau/${l.code}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{l.stepsDone}/15 bước</Link> },
  { id: 'start', header: 'Khởi công', filter: false, kind: 'status', cell: (l) => (l.startOrderedOn ? <Badge tone="success">{vnDate(l.startOrderedOn)}</Badge> : <Badge tone="neutral">Chưa phát lệnh</Badge>) },
];

/** The project's lots: each one is tendered, started by its own order and built under one main contract. */
export function LotsScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const path = project.code ? `/api/projects/${project.code}/lots` : null;
  const { data, loading, reload } = useData<Lot[]>(path);
  const [open, setOpen] = useState<Lot | 'new' | null>(null);
  const close = () => { setOpen(null); reload(); };
  return (
    <>
      <PageHeader title="Gói thầu" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />
      <ScreenTabs />
      {/* short list: a project has a handful of lots, nine for Đại Hưng Phát */}
      <DataTable
        columns={withRowActions(columnsFor(project.current?.t1On), canEdit, { onEdit: setOpen, onDelete: (l) => api(`${path}/${l.code}`, { method: 'DELETE' }), deleteQuestion: (l) => `Xoá gói ${l.code} cùng các việc của gói trong kế hoạch?`, deleteBlocked: (l) => (l.startOrderedOn ? 'Gói đã có lệnh khởi công' : l.contractor ? 'Gói đã có hợp đồng' : undefined), onDeleted: reload })}
        rows={data}
        rowKey={(l) => l.code}
        loading={loading}
        onRowClick={setOpen}
        actions={canEdit && project.code && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm gói thầu</Button>}
        emptyText="Dự án chưa có gói thầu nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && path && <LotForm path={path} row={open === 'new' ? null : open} next={`G${String((data?.length ?? 0) + 1).padStart(2, '0')}`} months={project.current?.months ?? null} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

const month = (v: string) => (v.trim() ? Number(v) : null);

export function LotForm({ path, row, next, months, readOnly, onDone }: { path: string; row: Lot | null; next: string; months: number | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({
    code: row?.code ?? next, name: row?.name ?? '', scope: row?.scope ?? '', dependency: row?.dependency ?? '',
    startMonth: row ? String(row.startMonth) : '1', endMonth: row ? String(row.endMonth) : String(months ?? 12),
    budget: row?.budget ? Math.round(Number(row.budget)) : null as number | null,
    planDecisionRef: row?.planDecisionRef ?? '', planDecidedOn: row?.planDecidedOn ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 3);
  const body = {
    name: form.name, scope: form.scope, dependency: form.dependency, startMonth: month(form.startMonth), endMonth: month(form.endMonth), budget: form.budget,
    ...(row && { planDecisionRef: form.planDecisionRef || null, planDecidedOn: form.planDecidedOn || null }),
  };
  return (
    <RecordSheet
      title={row ? `${row.code} · ${row.name}` : 'Thêm gói thầu'}
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.startMonth && !!form.endMonth && (!!row || !!form.code.trim())}
      onSave={() => (row ? api(`${path}/${row.code}`, { method: 'PATCH', body }) : api(path, { method: 'POST', body: { ...body, code: form.code } }))}
      saved={row ? 'Đã lưu gói thầu' : 'Đã thêm gói thầu'}
      onDelete={row && !row.startOrderedOn ? () => api(`${path}/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá gói ${row.code} cùng các việc của gói trong kế hoạch?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã gói" htmlFor="lot-code"><Input id="lot-code" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="G01" autoFocus /></Field>}
      <Field label="Tên gói thầu" htmlFor="lot-name"><Input id="lot-name" value={form.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} placeholder="VD: Thi công nhà OXH-01" /></Field>
      <Field label="Phạm vi" htmlFor="lot-scope"><Input id="lot-scope" value={form.scope} disabled={readOnly} onChange={(e) => set('scope', e.target.value)} placeholder="Các nhà, hạng mục gói này làm" /></Field>
      <Field label="Ràng buộc liên gói" htmlFor="lot-dep"><Input id="lot-dep" value={form.dependency} disabled={readOnly} onChange={(e) => set('dependency', e.target.value)} placeholder="VD: Cần điện G08 đợt 1 trước bàn giao" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Từ tháng thứ (tính từ ngày bắt đầu)" htmlFor="lot-from"><Input id="lot-from" inputMode="numeric" value={form.startMonth} disabled={readOnly} onChange={(e) => set('startMonth', digits(e.target.value))} /></Field>
        <Field label="Đến tháng thứ" htmlFor="lot-to"><Input id="lot-to" inputMode="numeric" value={form.endMonth} disabled={readOnly} onChange={(e) => set('endMonth', digits(e.target.value))} /></Field>
      </div>
      <Field label="Ngân sách" htmlFor="lot-budget"><MoneyInput id="lot-budget" value={form.budget} disabled={readOnly} onChange={(v) => set('budget', v)} /></Field>
      {row && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quyết định duyệt kế hoạch lựa chọn nhà thầu" htmlFor="lot-plan"><Input id="lot-plan" value={form.planDecisionRef} disabled={readOnly} onChange={(e) => set('planDecisionRef', e.target.value)} placeholder="Số quyết định" /></Field>
          <Field label="Ngày quyết định" htmlFor="lot-plan-on"><DatePicker id="lot-plan-on" value={form.planDecidedOn} disabled={readOnly} onChange={(v) => set('planDecidedOn', v)} clearable /></Field>
        </div>
      )}
    </RecordSheet>
  );
}
