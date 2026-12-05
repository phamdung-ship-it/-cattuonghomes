'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, confirm, SearchSelect, useData } from '@home/ui';
import { AlarmClock, CheckCircle2, ClipboardCheck, Flag, Gavel, Pencil, Plus, Scale, Send, Sparkles, Trash2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProjectOptions } from '@/lib/catalog';
import { Line, run, STAGE_TONE, todayVn } from '@/lib/legal-office';
import { customerOptions, dong, money } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Row {
  id: string; code: string; title: string; kind: string; kindLabel: string; side: string; counterparty: string; value: string | null; projectCode: string | null; receivedOn: string; assessDue: string; planDue: string;
  contractId: string | null; saleContractId: string | null; stage: string; stageLabel: string; material: boolean; plan: string | null; planLabel: string | null; closedOn: string | null; lessonsDue: string | null; late: boolean; cost: string; nextDeadline: { title: string; dueOn: string } | null;
}
export type Step = 'assess' | 'plan' | 'close' | 'lessons' | 'edit';
export interface ListData { canEdit: boolean; kinds: Record<string, string>; plans: Record<string, string>; items: Row[] }
interface Detail extends Omit<Row, 'cost' | 'nextDeadline'> {
  parties: string; summary: string; assessment: string; planNote: string; budget: string | null; lawyer: string; outcome: string; outcomeAmount: string | null; lessons: string; lessonsAt: string | null; aiSummary: string | null; ai: boolean;
  contract: { id: string; number: string | null; name: string } | null; saleContract: { id: string; code: string } | null; customer: { id: string; code: string; name: string } | null;
  steps: { label: string; status: string; decidedAt: string | null }[]; journal: { at: string; by: string; text: string }[];
  costs: { id: string; on: string; payee: string; amount: string; note: string }[]; deadlines: { id: string; title: string; dueOn: string; doneAt: string | null; late: boolean }[]; canEdit: boolean;
}

