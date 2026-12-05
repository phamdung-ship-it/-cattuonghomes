'use client';

import { api, Badge, Button, Checkbox, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, StatCard, toast, useData, type Column } from '@home/ui';
import { CircleHelp, FileDown, FileSignature, Landmark, Pencil, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useLedgerSource, useSalePlace } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; project: string; number: string; signedOn: string | null; unit: string; group: 'can-ho' | 'lien-ke'; customer: string; phone: string; total: string; loanStatus: 'YES' | 'NO' | null; loanBank: string; loanDoc3: boolean }
const LOAN = { YES: 'Có vay', NO: 'Không vay' } as const;

/** HD-05 «Theo dõi hợp đồng 3 bên» of the Khối's app: which buyers borrow, from which bank, and whether the tri-party papers are in. */
export function LoansScreen({ canEdit }: { canEdit: boolean }) {
  const place = useSalePlace();
  const router = useRouter();
  const ledger = useLedgerSource();
  const { data, reload } = useData<Row[]>(`/api/sale/loans?${place.query}&source=${ledger.source}`);
  const [group, setGroup] = useState('');
  const [state, setState] = useState('');
  const [editing, setEditing] = useState<Row | null>(null);
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const rows = (data ?? []).filter((r) => (!group || r.group === group) && (!state || (state === 'NONE' ? !r.loanStatus : r.loanStatus === state)) && (!term || `${r.unit} ${r.customer} ${r.phone} ${r.number} ${r.loanBank}`.toLowerCase().includes(term)));
  const n = (s: Row['loanStatus']) => (data ?? []).filter((r) => r.loanStatus === s).length;
  const cols: Column<Row>[] = [
    { id: 'stt', header: 'STT', kind: 'number', value: (r) => rows.indexOf(r) + 1 },
    { id: 'number', header: 'Số HĐ', kind: 'code', value: (r) => r.number },
    { id: 'signedOn', header: 'Ngày ký', kind: 'date', value: (r) => vnDate(r.signedOn) },
    { id: 'unit', header: 'Mã căn hộ', value: (r) => r.unit },
    { id: 'project', header: 'Dự án', value: (r) => place.name(r.project) },
    { id: 'customer', header: 'Tên khách hàng', cell: (r) => <div><div>{r.customer}</div><div className="text-xs text-muted">{r.phone}</div></div>, value: (r) => r.customer },
    { id: 'total', header: 'Giá trị HĐ', kind: 'money', value: (r) => Number(r.total), footer: rows.reduce((t, r) => t + Number(r.total), 0).toLocaleString('vi-VN') },
    { id: 'loan', header: 'Tình trạng vay', kind: 'status', cell: (r) => <Badge tone={r.loanStatus === 'YES' ? 'info' : r.loanStatus ? 'success' : 'neutral'}>{r.loanStatus ? LOAN[r.loanStatus] : 'Chưa cập nhật'}</Badge> },
    { id: 'bank', header: 'Tên ngân hàng', value: (r) => r.loanBank },
    { id: 'doc3', header: 'Tình trạng chứng từ 3 bên', kind: 'status', cell: (r) => (r.loanStatus === 'YES' ? <Badge tone={r.loanDoc3 ? 'success' : 'warning'}>{r.loanDoc3 ? 'Đã có' : 'Chưa có'}</Badge> : null) },
    ...(canEdit ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (r: Row) => <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} /> }] : []),
  ];
  return (
    <>
      <PageHeader title="Theo dõi hợp đồng 3 bên" description={`${rows.length} hợp đồng`} actions={<>
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Theo-doi-vay-von', ['Số HĐ', 'Ngày ký', 'Mã căn', 'Khách hàng', 'Điện thoại', 'Giá trị HĐ', 'Tình trạng vay', 'Ngân hàng', 'Chứng từ 3 bên'], rows.map((r) => [r.number, r.signedOn, r.unit, r.customer, r.phone, Number(r.total), r.loanStatus ? LOAN[r.loanStatus] : 'Chưa cập nhật', r.loanBank, r.loanStatus === 'YES' ? (r.loanDoc3 ? 'Đã có' : 'Chưa có') : '']))}><FileDown />Xuất file</Button>
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng hợp đồng" value={String(data?.length ?? 0)} icon={FileSignature} tone="info" onClick={() => setState('')} active={!state} />
        <StatCard label="Có vay" value={String(n('YES'))} icon={Landmark} tone="violet" onClick={() => setState('YES')} active={state === 'YES'} />
        <StatCard label="Không vay" value={String(n('NO'))} icon={Wallet} tone="success" onClick={() => setState('NO')} active={state === 'NO'} />
        <StatCard label="Chưa cập nhật" value={String(n(null))} icon={CircleHelp} tone="neutral" onClick={() => setState('NONE')} active={state === 'NONE'} />
      </div>
      <div className="mb-3 flex flex-wrap gap-3">
        {place.bar}
        {ledger.picker(undefined)}
        <div className="w-56"><Select value={group} options={[{ value: '', label: 'Căn hộ + liền kề' }, { value: 'can-ho', label: 'Căn hộ chung cư' }, { value: 'lien-ke', label: 'Nhà liền kề' }]} onChange={setGroup} /></div>
        <div className="w-56"><Select value={state} options={[{ value: '', label: 'Mọi tình trạng vay' }, { value: 'YES', label: 'Có vay' }, { value: 'NO', label: 'Không vay' }, { value: 'NONE', label: 'Chưa cập nhật' }]} onChange={setState} /></div>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} rowKey={(r) => r.id} paging="local" loading={!data} wide onRowClick={(r) => router.push(`/hop-dong-ban/${r.id}`)}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mã căn, khách hàng, số điện thoại, số HĐ, ngân hàng…' }} emptyText="Không có hợp đồng phù hợp" />
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <LoanForm row={editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
    </>
  );
}

function LoanForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [status, setStatus] = useState<string>(row.loanStatus ?? '');
  const [bank, setBank] = useState(row.loanBank);
  const [doc3, setDoc3] = useState(row.loanDoc3);
  const save = () => api(`/api/sale/contracts/${row.id}/loan`, { method: 'PUT', body: { status: status || null, bank, doc3 } }).then(() => { toast.success('Đã lưu tình trạng vay vốn'); onDone(); }, (e: Error) => toast.error(e.message));
  return (
    <DialogContent title={`Vay vốn · ${row.unit} · ${row.customer}`} footer={<Button variant="primary" onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tình trạng vay" htmlFor="ls"><Select id="ls" value={status} placeholder="— chọn —" options={[{ value: 'YES', label: 'Có vay' }, { value: 'NO', label: 'Không vay' }]} onChange={setStatus} /></Field>
        {status === 'YES' && <Field label="Tên ngân hàng" htmlFor="lb"><Input id="lb" value={bank} onChange={(e) => setBank(e.target.value)} /></Field>}
        {status === 'YES' && <Checkbox checked={doc3} onChange={setDoc3}>Đã có chứng từ 3 bên</Checkbox>}
      </div>
    </DialogContent>
  );
}
