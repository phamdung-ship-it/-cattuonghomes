'use client';

import { Badge, Button, buttonVariants, DataTable, Field, MultiSelect, PageHeader, Select, Skeleton, useData, type Column } from '@home/ui';
import { ArrowLeft, FileDown, Printer } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

interface Gap { key: string; label: string | null }
interface Template { code: string; key: string; name: string; kind: string; bo: string; boLabel: string; suggested: boolean; missing: Gap[] }
interface UnitInfo { unit: { id: string; code: string }; customer: string | null; contractId: string | null; stage: string; stageLabel: string; sets: { value: string; label: string }[]; templates: Template[] }
interface Plan { kinds: { key: string; name: string; bo: string; boLabel: string }[]; units: { id: string; code: string; customer: string | null; stage: string; stageLabel: string; documents: number; missing: Gap[] }[] }

const gapText = (gaps: Gap[]) => {
  const named = gaps.flatMap((g) => (g.label ? [g.label] : []));
  const other = gaps.length - named.length;
  return [...named, ...(other ? [`${other} mục hệ thống chưa lưu, điền tay sau khi tải Word`] : [])].join(' · ');
};
const gapCell = (gaps: Gap[]) => (gaps.length ? <span title={gapText(gaps)}><Badge tone="warning">Thiếu {gaps.length}</Badge></span> : <Badge tone="success">Đủ</Badge>);

/** «In bộ hồ sơ»: the building's documents for one unit (or many), preview as printed, print or download Word. */
export function DossierScreen({ unit, contract, units }: { unit: string | null; contract: string | null; units: string[] }) {
  return unit ? <OneUnit unit={unit} contract={contract} /> : <ManyUnits units={units} />;
}

function Preview({ src, frame }: { src: string | null; frame: React.RefObject<HTMLIFrameElement | null> }) {
  const [loading, setLoading] = useState(true);
  useEffect(() => setLoading(!!src), [src]);
  if (!src) return <div className="flex h-[70vh] items-center justify-center rounded-lg border border-dashed border-border text-muted">Chọn hồ sơ để xem trước</div>;
  return (
    <div className="relative h-[75vh] overflow-hidden rounded-lg border border-border bg-card">
      {loading && <Skeleton className="absolute inset-0" />}
      <iframe ref={frame} title="Xem trước bản in" src={src} onLoad={() => setLoading(false)} className="size-full" />
    </div>
  );
}

const print = (frame: React.RefObject<HTMLIFrameElement | null>) => frame.current?.contentWindow?.print();
const back = () => window.history.back();

function OneUnit({ unit, contract }: { unit: string; contract: string | null }) {
  const q = contract ? `contract=${contract}` : '';
  const { data } = useData<UnitInfo>(`/api/sale/dossier/units/${unit}${q ? `?${q}` : ''}`);
  const [set, setSet] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!data) return;
    setSet(data.stage);
    setPicked(new Set(data.templates.filter((t) => t.suggested).map((t) => t.code)));
  }, [data]);
  const rows = useMemo(() => (data?.templates ?? []).filter((t) => !set || t.bo === set), [data, set]);
  const codes = rows.filter((t) => picked.has(t.code)).map((t) => t.code);
  const params = `codes=${encodeURIComponent(codes.join(','))}${q ? `&${q}` : ''}`;
  const gaps = [...new Map(rows.filter((t) => picked.has(t.code)).flatMap((t) => t.missing).map((g) => [g.key, g])).values()];
  const cols: Column<Template>[] = [
    { id: 'name', header: 'Hồ sơ', value: (t) => t.name },
    { id: 'missing', header: 'Dữ liệu', kind: 'status', cell: (t) => gapCell(t.missing) },
  ];
  const chooseSet = (b: string) => { setSet(b); setPicked(new Set(data!.templates.filter((t) => t.bo === b).map((t) => t.code))); };
  return (
    <>
      <PageHeader title={data ? `In bộ hồ sơ · Căn ${data.unit.code}` : 'In bộ hồ sơ'} description={data ? [data.customer, data.stageLabel].filter(Boolean).join(' · ') : undefined} actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={back}><ArrowLeft />Quay lại</Button>
          <a href={codes.length ? `/api/sale/dossier/units/${unit}/word?${params}` : undefined} aria-disabled={!codes.length} className={buttonVariants({ size: 'sm', className: !codes.length ? 'pointer-events-none opacity-50' : '' })}><FileDown />Tải Word</a>
          <Button size="sm" variant="primary" disabled={!codes.length} onClick={() => print(frame)}><Printer />In</Button>
        </div>
      } />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_1fr]">
          <div className="flex min-w-0 flex-col gap-3">
            {data.sets.length > 1 && <Field label="Bộ hồ sơ" htmlFor="set"><Select id="set" value={set} options={data.sets} onChange={chooseSet} /></Field>}
            {/* short list: the documents of one building and stage */}
            <DataTable columns={cols} rows={rows} rowKey={(t) => t.code} selection={{ selected: picked, onChange: setPicked }} emptyText="Tòa của căn này chưa có mẫu hồ sơ" />
            {gaps.length > 0 && (
              <div className="rounded-lg border border-warning bg-warning-soft p-3 text-sm">
                <p className="mb-1 font-semibold text-warning">Còn thiếu dữ liệu</p>
                <p className="text-text-2">{gapText(gaps)}</p>
              </div>
            )}
          </div>
          <Preview src={codes.length ? `/api/sale/dossier/units/${unit}/print?${params}` : null} frame={frame} />
        </div>
      )}
    </>
  );
}