/** QT-PC-02 steps kept from Home's dispute flow: assessment, plan for approval, close, lessons, costs and files. */
export function CaseSheet({ id, meta, step, onChanged }: { id: string; meta: ListData; step: Step | null; onChanged: () => void }) {
  const { data: c, reload } = useData<Detail>(`/api/legal/cases/${id}`);
  const [tab, setTab] = useState<'main' | 'money' | 'files'>('main');
  const [form, setForm] = useState<Step | null>(step);
  const [busy, setBusy] = useState(false);
  const done = () => { setForm(null); reload(); onChanged(); };
  if (!c) return <SheetContent title="Vụ việc"><Skeleton className="h-64" /></SheetContent>;
  const ai = async () => { setBusy(true); await run(() => api(`/api/legal/cases/${id}/ai-summary`, { method: 'POST' }), 'Đã có bản tóm tắt'); setBusy(false); reload(); };
  const e = c.canEdit;
  return (
    <SheetContent title={`${c.code} · ${c.title}`} description={c.stageLabel} size="xl"
      footer={e ? (
        <div className="flex flex-wrap gap-2">
          {['RECEIVED', 'ASSESSED'].includes(c.stage) && <Button variant={c.stage === 'RECEIVED' ? 'primary' : 'secondary'} onClick={() => setForm('assess')}>Đánh giá ban đầu</Button>}
          {['ASSESSED', 'EXECUTING'].includes(c.stage) && <Button variant={c.stage === 'ASSESSED' ? 'primary' : 'secondary'} onClick={() => setForm('plan')}>{c.plan ? 'Trình lại phương án' : 'Trình phương án'}</Button>}
          {['ASSESSED', 'EXECUTING'].includes(c.stage) && <Button onClick={() => setForm('close')}>Kết thúc vụ việc</Button>}
          {c.stage === 'CLOSED' && !c.lessonsAt && <Button variant="primary" onClick={() => setForm('lessons')}>Ghi bài học</Button>}
          {c.stage !== 'CLOSED' && <Button onClick={() => setForm('edit')}>Sửa thông tin</Button>}
        </div>
      ) : undefined}>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'main', label: 'Quy trình xử lý' }, { value: 'money', label: 'Chi phí' }, { value: 'files', label: 'Tài liệu' }]} />
      {tab === 'main' && (
        <div className="flex flex-col gap-4">
          <div>
            <Line label="Bên liên quan">{c.kindLabel} · {c.counterparty} ({c.side === 'CLAIMANT' ? 'Khối là bên yêu cầu' : 'Khối là bên bị yêu cầu'})</Line>
            {c.parties && <Line label="Các bên khác">{c.parties}</Line>}
            {c.value && <Line label="Giá trị tranh chấp">{dong(c.value)}</Line>}
            <Line label="Ngày tiếp nhận">{vnDate(c.receivedOn)}</Line>
            {c.stage === 'RECEIVED' && <Line label="Hạn đánh giá ban đầu"><span className={c.late ? 'text-danger' : ''}>{vnDate(c.assessDue)}</span></Line>}
            {c.stage === 'ASSESSED' && <Line label="Hạn trình phương án"><span className={c.late ? 'text-danger' : ''}>{vnDate(c.planDue)}</span></Line>}
            {c.material && <Line label="Mức độ">Vụ việc trọng yếu</Line>}
            {c.contract && <Line label="Hợp đồng"><Link className="text-link" href={`/so-hop-dong?contract=${c.contract.id}`}>{c.contract.number ?? c.contract.name}</Link></Line>}
            {c.saleContract && <Line label="Hợp đồng mua bán"><Link className="text-link" href={`/hop-dong-ban/${c.saleContract.id}`}>{c.saleContract.code}</Link></Line>}
            {c.customer && <Line label="Khách hàng"><Link className="text-link" href={`/khach-hang/${c.customer.id}`}>{c.customer.name}</Link></Line>}
          </div>
          {c.summary && <Card><CardHeader title="Nội dung" /><CardContent><p className="whitespace-pre-wrap text-sm">{c.summary}</p></CardContent></Card>}
          {(c.ai || c.aiSummary) && (
            <Card>
              <CardHeader title="Tóm tắt hồ sơ (AI)" actions={e && c.ai ? <Button size="sm" disabled={busy} onClick={ai}><Sparkles />{c.aiSummary ? 'Tóm tắt lại' : 'Tóm tắt'}</Button> : undefined} />
              <CardContent>{c.aiSummary ? <p className="whitespace-pre-wrap text-sm">{c.aiSummary}</p> : <p className="text-sm text-muted">Chưa có</p>}</CardContent>
            </Card>
          )}
          {c.assessment && <Card><CardHeader title="Đánh giá ban đầu" /><CardContent><p className="whitespace-pre-wrap text-sm">{c.assessment}</p></CardContent></Card>}
          {c.plan && (
            <Card>
              <CardHeader title={`Phương án: ${c.planLabel}`} />
              <CardContent>
                {c.budget && <Line label="Dự trù chi phí">{dong(c.budget)}</Line>}
                {c.lawyer && <Line label="Luật sư ngoài">{c.lawyer}</Line>}
                <p className="mt-2 whitespace-pre-wrap text-sm">{c.planNote}</p>
              </CardContent>
            </Card>
          )}
          {c.steps.length > 0 && <Card><CardHeader title="Phê duyệt" /><CardContent>{c.steps.map((s, i) => <Line key={i} label={s.label}>{s.status === 'APPROVED' ? 'Đã duyệt' : s.status === 'REJECTED' ? 'Từ chối' : s.status === 'PENDING' ? 'Đang chờ' : 'Chưa đến'}</Line>)}</CardContent></Card>}
          {c.outcome && (
            <Card>
              <CardHeader title="Kết quả" />
              <CardContent>
                {c.closedOn && <Line label="Ngày kết thúc">{vnDate(c.closedOn)}</Line>}
                {c.outcomeAmount && <Line label={Number(c.outcomeAmount) < 0 ? 'Khối phải trả' : 'Khối thu về'}>{dong(Math.abs(Number(c.outcomeAmount)))}</Line>}
                <p className="mt-2 whitespace-pre-wrap text-sm">{c.outcome}</p>
              </CardContent>
            </Card>
          )}
          {c.stage === 'CLOSED' && (c.lessons ? <Card><CardHeader title="Bài học kinh nghiệm" /><CardContent><p className="whitespace-pre-wrap text-sm">{c.lessons}</p></CardContent></Card> : c.lessonsDue && <Line label="Hạn ghi bài học"><span className={c.late ? 'text-danger' : ''}>{vnDate(c.lessonsDue)}</span></Line>)}
        </div>
      )}
      {tab === 'money' && <Money c={c} onChanged={() => { reload(); onChanged(); }} />}
      {tab === 'files' && <Attachments ownerType="legalcase" ownerId={c.id} canEdit={e} />}
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form === 'assess' && <TextAction title="Đánh giá ban đầu" label="Căn cứ, rủi ro, giá trị" initial={c.assessment} material={c.material} url={`/api/legal/cases/${id}/assess`} field="assessment" onDone={done} />}
        {form === 'plan' && <PlanForm c={c} plans={meta.plans} onDone={done} />}
        {form === 'close' && <CloseForm c={c} onDone={done} />}
        {form === 'lessons' && <TextAction title="Bài học kinh nghiệm" label="Cần sửa mẫu hợp đồng, quy trình nào" initial="" url={`/api/legal/cases/${id}/lessons`} field="lessons" onDone={done} />}
        {form === 'edit' && <CaseForm meta={meta} c={c} onDone={() => done()} />}
      </Dialog>
    </SheetContent>
  );
}

