'use client';

import { api, Badge, Button, buttonVariants, Card, confirm, DataTable, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, prompt, RowAction, Select, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { Calculator, Check, Coins, FileSpreadsheet, Gauge, GitCompare, Plus, RefreshCw, Send, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { classLabel } from '@/lib/bim';
import { APPROVAL, CALC, money, periodLabel, quantity } from '@/lib/design-track';
import { useBooks } from '../../dinh-muc-don-gia/price-books-screen';

interface Line { id: string; sectionId: string | null; lineNo: number; storey: string; group: string; code: string; name: string; unit: string; origin: string; ruleCodes: string[]; quantity: number; qtyAdjust: number | null; baseLineId: string | null; coef: number | null; coefBasis: string; sourceNote: string; manualVl: number | null; manualNc: number | null; manualM: number | null; unitVl: number | null; unitNc: number | null; unitM: number | null; amount: number | null; priceSource: string }
interface Section { id: string; name: string; sortOrder: number; totals: Record<string, number | null> }
type BookInfo = { id: string; name: string; period: string; testOnly: boolean; changed: boolean } | null;
interface Detail {
  id: string; projectCode: string; code: string; name: string; sourceKind: string; sourceLabel: string; readId: string | null; dwgTakeoffId: string | null; pricePeriod: string; region: string; workType: string; coveragePct: number | null; waiting: number; calcStatus: string; calculatedAt: string | null;
  missingPrices: { resource_code: string; line_count: number }[]; issues: { code: string; message: string }[]; totalBeforeTax: number | null; vat: number | null; totalAfterTax: number | null; totalRounded: number | null; note: string; status: string;
  books: Record<string, string | null>; bookInfo: Record<string, BookInfo>; snapshot: { fallback?: string[] }; testOnly: boolean; by: string | null; sections: Section[]; lines: Line[]; prices: boolean; canEdit: boolean; canSubmit: boolean; canDecide: boolean;
}
type Tab = 'input' | 'lines' | 'waiting' | 'extra' | 'thkp';
interface Waiting { state: string; cls: string; family: string; type: string; storey: string | null; n: number; volume: number; example: string }
const ORIGIN: Record<string, string> = { RULE: 'Theo quy tắc', MANUAL: 'Nhập tay', COEF: 'Theo hệ số' };
const PART: Record<string, string> = { norm: 'Định mức', vl: 'Vật liệu', nc: 'Nhân công', m: 'Ca máy', rate: 'Hệ số', fallback: 'Bộ dự phòng' };
const THKP: [string, string][] = [['vl', 'Chi phí vật liệu (VL)'], ['nc', 'Chi phí nhân công (NC)'], ['m', 'Chi phí máy (M)'], ['t', 'Chi phí trực tiếp (T)'], ['c', 'Chi phí chung (C)'], ['lt', 'Nhà tạm (LT)'], ['tt', 'Công việc không xác định khối lượng (TT)'], ['gt', 'Chi phí gián tiếp (GT)'], ['tl', 'Thu nhập chịu thuế tính trước (TL)'], ['g', 'Chi phí xây dựng trước thuế (G)'], ['vat', 'Thuế GTGT'], ['gxd', 'Chi phí xây dựng sau thuế (Gxd)'], ['rounded', 'Làm tròn']];

/** SCR-T3-19 «Chi tiết dự toán»: inputs, quantities by section, extra lines and the G8 cost summary; priced, sent and approved. */
export function EstimateScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: e, reload } = useData<Detail>(`/api/estimates/${id}`);
  const [tab, setTab] = useState<Tab>('lines');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [books, setBooks] = useState(false);
  const [pricing, setPricing] = useState<Line | null>(null);
  if (!e) return <Skeleton className="h-96" />;
  const post = async (path: string, ok: string, body: unknown = {}) => {
    setBusy(true);
    try { const r = await api<{ status?: string; missing?: number }>(`/api/estimates/${id}/${path}`, { method: 'POST', body }); toast.success(path === 'calculate' && r.status === 'BLOCKED' ? `Còn ${r.missing} tài nguyên thiếu giá; dự toán chưa gửi được` : ok); reload(); } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };
  const giveBack = async () => { const note = await prompt('Lý do trả lại', { confirmLabel: 'Trả lại' }); if (note) await post('return', 'Đã trả lại dự toán', { note }); };
  const remove = async () => { if (!(await confirm(`Xoá dự toán ${e.code}?`, { danger: true, confirmLabel: 'Xoá' }))) return; try { await api(`/api/estimates/${id}`, { method: 'DELETE' }); toast.success('Đã xoá dự toán'); router.push(`/du-toan/chi-tiet?project=${e.projectCode}`); } catch (err) { toast.error((err as Error).message); } };
  const removeLine = async (l: Line) => { try { await api(`/api/estimates/${id}/lines/${l.id}`, { method: 'DELETE' }); toast.success('Đã xoá dòng'); reload(); } catch (err) { toast.error((err as Error).message); } };
  const section = new Map(e.sections.map((s) => [s.id, s.name]));
  const unit = (l: Line) => (l.unitVl === null && l.unitNc === null && l.unitM === null ? null : (l.unitVl ?? 0) + (l.unitNc ?? 0) + (l.unitM ?? 0));
  const lineCols: Column<Line>[] = [
    { id: 'no', header: 'STT', kind: 'number', value: (l) => l.lineNo },
    { id: 'section', header: 'Hạng mục', filter: true, value: (l) => (l.sectionId ? section.get(l.sectionId) : null) },
    { id: 'storey', header: 'Tầng', optional: true, value: (l) => l.storey || null },
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (l) => l.code || null },
    { id: 'name', header: 'Tên công tác', value: (l) => l.name },
    { id: 'unit', header: 'Đơn vị', value: (l) => l.unit },
    { id: 'qty', header: 'Khối lượng', kind: 'number', value: (l) => quantity(l.qtyAdjust ?? l.quantity) },
    ...(e.prices ? [
      { id: 'vl', header: 'Đơn giá VL', kind: 'number', value: (l) => money(l.unitVl) },
      { id: 'nc', header: 'Đơn giá NC', kind: 'number', value: (l) => money(l.unitNc) },
      { id: 'm', header: 'Đơn giá M', kind: 'number', value: (l) => money(l.unitM) },
      { id: 'amount', header: 'Thành tiền', kind: 'number', value: (l) => money(l.amount) },
    ] as Column<Line>[] : []),
    { id: 'src', header: 'Nguồn giá', kind: 'status', cell: (l) => (l.priceSource === 'MISSING' ? <Badge tone="danger">Thiếu giá</Badge> : l.priceSource === 'MANUAL' ? <Badge tone="info">Nhập tay</Badge> : l.priceSource === 'NORM' ? <Badge tone="success">Định mức</Badge> : null) },
    { id: 'origin', header: 'Nguồn khối lượng', filter: true, value: (l) => ORIGIN[l.origin] ?? l.origin },
    { id: 'act', header: '', kind: 'actions', cell: (l) => (e.canEdit ? <span className="flex gap-1"><RowAction label="Nhập đơn giá tay" icon={<Coins />} onClick={() => setPricing(l)} />{l.origin !== 'RULE' && <RowAction label="Xoá dòng" icon={<Trash2 />} danger onClick={() => removeLine(l)} />}</span> : null) },
  ];
  const extra = e.lines.filter((l) => l.origin !== 'RULE');
  const thkpRows = THKP.map(([k, label]) => ({ k, label, values: e.sections.map((s) => s.totals[k] ?? null) }));
  const thkpCols: Column<(typeof thkpRows)[number]>[] = [
    { id: 'label', header: 'Khoản mục', value: (r) => r.label },
    ...e.sections.map((s, i) => ({ id: s.id, header: s.name, kind: 'number' as const, value: (r: (typeof thkpRows)[number]) => money(r.values[i]) })),
    { id: 'sum', header: 'Tổng', kind: 'number', value: (r) => money(r.values.some((v) => v !== null) ? r.values.reduce<number>((a, v) => a + (v ?? 0), 0) : null) },
  ];
  const fallback = e.snapshot?.fallback ?? [];
  return (
    <>
      <PageHeader title={e.name} description={`${APPROVAL[e.status]?.label === 'Nháp' ? 'Dự toán nháp' : APPROVAL[e.status]?.label}${e.testOnly ? ' — chỉ để kiểm thử' : ''} · ${e.code} · Đơn giá áp dụng: ${periodLabel(e.pricePeriod)}`}
        actions={<div className="flex flex-wrap gap-2">
          {e.canEdit && e.readId && <Button disabled={busy} onClick={() => post('reapply', 'Đã áp lại quy tắc và tính lại')}><RefreshCw />Áp lại quy tắc</Button>}
          {e.canEdit && <Button disabled={busy} onClick={() => post('calculate', 'Đã tính dự toán')}><Calculator />Tính</Button>}
          <Button onClick={() => router.push(`/du-toan/chi-tiet?project=${e.projectCode}`)}><GitCompare />So sánh với…</Button>
          <a href={`/api/estimates/${id}/export`} download className={buttonVariants()}><FileSpreadsheet />Xuất Excel G8</a>
          {e.canSubmit && <Button variant="primary" disabled={busy || e.calcStatus !== 'OK'} onClick={() => post('submit', 'Đã gửi duyệt')}><Send />Gửi duyệt</Button>}
          {e.canDecide && <Button variant="primary" disabled={busy} onClick={() => post('approve', 'Đã duyệt dự toán')}><Check />Duyệt</Button>}
          {e.canDecide && <Button disabled={busy} onClick={giveBack}><Undo2 />Trả lại</Button>}
          {e.canEdit && <Button onClick={remove}><Trash2 />Xoá</Button>}
        </div>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Độ phủ theo cấu kiện" value={e.coveragePct === null ? '—' : `${quantity(e.coveragePct)}%`} hint={e.waiting ? `${e.waiting} cấu kiện chờ ghép` : undefined} icon={Gauge} tone="info" />
        <StatCard label="Tình trạng tính" value={CALC[e.calcStatus]?.label ?? e.calcStatus} hint={e.missingPrices.length ? `${e.missingPrices.length} tài nguyên thiếu giá` : undefined} icon={Calculator} tone={CALC[e.calcStatus]?.tone ?? 'neutral'} />
        <StatCard label="Chi phí xây dựng trước thuế" value={e.prices ? money(e.totalBeforeTax) : '—'} icon={Coins} tone="success" />
        <StatCard label="Sau thuế (làm tròn)" value={e.prices ? money(e.totalRounded ?? e.totalAfterTax) : '—'} icon={Coins} tone="violet" />
      </div>
      {e.missingPrices.length > 0 && (
        <Card className="mb-4 border-danger/40 bg-danger-soft p-3 text-sm text-danger">
          <b>Tài nguyên thiếu giá</b> — dòng thiếu giá không cộng vào tổng và chặn gửi duyệt: {e.missingPrices.map((m) => `${m.resource_code} (${m.line_count} dòng)`).join(', ')}
        </Card>
      )}
      {e.issues.some((i) => i.code !== 'MISSING_PRICE') && (
        <Card className="mb-4 max-h-40 overflow-y-auto border-warning/40 bg-warning-soft p-3 text-sm text-warning">
          <b>{e.issues.filter((i) => i.code !== 'MISSING_PRICE').length} dòng chặn tính</b> — thiếu định mức hoặc hệ số; nhập đơn giá tay cho dòng hoặc đổi bộ giá:
          {e.issues.filter((i) => i.code !== 'MISSING_PRICE').map((i) => <p key={i.message}>{i.message}</p>)}
        </Card>
      )}
      {fallback.length > 0 && <Card className="mb-4 border-warning/40 bg-warning-soft p-3 text-sm text-warning">Có giá lấy từ bộ khác: {fallback.join(', ')}</Card>}
      <Tabs className="mb-4" tabs={[{ value: 'input' as Tab, label: 'Đầu vào' }, { value: 'lines' as Tab, label: 'Khối lượng', count: e.lines.length }, ...(e.readId ? [{ value: 'waiting' as Tab, label: 'Danh sách chờ', count: e.waiting }] : []), { value: 'extra' as Tab, label: 'Dòng bổ sung', count: extra.length }, ...(e.prices ? [{ value: 'thkp' as Tab, label: 'Tổng hợp chi phí' }] : [])]} value={tab} onChange={setTab} />
      {tab === 'input' && (
        <Card className="p-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            {Object.entries(PART).map(([k, label]) => { const b = e.bookInfo[k]; return <div key={k}><dt className="text-muted">{label}</dt><dd className="text-navy">{b ? `${b.name} · ${periodLabel(b.period)}` : '—'}{b?.testOnly && <Badge className="ml-1" tone="violet">Kiểm thử</Badge>}{b?.changed && <Badge className="ml-1" tone="warning">Bộ đã đổi từ lần tính trước</Badge>}</dd></div>; })}
            <div><dt className="text-muted">Nguồn khối lượng</dt><dd className="text-navy">{e.readId ? <Link className="text-primary hover:underline" href={`/thiet-ke/mo-hinh/${e.readId}`}>{e.sourceLabel}</Link> : e.dwgTakeoffId ? <Link className="text-primary hover:underline" href={`/thiet-ke/mo-hinh/dwg/${e.dwgTakeoffId}`}>{e.sourceLabel}</Link> : e.sourceLabel || '—'}</dd></div>
            <div><dt className="text-muted">Người lập</dt><dd className="text-navy">{e.by ?? '—'}</dd></div>
            {e.note && <div><dt className="text-muted">Ghi chú</dt><dd className="text-navy">{e.note}</dd></div>}
          </dl>
          {e.canEdit && <Button className="mt-4" onClick={() => setBooks(true)}>Đổi bộ giá</Button>}
        </Card>
      )}
      {tab === 'lines' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={lineCols} rows={e.lines} rowKey={(l) => l.id} paging="local" emptyText="Dự toán chưa có dòng" />}
      {tab === 'waiting' && e.readId && <WaitingTab id={id} />}
      {tab === 'extra' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={lineCols} rows={extra} rowKey={(l) => l.id} paging="local" actions={e.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Thêm dòng</Button>} emptyText="Chưa có dòng bổ sung" />}
      {/* short list: thirteen fixed G8 cost items */}
      {tab === 'thkp' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={thkpCols} rows={thkpRows} rowKey={(r) => r.k} emptyText="Chưa tính" />}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <AddLine estimate={e} onDone={() => { setAdding(false); reload(); }} />}</Dialog>
      <Dialog open={!!pricing} onOpenChange={(v) => !v && setPricing(null)}>{pricing && <PriceLine estimateId={id} line={pricing} onDone={() => { setPricing(null); reload(); }} />}</Dialog>
      <Dialog open={books} onOpenChange={setBooks}>{books && <ChangeBooks estimate={e} onDone={() => { setBooks(false); reload(); }} />}</Dialog>
    </>
  );
}

