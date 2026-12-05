'use client';

import { api, Badge, Button, Card, Checkbox, confirm, DataTable, Field, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, SheetContent, Skeleton, toast, useData, type Column } from '@home/ui';
import { Check, Copy, FlaskConical, GitBranch, Pencil, Plus, Send, Trash2, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { APPROVAL, DISCIPLINE, options, quantity, RULE_KIND } from '@/lib/design-track';
import { useProject } from '@/lib/schedule';
import { SCOPE } from '../rule-sets-screen';

interface Cond { field: string; op: string; value: unknown }
interface Target { lineKey: string; section: string; workCode: string; workName: string; unit: string; share: number }
interface Rule { id: string; code: string; name: string; group: string; kind: string; priority: number; exclusionGroup: string; conditions: Cond[]; measure: string | null; factor: number; fromRules: string[]; inputKey: string | null; splitByStorey: boolean; basis: string; targets: Target[] }
interface RuleSetDetail { id: string; code: string; version: number; name: string; scope: string; discipline: string; description: string; status: string; rules: Rule[]; versions: { id: string; version: number; status: string }[]; canEdit: boolean; canApprove: boolean; canRevise: boolean }

const MEASURE: Record<string, string> = {
  count: 'Số lượng', volume_m3: 'Thể tích', top_area_m2: 'Diện tích mặt trên', bottom_area_m2: 'Diện tích mặt dưới', side_area_m2: 'Diện tích mặt đứng', side_bottom_area_m2: 'Diện tích mặt đứng và mặt dưới',
  volume_over_thk_m2: 'Diện tích lớp (thể tích ÷ bề dày)', nominal_area_m2: 'Diện tích theo kích thước trong tên', bbox_len_x_height_m2: 'Diện tích dài × cao hộp bao', length_m: 'Chiều dài',
  steel_weight_t: 'Khối lượng thép', perimeter_bbox_m: 'Chu vi hộp bao', door_frame_len_m: 'Chiều dài khuôn cửa',
};
const FIELD: Record<string, string> = { cls: 'Lớp IFC', family: 'Họ', type: 'Kiểu', name: 'Tên', storey: 'Tầng', material: 'Vật liệu', thk_mm: 'Bề dày (mm)', section_area_m2: 'Tiết diện (m²)', outside_frame: 'Ngoài khung', zmin: 'Cao độ đáy', zmax: 'Cao độ đỉnh', valid: 'Hình học hợp lệ' };
const OP: Record<string, string> = { in: 'thuộc', not_in: 'không thuộc', eq: '=', ne: '≠', regex: 'khớp mẫu', not_regex: 'không khớp mẫu', lt: '<', le: '≤', gt: '>', ge: '≥' };
const show = (c: Cond) => `${FIELD[c.field] ?? c.field} ${OP[c.op] ?? c.op} ${Array.isArray(c.value) ? `[${c.value.join(', ')}]` : String(c.value)}`;

/** SCR-T3-17 set page: its rules with conditions, measure and target work items; drafted, sent, approved, then locked. */
export function RuleSetScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: s, reload } = useData<RuleSetDetail>(`/api/rule-sets/${id}`);
  const [form, setForm] = useState<Rule | 'new' | null>(null);
  const [trying, setTrying] = useState(false);
  if (!s) return <Skeleton className="h-96" />;
  const act = async (path: string, ok: string, then?: (r: { id?: string }) => void) => { try { const r = await api<{ id?: string }>(`/api/rule-sets/${id}/${path}`, { method: 'POST', body: {} }); toast.success(ok); if (then) then(r); else reload(); } catch (e) { toast.error((e as Error).message); } };
  const copy = async () => { try { const r = await api<{ id: string }>('/api/rule-sets', { method: 'POST', body: { name: `${s.name} (bản sao)`, scope: s.scope, discipline: s.discipline, copyFrom: id } }); toast.success('Đã sao thành bộ nháp'); router.push(`/du-toan/quy-tac-ghep/${r.id}`); } catch (e) { toast.error((e as Error).message); } };
  const remove = async (r: Rule) => { if (!(await confirm(`Xoá quy tắc ${r.code}?`, { danger: true, confirmLabel: 'Xoá' }))) return; try { await api(`/api/rule-sets/rules/${r.id}`, { method: 'DELETE' }); toast.success('Đã xoá quy tắc'); reload(); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<Rule>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Quy tắc', cell: (r) => <div className="min-w-0"><div className="truncate">{r.name}</div><div className="truncate text-xs text-muted">{r.conditions.map(show).join(' và ') || 'Mọi cấu kiện'}</div></div> },
    { id: 'group', header: 'Nhóm', filter: true, value: (r) => r.group || null },
    { id: 'kind', header: 'Loại', filter: true, value: (r) => RULE_KIND[r.kind] ?? r.kind },
    { id: 'measure', header: 'Đại lượng × hệ số', value: (r) => (r.kind === 'DO' ? `${MEASURE[r.measure ?? ''] ?? r.measure} × ${r.factor}` : r.kind === 'SUY' ? `${r.fromRules.join(' + ')} × ${r.factor}` : `${r.inputKey} × ${r.factor}`) },
    { id: 'priority', header: 'Ưu tiên', kind: 'number', value: (r) => r.priority },
    { id: 'excl', header: 'Nhóm loại trừ', optional: true, value: (r) => r.exclusionGroup || null },
    { id: 'targets', header: 'Công tác đích', cell: (r) => <div className="flex flex-col text-xs">{r.targets.map((t) => <span key={t.lineKey}>{t.workCode || '—'} · {t.workName}{t.share !== 1 ? ` (${Math.round(t.share * 100)}%)` : ''}</span>)}</div> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (s.canEdit ? <span className="flex gap-1" onClick={(e) => e.stopPropagation()}><RowAction label="Sửa" icon={<Pencil />} onClick={() => setForm(r)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(r)} /></span> : null) },
  ];
  return (
    <>
      <PageHeader title={s.name} description={`${s.code} · phiên bản ${s.version} · ${SCOPE[s.scope] ?? s.scope}${s.discipline ? ` · ${DISCIPLINE[s.discipline] ?? s.discipline}` : ''}`}
        actions={<div className="flex flex-wrap gap-2">
          <Badge tone={APPROVAL[s.status]?.tone ?? 'neutral'}>{APPROVAL[s.status]?.label ?? s.status}</Badge>
          {s.canEdit && <Button variant="primary" onClick={() => act('submit', 'Đã gửi duyệt')}><Send />Gửi duyệt</Button>}
          {s.canApprove && <Button variant="primary" onClick={() => act('approve', 'Đã duyệt bộ quy tắc')}><Check />Duyệt</Button>}
          {s.canApprove && <Button onClick={() => act('return', 'Đã trả lại')}><Undo2 />Trả lại</Button>}
          {s.canRevise && <Button onClick={() => act('revise', 'Đã lập phiên bản điều chỉnh', (r) => router.push(`/du-toan/quy-tac-ghep/${r.id}`))}><GitBranch />Điều chỉnh</Button>}
          <Button onClick={() => setTrying(true)}><FlaskConical />Thử trên mô hình</Button>
          <Button onClick={copy}><Copy />Sao thành bộ nháp</Button>
        </div>} />
      {s.versions.length > 1 && <div className="mb-3 flex flex-wrap gap-2 text-sm">Phiên bản: {s.versions.map((v) => <Link key={v.id} href={`/du-toan/quy-tac-ghep/${v.id}`} className={v.id === id ? 'font-semibold text-navy' : 'text-primary hover:underline'}>v{v.version} · {APPROVAL[v.status]?.label}</Link>)}</div>}
      {s.description && <Card className="mb-4 p-3 text-sm text-text-2">{s.description}</Card>}
      <DataTable columns={columns} rows={s.rules} rowKey={(r) => r.id} paging="local" onRowClick={s.canEdit ? setForm : undefined}
        actions={s.canEdit && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Thêm quy tắc</Button>} emptyText="Bộ chưa có quy tắc" />
      <Sheet open={trying} onOpenChange={setTrying}>{trying && <TryOnModel setId={id} />}</Sheet>
      <Sheet open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <RuleForm setId={id} row={form === 'new' ? null : form} onDone={() => { setForm(null); reload(); }} />}</Sheet>
    </>
  );
}

