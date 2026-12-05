'use client';

import { api, Badge, Button, Card, confirm, DataTable, Dialog, DialogContent, Field, FilePicker, Input, MoneyInput, PageHeader, RowAction, Select, Sheet, Skeleton, Tabs, toast, useData, type Column } from '@home/ui';
import { Check, Download, GitCompare, Pencil, Plus, Send, Trash2, Undo2, Upload } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { BOOK_KIND, BOOK_STATUS, money, periodLabel, quantity, RATE_TYPE, RESOURCE_TYPE } from '@/lib/design-track';
import { vnDate } from '@/lib/schedule';
import { BookForm, ComparePeriods, type Book } from '../price-books-screen';

interface Price { id: string; code: string; type: string; name: string; unit: string; basePrice: number; freight: number; sitePrice: number; sourceRef: string; reviewNote: string; norms: number }
interface Norm { id: string; code: string; name: string; unit: string; chapter: string; otherMaterialPct: number | null; otherMachinePct: number | null; consumption: { code: string; type: string; name: string; unit: string; quantity: number }[] }
interface Rate { id: string; rateType: string; workType: string | null; rangeFrom: number | null; rangeTo: number | null; base: string | null; value: number; unit: string; basis: string }
interface Detail extends Book { docTitle: string; sourceNote: string; caveat: string; previousId: string | null; previous: { id: string; name: string; period: string } | null; prices: Price[]; norms: Norm[]; rates: Rate[]; missing: { code: string; norms: number }[]; canEdit: boolean; canSubmit: boolean; canApprove: boolean; canExpire: boolean }
type Tab = 'rows' | 'missing' | 'import' | 'info';
const TEMPLATE: Record<string, string> = {
  VL: 'stt_pdf,ten_vat_tu,quy_cach,don_vi,gia_chua_vat,ben_bai_hoac_nsx,khu_vuc_tieu_de,ma_g8_de_xuat,do_chac_chan',
  NC: 'stt_pdf,ten_goc,nhom,bac,vung,don_vi,don_gia,trang_pdf',
  M: 'stt_pdf,ma_hieu,ten_may,vung,don_vi,gia_ca_may,trang_pdf',
};

