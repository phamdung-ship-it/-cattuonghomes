'use client';

import { api, Badge, Button, Checkbox, CheckMark, confirm, DataTable, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, useData } from '@home/ui';
import { CheckCircle2, Clock, FilePen, Megaphone, PenLine, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { BULLETIN_TONE } from '@/lib/bulletins';
import { run } from '@/lib/legal-office';
import { numbered, useQuickFind } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';

interface Row {
  id: string; code: string; title: string; status: string; statusLabel: string; version: number; items: number; drafts: number; publishedAt: string | null; createdAt: string;
  returned: boolean; reads: number; recipients: number; createdBy: string;
}
type Filter = 'all' | 'DRAFT' | 'PENDING' | 'APPROVED' | 'PUBLISHED' | 'returned';

/** Legal spec v3 §1 «Quản lý bản tin»: Pháp chế's issues from draft to published, with how many have read each. */
export function ManageScreen() {
  const router = useRouter();
  const { data, reload } = useData<{ items: Row[] }>('/api/legal/bulletins?manage=1');
  const [filter, setFilter] = useState<Filter>('all');
  const [composing, setComposing] = useState(false);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => (filter === 'all' ? true : filter === 'returned' ? r.returned : r.status === filter)), [data, filter]);
  const find = useQuickFind(rows);
  if (!data) return <><PageHeader title="Quản lý bản tin" /><Skeleton className="h-96" /></>;
  const pick = (f: Filter) => setFilter((cur) => (cur === f ? 'all' : f));
  const count = (s: string) => data.items.filter((r) => r.status === s).length;
  const open = (r: Row) => router.push(r.status === 'DRAFT' ? `/ban-tin-phap-luat/quan-ly/${r.id}` : `/ban-tin-phap-luat/${r.id}`);
  const remove = async (r: Row) => {
    if (!(await confirm(r.title, { title: 'Xoá bản tin nháp?', confirmLabel: 'Xoá', danger: true }))) return;
    if (await run(() => api(`/api/legal/bulletins/${r.id}`, { method: 'DELETE' }), 'Đã xoá.')) reload();
  };
  return (
    <>
      <PageHeader title="Quản lý bản tin" actions={<Button size="sm" variant="primary" onClick={() => setComposing(true)}><Plus />Lập bản tin</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatCard label="Bản nháp" value={String(count('DRAFT'))} icon={FilePen} tone="neutral" onClick={() => pick('DRAFT')} active={filter === 'DRAFT'} />
        <StatCard label="Bị trả lại" value={String(data.items.filter((r) => r.returned).length)} icon={Undo2} tone="danger" onClick={() => pick('returned')} active={filter === 'returned'} />
        <StatCard label="Chờ duyệt" value={String(count('PENDING'))} icon={Clock} tone="warning" onClick={() => pick('PENDING')} active={filter === 'PENDING'} />
        <StatCard label="Đã duyệt, chờ phát hành" value={String(count('APPROVED'))} icon={Send} tone="info" onClick={() => pick('APPROVED')} active={filter === 'APPROVED'} />
        <StatCard label="Đã phát hành" value={String(count('PUBLISHED'))} icon={CheckCircle2} tone="success" onClick={() => pick('PUBLISHED')} active={filter === 'PUBLISHED'} />
      </div>
      <DataTable
        rows={find.rows}
        search={find.search}
        rowKey={(r) => r.id}
        paging="local"
        onRowClick={open}
        emptyText="Chưa có bản tin nào"
        emptyAction={<Button size="sm" variant="primary" onClick={() => setComposing(true)}><Plus />Lập bản tin</Button>}
        columns={numbered(find.rows ?? [], [
          { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
          { id: 'title', header: 'Tiêu đề', cell: (r) => <div className="min-w-0"><div className="font-medium text-navy">{r.title}</div>{r.version > 1 && <div className="text-xs text-muted">Đính chính, bản {r.version}</div>}</div>, value: (r) => r.title },
          { id: 'items', header: 'Văn bản', kind: 'number', value: (r) => r.items + r.drafts },
          { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => r.statusLabel, cell: (r) => <Badge tone={r.returned && r.status === 'DRAFT' ? 'danger' : BULLETIN_TONE[r.status]}>{r.returned && r.status === 'DRAFT' ? 'Bị trả lại' : r.statusLabel}</Badge> },
          { id: 'reads', header: 'Đã xem', value: (r) => (r.publishedAt ? `${r.reads}/${r.recipients}` : null) },
          { id: 'by', header: 'Người lập', value: (r) => r.createdBy },
          { id: 'on', header: 'Phát hành / tạo', kind: 'date', value: (r) => (r.publishedAt ?? r.createdAt).slice(0, 10) },
          {
            id: 'act', header: '', kind: 'actions', cell: (r) => (
              <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                {r.status === 'DRAFT' ? <RowAction label="Biên tập" icon={<PenLine />} onClick={() => open(r)} /> : r.status === 'APPROVED' ? <RowAction label="Phát hành" icon={<Send />} onClick={() => open(r)} /> : <RowAction label="Xem" icon={<Megaphone />} onClick={() => open(r)} />}
                {r.status === 'DRAFT' && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(r)} />}
              </span>
            ),
          },
        ])}
      />
      {composing && <ComposeSheet onClose={() => setComposing(false)} onDone={(id) => router.push(`/ban-tin-phap-luat/quan-ly/${id}`)} />}
    </>
  );
}