function Money({ c, onChanged }: { c: Detail; onChanged: () => void }) {
  const [cost, setCost] = useState<{ on: string; payee: string; amount: number | null }>({ on: todayVn(), payee: '', amount: null });
  const total = c.costs.reduce((a, x) => a + Number(x.amount), 0);
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader title="Chi phí pháp lý" description={total ? `Tổng ${dong(total)}${c.budget ? ` / dự trù ${dong(c.budget)}` : ''}` : undefined} />
        <CardContent className="flex flex-col gap-2">
          {/* short list: the costs of one case */}
          <DataTable columns={[
            { id: 'o', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.on) },
            { id: 'p', header: 'Chi cho', value: (r) => r.payee },
            { id: 'a', header: 'Số tiền', kind: 'money', value: (r) => Number(r.amount) },
            { id: 'x', header: '', cell: (r) => (c.canEdit ? <Button size="sm" variant="ghost" onClick={async () => { if (await confirm('Xoá khoản chi này?', { danger: true }) && (await run(() => api(`/api/legal/case-costs/${r.id}`, { method: 'DELETE' })))) onChanged(); }}><Trash2 /></Button> : null) },
          ]} rows={c.costs} rowKey={(r) => r.id} emptyText="Chưa có chi phí" />
          {c.canEdit && (
            <div className="grid gap-2 md:grid-cols-[10rem_1fr_12rem_auto] md:items-end">
              <Field label="Ngày" htmlFor="co"><DatePicker id="co" value={cost.on} onChange={(v) => setCost((x) => ({ ...x, on: v }))} /></Field>
              <Field label="Chi cho" htmlFor="cp"><Input id="cp" value={cost.payee} onChange={(e) => setCost((x) => ({ ...x, payee: e.target.value }))} /></Field>
              <Field label="Số tiền" htmlFor="ca"><MoneyInput id="ca" value={cost.amount} onChange={(v) => setCost((x) => ({ ...x, amount: v }))} /></Field>
              <Button disabled={!cost.amount || cost.payee.trim().length < 2} onClick={async () => { if (await run(() => api(`/api/legal/cases/${c.id}/costs`, { method: 'POST', body: { ...cost, amount: String(cost.amount) } }))) { setCost({ on: todayVn(), payee: '', amount: null }); onChanged(); } }}>Thêm</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function TextAction({ title, label, initial, material, url, field, onDone }: { title: string; label: string; initial: string; material?: boolean; url: string; field: string; onDone: () => void }) {
  const [text, setText] = useState(initial);
  const [big, setBig] = useState(material ?? false);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); const ok = await run(() => api(url, { method: 'POST', body: { [field]: text, ...(material !== undefined && { material: big }) } }), 'Đã lưu'); setBusy(false); if (ok) onDone(); };
  return (
    <DialogContent title={title} size="lg" footer={<Button variant="primary" disabled={busy || text.trim().length < 10} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label={label} htmlFor="t"><Textarea id="t" rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        {material !== undefined && <Checkbox checked={big} onChange={setBig}>Vụ việc trọng yếu (Tổng giám đốc quyết phương án)</Checkbox>}
      </div>
    </DialogContent>
  );
}

function PlanForm({ c, plans, onDone }: { c: Detail; plans: Record<string, string>; onDone: () => void }) {
  const [plan, setPlan] = useState(c.plan ?? 'NEGOTIATE');
  const [planNote, setNote] = useState(c.planNote);
  const [budget, setBudget] = useState<number | null>(c.budget ? Number(c.budget) : null);
  const [lawyer, setLawyer] = useState(c.lawyer);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); const ok = await run(() => api(`/api/legal/cases/${c.id}/plan`, { method: 'POST', body: { plan, planNote, budget: budget ? String(budget) : null, lawyer } }), 'Đã trình phương án'); setBusy(false); if (ok) onDone(); };
  return (
    <DialogContent title="Trình phương án xử lý" size="lg" footer={<Button variant="primary" disabled={busy || planNote.trim().length < 10} onClick={save}>Trình duyệt</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Phương án" htmlFor="p"><Select id="p" value={plan} options={Object.entries(plans).map(([value, label]) => ({ value, label }))} onChange={setPlan} /></Field>
        <Field label="Dự trù chi phí (đồng)" htmlFor="b"><MoneyInput id="b" value={budget} onChange={setBudget} /></Field>
        <div className="md:col-span-2"><Field label="Luật sư ngoài" htmlFor="l"><Input id="l" value={lawyer} onChange={(e) => setLawyer(e.target.value)} placeholder="Để trống nếu Pháp chế tự xử lý" /></Field></div>
        <div className="md:col-span-2"><Field label="Nội dung phương án" htmlFor="n"><Textarea id="n" rows={8} value={planNote} onChange={(e) => setNote(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function CloseForm({ c, onDone }: { c: Detail; onDone: () => void }) {
  const [outcome, setOutcome] = useState(c.outcome);
  const [direction, setDirection] = useState('PAY');
  const [amount, setAmount] = useState<number | null>(c.outcomeAmount ? Math.abs(Number(c.outcomeAmount)) : null);
  const [closedOn, setOn] = useState(todayVn());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/cases/${c.id}/close`, { method: 'POST', body: { outcome, closedOn, outcomeAmount: amount ? String(direction === 'PAY' ? -amount : amount) : null } }), 'Đã trình kết thúc vụ việc');
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <DialogContent title="Kết thúc vụ việc" size="lg" footer={<Button variant="primary" disabled={busy || outcome.trim().length < 5} onClick={save}>Trình duyệt</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Ngày kết thúc" htmlFor="d"><DatePicker id="d" value={closedOn} onChange={setOn} /></Field>
        <Field label="Nghĩa vụ tiền" htmlFor="dir"><Select id="dir" value={direction} options={[{ value: 'PAY', label: 'Khối phải trả' }, { value: 'GET', label: 'Khối thu về' }]} onChange={setDirection} /></Field>
        <Field label="Số tiền (đồng)" htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>
        <div className="md:col-span-2"><Field label="Thỏa thuận, bản án, quyết định" htmlFor="o"><Textarea id="o" rows={6} value={outcome} onChange={(e) => setOutcome(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function CaseForm({ meta, c, onDone }: { meta: ListData; c?: Detail; onDone: (id?: string) => void }) {
  const projects = useProjectOptions();
  const [f, setF] = useState({ title: c?.title ?? '', kind: c?.kind ?? 'CUSTOMER', side: c?.side ?? 'RESPONDENT', counterparty: c?.counterparty ?? '', parties: c?.parties ?? '', projectCode: c?.projectCode ?? '', receivedOn: c?.receivedOn ?? todayVn(), summary: c?.summary ?? '', customerId: c?.customer?.id ?? '' });
  const [value, setValue] = useState<number | null>(c?.value ? Number(c.value) : null);
  const [material, setMaterial] = useState(c?.material ?? false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const [customerLabel, setCustomerLabel] = useState<string | null>(c?.customer?.name ?? null);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, value: value ? String(value) : null, projectCode: f.projectCode || null, customerId: f.customerId || null, contractId: c?.contractId ?? null, saleContractId: c?.saleContractId ?? null, material };
      const r = await api<{ id: string }>(c ? `/api/legal/cases/${c.id}` : '/api/legal/cases', { method: c ? 'PATCH' : 'POST', body });
      onDone(r.id);
    } catch (e) { await run(() => Promise.reject(e)); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={c ? 'Sửa vụ việc' : 'Tiếp nhận vụ việc'} size="lg" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 3 || f.counterparty.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Vụ việc" htmlFor="t"><Input id="t" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Bên liên quan là" htmlFor="k"><Select id="k" value={f.kind} options={Object.entries(meta.kinds).map(([value, label]) => ({ value, label }))} onChange={set('kind')} /></Field>
        <Field label="Vai trò của Khối" htmlFor="s"><Select id="s" value={f.side} options={[{ value: 'RESPONDENT', label: 'Bị khiếu nại, bị kiện' }, { value: 'CLAIMANT', label: 'Khối khiếu nại, khởi kiện' }]} onChange={set('side')} /></Field>
        <Field label="Tên bên liên quan" htmlFor="cp"><Input id="cp" value={f.counterparty} onChange={(e) => set('counterparty')(e.target.value)} /></Field>
        {f.kind === 'CUSTOMER' && <Field label="Khách hàng trong hệ thống" htmlFor="cu"><SearchSelect id="cu" value={f.customerId} label={customerLabel} load={customerOptions} clearable onChange={(v, o) => { set('customerId')(v ?? ''); setCustomerLabel(o?.label ?? null); if (o && !f.counterparty) set('counterparty')(o.label); }} placeholder="Tìm khách hàng" /></Field>}
        <Field label="Giá trị tranh chấp (đồng)" htmlFor="v"><MoneyInput id="v" value={value} onChange={setValue} /></Field>
        <Field label="Dự án" htmlFor="p"><Select id="p" value={f.projectCode} options={projects} onChange={set('projectCode')} placeholder="Không gắn dự án" /></Field>
        <Field label="Ngày tiếp nhận" htmlFor="r"><DatePicker id="r" value={f.receivedOn} onChange={set('receivedOn')} /></Field>
        <div className="md:col-span-2"><Field label="Các bên khác" htmlFor="pa"><Input id="pa" value={f.parties} onChange={(e) => set('parties')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Nội dung khiếu nại, yêu cầu" htmlFor="su"><Textarea id="su" rows={5} value={f.summary} onChange={(e) => set('summary')(e.target.value)} /></Field></div>
        <Checkbox checked={material} onChange={setMaterial}>Vụ việc trọng yếu</Checkbox>
      </div>
    </DialogContent>
  );
}