/** SCR-T3-16: one book's rows, the resources its norms need but nobody priced, the CSV import and the approval. */
export function PriceBookScreen({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { data: b, reload } = useData<Detail>(`/api/price-books/${id}`);
  const { data: lists } = useData<{ regions: { code: string; name: string }[]; workTypes: { code: string; name: string }[] }>('/api/price-books?size=1');
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'nap' ? 'import' : 'rows');
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [comparing, setComparing] = useState(false);
  if (!b) return <Skeleton className="h-96" />;
  const act = async (path: string, ok: string) => { try { await api(`/api/price-books/${id}/${path}`, { method: 'POST', body: {} }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const remove = async () => { if (!(await confirm(`Xoá bộ ${b.name}?`, { danger: true, confirmLabel: 'Xoá' }))) return; try { await api(`/api/price-books/${id}`, { method: 'DELETE' }); toast.success('Đã xoá bộ'); router.push('/du-toan/dinh-muc-don-gia'); } catch (e) { toast.error((e as Error).message); } };
  const removePrice = async (p: Price) => { try { await api(`/api/price-books/prices/${p.id}`, { method: 'DELETE' }); toast.success(`Đã xoá ${p.code}`); reload(); } catch (e) { toast.error((e as Error).message); } };
  const priceCols: Column<Price>[] = [
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (p) => p.code },
    { id: 'name', header: 'Tên', value: (p) => p.name },
    { id: 'type', header: 'Loại', filter: true, value: (p) => RESOURCE_TYPE[p.type] ?? p.type },
    { id: 'unit', header: 'Đơn vị', value: (p) => p.unit },
    { id: 'base', header: 'Giá chưa GTGT', kind: 'number', value: (p) => money(p.basePrice) },
    { id: 'freight', header: 'Cước đến hiện trường', kind: 'number', value: (p) => (p.freight ? money(p.freight) : null) },
    { id: 'site', header: 'Giá hiện trường', kind: 'number', value: (p) => money(p.sitePrice) },
    { id: 'src', header: 'Nguồn dòng', optional: true, value: (p) => p.sourceRef || null },
    { id: 'review', header: 'Cần xem lại', optional: true, value: (p) => p.reviewNote || null },
    { id: 'norms', header: 'Số định mức dùng', kind: 'number', value: (p) => p.norms || null },
    { id: 'act', header: '', kind: 'actions', cell: (p) => (b.canEdit ? <RowAction label="Xoá dòng" icon={<Trash2 />} danger onClick={() => removePrice(p)} /> : null) },
  ];
  const normCols: Column<Norm>[] = [
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (n) => n.code },
    { id: 'name', header: 'Tên công tác', value: (n) => n.name },
    { id: 'unit', header: 'Đơn vị', value: (n) => n.unit },
    { id: 'chapter', header: 'Nhóm', filter: true, value: (n) => n.chapter || null },
    { id: 'vlk', header: 'Vật liệu khác %', kind: 'number', value: (n) => n.otherMaterialPct },
    { id: 'mk', header: 'Máy khác %', kind: 'number', value: (n) => n.otherMachinePct },
    { id: 'cons', header: 'Hao phí', cell: (n) => <div className="flex flex-col text-xs">{n.consumption.map((c) => <span key={c.code + c.type}>{c.code} · {c.name}: <b>{quantity(c.quantity)}</b> {c.unit}</span>)}</div> },
  ];
  const rateCols: Column<Rate>[] = [
    { id: 'type', header: 'Loại', value: (r) => RATE_TYPE[r.rateType] ?? r.rateType },
    { id: 'wt', header: 'Loại công trình', value: (r) => (r.workType ? lists?.workTypes.find((w) => w.code === r.workType)?.name ?? r.workType : 'Mọi loại') },
    { id: 'range', header: 'Thang chi phí', value: (r) => (r.rangeFrom === null && r.rangeTo === null ? null : `${money(r.rangeFrom)} – ${money(r.rangeTo)}`) },
    { id: 'base', header: 'Cơ sở tính', value: (r) => r.base ?? 'T' },
    { id: 'value', header: 'Giá trị', kind: 'number', value: (r) => `${r.value}${r.unit === 'PERCENT' ? '%' : ''}` },
    { id: 'basis', header: 'Căn cứ', optional: true, value: (r) => r.basis || null },
  ];
  const missCols: Column<Detail['missing'][number]>[] = [
    { id: 'code', header: 'Mã tài nguyên', kind: 'code', value: (m) => m.code },
    { id: 'n', header: 'Số định mức dùng', kind: 'number', value: (m) => m.norms },
  ];
  const kinds = b.kind === 'GOP' ? ['VL', 'NC', 'M'] : [b.kind];
  return (
    <>
      <PageHeader title={b.name} description={`${BOOK_KIND[b.kind] ?? b.kind} · ${periodLabel(b.period)} · ${b.code}`}
        actions={<div className="flex flex-wrap gap-2">
          <Badge tone={BOOK_STATUS[b.status]?.tone ?? 'neutral'}>{BOOK_STATUS[b.status]?.label ?? b.status}</Badge>
          {b.testOnly && <Badge tone="violet">Kiểm thử</Badge>}
          {b.prices.length > 0 && <Button onClick={() => setComparing(true)}><GitCompare />So sánh kỳ</Button>}
          {b.canSubmit && <Button variant="primary" onClick={() => act('submit', 'Đã gửi duyệt')}><Send />Gửi duyệt</Button>}
          {b.canApprove && <Button variant="primary" onClick={() => act('approve', 'Bộ đã hiệu lực')}><Check />Duyệt</Button>}
          {b.canApprove && <Button onClick={() => act('return', 'Đã trả lại')}><Undo2 />Trả lại</Button>}
          {b.canExpire && <Button onClick={() => act('expire', 'Bộ đã hết hiệu lực')}>Hết hiệu lực</Button>}
          {b.canEdit && <Button onClick={remove}><Trash2 />Xoá</Button>}
        </div>} />
      {b.caveat && <Card className="mb-4 border-warning/40 bg-warning-soft p-3 text-sm text-warning">{b.caveat}</Card>}
      <Tabs className="mb-4" tabs={[{ value: 'rows' as Tab, label: 'Dòng dữ liệu', count: b.prices.length + b.norms.length + b.rates.length }, { value: 'missing' as Tab, label: 'Thiếu giá', count: b.missing.length }, ...(b.canEdit && b.kind !== 'DM' && b.kind !== 'HS' ? [{ value: 'import' as Tab, label: 'Nạp CSV' }] : []), { value: 'info' as Tab, label: 'Thông tin' }]} value={tab} onChange={setTab} />
      {tab === 'rows' && <div className="flex flex-col gap-5">
        {(b.prices.length > 0 || b.canEdit) && b.kind !== 'DM' && b.kind !== 'HS' && <DataTable columns={priceCols} rows={b.prices} rowKey={(p) => p.id} paging="local" actions={b.canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm dòng giá</Button>} emptyText="Bộ chưa có giá; nạp CSV hoặc thêm dòng" />}
        {b.norms.length > 0 && <DataTable columns={normCols} rows={b.norms} rowKey={(n) => n.id} paging="local" emptyText="Bộ chưa có định mức" />}
        {/* short list: a book holds a dozen rates at most */}
        {b.rates.length > 0 && <DataTable columns={rateCols} rows={b.rates} rowKey={(r) => r.id} emptyText="Bộ chưa có hệ số" />}
      </div>}
      {tab === 'missing' && <DataTable columns={missCols} rows={b.missing} rowKey={(m) => m.code} paging="local" emptyText="Mọi tài nguyên định mức dùng đều đã có giá" />}
      {tab === 'import' && <ImportCsv book={b} kinds={kinds} onDone={() => { reload(); setTab('rows'); }} />}
      {tab === 'info' && (
        <Card className="p-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {[['Khu vực', lists?.regions.find((r) => r.code === b.region)?.name ?? (b.region || '—')], ['Loại công trình', b.workType ? lists?.workTypes.find((w) => w.code === b.workType)?.name ?? b.workType : 'Mọi loại'], ['Số hiệu văn bản', b.docNumber || '—'], ['Ngày ban hành', vnDate(b.issuedOn)], ['Cơ quan ban hành', b.issuer || '—'], ['Trích yếu', b.docTitle || '—'], ['Liên kết', b.sourceUrl || '—'], ['Tệp nguồn', b.sourceFile || '—'], ['Hiệu lực', `${vnDate(b.validFrom)}${b.validTo ? ` – ${vnDate(b.validTo)}` : ''}`], ['Thay bản', b.previous ? `${b.previous.name} · ${periodLabel(b.previous.period)}` : '—'], ['Mô tả nguồn', b.sourceNote || '—']].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="break-words text-navy">{v}</dd></div>)}
          </dl>
          {b.canEdit && <Button className="mt-4" onClick={() => setEditing(true)}><Pencil />Sửa thông tin</Button>}
        </Card>
      )}
      <Sheet open={editing} onOpenChange={setEditing}>{editing && lists && <BookForm regions={lists.regions} workTypes={lists.workTypes} row={b} onDone={() => { setEditing(false); reload(); }} />}</Sheet>
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <AddPrice book={b} kinds={kinds} onDone={() => { setAdding(false); reload(); }} />}</Dialog>
      <Dialog open={comparing} onOpenChange={setComparing}>{comparing && <ComparePeriods initial={b.previousId ?? undefined} />}</Dialog>
    </>
  );
}

