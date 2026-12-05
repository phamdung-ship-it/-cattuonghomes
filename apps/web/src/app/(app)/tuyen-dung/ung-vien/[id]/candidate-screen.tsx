'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Field, formatMoney, Input, PageHeader, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { ArrowLeft, Ban, Bot, ListChecks, Send, UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { LEVEL_OPTIONS } from '@/lib/competency';
import { GRADE_OPTIONS, STAGE, STEP_OPTIONS, type Scale, type Stage } from '@/lib/hiring';

interface Comp { id: string; code: string; name: string; group: 'CORE' | 'LEAD' | 'PRO'; required: number; evidence: string }
interface Cand {
  id: string; hiringId: string; hiringCode: string; seat: string; fullName: string; phone: string; email: string; source: string; note: string; stage: Stage; canHr: boolean; aiReady: boolean;
  screening: { summary: string; fit: number; levels: { competencyId: string; level: number; reason: string }[] } | null;
  interview: { on: string; panel: string; note: string; levels: Record<string, number> } | null; passed: boolean | null;
  grade: string | null; step: number | null; startOn: string | null; backgroundChecked: boolean; conflictChecked: boolean; offerApproved: boolean; userId: string | null;
  competencies: Comp[]; scale: Scale[];
}

async function call(path: string, method: string, body: object | undefined, ok: string) {
  try { await api(path, { method, body }); toast.success(ok); return true; } catch (e) { toast.error((e as Error).message); return false; }
}

