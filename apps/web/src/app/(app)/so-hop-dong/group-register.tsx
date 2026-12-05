'use client';

import { api, Badge, Button, Checkbox, DataTable, downloadXlsx, DatePicker, Dialog, DialogContent, Field, formatMoney, formatMoneyShort, Input, MoneyInput, prompt, RecordSheet, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, SuggestInput, Tabs, Textarea, toast, useData, useList, type Column, type Option } from '@home/ui';
import { Ban, Download, Layers, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { fetchAll, GROUP_STATUS, options, TIER, type GroupStatus, type Tier } from '@/lib/contracts';
import { vnDate } from '@/lib/schedule';

interface Group {
  id: string; number: string; name: string; tier: Tier; parent: { id: string; number: string } | null; partyA: string; partyB: string; partnerTaxCode: string | null;
  value: string | null; signedOn: string | null; status: GroupStatus; needsConfirmation: boolean; note: string; paid: string; paidCount: number; children: number; itemCount: number;
}
interface Detail extends Group {
  children: never;
  acceptances: { id: string; number: number; kind: string; name: string; plannedOn: string | null; actualOn: string | null; minutesNo: string | null; value: string | null; cumulativePct: number | null; result: string | null; note: string }[];
  appendices: { id: string; number: string; kind: string | null }[];
}
interface Ledger {
  entries: { id: string | null; on: string | null; kind: string; kindLabel: string; refCode: string | null; description: string; debit: string; credit: string; info: string | null; balance: string; canCancel: boolean }[];
  debit: string; credit: string; balance: string; payable: string; overpaid: string; canAdd: boolean; lockReason: string | null;
}
interface Summary { tiers: { tier: Tier; count: number; value: string }[]; statuses: { status: GroupStatus; count: number }[]; needsConfirmation: number }

const MILESTONE: Record<string, string> = {
  MOC_TIEN_DO: 'Mốc tiến độ', NT_GIAI_DOAN: 'Nghiệm thu giai đoạn', NT_KHOI_LUONG: 'Nghiệm thu khối lượng', NT_HOAN_THANH: 'Nghiệm thu hoàn thành', NT_BAN_GIAO: 'Nghiệm thu bàn giao', QUYET_TOAN: 'Quyết toán',
};
const RESULT: Record<string, string> = { DAT: 'Đạt', DAT_CO_TON_TAI: 'Đạt, có tồn tại', KHONG_DAT: 'Không đạt', CHUA_NT: 'Chưa nghiệm thu' };
const amount = (v: string | null) => (v === null ? null : Number(v));

/** «Sổ hợp đồng dự án»: the chain under each investor contract, tier by tier; lower tiers are parts of the one above. */
export function GroupRegister({ project, canEdit, canPay }: { project: string; canEdit: boolean; canPay: boolean }) {
  const list = useList<Group>('/api/group-contracts', { id: 'signedOn', dir: 'desc' }, { project });
  const { data: sum, reload: reloadSum } = useData<Summary>(`/api/group-contracts/summary?project=${project}`);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<Group | 'new' | null>(null);
  const tierFilter = list.filter('tier');
  const reload = () => { list.reload(); reloadSum(); };
  const columns: Column<Group>[] = [
    { id: 'number', header: 'Số hợp đồng', kind: 'code', sortable: true, value: (g) => g.number },
    { id: 'name', header: 'Tên hợp đồng', sortable: true, value: (g) => g.name },
    { id: 'tier', header: 'Cấp', kind: 'status', cell: (g) => <Badge tone="info" title={TIER[g.tier].label}>{TIER[g.tier].short}</Badge> },
    { id: 'partyA', header: 'Bên A', value: (g) => g.partyA },
    { id: 'partyB', header: 'Bên B', value: (g) => g.partyB || 'Chưa nạp tên' },
    { id: 'value', header: 'Giá trị ký', kind: 'money', sortable: true, value: (g) => amount(g.value) },
    { id: 'paid', header: 'Đã thanh toán', kind: 'money', value: (g) => Number(g.paid) },
    { id: 'paidCount', header: 'Số đợt đã TT', kind: 'number', value: (g) => g.paidCount },
    { id: 'signedOn', header: 'Ngày ký', kind: 'date', sortable: true, value: (g) => vnDate(g.signedOn) },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: (g) => <Badge tone={GROUP_STATUS[g.status].tone}>{GROUP_STATUS[g.status].label}</Badge> },
    { id: 'review', header: 'Rà soát', kind: 'status', cell: (g) => (g.needsConfirmation ? <Badge tone="warning">Cần xác nhận</Badge> : null), filter: false },
    {
      id: 'actions', header: '', kind: 'actions', cell: (g) => (
        <span className="flex justify-end">
          <RowAction label="Xem" icon={<Layers />} onClick={() => setOpen(g.id)} />
          {canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEdit(g)} />}
        </span>
      ),
    },
  ];
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {(sum?.tiers ?? []).map((t) => (
          <StatCard key={t.tier} label={`Cấp ${TIER[t.tier].short}`} value={formatMoneyShort(Number(t.value))} hint={`${t.count} hợp đồng`} icon={Layers} tone="info"
            active={tierFilter.value.length === 1 && tierFilter.value[0] === t.tier} onClick={() => tierFilter.onChange(tierFilter.value[0] === t.tier ? [] : [t.tier])} />
        ))}
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(g) => g.id}
        loading={list.loading}
        onRowClick={(g) => setOpen(g.id)}
        search={{ ...list.search, placeholder: 'Tìm số HĐ, tên, bên A, bên B…' }}
        filters={[
          { id: 'tier', label: 'Cấp', options: Object.entries(TIER).map(([value, t]) => ({ value, label: t.label })), ...tierFilter },
          { id: 'status', label: 'Tình trạng', options: options(GROUP_STATUS), ...list.filter('status') },
          { id: 'review', label: 'Rà soát', options: [{ value: 'true', label: `Cần xác nhận (${sum?.needsConfirmation ?? 0})` }], ...list.filter('review') },
        ]}
        actions={<span className="flex gap-2">
          <Button size="sm" onClick={() => void exportRegister(project, { q: list.search.value, tier: tierFilter.value, status: list.filter('status').value, review: list.filter('review').value })}><Download />Xuất Excel</Button>
          {canEdit && <Button size="sm" variant="primary" onClick={() => setEdit('new')}><Plus />Thêm vào sổ</Button>}
        </span>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Dự án chưa có hợp đồng trong sổ Tập đoàn"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <GroupDetail id={open} canPay={canPay} onChanged={reload} onOpen={setOpen} />}
      </Sheet>
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit && <GroupForm project={project} row={edit === 'new' ? null : edit} onDone={() => { setEdit(null); reload(); }} />}
      </Sheet>
    </>
  );
}

