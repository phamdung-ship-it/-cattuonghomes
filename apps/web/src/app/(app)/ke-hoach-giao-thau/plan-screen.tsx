'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, downloadXlsx, DatePicker, Field, formatMoneyShort, Input, PageHeader, RecordSheet, RowActions, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, useData, useList, type Column } from '@home/ui';
import { Award, Boxes, FileCheck, FileSpreadsheet, Gauge, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { editable, FlowActions, LEVEL, opts, PACKAGE_STATUS, pct, SELECTION_METHODS, StatusBadge, type RecordStatus } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

type Kind = 'FIRST' | 'ADJUSTMENT' | 'ADDITION';
const KIND: Record<Kind, string> = { FIRST: 'Lập mới', ADJUSTMENT: 'Điều chỉnh', ADDITION: 'Bổ sung' };
interface Line { id: string; packageId: string; code: string; name: string; costCode: string | null; sortOrder: number; selectionMethod: string; methodLabel: string; scope: string; funding: string; durationDays: number | null; startOn: string | null; resultOn: string | null; signOn: string | null; inviter: string; note: string; price: string | null; status: string; flags: string[] }
interface Plan { id: string; code: string; name: string; kind: Kind; replacesId: string | null; reason: string; decisionRef: string; decidedOn: string | null; issuer: string; summary: string; status: RecordStatus; requestId: string | null; loaded: boolean; lines: number; effective: boolean }
interface Detail extends Omit<Plan, 'lines' | 'effective'> { lines: Line[]; cards: { packages: number; control: string; awarded: number }; byItem: { code: string; name: string; price: string; tmdt: string | null; pct: number | null; level: 'RED' | 'YELLOW' | null }[] }
interface Page { items: Plan[]; total: number; effective: Detail | null }

/** MN-16 «Kế hoạch giao thầu» (SCR-T4-01): the plan in force, its packages and their price against TMĐT, and every version. */
export function PlanScreen({ canEdit }: { canEdit: boolean; canPay: boolean }) {
  const project = useProject();
  const list = useList<Plan, Page>('/api/procurement/plans', { id: 'decidedOn', dir: 'desc' }, { project: project.code ?? undefined });
  const [edit, setEdit] = useState<Detail | 'new' | null>(null);
  const eff = list.data?.effective;
  // Their version panel: the plan in force by default, else the newest version, any version on pick.
  const [picked, setPicked] = useState('');
  const pickId = picked || eff?.id || list.rows?.[0]?.id || '';
  const shown = useData<Detail>(pickId ? `/api/procurement/plans/${pickId}` : null);
  const v = shown.data;
  const vPlan = list.rows?.find((p) => p.id === pickId);
  const [q, setQ] = useState('');
  const [method, setMethod] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const lines = (v?.lines ?? []).filter((l) => (!q || `${l.code} ${l.name}`.toLowerCase().includes(q.toLowerCase())) && (!method.length || method.includes(l.selectionMethod)) && (!status.length || status.includes(l.status)));
  const reload = () => { list.reload(); shown.reload(); };
  const exportXlsx = () => v && downloadXlsx(`Ke-hoach-giao-thau-${v.code}`, ['Mã gói', 'Thứ tự', 'Tên gói', 'Giá gói kiểm soát', 'Hình thức', 'Bắt đầu lựa chọn (DK)', 'Phê duyệt KQ (DK)', 'Ký HĐ (DK)', 'Trạng thái gói', 'Nguồn vốn', 'Thời gian thực hiện HĐ (ngày)'],
    v.lines.map((l) => [l.code, l.sortOrder, l.name, l.price === null ? null : Number(l.price), l.methodLabel, vnDate(l.startOn), vnDate(l.resultOn), vnDate(l.signOn), PACKAGE_STATUS[l.status]?.label ?? l.status, l.funding, l.durationDays]));
  const lineColumns: Column<Line>[] = [
    { id: 'code', header: 'Mã gói', kind: 'code', value: (l) => l.code },
    { id: 'order', header: 'Thứ tự', kind: 'number', value: (l) => l.sortOrder },
    { id: 'name', header: 'Tên gói', value: (l) => l.name },
    { id: 'price', header: 'Giá gói kiểm soát', kind: 'money', value: (l) => (l.price === null ? null : Number(l.price)) },
    { id: 'method', header: 'Hình thức', value: (l) => l.methodLabel },
    { id: 'start', header: 'Bắt đầu lựa chọn (DK)', kind: 'date', value: (l) => vnDate(l.startOn) },
    { id: 'result', header: 'Phê duyệt KQ (DK)', kind: 'date', value: (l) => vnDate(l.resultOn) },
    { id: 'sign', header: 'Ký HĐ (DK)', kind: 'date', value: (l) => vnDate(l.signOn) },
    { id: 'status', header: 'Trạng thái gói', kind: 'status', cell: (l) => <Badge tone={PACKAGE_STATUS[l.status]?.tone ?? 'neutral'}>{PACKAGE_STATUS[l.status]?.label ?? l.status}</Badge> },
    { id: 'funding', header: 'Nguồn vốn', value: (l) => l.funding, optional: true },
    { id: 'duration', header: 'Thời gian thực hiện HĐ', kind: 'number', value: (l) => (l.durationDays === null ? null : `${l.durationDays} ngày`) },
    { id: 'inviter', header: 'Bên mời thầu DK', value: (l) => l.inviter, optional: true },
    { id: 'flags', header: 'Cờ', kind: 'status', cell: (l) => <span className="flex gap-1">{l.flags.map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</span>, filter: false },
  ];
  return (
    <>
      <PageHeader title="Kế hoạch giao thầu" description="Kế hoạch hiệu lực = phiên bản Đã duyệt mới nhất. Giá gói không nhập ở đây — lấy từ gói thầu, dự toán gói."
        actions={<><Button size="sm" onClick={exportXlsx} disabled={!v}><FileSpreadsheet />Xuất Excel</Button>{canEdit && <Button size="sm" variant="primary" onClick={() => setEdit('new')}><Plus />{eff ? 'Phiên bản mới' : 'Lập kế hoạch'}</Button>}</>} />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Kế hoạch hiệu lực" value={eff?.code ?? 'Chưa có'} hint={eff?.decisionRef ? `QĐ ${eff.decisionRef} ${vnDate(eff.decidedOn)}` : 'Chưa có kế hoạch được duyệt'} icon={FileCheck} tone="info" />
        <StatCard label="Số gói trong kế hoạch" value={String(v?.cards.packages ?? 0)} hint={vPlan ? `Phiên bản đang xem: ${vPlan.code}` : undefined} icon={Boxes} tone="info" />
        <StatCard label="Σ giá gói kiểm soát" value={v ? formatMoneyShort(Number(v.cards.control)) : '—'} hint="Theo gói của phiên bản đang xem" icon={Gauge} tone="info" />
        <StatCard label="Gói đã có kết quả" value={`${v?.cards.awarded ?? 0}/${v?.cards.packages ?? 0} gói`} hint="Đã có kết quả hoặc đã ký HĐ" icon={Award} tone="success" />
      </div>
      {list.loading ? <Skeleton className="h-64" /> : !vPlan ? (
        <Card className="mb-4"><CardContent className="p-6 text-sm text-muted">Dự án chưa có kế hoạch giao thầu.</CardContent></Card>
      ) : (
        <>
          <Card className="mb-4">
            <CardHeader title={`${vPlan.code} · ${vPlan.name}`} description={`${KIND[vPlan.kind]}${vPlan.effective ? ' · Hiệu lực' : ''}`}
              actions={<span className="flex items-center gap-2">
                <StatusBadge s={vPlan.status} />
                {canEdit && <FlowActions path={`/api/procurement/plans/${vPlan.id}`} status={vPlan.status} requestId={vPlan.requestId} label={`kế hoạch ${vPlan.code}`} onChange={reload} />}
                {canEdit && editable(vPlan.status) && <RowActions onEdit={async () => setEdit(await api<Detail>(`/api/procurement/plans/${vPlan.id}`))} onDelete={() => api(`/api/procurement/plans/${vPlan.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá kế hoạch ${vPlan.code}?`} onDeleted={() => { setPicked(''); reload(); }} />}
                <span className="w-56"><Select aria-label="Phiên bản" value={pickId} options={(list.rows ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${KIND[p.kind]}${p.effective ? ' · hiệu lực' : ''}` }))} onChange={setPicked} /></span>
              </span>} />
            <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
              <span className="text-muted">Ngày lập</span><span>{v?.decidedOn ? vnDate(v.decidedOn) : '—'}</span>
              <span className="text-muted">Lý do lập, điều chỉnh</span><span>{v?.reason || '—'}</span>
              <span className="text-muted">Văn bản phê duyệt</span><span>{v?.decisionRef ? `${v.decisionRef} · ${vnDate(v.decidedOn)}${v.issuer ? ` · ${v.issuer}` : ''}` : 'Chưa gắn QĐ đã ký'}</span>
            </CardContent>
          </Card>
          {/* short list: the packages of one plan; read only: changed through a new version */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={lineColumns} rows={lines} rowKey={(l) => l.id} loading={!v}
            search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, tên gói…' }}
            filters={[
              { id: 'method', label: 'Mọi hình thức', options: opts(Object.fromEntries((v?.lines ?? []).map((l) => [l.selectionMethod, l.methodLabel]))), value: method, onChange: setMethod },
              { id: 'status', label: 'Mọi trạng thái gói', options: Object.entries(PACKAGE_STATUS).map(([value, x]) => ({ value, label: x.label })), value: status, onChange: setStatus },
            ]}
            emptyText="Phiên bản chưa có gói nào. Bấm nút Sửa (hình bút) ở khung phiên bản để thêm gói từ danh sách gói thầu." />
          <h3 className="mb-2 mt-5 text-sm font-semibold text-navy">Σ giá gói kiểm soát theo khoản mục so TMĐT kiểm soát (gói của phiên bản đang xem)</h3>
          {/* short list: one row per cost group; read only: package prices against TMĐT */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            rows={v?.byItem ?? []} rowKey={(b) => b.code} emptyText="Chưa có gói có giá trong phiên bản." columns={[
            { id: 'code', header: 'Khoản mục', value: (b) => `${b.code} · ${b.name}` }, { id: 'price', header: 'Σ giá gói kiểm soát', kind: 'money', value: (b) => Number(b.price) },
            { id: 'tmdt', header: 'TMĐT kiểm soát', kind: 'money', value: (b) => (b.tmdt === null ? null : Number(b.tmdt)) }, { id: 'pct', header: '% TMĐT', kind: 'number', value: (b) => pct(b.pct) },
            { id: 'level', header: 'Mức', kind: 'status', cell: (b) => (b.level ? <Badge tone={LEVEL[b.level].tone}>{LEVEL[b.level].label}</Badge> : null), filter: false },
          ]} />
          <Card className="mt-5">
            <CardHeader title="Văn bản theo kế hoạch" description="Tờ trình (#1) · QĐ phê duyệt kế hoạch (#2)" />
            <CardContent className="flex flex-col gap-1 text-sm">
              <span><b className="text-navy">#1 Tờ trình phê duyệt kế hoạch</b>{vPlan.status === 'DRAFT' ? ' · Chưa trình' : ' · Đã trình'}</span>
              <span><b className="text-navy">#2 QĐ phê duyệt kế hoạch</b> · {v?.decisionRef ? `${v.decisionRef} · ${vnDate(v.decidedOn)}` : 'Chưa có'}</span>
            </CardContent>
          </Card>
        </>
      )}
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit && project.code && <PlanForm project={project.code} row={edit === 'new' ? null : edit} effective={eff?.id ?? null} onDone={() => { setEdit(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function PlanForm({ project, row, effective, onDone }: { project: string; row: Detail | null; effective: string | null; onDone: () => void }) {
  const { data: pkgs } = useData<{ items: { id: string; code: string; name: string; selectionMethod: string | null }[] }>(`/api/procurement/packages?project=${project}&size=100`);
  const [f, setF] = useState({
    code: row?.code ?? '', name: row?.name ?? '', kind: row?.kind ?? (effective ? 'ADJUSTMENT' : 'FIRST') as Kind, replacesId: row?.replacesId ?? effective ?? '', reason: row?.reason ?? '',
    decisionRef: row?.decisionRef ?? '', decidedOn: row?.decidedOn ?? '', issuer: row?.issuer ?? '', summary: row?.summary ?? '',
    lines: (row?.lines ?? []).map((l) => ({ packageId: l.packageId, selectionMethod: l.selectionMethod, scope: l.scope, funding: l.funding, durationDays: l.durationDays, startOn: l.startOn ?? '', resultOn: l.resultOn ?? '', signOn: l.signOn ?? '', inviter: l.inviter, note: l.note })),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const options = (pkgs?.items ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.code }));
  const body = { ...f, replacesId: f.kind === 'FIRST' ? null : f.replacesId || null, decidedOn: f.decidedOn || null, lines: f.lines.filter((l) => l.packageId).map((l, i) => ({ ...l, sortOrder: i + 1, startOn: l.startOn || null, resultOn: l.resultOn || null, signOn: l.signOn || null })) };
  return (
    <RecordSheet title={row ? `Kế hoạch ${row.code}` : 'Lập kế hoạch giao thầu'} size="xl" canSave={!!f.code.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/procurement/plans/${row.id}`, { method: 'PATCH', body }) : api('/api/procurement/plans', { method: 'POST', body: { ...body, projectCode: project } }))} saved="Đã lưu kế hoạch" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Mã" htmlFor="kcode"><Input id="kcode" value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Loại phiên bản" htmlFor="kkind"><Select id="kkind" value={f.kind} options={opts(KIND)} onChange={(v) => set('kind', v as Kind)} /></Field>
        <Field label="Tên kế hoạch" htmlFor="kname"><Input id="kname" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      </div>
      {f.kind !== 'FIRST' && <Field label="Lý do điều chỉnh, bổ sung" htmlFor="kreason"><Textarea id="kreason" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Số hiệu QĐ" htmlFor="kdec"><Input id="kdec" value={f.decisionRef} onChange={(e) => set('decisionRef', e.target.value)} /></Field>
        <Field label="Ngày ban hành" htmlFor="kon"><DatePicker id="kon" value={f.decidedOn} onChange={(v) => set('decidedOn', v)} /></Field>
        <Field label="Pháp nhân ban hành" htmlFor="kiss"><Input id="kiss" value={f.issuer} onChange={(e) => set('issuer', e.target.value)} /></Field>
      </div>
      <Field label="Trích yếu" htmlFor="ksum"><Input id="ksum" value={f.summary} onChange={(e) => set('summary', e.target.value)} /></Field>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy">Gói trong kế hoạch</h3>
          <Button size="sm" onClick={() => set('lines', [...f.lines, { packageId: '', selectionMethod: 'HTLC-CDT', scope: '', funding: '', durationDays: null, startOn: '', resultOn: '', signOn: '', inviter: '', note: '' }])}><Plus />Thêm gói</Button>
        </div>
        {f.lines.map((l, i) => {
          const patch = (p: Partial<(typeof f.lines)[number]>) => set('lines', f.lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[1fr_12rem_9rem_9rem_9rem_7rem_auto] sm:items-center">
              <Select value={l.packageId || undefined} options={options} onChange={(v) => patch({ packageId: v, selectionMethod: pkgs?.items.find((p) => p.id === v)?.selectionMethod ?? l.selectionMethod })} placeholder="Gói thầu" />
              <Select value={l.selectionMethod} options={opts(SELECTION_METHODS)} onChange={(v) => patch({ selectionMethod: v })} />
              <DatePicker aria-label="Bắt đầu lựa chọn" value={l.startOn} onChange={(v) => patch({ startOn: v })} />
              <DatePicker aria-label="Phê duyệt kết quả" value={l.resultOn} onChange={(v) => patch({ resultOn: v })} />
              <DatePicker aria-label="Ký hợp đồng" value={l.signOn} onChange={(v) => patch({ signOn: v })} />
              <Input aria-label="Thời gian thực hiện (ngày)" inputMode="numeric" placeholder="Số ngày" value={l.durationDays ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); patch({ durationDays: v === '' ? null : Number(v) }); }} />
              <Button size="icon" variant="ghost" aria-label="Bỏ gói" onClick={() => set('lines', f.lines.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          );
        })}
      </section>
    </RecordSheet>
  );
}
