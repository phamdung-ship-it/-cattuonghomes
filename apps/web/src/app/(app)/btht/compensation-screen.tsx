'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, downloadXlsx, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, RowAction, RowActions, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { Download, ExternalLink, Landmark, Percent, Plus, Scale, Send, Trash2, Undo2, Wallet } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';

type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
type Kind = 'WITHIN_PLAN' | 'OVER_PLAN' | 'BEFORE_PLAN';
interface Summary {
  plan: { id: string; code: string; decisionRef: string; decidedOn: string | null } | null;
  plans: { id: string; code: string; decisionRef: string; effective: boolean }[];
  organizing: { approved: string; committed: string; diff: string; contracts: { id: string; number: string | null; name: string; committed: string }[] };
  cards: { approved: string; paid: string; confirmed: string; inferred: string; diff: string | null; diffWhole: string; pending: string };
  rows: { code: string; name: string; description: string | null; approved: string; paid: string; diff: string; percent: number | null; flags: string[] }[];
}
interface PlanLine { costCode: string; description: string; amount: string; basis: string }
interface Plan {
  id: string; code: string; batch: string; decisionRef: string; decidedOn: string | null; authority: string; areaM2: string | null; households: number | null; organizations: number | null; parcels: number | null;
  resettlement: boolean; paymentTime: string; note: string; status: Status; loaded: boolean; total: string; lines: PlanLine[];
}
interface PlanDetail extends Plan { rates: { id: string; code: string; unitPrice: string; unit: string; appliesTo: string; basis: string }[]; lands: { id: string; landCode: string; landName: string; landGroup: string; areaM2: string }[] }
interface PayLine { costCode: string; unallocated: boolean; amount: string; description: string }
interface Payment {
  id: string; number: number; kind: Kind; plan: { code: string } | null; planId: string | null; requestedOn: string | null; paidOn: string | null; households: number | null; parcels: number | null;
  scopeParcels: number | null; scopePlanAmount: string | null; basis: string; source: 'CONFIRMED' | 'INFERRED'; note: string; status: Status; requestId: string | null; total: string; over: string; lines: PayLine[];
}
const KIND: Record<Kind, string> = { WITHIN_PLAN: 'Trong phương án', OVER_PLAN: 'Vượt phương án', BEFORE_PLAN: 'Tạm ứng trước phương án' };
const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' } };
const SOURCE = { CONFIRMED: 'Đã xác nhận', INFERRED: 'Suy luận, chưa xác nhận' };
type Tab = 'duyet-thuc-chi' | 'phuong-an' | 'chi-tra';
const short = (v: string | number) => formatMoneyShort(Number(v));
const whole = (v: number | null) => (v === null ? '0' : String(Math.round(v)));

