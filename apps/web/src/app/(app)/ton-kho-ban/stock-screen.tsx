'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, Input, MoneyInput, PageHeader, QuantityInput, RecordSheet, RowAction, RowActions, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { Camera, Coins, History, Layers, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useSaleProject } from '@/lib/sales';
import { BulkDeals, ChangeLogDialog, Reconcile } from './stock-extra';

type Level = 'READY' | 'READY_NOTED' | 'NOT_READY';
interface Unit {
  id: string; code: string; block: string; kind: string; area: number | null; statusLabel: string; leasedTo: string; group: string | null; groupLabel: string | null;
  legalLevel: Level | null; legalLabel: string | null; legalNote: string; reviewDue: boolean; cost?: string | null; repairCost?: string;
  survey: { id: string; surveyedOn: string; occupancy: string; photos: number } | null;
}
interface UnitPage { items: Unit[]; total: number; owner: 'BLOCK' | 'BAN'; surveyPhotos: number; can: { group: boolean; legal: boolean; seeCost: boolean; cost: boolean; survey: boolean } }
interface Survey { id: string; unitId: string; surveyedOn: string; occupancy: string; occupancyLabel: string; occupant: string; damage: string; electricity: number | null; water: number | null; note: string; photos: number }
interface Missing { item: string; units: string; party: string; dueOn: string; doneOn: string | null }
interface Handover { id: string; code: string; projectCode: string; handedOn: string; decisionNo: string; fromParty: string; unitCount: number; missing: Missing[]; note: string; open: number; late: number }
interface Review { idleDays: number; items: { id: string; code: string; block: string; kind: string; statusLabel: string; group: string | null; groupLabel: string | null; suggest: string | null; reason: string }[] }

const GROUPS = [
  { value: 'A', label: 'A · Đang thuê, người thuê có thể mua' }, { value: 'B', label: 'B · Đang thuê, người thuê không mua' },
  { value: 'C', label: 'C · Trống, dễ bán' }, { value: 'D', label: 'D · Trống, khó bán' },
];
const LEVELS = [{ value: 'READY', label: 'Đủ điều kiện' }, { value: 'READY_NOTED', label: 'Đủ điều kiện, có lưu ý' }, { value: 'NOT_READY', label: 'Chưa đủ điều kiện' }];
const LEVEL_TONE: Record<Level, Tone> = { READY: 'success', READY_NOTED: 'warning', NOT_READY: 'danger' };
const OCCUPANCY = [{ value: 'EMPTY', label: 'Trống' }, { value: 'TENANT', label: 'Người thuê theo hợp đồng' }, { value: 'OWNER', label: 'Người của chủ đầu tư' }, { value: 'UNAUTHORIZED', label: 'Người ở không có hợp đồng' }];
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

type Tab = 'units' | 'handovers' | 'review' | 'reconcile' | 'bulk';

/** QT-01 of the Ban: the stock board with legal answer, group, cost and condition sheet; the handover records; the quarter review. */
export function StockScreen() {
  const { project, picker } = useSaleProject(true, 'BAN');
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'units');
  return (
    <>
      <PageHeader title="Tồn kho của Ban" description="Tiếp nhận, kiểm kê và phân nhóm sản phẩm" actions={picker} />
      <Tabs className="mb-3" tabs={[{ value: 'units', label: 'Bảng hàng' }, { value: 'handovers', label: 'Biên bản bàn giao' }, { value: 'review', label: 'Rà soát đầu quý' }, { value: 'reconcile', label: 'Đối chiếu sổ kế toán' }, { value: 'bulk', label: 'Giá riêng mua nhiều căn' }]} value={tab} onChange={setTab} />
      {project && tab === 'units' && <Units project={project} />}
      {project && tab === 'handovers' && <Handovers project={project} openId={params.get('id')} />}
      {project && tab === 'review' && <ReviewList project={project} />}
      {project && tab === 'reconcile' && <Reconcile project={project} openId={params.get('id')} />}
      {project && tab === 'bulk' && <BulkDeals project={project} />}
    </>
  );
}