type DetailTab = 'info' | 'items' | 'ledger' | 'acceptances' | 'appendices';

function GroupDetail({ id, canPay, onChanged, onOpen }: { id: string; canPay: boolean; onChanged: () => void; onOpen: (id: string) => void }) {
  const { data: g } = useData<Detail>(`/api/group-contracts/${id}`);
  const [tab, setTab] = useState<DetailTab>('info');
  return (
    <SheetContent title={g ? `Hợp đồng ${g.number}` : 'Hợp đồng'} description={g?.name} size="xl">
      {!g ? <Skeleton className="h-64" /> : (
        <>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
            { value: 'info', label: 'Thông tin' }, { value: 'items', label: 'Khối lượng', count: g.itemCount }, { value: 'ledger', label: 'Công nợ' },
            { value: 'acceptances', label: 'Nghiệm thu', count: g.acceptances.length }, { value: 'appendices', label: 'Phụ lục', count: g.appendices.length },
          ]} />
          {tab === 'info' && <GroupInfo g={g} onOpen={onOpen} />}
          {tab === 'items' && <GroupItems id={id} />}
          {tab === 'ledger' && <GroupLedger id={id} canPay={canPay} onChanged={onChanged} />}
          {tab === 'acceptances' && (
            // short list: a contract has a few acceptance milestones
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              rows={g.acceptances}
              rowKey={(a) => a.id}
              // read only: milestones come from the register as loaded
              columns={[
                { id: 'number', header: 'Lần', kind: 'number', value: (a) => a.number },
                { id: 'kind', header: 'Mốc', value: (a) => MILESTONE[a.kind] ?? a.kind },
                { id: 'name', header: 'Nội dung', value: (a) => a.name },
                { id: 'actualOn', header: 'Ngày thực hiện', kind: 'date', value: (a) => vnDate(a.actualOn ?? a.plannedOn) },
                { id: 'minutesNo', header: 'Số biên bản', kind: 'code', value: (a) => a.minutesNo, optional: true },
                { id: 'value', header: 'Giá trị nghiệm thu', kind: 'money', value: (a) => amount(a.value) },
                { id: 'pct', header: '% lũy kế', kind: 'number', value: (a) => (a.cumulativePct === null ? null : `${a.cumulativePct}%`), optional: true },
                { id: 'result', header: 'Kết quả', value: (a) => (a.result ? RESULT[a.result] ?? a.result : null), optional: true },
                { id: 'note', header: 'Ghi chú', value: (a) => a.note, optional: true },
              ]}
              emptyText="Chưa có mốc nghiệm thu"
            />
          )}
          {tab === 'appendices' && (
            // short list: a contract has a few appendices
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              rows={g.appendices}
              rowKey={(a) => a.id}
              // read only: appendices come from the register as loaded
              columns={[{ id: 'number', header: 'Số phụ lục', kind: 'code', value: (a) => a.number }, { id: 'kind', header: 'Loại', value: (a) => a.kind ?? 'Chưa phân loại' }]}
              emptyText="Chưa có phụ lục"
            />
          )}
        </>
      )}
    </SheetContent>
  );
}

