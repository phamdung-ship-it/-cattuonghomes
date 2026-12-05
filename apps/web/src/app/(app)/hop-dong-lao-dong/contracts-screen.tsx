'use client';

import { Badge, Button, DataTable, Dialog, DialogContent, downloadXlsx, Field, PageHeader, RowAction, SearchSelect, Select, Skeleton, useData, type Column, type Tone } from '@home/ui';
import { FileDown, FilePlus2, Plus, TriangleAlert, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { loadPeople } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Contract {
  id: string; userId: string; name: string; code: string; kind: 'PROBATION' | 'FIXED' | 'INDEFINITE' | 'SERVICE'; number: string; signedOn: string; startsOn: string; endsOn: string | null; position: string;
  state: 'UPCOMING' | 'ACTIVE' | 'REPLACED' | 'LAPSED' | 'ENDED'; daysLeft: number | null; ending: boolean; legalEntityCode: string | null; legalEntity: string;
}

const KIND: Record<Contract['kind'], string> = { PROBATION: 'Thử việc', FIXED: 'Xác định thời hạn', INDEFINITE: 'Không xác định thời hạn', SERVICE: 'Dịch vụ, cộng tác' };
const STATE: Record<Contract['state'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Đang hiệu lực', tone: 'success' }, UPCOMING: { label: 'Chưa hiệu lực', tone: 'info' }, REPLACED: { label: 'Đã thay bằng HĐ mới', tone: 'neutral' },
  LAPSED: { label: 'Hết hạn', tone: 'danger' }, ENDED: { label: 'Đã chấm dứt', tone: 'neutral' },
};
const due = (c: Contract) => (c.state === 'LAPSED' ? { label: 'Quá hạn chưa tái ký', tone: 'danger' as Tone } : c.ending ? { label: 'Sắp hết hạn', tone: 'warning' as Tone } : null);

/** HD01–04 of the Khối's HCNS app: every labour contract, the ones running out first; a contract is written in the staff file. */
export function ContractsScreen() {
  const router = useRouter();
  const { data } = useData<Contract[]>('/api/staff/contracts');
  const [kind, setKind] = useState<string[]>([]);
  const [state, setState] = useState<string[]>([]);
  const [entity, setEntity] = useState<string[]>([]);
  const [year, setYear] = useState('all');
  const [adding, setAdding] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const [view, setView] = useState<'all' | 'lapsed'>('all');
  const rows = (data ?? [])
    .filter((c) => (view === 'lapsed' ? c.state === 'LAPSED' : true))
    .filter((c) => !kind.length || kind.includes(c.kind))
    .filter((c) => !state.length || state.includes(c.state))
    .filter((c) => !entity.length || entity.includes(c.legalEntityCode ?? ''))
    .filter((c) => year === 'all' || c.startsOn.startsWith(year));
  const open = (c: Contract) => router.push(`/ho-so-nhan-su/${c.userId}`);
  const cols: Column<Contract>[] = [
    { id: 'number', header: 'Số HĐ / phụ lục', kind: 'code', value: (c) => c.number || '—' },
    { id: 'name', header: 'Người lao động', cell: (c) => <div><div className="font-medium text-navy">{c.name}</div><div className="text-xs text-muted">{[c.code, c.position].filter(Boolean).join(' · ')}</div></div>, value: (c) => c.name },
    { id: 'entity', header: 'Pháp nhân ký HĐ', value: (c) => c.legalEntity || '—' },
    { id: 'kind', header: 'Loại hợp đồng', value: (c) => KIND[c.kind] },
    { id: 'from', header: 'Ngày hiệu lực', kind: 'date', value: (c) => vnDate(c.startsOn) },
    { id: 'to', header: 'Ngày hết hạn', kind: 'date', expires: true, value: (c) => (c.endsOn ? vnDate(c.endsOn) : 'Không thời hạn') },
    { id: 'left', header: 'Còn (ngày)', kind: 'number', value: (c) => c.daysLeft },
    { id: 'due', header: 'Tình trạng hạn', cell: (c) => { const d = due(c); return d ? <Badge tone={d.tone}>{d.label}</Badge> : null; } },
    { id: 'state', header: 'Tình trạng', kind: 'status', cell: (c) => <Badge tone={STATE[c.state].tone}>{STATE[c.state].label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (c) => (
        <>
          {(c.state === 'ACTIVE' || c.state === 'LAPSED') && c.endsOn && <RowAction label="Lập HĐ gia hạn / tái ký" icon={<FilePlus2 />} onClick={() => router.push(`/ho-so-nhan-su/${c.userId}?tab=contracts`)} />}
          <RowAction label="Mở hồ sơ" icon={<UserRound />} onClick={() => open(c)} />
        </>
      ),
    },
  ];
  const exportRows = () => downloadXlsx('Hop-dong-lao-dong', ['Số HĐ / phụ lục', 'Mã NV', 'Người lao động', 'Chức danh trên HĐ', 'Loại hợp đồng', 'Ngày ký', 'Ngày hiệu lực', 'Ngày hết hạn', 'Còn (ngày)', 'Tình trạng'],
    rows.map((c) => [c.number, c.code, c.name, c.position, KIND[c.kind], c.signedOn, c.startsOn, c.endsOn ?? '', c.daysLeft ?? '', STATE[c.state].label]));
  return (
    <>
      <PageHeader title="Hợp đồng lao động" description={data && `${data.length} hợp đồng`} actions={data && (
        <>
          <Select className="w-32" value={year} onChange={setYear} options={[{ value: 'all', label: 'Mọi năm' }, ...[...new Set(data.map((c) => c.startsOn.slice(0, 4)))].sort().reverse().map((y) => ({ value: y, label: `Năm ${y}` }))]} />
          <Button size="sm" onClick={exportRows}><FileDown />Xuất Excel</Button>
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Tạo mới</Button>
        </>
      )} />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title="Hợp đồng lao động mới" footer={<Button variant="primary" disabled={!who} onClick={() => router.push(`/ho-so-nhan-su/${who}?tab=contracts&them=1`)}>Tiếp tục</Button>}>
          <Field label="Người lao động" htmlFor="who"><SearchSelect id="who" value={who} load={loadPeople} onChange={(v) => setWho(v)} placeholder="Gõ tên hoặc mã nhân viên" /></Field>
        </DialogContent>
      </Dialog>
      {!data ? <Skeleton className="h-64" /> : (
        <>
          {data.some((c) => c.state === 'LAPSED') && (
            <button type="button" onClick={() => setView(view === 'lapsed' ? 'all' : 'lapsed')} className="mb-4 flex w-full items-center gap-2 rounded-md border border-warning/50 bg-warning-soft p-3 text-left text-sm text-warning">
              <TriangleAlert className="size-4 shrink-0" /><span><b className="underline">{data.filter((c) => c.state === 'LAPSED').length} hợp đồng đã quá hạn</b> — cần xử lý</span>
            </button>
          )}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={rows} paging="local" rowKey={(c) => c.id} onRowClick={open} emptyText="Chưa có hợp đồng"
            filters={[
              { id: 'entity', label: 'Pháp nhân ký HĐ', options: [...new Map(data.filter((c) => c.legalEntityCode).map((c) => [c.legalEntityCode!, c.legalEntity])).entries()].map(([value, label]) => ({ value, label })), value: entity, onChange: setEntity },
              { id: 'kind', label: 'Loại hợp đồng', options: Object.entries(KIND).map(([value, label]) => ({ value, label })), value: kind, onChange: setKind },
              { id: 'state', label: 'Tình trạng', options: Object.entries(STATE).map(([value, s]) => ({ value, label: s.label })), value: state, onChange: setState },
            ]} />
        </>
      )}
    </>
  );
}