function Units({ project }: { project: string }) {
  const list = useList<Unit, UnitPage>('/api/sale/stock/units', { id: 'code', dir: 'asc' }, { project });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [grouping, setGrouping] = useState<string[] | null>(null);
  const [legal, setLegal] = useState<string[] | null>(null);
  const [costing, setCosting] = useState<Unit | null>(null);
  const [open, setOpen] = useState<Unit | null>(null);
  const [history, setHistory] = useState<Unit | null>(null);
  const can = list.data?.can;
  const done = () => { setSelected(new Set()); list.reload(); };
  const cols: Column<Unit>[] = [
    { id: 'code', header: 'Căn', kind: 'code', sortable: true, value: (u) => u.code },
    { id: 'block', header: 'Khu / toà', value: (u) => u.block },
    { id: 'kind', header: 'Loại', value: (u) => u.kind },
    { id: 'area', header: 'Diện tích (m²)', optional: true, kind: 'number', value: (u) => u.area },
    { id: 'status', header: 'Trạng thái', value: (u) => (u.leasedTo ? `${u.statusLabel} · ${u.leasedTo}` : u.statusLabel) },
    { id: 'group', header: 'Nhóm', optional: true, sortable: true, cell: (u) => (u.group ? <span title={u.groupLabel ?? ''}>{u.group}{u.reviewDue && <Badge className="ml-2" tone="warning">Xem lại</Badge>}</span> : u.reviewDue ? <Badge tone="warning">Xem lại</Badge> : '—') },
    { id: 'legal', header: 'Pháp lý', kind: 'status', cell: (u) => (u.legalLevel ? <Badge tone={LEVEL_TONE[u.legalLevel]}>{u.legalLabel}</Badge> : <Badge tone="neutral">Chưa xác nhận</Badge>) },
    ...(can?.seeCost ? [{ id: 'cost', header: 'Giá vốn', optional: true, kind: 'money' as const, value: (u: Unit) => (u.cost ? Number(u.cost) : null) }, { id: 'repair', header: 'Chi phí sửa chữa', optional: true, kind: 'money' as const, value: (u: Unit) => (Number(u.repairCost) || null) }] : []),
    { id: 'survey', header: 'Hiện trạng', cell: (u) => (u.survey ? <span className={u.survey.photos < (list.data?.surveyPhotos ?? 0) ? 'text-warning' : ''}>{formatDate(u.survey.surveyedOn)} · {u.survey.photos} ảnh</span> : <span className="text-faint">Chưa khảo sát</span>) },
    { id: 'act', header: '', kind: 'actions', cell: (u) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {can?.legal && <RowAction label="Xác nhận pháp lý" icon={<ShieldCheck />} onClick={() => setLegal([u.id])} />}
        {can?.group && <RowAction label="Xếp nhóm" icon={<Layers />} onClick={() => setGrouping([u.id])} />}
        {can?.cost && <RowAction label="Nhập giá vốn" icon={<Coins />} onClick={() => setCosting(u)} />}
        <RowAction label="Phiếu hiện trạng" icon={<Camera />} onClick={() => setOpen(u)} />
        <RowAction label="Lịch sử giá, trạng thái" icon={<History />} onClick={() => setHistory(u)} />
      </span>
    ) },
  ];
  if (list.data && list.data.owner !== 'BAN') return <p className="text-muted">Dự án này do phòng Kinh doanh Khối phụ trách. Chọn dự án của Ban ở ô dự án.</p>;
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(u) => u.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm mã căn, khu…' }}
        filters={[
          { id: 'group', label: 'Nhóm', options: GROUPS, ...list.filter('group') },
          { id: 'legal', label: 'Pháp lý', options: [...LEVELS, { value: 'NONE', label: 'Chưa xác nhận' }], ...list.filter('legal') },
        ]}
        selection={can?.group || can?.legal ? { selected, onChange: setSelected } : undefined}
        actions={selected.size > 0 && (
          <div className="flex gap-2">
            {can?.legal && <Button size="sm" onClick={() => setLegal([...selected])}><ShieldCheck />Xác nhận pháp lý {selected.size} căn</Button>}
            {can?.group && <Button size="sm" variant="primary" onClick={() => setGrouping([...selected])}><Layers />Xếp nhóm {selected.size} căn</Button>}
          </div>
        )}
        onRowClick={setOpen} emptyText="Dự án chưa có sản phẩm" />
      <Dialog open={!!grouping} onOpenChange={(v) => !v && setGrouping(null)}>{grouping && <GroupForm ids={grouping} onDone={() => { setGrouping(null); done(); }} />}</Dialog>
      <Dialog open={!!legal} onOpenChange={(v) => !v && setLegal(null)}>{legal && <LegalForm ids={legal} onDone={() => { setLegal(null); done(); }} />}</Dialog>
      <Dialog open={!!costing} onOpenChange={(v) => !v && setCosting(null)}>{costing && <CostForm unit={costing} onDone={() => { setCosting(null); list.reload(); }} />}</Dialog>
      {history && <ChangeLogDialog unit={history.id} title={history.code} onClose={() => setHistory(null)} />}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <UnitSheet unit={open} canSurvey={!!can?.survey} photos={list.data?.surveyPhotos ?? 0} onChanged={list.reload} />}</Sheet>
    </>
  );
}

