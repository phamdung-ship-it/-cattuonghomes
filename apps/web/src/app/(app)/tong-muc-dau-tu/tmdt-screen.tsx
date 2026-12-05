'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { api, Badge, Button, DataTable, DatePicker, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, RowActions, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, useData, useList, type Column } from '@home/ui';
import { Calculator, Hourglass, Landmark, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { FlowActions, opts, PARTS, StatusBadge, whole, type RecordStatus } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

type Kind = 'PRELIMINARY' | 'FIRST_APPROVAL' | 'ADJUSTMENT' | 'REVIEW_UPDATE';
const KIND: Record<Kind, string> = { PRELIMINARY: 'Sơ bộ', FIRST_APPROVAL: 'Phê duyệt lần đầu', ADJUSTMENT: 'Điều chỉnh', REVIEW_UPDATE: 'Cập nhật theo thẩm tra' };
interface Version {
  id: string; code: string; name: string; kind: Kind; previous: string | null; previousId: string | null; referenceOn: string | null; priceBasis: string; preparationBasis: string; reviewer: string; reviewRef: string;
  decisionRef: string; decidedOn: string | null; splitByPart: boolean; note: string; status: RecordStatus; requestId: string | null; loaded: boolean; total: string; control: boolean;
}
interface Line { id?: string; costCode: string; costName?: string; item: string; part: string | null; beforeTax: string | null; tax: string | null; afterTax: string; description: string }
interface Detail extends Version { lines: Line[]; groups: { code: string; name: string; afterTax: string; beforeTax: string; tax: string; noxh: string; kdtm: string; common: string }[] }
interface Page { items: Version[]; total: number; cards: { control: string | null; controlCode: string | null; controlDecision: string | null; contingency: string; pending: number } }

/** MN-07 «Tổng mức đầu tư» (SCR-T3-01): versions, the control one, and each version's cost-code tree. */
export function TmdtScreen({ canEdit }: { canEdit: boolean; canPay: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const list = useList<Version, Page>('/api/tmdt', { id: 'decidedOn', dir: 'desc' }, { project: project.code ?? undefined });
  const [open, setOpen] = useState<string | null>(params.get('id'));
  const [edit, setEdit] = useState<Detail | 'new' | null>(null);
  const c = list.data?.cards;
  const columns: Column<Version>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (v) => v.code },
    { id: 'name', header: 'Tên', value: (v) => v.name },
    { id: 'kind', header: 'Loại', value: (v) => KIND[v.kind] },
    { id: 'previous', header: 'Phiên bản trước', kind: 'code', value: (v) => v.previous },
    { id: 'referenceOn', header: 'Ngày tham chiếu', kind: 'date', sortable: true, value: (v) => vnDate(v.referenceOn) },
    { id: 'total', header: 'Tổng sau thuế', kind: 'money', value: (v) => Number(v.total) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (v) => <span className="flex flex-wrap gap-1"><StatusBadge s={v.status} />{!v.decisionRef && <Badge tone="warning">Chưa gắn QĐ phê duyệt</Badge>}</span> },
    { id: 'decision', header: 'QĐ phê duyệt', value: (v) => (v.decisionRef ? `${v.decisionRef} · ${vnDate(v.decidedOn)}` : null) },
    { id: 'control', header: 'Kiểm soát', kind: 'status', cell: (v) => (v.control ? <Badge tone="success">TMĐT kiểm soát</Badge> : null), filter: false },
    { id: 'batch', header: 'Lô nhập', value: (v) => (v.loaded ? 'Nạp từ app quản lý dự án của Khối' : 'Nhập trên ERP') },
    {
      id: 'actions', header: '', kind: 'actions', cell: (v) => (canEdit ? (
        <span className="flex justify-end">
          <FlowActions path={`/api/tmdt/${v.id}`} status={v.status} requestId={v.requestId} label={`phiên bản ${v.code}`} onChange={list.reload} />
          {(v.status === 'DRAFT' || v.status === 'REJECTED') && <RowActions onEdit={async () => setEdit(await api<Detail>(`/api/tmdt/${v.id}`))} onDelete={() => api(`/api/tmdt/${v.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá phiên bản ${v.code}?`} onDeleted={list.reload} />}
        </span>
      ) : null),
    },
  ];
  return (
    <>
      <PageHeader title="Tổng mức đầu tư" actions={canEdit && <Button size="sm" variant="primary" onClick={() => setEdit('new')}><Plus />Thêm phiên bản</Button>} />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="TMĐT kiểm soát (sau thuế)" value={c?.control ? formatMoneyShort(Number(c.control)) : '—'} icon={Landmark} tone="info" />
        <StatCard label="Phiên bản kiểm soát" value={c?.controlCode ?? '—'} hint={c?.controlDecision ? `QĐ ${c.controlDecision}` : undefined} icon={ShieldCheck} tone="success" />
        <StatCard label="Dự phòng CP7" value={c ? formatMoneyShort(Number(c.contingency)) : '—'} icon={Calculator} tone="neutral" />
        <StatCard label="Phiên bản đang xử lý" value={String(c?.pending ?? 0)} icon={Hourglass} tone={c?.pending ? 'warning' : 'success'} />
      </div>
      <DataTable columns={columns} rows={list.rows} rowKey={(v) => v.id} loading={list.loading} onRowClick={(v) => setOpen(v.id)} search={{ ...list.search, placeholder: 'Tìm mã, tên phiên bản…' }}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Dự án chưa có phiên bản tổng mức đầu tư" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <VersionView id={open} />}</Sheet>
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit && project.code && <VersionForm project={project.code} row={edit === 'new' ? null : edit} versions={(list.rows ?? []).map((v) => ({ value: v.id, label: v.code }))} onDone={() => { setEdit(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

type Mode = 'afterTax' | 'beforeTax' | 'tax';

function VersionView({ id }: { id: string }) {
  const { data: v } = useData<Detail>(`/api/tmdt/${id}`);
  const [mode, setMode] = useState<Mode>('afterTax');
  if (!v) return <SheetContent title="Phiên bản TMĐT"><Skeleton className="h-64" /></SheetContent>;
  const groupColumns: Column<Detail['groups'][number]>[] = [
    { id: 'code', header: 'Khoản mục', cell: (g) => <b className="text-navy">{g.code} · {g.name}</b> },
    ...(v.splitByPart ? [
      { id: 'noxh', header: 'Phần NOXH', kind: 'money' as const, value: (g: Detail['groups'][number]) => Number(g.noxh) },
      { id: 'kdtm', header: 'Phần KDTM', kind: 'money' as const, value: (g: Detail['groups'][number]) => Number(g.kdtm) },
      { id: 'common', header: 'Phần chung', kind: 'money' as const, value: (g: Detail['groups'][number]) => Number(g.common) },
    ] : []),
    { id: 'total', header: 'Tổng', kind: 'money', value: (g) => Number(g[mode]) },
  ];
  const lineColumns: Column<Line>[] = [
    { id: 'code', header: 'Mã chi phí', kind: 'code', value: (l) => l.costCode },
    { id: 'name', header: 'Khoản mục', value: (l) => l.costName },
    { id: 'item', header: 'Hạng mục', value: (l) => l.item, optional: true },
    { id: 'part', header: 'Phần', value: (l) => (l.part ? PARTS[l.part] : null), optional: true },
    { id: 'before', header: 'Trước thuế', kind: 'money', value: (l) => (l.beforeTax === null ? null : Number(l.beforeTax)) },
    { id: 'tax', header: 'Thuế GTGT', kind: 'money', value: (l) => (l.tax === null ? null : Number(l.tax)) },
    { id: 'after', header: 'Sau thuế', kind: 'money', value: (l) => Number(l.afterTax) },
    { id: 'description', header: 'Diễn giải', value: (l) => l.description, optional: true },
  ];
  return (
    <SheetContent title={`${v.code} · ${v.name}`} description={`${KIND[v.kind]}${v.decisionRef ? ` · QĐ ${v.decisionRef} ${vnDate(v.decidedOn)}` : ''} · tổng ${formatMoney(v.total)}`} size="xl">
      <div className="mb-3 flex items-center justify-between"><StatusBadge s={v.status} /><Tabs value={mode} onChange={setMode} tabs={[{ value: 'afterTax', label: 'Sau thuế' }, { value: 'beforeTax', label: 'Trước thuế' }, { value: 'tax', label: 'Thuế' }]} /></div>
      {/* short list: seven groups CP1…CP7; read only: the version's totals */}
      <DataTable columns={groupColumns} rows={v.groups} rowKey={(g) => g.code} />
      <h3 className="mb-2 mt-4 text-sm font-semibold text-navy">Dòng chi phí</h3>
      {/* read only: lines are changed in «Sửa» while the version is a draft */}
      <DataTable columns={lineColumns} rows={v.lines} rowKey={(l) => l.id ?? l.costCode} paging="local" />
    </SheetContent>
  );
}

function VersionForm({ project, row, versions, onDone }: { project: string; row: Detail | null; versions: { value: string; label: string }[]; onDone: () => void }) {
  const { data: codes } = useData<{ items: { code: string; name: string }[] }>('/api/cost-codes?size=100&active=true');
  const [f, setF] = useState({
    code: row?.code ?? '', name: row?.name ?? '', kind: row?.kind ?? 'ADJUSTMENT' as Kind, previousId: row?.previousId ?? '', referenceOn: row?.referenceOn ?? '', priceBasis: row?.priceBasis ?? '',
    reviewer: row?.reviewer ?? '', reviewRef: row?.reviewRef ?? '', preparationBasis: row?.preparationBasis ?? '', decisionRef: row?.decisionRef ?? '', decidedOn: row?.decidedOn ?? '', splitByPart: row?.splitByPart ?? false, note: row?.note ?? '',
    lines: (row?.lines ?? []).map((l) => ({ ...l, before: l.beforeTax === null ? null : Number(l.beforeTax), taxN: l.tax === null ? null : Number(l.tax), after: Number(l.afterTax) as number | null })),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const options = (codes?.items ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.code }));
  const total = f.lines.reduce((t, l) => t + (l.after ?? 0), 0);
  const body = {
    code: f.code, name: f.name, kind: f.kind, previousId: f.previousId || null, referenceOn: f.referenceOn || null, priceBasis: f.priceBasis, reviewer: f.reviewer, reviewRef: f.reviewRef, preparationBasis: f.preparationBasis,
    decisionRef: f.decisionRef, decidedOn: f.decidedOn || null, splitByPart: f.splitByPart, note: f.note,
    lines: f.lines.filter((l) => l.costCode && l.after !== null).map((l) => ({ costCode: l.costCode, item: l.item, part: l.part || null, beforeTax: whole(l.before), tax: whole(l.taxN), afterTax: whole(l.after)!, description: l.description })),
  };
  return (
    <RecordSheet title={row ? `Phiên bản ${row.code}` : 'Thêm phiên bản TMĐT'} size="xl" canSave={!!f.code.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/tmdt/${row.id}`, { method: 'PATCH', body }) : api('/api/tmdt', { method: 'POST', body: { ...body, projectCode: project } }))} saved="Đã lưu phiên bản" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Mã" htmlFor="tcode"><Input id="tcode" value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Loại phiên bản" htmlFor="tkind"><Select id="tkind" value={f.kind} options={opts(KIND)} onChange={(v) => set('kind', v as Kind)} /></Field>
        <Field label="Phiên bản trước" htmlFor="tprev"><Select id="tprev" value={f.previousId || undefined} options={versions.filter((v) => v.value !== row?.id)} onChange={(v) => set('previousId', v)} placeholder="Không có" /></Field>
        <Field label="Ngày tham chiếu" htmlFor="tref"><DatePicker id="tref" value={f.referenceOn} onChange={(v) => set('referenceOn', v)} /></Field>
      </div>
      <Field label="Tên phiên bản" htmlFor="tname"><Input id="tname" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Mặt bằng giá" htmlFor="tprice"><Input id="tprice" value={f.priceBasis} onChange={(e) => set('priceBasis', e.target.value)} /></Field>
        <Field label="Đơn vị thẩm tra" htmlFor="trev"><Input id="trev" value={f.reviewer} onChange={(e) => set('reviewer', e.target.value)} /></Field>
        <Field label="Văn bản kết quả thẩm tra" htmlFor="trref"><Input id="trref" value={f.reviewRef} onChange={(e) => set('reviewRef', e.target.value)} /></Field>
        <Field label="Tách theo phần" htmlFor="tsplit"><Select id="tsplit" value={f.splitByPart ? 'yes' : 'no'} options={[{ value: 'no', label: 'Không tách' }, { value: 'yes', label: 'NOXH · KDTM · chung' }]} onChange={(v) => set('splitByPart', v === 'yes')} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Cơ sở lập" htmlFor="tbasis"><Input id="tbasis" value={f.preparationBasis} onChange={(e) => set('preparationBasis', e.target.value)} /></Field>
        <Field label="QĐ phê duyệt" htmlFor="tdec"><Input id="tdec" value={f.decisionRef} onChange={(e) => set('decisionRef', e.target.value)} /></Field>
        <Field label="Ngày QĐ" htmlFor="tdon"><DatePicker id="tdon" value={f.decidedOn} onChange={(v) => set('decidedOn', v)} /></Field>
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy">Dòng chi phí · tổng {formatMoney(total)}</h3>
          <Button size="sm" onClick={() => set('lines', [...f.lines, { costCode: '', item: '', part: null, beforeTax: null, tax: null, afterTax: '0', description: '', before: null, taxN: null, after: null }])}><Plus />Thêm dòng</Button>
        </div>
        {f.lines.map((l, i) => {
          const patch = (p: Partial<(typeof f.lines)[number]>) => set('lines', f.lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[14rem_1fr_9rem_9rem_9rem_9rem_auto] sm:items-center">
              <Select value={l.costCode || undefined} options={options} onChange={(v) => patch({ costCode: v })} placeholder="Mã chi phí" />
              <Input aria-label="Hạng mục" value={l.item} placeholder="Hạng mục" onChange={(e) => patch({ item: e.target.value })} />
              <Select value={l.part ?? undefined} options={opts(PARTS)} onChange={(v) => patch({ part: v })} placeholder="Phần" />
              <MoneyInput aria-label="Trước thuế" value={l.before} placeholder="Trước thuế" onChange={(v) => patch({ before: v, ...(v !== null && l.taxN !== null && { after: v + l.taxN }) })} />
              <MoneyInput aria-label="Thuế" value={l.taxN} placeholder="Thuế" onChange={(v) => patch({ taxN: v, ...(v !== null && l.before !== null && { after: l.before + v }) })} />
              <MoneyInput aria-label="Sau thuế" value={l.after} placeholder="Sau thuế" onChange={(v) => patch({ after: v })} />
              <Button size="icon" variant="ghost" aria-label="Bỏ dòng" onClick={() => set('lines', f.lines.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          );
        })}
      </section>
      <Field label="Ghi chú" htmlFor="tnote"><Textarea id="tnote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
