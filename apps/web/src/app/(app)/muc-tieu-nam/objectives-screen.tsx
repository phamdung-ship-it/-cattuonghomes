'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, Select, Skeleton, Textarea, toast, useData } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { Bot, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PERSPECTIVE, PERSPECTIVES, type Objective, type Perspective } from '@/lib/ops';
import { fiscalYearOf } from '@/lib/workplan';

interface View {
  year: number; objectives: Objective[]; departments: { code: string; name: string }[];
  canEditCompany: boolean; canEditDepartments: string[]; aiReady: boolean;
}
type Draft = { parentId: string; title: string };
const ALL = 'all';
const yearLabel = (y: number) => `${y}–${y + 1}`;
/** Fiscal year y runs April y to March y+1. */
const FISCAL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const monthOptions = (y: number) => FISCAL_MONTHS.map((m) => ({ value: String(m), label: `Tháng ${m}/${m >= 4 ? y : y + 1}` }));
const monthsLabel = (months: number[]) => (months.length ? `T${[...months].sort((a, b) => FISCAL_MONTHS.indexOf(a) - FISCAL_MONTHS.indexOf(b)).join(', T')}` : 'Cả năm');

/**
 * L17: the Khối sets year objectives on the four BSC fronts instead of a KPI set; each department takes key results
 * under them (drafted by AI from its duties), and the monthly plans pick their goals from those.
 */
