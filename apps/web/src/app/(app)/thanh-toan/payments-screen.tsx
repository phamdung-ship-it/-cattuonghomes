'use client';

import { Ago, api, Badge, Button, Card, CardContent, cn, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, formatMoneyShort, formatUnit, Input, MoneyInput, PageHeader, QuantityInput, RecordSheet, RowAction, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, withRowActions, type Column, type Tone } from '@home/ui';
import { Check, CheckCheck, ChevronRight, FilePlus, Pencil, Plus, Printer, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { UnitField } from '@/components/site-fields';
import { qty } from '@/lib/site';

interface Item { id: string; code: string; name: string; unit: string; quantity: string; extraQuantity: string; unitPrice: string; accepted: string; amount: string; used: number; state: 'ok' | 'warn' | 'full' }
type ClaimStatus = 'SUBMITTED' | 'CONFIRMED' | 'APPROVED' | 'REJECTED';
interface Line { code: string; name: string; unit: string; accepted: string; unitPrice: string; amount: string }
interface Figures { completed: string; previous: string; current: string; recovery: string; retention: string; penalty: string; requested: string }
interface Claim extends Figures {
  id: string; number: number; periodTo: string; status: ClaimStatus; note: string; createdBy: string; confirmedBy: string | null; approvedBy: string | null;
  createdAt: string; updatedAt: string; lines: Line[];
}
interface Book {
  contract: { id: string; number: string | null; name: string; contractor: string; lotCode: string | null; status: string; value: string; advanceRate: string | null; recoveryRate: string | null; retentionRate: string | null; maxPayRate: string | null };
  items: Item[]; claims: Claim[]; preview: (Figures & { lines: Line[] }) | null; pendingNumber: number | null; canItems: boolean; canDraw: boolean; canConfirm: boolean;
}

const CLAIM: Record<ClaimStatus, { label: string; tone: Tone }> = {
  SUBMITTED: { label: 'Chờ xác nhận khối lượng', tone: 'warning' }, CONFIRMED: { label: 'Chờ duyệt giá trị', tone: 'info' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'neutral' },
};
const FLOW = ['Chuyên viên khối lượng – chi phí lập đợt', 'Giám sát xác nhận khối lượng', 'Chuyên viên khối lượng – chi phí duyệt giá trị', 'Kế toán lập đề nghị chi'];
const FLOW_AT: Record<ClaimStatus, number> = { SUBMITTED: 1, CONFIRMED: 2, APPROVED: 3, REJECTED: 0 };

/** Mock-up «luồng duyệt» strip: steps already passed are ticked, the one the claim waits on is lit. */
function FlowStrip({ status }: { status: ClaimStatus | null }) {
  const at = status ? FLOW_AT[status] : -1;
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" aria-label="Luồng duyệt đợt thanh toán">
      {FLOW.map((label, i) => (
        <li key={label} className="flex items-center gap-2">
          {i > 0 && <ChevronRight className="size-4 text-faint" />}
          <span className={i < at ? 'inline-flex items-center gap-1 text-success' : i === at ? 'rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning' : 'text-muted'}>
            {i < at && <Check className="size-4" />}{label}
          </span>
        </li>
      ))}
    </ol>
  );
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
const rate = (v: string | null) => (v === null ? '0 % (hợp đồng chưa ghi tỷ lệ)' : `${Number(v)} %`);
const deduction = (f: Figures) => String(Number(f.recovery) + Number(f.retention) + Number(f.penalty));

type FigureRow = [string, string, string, boolean?];
function rowsOf(f: Figures, c: Book['contract']): FigureRow[] {
  return [
    ['A. Giá trị hoàn thành lũy kế', 'Tổng các dòng công tác bên dưới: khối lượng trong biên bản nghiệm thu đã ký × đơn giá hợp đồng', f.completed],
    ['B. Đã thanh toán các đợt trước', 'Dòng C của các đợt đã duyệt', f.previous],
    ['C. Hoàn thành kỳ này', 'A − B', f.current],
    ['D. Thu hồi tạm ứng', `C × ${rate(c.recoveryRate)}, không vượt tạm ứng còn lại`, f.recovery],
    ['E. Giữ lại bảo hành', `C × ${rate(c.retentionRate)}`, f.retention],
    ['F. Phạt, khấu trừ', 'Nhập khi lập đợt', f.penalty],
    ['G. Đề nghị thanh toán', 'C − D − E − F', f.requested, true],
  ];
}
const FIGURE_COLUMNS: Column<FigureRow>[] = [
  { id: 'line', header: 'Khoản', cell: ([k, how, , total]) => <span title={how} className={cn('cursor-help underline decoration-dotted decoration-faint underline-offset-4', total && 'font-semibold text-navy')}>{k}</span> },
  { id: 'value', header: 'Giá trị', kind: 'number', cell: ([, , v, total]) => <span className={total ? 'font-semibold text-navy' : undefined}>{formatMoney(v)}</span> },
];
const LINE_COLUMNS: Column<Line>[] = [
  { id: 'code', header: 'Mã', kind: 'code', value: (l) => l.code },
  { id: 'name', header: 'Công tác', value: (l) => l.name },
  { id: 'acc', header: 'Lũy kế nghiệm thu', kind: 'number', value: (l) => `${qty(l.accepted)} ${formatUnit(l.unit)}` },
  { id: 'price', header: 'Đơn giá', kind: 'number', value: (l) => formatMoney(l.unitPrice) },
  { id: 'amount', header: 'Thành tiền', kind: 'number', value: (l) => formatMoney(l.amount) },
];

/** Where every figure of a claim comes from: the accepted lines first, then spec 7.3 A–G. */
function Breakdown({ f, lines, contract }: { f: Figures; lines: Line[]; contract: Book['contract'] }) {
  return (
    <div className="flex flex-col gap-4">
      <DataTable columns={LINE_COLUMNS} rows={lines.filter((l) => Number(l.accepted))} rowKey={(l) => l.code} emptyText="Chưa có biên bản nghiệm thu đã ký" />
      <DataTable columns={FIGURE_COLUMNS} rows={rowsOf(f, contract)} rowKey={([k]) => k} />
    </div>
  );
}

/** TT-01 / TT-02: the contract's payment claims with their quick actions, and its bill of quantities against signed acceptances. */
export function PaymentsScreen() {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [contracts, setContracts] = useState<{ value: string; label: string }[]>();
  const [contractId, setContractId] = useState<string | undefined>(params.get('contract') ?? undefined);
  const [tab, setTab] = useState<'claims' | 'items'>('claims');
  const [book, setBook] = useState<Book>();
  const [item, setItem] = useState<Item | 'new' | null>(null);
  const [open, setOpen] = useState<{ mode: 'view' | 'edit' | 'new'; id?: string } | null>(params.get('claim') ? { mode: 'view', id: params.get('claim')! } : null);
  const [returning, setReturning] = useState<Claim | null>(null);

  // A link may name a contract without its project, or with the project remembered from another screen; the contract
  // list is the project's, so the contract's own project is settled before anything loads.
  const wanted = params.get('contract');
  const [settled, setSettled] = useState<string | null>(null);
  const preferred = useRef(wanted);
  const unresolved = !!wanted && settled !== wanted;
  useEffect(() => {
    if (!unresolved) return;
    api<{ projectCode: string }>(`/api/contracts/${wanted}`).then((c) => {
      if (params.get('project') !== c.projectCode) project.select(c.projectCode);
      setSettled(wanted);
    }, (e: Error) => { toast.error(e.message); setSettled(wanted); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unresolved, wanted]);

  useEffect(() => {
    if (!project.code || unresolved) return;
    void api<{ items: { id: string; number: string | null; name: string; contractor: string; lot: { code: string } | null }[] }>(`/api/contracts?project=${project.code}&kind=CONSTRUCTION&status=ACTIVE,SUSPENDED&size=100`)
      .then((p) => {
        const list = p.items.map((c) => ({ value: c.id, label: `${c.lot?.code ? `${c.lot.code} · ` : ''}${c.number ?? c.name} · ${c.contractor}` }));
        setContracts(list);
        const linked = list.some((c) => c.value === preferred.current) ? preferred.current : null;
        if (linked) preferred.current = null;
        setContractId((cur) => linked ?? (cur && list.some((c) => c.value === cur) ? cur : list[0]?.value));
      }, (e: Error) => toast.error(e.message));
  }, [project.code, unresolved]);
  const load = useCallback(() => {
    if (contractId) api<Book>(`/api/payments/${contractId}`).then(setBook, (e: Error) => toast.error(e.message));
  }, [contractId]);
  useEffect(() => setBook(undefined), [contractId]);
  useEffect(load, [load]);

  const close = () => {
    setOpen(null);
    if (params.get('claim')) router.replace(`${pathname}?project=${project.code}`);
  };
  const act = (claim: Claim, path: string, saved: string, body: object = {}) =>
    api(`/api/payments/claims/${claim.id}/${path}`, { method: 'POST', body }).then(() => { toast.success(saved); close(); load(); }, (e: Error) => toast.error(e.message));
  const ask = async (question: string, run: () => Promise<unknown>) => { if (await confirm(question)) await run(); };

  /** The buttons a row offers depend on its step and on what this person may do. */
  function actions(c: Claim, b: Book) {
    const out: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean }[] = [];
    if (c.status === 'SUBMITTED' && b.canConfirm) out.push({ label: 'Xác nhận khối lượng', icon: <Check />, run: () => ask(`Xác nhận khối lượng đợt ${c.number}?`, () => act(c, 'confirm', 'Đã xác nhận khối lượng')) });
    if (c.status === 'CONFIRMED' && b.canDraw) out.push({ label: 'Duyệt giá trị', icon: <CheckCheck />, run: () => ask(`Duyệt đợt ${c.number}: ${formatMoney(c.requested)}?`, () => act(c, 'approve', 'Đã duyệt giá trị')) });
    if ((c.status === 'SUBMITTED' || c.status === 'CONFIRMED') && (b.canConfirm || b.canDraw)) out.push({ label: 'Trả lại', icon: <Undo2 />, run: () => setReturning(c) });
    if (c.status === 'SUBMITTED' && b.canDraw) out.push({ label: 'Sửa', icon: <Pencil />, run: () => setOpen({ mode: 'edit', id: c.id }) });
    if (c.status === 'APPROVED' && b.canDraw) out.push({ label: 'Huỷ duyệt', icon: <RotateCcw />, run: () => ask(`Đưa đợt ${c.number} về «Chờ duyệt giá trị»?`, () => act(c, 'unapprove', 'Đã huỷ duyệt')) });
    if ((c.status === 'SUBMITTED' || c.status === 'REJECTED') && b.canDraw) {
      out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá hồ sơ thanh toán đợt ${c.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/payments/claims/${c.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, (e: Error) => toast.error(e.message)); } });
    }
    return out;
  }

  const itemColumns: Column<Item>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (i) => i.code },
    { id: 'name', header: 'Công tác', value: (i) => i.name },
    { id: 'contract', header: 'Khối lượng hợp đồng', kind: 'number', value: (i) => `${qty(i.quantity)}${Number(i.extraQuantity) ? ` + ${qty(i.extraQuantity)}` : ''} ${formatUnit(i.unit)}` },
    { id: 'price', header: 'Đơn giá', kind: 'number', value: (i) => formatMoney(i.unitPrice) },
    { id: 'accepted', header: 'Đã nghiệm thu', kind: 'number', value: (i) => `${qty(i.accepted)} ${formatUnit(i.unit)}` },
    { id: 'amount', header: 'Thành tiền', kind: 'number', value: (i) => formatMoney(i.amount) },
    { id: 'used', header: 'Dùng trần', kind: 'status', cell: (i) => <Badge tone={i.state === 'full' ? 'danger' : i.state === 'warn' ? 'warning' : 'success'}>{pct(i.used)}{i.state === 'full' ? ' · chặn' : ''}</Badge> },
  ];
  const claimColumns = (b: Book): Column<Claim>[] => [
    { id: 'n', header: 'Đợt', kind: 'code', value: (c) => String(c.number) },
    { id: 'to', header: 'Đến ngày', kind: 'date', value: (c) => vnDate(c.periodTo) },
    { id: 'cur', header: 'Hoàn thành kỳ này', kind: 'number', value: (c) => formatMoney(c.current) },
    { id: 'ded', header: 'Khấu trừ', kind: 'number', value: (c) => formatMoney(deduction(c)) },
    { id: 'g', header: 'Đề nghị thanh toán', kind: 'number', cell: (c) => <span className="font-semibold text-navy">{formatMoney(c.requested)}</span> },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={CLAIM[c.status].tone}>{CLAIM[c.status].label}</Badge> },
    { id: 'by', header: 'Người lập', value: (c) => c.createdBy },
    { id: 'at', header: 'Cập nhật', cell: (c) => <Ago value={c.updatedAt} /> },
    { id: 'act', header: '', cell: (c) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(c, b).map((a) => <RowAction key={a.label} label={a.label} icon={a.icon} onClick={a.run} danger={a.danger} />)}</span> },
  ];

  const current = open?.id ? book?.claims.find((c) => c.id === open.id) ?? null : null;
  const paid = book?.claims.filter((c) => c.status === 'APPROVED').reduce((t, c) => t + Number(c.requested), 0) ?? 0;
  return (
    <>
      <PageHeader
        title="Khối lượng, thanh toán"
        description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={contracts && contracts.length > 0 && <div className="w-full sm:w-96"><Select value={contractId} options={contracts} onChange={(v) => { setContractId(v); }} /></div>}
      />
      {!contracts ? <Skeleton className="h-64" /> : !contracts.length ? (
        <Card><CardContent><p className="py-8 text-center text-muted">Dự án chưa có hợp đồng thi công đang hiệu lực</p></CardContent></Card>
      ) : !book ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Giá trị hợp đồng" value={formatMoneyShort(Number(book.contract.value))} />
            <StatCard label="Đã nghiệm thu lũy kế" value={formatMoneyShort(book.items.reduce((t, i) => t + Number(i.amount), 0))} hint="Biên bản đã ký × đơn giá" />
            <StatCard label="Đã duyệt thanh toán" value={formatMoneyShort(paid)} tone="success" />
            <StatCard label="Có thể đề nghị đợt mới" value={book.preview ? formatMoneyShort(Number(book.preview.requested)) : '—'} hint={book.pendingNumber ? `Đợt ${book.pendingNumber} đang chờ duyệt` : undefined} tone="info" />
          </div>
          <FlowStrip status={book.claims.find((c) => c.status === 'SUBMITTED' || c.status === 'CONFIRMED')?.status ?? null} />
          <Tabs tabs={[{ value: 'claims', label: 'Đợt thanh toán', count: book.claims.length }, { value: 'items', label: 'Sổ khối lượng hợp đồng', count: book.items.length }]} value={tab} onChange={setTab} className="mb-4" />
          {tab === 'claims' ? (
            <DataTable
              columns={claimColumns(book)}
              rows={book.claims}
              rowKey={(c) => c.id}
              onRowClick={(c) => setOpen({ mode: 'view', id: c.id })}
              actions={book.canDraw && (
                <span title={book.pendingNumber ? `Đợt ${book.pendingNumber} còn đang chờ duyệt` : !book.preview || Number(book.preview.current) <= 0 ? 'Chưa có khối lượng nghiệm thu đã ký mới' : undefined}>
                  <Button variant="primary" size="sm" disabled={!book.preview || Number(book.preview.current) <= 0} onClick={() => setOpen({ mode: 'new' })}><FilePlus />Lập đợt thanh toán</Button>
                </span>
              )}
              emptyText={book.preview && Number(book.preview.requested) > 0 ? `Chưa có đợt thanh toán · có thể đề nghị ${formatMoneyShort(Number(book.preview.requested))}` : 'Chưa có đợt thanh toán'}
              emptyAction={book.canDraw && !book.pendingNumber && book.preview && Number(book.preview.current) > 0 && <Button variant="primary" size="sm" onClick={() => setOpen({ mode: 'new' })}><FilePlus />Lập đợt thanh toán đầu tiên</Button>}
            />
          ) : (
            <DataTable
              columns={withRowActions(itemColumns, book.canItems, { onEdit: setItem, onDelete: (i) => api(`/api/payments/items/${i.id}`, { method: 'DELETE' }), deleteQuestion: (i) => `Xoá công tác ${i.code}?`, onDeleted: load })}
              rows={book.items}
              paging="local"
              rowKey={(i) => i.id}
              onRowClick={book.canItems ? setItem : undefined}
              actions={book.canItems && <Button size="sm" variant="primary" onClick={() => setItem('new')}><Plus />Thêm công tác</Button>}
              emptyText="Chưa nhập bảng khối lượng hợp đồng"
            />
          )}
          <Dialog open={!!open && (open.mode === 'new' || !!current)} onOpenChange={(v) => !v && close()}>
            {open?.mode === 'new' && book.preview && contractId && <DrawDialog contractId={contractId} book={book} onDone={() => { close(); load(); }} />}
            {open?.mode === 'edit' && current && <EditDialog claim={current} onDone={() => { close(); load(); }} />}
            {open?.mode === 'view' && current && (
              <DialogContent
                title={`Đợt thanh toán ${current.number}`}
                description={`${CLAIM[current.status].label} · lập bởi ${current.createdBy}${current.confirmedBy ? ` · xác nhận ${current.confirmedBy}` : ''}${current.approvedBy ? ` · duyệt ${current.approvedBy}` : ''}`}
                size="xl"
                footer={<div className="flex flex-wrap justify-end gap-2"><Button onClick={() => window.open(`/thanh-toan/in/${current.id}`, '_blank')}><Printer />In đề nghị</Button>{actions(current, book).map((a) => <Button key={a.label} variant={a.danger ? 'danger' : a.label.startsWith('Xác nhận') || a.label.startsWith('Duyệt') ? 'primary' : 'secondary'} onClick={a.run}>{a.icon}{a.label}</Button>)}</div>}
              >
                <FlowStrip status={current.status} />
                {current.note && <p className="mb-3 whitespace-pre-line text-base text-muted">{current.note}</p>}
                <Breakdown f={current} lines={current.lines} contract={book.contract} />
              </DialogContent>
            )}
          </Dialog>
          <Dialog open={!!returning} onOpenChange={(v) => !v && setReturning(null)}>
            {returning && <ReturnDialog claim={returning} onReturn={(note) => act(returning, 'reject', 'Đã trả lại hồ sơ', { note }).then(() => setReturning(null))} />}
          </Dialog>
        </>
      )}
      <Sheet open={!!item} onOpenChange={(v) => !v && setItem(null)}>
        {item && contractId && <ItemForm contractId={contractId} row={item === 'new' ? null : item} onDone={() => { setItem(null); load(); }} />}
      </Sheet>
    </>
  );
}

