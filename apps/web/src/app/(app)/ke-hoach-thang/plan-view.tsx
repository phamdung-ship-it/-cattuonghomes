'use client';

import { api, Badge, Button, cn, DataTable, useData, Dialog, DialogContent, Field, Input, RowAction, Select, Sheet, Textarea, toast, type Column } from '@home/ui';
import { Bot, Check, ChevronDown, CircleAlert, ClipboardCheck, Flag, MessageSquare, Pencil, Play, Plus, Send, Target, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { daysIn, ITEM_STATE, PLAN_STATE, quarterMonths, vnMonth, weekRange, type Plan } from '@/lib/workplan';
import { ItemDialog, type ItemDraft } from './item-dialog';
import { ItemSheet } from './item-sheet';

type Row = Plan['items'][number];

/**
 * Phụ lục L 5.1 the way HTQT showed a plan: the plan lines first, in week order, with the goals, AI use, risks and the
 * month-end review kept beside them.
 */
export function PlanView({ plan, reload, openItem }: { plan: Plan; reload: () => void; openItem?: string | null }) {
  const [open, setOpen] = useState<string | null>(openItem ?? null);
  const [editing, setEditing] = useState<ItemDraft | 'new' | null>(null);
  const [goalsOpen, setGoalsOpen] = useState<'goals' | 'extras' | false>(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOpen(openItem ?? null), [openItem]);

  const live = plan.items.filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED');
  const goals = plan.goals.map((g) => g.text);
  const rows = plan.items.filter((i) => i.state !== 'MOVED').sort((a, b) => a.week - b.week || a.dueOn.localeCompare(b.dueOn));
  // Phụ lục L 5.1: the month's lines come from the department's year plan; offer what it has for this month and is not in yet.
  const { data: dept } = useData<{ value: string; label: string; quarter: number | null }[]>(plan.can.add ? `/api/work-plans/dept-actions?month=${plan.month}${plan.role === 'head' ? `&userId=${plan.ownerId}` : ''}` : null);
  const pending = (dept ?? []).filter((a) => !live.some((i) => i.actionId === a.value));
  // Open while the month is still empty; once lines exist the list folds to one row.
  const [fromDept, setFromDept] = useState<boolean | null>(null);
  const showDept = fromDept ?? live.length === 0;

  async function run(path: string, payload: object, ok: string) {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: payload });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<Row>[] = [
    { id: 'week', header: 'Tuần', cell: (i) => <span className="whitespace-nowrap" title={weekRange(plan.month, i.week)}>Tuần {i.week}</span> },
    {
      id: 'title', header: 'Nội dung', cell: (i) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{i.title}</span>
          <Badge tone="neutral">{i.source}</Badge>
          {i.assignedBy !== plan.owner && <span className="text-xs text-muted">{i.assignedBy} giao</span>}
          {i.carried && <Badge tone="neutral">Từ tháng trước</Badge>}
          {i.comments > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-muted"><MessageSquare className="size-3.5" />{i.comments}</span>}
        </span>
      ),
    },
    { id: 'result', header: 'Kết quả cần có', value: (i) => i.result },
    { id: 'due', header: 'Hạn', kind: 'date', cell: (i) => <span className={cn(i.overdue && 'text-danger')}>{vnDate(i.dueOn)}</span> },
    { id: 'with', header: 'Phối hợp', value: (i) => i.collaborators.join(', ') },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (i) => <span className="flex flex-wrap gap-1"><Badge tone={ITEM_STATE[i.state].tone}>{ITEM_STATE[i.state].label}</Badge>{i.overdue && <Badge tone="danger">Quá hạn</Badge>}</span> },
    {
      id: 'act', header: '', kind: 'actions', cell: (i) => (
        <>
          {i.can.start && <RowAction label="Bắt đầu" icon={<Play />} onClick={() => run(`/api/work-plans/items/${i.id}/state`, { state: 'DOING' }, 'Đã chuyển sang Đang làm')} />}
          {i.can.report && <RowAction label="Báo xong" icon={<Check />} onClick={() => setOpen(i.id)} />}
          {i.can.accept && <RowAction label="Nghiệm thu" icon={<ClipboardCheck />} onClick={() => run(`/api/work-plans/items/${i.id}/state`, { state: 'DONE' }, 'Đã nghiệm thu')} />}
        </>
      ),
    },
  ];

  const s = PLAN_STATE[plan.state];
  const count = (st: string) => live.filter((i) => i.state === st).length;
  const missing = [!plan.goals.length && 'ít nhất 1 mục tiêu', !live.length && 'ít nhất 1 việc'].filter(Boolean).join(' và ');
  const extras = plan.aiUses.length > 0 || plan.risks.length > 0 || plan.can.edit;
  // Phụ lục L 5.1 asks for the self-assessment at month end, so it only shows once it is open or has been given.
  const review = plan.can.review || plan.can.confirm || plan.selfScore !== null || plan.score !== null;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={s.tone}>{s.label}</Badge>
        {plan.head && plan.state !== 'CLOSED' && <span className="text-sm text-muted">Người duyệt: {plan.head}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {plan.can.approve && plan.requestId && (
            <>
              <Button disabled={busy} onClick={() => run(`/api/approvals/${plan.requestId}/reject`, { note: 'Cần sửa kế hoạch' }, 'Đã trả lại kế hoạch')}><X />Trả lại</Button>
              <Button variant="primary" disabled={busy} onClick={() => run(`/api/approvals/${plan.requestId}/approve`, {}, 'Đã duyệt kế hoạch')}><Check />Duyệt kế hoạch</Button>
            </>
          )}
          {plan.can.submit && missing && <span className="text-sm text-muted">Cần {missing} để gửi duyệt</span>}
          {plan.can.submit && <Button variant="primary" disabled={busy || !!missing} onClick={() => run(`/api/work-plans/${plan.id}/submit`, {}, plan.head ? 'Đã gửi trưởng bộ phận duyệt' : 'Kế hoạch đã có hiệu lực')}><Send />Gửi duyệt</Button>}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <Step n={1} title="Mục tiêu tháng" meta={plan.can.goals ? `${plan.goals.length}/5 · chọn từ ${plan.kpis.length || !plan.objectives.length ? 'KPI' : 'mục tiêu phòng'} của bạn` : `${plan.goals.length} mục tiêu`} action={plan.can.goals ? <Button size="sm" onClick={() => setGoalsOpen('goals')}><Target />{plan.goals.length ? 'Sửa mục tiêu' : 'Chọn mục tiêu'}</Button> : undefined}>
          {plan.goals.length ? (
            <ol className="divide-y divide-border">
              {plan.goals.map((g, i) => (
                <li key={i} className="flex items-baseline gap-3 px-4 py-2.5 text-sm">
                  <span className="w-5 shrink-0 text-muted">{i + 1}.</span>
                  <span className="flex-1">{g.text}</span>
                  {(g.kpiId || g.objectiveId) && <span className="text-xs text-muted">{g.kpiId ? `KPI: ${plan.kpis.find((k) => k.value === g.kpiId)?.label ?? ''}` : plan.objectives.find((o) => o.value === g.objectiveId)?.label}</span>}
                </li>
              ))}
            </ol>
          ) : <p className="px-4 py-4 text-sm text-faint">Chưa có mục tiêu</p>}
        </Step>

        <Step
          n={2}
          title="Việc phải xong"
          meta={`${live.length} việc · ${count('DONE')} xong · ${count('REVIEW')} chờ nghiệm thu${live.some((i) => i.overdue) ? ` · ${live.filter((i) => i.overdue).length} quá hạn` : ''}`}
          action={plan.can.add ? <Button size="sm" onClick={() => setEditing('new')}><Plus />{plan.role === 'head' ? 'Giao thêm việc' : 'Thêm việc'}</Button> : undefined}
        >
          <div className="p-3"><DataTable columns={columns} rows={rows} paging="local" rowKey={(i) => i.id} onRowClick={(i) => setOpen(i.id)} emptyText={plan.can.add ? (pending.length ? 'Chưa có việc nào. Lấy từ kế hoạch phòng bên dưới hoặc bấm «Thêm việc».' : 'Chưa có việc nào. Bấm «Thêm việc» để bắt đầu.') : 'Chưa có việc nào'} /></div>
          {pending.length > 0 && (
            <div className="border-t border-border">
              <button type="button" onClick={() => setFromDept(!showDept)} className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-foreground/[0.03]">
                <Flag className="size-4 text-muted" />
                <span className="text-sm font-semibold text-navy">Lấy từ kế hoạch phòng</span>
                <span className="text-sm text-muted">{pending.length} việc của tháng {vnMonth(plan.month)} chưa đưa vào</span>
                <ChevronDown className={cn('ml-auto size-4 text-muted transition-transform', showDept && 'rotate-180')} />
              </button>
              {showDept && <ul className="divide-y divide-border border-t border-border">
                {pending.map((a) => (
                  <li key={a.value} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="w-32 shrink-0 text-xs text-muted">{a.quarter ? `Quý ${a.quarter} · ${quarterMonths(a.quarter)}` : 'Hằng tháng'}</span>
                    <span className="min-w-0 flex-1 text-sm">{a.label}</span>
                    <Button size="sm" onClick={() => setEditing({ title: a.label.slice(0, 300), result: '', dueOn: `${plan.month}-${daysIn(plan.month)}`, week: null, goal: null, collaboratorIds: [], actionId: a.value })}><Plus />Đưa vào</Button>
                  </li>
                ))}
              </ul>}
            </div>
          )}
        </Step>

        {extras && (
          <Step n={3} title="Việc dùng AI và rủi ro" meta="Không bắt buộc" action={plan.can.edit ? <Button size="sm" onClick={() => setGoalsOpen('extras')}><Pencil />Sửa</Button> : undefined}>
            <div className="grid gap-4 px-4 py-3 text-sm md:grid-cols-2">
              <div>
                <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted"><Bot className="size-3.5" />Việc dùng AI</h4>
                {plan.aiUses.length ? <ul className="space-y-1">{plan.aiUses.map((a, i) => <li key={i} className="flex justify-between gap-2"><span>{a.text}</span><span className="shrink-0 text-muted">{a.hours} giờ</span></li>)}</ul> : <Empty />}
              </div>
              <div>
                <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted"><CircleAlert className="size-3.5" />Rủi ro, vướng mắc</h4>
                {plan.risks.length ? <ul className="space-y-1">{plan.risks.map((r, i) => <li key={i}>{r.text}{r.help && <span className="block text-xs text-muted">Cần hỗ trợ: {r.help}</span>}</li>)}</ul> : <Empty />}
              </div>
            </div>
          </Step>
        )}

        {review && <ReviewPanel plan={plan} reload={reload} />}
      </div>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ItemSheet key={open} id={open} onChanged={reload} onClose={() => setOpen(null)} onEdit={(i) => { setOpen(null); setEditing({ id: i.id, title: i.title, result: i.result, dueOn: i.dueOn, week: i.week, goal: i.goal, collaboratorIds: i.collaboratorIds, actionId: i.actionId, projectCode: i.projectCode }); }} />}
      </Sheet>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ItemDialog month={plan.month} goals={goals} ownerId={plan.role === 'head' ? plan.ownerId : undefined} team={plan.role === 'head' && (editing === 'new' || !editing.id) ? [{ value: plan.ownerId, label: plan.owner }] : undefined} draft={editing === 'new' ? undefined : editing} onDone={() => { setEditing(null); reload(); }} key={editing === 'new' ? 'new' : editing.id ?? editing.actionId ?? 'draft'} />}
      </Dialog>
      <Dialog open={!!goalsOpen} onOpenChange={(v) => !v && setGoalsOpen(false)}>
        {goalsOpen && <DialogContent title={goalsOpen === 'goals' ? 'Mục tiêu tháng' : 'Việc dùng AI và rủi ro'} size="lg"><GoalsForm plan={plan} part={goalsOpen} reload={() => { setGoalsOpen(false); reload(); }} /></DialogContent>}
      </Dialog>
    </>
  );
}