interface Candidate { kind: 'CHANGE' | 'LAW' | 'DRAFT'; id: string; number: string; title: string; issuedOn: string | null; effectiveOn: string | null; verified: boolean; used: boolean; marked?: boolean; field: string; watched: boolean }
const SOURCE: Record<Candidate['kind'], string> = { CHANGE: 'Văn bản mới phát hiện', LAW: 'Tra cứu pháp luật', DRAFT: 'Dự thảo' };
const MAX = 15;

/** Pick the texts of a new issue; the API writes each up from what Pháp chế already recorded about it. */
function ComposeSheet({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [days, setDays] = useState('30');
  const { data } = useData<{ items: Candidate[] }>(`/api/legal/bulletins/candidates?days=${days}`);
  const [everyField, setEveryField] = useState(false);
  const [title, setTitle] = useState('');
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = (data?.items ?? []).filter((c) => everyField || c.watched);
  // Drafts Pháp chế marked for the newsletter start ticked.
  const picked = chosen ?? new Set((data?.items ?? []).filter((c) => c.marked).map((c) => `${c.kind}:${c.id}`));
  const toggle = (c: Candidate) => setChosen(() => { const n = new Set(picked); const k = `${c.kind}:${c.id}`; if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const ids = (k: Candidate['kind']) => [...picked].filter((x) => x.startsWith(`${k}:`)).map((x) => x.slice(k.length + 1));
  const texts = ids('CHANGE').length + ids('LAW').length;
  const create = async () => {
    setBusy(true);
    let id = '';
    const ok = await run(async () => { id = (await api<{ id: string }>('/api/legal/bulletins', { method: 'POST', body: { title, lawChangeIds: ids('CHANGE'), lawIds: ids('LAW'), draftIds: ids('DRAFT') } })).id; }, 'Đã lập bản tin nháp.');
    setBusy(false);
    if (ok) onDone(id);
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title="Lập bản tin pháp luật" size="lg" footer={<Button variant="primary" disabled={busy || !picked.size || texts > MAX} onClick={create}>{busy ? 'Đang lập…' : `Lập bản tin (${picked.size})`}</Button>}>
        <div className="mb-3 grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label="Văn bản trong" htmlFor="c-d"><Select id="c-d" value={days} options={[{ value: '7', label: '7 ngày' }, { value: '30', label: '30 ngày' }, { value: '90', label: '90 ngày' }, { value: '365', label: '1 năm' }]} onChange={(v) => { setDays(v); setChosen(null); }} /></Field>
          <Field label="Tiêu đề" htmlFor="c-t"><Input id="c-t" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Để trống: Bản tin pháp luật ngày hôm nay" /></Field>
        </div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <Checkbox checked={everyField} onChange={setEveryField}>Cả lĩnh vực không theo dõi</Checkbox>
          <span className={texts > MAX ? 'text-sm text-danger' : 'text-sm text-muted'}>{texts}/{MAX} văn bản</span>
        </div>
        {!data ? <Skeleton className="h-64" /> : !shown.length ? <p className="py-6 text-center text-sm text-muted">Không có văn bản mới trong khoảng này.</p> : (
          <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {shown.map((c) => {
              const on = picked.has(`${c.kind}:${c.id}`);
              return (
                <button key={`${c.kind}:${c.id}`} type="button" onClick={() => toggle(c)} className="flex items-start gap-3 px-3 py-2 text-left hover:bg-primary-soft">
                  <CheckMark checked={on} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-navy">{c.number ? `${c.number} · ` : ''}{c.title}</span>
                    <span className="block text-xs text-muted">{[SOURCE[c.kind], c.field || 'chưa phân loại lĩnh vực', c.kind === 'DRAFT' ? c.effectiveOn && `góp ý đến ${vnDate(c.effectiveOn)}` : c.effectiveOn && `hiệu lực ${vnDate(c.effectiveOn)}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {!c.verified && <Badge tone="warning">Chưa xác minh</Badge>}
                    {c.used && <Badge tone="neutral">Đã lên bản tin</Badge>}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