function DrawDialog({ contractId, book, onDone }: { contractId: string; book: Book; onDone: () => void }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  const [periodTo, setPeriodTo] = useState(today);
  const [penalty, setPenalty] = useState<number | null>(0);
  const [note, setNote] = useState('');
  const p = book.preview!;
  const requested = Number(p.requested) - (penalty ?? 0);
  return (
    <DialogContent
      title={`Lập đợt thanh toán ${(book.claims[0]?.number ?? 0) + 1}`}
      description={`Đề nghị ${formatMoney(requested)} · giám sát nhận thông báo để xác nhận khối lượng`}
      size="xl"
      footer={<Button variant="primary" onClick={() => api(`/api/payments/${contractId}/claims`, { method: 'POST', body: { periodTo, penalty: String(penalty ?? 0), note } }).then(() => { toast.success('Đã lập đợt thanh toán'); onDone(); }, (e: Error) => toast.error(e.message))}><FilePlus />Lập đợt thanh toán</Button>}
    >
      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Field label="Khối lượng tính đến ngày" htmlFor="to"><DatePicker id="to" value={periodTo} onChange={setPeriodTo} /></Field>
        <Field label="Phạt, khấu trừ" htmlFor="penalty"><MoneyInput id="penalty" value={penalty} onChange={setPenalty} /></Field>
        <Field label="Ghi chú" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <Breakdown f={{ ...p, penalty: String(penalty ?? 0), requested: String(requested) }} lines={p.lines} contract={book.contract} />
    </DialogContent>
  );
}