function Step({ n, title, meta, action, children }: { n: number; title: string; meta: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3">
        <span className="grid size-6 place-items-center rounded-full bg-foreground/10 text-xs font-semibold text-foreground">{n}</span>
        <h2 className="text-base font-semibold text-navy">{title}</h2>
        <span className="text-sm text-muted">{meta}</span>
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  );
}

const NONE = 'none';
/** A goal links to a KPI or, where the Khối sets objectives instead (L17), to a department objective. */
const linkOf = (g: Plan['goals'][number]) => g.kpiId ?? g.objectiveId ?? NONE;

/** Goals tied to KPIs (fixed once approved), work done with AI and risks needing help (kept up to date all month). */
function GoalsForm({ plan, part, reload }: { plan: Plan; part: 'goals' | 'extras'; reload: () => void }) {
  const [goals, setGoals] = useState(plan.goals);
  const [ai, setAi] = useState(plan.aiUses);
  const [risks, setRisks] = useState(plan.risks);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setGoals(plan.goals); setAi(plan.aiUses); setRisks(plan.risks); }, [plan]);
  const edit = plan.can.edit;
  const links = [...plan.kpis, ...plan.objectives];
  const isObjective = (v: string) => plan.objectives.some((o) => o.value === v);
  const linked = (text: string, v: string) => ({ text, kpiId: v !== NONE && !isObjective(v) ? v : null, objectiveId: isObjective(v) ? v : null });
  const valid = goals.every((g) => g.text.trim().length >= 2) && ai.every((a) => a.text.trim().length >= 2) && risks.every((r) => r.text.trim().length >= 2);

  async function save() {
    setBusy(true);
    try {
      await api(`/api/work-plans/${plan.id}`, { method: 'PUT', body: { goals, aiUses: ai, risks } });
      toast.success('Đã lưu');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {part === 'goals' && (
      <Block title="Mục tiêu tháng" icon={<Target className="size-4" />} hint="Tối đa 5 mục tiêu đo được. Chọn KPI hoặc mục tiêu phòng rồi ghi con số của tháng">
        {goals.length === 0 && <Empty />}
        {goals.map((g, n) => (
          <div key={n} className="grid gap-2 sm:grid-cols-[1fr_18rem_auto]">
            <Input aria-label={`Mục tiêu ${n + 1}`} value={g.text} disabled={!plan.can.goals} placeholder="Ví dụ: đóng sổ tháng trước ngày 5" onChange={(e) => setGoals(goals.map((x, i) => (i === n ? { ...x, text: e.target.value } : x)))} />
            {plan.can.goals
              ? <Select id={`kpi-${n}`} value={linkOf(g)} options={[{ value: NONE, label: 'Không gắn mục tiêu' }, ...links]} onChange={(v) => setGoals(goals.map((x, i) => (i === n ? linked(x.text, v) : x)))} />
              : <span className="self-center text-sm text-muted">{links.find((k) => k.value === linkOf(g))?.label ?? 'Không gắn mục tiêu'}</span>}
            {plan.can.goals && <Remove onClick={() => setGoals(goals.filter((_, i) => i !== n))} />}
          </div>
        ))}
        {plan.can.goals && goals.length < 5 && (
          <div className="sm:w-96">
            <Select
              id="add-goal"
              value={undefined}
              placeholder={plan.kpis.length || !plan.objectives.length ? '+ Thêm mục tiêu từ KPI…' : '+ Thêm mục tiêu từ mục tiêu phòng…'}
              options={[...links.filter((k) => !goals.some((g) => linkOf(g) === k.value)), { value: NONE, label: 'Mục tiêu khác (không gắn)' }]}
              onChange={(v) => setGoals([...goals, linked(v === NONE ? '' : (links.find((k) => k.value === v)?.label ?? '').replace(/^[^·]+·\s*/, '').slice(0, 300), v)])}
            />
          </div>
        )}
      </Block>
      )}
      {part === 'extras' && (
      <>
      <Block title="Việc dùng AI" icon={<Bot className="size-4" />} hint="Nhân sự số, công cụ đã dùng và giờ công tiết kiệm ước tính" onAdd={edit ? () => setAi([...ai, { text: '', hours: 0 }]) : undefined}>
        {ai.length === 0 && <Empty />}
        {ai.map((a, n) => (
          <div key={n} className="grid grid-cols-[1fr_5rem_auto_auto] items-center gap-2">
            <Input aria-label={`Việc dùng AI ${n + 1}`} value={a.text} disabled={!edit} onChange={(e) => setAi(ai.map((x, i) => (i === n ? { ...x, text: e.target.value } : x)))} />
            <Input aria-label="Giờ tiết kiệm" type="number" min={0} max={500} value={String(a.hours)} disabled={!edit} onChange={(e) => setAi(ai.map((x, i) => (i === n ? { ...x, hours: Math.max(0, Number(e.target.value) || 0) } : x)))} />
            <span className="text-sm text-muted">giờ</span>
            {edit && <Remove onClick={() => setAi(ai.filter((_, i) => i !== n))} />}
          </div>
        ))}
      </Block>
      <Block title="Rủi ro, vướng mắc cần hỗ trợ" icon={<CircleAlert className="size-4" />} hint="Ghi cần ai hỗ trợ thì trưởng bộ phận được báo ngay" onAdd={edit ? () => setRisks([...risks, { text: '', help: '' }]) : undefined}>
        {risks.length === 0 && <Empty />}
        {risks.map((r, n) => (
          <div key={n} className="grid gap-2 sm:grid-cols-[1fr_16rem_auto]">
            <Input aria-label={`Rủi ro ${n + 1}`} value={r.text} disabled={!edit} onChange={(e) => setRisks(risks.map((x, i) => (i === n ? { ...x, text: e.target.value } : x)))} />
            <Input aria-label="Cần hỗ trợ" value={r.help} disabled={!edit} placeholder="Cần ai hỗ trợ gì" onChange={(e) => setRisks(risks.map((x, i) => (i === n ? { ...x, help: e.target.value } : x)))} />
            {edit && <Remove onClick={() => setRisks(risks.filter((_, i) => i !== n))} />}
          </div>
        ))}
      </Block>
      </>
      )}
      {edit && <div className="flex justify-end"><Button variant="primary" disabled={busy || !valid} onClick={save}>Lưu</Button></div>}
    </div>
  );
}