function AddLine({ estimate: e, onDone }: { estimate: Detail; onDone: () => void }) {
  const [mode, setMode] = useState<'manual' | 'coef'>('manual');
  const [f, setF] = useState({ section: e.sections[0]?.name ?? '', code: '', name: '', unit: '', quantity: '', sourceNote: '', baseLineId: '', coef: '', coefBasis: '' });
  const [prices, setPrices] = useState<{ vl: number | null; nc: number | null; m: number | null }>({ vl: null, nc: null, m: null });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const base = e.lines.find((l) => l.id === f.baseLineId);
  const save = async () => {
    const num = (s: string) => Number(s.replace(',', '.'));
    const body = mode === 'coef'
      ? { section: f.section, code: f.code || base?.code, name: f.name || `${base?.name} × ${f.coef}`, unit: f.unit || base?.unit, quantity: (base ? base.qtyAdjust ?? base.quantity : 0) * num(f.coef), baseLineId: f.baseLineId, coef: num(f.coef), coefBasis: f.coefBasis, sourceNote: f.sourceNote }
      : { section: f.section, code: f.code, name: f.name, unit: f.unit, quantity: num(f.quantity), sourceNote: f.sourceNote, manualVl: prices.vl, manualNc: prices.nc, manualM: prices.m };
    try { await api(`/api/estimates/${e.id}/lines`, { method: 'POST', body }); toast.success('Đã thêm dòng'); onDone(); } catch (err) { toast.error((err as Error).message); }
  };
  const ok = mode === 'coef' ? !!f.baseLineId && !!f.coef && !!f.coefBasis.trim() : !!f.name.trim() && !!f.quantity;
  return (
    <DialogContent title="Thêm dòng bổ sung" size="lg" footer={<Button variant="primary" disabled={!ok} onClick={save}>Thêm</Button>}>
      <div className="flex flex-col gap-4">
        <Tabs tabs={[{ value: 'manual', label: 'Nhập tay' }, { value: 'coef', label: 'Theo hệ số' }]} value={mode} onChange={setMode} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hạng mục" htmlFor="al-sec"><Select id="al-sec" value={f.section || undefined} options={e.sections.map((s) => ({ value: s.name, label: s.name }))} onChange={(v) => set('section', v)} /></Field>
          <Field label="Mã hiệu định mức" htmlFor="al-code"><Input id="al-code" value={f.code} onChange={(x) => set('code', x.target.value)} /></Field>
          <div className="sm:col-span-2"><Field label="Tên công tác" htmlFor="al-name"><Input id="al-name" value={f.name} onChange={(x) => set('name', x.target.value)} /></Field></div>
          <Field label="Đơn vị" htmlFor="al-unit"><Input id="al-unit" value={f.unit} onChange={(x) => set('unit', x.target.value)} /></Field>
          {mode === 'manual' ? <>
            <Field label="Khối lượng" htmlFor="al-qty"><Input id="al-qty" inputMode="decimal" value={f.quantity} onChange={(x) => set('quantity', x.target.value)} /></Field>
            <Field label="Đơn giá vật liệu" htmlFor="al-vl"><MoneyInput id="al-vl" value={prices.vl} onChange={(v) => setPrices((p) => ({ ...p, vl: v }))} /></Field>
            <Field label="Đơn giá nhân công" htmlFor="al-nc"><MoneyInput id="al-nc" value={prices.nc} onChange={(v) => setPrices((p) => ({ ...p, nc: v }))} /></Field>
            <Field label="Đơn giá máy" htmlFor="al-m"><MoneyInput id="al-m" value={prices.m} onChange={(v) => setPrices((p) => ({ ...p, m: v }))} /></Field>
          </> : <>
            <div className="sm:col-span-2"><Field label="Dòng gốc" htmlFor="al-base"><Select id="al-base" value={f.baseLineId || undefined} options={e.lines.filter((l) => l.origin !== 'COEF').map((l) => ({ value: l.id, label: `${l.lineNo}. ${l.code} · ${l.name}` }))} onChange={(v) => set('baseLineId', v)} placeholder="Chọn dòng gốc" /></Field></div>
            <Field label="Hệ số" htmlFor="al-coef"><Input id="al-coef" inputMode="decimal" value={f.coef} onChange={(x) => set('coef', x.target.value)} /></Field>
            <Field label="Căn cứ hệ số" htmlFor="al-basis"><Input id="al-basis" value={f.coefBasis} onChange={(x) => set('coefBasis', x.target.value)} /></Field>
          </>}
          <div className="sm:col-span-2"><Field label="Nguồn số liệu" htmlFor="al-src"><Input id="al-src" value={f.sourceNote} onChange={(x) => set('sourceNote', x.target.value)} /></Field></div>
        </div>
      </div>
    </DialogContent>
  );
}

