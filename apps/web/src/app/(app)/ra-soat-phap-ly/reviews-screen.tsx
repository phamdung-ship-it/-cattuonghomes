'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, confirm, toast, useData, type Column, type Option } from '@home/ui';
import { BadgeCheck, Plus, Send, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProjectOptions } from '@/lib/catalog';
import { GROUP_OPTIONS, GROUP_SHORT, Line, RESULT_LABEL, RESULT_OPTIONS, RISK_LABEL, RISK_OPTIONS, run } from '@/lib/legal-office';
import { dong } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';

interface Row {
  id: string; code: string; subject: string; kind: string; group: string | null; value: string | null; partner: string; projectCode: string | null; contractId: string | null;
  complex: boolean; material: boolean; round: number; dueOn: string; status: string; statusLabel: string; late: boolean; onTime: boolean | null; requestedBy: string; createdAt: string; entity: string; started: boolean;
}
interface ListData { canReview: boolean; items: Row[]; sales: { id: string; code: string; unit: string; customer: string; since: string }[]; checklist: string[] }
interface Check { item: string; ok: boolean | null; note: string }
interface Detail extends Row {
  context: string; draft: string; aiReport: string | null; checklist: Check[]; opinion: string; risk: string | null; result: string | null; concludedBy: string | null; concludedAt: string | null;
  history: { round: number; opinion: string; result: string | null; risk: string | null; dueOn: string; concludedAt: string | null; by: string | null }[];
  template: { id: string; name: string; version: number } | null; diff: { added: string[]; removed: string[] } | null;
  contract: { id: string; number: string | null; name: string; projectCode: string } | null;
  steps: { label: string; status: string; decidedAt: string | null; note: string | null }[];
  canReview: boolean; canResubmit: boolean; canCancel: boolean;
}

// The Khối's stages of a review, read off ours: their «Đã duyệt phiếu» has no state of its own here, an approved opinion
// goes straight to «Duyệt để trình ký» or, when it advises against signing, back to the unit.
type Stage = 'RECEIVED' | 'REVIEWING' | 'APPROVING' | 'APPROVED' | 'TO_SIGN' | 'RETURNED' | 'CANCELLED';
const STAGES: { value: Stage; label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }[] = [
  { value: 'RECEIVED', label: 'Tiếp nhận', tone: 'neutral' }, { value: 'REVIEWING', label: 'Đang thẩm định', tone: 'warning' },
  { value: 'APPROVING', label: 'Chờ duyệt phiếu', tone: 'info' }, { value: 'APPROVED', label: 'Đã duyệt phiếu', tone: 'info' },
  { value: 'TO_SIGN', label: 'Duyệt để trình ký', tone: 'success' }, { value: 'RETURNED', label: 'Trả lại đơn vị', tone: 'danger' }, { value: 'CANCELLED', label: 'Đã huỷ', tone: 'neutral' },
];
const stageOf = (r: Row): Stage => (r.status === 'OPEN' ? (r.started ? 'REVIEWING' : 'RECEIVED') : r.status === 'IN_APPROVAL' ? 'APPROVING' : r.status === 'CLEARED' ? 'TO_SIGN'
  : r.status === 'CANCELLED' ? 'CANCELLED' : 'RETURNED');