/** One applicant through QT-NS-01 steps 2–5: CV and AI reading, interview against the seat's competencies, offer, first day. */
export function CandidateScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: c, reload } = useData<Cand>(`/api/hiring/candidates/${id}`);
  const [reading, setReading] = useState(false);
  if (!c) return <><PageHeader title="Ứng viên" /><Skeleton className="h-96" /></>;
  const base = `/api/hiring/candidates/${id}`;
  const screen = async () => { setReading(true); if (await call(`${base}/screen`, 'POST', undefined, 'AI đã đọc CV')) reload(); setReading(false); };
  const reject = async () => { if ((await confirm(`Không chọn ${c.fullName}?`)) && (await call(base, 'PUT', { fullName: c.fullName, phone: c.phone, email: c.email, source: c.source, note: c.note, stage: 'REJECTED' }, 'Đã ghi không chọn'))) reload(); };
  const hire = async () => {
    if (!(await confirm(`Tạo tài khoản, giao vị trí và hợp đồng thử việc cho ${c.fullName}?`))) return;
    try { const r = await api<{ userId: string; username: string }>(`${base}/hire`, { method: 'POST' }); toast.success(`Đã nhận việc; tài khoản ${r.username}`); router.push(`/ho-so-nhan-su/${r.userId}`); } catch (e) { toast.error((e as Error).message); }
  };
  const ai = new Map(c.screening?.levels.map((l) => [l.competencyId, l]) ?? []);
  const aiCols: Column<Comp>[] = [
    { id: 'name', header: 'Năng lực', value: (x) => `${x.code ? `${x.code} ` : ''}${x.name}` },
    { id: 'req', header: 'Yêu cầu', kind: 'number', value: (x) => String(x.required) },
    { id: 'ai', header: 'AI ước lượng', kind: 'number', cell: (x) => { const l = ai.get(x.id); return l ? <span className={l.level < x.required ? 'font-semibold text-danger' : undefined}>{l.level}</span> : null; } },
    { id: 'why', header: 'Căn cứ trong CV', value: (x) => ai.get(x.id)?.reason ?? '' },
  ];
  const live = c.stage !== 'HIRED' && c.stage !== 'REJECTED';
  return (
    <>
      <PageHeader
        title={c.fullName}
        description={`${c.hiringCode} · ${c.seat}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STAGE[c.stage].tone}>{STAGE[c.stage].label}</Badge>
            {c.canHr && live && c.stage !== 'OFFER' && <Button size="sm" onClick={reject}><Ban />Không chọn</Button>}
            {c.canHr && c.stage === 'OFFER' && c.offerApproved && <Button size="sm" variant="primary" onClick={hire}><UserPlus />Nhận việc</Button>}
            {c.userId && <Button size="sm" onClick={() => router.push(`/ho-so-nhan-su/${c.userId}`)}>Hồ sơ nhân sự</Button>}
            <Button size="sm" onClick={() => router.push(`/tuyen-dung/${c.hiringId}`)}><ArrowLeft />Đề nghị</Button>
          </div>
        }
      />
      <div className="flex flex-col gap-4">
        <section className="rounded-lg border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-navy">Hồ sơ, CV</h3>
            {c.canHr && live && <Button size="sm" disabled={reading || !c.aiReady} onClick={screen}><Bot />{reading ? 'AI đang đọc…' : 'AI sàng lọc CV'}</Button>}
          </div>
          <div className="mb-3 text-sm text-muted">{[c.phone, c.email, c.source].filter(Boolean).join(' · ')}</div>
          <Attachments ownerType="candidate" ownerId={c.id} canEdit={c.canHr && live} />
          {c.screening && (
            <div className="mt-4 flex flex-col gap-2">
              <div className="text-sm"><Badge tone={c.screening.fit >= 0.6 ? 'success' : 'warning'}>Phù hợp {Math.round(c.screening.fit * 100)}%</Badge> <span className="ml-2">{c.screening.summary}</span></div>
              {/* short list: the competencies scored for one candidate. */}
              <DataTable columns={aiCols} rows={c.competencies} rowKey={(x) => x.id} />
            </div>
          )}
        </section>
        <Interview c={c} base={base} onSaved={reload} />
        {(c.passed || c.stage === 'OFFER' || c.stage === 'HIRED') && <Offer c={c} base={base} onSaved={reload} />}
      </div>
    </>
  );
}

function Interview({ c, base, onSaved }: { c: Cand; base: string; onSaved: () => void }) {
  const editable = c.canHr && ['NEW', 'SHORTLIST', 'INTERVIEW'].includes(c.stage);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ on: c.interview?.on ?? today, panel: c.interview?.panel ?? '', note: c.interview?.note ?? '' });
  const [levels, setLevels] = useState<Record<string, number>>(c.interview?.levels ?? {});
  const save = async () => { if (await call(`${base}/interview`, 'PUT', { ...f, levels: Object.entries(levels).map(([competencyId, level]) => ({ competencyId, level })) }, 'Đã lưu phiếu phỏng vấn')) onSaved(); };
  const cols: Column<Comp>[] = [
    { id: 'name', header: 'Năng lực', value: (x) => `${x.code ? `${x.code} ` : ''}${x.name}` },
    { id: 'ev', header: 'Câu hỏi, bài kiểm tra theo', value: (x) => x.evidence },
    { id: 'req', header: 'Yêu cầu', kind: 'number', value: (x) => String(x.required) },
    { id: 'lvl', header: 'Đánh giá', cell: (x) => (editable ? <Select className="w-40" value={levels[x.id] ? String(levels[x.id]) : undefined} placeholder="Chấm mức" options={LEVEL_OPTIONS} onChange={(v) => setLevels((l) => ({ ...l, [x.id]: Number(v) }))} /> : levels[x.id] ? <span className={levels[x.id]! < x.required ? 'font-semibold text-danger' : undefined}>{levels[x.id]}</span> : null) },
  ];
  if (!editable && !c.interview) return null;
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Phỏng vấn theo khung năng lực</h3>
        {c.passed !== null && <Badge tone={c.passed ? 'success' : 'danger'}>{c.passed ? 'Đạt điều kiện tuyển' : 'Chưa đạt điều kiện tuyển'}</Badge>}
      </div>
      <div className="mb-3 grid gap-3 sm:grid-cols-[12rem_1fr]">
        <Field label="Ngày phỏng vấn" htmlFor="io"><DatePicker id="io" disabled={!editable} value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Hội đồng" htmlFor="ip"><Input id="ip" disabled={!editable} value={f.panel} onChange={(e) => setF((x) => ({ ...x, panel: e.target.value }))} /></Field>
      </div>
      <DataTable columns={cols} rows={c.competencies} rowKey={(x) => x.id} />
      <div className="mt-3"><Field label="Nhận xét" htmlFor="in"><Textarea id="in" rows={2} disabled={!editable} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field></div>
      {editable && <div className="mt-3"><Button variant="primary" disabled={f.panel.trim().length < 2 || c.competencies.some((x) => !levels[x.id])} onClick={save}><ListChecks />Lưu phiếu phỏng vấn</Button></div>}
    </section>
  );
}

function Offer({ c, base, onSaved }: { c: Cand; base: string; onSaved: () => void }) {
  const editable = c.canHr && c.stage === 'INTERVIEW' && !!c.passed;
  const [f, setF] = useState({ grade: c.grade ?? 'N4', step: String(c.step ?? 1), startOn: c.startOn ?? '', backgroundChecked: c.backgroundChecked, conflictChecked: c.conflictChecked });
  const pay = c.scale.find((s) => s.grade === f.grade && s.step === Number(f.step))?.amount;
  const send = async () => { if (await call(`${base}/offer`, 'POST', { ...f, step: Number(f.step) }, 'Đã trình Giám đốc duyệt thư mời')) onSaved(); };
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Thư mời nhận việc</h3>
        {c.stage === 'OFFER' && <Badge tone={c.offerApproved ? 'success' : 'warning'}>{c.offerApproved ? 'Đã duyệt' : 'Chờ Giám đốc duyệt'}</Badge>}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Ngạch" htmlFor="og"><Select id="og" value={f.grade} options={GRADE_OPTIONS} onChange={(v) => editable && setF((x) => ({ ...x, grade: v }))} /></Field>
        <Field label="Bậc" htmlFor="os"><Select id="os" value={f.step} options={STEP_OPTIONS} onChange={(v) => editable && setF((x) => ({ ...x, step: v }))} /></Field>
        <Field label="Lương theo thang" htmlFor="op"><Input id="op" disabled value={pay ? formatMoney(pay) : ''} /></Field>
        <Field label="Ngày nhận việc" htmlFor="od"><DatePicker id="od" disabled={!editable} value={f.startOn} onChange={(v) => setF((x) => ({ ...x, startOn: v }))} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-4">
        <Checkbox checked={f.backgroundChecked} onChange={(v) => editable && setF((x) => ({ ...x, backgroundChecked: v }))}>Đã kiểm tra lý lịch</Checkbox>
        <Checkbox checked={f.conflictChecked} onChange={(v) => editable && setF((x) => ({ ...x, conflictChecked: v }))}>Không có xung đột lợi ích</Checkbox>
      </div>
      {editable && <div className="mt-3"><Button variant="primary" disabled={!f.startOn || !f.backgroundChecked || !f.conflictChecked} onClick={send}><Send />Trình duyệt thư mời</Button></div>}
    </section>
  );
}