function GroupForm({ ids, onDone, initial }: { ids: string[]; onDone: () => void; initial?: string }) {
  const [group, setGroup] = useState(initial ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ changed: number }>('/api/sale/stock/units/group', { method: 'POST', body: { unitIds: ids, group } }); toast.success(`Đã xếp nhóm ${r.changed} căn`); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Xếp nhóm ${ids.length} căn`} footer={<Button variant="primary" disabled={busy || !group} onClick={save}>Lưu</Button>}>
      <Field label="Nhóm" htmlFor="g"><Select id="g" value={group} options={GROUPS} onChange={setGroup} /></Field>
    </DialogContent>
  );
}

function LegalForm({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const [level, setLevel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ changed: number }>('/api/sale/stock/units/legal', { method: 'POST', body: { unitIds: ids, level, note } }); toast.success(`Đã xác nhận ${r.changed} căn`); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Xác nhận pháp lý ${ids.length} căn`} footer={<Button variant="primary" disabled={busy || !level || (level !== 'READY' && note.trim().length < 2)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Kết luận" htmlFor="l"><Select id="l" value={level} options={LEVELS} onChange={setLevel} /></Field>
        <Field label={level === 'NOT_READY' ? 'Việc cần làm để đủ điều kiện' : 'Lưu ý'} htmlFor="n"><Textarea id="n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function CostForm({ unit, onDone }: { unit: Unit; onDone: () => void }) {
  const [cost, setCost] = useState<number | null>(unit.cost ? Number(unit.cost) : null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/stock/units/${unit.id}/cost`, { method: 'PUT', body: { cost, note } }); toast.success('Đã lưu giá vốn'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Giá vốn · ${unit.code}`} footer={<Button variant="primary" disabled={busy || !cost} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Giá vốn (đồng)" htmlFor="c"><MoneyInput id="c" value={cost} onChange={setCost} /></Field>
        <Field label="Căn cứ" htmlFor="n"><Input id="n" value={note} placeholder="Biên bản bàn giao, xác nhận của Tài chính Kế toán" onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function UnitSheet({ unit, canSurvey, photos, onChanged }: { unit: Unit; canSurvey: boolean; photos: number; onChanged: () => void }) {
  const { data, reload } = useData<Survey[]>(`/api/sale/stock/units/${unit.id}/surveys`);
  const [editing, setEditing] = useState<Survey | 'new' | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const changed = () => { reload(); onChanged(); };
  const current = data?.find((s) => s.id === (shown ?? data[0]?.id));
  return (
    <SheetContent title={`Căn ${unit.code}`} description={[unit.groupLabel, unit.legalLabel, unit.legalNote].filter(Boolean).join(' · ') || undefined} size="lg"
      footer={canSurvey && <Button variant="primary" onClick={() => setEditing('new')}><Plus />Lập phiếu hiện trạng</Button>}>
      {!data ? <Skeleton className="h-48" /> : (
        <div className="flex flex-col gap-4">
          {/* short list: the condition sheets of one unit */}
          <DataTable columns={[
            { id: 'd', header: 'Ngày', kind: 'date', value: (s) => s.surveyedOn },
            { id: 'o', header: 'Người ở', value: (s) => [s.occupancyLabel, s.occupant].filter(Boolean).join(' · ') },
            { id: 'e', header: 'Điện', kind: 'number', value: (s) => s.electricity },
            { id: 'w', header: 'Nước', kind: 'number', value: (s) => s.water },
            { id: 'p', header: 'Ảnh', kind: 'number', cell: (s) => <span className={s.photos < photos ? 'text-warning' : ''}>{s.photos}/{photos}</span> },
            ...(canSurvey ? [{ id: 'a', header: '', kind: 'actions' as const, cell: (s: Survey) => <RowActions onEdit={() => setEditing(s)} onDelete={() => api(`/api/sale/stock/surveys/${s.id}`, { method: 'DELETE' })} deleteQuestion="Xoá phiếu hiện trạng?" deleteBlocked={s.photos ? 'Xoá ảnh trước khi xoá phiếu' : undefined} onDeleted={changed} /> }] : []),
          ]} rows={data} rowKey={(s) => s.id} onRowClick={(s) => setShown(s.id)} emptyText="Chưa có phiếu hiện trạng" />
          {current && (
            <div className="flex flex-col gap-2">
              <h3 className="text-base font-semibold text-navy">Phiếu {formatDate(current.surveyedOn)}</h3>
              {current.damage && <p className="text-sm"><span className="text-muted">Hư hỏng: </span>{current.damage}</p>}
              {current.note && <p className="text-sm"><span className="text-muted">Ghi chú: </span>{current.note}</p>}
              <Attachments ownerType="salesurvey" ownerId={current.id} canEdit={canSurvey} onChange={changed} />
            </div>
          )}
        </div>
      )}
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <SurveyForm unitId={unit.id} survey={editing === 'new' ? null : editing} onDone={() => { setEditing(null); changed(); }} />}</Sheet>
    </SheetContent>
  );
}

function SurveyForm({ unitId, survey, onDone }: { unitId: string; survey: Survey | null; onDone: () => void }) {
  const [on, setOn] = useState(survey?.surveyedOn ?? today());
  const [occupancy, setOccupancy] = useState(survey?.occupancy ?? 'EMPTY');
  const [occupant, setOccupant] = useState(survey?.occupant ?? '');
  const [damage, setDamage] = useState(survey?.damage ?? '');
  const [electricity, setElectricity] = useState(survey?.electricity?.toString() ?? '');
  const [water, setWater] = useState(survey?.water?.toString() ?? '');
  const [note, setNote] = useState(survey?.note ?? '');
  const body = { unitId, surveyedOn: on, occupancy, occupant, damage, electricity: electricity ? Number(electricity) : null, water: water ? Number(water) : null, note };
  return (
    <RecordSheet title={survey ? 'Sửa phiếu hiện trạng' : 'Phiếu hiện trạng'} description="Ảnh chụp đính kèm sau khi lưu" canSave={!!on}
      onSave={() => api(survey ? `/api/sale/stock/surveys/${survey.id}` : '/api/sale/stock/surveys', { method: survey ? 'PATCH' : 'POST', body })} saved="Đã lưu phiếu hiện trạng" onDone={onDone}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày khảo sát" htmlFor="d"><DatePicker id="d" value={on} onChange={setOn} /></Field>
        <Field label="Người đang ở" htmlFor="o"><Select id="o" value={occupancy} options={OCCUPANCY} onChange={setOccupancy} /></Field>
        {occupancy !== 'EMPTY' && <Field label="Tên người ở" htmlFor="on"><Input id="on" value={occupant} onChange={(e) => setOccupant(e.target.value)} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Chỉ số điện (kWh)" htmlFor="e"><QuantityInput id="e" value={electricity} onChange={setElectricity} /></Field>
          <Field label="Chỉ số nước (m³)" htmlFor="w"><QuantityInput id="w" value={water} onChange={setWater} /></Field>
        </div>
        <Field label="Hư hỏng cần sửa" htmlFor="dm"><Textarea id="dm" rows={3} value={damage} onChange={(e) => setDamage(e.target.value)} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </RecordSheet>
  );
}

function Handovers({ project, openId }: { project: string; openId: string | null }) {
  const list = useList<Handover, { items: Handover[]; total: number; canEdit: boolean }>('/api/sale/stock/handovers', { id: 'handedOn', dir: 'desc' }, { project });
  const [editing, setEditing] = useState<Handover | 'new' | null>(null);
  const router = useRouter();
  const canEdit = !!list.data?.canEdit;
  const opened = openId ? list.rows?.find((h) => h.id === openId) : undefined;
  const cols: Column<Handover>[] = [
    { id: 'code', header: 'Số biên bản', kind: 'code', value: (h) => h.code },
    { id: 'handedOn', header: 'Ngày bàn giao', kind: 'date', sortable: true, value: (h) => h.handedOn },
    { id: 'decision', header: 'Căn cứ quyết định', value: (h) => h.decisionNo },
    { id: 'from', header: 'Bên giao', value: (h) => h.fromParty },
    { id: 'units', header: 'Số sản phẩm', kind: 'number', value: (h) => h.unitCount },
    { id: 'missing', header: 'Hồ sơ còn thiếu', kind: 'status', cell: (h) => (h.late ? <Badge tone="danger">{h.late} quá hạn</Badge> : h.open ? <Badge tone="warning">{h.open} chờ bổ sung</Badge> : <Badge tone="success">Đủ</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (h) => <RowActions onEdit={() => setEditing(h)} onDelete={canEdit ? () => api(`/api/sale/stock/handovers/${h.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={`Xoá biên bản ${h.code}?`} onDeleted={list.reload} /> },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(h) => h.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm số biên bản, quyết định…' }} onRowClick={setEditing}
        actions={canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Lập biên bản</Button>} emptyText="Chưa có biên bản bàn giao tồn kho" />
      <Sheet open={!!editing || !!opened} onOpenChange={(v) => { if (!v) { setEditing(null); if (openId) router.replace('/ton-kho-ban?tab=handovers'); } }}>
        {(editing || opened) && <HandoverForm project={project} handover={editing === 'new' ? null : (editing ?? opened)!} canEdit={canEdit} onDone={() => { setEditing(null); list.reload(); if (openId) router.replace('/ton-kho-ban?tab=handovers'); }} />}
      </Sheet>
    </>
  );
}

function HandoverForm({ project, handover, canEdit, onDone }: { project: string; handover: Handover | null; canEdit: boolean; onDone: () => void }) {
  const [handedOn, setHandedOn] = useState(handover?.handedOn ?? today());
  const [decisionNo, setDecisionNo] = useState(handover?.decisionNo ?? '');
  const [fromParty, setFromParty] = useState(handover?.fromParty ?? 'Phòng Tài chính Kế toán, Pháp chế Tập đoàn');
  const [note, setNote] = useState(handover?.note ?? '');
  const [missing, setMissing] = useState<Missing[]>(handover?.missing ?? []);
  const set = (i: number, patch: Partial<Missing>) => setMissing(missing.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const body = { projectCode: project, handedOn, decisionNo, fromParty, note, missing: missing.filter((m) => m.item.trim()).map((m) => ({ ...m, doneOn: m.doneOn || null })) };
  return (
    <RecordSheet title={handover ? `Biên bản ${handover.code}` : 'Biên bản bàn giao tồn kho'} size="lg" readOnly={!canEdit} canSave={!!handedOn && missing.every((m) => !m.item.trim() || m.dueOn)}
      onSave={() => api(handover ? `/api/sale/stock/handovers/${handover.id}` : '/api/sale/stock/handovers', { method: handover ? 'PATCH' : 'POST', body })} saved="Đã lưu biên bản" onDone={onDone}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày bàn giao" htmlFor="d"><DatePicker id="d" value={handedOn} onChange={setHandedOn} /></Field>
          <Field label="Căn cứ quyết định số" htmlFor="q"><Input id="q" value={decisionNo} onChange={(e) => setDecisionNo(e.target.value)} /></Field>
        </div>
        <Field label="Bên giao" htmlFor="f"><Input id="f" value={fromParty} onChange={(e) => setFromParty(e.target.value)} /></Field>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-navy">Thông tin, hồ sơ còn thiếu</h3>
          {canEdit && <Button size="sm" onClick={() => setMissing([...missing, { item: '', units: '', party: '', dueOn: '', doneOn: null }])}><Plus />Thêm dòng</Button>}
        </div>
        {missing.map((m, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
            <Field label="Hồ sơ còn thiếu" htmlFor={`i${i}`}><Input id={`i${i}`} value={m.item} onChange={(e) => set(i, { item: e.target.value })} /></Field>
            <Field label="Sản phẩm liên quan" htmlFor={`u${i}`}><Input id={`u${i}`} value={m.units} onChange={(e) => set(i, { units: e.target.value })} /></Field>
            <Field label="Đơn vị bổ sung" htmlFor={`p${i}`}><Input id={`p${i}`} value={m.party} onChange={(e) => set(i, { party: e.target.value })} /></Field>
            <Field label="Hạn bổ sung" htmlFor={`h${i}`}><DatePicker id={`h${i}`} value={m.dueOn} onChange={(v) => set(i, { dueOn: v })} /></Field>
            <Field label="Ngày đã bổ sung" htmlFor={`x${i}`}><DatePicker id={`x${i}`} value={m.doneOn ?? ''} onChange={(v) => set(i, { doneOn: v || null })} clearable /></Field>
            {canEdit && <div className="flex items-end justify-end"><RowAction label="Bỏ dòng" icon={<Trash2 />} onClick={() => setMissing(missing.filter((_, j) => j !== i))} /></div>}
          </div>
        ))}
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {handover && <><h3 className="text-base font-semibold text-navy">Biên bản đã ký</h3><Attachments ownerType="salestock" ownerId={handover.id} canEdit={canEdit} /></>}
      </div>
    </RecordSheet>
  );
}

function ReviewList({ project }: { project: string }) {
  const { data, reload } = useData<Review>(`/api/sale/stock/review?project=${project}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [grouping, setGrouping] = useState<{ ids: string[]; group?: string } | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  return (
    <>
      <DataTable columns={[
        { id: 'code', header: 'Căn', kind: 'code', value: (u) => u.code },
        { id: 'block', header: 'Khu / toà', value: (u) => u.block },
        { id: 'status', header: 'Trạng thái', value: (u) => u.statusLabel },
        { id: 'group', header: 'Nhóm hiện tại', value: (u) => u.groupLabel ?? '—' },
        { id: 'reason', header: 'Lý do xem lại', value: (u) => u.reason },
        { id: 'act', header: '', kind: 'actions', cell: (u) => <RowAction label={u.suggest ? `Chuyển nhóm ${u.suggest}` : 'Xếp nhóm'} icon={<Layers />} onClick={() => setGrouping({ ids: [u.id], group: u.suggest ?? undefined })} /> },
      ]} rows={data.items} rowKey={(u) => u.id} paging="local" selection={{ selected, onChange: setSelected }}
        actions={selected.size > 0 && <Button size="sm" variant="primary" onClick={() => setGrouping({ ids: [...selected] })}><Layers />Xếp nhóm {selected.size} căn</Button>}
        emptyText={`Không có căn nào cần xem lại (nhóm C quá ${data.idleDays} ngày không giữ chỗ, hoặc vừa hủy cọc, thanh lý)`} />
      <Dialog open={!!grouping} onOpenChange={(v) => !v && setGrouping(null)}>{grouping && <GroupForm ids={grouping.ids} initial={grouping.group} onDone={() => { setGrouping(null); setSelected(new Set()); reload(); }} />}</Dialog>
    </>
  );
}