interface DryRun { rows: { code: string; type: string; name: string; unit: string; basePrice: number }[]; errors: { line: number; message: string }[]; skipped: number }

function ImportCsv({ book, kinds, onDone }: { book: Detail; kinds: string[]; onDone: () => void }) {
  const [format, setFormat] = useState(kinds[0]!);
  const [region, setRegion] = useState('III');
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<DryRun | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (apply: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await api<DryRun>(`/api/price-books/${book.id}/import`, { method: 'POST', body: { format, csv: await file.text(), region: format === 'VL' ? undefined : region, apply, fileName: file.name } });
      if (apply) { toast.success(`Đã nạp ${r.rows.length} dòng giá`); onDone(); } else setRes(r);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const template = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`${TEMPLATE[format]}\n`], { type: 'text/csv' })); a.download = `mau-${format.toLowerCase()}.csv`; a.click(); };
  const cols: Column<DryRun['rows'][number]>[] = [
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên', value: (r) => r.name },
    { id: 'unit', header: 'Đơn vị', value: (r) => r.unit },
    { id: 'price', header: 'Đơn giá', kind: 'number', value: (r) => money(r.basePrice) },
  ];
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        {kinds.length > 1 && <Field label="Phần dữ liệu" htmlFor="ic-f"><Select id="ic-f" value={format} options={kinds.map((k) => ({ value: k, label: RESOURCE_TYPE[k]! }))} onChange={(v) => { setFormat(v); setRes(null); }} /></Field>}
        {format !== 'VL' && <Field label="Vùng nhân công, ca máy" htmlFor="ic-r"><Select id="ic-r" value={region} options={['II', 'III', 'IV'].map((v) => ({ value: v, label: `Vùng ${v}` }))} onChange={(v) => { setRegion(v); setRes(null); }} /></Field>}
        <Field label="Tệp CSV" htmlFor="ic-file"><FilePicker id="ic-file" accept=".csv,text/csv" file={file} onChange={(f) => { setFile(f); setRes(null); }} /></Field>
        <Button onClick={template}><Download />Tải mẫu CSV</Button>
        <Button disabled={!file || busy} onClick={() => run(false)}><Upload />Chạy thử</Button>
        <Button variant="primary" disabled={!res || res.errors.length > 0 || busy} onClick={() => run(true)}>Nạp {res ? res.rows.length : ''} dòng</Button>
      </div>
      {res && <>
        <p className="text-sm">{res.rows.length} dòng hợp lệ · {res.errors.length} dòng lỗi · {res.skipped} dòng khác vùng bỏ qua</p>
        {res.errors.length > 0 && <div className="text-sm text-danger">{res.errors.slice(0, 50).map((e) => <p key={`${e.line}-${e.message}`}>Dòng {e.line}: {e.message}</p>)}</div>}
        <DataTable columns={cols} rows={res.rows} rowKey={(r) => r.code} paging="local" emptyText="Không có dòng hợp lệ" />
      </>}
    </Card>
  );
}