/** MN-12 «Bồi thường, hỗ trợ (BTHT)»: what the plan approves, what was paid, the rounds. Counts of households and parcels only. */
export function CompensationScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'duyet-thuc-chi');
  const [planFilter, setPlanFilter] = useState('');
  const { data: sum, reload: reloadSum } = useData<Summary>(project.code ? `/api/compensation/summary?project=${project.code}${planFilter ? `&plan=${planFilter}` : ''}` : null);
  const unconfirmed = !!sum && sum.cards.inferred !== '0';
  const paidPct = sum && Number(sum.cards.approved) > 0 ? Math.round((Number(sum.cards.paid) * 1000) / Number(sum.cards.approved)) / 10 : null;
  const plans = useList<Plan>('/api/compensation/plans', { id: 'decidedOn', dir: 'desc' }, { project: project.code ?? undefined });
  const payments = useList<Payment>('/api/compensation/payments', { id: 'number', dir: 'desc' }, { project: project.code ?? undefined });
  const [planOpen, setPlanOpen] = useState<string | 'new' | null>(null);
  const [payOpen, setPayOpen] = useState<Payment | 'new' | null>(null);
  const reload = () => { reloadSum(); plans.reload(); payments.reload(); };
  const post = (p: Payment, path: string, ok: string) => api(`/api/compensation/payments/${p.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); reload(); }, (e: Error) => toast.error(e.message));
  const codes = (sum?.rows ?? []).map((r) => ({ value: r.code, label: r.name, hint: r.code }));

  const rowColumns: Column<Summary['rows'][number]>[] = [
    { id: 'code', header: 'Khoản', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.code}</b><span className="text-xs text-muted">{r.name}</span></span> },
    { id: 'description', header: 'Diễn giải trên QĐ', value: (r) => r.description },
    { id: 'approved', header: 'Mức duyệt', kind: 'money', value: (r) => Number(r.approved) },
    { id: 'paid', header: unconfirmed ? 'Thực chi (chưa xác nhận)' : 'Thực chi', kind: 'money', value: (r) => Number(r.paid) },
    { id: 'diff', header: 'Chênh lệch', kind: 'money', value: (r) => Number(r.diff) },
    { id: 'percent', header: 'Tỷ lệ', kind: 'number', value: (r) => (r.percent === null ? null : `${r.percent}%`) },
    { id: 'flags', header: 'Ghi chú, cờ', kind: 'status', cell: (r) => <span className="flex flex-wrap gap-1">{r.flags.map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</span>, filter: false },
  ];
  const planColumns: Column<Plan>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (p) => p.code },
    { id: 'batch', header: 'Đợt', value: (p) => p.batch },
    { id: 'decision', header: 'QĐ phê duyệt', value: (p) => p.decisionRef || null },
    { id: 'authority', header: 'Cơ quan', value: (p) => p.authority, optional: true },
    { id: 'decidedOn', header: 'Ngày QĐ', kind: 'date', sortable: true, value: (p) => vnDate(p.decidedOn) },
    { id: 'area', header: 'Diện tích (m²)', kind: 'number', value: (p) => (p.areaM2 === null ? null : Number(p.areaM2)) },
    { id: 'households', header: 'Lượt hộ', kind: 'number', value: (p) => p.households },
    { id: 'organizations', header: 'Tổ chức', kind: 'number', value: (p) => p.organizations },
    { id: 'parcels', header: 'Số thửa', kind: 'number', value: (p) => p.parcels },
    { id: 'total', header: 'Tổng duyệt', kind: 'money', value: (p) => Number(p.total) },
    { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (p) => <Badge tone={STATUS[p.status].tone}>{p.status === 'APPROVED' ? 'Đã duyệt' : 'Chưa có QĐ'}</Badge> },
    { id: 'actions', header: '', kind: 'actions', cell: (p) => (canEdit && !p.loaded ? <RowActions onEdit={() => setPlanOpen(p.id)} onDelete={() => api(`/api/compensation/plans/${p.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá phương án ${p.code}?`} onDeleted={reload} /> : <RowAction label="Xem" icon={<ExternalLink />} onClick={() => setPlanOpen(p.id)} />) },
  ];
  const payColumns: Column<Payment>[] = [
    { id: 'number', header: 'Mã', kind: 'code', sortable: true, value: (p) => `CT-${p.number}` },
    { id: 'plan', header: 'Phương án', value: (p) => p.plan?.code ?? null },
    { id: 'kind', header: 'Loại', value: (p) => KIND[p.kind] },
    { id: 'requestedOn', header: 'Ngày đề nghị', kind: 'date', sortable: true, value: (p) => vnDate(p.requestedOn) },
    { id: 'total', header: 'Tổng', kind: 'money', value: (p) => Number(p.total) },
    { id: 'over', header: 'Trong đó chi vượt phương án', kind: 'money', value: (p) => (p.over === '0' ? null : Number(p.over)) },
    { id: 'paidOn', header: 'Ngày chi', kind: 'date', value: (p) => vnDate(p.paidOn) },
    { id: 'source', header: 'Độ tin cậy', kind: 'status', cell: (p) => <Badge tone={p.source === 'CONFIRMED' ? 'success' : 'warning'}>{SOURCE[p.source]}</Badge> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge> },
    {
      id: 'actions', header: '', kind: 'actions', cell: (p) => {
        if (!canEdit) return null;
        if (p.status === 'DRAFT' || p.status === 'REJECTED') {
          return (
            <RowActions onEdit={() => setPayOpen(p)} onDelete={() => api(`/api/compensation/payments/${p.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá đợt chi trả ${p.number}?`} onDeleted={reload}>
              <RowAction label="Gửi duyệt" icon={<Send />} onClick={async () => { if (await confirm(`Gửi duyệt đợt chi trả ${p.number}?`)) await post(p, 'submit', 'Đã gửi duyệt'); }} />
            </RowActions>
          );
        }
        return (
          <span className="flex justify-end">
            {p.requestId && <RowAction label="Hồ sơ duyệt" icon={<ExternalLink />} onClick={() => router.push(`/phe-duyet/${p.requestId}`)} />}
            {p.status === 'PENDING' && <RowAction label="Rút về" icon={<Undo2 />} onClick={async () => { if (await confirm(`Rút đợt ${p.number} về nháp?`)) await post(p, 'withdraw', 'Đã rút về'); }} />}
          </span>
        );
      },
    },
  ];
  return (
    <>
      <PageHeader title="Bồi thường, hỗ trợ (BTHT)" description={sum?.plan ? `Phương án hiệu lực ${sum.plan.code} · QĐ ${sum.plan.decisionRef} ${vnDate(sum.plan.decidedOn)}` : undefined}
        actions={<>
          <Button size="sm" disabled={!sum?.rows.length} onClick={() => sum && downloadXlsx('btht', ['Khoản', 'Tên khoản', 'Diễn giải trên QĐ', 'Mức duyệt', unconfirmed ? 'Thực chi (chưa xác nhận)' : 'Thực chi', 'Chênh lệch', 'Tỷ lệ (%)', 'Ghi chú, cờ'], sum.rows.map((r) => [r.code, r.name, r.description, Number(r.approved), Number(r.paid), Number(r.diff), r.percent, r.flags.join(', ')]))}><Download />Xuất Excel</Button>
          {canEdit && <Button size="sm" onClick={() => setPlanOpen('new')}><Plus />Thêm phương án</Button>}
          {canEdit && <Button size="sm" variant="primary" onClick={() => setPayOpen('new')}><Plus />Thêm đợt chi trả</Button>}
        </>} />
      {sum ? (
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Mức duyệt (phương án hiệu lực)" value={short(sum.cards.approved)} icon={Landmark} tone="info" />
          <StatCard label={unconfirmed ? 'Thực chi (chưa xác nhận)' : 'Thực chi'} value={short(sum.cards.paid)} hint={`Chưa xác nhận ${short(sum.cards.inferred)} · đã xác nhận ${short(sum.cards.confirmed)}`} icon={Wallet} tone="success" />
          <StatCard label="Chênh lệch cùng phạm vi" value={short(sum.cards.diff ?? sum.cards.diffWhole)} hint={sum.cards.diff !== null ? `Cùng phạm vi thửa đã chi · cả phương án ${short(sum.cards.diffWhole)}` : 'Cả phương án'} icon={Scale} tone={Number(sum.cards.diff ?? sum.cards.diffWhole) < 0 ? 'danger' : 'warning'} />
          <StatCard label="BTHT thực chi so với phương án" value={paidPct === null ? '—' : `${paidPct.toLocaleString('vi-VN')}%`} hint={`Thực chi ${short(sum.cards.paid)} / mức duyệt ${short(sum.cards.approved)}`} icon={Percent} tone={paidPct !== null && paidPct > 100 ? 'danger' : 'info'} />
        </div>
      ) : <Skeleton className="mb-5 h-24" />}
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'duyet-thuc-chi', label: 'Duyệt – thực chi' }, { value: 'phuong-an', label: 'Phương án', count: plans.data?.total }, { value: 'chi-tra', label: 'Đề nghị chi trả', count: payments.data?.total }]} />
      {/* short list: one row per CP1 cost line, about ten */}
      {tab === 'duyet-thuc-chi' && <>
        {(sum?.plans.length ?? 0) > 0 && (
          <div className="mb-3 max-w-sm"><Field label="Phương án" htmlFor="btht-plan"><Select id="btht-plan" value={planFilter || sum!.plans.find((p) => p.effective)?.id} options={sum!.plans.map((p) => ({ value: p.id, label: `${p.code} · QĐ ${p.decisionRef}${p.effective ? ' (hiệu lực)' : ''}` }))} onChange={(v) => setPlanFilter(sum!.plans.find((p) => p.id === v)?.effective ? '' : v)} /></Field></div>
        )}
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={rowColumns} rows={sum?.rows} loading={!sum} rowKey={(r) => r.code} emptyText="Chưa có phương án đã duyệt" />
        {sum && (
          <section className="mt-5 rounded-lg border border-border bg-card p-4 text-sm">
            <h3 className="mb-2 font-semibold text-navy">So sánh chi phí tổ chức thực hiện <span className="font-normal text-muted">mức duyệt phương án và hợp đồng dịch vụ tổ chức BTHT</span></h3>
            <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-[14rem_1fr]">
              <dt className="text-muted">Mức duyệt theo phương án</dt><dd>{formatMoney(sum.organizing.approved)}</dd>
              <dt className="text-muted">Hợp đồng dịch vụ</dt>
              <dd>{sum.organizing.contracts.length ? sum.organizing.contracts.map((c) => <button key={c.id} type="button" className="mr-3 text-primary hover:underline" onClick={() => router.push(`/so-hop-dong/${c.id}`)}>{c.number ?? c.name} · cam kết {formatMoney(c.committed)}</button>) : 'Chưa có hợp đồng dịch vụ tổ chức thực hiện'}</dd>
              <dt className="text-muted">Tổng cam kết</dt><dd>{formatMoney(sum.organizing.committed)}</dd>
              <dt className="text-muted">Chênh lệch</dt><dd className="flex items-center gap-2">{formatMoney(sum.organizing.diff)}{sum.organizing.contracts.length > 0 && sum.organizing.diff !== '0' && <Badge tone="warning">Lệch hợp đồng và phương án, cần xác nhận</Badge>}</dd>
            </dl>
          </section>
        )}
      </>}
      {tab === 'phuong-an' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={planColumns} rows={plans.rows} rowKey={(p) => p.id} loading={plans.loading} onRowClick={(p) => setPlanOpen(p.id)} search={{ ...plans.search, placeholder: 'Tìm mã, QĐ phê duyệt…' }}
          sort={plans.sort} onSortChange={plans.onSortChange} paging={plans.paging} emptyText="Chưa có phương án bồi thường" />
      )}
      {tab === 'chi-tra' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={payColumns} rows={payments.rows} rowKey={(p) => p.id} loading={payments.loading} onRowClick={(p) => (p.status === 'DRAFT' || p.status === 'REJECTED') && canEdit && setPayOpen(p)}
          search={{ ...payments.search, placeholder: 'Tìm đợt chi trả…' }} sort={payments.sort} onSortChange={payments.onSortChange} paging={payments.paging} emptyText="Chưa có đợt chi trả" />
      )}
      <Sheet open={!!planOpen} onOpenChange={(v) => !v && setPlanOpen(null)}>
        {planOpen && project.code && <PlanSheet id={planOpen === 'new' ? null : planOpen} project={project.code} readOnly={!canEdit} onDone={() => { setPlanOpen(null); reload(); }} />}
      </Sheet>
      <Sheet open={!!payOpen} onOpenChange={(v) => !v && setPayOpen(null)}>
        {payOpen && project.code && <PaymentForm row={payOpen === 'new' ? null : payOpen} project={project.code} plans={(plans.rows ?? []).map((p) => ({ value: p.id, label: p.code }))} codes={codes} onDone={() => { setPayOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function PlanSheet({ id, project, readOnly, onDone }: { id: string | null; project: string; readOnly: boolean; onDone: () => void }) {
  const { data } = useData<PlanDetail>(id ? `/api/compensation/plans/${id}` : null);
  if (id && !data) return <SheetContent title="Phương án"><Skeleton className="h-64" /></SheetContent>;
  if (data?.loaded || (data && readOnly)) return <PlanView p={data} />;
  return <PlanForm row={data ?? null} project={project} onDone={onDone} />;
}

function PlanView({ p }: { p: PlanDetail }) {
  const [tab, setTab] = useState<'lines' | 'rates' | 'lands'>('lines');
  return (
    <SheetContent title={`Phương án ${p.code}`} description={`QĐ ${p.decisionRef} ${vnDate(p.decidedOn)} · ${p.authority}`} size="xl">
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Tổng duyệt" value={formatMoneyShort(Number(p.total))} tone="info" />
        <StatCard label="Diện tích (m²)" value={p.areaM2 ? Number(p.areaM2).toLocaleString('vi-VN') : '—'} tone="neutral" />
        <StatCard label="Lượt hộ" value={p.households === null ? '—' : String(p.households)} tone="neutral" />
        <StatCard label="Tổ chức" value={p.organizations === null ? '—' : String(p.organizations)} tone="neutral" />
      </div>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'lines', label: 'Dòng phương án', count: p.lines.length }, { value: 'rates', label: 'Đơn giá', count: p.rates.length }, { value: 'lands', label: 'Diện tích theo loại đất', count: p.lands.length }]} />
      {/* short list: a plan has about ten lines; read only: a decided plan is changed by an adjusting plan */}
      {tab === 'lines' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={p.lines} rowKey={(l) => `${l.costCode}-${l.description}`} columns={[
        { id: 'description', header: 'Diễn giải nguyên văn', value: (l) => l.description }, { id: 'code', header: 'Phần', kind: 'code', value: (l) => l.costCode },
        { id: 'amount', header: 'Giá trị duyệt', kind: 'money', value: (l) => Number(l.amount) }, { id: 'basis', header: 'Căn cứ tính', value: (l) => l.basis },
      ]} />}
      {/* short list: the unit rates of one plan; read only: as the decision states them */}
      {tab === 'rates' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={p.rates} rowKey={(r) => r.id} columns={[
        { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code }, { id: 'price', header: 'Đơn giá', kind: 'number', value: (r) => `${Number(r.unitPrice).toLocaleString('vi-VN')} ${r.unit}` },
        { id: 'applies', header: 'Áp dụng cho', value: (r) => r.appliesTo }, { id: 'basis', header: 'Căn cứ', value: (r) => r.basis },
      ]} />}
      {/* short list: land kinds of one plan; read only: as the decision states them */}
      {tab === 'lands' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={p.lands} rowKey={(l) => l.id} columns={[
        { id: 'code', header: 'Mã đất', kind: 'code', value: (l) => l.landCode }, { id: 'name', header: 'Loại đất', value: (l) => l.landName },
        { id: 'group', header: 'Nhóm', value: (l) => (l.landGroup === 'NONG_NGHIEP' ? 'Nông nghiệp' : l.landGroup === 'PHI_NONG_NGHIEP' ? 'Phi nông nghiệp' : l.landGroup) },
        { id: 'area', header: 'Diện tích (m²)', kind: 'number', value: (l) => Number(l.areaM2) },
      ]} />}
    </SheetContent>
  );
}

function PlanForm({ row, project, onDone }: { row: PlanDetail | null; project: string; onDone: () => void }) {
  const { data: codes } = useData<{ items: { code: string; name: string }[] }>('/api/cost-codes?size=50&q=CP1&level=2');
  const [f, setF] = useState({
    code: row?.code ?? '', batch: row?.batch ?? '', decisionRef: row?.decisionRef ?? '', decidedOn: row?.decidedOn ?? '', authority: row?.authority ?? '', areaM2: row?.areaM2 ?? '',
    households: row?.households ?? null as number | null, organizations: row?.organizations ?? null as number | null, parcels: row?.parcels ?? null as number | null, paymentTime: row?.paymentTime ?? '', note: row?.note ?? '',
    lines: (row?.lines ?? []).map((l) => ({ ...l, amount: Number(l.amount) as number | null })),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const count = (k: 'households' | 'organizations' | 'parcels', label: string) => (
    <Field label={label} htmlFor={k}><Input id={k} inputMode="numeric" value={f[k] ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set(k, v === '' ? null : Number(v)); }} /></Field>
  );
  const body = { ...f, areaM2: f.areaM2 || null, decidedOn: f.decidedOn || null, lines: f.lines.filter((l) => l.costCode && l.description).map((l) => ({ costCode: l.costCode, description: l.description, amount: whole(l.amount), basis: l.basis })) };
  return (
    <RecordSheet title={row ? `Phương án ${row.code}` : 'Thêm phương án bồi thường'} size="xl" canSave={!!f.code.trim()}
      onSave={() => (row ? api(`/api/compensation/plans/${row.id}`, { method: 'PATCH', body }) : api('/api/compensation/plans', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved="Đã lưu phương án" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Mã" htmlFor="pcode"><Input id="pcode" value={f.code} onChange={(e) => set('code', e.target.value)} placeholder="VD: PABT-01" /></Field>
        <Field label="Đợt" htmlFor="pbatch"><Input id="pbatch" value={f.batch} onChange={(e) => set('batch', e.target.value)} /></Field>
        <Field label="QĐ phê duyệt" htmlFor="pdec"><Input id="pdec" value={f.decisionRef} onChange={(e) => set('decisionRef', e.target.value)} /></Field>
        <Field label="Ngày QĐ" htmlFor="pon"><DatePicker id="pon" value={f.decidedOn} onChange={(v) => set('decidedOn', v)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-5">
        <Field label="Cơ quan" htmlFor="pauth"><Input id="pauth" value={f.authority} onChange={(e) => set('authority', e.target.value)} /></Field>
        <Field label="Diện tích (m²)" htmlFor="parea"><Input id="parea" inputMode="decimal" value={f.areaM2} onChange={(e) => set('areaM2', e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} /></Field>
        {count('households', 'Lượt hộ')}
        {count('organizations', 'Tổ chức')}
        {count('parcels', 'Số thửa')}
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy">Dòng phương án</h3>
          <Button size="sm" onClick={() => set('lines', [...f.lines, { costCode: '', description: '', amount: null, basis: '' }])}><Plus />Thêm dòng</Button>
        </div>
        {f.lines.map((l, i) => {
          const patch = (p: Partial<(typeof f.lines)[number]>) => set('lines', f.lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[14rem_1fr_12rem_1fr_auto] sm:items-center">
              <Select value={l.costCode || undefined} options={(codes?.items ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.code }))} onChange={(v) => patch({ costCode: v })} placeholder="Phần" />
              <Input aria-label="Diễn giải" value={l.description} placeholder="Diễn giải nguyên văn trên QĐ" onChange={(e) => patch({ description: e.target.value })} />
              <MoneyInput aria-label="Giá trị duyệt" value={l.amount} onChange={(v) => patch({ amount: v })} />
              <Input aria-label="Căn cứ tính" value={l.basis} placeholder="Căn cứ tính" onChange={(e) => patch({ basis: e.target.value })} />
              <Button size="icon" variant="ghost" aria-label="Bỏ dòng" onClick={() => set('lines', f.lines.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          );
        })}
      </section>
      <Field label="Ghi chú" htmlFor="pnote"><Textarea id="pnote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

function PaymentForm({ row, project, plans, codes, onDone }: { row: Payment | null; project: string; plans: { value: string; label: string }[]; codes: { value: string; label: string }[]; onDone: () => void }) {
  const { data: all } = useData<{ items: { code: string; name: string }[] }>('/api/cost-codes?size=50&q=CP1');
  const options = (all?.items ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.code }));
  const [f, setF] = useState({
    planId: row?.planId ?? plans[0]?.value ?? '', kind: row?.kind ?? 'WITHIN_PLAN' as Kind, requestedOn: row?.requestedOn ?? '', paidOn: row?.paidOn ?? '',
    parcels: row?.parcels ?? null as number | null, households: row?.households ?? null as number | null, scopePlanAmount: row?.scopePlanAmount ? Number(row.scopePlanAmount) : null as number | null,
    basis: row?.basis ?? '', source: row?.source ?? 'CONFIRMED', note: row?.note ?? '',
    lines: (row?.lines ?? [{ costCode: '', unallocated: false, amount: '0', description: '' }]).map((l) => ({ ...l, amount: Number(l.amount) as number | null })),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const total = f.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const body = {
    planId: f.planId || null, kind: f.kind, requestedOn: f.requestedOn || null, paidOn: f.paidOn || null, parcels: f.parcels, households: f.households, scopePlanAmount: f.scopePlanAmount === null ? null : whole(f.scopePlanAmount),
    basis: f.basis, source: f.source, note: f.note, lines: f.lines.filter((l) => l.costCode).map((l) => ({ costCode: l.costCode, unallocated: l.costCode === 'CP1', amount: whole(l.amount), description: l.description })),
  };
  return (
    <RecordSheet title={row ? `Đợt chi trả ${row.number}` : 'Thêm đợt chi trả'} size="xl" canSave={body.lines.length > 0 && total > 0}
      onSave={() => (row ? api(`/api/compensation/payments/${row.id}`, { method: 'PATCH', body }) : api('/api/compensation/payments', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved="Đã lưu đợt chi trả" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Phương án" htmlFor="yplan"><Select id="yplan" value={f.planId || undefined} options={plans} onChange={(v) => set('planId', v)} placeholder="Chưa có phương án" /></Field>
        <Field label="Loại chi trả" htmlFor="ykind"><Select id="ykind" value={f.kind} options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} onChange={(v) => set('kind', v as Kind)} /></Field>
        <Field label="Ngày đề nghị" htmlFor="yreq"><DatePicker id="yreq" value={f.requestedOn} onChange={(v) => set('requestedOn', v)} /></Field>
        <Field label="Ngày chi" htmlFor="ypaid"><DatePicker id="ypaid" value={f.paidOn} onChange={(v) => set('paidOn', v)} /></Field>
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy">Phân khoản · tổng {formatMoney(total)}</h3>
          <Button size="sm" onClick={() => set('lines', [...f.lines, { costCode: '', unallocated: false, amount: null, description: '' }])}><Plus />Thêm khoản</Button>
        </div>
        {f.lines.map((l, i) => {
          const patch = (p: Partial<(typeof f.lines)[number]>) => set('lines', f.lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[16rem_12rem_1fr_auto] sm:items-center">
              <Select value={l.costCode || undefined} options={options.length ? options : codes} onChange={(v) => patch({ costCode: v })} placeholder="Khoản chi phí" />
              <MoneyInput aria-label="Số tiền" value={l.amount} onChange={(v) => patch({ amount: v })} />
              <Input aria-label="Diễn giải" value={l.description} placeholder="Diễn giải" onChange={(e) => patch({ description: e.target.value })} />
              <Button size="icon" variant="ghost" aria-label="Bỏ khoản" onClick={() => set('lines', f.lines.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          );
        })}
      </section>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Số thửa được chi" htmlFor="yparcels"><Input id="yparcels" inputMode="numeric" value={f.parcels ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set('parcels', v === '' ? null : Number(v)); }} /></Field>
        <Field label="Số hộ được chi" htmlFor="yhh"><Input id="yhh" inputMode="numeric" value={f.households ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set('households', v === '' ? null : Number(v)); }} /></Field>
        <Field label="Mức phương án cùng phạm vi" htmlFor="yscope"><MoneyInput id="yscope" value={f.scopePlanAmount} onChange={(v) => set('scopePlanAmount', v)} /></Field>
        <Field label="Nguồn số liệu" htmlFor="ysrc"><Select id="ysrc" value={f.source} options={Object.entries(SOURCE).map(([value, label]) => ({ value, label }))} onChange={(v) => set('source', v as 'CONFIRMED')} /></Field>
      </div>
      <Field label="Căn cứ" htmlFor="ybasis"><Input id="ybasis" value={f.basis} onChange={(e) => set('basis', e.target.value)} /></Field>
      <Field label="Ghi chú" htmlFor="ynote"><Textarea id="ynote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