function ChangeBooks({ estimate: e, onDone }: { estimate: Detail; onDone: () => void }) {
  const books = useBooks('DM,VL,NC,M,HS,GOP');
  const [pick, setPick] = useState<Record<string, string>>(Object.fromEntries(Object.keys(PART).map((k) => [k, e.books[k] ?? ''])));
  const kinds: Record<string, string[]> = { norm: ['DM', 'GOP'], vl: ['VL', 'GOP'], nc: ['NC', 'GOP'], m: ['M', 'GOP'], rate: ['HS', 'GOP'], fallback: ['VL', 'NC', 'M', 'GOP'] };
  const save = async () => { try { await api(`/api/estimates/${e.id}`, { method: 'PATCH', body: { books: Object.fromEntries(Object.entries(pick).map(([k, v]) => [k, v || null])) } }); await api(`/api/estimates/${e.id}/calculate`, { method: 'POST', body: {} }); toast.success('Đã đổi bộ giá và tính lại'); onDone(); } catch (err) { toast.error((err as Error).message); } };
  return (
    <DialogContent title="Đổi bộ giá" footer={<Button variant="primary" onClick={save}>Lưu và tính lại</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(PART).map(([k, label]) => <Field key={k} label={label} htmlFor={`cb-${k}`}><Select id={`cb-${k}`} value={pick[k] || undefined} options={books.filter((b) => kinds[k]!.includes(b.kind)).map((b) => ({ value: b.id, label: `${b.name} · ${periodLabel(b.period)}` }))} onChange={(v) => setPick((p) => ({ ...p, [k]: v }))} placeholder="Không dùng" /></Field>)}
      </div>
    </DialogContent>
  );
}

