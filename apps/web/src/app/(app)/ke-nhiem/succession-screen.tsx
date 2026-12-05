'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, Dialog, DialogContent, Field, PageHeader, RowAction, Select, Skeleton, Textarea, toast, useData } from '@home/ui';
import { ScreenTabs } from '@/components/screen-tabs';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

type Readiness = 'NOW' | 'ONE_YEAR' | 'TWO_YEARS';
interface Candidate { id: string; userId: string; name: string; seat: string; readiness: Readiness; readinessLabel: string; note: string; score: number | null; scoreYear: number | null; verdict: string | null; idp: string | null; gone: boolean }
interface Seat { code: string; title: string; holder: string; candidates: Candidate[] }
interface Data { canEdit: boolean; readiness: { value: Readiness; label: string }[]; people: { value: string; label: string }[]; seats: Seat[] }
interface Editing { seat: Seat; candidate?: Candidate }

/** QT-NS-03 step 5: who could take over the director's and the heads' seats, beside their competency score and development plan. */
export function SuccessionScreen() {
  const { data, reload } = useData<Data>('/api/ops/succession');
  const [editing, setEditing] = useState<Editing | null>(null);
  const remove = async (c: Candidate) => {
    if (!(await confirm(`Bỏ ${c.name} khỏi danh sách kế nhiệm?`))) return;
    try { await api(`/api/ops/succession/${c.id}`, { method: 'DELETE' }); toast.success('Đã bỏ'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Kế nhiệm" />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-4">
          {data.seats.map((s) => (
            <Card key={s.code}>
              <CardHeader title={s.title} description={s.holder ? `Đang giữ: ${s.holder}` : 'Vị trí đang trống'} actions={data.canEdit && <Button size="sm" onClick={() => setEditing({ seat: s })}><Plus />Thêm người</Button>} />
              <CardContent>
                {/* short list: the few candidates lined up for one seat. */}
                <DataTable columns={[
                  { id: 'n', header: 'Người kế nhiệm', cell: (c) => (c.gone ? <span>{c.name} <Badge tone="danger">Đã nghỉ việc</Badge></span> : c.name) },
                  { id: 's', header: 'Vị trí hiện tại', value: (c) => c.seat },
                  { id: 'r', header: 'Mức sẵn sàng', value: (c) => c.readinessLabel },
                  { id: 'p', header: 'Điểm năng lực', kind: 'number', value: (c) => (c.score === null ? null : `${c.score.toLocaleString('vi-VN')}% (${c.scoreYear})`) },
                  { id: 'v', header: 'Kết luận', value: (c) => c.verdict },
                  { id: 'i', header: 'Kế hoạch phát triển', cell: (c) => <Link href={`/ho-so-nhan-su/${c.userId}?tab=idp`} className="text-link">{c.idp ?? (data.canEdit ? 'Lập kế hoạch' : 'Chưa có')}</Link> },
                  { id: 'o', header: 'Ghi chú', optional: true, value: (c) => c.note },
                  ...(data.canEdit ? [{ id: 'a', header: '', kind: 'actions' as const, cell: (c: Candidate) => <><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing({ seat: s, candidate: c })} /><RowAction label="Bỏ" icon={<Trash2 />} onClick={() => remove(c)} /></> }] : []),
                ]} rows={s.candidates} rowKey={(c) => c.id} emptyText="Chưa có người kế nhiệm" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && data && <CandidateForm data={data} editing={editing} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function CandidateForm({ data, editing, onDone }: { data: Data; editing: Editing; onDone: () => void }) {
  const c = editing.candidate;
  const [userId, setUser] = useState(c?.userId ?? '');
  const [readiness, setReadiness] = useState<Readiness>(c?.readiness ?? 'ONE_YEAR');
  const [note, setNote] = useState(c?.note ?? '');
  const [busy, setBusy] = useState(false);
  const taken = new Set(editing.seat.candidates.map((x) => x.userId));
  const people = c ? data.people.filter((p) => p.value === c.userId) : data.people.filter((p) => !taken.has(p.value));
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/ops/succession', { method: 'PUT', body: { positionCode: editing.seat.code, userId, readiness, note } });
      toast.success('Đã lưu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <DialogContent title={`Kế nhiệm ${editing.seat.title}`} footer={<Button variant="primary" disabled={busy || !userId} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người kế nhiệm" htmlFor="u"><Select id="u" value={userId} options={people} placeholder="Chọn người" onChange={setUser} /></Field>
        <Field label="Mức sẵn sàng" htmlFor="r"><Select id="r" value={readiness} options={data.readiness} onChange={(v) => setReadiness(v as Readiness)} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