function GroupInfo({ g, onOpen }: { g: Detail; onOpen: (id: string) => void }) {
  const rows: [string, React.ReactNode][] = [
    ['Số hợp đồng', g.number], ['Tên hợp đồng', g.name], ['Cấp', TIER[g.tier].label], ['Bên A', g.partyA || '—'], ['Bên B', g.partyB || 'Chưa nạp tên'],
    ['Mã số thuế bên B', g.partnerTaxCode ?? '—'], ['Giá trị ký', g.value === null ? '—' : formatMoney(g.value)], ['Ngày ký', vnDate(g.signedOn)],
    ['Tình trạng', <Badge key="s" tone={GROUP_STATUS[g.status].tone}>{GROUP_STATUS[g.status].label}</Badge>],
    ['Hợp đồng cha', g.parent ? <button key="p" type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => onOpen(g.parent!.id)}>{g.parent.number}</button> : '—'],
    ['Đã thanh toán', `${formatMoney(g.paid)} · ${g.paidCount} đợt`], ['Ghi chú', g.note || '—'],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

function GroupItems({ id }: { id: string }) {
  const { data } = useData<{ value: string | null; total: string; items: { id: string; lineNo: number; category: string | null; name: string; unit: string; quantity: string; unitPrice: string; amount: string }[] }>(`/api/group-contracts/${id}/items`);
  const gap = data && data.value !== null ? Number(data.total) - Number(data.value) : null;
  return (
    <div className="flex flex-col gap-3">
      {data && (
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="Tổng bảng khối lượng" value={formatMoneyShort(Number(data.total))} tone="info" />
          <StatCard label="Giá trị ký" value={data.value === null ? '—' : formatMoneyShort(Number(data.value))} tone="info" />
          <StatCard label="Chênh lệch" value={gap === null ? '—' : formatMoneyShort(gap)} tone={gap ? 'warning' : 'success'} />
        </div>
      )}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={data?.items}
        loading={!data}
        rowKey={(i) => i.id}
        paging="local"
        // read only: the bill of quantities is kept as the register loaded it
        columns={[
          { id: 'lineNo', header: 'STT', kind: 'number', value: (i) => i.lineNo },
          { id: 'category', header: 'Hạng mục', value: (i) => i.category, optional: true },
          { id: 'name', header: 'Tên công việc', value: (i) => i.name },
          { id: 'unit', header: 'Đơn vị', value: (i) => i.unit },
          { id: 'quantity', header: 'Khối lượng', kind: 'number', value: (i) => Number(i.quantity) },
          { id: 'unitPrice', header: 'Đơn giá', kind: 'money', value: (i) => Number(i.unitPrice) },
          { id: 'amount', header: 'Thành tiền', kind: 'money', value: (i) => Number(i.amount) },
        ]}
        emptyText="Hợp đồng chưa có bảng khối lượng"
      />
    </div>
  );
}

type EntryKind = 'ACCEPTANCE' | 'PAYMENT' | 'ADVANCE';
const ENTRY_LABEL: Record<EntryKind, string> = { ACCEPTANCE: 'nghiệm thu', PAYMENT: 'thanh toán', ADVANCE: 'tạm ứng' };

function GroupLedger({ id, canPay, onChanged }: { id: string; canPay: boolean; onChanged: () => void }) {
  const { data, reload } = useData<Ledger>(`/api/group-contracts/${id}/ledger`);
  const [adding, setAdding] = useState<EntryKind | null>(null);
  const cancel = async (entryId: string) => {
    const reason = await prompt('Lý do hủy phát sinh', { confirmLabel: 'Hủy phát sinh', danger: true });
    if (!reason) return;
    await api(`/api/group-contracts/entries/${entryId}/cancel`, { method: 'POST', body: { reason } }).then(() => { toast.success('Đã hủy phát sinh'); reload(); onChanged(); }, (e: Error) => toast.error(e.message));
  };
  const columns: Column<Ledger['entries'][number]>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (e) => vnDate(e.on) },
    { id: 'kind', header: 'Loại', value: (e) => e.kindLabel },
    { id: 'description', header: 'Nội dung', cell: (e) => <span className="flex flex-col">{e.description}{e.info !== null && <span className="text-xs text-muted">{formatMoney(e.info)}</span>}</span> },
    { id: 'debit', header: 'Phát sinh tăng', kind: 'money', value: (e) => (e.debit === '0' ? null : Number(e.debit)) },
    { id: 'credit', header: 'Phát sinh giảm', kind: 'money', value: (e) => (e.credit === '0' ? null : Number(e.credit)) },
    { id: 'balance', header: 'Số dư', kind: 'money', value: (e) => Number(e.balance) },
    { id: 'actions', header: '', kind: 'actions', cell: (e) => (e.canCancel && e.id ? <RowAction label="Hủy" danger icon={<Ban />} onClick={() => cancel(e.id!)} /> : null) },
  ];
  return (
    <div className="flex flex-col gap-3">
      {data?.lockReason && <p className="rounded-md bg-warning-soft p-3 text-sm text-warning">{data.lockReason}</p>}
      {data?.canAdd && canPay && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" onClick={() => setAdding('ACCEPTANCE')}><Plus />Thêm nghiệm thu</Button>
          <Button size="sm" variant="primary" onClick={() => setAdding('PAYMENT')}><Plus />Thêm thanh toán</Button>
          <Button size="sm" onClick={() => setAdding('ADVANCE')}><Plus />Thêm tạm ứng</Button>
        </div>
      )}
      {data && (
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="Đã phát sinh" value={formatMoneyShort(Number(data.debit))} tone="info" />
          <StatCard label="Đã trả" value={formatMoneyShort(Number(data.credit))} tone="success" />
          <StatCard label={data.overpaid !== '0' ? 'Đã chi nhiều hơn nghiệm thu' : 'Còn phải trả'} value={formatMoneyShort(Number(data.overpaid !== '0' ? data.overpaid : data.payable))} tone={data.overpaid !== '0' ? 'danger' : 'warning'} />
        </div>
      )}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={data?.entries}
        loading={!data}
        rowKey={(e) => e.id ?? `${e.on}-${e.kind}-${e.balance}`}
        paging="local"
        columns={columns}
        emptyText="Chưa có phát sinh tài chính"
      />
      <Dialog open={!!adding} onOpenChange={(v) => !v && setAdding(null)}>
        {adding && <EntryForm id={id} kind={adding} onDone={() => { setAdding(null); reload(); onChanged(); }} />}
      </Dialog>
    </div>
  );
}

