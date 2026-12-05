'use client';

import { api, Button, Checkbox, cn, DatePicker, Field, Input, MoneyInput, MultiSelect, PageHeader, SearchSelect, Select, Sheet, SheetContent, Skeleton, StackingPlan, Textarea, toast, useData, type PlanFloor } from '@home/ui';
import { Building2, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { agentOptions, customerOptions, dong, left, money, SELLER_SOURCE, UNIT_STATUS, useSaleProject, type SellerSource, type UnitStatus } from '@/lib/sales';
import { UnitHistory, UnitSheet } from './unit-history';

interface Policy { id: string; kind: 'DISCOUNT' | 'PAYMENT_PLAN' | 'GIFT'; name: string; percent: number | null; amount: number | null; gift: string; condition: string; plan: { title: string; percent: number; days: number | null; maint?: boolean }[]; unitIds?: string[] }
interface Unit {
  id: string; code: string; block: string; floor: number | null; kind: string; bedrooms: number | null; landArea: number | null; floorArea: number | null; direction: string; view: string;
  status: UnitStatus; price: number | null; vatRate: number; deposit: number | null; priced: boolean; totalPrice: number | null; doorDir: string; balconyDir: string;
  hold: { code: string; status: string; expiresAt: string; customer: string | null } | null;
}
interface Board { priceList: { id: string; name: string; code: string } | null; eligible: boolean; setting: { holdHours: number; holdAmount: number }; policies: Policy[]; units: Unit[] }

/** «Tây Bắc-Đông Nam» → «TB-ĐN», as the Khối's board writes directions. */
const shortDirection = (d: string) => d.split('-').map((part) => part.trim().split(/\s+/).map((w) => w[0]?.toUpperCase() ?? '').join('')).join('-');

/** SL-01 «giỏ hàng»: the units of one block floor by floor, coloured by sale state; an available unit is held from here. */
export function BoardScreen({ canBook, canView, canLease }: { canBook: boolean; canView: boolean; canLease: boolean }) {
  const { project, picker } = useSaleProject();
  const { data, reload } = useData<Board>(project ? `/api/sale/units/board?project=${project}` : null);
  const [block, setBlock] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Unit | null>(null);
  const [history, setHistory] = useState<Unit | null>(null);
  const router = useRouter();
  useEffect(() => setBlock(''), [project]);

  const blocks = useMemo(() => [...new Set((data?.units ?? []).map((u) => u.block))], [data]);
  const active = block || blocks[0] || '';
  const kinds = useMemo(() => [...new Set((data?.units ?? []).map((u) => u.kind).filter(Boolean))], [data]);
  const inBlock = (data?.units ?? []).filter((u) => u.block === active && (!kind || u.kind === kind));
  const shown = inBlock.filter((u) => (!status || u.status === status) && (!q || u.code.toLowerCase().includes(q.toLowerCase()) || !!u.hold?.customer?.toLowerCase().includes(q.toLowerCase())));
  const floors = useMemo(() => {
    const m = new Map<string, Unit[]>();
    for (const u of shown) m.set(u.floor === null ? '' : String(u.floor), [...(m.get(u.floor === null ? '' : String(u.floor)) ?? []), u]);
    return [...m].sort((a, b) => Number(a[0] || 0) - Number(b[0] || 0));
  }, [shown]);
  const count = (...s: UnitStatus[]) => inBlock.filter((u) => s.includes(u.status)).length;

  const bookable = (u: Unit) => u.status === 'AVAILABLE' && canBook && !!data?.priceList && !!u.price;
  // A link from the catalogue's «Đăng ký mua» names the unit to open.
  const asked = useSearchParams().get('unit');
  useEffect(() => {
    const u = asked ? data?.units.find((x) => x.id === asked) : null;
    if (u) { setBlock(u.block); setHistory(u); }
  }, [asked, data]);

  return (
    <>
      <PageHeader title="Bảng hàng" description="Bấm căn còn trống để lập phiếu đăng ký" />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 rounded-lg border border-border bg-card p-3 shadow-card">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            {picker}
            <div className="w-full sm:w-52"><Select value={kind} options={[{ value: '', label: 'Mọi loại căn' }, ...kinds.map((k) => ({ value: k, label: k }))]} onChange={setKind} /></div>
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <Input aria-label="Tìm căn" className="pl-9" placeholder="Tra cứu căn: mã căn, tên khách…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <span className={cn('ml-auto rounded-full px-3 py-1 text-xs font-medium', data.priceList ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>{data.priceList ? `Chính sách giá đang phát hành: ${data.priceList.name}` : 'Chưa có chính sách giá đang phát hành'}</span>
          </div>
          {blocks.length > 0 && (
            <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
              {blocks.map((b) => (
                <button key={b} type="button" role="tab" aria-selected={b === active} onClick={() => setBlock(b)} className={cn('min-w-28 shrink-0 cursor-pointer rounded-lg border border-l-4 px-3 py-2 text-left transition-colors', b === active ? 'border-primary bg-primary-soft' : 'border-border border-l-warning hover:bg-surface-2')}>
                  <div className="flex items-center gap-1.5 font-semibold text-navy"><Building2 className="size-4" />Tòa {b || 'chưa xếp'}</div>
                  <div className="text-xs text-muted">{data.units.filter((u) => u.block === b).length} căn</div>
                </button>
              ))}
            </div>
          )}
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <Checkbox checked={status === 'AVAILABLE'} onChange={(v) => setStatus(v ? 'AVAILABLE' : '')}>Chưa bán <b className="ml-1 text-navy">{count('AVAILABLE')}</b></Checkbox>
            <div className="w-full sm:w-52"><Select value={status} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(UNIT_STATUS).map(([value, s]) => ({ value, label: s.label }))]} onChange={setStatus} /></div>
            <span className="ml-auto text-muted">{inBlock.length} căn · {new Set(inBlock.map((u) => u.floor)).size} tầng</span>
          </div>
          {/* Their strip: how the building stands against the notices in force, and the whole project beside it. */}
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-navy">Trạng thái mở bán/cho thuê</span>
            {([['Đang mở bán', ['AVAILABLE', 'RESERVED', 'DEPOSITED'], 'border-info bg-info-soft'], ['Đang mở cho thuê', ['LEASED'], 'border-success bg-success-soft'], ['Chưa mở bán/cho thuê', ['NOT_LAUNCHED', 'BLOCKED'], 'border-dashed border-border']] as [string, UnitStatus[], string][]).map(([l, st, cls]) => (
              <span key={l} className={cn('rounded-full border px-3 py-1', cls)}>{l} <b>{count(...st)}</b> <span className="text-muted">/ {data.units.filter((u) => st.includes(u.status)).length} cả dự án</span></span>
            ))}
          </div>

          {!data.units.length ? <p className="rounded-lg border border-dashed border-border p-10 text-center text-muted">Dự án chưa có sản phẩm. <Link className="text-link underline" href="/san-pham">Danh mục sản phẩm</Link></p>
            : !floors.length ? <p className="rounded-lg border border-dashed border-border p-10 text-center text-muted">Không có căn nào khớp bộ lọc</p>
            : (
              <StackingPlan
                title={active ? `Khu ${active}` : 'Sơ đồ căn'}
                description={`${inBlock.length} căn · ${count('AVAILABLE')} còn trống${data.priceList ? ` · bảng giá ${data.priceList.name}` : ''}`}
                legend={(['AVAILABLE', 'RESERVED', 'DEPOSITED', 'CONTRACTED', 'NOT_LAUNCHED'] as UnitStatus[]).map((s) => ({ label: UNIT_STATUS[s].label, tone: UNIT_STATUS[s].tone, count: count(s) }))}
                onOpen={(id) => { const u = shown.find((x) => x.id === id); if (u) setHistory(u); }}
                floors={floors.map(([floor, units]): PlanFloor => ({
                  key: floor || 'row', label: floor, note: `${units.filter((u) => u.status === 'AVAILABLE').length} trống`,
                  units: units.map((u) => ({
                    // A free unit with no price cannot be sold yet, so it must not look ready to sell.
                    id: u.id, label: u.code.slice(u.code.lastIndexOf('-') + 1), tone: UNIT_STATUS[u.status === 'AVAILABLE' && !u.price ? 'NOT_LAUNCHED' : u.status].tone, title: `${u.code} · ${u.status === 'AVAILABLE' && !u.price ? 'Chưa có giá, chưa bán được' : UNIT_STATUS[u.status].label}`,
                    sub: [u.bedrooms ? `${u.bedrooms}PN` : null, u.floorArea ?? u.landArea ? `${(u.floorArea ?? u.landArea)!.toLocaleString('vi-VN')}m²` : null].filter(Boolean).join(' · ') || undefined,
                    meta: shortDirection(u.doorDir && u.balconyDir ? `${u.doorDir}-${u.balconyDir}` : u.direction) || undefined,
                    foot: u.hold && u.hold.status !== 'DEPOSITED' ? `${u.hold.customer ? `${u.hold.customer} · ` : ''}${left(u.hold.expiresAt)}` : u.hold?.status === 'DEPOSITED' && u.hold.customer ? u.hold.customer : u.totalPrice ?? u.price ? money((u.totalPrice ?? u.price)!) : 'Chưa có giá',
                  })),
                }))}
              />
            )}
        </>
      )}
      <Sheet open={!!picked} onOpenChange={(v) => !v && setPicked(null)}>
        {picked && data && <HoldForm unit={picked} board={data} project={project} onDone={(id) => { setPicked(null); if (id) router.push(`/booking?id=${id}`); else reload(); }} />}
      </Sheet>
      <Sheet open={!!history} onOpenChange={(v) => !v && setHistory(null)}>{history && <UnitSheet unit={history} canView={canView} canLease={canLease && history.status === 'LEASED'} onBook={bookable(history) ? () => { setPicked(history); setHistory(null); } : undefined} />}</Sheet>
    </>
  );
}

