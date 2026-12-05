'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Textarea, useList, type Column, type Page } from '@home/ui';
import { ExternalLink, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { APPROVAL, DISCIPLINE, options } from '@/lib/design-track';
import { vnDate } from '@/lib/schedule';

interface Set { id: string; code: string; version: number; name: string; scope: string; projectCode: string | null; discipline: string; workType: string; status: string; validFrom: string | null; rules: number; targets: number; estimates: number }
interface List extends Page<Set> { canEdit: boolean; canApprove: boolean }
export const SCOPE: Record<string, string> = { SHARED: 'Dùng chung', PROJECT: 'Riêng dự án' };

/** SCR-T3-17 «Quy tắc ghép khối lượng»: sets that map model elements to work items; an approved set is locked. */
export function RuleSetsScreen() {
  const router = useRouter();
  const list = useList<Set, List>('/api/rule-sets', { id: 'code', dir: 'asc' });
  const [adding, setAdding] = useState(false);
  const open = (s: Set) => router.push(`/du-toan/quy-tac-ghep/${s.id}`);
  const columns: Column<Set>[] = [
    { id: 'code', header: 'Bộ quy tắc', sortable: true, cell: (s) => <div className="min-w-0"><div className="truncate font-medium text-navy">{s.name}</div><div className="text-xs text-muted">{s.code}</div></div> },
    { id: 'scope', header: 'Phạm vi', value: (s) => (s.scope === 'PROJECT' ? `Dự án ${s.projectCode ?? ''}` : SCOPE.SHARED) },
    { id: 'discipline', header: 'Bộ môn', value: (s) => DISCIPLINE[s.discipline] ?? (s.discipline || null) },
    { id: 'rules', header: 'Số quy tắc', kind: 'number', value: (s) => s.rules },
    { id: 'targets', header: 'Công tác đích', kind: 'number', value: (s) => s.targets },
    { id: 'valid', header: 'Hiệu lực', kind: 'date', value: (s) => (s.validFrom ? vnDate(s.validFrom.slice(0, 10)) : null) },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (s) => s.version },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge tone={APPROVAL[s.status]?.tone ?? 'neutral'}>{APPROVAL[s.status]?.label ?? s.status}</Badge> },
    { id: 'estimates', header: 'Số dự toán đã dùng', kind: 'number', value: (s) => s.estimates || null },
    { id: 'act', header: '', kind: 'actions', cell: (s) => <RowAction label="Mở bộ quy tắc" icon={<ExternalLink />} onClick={() => open(s)} /> },
  ];
  return (
    <>
      <PageHeader title="Quy tắc ghép khối lượng" actions={list.data?.canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Thêm bộ quy tắc</Button>} />
      <DataTable columns={columns} rows={list.rows} rowKey={(s) => s.id} loading={list.loading} onRowClick={open}
        search={{ ...list.search, placeholder: 'Tìm tên, mã bộ…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: Object.entries(APPROVAL).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
          { id: 'discipline', label: 'Bộ môn', options: options(DISCIPLINE), ...list.filter('discipline') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có bộ quy tắc" />
      <Sheet open={adding} onOpenChange={setAdding}>{adding && <SetForm sets={list.rows ?? []} onDone={(id) => { setAdding(false); if (id) router.push(`/du-toan/quy-tac-ghep/${id}`); }} />}</Sheet>
    </>
  );
}

function SetForm({ sets, onDone }: { sets: Set[]; onDone: (id?: string) => void }) {
  const [f, setF] = useState({ name: '', scope: 'SHARED', discipline: '', description: '', copyFrom: '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet title="Thêm bộ quy tắc" canSave={!!f.name.trim()} saved="Đã tạo bộ nháp" onDone={(r) => onDone((r as { id: string }).id)}
      onSave={() => api<{ id: string }>('/api/rule-sets', { method: 'POST', body: { ...f, copyFrom: f.copyFrom || undefined } })}>
      <Field label="Tên bộ quy tắc" htmlFor="rs-name"><Input id="rs-name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phạm vi" htmlFor="rs-scope"><Select id="rs-scope" value={f.scope} options={options(SCOPE)} onChange={(v) => set('scope', v)} /></Field>
        <Field label="Bộ môn" htmlFor="rs-disc"><Select id="rs-disc" value={f.discipline || undefined} options={options(DISCIPLINE)} onChange={(v) => set('discipline', v)} placeholder="Chọn bộ môn" /></Field>
      </div>
      <Field label="Sao từ bộ có sẵn" htmlFor="rs-copy"><Select id="rs-copy" value={f.copyFrom || undefined} options={sets.map((s) => ({ value: s.id, label: `${s.code} v${s.version} · ${s.name}` }))} onChange={(v) => set('copyFrom', v)} placeholder="Bộ trống" /></Field>
      <Field label="Mô tả" htmlFor="rs-desc"><Textarea id="rs-desc" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
    </RecordSheet>
  );
}