/** A «TT» line (agreed price) or one the norm book lacks is priced by hand; the calculator then takes it as given. */
function PriceLine({ estimateId, line: l, onDone }: { estimateId: string; line: Line; onDone: () => void }) {
  const [p, setP] = useState({ vl: l.manualVl, nc: l.manualNc, m: l.manualM });
  const save = async () => { try { await api(`/api/estimates/${estimateId}/lines/${l.id}`, { method: 'PATCH', body: { name: l.name, code: l.code, unit: l.unit, quantity: l.quantity, manualVl: p.vl, manualNc: p.nc, manualM: p.m } }); toast.success('Đã nhập đơn giá và tính lại'); onDone(); } catch (err) { toast.error((err as Error).message); } };
  return (
    <DialogContent title="Nhập đơn giá tay" description={`${l.lineNo}. ${l.code} · ${l.name}`} footer={<Button variant="primary" disabled={p.vl === null && p.nc === null && p.m === null} onClick={save}>Lưu và tính lại</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Vật liệu" htmlFor="pl-vl"><MoneyInput id="pl-vl" value={p.vl} onChange={(v) => setP((x) => ({ ...x, vl: v }))} /></Field>
        <Field label="Nhân công" htmlFor="pl-nc"><MoneyInput id="pl-nc" value={p.nc} onChange={(v) => setP((x) => ({ ...x, nc: v }))} /></Field>
        <Field label="Máy" htmlFor="pl-m"><MoneyInput id="pl-m" value={p.m} onChange={(v) => setP((x) => ({ ...x, m: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

const WAIT: Record<string, string> = { WAITING: 'Chưa có quy tắc', CONFLICT: 'Xung đột quy tắc', EXCLUDED: 'Loại trừ', NO_NUMBER: 'Không có số (hình học lỗi, khối kín)' };
/** C6 «Danh sách chờ»: elements of the model no rule turned into a line, by type × storey. */
function WaitingTab({ id }: { id: string }) {
  const { data } = useData<{ groups: Waiting[] }>(`/api/estimates/${id}/waiting`);
  const cols: Column<Waiting>[] = [
    { id: 'state', header: 'Tình trạng', kind: 'status', cell: (w) => <Badge tone={w.state === 'CONFLICT' ? 'danger' : w.state === 'WAITING' ? 'warning' : 'neutral'}>{WAIT[w.state] ?? w.state}</Badge> },
    { id: 'cls', header: 'Loại cấu kiện', value: (w) => classLabel(w.cls) },
    { id: 'ft', header: 'Họ/loại', value: (w) => [w.family, w.type].filter(Boolean).join(' · ') || null },
    { id: 'storey', header: 'Tầng', value: (w) => w.storey },
    { id: 'n', header: 'Số cấu kiện', kind: 'number', value: (w) => w.n },
    { id: 'v', header: 'Thể tích m³', kind: 'number', value: (w) => quantity(w.volume) },
    { id: 'ex', header: 'GlobalId ví dụ', kind: 'code', value: (w) => w.example },
  ];
  return <DataTable
    // no export: the screen has its own Excel button
    noExport
    columns={cols} rows={data?.groups} rowKey={(w) => w.example} loading={!data} paging="local" emptyText="Mọi cấu kiện đã ghép" />;
}