interface Quote { basePrice: string; policyDiscount: string; extraDiscount: string; extraPercent: number; netPrice: string; vatRate: number; total: string; maintFee: string; unitValue: string; finishValue: string | null; deposit: string; needsApproval: boolean }

const BLANK = { code: '', name: '', phone: '', idNo: '', idIssuedOn: '', idIssuedBy: '', address: '', taxCode: '', bankAccount: '' };

/** Their «Đăng ký mua / thuê – giữ chỗ» form, in their order: notice round, buyer (picked or typed in), price, papers, source. */
function HoldForm({ unit, board, project, onDone }: { unit: Unit; board: Board; project: string; onDone: (id?: string) => void }) {
  const forUnit = board.policies.filter((p) => !p.unitIds?.length || p.unitIds.includes(unit.id));
  const plans = forUnit.filter((p) => p.kind === 'PAYMENT_PLAN');
  const extras = forUnit.filter((p) => p.kind !== 'PAYMENT_PLAN');
  const [customerId, setCustomer] = useState<string | null>(null);
  const [buyer, setBuyer] = useState(BLANK);
  const [policyIds, setPolicies] = useState<string[]>([]);
  const [planId, setPlan] = useState(plans[0]?.id ?? '');
  const [extra, setExtra] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [finishValue, setFinish] = useState<number | null>(null);
  const [docsDueOn, setDocsDue] = useState('');
  const [source, setSource] = useState<SellerSource>('DIRECT');
  const [agentId, setAgent] = useState<string | null>(null);
  const [referrerId, setReferrer] = useState<string | null>(null);
  const [referrerStaff, setStaff] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const notices = useData<{ items: { id: string; code: string; title: string; unitIds: string[]; live: boolean }[] }>(project ? `/api/sale/notices?project=${project}&deal=SALE&status=ISSUED&size=100` : null);
  // Their «Đợt thông báo» is read-only: the server files the booking under the notice in force for the unit.
  const live = (notices.data?.items ?? []).find((n) => n.live && n.unitIds.includes(unit.id));
  const register = {
    sellerSource: source, agentId: source === 'CTV' || source === 'AGENCY' ? agentId : null, referrerId: source === 'REFERRAL' ? referrerId : null,
    referrerStaff: source === 'STAFF' ? referrerStaff : '', finishValue: finishValue ?? 0, docsDueOn: docsDueOn || null, note,
  };
  const body = { unitId: unit.id, policyIds, planId, extraDiscount: extra ?? 0, extraReason: reason, ...register };
  const buyerReady = buyer.name.trim().length >= 2 && buyer.phone.trim().length >= 9;
  const set = (k: keyof typeof BLANK) => (v: string) => setBuyer((b) => ({ ...b, [k]: v }));
  // Their «Mã khách hàng» suggests customers; picking one fills the details, which stay editable and are written back on save.
  const pickCustomer = async (id: string | null) => {
    setCustomer(id);
    if (!id) return setBuyer(BLANK);
    const c = await api<Record<keyof typeof BLANK, string | null>>(`/api/sale/customers/${id}`);
    setBuyer(Object.fromEntries(Object.keys(BLANK).map((k) => [k, c[k as keyof typeof BLANK] ?? ''])) as typeof BLANK);
  };

  useEffect(() => {
    if (!planId) return;
    // The finishing value their policy sets for the unit fills the field; the server keeps it on save.
    const t = setTimeout(() => api<Quote>('/api/sale/bookings/quote', { method: 'POST', body }).then((q) => { setQuote(q); if (q.finishValue !== null) setFinish(Number(q.finishValue)); }).catch((e) => toast.error((e as Error).message)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyIds.join(), planId, extra]);

  const save = async () => {
    setBusy(true);
    try {
      const b = await api<{ id: string; status: string }>('/api/sale/bookings', { method: 'POST', body: { ...body, ...(customerId && { customerId }), buyer: { ...buyer, idIssuedOn: buyer.idIssuedOn || null } } });
      toast.success(b.status === 'PENDING_APPROVAL' ? `Đã giữ chỗ ${unit.code}, chiết khấu bổ sung đang chờ duyệt` : `Đã giữ chỗ ${unit.code}`);
      onDone(b.id);
    } catch (e) {
      toast.error((e as Error).message);
      onDone();
    } finally {
      setBusy(false);
    }
  };
  const row = (label: string, value: string, strong = false) => <div className="flex justify-between gap-3 py-1"><span className="text-muted">{label}</span><span className={strong ? 'font-semibold text-navy' : ''}>{value}</span></div>;
  return (
    <SheetContent title={`Giữ chỗ căn ${unit.code}`} description={`${board.priceList?.name ?? ''} · giữ ${board.setting.holdHours} giờ`}
      footer={<Button variant="primary" disabled={busy || !buyerReady || !planId || (!!extra && !reason.trim())} onClick={save}>Giữ chỗ</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hình thức đăng ký" htmlFor="k">
          <Select id="k" value="mua" options={[{ value: 'mua', label: 'Đăng ký mua' }, { value: 'thue', label: 'Đăng ký thuê' }]} onChange={(v) => v === 'thue' && window.location.assign('/cho-thue?tab=prospects')} />
        </Field>
        <Field label="Đợt thông báo mở bán" htmlFor="nt">
          <Input id="nt" disabled value={live ? `${live.code} · ${live.title}` : 'Căn chưa thuộc thông báo mở bán đang áp dụng'} />
        </Field>
        <Field label="Mã khách hàng" htmlFor="c">
          <SearchSelect id="c" value={customerId} load={customerOptions} onChange={(v) => void pickCustomer(v)} placeholder="Gõ mã, tên hoặc điện thoại" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field label="Họ tên khách hàng" htmlFor="bn"><Input id="bn" value={buyer.name} onChange={(e) => set('name')(e.target.value)} /></Field></div>
          <Field label="Căn cước công dân" htmlFor="bi"><Input id="bi" inputMode="numeric" value={buyer.idNo} onChange={(e) => set('idNo')(e.target.value)} /></Field>
          <Field label="Ngày cấp" htmlFor="bd"><DatePicker id="bd" value={buyer.idIssuedOn} onChange={set('idIssuedOn')} /></Field>
          <div className="col-span-2"><Field label="Nơi cấp" htmlFor="bp"><Input id="bp" value={buyer.idIssuedBy} onChange={(e) => set('idIssuedBy')(e.target.value)} /></Field></div>
          <div className="col-span-2"><Field label="Địa chỉ" htmlFor="ba"><Input id="ba" value={buyer.address} onChange={(e) => set('address')(e.target.value)} /></Field></div>
          <Field label="Số điện thoại" htmlFor="bt"><Input id="bt" type="tel" value={buyer.phone} onChange={(e) => set('phone')(e.target.value)} /></Field>
          <Field label="Mã số thuế cá nhân" htmlFor="bx"><Input id="bx" inputMode="numeric" value={buyer.taxCode} onChange={(e) => set('taxCode')(e.target.value)} /></Field>
          <div className="col-span-2"><Field label="Tài khoản ngân hàng" htmlFor="bb"><Input id="bb" value={buyer.bankAccount} onChange={(e) => set('bankAccount')(e.target.value)} /></Field></div>
        </div>
        <Field label="Tiến độ thanh toán" htmlFor="p"><Select id="p" value={planId} options={plans.map((p) => ({ value: p.id, label: `${p.name} · ${p.plan.filter((s) => !s.maint).map((s) => `${s.percent.toLocaleString('vi-VN')}%`).join(' – ')}` }))} onChange={setPlan} /></Field>
        {extras.length > 0 && <Field label="Chính sách áp dụng" htmlFor="pl"><MultiSelect id="pl" value={policyIds} options={extras.map((p) => ({ value: p.id, label: p.kind === 'GIFT' ? `Quà: ${p.gift}` : `${p.name} · ${p.percent !== null ? `${p.percent.toLocaleString('vi-VN')}%` : dong(p.amount)}` }))} onChange={setPolicies} placeholder="Chiết khấu, quà tặng" /></Field>}
        <Field label="Chiết khấu bổ sung (đồng)" htmlFor="x"><MoneyInput id="x" value={extra} onChange={setExtra} /></Field>
        {!!extra && <Field label="Lý do chiết khấu bổ sung" htmlFor="r"><Textarea id="r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        <Field label="Giá trị hoàn thiện nội thất (đồng)" htmlFor="fv"><MoneyInput id="fv" value={finishValue} onChange={setFinish} disabled={quote?.finishValue != null} /></Field>
        <Field label="Hạn hoàn thiện hồ sơ" htmlFor="dd"><DatePicker id="dd" value={docsDueOn} onChange={setDocsDue} clearable /></Field>
        <Field label="Nguồn bán" htmlFor="src"><Select id="src" value={source} options={Object.entries(SELLER_SOURCE).map(([value, label]) => ({ value, label }))} onChange={(v) => setSource(v as SellerSource)} /></Field>
        {(source === 'CTV' || source === 'AGENCY') && <Field label="Đơn vị sàn / CTV" htmlFor="ag"><SearchSelect id="ag" value={agentId} load={agentOptions} onChange={(v) => setAgent(v)} placeholder="Tìm tên, mã đơn vị" /></Field>}
        {source === 'REFERRAL' && <Field label="Khách hàng cũ giới thiệu" htmlFor="rf"><SearchSelect id="rf" value={referrerId} load={customerOptions} onChange={(v) => setReferrer(v)} placeholder="Tìm tên, điện thoại, mã khách" /></Field>}
        {source === 'STAFF' && <Field label="Cán bộ nhân viên giới thiệu" htmlFor="st"><Input id="st" value={referrerStaff} onChange={(e) => setStaff(e.target.value)} /></Field>}
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {quote && (
          <div className="rounded-lg border border-border p-3 text-sm">
            {row('Giá bán trước thuế', dong(quote.basePrice))}
            {Number(quote.policyDiscount) > 0 && row('Chiết khấu theo chính sách', `− ${dong(quote.policyDiscount)}`)}
            {Number(quote.extraDiscount) > 0 && row(`Chiết khấu bổ sung (${quote.extraPercent.toLocaleString('vi-VN')}%)`, `− ${dong(quote.extraDiscount)}`)}
            {row(`Tiền sau thuế (VAT ${quote.vatRate}%)`, dong(quote.total))}
            {Number(quote.maintFee) > 0 && row('Phí bảo trì', dong(quote.maintFee))}
            {row('Giá trị căn hộ', dong(quote.unitValue), !finishValue)}
            {!!finishValue && row('Tổng giá bán', dong(String(Number(quote.unitValue) + finishValue)), true)}
            {row('Tiền giữ chỗ', dong(board.setting.holdAmount))}
            {Number(quote.deposit) > 0 && row('Tiền cọc tối thiểu', dong(quote.deposit))}
            {quote.needsApproval && <p className="mt-2 text-warning">Chiết khấu bổ sung cần duyệt trước khi nhận cọc.</p>}
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer text-link">Lịch sử mở bán của căn</summary>
          <div className="mt-3"><UnitHistory unitId={unit.id} /></div>
        </details>
      </div>
    </SheetContent>
  );
}