type CondText = { field: string; op: string; value: string };
const toText = (c: Cond): CondText => ({ field: c.field, op: c.op, value: Array.isArray(c.value) ? c.value.join(', ') : String(c.value) });
const fromText = (c: CondText): Cond => ({ field: c.field, op: c.op, value: c.op === 'in' || c.op === 'not_in' ? c.value.split(',').map((v) => v.trim()).filter(Boolean) : ['lt', 'le', 'gt', 'ge'].includes(c.op) ? Number(c.value.replace(',', '.')) : c.value === 'true' ? true : c.value === 'false' ? false : c.value });

function RuleForm({ setId, row, onDone }: { setId: string; row: Rule | null; onDone: () => void }) {
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', group: row?.group ?? '', kind: row?.kind ?? 'DO', priority: String(row?.priority ?? 100), exclusionGroup: row?.exclusionGroup ?? '', measure: row?.measure ?? 'volume_m3', factor: String(row?.factor ?? 1), fromRules: row?.fromRules.join(', ') ?? '', inputKey: row?.inputKey ?? '', splitByStorey: row?.splitByStorey ?? false, basis: row?.basis ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [conds, setConds] = useState<CondText[]>((row?.conditions ?? []).map(toText));
  const [targets, setTargets] = useState<Target[]>(row?.targets ?? [{ lineKey: '', section: '', workCode: '', workName: '', unit: '', share: 1 }]);
  const body = {
    code: f.code, name: f.name, group: f.group, kind: f.kind, priority: Number(f.priority) || 100, exclusionGroup: f.exclusionGroup,
    conditions: conds.filter((c) => c.value.trim()).map(fromText), measure: f.kind === 'DO' ? f.measure : null, factor: Number(f.factor.replace(',', '.')) || 1,
    fromRules: f.kind === 'SUY' ? f.fromRules.split(',').map((x) => x.trim()).filter(Boolean) : [], inputKey: f.kind === 'NHAP' ? f.inputKey : null, splitByStorey: f.splitByStorey, basis: f.basis,
    targets: targets.filter((t) => t.workName.trim()).map((t, i) => ({ ...t, lineKey: t.lineKey || `${f.code}-${i + 1}` })),
  };
  const setCond = (i: number, k: keyof CondText, v: string) => setConds((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const setTarget = (i: number, k: keyof Target, v: string) => setTargets((ts) => ts.map((t, j) => (j === i ? { ...t, [k]: k === 'share' ? Number(v.replace(',', '.')) || 0 : v } : t)));
  return (
    <RecordSheet title={row ? `Quy tắc ${row.code}` : 'Thêm quy tắc'} size="xl" canSave={!!f.code.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/rule-sets/rules/${row.id}`, { method: 'PATCH', body }) : api(`/api/rule-sets/${setId}/rules`, { method: 'POST', body }))} saved="Đã lưu quy tắc" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Mã quy tắc" htmlFor="r-code"><Input id="r-code" value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Tên quy tắc" htmlFor="r-name"><Input id="r-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Nhóm" htmlFor="r-group"><Input id="r-group" value={f.group} onChange={(e) => set('group', e.target.value)} /></Field>
        <Field label="Loại quy tắc" htmlFor="r-kind"><Select id="r-kind" value={f.kind} options={options(RULE_KIND)} onChange={(v) => set('kind', v)} /></Field>
        <Field label="Ưu tiên (nhỏ thắng)" htmlFor="r-prio"><Input id="r-prio" inputMode="numeric" value={f.priority} onChange={(e) => set('priority', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Nhóm loại trừ" htmlFor="r-excl"><Input id="r-excl" value={f.exclusionGroup} onChange={(e) => set('exclusionGroup', e.target.value)} /></Field>
      </div>
      <div>
        <h4 className="mb-1 text-sm font-semibold text-navy">Điều kiện (nối bằng «và»)</h4>
        {conds.map((c, i) => (
          <div key={i} className="mb-2 grid grid-cols-[10rem_9rem_1fr_auto] gap-2">
            <Select value={c.field} options={options(FIELD)} onChange={(v) => setCond(i, 'field', v)} />
            <Select value={c.op} options={options(OP)} onChange={(v) => setCond(i, 'op', v)} />
            <Input value={c.value} onChange={(e) => setCond(i, 'value', e.target.value)} placeholder={c.op === 'in' || c.op === 'not_in' ? 'IfcColumn, IfcBeam' : 'Giá trị'} aria-label="Giá trị điều kiện" />
            <Button size="sm" onClick={() => setConds((cs) => cs.filter((_, j) => j !== i))} aria-label="Bỏ điều kiện"><X /></Button>
          </div>
        ))}
        {conds.length < 10 && <Button size="sm" onClick={() => setConds((cs) => [...cs, { field: 'cls', op: 'in', value: '' }])}><Plus />Thêm điều kiện</Button>}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {f.kind === 'DO' && <Field label="Đại lượng" htmlFor="r-measure"><Select id="r-measure" value={f.measure} options={options(MEASURE)} onChange={(v) => set('measure', v)} /></Field>}
        {f.kind === 'SUY' && <Field label="Quy tắc nguồn" htmlFor="r-from"><Input id="r-from" value={f.fromRules} onChange={(e) => set('fromRules', e.target.value)} placeholder="KC-01, KC-02" /></Field>}
        {f.kind === 'NHAP' && <Field label="Mã đầu vào" htmlFor="r-input"><Input id="r-input" value={f.inputKey} onChange={(e) => set('inputKey', e.target.value)} /></Field>}
        <Field label="Hệ số" htmlFor="r-factor"><Input id="r-factor" inputMode="decimal" value={f.factor} onChange={(e) => set('factor', e.target.value)} /></Field>
        <div className="self-end pb-2"><Checkbox checked={f.splitByStorey} onChange={(v) => set('splitByStorey', v)}>Tách theo tầng</Checkbox></div>
      </div>
      <div>
        <h4 className="mb-1 text-sm font-semibold text-navy">Công tác đích</h4>
        {targets.map((t, i) => (
          <div key={i} className="mb-2 grid grid-cols-[8rem_1fr_5rem_9rem_5rem_auto] gap-2">
            <Input value={t.workCode} onChange={(e) => setTarget(i, 'workCode', e.target.value)} placeholder="Mã hiệu" aria-label="Mã hiệu định mức" />
            <Input value={t.workName} onChange={(e) => setTarget(i, 'workName', e.target.value)} placeholder="Tên công tác" aria-label="Tên công tác" />
            <Input value={t.unit} onChange={(e) => setTarget(i, 'unit', e.target.value)} placeholder="Đơn vị" aria-label="Đơn vị" />
            <Input value={t.section} onChange={(e) => setTarget(i, 'section', e.target.value)} placeholder="Hạng mục" aria-label="Hạng mục" />
            <Input value={String(t.share)} inputMode="decimal" onChange={(e) => setTarget(i, 'share', e.target.value)} aria-label="Tỉ trọng" />
            <Button size="sm" onClick={() => setTargets((ts) => ts.filter((_, j) => j !== i))} aria-label="Bỏ công tác"><X /></Button>
          </div>
        ))}
        {targets.length < 10 && <Button size="sm" onClick={() => setTargets((ts) => [...ts, { lineKey: '', section: '', workCode: '', workName: '', unit: '', share: 0 }])}><Plus />Thêm công tác</Button>}
      </div>
      <Field label="Căn cứ" htmlFor="r-basis"><Input id="r-basis" value={f.basis} onChange={(e) => set('basis', e.target.value)} /></Field>
    </RecordSheet>
  );
}

interface Trial { lines: { key: string; code: string | null; name: string; unit: string; quantity: number; elements: number }[]; rules: { code: string; kind: string; elements: number; skipped: number; quantity: number }[]; counts: Record<string, number>; coveragePct: number | null; warnings: string[] }
/** C8 «Thử trên mô hình»: the set run over a finished read; match counts and quantities, nothing is written. */
function TryOnModel({ setId }: { setId: string }) {
  const project = useProject().code;
  const { data: models } = useData<{ items: { name: string; reads: { id: string; code: string; status: string }[] }[] }>(project ? `/api/projects/${project}/bim-models` : null);
  const [read, setRead] = useState('');
  const { data: t, loading } = useData<Trial>(read ? `/api/bim-reads/${read}/work-quantities?ruleSet=${setId}` : null);
  const reads = (models?.items ?? []).flatMap((m) => m.reads.filter((r) => r.status === 'DONE').map((r) => ({ value: r.id, label: `${m.name} · ${r.code}` })));
  const cols: Column<Trial['rules'][number]>[] = [
    { id: 'code', header: 'Quy tắc', kind: 'code', value: (r) => r.code },
    { id: 'n', header: 'Cấu kiện khớp', kind: 'number', value: (r) => r.elements },
    { id: 's', header: 'Khớp nhưng không có số', kind: 'number', value: (r) => r.skipped || null },
    { id: 'q', header: 'Khối lượng', kind: 'number', value: (r) => quantity(r.quantity) },
  ];
  return (
    <SheetContent title="Thử trên mô hình" description="Đếm cấu kiện khớp và khối lượng của từng quy tắc; không ghi gì." size="xl">
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Select value={read} onChange={setRead} placeholder={project && !reads.length ? 'Dự án chưa có lần bóc xong' : 'Chọn lần bóc'} options={reads} />
      </div>
      {loading && read ? <Skeleton className="h-48" /> : t && (
        <>
          <p className="mb-3 text-sm text-text-2">{t.lines.length} công tác · độ phủ {t.coveragePct == null ? '—' : `${quantity(t.coveragePct)}%`} · {t.counts.MATCHED ?? 0} đã ghép, {t.counts.WAITING ?? 0} chưa có quy tắc, {t.counts.CONFLICT ?? 0} xung đột</p>
          {t.warnings.slice(0, 5).map((w) => <p key={w} className="text-sm text-warning">{w}</p>)}
          <DataTable columns={cols} rows={t.rules} rowKey={(r) => r.code} paging="local" emptyText="Bộ chưa có quy tắc" />
        </>
      )}
    </SheetContent>
  );
}