function ManyUnits({ units }: { units: string[] }) {
  const [bo, setBo] = useState('auto');
  const [keys, setKeys] = useState<string[]>([]);
  const base = `units=${units.join(',')}&bo=${bo}&keys=${encodeURIComponent(keys.join(','))}`;
  const { data } = useData<Plan>(units.length ? `/api/sale/dossier/batch?${base}` : null);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = !!data && data.units.some((u) => u.documents > 0);
  const cols: Column<Plan['units'][number]>[] = [
    { id: 'code', header: 'Căn', kind: 'code', value: (u) => u.code },
    { id: 'customer', header: 'Khách hàng', value: (u) => u.customer ?? '' },
    { id: 'stage', header: 'Bước', value: (u) => u.stageLabel },
    { id: 'docs', header: 'Số hồ sơ', kind: 'number', value: (u) => u.documents },
    { id: 'missing', header: 'Dữ liệu', kind: 'status', cell: (u) => gapCell(u.missing) },
  ];
  return (
    <>
      <PageHeader title={`In hàng loạt ${units.length} căn`} actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={back}><ArrowLeft />Quay lại</Button>
          <a href={ready ? `/api/sale/dossier/batch/word?${base}` : undefined} aria-disabled={!ready} className={buttonVariants({ size: 'sm', className: !ready ? 'pointer-events-none opacity-50' : '' })}><FileDown />Tải Word</a>
          <Button size="sm" variant="primary" disabled={!ready} onClick={() => print(frame)}><Printer />In</Button>
        </div>
      } />
      {!units.length ? <p className="text-muted">Chưa chọn căn nào.</p> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,30rem)_1fr]">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Bộ hồ sơ" htmlFor="bo"><Select id="bo" value={bo} options={[{ value: 'auto', label: 'Theo bước của từng căn' }, { value: 'hdmb', label: 'HĐ mua bán' }, { value: 'hoan_thien', label: 'HĐ hoàn thiện căn hộ' }, { value: 'thue', label: 'HĐ thuê' }, { value: 'so_hong', label: 'Sổ hồng' }]} onChange={(v) => { setBo(v); setKeys([]); }} /></Field>
              <Field label="Hồ sơ" htmlFor="keys"><MultiSelect id="keys" value={keys} options={(data?.kinds ?? []).map((k) => ({ value: k.key, label: k.name }))} onChange={setKeys} placeholder="Cả bộ" /></Field>
            </div>
            {/* short list: the units ticked on the unit list, at most 100 */}
            <DataTable columns={cols} rows={data?.units} rowKey={(u) => u.id} loading={!data} exportName="In-hang-loat" emptyText="Không có căn" />
          </div>
          <Preview src={ready ? `/api/sale/dossier/batch/print?${base}` : null} frame={frame} />
        </div>
      )}
    </>
  );
}