function EntryForm({ id, kind, onDone }: { id: string; kind: EntryKind; onDone: () => void }) {
  const [f, setF] = useState({ on: '', amount: null as number | null, refCode: '', retention: null as number | null, recovery: null as number | null });
  const [busy, setBusy] = useState(false);
  const whole = (v: number | null) => (v === null ? undefined : String(Math.round(v)));
  const save = async () => {
    setBusy(true);
    await api(`/api/group-contracts/${id}/entries`, { method: 'POST', body: { kind, on: f.on, amount: whole(f.amount), refCode: f.refCode || undefined, retention: whole(f.retention), recovery: whole(f.recovery) } })
      .then(() => { toast.success(`Đã ghi ${ENTRY_LABEL[kind]}`); onDone(); }, (e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Thêm ${ENTRY_LABEL[kind]}`} footer={<Button variant="primary" loading={busy} disabled={!f.on || !f.amount} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label={kind === 'PAYMENT' ? 'Số tiền thực trả' : kind === 'ACCEPTANCE' ? 'Giá trị sau thuế' : 'Số tiền'} htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
        <Field label={kind === 'ACCEPTANCE' ? 'Số biên bản' : 'Số chứng từ'} htmlFor="ref"><Input id="ref" value={f.refCode} onChange={(e) => setF((x) => ({ ...x, refCode: e.target.value }))} /></Field>
        {kind === 'PAYMENT' && <Field label="Giữ lại" htmlFor="ret"><MoneyInput id="ret" value={f.retention} onChange={(v) => setF((x) => ({ ...x, retention: v }))} /></Field>}
        {kind === 'PAYMENT' && <Field label="Thu hồi tạm ứng" htmlFor="rec"><MoneyInput id="rec" value={f.recovery} onChange={(v) => setF((x) => ({ ...x, recovery: v }))} /></Field>}
      </div>
    </DialogContent>
  );
}

async function parentOptions(project: string, q: string): Promise<Option[]> {
  const page = await api<{ items: Group[] }>(`/api/group-contracts?project=${project}&tier=A_B,B_B1&size=30${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  return page.items.map((g) => ({ value: g.id, label: `${TIER[g.tier].short} · ${g.number} · ${g.name}` }));
}

function GroupForm({ project, row, onDone }: { project: string; row: Group | null; onDone: () => void }) {
  const { data: partners } = useData<{ taxCode: string; name: string }[]>('/api/partners');
  const [f, setF] = useState({
    number: row?.number ?? '', name: row?.name ?? '', tier: row?.tier ?? 'B1_B2' as Tier, parentId: row?.parent?.id ?? null as string | null, parentLabel: row?.parent?.number ?? null as string | null,
    partyA: row?.partyA ?? '', partyB: row?.partyB ?? '', value: amount(row?.value ?? null), signedOn: row?.signedOn ?? '', status: row?.status ?? 'IN_PROGRESS' as GroupStatus,
    needsConfirmation: row?.needsConfirmation ?? false, note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const partnerTaxCode = partners?.find((p) => p.name === f.partyB)?.taxCode ?? null;
  const body = {
    number: f.number, name: f.name, tier: f.tier, parentId: f.tier === 'A_B' ? null : f.parentId, partyA: f.partyA, partyB: f.partyB, partnerTaxCode,
    value: f.value === null ? null : String(Math.round(f.value)), signedOn: f.signedOn || null, status: f.status, needsConfirmation: f.needsConfirmation, note: f.note,
  };
  return (
    <RecordSheet
      title={row ? `Hợp đồng ${row.number}` : 'Thêm hợp đồng vào sổ dự án'}
      size="lg"
      canSave={!!f.number.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/group-contracts/${row.id}`, { method: 'PATCH', body }) : api('/api/group-contracts', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved={row ? 'Đã lưu hợp đồng' : 'Đã thêm hợp đồng vào sổ'}
      onDelete={row ? () => api(`/api/group-contracts/${row.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá hợp đồng ${row.number} khỏi sổ?` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Số hợp đồng" htmlFor="gnumber"><Input id="gnumber" value={f.number} onChange={(e) => set('number', e.target.value)} autoFocus={!row} /></Field>
        <Field label="Cấp" htmlFor="tier"><Select id="tier" value={f.tier} options={Object.entries(TIER).map(([value, t]) => ({ value, label: t.label }))} onChange={(v) => set('tier', v as Tier)} /></Field>
      </div>
      <Field label="Tên hợp đồng" htmlFor="gname"><Input id="gname" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      {f.tier !== 'A_B' && (
        <Field label="Hợp đồng cha" htmlFor="parent">
          <SearchSelect id="parent" value={f.parentId} label={f.parentLabel} load={(q) => parentOptions(project, q)} onChange={(v, o) => setF((x) => ({ ...x, parentId: v, parentLabel: o?.label ?? null }))} clearable placeholder="Chọn hợp đồng cấp trên" />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bên A" htmlFor="ga"><SuggestInput id="ga" value={f.partyA} onChange={(v) => set('partyA', v)} options={partners?.map((p) => p.name)} /></Field>
        <Field label="Bên B" htmlFor="gb"><SuggestInput id="gb" value={f.partyB} onChange={(v) => set('partyB', v)} options={partners?.map((p) => p.name)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Giá trị ký" htmlFor="gvalue"><MoneyInput id="gvalue" value={f.value} onChange={(v) => set('value', v)} /></Field>
        <Field label="Ngày ký" htmlFor="gsigned"><DatePicker id="gsigned" value={f.signedOn} onChange={(v) => set('signedOn', v)} /></Field>
        <Field label="Tình trạng" htmlFor="gstatus"><Select id="gstatus" value={f.status} options={options(GROUP_STATUS)} onChange={(v) => set('status', v as GroupStatus)} /></Field>
      </div>
      <Checkbox checked={f.needsConfirmation} onChange={(v) => set('needsConfirmation', v)}>Cần xác nhận</Checkbox>
      <Field label="Ghi chú" htmlFor="gnote"><Textarea id="gnote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

/** «Xuất Excel» of the register as filtered. */
async function exportRegister(project: string, filters: Record<string, string | string[]>) {
  try {
    const rows = await fetchAll<Group>('/api/group-contracts', { project, ...filters });
    await downloadXlsx('So-hop-dong-du-an', ['Số hợp đồng', 'Tên hợp đồng', 'Cấp', 'Hợp đồng cha', 'Bên A', 'Bên B', 'Giá trị ký', 'Đã thanh toán', 'Số đợt đã TT', 'Ngày ký', 'Tình trạng', 'Rà soát'],
      rows.map((g) => [g.number, g.name, TIER[g.tier].short, g.parent?.number ?? null, g.partyA, g.partyB, amount(g.value), Number(g.paid), g.paidCount, vnDate(g.signedOn), GROUP_STATUS[g.status].label, g.needsConfirmation ? 'Cần xác nhận' : null]));
  } catch (e) {
    toast.error((e as Error).message);
  }
}