function AddPrice({ book, kinds, onDone }: { book: Detail; kinds: string[]; onDone: () => void }) {
  const [f, setF] = useState({ code: '', type: kinds[0]!, name: '', unit: '', basePrice: null as number | null, freight: null as number | null });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { try { await api(`/api/price-books/${book.id}/prices`, { method: 'POST', body: { ...f, basePrice: f.basePrice ?? 0, freight: f.freight ?? 0 } }); toast.success(`Đã thêm ${f.code}`); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title="Thêm dòng giá" footer={<Button variant="primary" disabled={!f.code.trim() || !f.name.trim() || f.basePrice === null} onClick={save}>Thêm</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Mã hiệu" htmlFor="ap-code"><Input id="ap-code" value={f.code} onChange={(e) => set('code', e.target.value)} autoFocus /></Field>
        <Field label="Loại" htmlFor="ap-type"><Select id="ap-type" value={f.type} options={kinds.map((k) => ({ value: k, label: RESOURCE_TYPE[k]! }))} onChange={(v) => set('type', v)} /></Field>
        <div className="sm:col-span-2"><Field label="Tên" htmlFor="ap-name"><Input id="ap-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field></div>
        <Field label="Đơn vị" htmlFor="ap-unit"><Input id="ap-unit" value={f.unit} onChange={(e) => set('unit', e.target.value)} /></Field>
        <Field label="Giá chưa GTGT" htmlFor="ap-price"><MoneyInput id="ap-price" value={f.basePrice} onChange={(v) => set('basePrice', v)} /></Field>
        <Field label="Cước đến hiện trường" htmlFor="ap-fr"><MoneyInput id="ap-fr" value={f.freight} onChange={(v) => set('freight', v)} /></Field>
      </div>
    </DialogContent>
  );
}
