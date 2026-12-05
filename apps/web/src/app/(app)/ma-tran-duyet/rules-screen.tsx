'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export interface Rule {
  code: string;
  name: string;
  percentBase: string | null;
  active: boolean;
  tiers: { id: string; maxAmount: string | null; maxPercent: string | null; eitherLimit: boolean; steps: string[] }[];
  standIns?: { positionCode: string; standInCode: string }[];
}

const COLUMNS: Column<Rule>[] = [
  { id: 'name', header: 'Loại chứng từ', sortable: true, value: (r) => r.name },
  { id: 'tiers', header: 'Số bậc', kind: 'number', value: (r) => r.tiers.length },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (r) => <ActiveBadge active={r.active} /> },
];

export function RulesScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const list = useList<Rule>('/api/approval-rules', { id: 'code', dir: 'asc' }, {}, { active: ['true'] });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ code: '', name: '' });
  return (
    <>
      <PageHeader title="Ma trận phê duyệt" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: (r) => router.push(`/ma-tran-duyet/${r.code}`), onDelete: (r) => api(`/api/approval-rules/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá loại chứng từ ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(r) => r.code}
        loading={list.loading}
        onRowClick={(r) => router.push(`/ma-tran-duyet/${r.code}`)}
        search={{ ...list.search, placeholder: 'Tìm mã, loại chứng từ…' }}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setAdding(true)}><Plus />Thêm loại chứng từ</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có loại chứng từ nào"
      />
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && (
          <RecordSheet
            title="Thêm loại chứng từ"
            canSave={!!form.code.trim() && !!form.name.trim()}
            onSave={() => api('/api/approval-rules', { method: 'POST', body: { ...form, tiers: [{ steps: ['HOME-BOD-01'] }] } })}
            saved="Đã thêm, hãy đặt các bậc duyệt"
            onDone={() => router.push(`/ma-tran-duyet/${form.code.trim().toUpperCase()}`)}
          >
            <Field label="Mã" htmlFor="code"><Input id="code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="VD: PAYMENT" /></Field>
            <Field label="Tên loại chứng từ" htmlFor="name"><Input id="name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
          </RecordSheet>
        )}
      </Sheet>
    </>
  );
}
