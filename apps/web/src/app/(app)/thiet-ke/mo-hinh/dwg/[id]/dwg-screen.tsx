'use client';

import { Badge, Button, Card, DataTable, PageHeader, RowAction, Sheet, SheetContent, Skeleton, useData, type Column } from '@home/ui';
import { Calculator, ListTree } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { quantity } from '@/lib/design-track';

interface Sheet_ { id: string; sheetNo: number; fileName: string; kind: string; readStatus: string; viewLevel: string; included: boolean; storeyName: string; storeyCount: number | null; storeyHeightM: number | null; slabDeductM: number | null; heightSource: string; proposed: { heightSource?: string | null }; counts: Record<string, number | null> }
interface Row { rowNo: number; kind: string; text: string; value: number }
interface Work { workNo: number; sectionName: string; workCode: string; workName: string; unit: string; quantity: number; byStorey: Record<string, number>; nItems: number; rows: Row[] }
interface Takeoff {
  id: string; projectCode: string; code: string; name: string; status: string; conventionCode: string; rev: { id: string; label: string; dossier: { id: string; name: string } } | null;
  sheets: Sheet_[]; calc: { calcNo: number; unmapped: { kind?: string; reason?: string; n?: number }[]; works: Work[] } | null; estimates: { id: string; code: string; name: string }[]; canEstimate: boolean;
}
const KIND: Record<string, string> = { PLAN: 'Mặt bằng', SECTION: 'Mặt cắt', ELEVATION: 'Mặt đứng', OTHER: 'Khác' };
const SOURCE: Record<string, string> = { SECTION: 'Đọc từ mặt cắt, mặt đứng', MANUAL: 'Nhập tay', DEFAULT: 'Mặc định' };

/** D5 «Bóc từ bản vẽ DWG (ước tính)»: quantities from 2D plans × the assumed storey heights. */
export function DwgScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: t } = useData<Takeoff>(`/api/dwg-takeoffs/${id}`);
  const [work, setWork] = useState<Work | null>(null);
  if (!t) return <Skeleton className="h-96" />;
  const storeys = [...new Set((t.calc?.works ?? []).flatMap((w) => Object.keys(w.byStorey)))];
  const scols: Column<Sheet_>[] = [
    { id: 'no', header: 'STT', kind: 'number', value: (s) => s.sheetNo },
    { id: 'file', header: 'Bản vẽ', value: (s) => s.fileName },
    { id: 'kind', header: 'Loại', value: (s) => KIND[s.kind] ?? s.kind },
    { id: 'use', header: 'Dùng', kind: 'status', cell: (s) => <Badge tone={s.included ? 'success' : 'neutral'}>{s.included ? 'Dùng' : 'Không dùng'}</Badge> },
    { id: 'storey', header: 'Tầng', value: (s) => s.storeyName || null },
    { id: 'count', header: 'Số tầng', kind: 'number', value: (s) => s.storeyCount },
    { id: 'h', header: 'Cao tầng (m)', kind: 'number', value: (s) => (s.storeyHeightM == null ? null : quantity(s.storeyHeightM)) },
    { id: 'd', header: 'Trừ sàn (m)', kind: 'number', value: (s) => (s.slabDeductM == null ? null : quantity(s.slabDeductM)) },
    { id: 'w', header: 'Cao tường', kind: 'number', value: (s) => (s.storeyHeightM == null || s.slabDeductM == null ? null : quantity(s.storeyHeightM - s.slabDeductM)) },
    { id: 'src', header: 'Nguồn', value: (s) => SOURCE[s.heightSource] ?? (s.heightSource || null) },
    { id: 'prop', header: 'Đề xuất', value: (s) => s.proposed.heightSource ?? null },
  ];
  const wcols: Column<Work>[] = [
    { id: 'no', header: 'STT', kind: 'number', value: (w) => w.workNo },
    { id: 'code', header: 'Mã hiệu', kind: 'code', value: (w) => w.workCode || null },
    { id: 'name', header: 'Công tác', value: (w) => w.workName },
    { id: 'unit', header: 'ĐVT', value: (w) => w.unit },
    ...storeys.map((s): Column<Work> => ({ id: `s-${s}`, header: s, kind: 'number', value: (w) => (w.byStorey[s] == null ? null : quantity(w.byStorey[s])) })),
    { id: 'qty', header: 'Khối lượng (ước tính)', kind: 'number', value: (w) => quantity(w.quantity) },
    { id: 'act', header: '', kind: 'actions', cell: (w) => <RowAction label="Diễn giải" icon={<ListTree />} onClick={() => setWork(w)} /> },
  ];
  return (
    <>
      <PageHeader title={t.name} description={[t.code, t.rev ? `${t.rev.dossier.name} · ${t.rev.label}` : null, t.conventionCode].filter(Boolean).join(' · ')}
        actions={<div className="flex gap-2">
          <Link href="/thiet-ke/mo-hinh" className="self-center text-sm text-primary hover:underline">Danh sách lần bóc</Link>
          {t.canEstimate && t.calc && <Button variant="primary" onClick={() => router.push(`/du-toan/chi-tiet?project=${t.projectCode}&lap=moi&bocdwg=${t.id}`)}><Calculator />Lập dự toán</Button>}
        </div>} />
      <p className="mb-4 rounded-md bg-warning-soft p-2 text-sm text-warning">Khối lượng ước tính từ bản vẽ 2D — cần kiểm</p>
      <Card className="mb-4 p-4">
        <h3 className="mb-3 font-semibold text-navy">Giả định chiều cao</h3>
        {/* short list: the sheets of one Rev */}
        <DataTable columns={scols} rows={t.sheets} rowKey={(s) => s.id} emptyText="Chưa có bản vẽ" />
      </Card>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className="font-semibold text-navy">Khối lượng theo công tác{t.calc ? ` · lần tính ${t.calc.calcNo}` : ''}</h3>
          {t.estimates.map((e) => <Link key={e.id} className="text-sm text-primary hover:underline" href={`/du-toan/chi-tiet/${e.id}`}>{e.code}</Link>)}
        </div>
        {!t.calc ? <p className="text-sm text-muted">Chưa tính: xác nhận chiều cao các bản vẽ rồi bấm «Tính».</p> : (
          <>
            <DataTable columns={wcols} rows={t.calc.works} rowKey={(w) => String(w.workNo)} paging="local" onRowClick={setWork} emptyText="Chưa có công tác" />
            {t.calc.unmapped.length > 0 && <p className="mt-3 text-sm text-muted">Chưa ánh xạ: {t.calc.unmapped.map((u) => `${u.kind ?? ''} ${u.reason ?? ''} ${u.n ?? ''}`.trim()).join('; ')}</p>}
          </>
        )}
      </Card>
      <Sheet open={!!work} onOpenChange={(o) => !o && setWork(null)}>
        {work && <SheetContent title={`Diễn giải · ${work.workName}`} description={`${quantity(work.quantity)} ${work.unit}`} size="xl">
          <div className="flex flex-col gap-0.5 text-sm">
            {work.rows.map((x) => <div key={x.rowNo} className={`flex gap-3 ${x.kind === 'STOREY' ? 'mt-2 font-semibold text-navy' : x.kind === 'GROUP' ? 'mt-1 pl-3 font-medium' : 'pl-6'}`}><span className="min-w-0 flex-1">{x.text}</span>{x.kind === 'LINE' && <span className="tabular-nums">{quantity(x.value)}</span>}</div>)}
          </div>
        </SheetContent>}
      </Sheet>
    </>
  );
}
