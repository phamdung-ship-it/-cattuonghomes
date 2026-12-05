'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, fold, Input, PageHeader, RowAction, Skeleton, SuggestInput, useData } from '@home/ui';
import { BookOpenCheck, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { run } from '@/lib/legal-office';
import { numbered } from '@/lib/legal-table';

interface Row { code: string; name: string; hasLogo: boolean; docCode: string; fullName: string; address: string; taxCode: string; phone: string; email: string; slogan: string; place: string; confirmed: boolean }
type Form = Omit<Row, 'code' | 'name' | 'confirmed' | 'hasLogo'>;
const PLACES = ['Hà Nội', 'Hưng Yên', 'Bắc Ninh', 'Hải Phòng', 'TP. Hồ Chí Minh', 'Đà Nẵng'];

/** SCR-P02-13 «Nhận diện & sổ số»: what each legal entity prints at the head of its documents, and its code in letter numbers. */
export function LetterheadsScreen({ register }: { register: boolean }) {
  const router = useRouter();
  const { data, reload } = useData<{ canEdit: boolean; items: Row[] }>('/api/legal/letterheads');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Row | null>(null);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => !q || fold(`${r.docCode} ${r.name} ${r.fullName} ${r.taxCode}`).includes(fold(q))), [data, q]);
  if (!data) return <><PageHeader title="Nhận diện & sổ số" /><Skeleton className="h-96" /></>;
  return (
    <>
      <PageHeader title="Nhận diện & sổ số" description="Thông tin in ở đầu trang mọi văn bản và mã ký hiệu trong số văn bản. Pháp nhân «gợi ý tự động» cần kiểm và lưu trước khi dùng."
        actions={register ? <Button size="sm" onClick={() => router.push('/van-thu?tab=register')}><BookOpenCheck />Mở sổ số</Button> : undefined} />
      <DataTable
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, pháp nhân, mã số thuế…' }}
        rows={rows}
        rowKey={(r) => r.code}
        paging="local"
        onRowClick={data.canEdit ? setEditing : undefined}
        emptyText="Chưa có pháp nhân"
        columns={numbered(rows, [
          { id: 'docCode', header: 'Mã ký hiệu', kind: 'code', value: (r) => r.docCode },
          { id: 'name', header: 'Pháp nhân', value: (r) => r.name },
          { id: 'fullName', header: 'Tên in trên văn bản', value: (r) => r.fullName },
          { id: 'taxCode', header: 'Mã số thuế', value: (r) => r.taxCode },
          { id: 'address', header: 'Địa chỉ', value: (r) => r.address },
          { id: 'logo', header: 'Logo', kind: 'status', value: (r) => (r.hasLogo ? 'Có' : 'Chưa có'), cell: (r) => <Badge tone={r.hasLogo ? 'success' : 'neutral'}>{r.hasLogo ? 'Có' : 'Chưa có'}</Badge> },
          { id: 'state', header: 'Trạng thái', kind: 'status', value: (r) => (r.confirmed ? 'Đã xác nhận' : 'Gợi ý tự động'), cell: (r) => <Badge tone={r.confirmed ? 'success' : 'warning'}>{r.confirmed ? 'Đã xác nhận' : 'Gợi ý tự động'}</Badge> },
          ...(data.canEdit ? [{ id: 'act', header: 'Thao tác', kind: 'actions' as const, cell: (r: Row) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} /></span> }] : []),
        ])}
      />
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>{editing && <LetterheadForm row={editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
    </>
  );
}

function LetterheadForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [f, setF] = useState<Form>({ docCode: row.docCode, fullName: row.fullName, address: row.address, taxCode: row.taxCode, phone: row.phone, email: row.email, slogan: row.slogan, place: row.place });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: k === 'docCode' ? v.toUpperCase() : v }));
  const save = async () => {
    setBusy(true);
    if (await run(() => api(`/api/legal/letterheads/${row.code}`, { method: 'PUT', body: f }), 'Đã lưu nhận diện pháp nhân.')) onDone();
    setBusy(false);
  };
  return (
    <DialogContent title={`Nhận diện — ${row.name}`} description="Đổi mã ký hiệu chỉ áp dụng cho số cấp từ nay; số đã cấp giữ nguyên." size="lg"
      footer={<Button variant="primary" disabled={busy || f.docCode.trim().length < 2 || f.fullName.trim().length < 3} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã ký hiệu (trong số văn bản)" htmlFor="lh-c"><Input id="lh-c" value={f.docCode} onChange={(e) => set('docCode')(e.target.value)} /></Field>
        <Field label="Địa danh (dòng ngày tháng)" htmlFor="lh-p"><SuggestInput id="lh-p" value={f.place} options={PLACES} onChange={set('place')} /></Field>
        <div className="sm:col-span-2"><Field label="Tên đầy đủ in trên văn bản" htmlFor="lh-n"><Input id="lh-n" value={f.fullName} onChange={(e) => set('fullName')(e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Địa chỉ" htmlFor="lh-a"><Input id="lh-a" value={f.address} onChange={(e) => set('address')(e.target.value)} /></Field></div>
        <Field label="Mã số thuế" htmlFor="lh-t"><Input id="lh-t" value={f.taxCode} onChange={(e) => set('taxCode')(e.target.value)} /></Field>
        <Field label="Điện thoại" htmlFor="lh-ph"><Input id="lh-ph" value={f.phone} onChange={(e) => set('phone')(e.target.value)} /></Field>
        <Field label="Email" htmlFor="lh-e"><Input id="lh-e" type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} /></Field>
        <Field label="Slogan chân trang" htmlFor="lh-s"><Input id="lh-s" value={f.slogan} onChange={(e) => set('slogan')(e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="Logo (ảnh PNG hoặc JPG, in ở đầu trang; chưa có thì văn bản để trống ô logo)" htmlFor="lh-logo"><Attachments ownerType="entitylogo" ownerId={row.code} canEdit /></Field></div>
      </div>
    </DialogContent>
  );
}