/** LG-02 «Thẩm định hợp đồng» laid out as the Khối's: four stage cards, the stage tabs, then the list. */
export function ReviewsScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, reload } = useData<ListData>('/api/legal/reviews');
  const [tab, setTab] = useState<Stage | 'all' | 'sales'>('all');
  const [asking, setAsking] = useState(false);
  const openId = params.get('id');
  const find = useQuickFind(data?.items.filter((r) => tab === 'all' || stageOf(r) === tab));
  const rows = find.rows ?? [];
  const cols: Column<Row>[] = numbered<Row>(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'subject', header: 'Hợp đồng', value: (r) => r.subject },
    { id: 'group', header: 'Loại giao dịch', value: (r) => (r.kind === 'DOCUMENT' ? 'Văn bản đối ngoại' : GROUP_SHORT[r.group ?? ''] ?? ''), filter: true },
    { id: 'partner', header: 'Đối tác', value: (r) => r.partner },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity },
    { id: 'value', header: 'Giá trị', kind: 'money', value: (r) => (r.value ? Number(r.value) : null) },
    ...(data?.canReview ? [{ id: 'by', header: 'Người gửi', value: (r: Row) => r.requestedBy }] : []),
    { id: 'due', header: 'Hạn', cell: (r) => <span className={r.late ? 'font-medium text-danger' : ''}>{vnDate(r.dueOn)}</span>, value: (r) => r.dueOn },
    { id: 'round', header: 'Vòng', kind: 'number', value: (r) => r.round },
    { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => STAGES.find((x) => x.value === stageOf(r))!.label, cell: (r) => { const st = STAGES.find((x) => x.value === stageOf(r))!; return <Badge tone={r.late ? 'danger' : st.tone}>{r.late ? `${st.label} · quá hạn` : st.label}</Badge>; } },
    {
      // Concluding and resubmitting both take an opinion and a checklist, so the row's step opens the request.
      id: 'act', header: '', kind: 'actions', cell: (r) => (data?.canReview && (r.status === 'OPEN' || r.status === 'RETURNED') ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowAction label={r.status === 'OPEN' ? 'Trình duyệt ý kiến' : `Gửi rà soát vòng ${r.round + 1}`} icon={r.status === 'OPEN' ? <BadgeCheck /> : <Send />} onClick={() => router.push(`/ra-soat-phap-ly?id=${r.id}`)} />
        </span>
      ) : null),
    },
  ]);
  if (!data) return <><PageHeader title="Thẩm định hợp đồng" /><Skeleton className="h-96" /></>;
  const count = (s: Stage) => data.items.filter((r) => stageOf(r) === s).length;
  const card = (s: Stage, label: string, tone: 'neutral' | 'warning' | 'info' | 'success') => (
    <StatCard label={label} value={String(count(s))} tone={tone} onClick={() => setTab(tab === s ? 'all' : s)} active={tab === s} />
  );
  return (
    <>
      <PageHeader title="Thẩm định hợp đồng" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {card('RECEIVED', 'Mới tiếp nhận', 'neutral')}
        {card('REVIEWING', 'Đang thẩm định', 'warning')}
        {card('APPROVING', 'Chờ duyệt phiếu', 'info')}
        {card('TO_SIGN', 'Duyệt để trình ký', 'success')}
      </div>
      <Card>
        <CardContent>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
            { value: 'all', label: 'Tất cả', count: data.items.length },
            ...STAGES.map((x) => ({ value: x.value, label: x.label, count: count(x.value) })),
            ...(data.sales.length ? [{ value: 'sales' as const, label: 'HĐ mua bán sửa khác mẫu', count: data.sales.length }] : []),
          ]} />
          {tab === 'sales' ? (
            <DataTable columns={[
              { id: 'c', header: 'Hợp đồng', cell: (r) => <Link className="text-link" href={`/hop-dong-ban/${r.id}`}>{r.code}</Link> },
              { id: 'u', header: 'Căn', value: (r) => r.unit },
              { id: 'k', header: 'Khách hàng', value: (r) => r.customer },
              { id: 's', header: 'Gửi lúc', value: (r) => new Date(r.since).toLocaleDateString('vi-VN') },
            ]} rows={data.sales} paging="local" rowKey={(r) => r.id} />
          ) : (
            <DataTable columns={cols} rows={find.rows} paging="local" rowKey={(r) => r.id} search={find.search} onRowClick={(r) => router.push(`/ra-soat-phap-ly?id=${r.id}`)} emptyText="Không có dữ liệu."
              actions={<span className="flex gap-2"><Button size="sm" variant="primary" onClick={() => setAsking(true)}><Plus />Gửi hợp đồng thẩm định</Button><CsvButton name="tham-dinh-hop-dong" columns={cols} rows={find.rows} /></span>} />
          )}
        </CardContent>
      </Card>
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/ra-soat-phap-ly')}>
        {openId && <ReviewSheet id={openId} checklist={data.checklist} onChanged={reload} />}
      </Sheet>
      <Dialog open={asking} onOpenChange={setAsking}>{asking && <AskForm onDone={(id) => { setAsking(false); reload(); router.push(`/ra-soat-phap-ly?id=${id}`); }} />}</Dialog>
    </>
  );
}