function Block({ title, icon, hint, onAdd, children }: { title: string; icon: React.ReactNode; hint: string; onAdd?: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-navy">{icon}</span>
        <div>
          <h3 className="text-sm font-semibold text-navy">{title}</h3>
          <p className="text-xs text-muted">{hint}</p>
        </div>
        {onAdd && <Button size="sm" className="ml-auto" onClick={onAdd}><Plus />Thêm</Button>}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

const Empty = () => <p className="text-sm text-faint">Chưa có</p>;
const Remove = ({ onClick }: { onClick: () => void }) => <Button size="sm" aria-label="Bỏ dòng" onClick={onClick}><Trash2 /></Button>;

/** Self-assessment from the 25th, then the head's confirmed score, which the monthly KPI reads. */
function ReviewPanel({ plan, reload }: { plan: Plan; reload: () => void }) {
  const [score, setScore] = useState(String(plan.score ?? plan.selfScore ?? plan.onTime ?? ''));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const live = plan.items.filter((i) => i.state !== 'MOVED' && i.state !== 'CANCELLED');
  const n = Number(score);
  const valid = score !== '' && Number.isInteger(n) && n >= 0 && n <= 100;

  async function send(path: string, ok: string) {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: { score: n, note } });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const facts: [string, string][] = [
    ['Việc đã xong', `${live.filter((i) => i.state === 'DONE').length}/${live.length}`],
    ['Xong đúng hạn', plan.onTime === null ? '—' : `${plan.onTime.toLocaleString('vi-VN')}%`],
    ['Chuyển sang tháng sau', String(plan.items.filter((i) => i.state === 'MOVED').length)],
    ...(plan.selfScore !== null ? [['Tự đánh giá', `${plan.selfScore} điểm${plan.selfNote ? `: ${plan.selfNote}` : ''}`] as [string, string]] : []),
    ...(plan.score !== null ? [['Trưởng bộ phận xác nhận', `${plan.score} điểm${plan.confirmedBy ? ` (${plan.confirmedBy})` : ''}${plan.headNote ? `: ${plan.headNote}` : ''}`] as [string, string]] : []),
  ];
  const form = plan.can.review || plan.can.confirm;
  return (
    <section className="rounded-lg border border-border bg-card p-3 text-sm">
      <h3 className="mb-2 font-semibold text-navy">Đánh giá cuối tháng</h3>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}
      </dl>
      {form ? (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Field label={plan.can.confirm ? 'Điểm xác nhận (0–100)' : 'Tự chấm (0–100)'} htmlFor="score"><Input id="score" type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} className="w-32" /></Field>
          <Field label="Nhận xét" htmlFor="rnote"><Textarea id="rnote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={plan.can.confirm ? 'Điểm mạnh, điều cần cải thiện tháng sau' : 'Đã đạt gì, chưa đạt gì và vì sao'} /></Field>
          <div className="flex justify-end">
            {plan.can.confirm
              ? <Button variant="primary" disabled={busy || !valid} onClick={() => send(`/api/work-plans/${plan.id}/confirm`, 'Đã xác nhận đánh giá tháng')}><Check />Xác nhận</Button>
              : <Button variant="primary" disabled={busy || !valid} onClick={() => send(`/api/work-plans/${plan.id}/review`, plan.head ? 'Đã gửi trưởng bộ phận xác nhận' : 'Đã chốt đánh giá tháng')}><Send />Gửi tự đánh giá</Button>}
          </div>
        </div>
      ) : plan.state === 'APPROVED' && plan.role === 'owner' && (
        <p className="border-t border-border pt-3 text-sm text-muted">Tự đánh giá mở từ ngày 25/{vnMonth(plan.month)}.</p>
      )}
    </section>
  );
}