function EditDialog({ claim, onDone }: { claim: Claim; onDone: () => void }) {
  const [periodTo, setPeriodTo] = useState(claim.periodTo);
  const [penalty, setPenalty] = useState<number | null>(Number(claim.penalty) || null);
  const [note, setNote] = useState(claim.note);
  return (
    <DialogContent
      title={`Sửa hồ sơ thanh toán đợt ${claim.number}`}
      description="Số liệu được lấy lại từ biên bản nghiệm thu đã ký khi lưu"
      footer={<Button variant="primary" onClick={() => api(`/api/payments/claims/${claim.id}`, { method: 'PATCH', body: { periodTo, penalty: String(penalty ?? 0), note } }).then(() => { toast.success('Đã lưu hồ sơ'); onDone(); }, (e: Error) => toast.error(e.message))}>Lưu</Button>}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Khối lượng tính đến ngày" htmlFor="to"><DatePicker id="to" value={periodTo} onChange={setPeriodTo} /></Field>
        <Field label="Phạt, khấu trừ" htmlFor="penalty"><MoneyInput id="penalty" value={penalty} onChange={setPenalty} /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

function ReturnDialog({ claim, onReturn }: { claim: Claim; onReturn: (note: string) => Promise<unknown> }) {
  const [note, setNote] = useState('');
  return (
    <DialogContent title={`Trả lại hồ sơ đợt ${claim.number}`} description="Người lập nhận thông báo kèm lý do" size="sm" footer={<Button variant="primary" disabled={!note.trim()} onClick={() => onReturn(note)}><Undo2 />Trả lại</Button>}>
      <Field label="Lý do" htmlFor="why"><Textarea id="why" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

function ItemForm({ contractId, row, onDone }: { contractId: string; row: Item | null; onDone: () => void }) {
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', unit: row?.unit ?? '', quantity: row?.quantity ?? '', extraQuantity: row?.extraQuantity ?? '0', unitPrice: row ? Number(row.unitPrice) : null as number | null });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, extraQuantity: f.extraQuantity || '0', unitPrice: f.unitPrice === null ? undefined : String(f.unitPrice) };
  return (
    <RecordSheet
      title={row ? `Công tác ${row.code}` : 'Thêm công tác'}
      canSave={(!row || !!f.code.trim()) && !!f.name.trim() && !!f.unit.trim() && !!f.quantity && f.unitPrice !== null}
      onSave={() => (row ? api(`/api/payments/items/${row.id}`, { method: 'PATCH', body }) : api(`/api/payments/${contractId}/items`, { method: 'POST', body }))}
      saved={row ? 'Đã lưu công tác' : 'Đã thêm công tác'}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Mã" htmlFor="code"><Input id="code" value={f.code} onChange={(e) => set('code', e.target.value)} placeholder={row ? undefined : 'Tự sinh'} /></Field>
        <Field label="Công tác" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus={!row} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Đơn vị" htmlFor="unit"><UnitField id="unit" value={f.unit} onChange={(v) => set('unit', v)} /></Field>
        <Field label="Khối lượng hợp đồng" htmlFor="qty"><QuantityInput id="qty" value={f.quantity} onChange={(v) => set('quantity', v)} /></Field>
        <Field label="Phát sinh đã ký phụ lục" htmlFor="extra"><QuantityInput id="extra" value={f.extraQuantity} onChange={(v) => set('extraQuantity', v)} /></Field>
      </div>
      <Field label="Đơn giá" htmlFor="price"><MoneyInput id="price" value={f.unitPrice} onChange={(v) => set('unitPrice', v)} /></Field>
    </RecordSheet>
  );
}