function ReviewSheet({ id, checklist, onChanged }: { id: string; checklist: string[]; onChanged: () => void }) {
  const { data: r, reload } = useData<Detail>(`/api/legal/reviews/${id}`);
  const [tab, setTab] = useState<'review' | 'draft' | 'history' | 'files'>('review');
  const [busy, setBusy] = useState(false);
  const done = () => { reload(); onChanged(); };
  if (!r) return <SheetContent title="Yêu cầu rà soát"><Skeleton className="h-64" /></SheetContent>;
  const ai = async () => { setBusy(true); await run(() => api(`/api/legal/reviews/${id}/ai`, { method: 'POST' }), 'Đã có báo cáo AI nháp'); setBusy(false); reload(); };
  const cancel = async () => { if (await confirm('Hủy yêu cầu rà soát này?', { confirmLabel: 'Hủy yêu cầu', danger: true })) { await run(() => api(`/api/legal/reviews/${id}/cancel`, { method: 'POST' }), 'Đã hủy'); done(); } };
  return (
    <SheetContent title={`${r.code} · ${r.subject}`} description={r.late ? 'Quá hạn rà soát' : r.statusLabel} size="xl"
      footer={r.canCancel ? <Button variant="danger" onClick={cancel}>Hủy yêu cầu</Button> : undefined}>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'review', label: 'Rà soát' }, { value: 'draft', label: 'Dự thảo' }, { value: 'history', label: 'Các vòng', count: r.history.length }, { value: 'files', label: 'Tệp đính kèm' }]} />
      {tab === 'review' && (
        <div className="flex flex-col gap-4">
          <div>
            <Line label="Loại">{r.kind === 'DOCUMENT' ? 'Văn bản đối ngoại' : GROUP_OPTIONS.find((g) => g.value === r.group)?.label}</Line>
            {r.value && <Line label="Giá trị">{dong(r.value)}</Line>}
            {r.partner && <Line label="Đối tác">{r.partner}</Line>}
            {r.contract && <Line label="Hợp đồng"><Link className="text-link" href={`/so-hop-dong?contract=${r.contract.id}`}>{r.contract.number ?? r.contract.name}</Link></Line>}
            {r.template && <Line label="Soạn từ mẫu">{r.template.name} · phiên bản {r.template.version}</Line>}
            <Line label="Người gửi">{r.requestedBy}</Line>
            <Line label="Hạn rà soát"><span className={r.late ? 'text-danger' : ''}>{vnDate(r.dueOn)}{r.complex ? ' · phức tạp' : ''}{r.round > 1 ? ` · vòng ${r.round}` : ''}</span></Line>
            {r.material && <Line label="Mức độ">Hợp đồng trọng yếu</Line>}
            {r.context && <Line label="Bối cảnh"><span className="whitespace-pre-wrap">{r.context}</span></Line>}
          </div>
          {r.diff && (r.diff.added.length > 0 || r.diff.removed.length > 0) && (
            <Card>
              <CardHeader title="Khác với mẫu" />
              <CardContent className="grid gap-3 text-sm md:grid-cols-2">
                <div><div className="mb-1 font-medium text-navy">Thêm hoặc sửa</div>{r.diff.added.map((l, i) => <p key={i} className="border-l-2 border-warning pl-2">{l}</p>)}</div>
                <div><div className="mb-1 font-medium text-navy">Bỏ khỏi mẫu</div>{r.diff.removed.map((l, i) => <p key={i} className="border-l-2 border-danger pl-2 text-muted line-through">{l}</p>)}</div>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader title="Báo cáo rủi ro AI (nháp)" actions={r.canReview ? <Button size="sm" disabled={busy || !r.draft} onClick={ai}><Sparkles />{r.aiReport ? 'Chạy lại' : 'AI rà soát'}</Button> : undefined} />
            <CardContent>{r.aiReport ? <p className="whitespace-pre-wrap text-sm">{r.aiReport}</p> : <p className="text-sm text-muted">Chưa có</p>}</CardContent>
          </Card>
          {r.canReview ? <ConcludeForm review={r} checklist={checklist} onDone={done} /> : r.opinion && (
            <Card>
              <CardHeader title="Ý kiến pháp lý" />
              <CardContent>
                <Line label="Kết luận">{RESULT_LABEL[r.result ?? ''] ?? ''}</Line>
                <Line label="Mức rủi ro">{RISK_LABEL[r.risk ?? ''] ?? ''}</Line>
                <Line label="Người kết luận">{r.concludedBy} · {r.concludedAt && new Date(r.concludedAt).toLocaleDateString('vi-VN')}</Line>
                <p className="mt-2 whitespace-pre-wrap text-sm">{r.opinion}</p>
                {r.checklist.some((c) => c.ok === false) && <div className="mt-2 text-sm">{r.checklist.filter((c) => c.ok === false).map((c) => <p key={c.item} className="text-danger">{c.item}{c.note && `: ${c.note}`}</p>)}</div>}
              </CardContent>
            </Card>
          )}
          {r.steps.length > 0 && (
            <Card>
              <CardHeader title="Phê duyệt ý kiến" />
              <CardContent>{r.steps.map((s, i) => <Line key={i} label={s.label}>{s.status === 'APPROVED' ? `Đã duyệt ${s.decidedAt ? new Date(s.decidedAt).toLocaleDateString('vi-VN') : ''}` : s.status === 'REJECTED' ? 'Từ chối' : s.status === 'PENDING' ? 'Đang chờ' : 'Chưa đến'}</Line>)}</CardContent>
            </Card>
          )}
          {r.canResubmit && <ResubmitForm review={r} onDone={done} />}
        </div>
      )}
      {tab === 'draft' && (r.draft ? <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-lg border border-border p-4 font-serif text-sm">{r.draft}</pre> : <p className="text-sm text-muted">Dự thảo nằm trong tệp đính kèm</p>)}
      {tab === 'history' && (
        <div className="flex flex-col gap-3">
          {r.history.length === 0 && <p className="text-sm text-muted">Đây là vòng đầu</p>}
          {r.history.map((h) => (
            <Card key={h.round}>
              <CardHeader title={`Vòng ${h.round}`} />
              <CardContent>
                <Line label="Kết luận">{RESULT_LABEL[h.result ?? ''] ?? ''}</Line>
                <Line label="Hạn / ngày kết luận">{vnDate(h.dueOn)} / {h.concludedAt ? new Date(h.concludedAt).toLocaleDateString('vi-VN') : ''}</Line>
                {h.by && <Line label="Người kết luận">{h.by}</Line>}
                <p className="mt-2 whitespace-pre-wrap text-sm">{h.opinion}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {tab === 'files' && <Attachments ownerType="legalreview" ownerId={r.id} canEdit={r.canReview || r.canResubmit || r.status === 'OPEN'} />}
    </SheetContent>
  );
}

function ConcludeForm({ review, checklist, onDone }: { review: Detail; checklist: string[]; onDone: () => void }) {
  const [lines, setLines] = useState<Check[]>(review.checklist.length ? review.checklist : checklist.map((item) => ({ item, ok: null, note: '' })));
  const [result, setResult] = useState('OK');
  const [risk, setRisk] = useState('LOW');
  const [opinion, setOpinion] = useState(review.opinion);
  const [material, setMaterial] = useState(review.material);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Check>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/reviews/${review.id}/conclude`, { method: 'POST', body: { result, risk, opinion, material, checklist: lines } }), result === 'OK' ? 'Đã trình duyệt ý kiến' : 'Đã trả lại người gửi');
    setBusy(false);
    if (ok) onDone();
  };
  const answered = lines.every((l) => l.ok !== null);
  return (
    <Card>
      <CardHeader title="Kết luận pháp lý" />
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          {lines.map((l, i) => (
            <div key={l.item} className="grid items-center gap-2 border-b border-border py-1.5 text-sm last:border-0 md:grid-cols-[1fr_auto_14rem]">
              <span>{l.item}</span>
              <div className="flex gap-1">
                <Button size="sm" variant={l.ok === true ? 'primary' : 'secondary'} onClick={() => set(i, { ok: true })}>Đạt</Button>
                <Button size="sm" variant={l.ok === false ? 'danger' : 'secondary'} onClick={() => set(i, { ok: false })}>Chưa đạt</Button>
              </div>
              <Input aria-label="Ghi chú" placeholder="Ghi chú" value={l.note} onChange={(e) => set(i, { note: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Kết luận" htmlFor="res"><Select id="res" value={result} options={RESULT_OPTIONS} onChange={setResult} /></Field>
          <Field label="Mức rủi ro" htmlFor="risk"><Select id="risk" value={risk} options={RISK_OPTIONS} onChange={setRisk} /></Field>
        </div>
        <Field label="Ý kiến pháp lý, đề xuất sửa" htmlFor="op"><Textarea id="op" rows={6} value={opinion} onChange={(e) => setOpinion(e.target.value)} /></Field>
        {review.kind === 'CONTRACT' && <Checkbox checked={material} onChange={setMaterial}>Hợp đồng trọng yếu (Giám đốc Khối duyệt cuối)</Checkbox>}
        <div><Button variant="primary" disabled={busy || opinion.trim().length < 5 || !answered} onClick={save}>{result === 'OK' ? 'Trình duyệt ý kiến' : 'Trả lại để sửa'}</Button></div>
      </CardContent>
    </Card>
  );
}

function ResubmitForm({ review, onDone }: { review: Detail; onDone: () => void }) {
  const [draft, setDraft] = useState(review.draft);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/reviews/${review.id}/resubmit`, { method: 'POST', body: { draft } }), 'Đã gửi rà soát lại');
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <Card>
      <CardHeader title="Sửa theo ý kiến và gửi lại" />
      <CardContent className="flex flex-col gap-3">
        <Textarea aria-label="Dự thảo đã sửa" rows={16} className="font-mono text-sm" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div><Button variant="primary" disabled={busy} onClick={save}><Send />Gửi rà soát vòng {review.round + 1}</Button></div>
      </CardContent>
    </Card>
  );
}

function AskForm({ onDone }: { onDone: (id: string) => void }) {
  const projects = useProjectOptions();
  const [kind, setKind] = useState('CONTRACT');
  const [subject, setSubject] = useState('');
  const [group, setGroup] = useState('C');
  const [value, setValue] = useState<number | null>(null);
  const [partner, setPartner] = useState('');
  const [projectCode, setProject] = useState('');
  const [templateId, setTemplate] = useState('');
  const [templates, setTemplates] = useState<Option[]>([]);
  const [context, setContext] = useState('');
  const [draft, setDraft] = useState('');
  const [complex, setComplex] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (kind !== 'CONTRACT') { setTemplates([]); return; }
    api<Option[]>(`/api/legal/templates/usable?group=${group}`).then(setTemplates).catch(() => setTemplates([]));
  }, [kind, group]);
  const pickTemplate = async (id: string) => {
    setTemplate(id);
    if (!id || draft.trim()) return;
    const t = await api<{ body: string }>(`/api/legal/templates/${id}`).catch(() => null);
    if (t) setDraft(t.body);
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ id: string }>('/api/legal/reviews', { method: 'POST', body: { kind, subject, group: kind === 'CONTRACT' ? group : undefined, value: value ? String(value) : undefined, partner, projectCode: projectCode || undefined, templateId: templateId || undefined, context, draft, complex } });
      onDone(r.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Gửi yêu cầu rà soát pháp lý" size="lg" footer={<Button variant="primary" disabled={busy || subject.trim().length < 3} onClick={save}><Send />Gửi Pháp chế</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Loại văn bản" htmlFor="k"><Select id="k" value={kind} options={[{ value: 'CONTRACT', label: 'Hợp đồng' }, { value: 'DOCUMENT', label: 'Văn bản đối ngoại' }]} onChange={setKind} /></Field>
        {kind === 'CONTRACT' && <Field label="Nhóm hợp đồng" htmlFor="g"><Select id="g" value={group} options={GROUP_OPTIONS} onChange={setGroup} /></Field>}
        <div className="md:col-span-2"><Field label="Tên văn bản" htmlFor="s"><Input id="s" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field></div>
        <Field label="Đối tác" htmlFor="p"><Input id="p" value={partner} onChange={(e) => setPartner(e.target.value)} /></Field>
        {kind === 'CONTRACT' && <Field label="Giá trị (đồng)" htmlFor="v"><MoneyInput id="v" value={value} onChange={setValue} /></Field>}
        <Field label="Dự án" htmlFor="pr"><Select id="pr" value={projectCode} options={projects} onChange={setProject} placeholder="Không gắn dự án" /></Field>
        {kind === 'CONTRACT' && <Field label="Soạn từ mẫu" htmlFor="t"><Select id="t" value={templateId} options={templates} onChange={pickTemplate} placeholder={templates.length ? 'Chọn mẫu' : 'Nhóm này chưa có mẫu ban hành'} /></Field>}
        <div className="md:col-span-2"><Field label="Bối cảnh, điểm cần lưu ý, hạn mong muốn" htmlFor="c"><Textarea id="c" rows={3} value={context} onChange={(e) => setContext(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Nội dung dự thảo" htmlFor="d"><Textarea id="d" rows={10} className="font-mono text-sm" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Dán nội dung, hoặc đính kèm tệp sau khi gửi" /></Field></div>
        <Checkbox checked={complex} onChange={setComplex}>Hợp đồng phức tạp (hạn 7 ngày làm việc)</Checkbox>
      </div>
    </DialogContent>
  );
}
