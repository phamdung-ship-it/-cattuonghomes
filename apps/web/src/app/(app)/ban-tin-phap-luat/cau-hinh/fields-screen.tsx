'use client';

import { api, Badge, Button, Checkbox, DataTable, Dialog, DialogContent, Field, MultiSelect, PageHeader, RowAction, Select, Skeleton, StatCard, Textarea, useData, type Option, type Tone } from '@home/ui';
import { Eye, EyeOff, Flame, Pencil, Radar } from 'lucide-react';
import { useMemo, useState } from 'react';
import { run } from '@/lib/legal-office';
import { ScanPanel } from '@/lib/legal-scan';

interface Row { code: string; name: string; watched: boolean; importance: string; departments: string[]; keywords: string[]; drafts: number; changes: number }
interface Data { importance: Record<string, string>; departments: Option[]; items: Row[] }
const TONE: Record<string, Tone> = { HIGH: 'danger', MEDIUM: 'info', LOW: 'neutral' };

/** Legal spec v3 §1 «Cấu hình theo dõi»: which fields are watched, how much each matters, who must hear, and its keywords. */
export function FieldsScreen() {
  const { data, reload } = useData<Data>('/api/legal/fields');
  const [filter, setFilter] = useState<'all' | 'watched' | 'high'>('all');
  const [editing, setEditing] = useState<Row | null>(null);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => (filter === 'watched' ? r.watched : filter === 'high' ? r.importance === 'HIGH' : true)), [data, filter]);
  if (!data) return <><PageHeader title="Cấu hình theo dõi" /><Skeleton className="h-96" /></>;
  const dept = (codes: string[]) => codes.map((c) => data.departments.find((d) => d.value === c)?.label ?? c).join(', ');
  const save = async (r: Row, patch: Partial<Row>) => {
    const next = { ...r, ...patch };
    return run(() => api(`/api/legal/fields/${r.code}`, { method: 'PUT', body: { watched: next.watched, importance: next.importance, departments: next.departments, keywords: next.keywords } }), 'Đã lưu.');
  };
  const pick = (f: typeof filter) => setFilter((cur) => (cur === f ? 'all' : f));
  return (
    <>
      <PageHeader title="Cấu hình theo dõi" description="Lĩnh vực theo dõi, mức quan trọng, bộ phận chịu tác động; nguồn và lịch quét" />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <div className="min-w-0">
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Lĩnh vực đang theo dõi" value={`${data.items.filter((r) => r.watched).length}/${data.items.length}`} icon={Radar} tone="info" onClick={() => pick('watched')} active={filter === 'watched'} />
        <StatCard label="Mức quan trọng cao" value={String(data.items.filter((r) => r.importance === 'HIGH').length)} icon={Flame} tone="danger" onClick={() => pick('high')} active={filter === 'high'} />
      </div>
      {/* short list: the fixed catalogue of about twenty fields of law */}
      <DataTable
        rows={rows}
        rowKey={(r) => r.code}
        onRowClick={setEditing}
        emptyText="Không có lĩnh vực"
        columns={[
          { id: 'name', header: 'Lĩnh vực', cell: (r) => <div className={r.watched ? '' : 'text-muted'}><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.keywords.slice(0, 4).join(', ')}{r.keywords.length > 4 ? '…' : ''}</div></div>, value: (r) => r.name },
          { id: 'watched', header: 'Theo dõi', kind: 'status', value: (r) => (r.watched ? 'Theo dõi' : 'Không theo dõi'), cell: (r) => <Badge tone={r.watched ? 'success' : 'neutral'}>{r.watched ? 'Theo dõi' : 'Không theo dõi'}</Badge> },
          { id: 'importance', header: 'Mức quan trọng', kind: 'status', value: (r) => data.importance[r.importance], cell: (r) => <Badge tone={TONE[r.importance]}>{data.importance[r.importance]}</Badge> },
          { id: 'departments', header: 'Bộ phận chịu tác động', value: (r) => dept(r.departments) },
          { id: 'count', header: 'Văn bản', kind: 'number', value: (r) => r.drafts + r.changes },
          {
            id: 'act', header: '', kind: 'actions', cell: (r) => (
              <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                <RowAction label={r.watched ? 'Thôi theo dõi' : 'Theo dõi'} icon={r.watched ? <EyeOff /> : <Eye />} onClick={async () => (await save(r, { watched: !r.watched })) && reload()} />
                <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} />
              </span>
            ),
          },
        ]}
      />
      </div>
      <ScanPanel canScan />
      </div>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <FieldForm row={editing} meta={data} onSave={async (patch) => { if (await save(editing, patch)) { setEditing(null); reload(); } }} />}
      </Dialog>
    </>
  );
}

function FieldForm({ row, meta, onSave }: { row: Row; meta: Data; onSave: (patch: Partial<Row>) => Promise<void> }) {
  const [watched, setWatched] = useState(row.watched);
  const [importance, setImportance] = useState(row.importance);
  const [departments, setDepartments] = useState(row.departments);
  const [keywords, setKeywords] = useState(row.keywords.join('\n'));
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent title={row.name} size="md" footer={<Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); await onSave({ watched, importance, departments, keywords: keywords.split('\n').map((k) => k.trim()).filter(Boolean) }); setBusy(false); }}>Lưu</Button>}>
      <div className="grid gap-3">
        <Checkbox checked={watched} onChange={setWatched}>Theo dõi lĩnh vực này</Checkbox>
        <Field label="Mức quan trọng" htmlFor="f-i"><Select id="f-i" value={importance} options={Object.entries(meta.importance).map(([value, label]) => ({ value, label }))} onChange={setImportance} /></Field>
        <Field label="Bộ phận chịu tác động" htmlFor="f-d"><MultiSelect id="f-d" value={departments} options={meta.departments} onChange={setDepartments} /></Field>
        <Field label="Từ khoá (mỗi dòng một cụm)" htmlFor="f-k"><Textarea id="f-k" rows={6} value={keywords} onChange={(e) => setKeywords(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
