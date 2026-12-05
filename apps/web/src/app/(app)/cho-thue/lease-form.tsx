'use client';

import { api, Button, Checkbox, DataTable, DatePicker, Field, formatMoney, Input, MoneyInput, MultiSelect, PageHeader, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { today, useSaleProject } from '@/lib/sales';

interface UnitOption { value: string; label: string; kind: string; group: string | null; rent: number | null; depositMonths: number | null; reason: string | null }
interface ProspectOption { value: string; label: string; name: string; phone: string; kind: string; idNo: string; purpose: string }
interface Line { unitId: string; rent: number; deposit: number }
export interface LeaseTerms {
  id?: string; projectCode: string; prospectId: string | null; tenantName: string; tenantKind: string; tenantIdNo: string; tenantPhone: string; tenantAddress: string; purpose: string;
  fromOn: string; toOn: string | null; payMonths: number; saleClause: boolean; legacy?: boolean; body?: string; lines: { unitId: string; code: string; rent: string; deposit: string }[];
}

const KINDS = [{ value: 'PERSON', label: 'Cá nhân' }, { value: 'COMPANY', label: 'Tổ chức' }];
const PAY = [1, 2, 3, 6, 12].map((n) => ({ value: String(n), label: n === 1 ? 'Hằng tháng' : `${n} tháng một lần` }));

/** BM-10 drawn from Pháp chế's template: tenant, units with rent and deposit, term, payment period; the sale clause is required. */
export function LeaseForm({ lease, onDone }: { lease?: LeaseTerms; onDone?: () => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const { project: picked, picker } = useSaleProject(true, 'BAN');
  const project = lease?.projectCode ?? picked;
  const { data: units } = useData<{ items: UnitOption[]; priceList: { quarter: string } | null }>(project ? `/api/sale/leases/units?project=${project}${lease?.id ? `&lease=${lease.id}` : ''}` : null);
  const { data: prospects } = useData<ProspectOption[]>(project ? `/api/sale/lease-prospects/options?project=${project}` : null);
  const legacy = !!lease?.legacy;
  const [f, setF] = useState({
    prospectId: lease?.prospectId ?? params.get('prospect') ?? '', tenantName: lease?.tenantName ?? '', tenantKind: lease?.tenantKind ?? 'PERSON', tenantIdNo: lease?.tenantIdNo ?? '', tenantPhone: lease?.tenantPhone ?? '',
    tenantAddress: lease?.tenantAddress ?? '', purpose: lease?.purpose ?? '', fromOn: lease?.fromOn ?? today(), toOn: lease?.toOn ?? '', payMonths: String(lease?.payMonths ?? 1), saleClause: lease?.saleClause ?? true,
  });
  const [lines, setLines] = useState<Line[]>(lease?.lines.map((l) => ({ unitId: l.unitId, rent: Number(l.rent), deposit: Number(l.deposit) })) ?? []);
  const [editBody, setEditBody] = useState(false);
  const [body, setBody] = useState(lease?.body ?? '');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState<{ rent: number | null; deposit: number | null }>({ rent: null, deposit: null });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const options = units?.items.filter((u) => !u.reason || lines.some((l) => l.unitId === u.value)) ?? [];
  const unit = (id: string) => units?.items.find((u) => u.value === id);
  const pickProspect = (id: string) => {
    const p = prospects?.find((x) => x.value === id);
    set({ prospectId: id, ...(p && { tenantName: p.name, tenantPhone: p.phone, tenantKind: p.kind, tenantIdNo: p.idNo, purpose: p.purpose }) });
  };
  // A prospect opened from the prospects tab fills the tenant once the list arrives.
  useEffect(() => { if (f.prospectId && prospects && !f.tenantName) pickProspect(f.prospectId); }, [prospects]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickUnits = (ids: string[]) => setLines(ids.map((id) => lines.find((l) => l.unitId === id) ?? { unitId: id, rent: unit(id)?.rent ?? 0, deposit: (unit(id)?.rent ?? 0) * (unit(id)?.depositMonths ?? 0) }));
  const setLine = (id: string, patch: Partial<Line>) => setLines((xs) => xs.map((x) => (x.unitId === id ? { ...x, ...patch } : x)));
  const ok = f.tenantName.trim().length >= 2 && lines.length > 0 && (legacy || (!!f.toOn && f.saleClause && lines.every((l) => l.rent > 0)));
  const why = f.tenantName.trim().length < 2 ? 'Ghi người thuê' : !lines.length ? 'Chọn sản phẩm thuê' : legacy ? '' : !f.toOn ? 'Chọn ngày hết hạn' : !lines.every((l) => l.rent > 0) ? 'Ghi giá thuê cho mọi căn' : !f.saleClause ? 'Tích điều khoản bán' : '';
  const save = async () => {
    setBusy(true);
    const payload = { projectCode: project, ...f, prospectId: f.prospectId || null, toOn: f.toOn || null, payMonths: Number(f.payMonths), lines, ...(editBody && body.trim() && { body }) };
    try {
      const r = await api<{ id: string }>(lease?.id ? `/api/sale/leases/${lease.id}` : '/api/sale/leases', { method: lease?.id ? 'PATCH' : 'POST', body: payload });
      toast.success(lease?.id ? 'Đã lưu hợp đồng thuê' : 'Đã lập hợp đồng thuê; Kế toán Ban xác nhận tiền cọc và kỳ đầu trước khi trình ký');
      if (onDone) onDone(); else router.push(`/cho-thue/${r.id}`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const cols: Column<Line>[] = [
    { id: 'unit', header: 'Căn', value: (l) => unit(l.unitId)?.label ?? lease?.lines.find((x) => x.unitId === l.unitId)?.code ?? '' },
    { id: 'rent', header: 'Giá thuê / tháng', kind: 'money', cell: (l) => <MoneyInput aria-label="Giá thuê" value={l.rent || null} onChange={(v) => setLine(l.unitId, { rent: v ?? 0 })} /> },
    { id: 'deposit', header: 'Tiền cọc', kind: 'money', cell: (l) => <MoneyInput aria-label="Tiền cọc" value={l.deposit || null} onChange={(v) => setLine(l.unitId, { deposit: v ?? 0 })} /> },
  ];
  if (!project) return <Skeleton className="h-64" />;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      {!lease && <PageHeader title="Lập hợp đồng thuê" description={units?.priceList ? `Giá gợi ý theo bảng giá thuê ${units.priceList.quarter.replace('-Q', ' quý ')}` : <>Dự án chưa có bảng giá thuê được duyệt, giá thuê ghi tay. <Link className="text-link" href="/cho-thue?tab=prices">Lập bảng giá thuê</Link></>} actions={picker} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {!legacy && <Field label="Khách thuê đã kiểm tra" htmlFor="lp"><Select id="lp" value={f.prospectId} options={prospects ?? []} placeholder={prospects?.length ? 'Chọn khách thuê' : 'Chưa có khách thuê đã kiểm tra'} onChange={pickProspect} /></Field>}
        <Field label="Người thuê" htmlFor="ln"><Input id="ln" value={f.tenantName} onChange={(e) => set({ tenantName: e.target.value })} /></Field>
        <Field label="Loại" htmlFor="lk"><Select id="lk" value={f.tenantKind} options={KINDS} onChange={(v) => set({ tenantKind: v })} /></Field>
        <Field label={f.tenantKind === 'COMPANY' ? 'Mã số doanh nghiệp' : 'Số CCCD'} htmlFor="li"><Input id="li" value={f.tenantIdNo} onChange={(e) => set({ tenantIdNo: e.target.value })} /></Field>
        <Field label="Điện thoại" htmlFor="lt"><Input id="lt" inputMode="tel" value={f.tenantPhone} onChange={(e) => set({ tenantPhone: e.target.value })} /></Field>
        <Field label="Địa chỉ" htmlFor="la"><Input id="la" value={f.tenantAddress} onChange={(e) => set({ tenantAddress: e.target.value })} /></Field>
        <Field label="Mục đích thuê" htmlFor="lu"><Input id="lu" value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} /></Field>
        <Field label="Từ ngày" htmlFor="lf"><DatePicker id="lf" value={f.fromOn} onChange={(v) => set({ fromOn: v })} /></Field>
        <Field label="Đến ngày" htmlFor="le"><DatePicker id="le" value={f.toOn} clearable={legacy} onChange={(v) => set({ toOn: v })} /></Field>
        <Field label="Kỳ thanh toán" htmlFor="lm"><Select id="lm" value={f.payMonths} options={PAY} onChange={(v) => set({ payMonths: v })} /></Field>
      </div>
      <Field label="Sản phẩm thuê" htmlFor="lx"><MultiSelect id="lx" value={lines.map((l) => l.unitId)} options={options} onChange={pickUnits} placeholder="Chọn căn trống, đã được Pháp chế xác nhận; giá thuê và tiền cọc ghi ở bảng hiện ra" /></Field>
      {lines.length > 1 && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Cùng giá thuê cho mọi căn" htmlFor="la-rent"><MoneyInput id="la-rent" value={all.rent} onChange={(v) => setAll({ ...all, rent: v })} /></Field>
          <Field label="Cùng tiền cọc cho mọi căn" htmlFor="la-dep"><MoneyInput id="la-dep" value={all.deposit} onChange={(v) => setAll({ ...all, deposit: v })} /></Field>
          <Button size="sm" onClick={() => setLines((xs) => xs.map((x) => ({ ...x, ...(all.rent !== null && { rent: all.rent }), ...(all.deposit !== null && { deposit: all.deposit }) })))}>Áp dụng cho {lines.length} căn</Button>
        </div>
      )}
      {lines.length > 0 && <DataTable columns={cols} rows={lines} rowKey={(l) => l.unitId} paging="local" />}
      {lines.length > 0 && <p className="text-sm text-muted">Tổng giá thuê {formatMoney(lines.reduce((s, l) => s + l.rent, 0))}/tháng · tiền cọc {formatMoney(lines.reduce((s, l) => s + l.deposit, 0))}</p>}
      {!legacy && <Checkbox checked={f.saleClause} onChange={(v) => set({ saleClause: v })}>Hợp đồng có điều khoản bán (bắt buộc)</Checkbox>}
      {!legacy && <Checkbox checked={editBody} onChange={setEditBody}>Sửa nội dung khác mẫu (Pháp chế kiểm tra, Tổng giám đốc duyệt)</Checkbox>}
      {editBody && <Field label="Nội dung hợp đồng" htmlFor="lb"><Textarea id="lb" rows={14} value={body} onChange={(e) => setBody(e.target.value)} /></Field>}
      <div className="flex items-center gap-3"><Button variant="primary" disabled={busy || !ok} onClick={save}>{lease?.id ? 'Lưu hợp đồng' : 'Lập hợp đồng'}</Button>{why && <span className="text-sm text-muted">{why}</span>}</div>
    </div>
  );
}
