'use client';

import { Badge, Button, SheetContent, Skeleton, useData, type Tone } from '@home/ui';
import { FileSignature, Files, KeyRound, Pencil } from 'lucide-react';
import Link from 'next/link';
import { SaleRecordTabs, UnitRecordLinks } from '@/components/sale-record';
import { dong, UNIT_STATUS, type UnitStatus } from '@/lib/sales';

interface Event { at: string; kind: 'PRICE' | 'BOOKING' | 'CONTRACT' | 'END' | 'CHANGE' | 'NOTICE'; title: string; detail: string; amount: number | null; link: string | null }
const KIND: Record<Event['kind'], { label: string; tone: Tone }> = {
  PRICE: { label: 'Mở bán', tone: 'info' }, BOOKING: { label: 'Giữ chỗ', tone: 'warning' }, CONTRACT: { label: 'Hợp đồng', tone: 'success' }, END: { label: 'Huỷ', tone: 'danger' }, CHANGE: { label: 'Thay đổi', tone: 'neutral' }, NOTICE: { label: 'Thông báo', tone: 'info' },
};

/** «Lịch sử mở bán» of one unit, newest first: the rounds it was priced in, holds, contracts, cancellations, status changes. */
export function UnitHistory({ unitId }: { unitId: string }) {
  const { data } = useData<{ events: Event[] }>(`/api/sale/units/${unitId}/history`);
  if (!data) return <Skeleton className="h-32" />;
  if (!data.events.length) return <p className="text-sm text-muted">Căn này chưa từng được mở bán.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {data.events.map((e, i) => (
        <li key={i} className="border-l-2 border-border pl-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={KIND[e.kind].tone}>{KIND[e.kind].label}</Badge>
            <span className="text-xs text-muted">{new Date(e.at).toLocaleDateString('vi-VN')}</span>
          </div>
          <div className="mt-1 font-medium">{e.link ? <Link href={e.link} className="text-link hover:underline">{e.title}</Link> : e.title}</div>
          <div className="text-text-2">{e.detail}{e.amount ? ` · ${dong(e.amount)}` : ''}</div>
        </li>
      ))}
    </ol>
  );
}

/** The facts of a unit both the board and the catalogue know. */
export interface UnitFacts {
  id: string; code: string; block: string; floor: number | null; kind: string; bedrooms: number | null; landArea: number | null; floorArea: number | null; direction: string; doorDir: string; balconyDir: string;
  status: UnitStatus; totalPrice: number | null; price?: number | null; listPrice?: number | null; handoverPlan?: string; hold?: { code: string; status: string; expiresAt: string; customer: string | null } | null;
}

/**
 * Their unit modal: the unit's facts, its sale history, and «Đăng ký mua» / «Đăng ký thuê» / «Hồ sơ 360°» / «In theo mẫu».
 * `canView` is false for an agent, who reads the facts but not the record tabs (those need sale.view).
 */
export function UnitSheet({ unit, canView, onBook, onEdit, canLease = false }: { unit: UnitFacts; canView: boolean; onBook?: () => void; onEdit?: () => void; canLease?: boolean }) {
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value || '—'}</span></div>;
  const price = unit.totalPrice ?? unit.price ?? unit.listPrice ?? null;
  const facts = (
    <div className="flex flex-col gap-4">
      <div>
        {row('Tòa / tầng', [unit.block && `Tòa ${unit.block}`, unit.floor !== null && `Tầng ${unit.floor}`].filter(Boolean).join(' · '))}
        {row('Loại căn', [unit.kind, unit.bedrooms && `${unit.bedrooms} phòng ngủ`].filter(Boolean).join(' · '))}
        {row('Diện tích thông thủy', unit.floorArea ? `${unit.floorArea.toLocaleString('vi-VN')} m²` : '')}
        {row('Diện tích xây dựng', unit.landArea ? `${unit.landArea.toLocaleString('vi-VN')} m²` : '')}
        {row('Hướng', [unit.doorDir && `cửa ${unit.doorDir}`, unit.balconyDir && `ban công ${unit.balconyDir}`].filter(Boolean).join(' · ') || unit.direction)}
        {row('Tổng giá căn hộ', price ? <span className="font-semibold text-navy">{dong(price)}</span> : 'Chưa có giá')}
        {unit.handoverPlan !== undefined && row('Dự kiến bàn giao', unit.handoverPlan)}
        {unit.hold && row('Khách hàng', unit.hold.customer)}
        {unit.hold && unit.hold.status !== 'DEPOSITED' && row('Hạn giữ chỗ', new Date(unit.hold.expiresAt).toLocaleString('vi-VN'))}
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold text-navy">Lịch sử mở bán</p>
        <UnitHistory unitId={unit.id} />
      </div>
    </div>
  );
  return (
    <SheetContent title={`Căn ${unit.code}`} description={UNIT_STATUS[unit.status].label} size="lg" footer={
      <div className="flex flex-wrap justify-end gap-2">
        {onBook && <Button variant="primary" onClick={onBook}><FileSignature />Đăng ký mua</Button>}
        {canLease && <Button asChild><Link href="/cho-thue?tab=prospects"><KeyRound />Đăng ký thuê</Link></Button>}
        {onEdit && <Button onClick={onEdit}><Pencil />Sửa</Button>}
        {canView ? <UnitRecordLinks unit={unit} /> : <Button asChild><Link href={`/ho-so-can?unit=${unit.id}`}><Files />In bộ hồ sơ</Link></Button>}
      </div>
    }>
      {canView ? <SaleRecordTabs entity="unit" id={unit.id} ownerType="saleunit" canAttach={!!onEdit}>{facts}</SaleRecordTabs> : facts}
    </SheetContent>
  );
}