export function ObjectivesScreen() {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const [year, setYear] = useState(fiscalYearOf(today));
  const { data: v, reload } = useData<View>(`/api/ops/objectives/${year}`);
  const [dept, setDept] = useState<string>(ALL);
  const [editing, setEditing] = useState<{ perspective: Perspective; objective?: Objective } | null>(null);
  const [adding, setAdding] = useState<Draft[] | null>(null);
  const [asking, setAsking] = useState(false);
  const deptName = new Map(v?.departments.map((d) => [d.code, d.name]));
  const mayEditDept = (code: string | null) => !!code && !!v?.canEditDepartments.includes(code);
  const company = v?.objectives.filter((o) => !o.departmentCode) ?? [];

  const remove = async (o: Objective) => {
    if (!(await confirm(o.departmentCode ? 'Xoá kết quả then chốt này?' : 'Xoá mục tiêu này? Kết quả then chốt các phòng đã nhận theo nó cũng bị xoá.', { danger: true }))) return;
    await api(`/api/ops/objectives/${o.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message));
  };
  const suggest = async () => {
    setAsking(true);
    try {
      const { items } = await api<{ items: Draft[] }>(`/api/ops/objectives/${year}/${dept}/ai`, { method: 'POST' });
      if (!items.length) toast.info('AI chưa thấy kết quả then chốt phù hợp cho phòng này');
      else setAdding(items);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAsking(false);
    }
  };

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {v && <div className="w-56"><Select id="dept" value={dept} options={[{ value: ALL, label: 'Tất cả phòng' }, ...v.departments.map((d) => ({ value: d.code, label: d.name }))]} onChange={setDept} /></div>}
      {v && mayEditDept(dept) && company.length > 0 && (
        <>
          <AiButton ready={v.aiReady} size="sm" loading={asking} onClick={suggest}><Bot />AI gợi ý kết quả then chốt</AiButton>
          <Button size="sm" onClick={() => setAdding([{ parentId: company[0]!.id, title: '' }])}><Plus />Thêm kết quả then chốt</Button>
        </>
      )}
      <div className="flex items-center gap-1">
        <Button size="sm" aria-label="Năm trước" onClick={() => setYear(year - 1)}><ChevronLeft /></Button>
        <span className="min-w-24 text-center font-semibold text-navy">{yearLabel(year)}</span>
        <Button size="sm" aria-label="Năm sau" onClick={() => setYear(year + 1)}><ChevronRight /></Button>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader title={`Mục tiêu năm ${yearLabel(year)}`} actions={actions} />
      {!v ? <Skeleton className="h-96" /> : (
        <div className="grid gap-5 xl:grid-cols-2">
          {PERSPECTIVES.map((p) => {
            const mine = company.filter((o) => o.perspective === p);
            return (
              <Card key={p}>
                <CardHeader title={PERSPECTIVE[p]} actions={v.canEditCompany && <Button size="sm" onClick={() => setEditing({ perspective: p })}><Plus />Thêm mục tiêu</Button>} />
                <CardContent>
                  {mine.length === 0 ? <p className="text-sm text-faint">Chưa có mục tiêu</p> : (
                    <ul className="flex flex-col gap-4">
                      {mine.map((o) => {
                        const krs = v.objectives.filter((k) => k.parentId === o.id && (dept === ALL || k.departmentCode === dept));
                        return (
                          <li key={o.id}>
                            <div className="flex items-start gap-2">
                              <p className="flex-1 pt-1.5 font-medium text-foreground">{o.title}</p>
                              <Badge tone="neutral" className="mt-1.5 shrink-0">{monthsLabel(o.months)}</Badge>
                              {v.canEditCompany && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing({ perspective: p, objective: o })} />}
                              {v.canEditCompany && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(o)} />}
                            </div>
                            {krs.length === 0 ? <p className="text-xs text-faint">{dept === ALL ? 'Chưa phòng nào nhận' : 'Phòng chưa nhận mục tiêu này'}</p> : (
                              <ul className="mt-1 flex flex-col border-l border-border pl-3">
                                {krs.map((k) => (
                                  <li key={k.id} className="flex items-center gap-2 text-sm">
                                    <span className="flex-1 text-muted"><span className="text-foreground">{deptName.get(k.departmentCode!) ?? k.departmentCode}</span> · {k.title} · <span className="text-faint">{monthsLabel(k.months)}</span></span>
                                    {mayEditDept(k.departmentCode) && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing({ perspective: p, objective: k })} />}
                                    {mayEditDept(k.departmentCode) && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(k)} />}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && v && <ObjectiveDialog year={year} perspective={editing.perspective} objective={editing.objective} departments={v.departments} receivers={editing.objective ? v.objectives.filter((k) => k.parentId === editing.objective!.id).map((k) => k.departmentCode!) : []} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!adding} onOpenChange={(o) => !o && setAdding(null)}>
        {adding && v && <AcceptDialog year={year} dept={dept} deptName={deptName.get(dept) ?? dept} company={company} drafts={adding} onDone={() => { setAdding(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function ObjectiveDialog({ year, perspective, objective, departments, receivers, onDone }: {
  year: number; perspective: Perspective; objective?: Objective; departments: View['departments']; receivers: string[]; onDone: () => void;
}) {
  const [title, setTitle] = useState(objective?.title ?? '');
  const [front, setFront] = useState<Perspective>(objective?.perspective ?? perspective);
  const [months, setMonths] = useState((objective?.months ?? []).map(String));
  const [depts, setDepts] = useState(Array.from(new Set(receivers)));
  const [saving, setSaving] = useState(false);
  const kr = !!objective?.departmentCode;
  const save = async () => {
    const dropped = receivers.filter((d) => !depts.includes(d));
    if (dropped.length && !(await confirm(`Bỏ ${dropped.length} phòng khỏi mục tiêu này? Kết quả then chốt các phòng đó đã nhận theo mục tiêu sẽ bị xoá.`, { danger: true }))) return;
    const body = { title: title.trim(), perspective: front, months: months.map(Number), ...(kr ? {} : { departments: depts }) };
    setSaving(true);
    try {
      await (objective ? api(`/api/ops/objectives/${objective.id}`, { method: 'PUT', body }) : api('/api/ops/objectives', { method: 'POST', body: { ...body, year } }));
      toast.success('Đã lưu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogContent title={kr ? 'Sửa kết quả then chốt' : objective ? 'Sửa mục tiêu năm' : 'Thêm mục tiêu năm'} footer={<Button variant="primary" disabled={title.trim().length < 2 || saving} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu'}</Button>}>
      <div className="flex flex-col gap-3">
        {!kr && <Field label="Mặt trận BSC" htmlFor="front"><Select id="front" value={front} options={PERSPECTIVES.map((p) => ({ value: p, label: PERSPECTIVE[p] }))} onChange={(x) => setFront(x as Perspective)} /></Field>}
        <Field label={kr ? 'Kết quả then chốt' : 'Mục tiêu'} htmlFor="title"><Textarea id="title" rows={3} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kr ? 'Ví dụ: Thu hồi công nợ quá hạn dưới 30 ngày' : 'Ví dụ: Dòng tiền dự án luôn dương'} /></Field>
        {!kr && <Field label="Phòng nhận" htmlFor="depts"><MultiSelect id="depts" value={depts} options={departments.map((d) => ({ value: d.code, label: d.name }))} onChange={setDepts} placeholder="Chọn phòng nhận mục tiêu" /></Field>}
        <Field label="Tháng thực hiện" htmlFor="months"><MultiSelect id="months" value={months} options={monthOptions(year)} onChange={setMonths} placeholder="Cả năm" /></Field>
      </div>
    </DialogContent>
  );
}

/** The head keeps, edits or drops each key result (AI-drafted or typed) before it becomes a department objective. */
function AcceptDialog({ year, dept, deptName, company, drafts, onDone }: { year: number; dept: string; deptName: string; company: Objective[]; drafts: Draft[]; onDone: () => void }) {
  const [rows, setRows] = useState(drafts);
  const [busy, setBusy] = useState(false);
  const options = company.map((o) => ({ value: o.id, label: `${PERSPECTIVE[o.perspective]} · ${o.title}` }));
  const set = (n: number, patch: Partial<Draft>) => setRows(rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  async function save() {
    setBusy(true);
    try {
      await api(`/api/ops/objectives/${year}/${dept}/accept`, { method: 'POST', body: { items: rows.map((r) => ({ parentId: r.parentId, title: r.title.trim() })) } });
      toast.success(`Đã lưu ${rows.length} mục tiêu cho ${deptName}`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Kết quả then chốt · ${deptName}`} size="lg" footer={<Button variant="primary" disabled={busy || !rows.length || rows.some((r) => r.title.trim().length < 2)} onClick={save}>Lưu thành mục tiêu phòng</Button>}>
      <div className="flex flex-col gap-3">
        {rows.map((r, n) => (
          <div key={n} className="grid gap-2 sm:grid-cols-[16rem_1fr_auto]">
            <Select id={`parent-${n}`} value={r.parentId} options={options} onChange={(x) => set(n, { parentId: x })} />
            <Input aria-label={`Kết quả then chốt ${n + 1}`} value={r.title} onChange={(e) => set(n, { title: e.target.value })} placeholder="Kết quả then chốt của phòng" />
            <RowAction label="Bỏ" icon={<Trash2 />} danger onClick={() => setRows(rows.filter((_, i) => i !== n))} />
          </div>
        ))}
        <div><Button size="sm" onClick={() => setRows([...rows, { parentId: company[0]!.id, title: '' }])}><Plus />Thêm dòng</Button></div>
      </div>
    </DialogContent>
  );
}
