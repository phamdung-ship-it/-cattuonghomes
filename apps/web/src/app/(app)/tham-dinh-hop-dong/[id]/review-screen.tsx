'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, Dialog, DialogContent, Field, formatMoney, PageHeader, SearchSelect, Select, Skeleton, Tabs, Textarea, toast, useData, type Tone } from '@home/ui';
import { ArrowLeft, BadgeCheck, Check, FileDown, FileSignature, Loader2, RotateCcw, Save, Scale, Sparkles } from 'lucide-react';
import { Attachments } from '@/components/attachments';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Line, RESULT_LABEL, RESULT_OPTIONS, RISK_OPTIONS, run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';
import { SOURCE_TONE } from '../list-screen';

interface TextVersion { no: number; body: string; origin: 'SENT' | 'LEGAL' | 'SIGNED'; by: string | null; byName: string; at: string }
interface Finding { id: string; kind: 'DEVIATION' | 'RISK'; clause: string; template: string; draft: string; change: string | null; level: string | null; basis: string; suggestion: string; decision: string | null; note: string }
interface Obligation { id: string; kind: string; content: string; dueOn: string | null; owner: string; done: boolean }
interface Review {
  id: string; code: string; subject: string; status: string; statusLabel: string; reviewLabel: string; round: number; source: string; group: string; entity: string; partner: string; value: string | null;
  requestedBy: string; context: string; dueOn: string | null; template: { id: string; code: string; name: string; version: number } | null; opinion: string; result: string | null; risk: string | null;
  concludedBy: string; checklist: unknown[]; texts: TextVersion[]; findings: Finding[]; obligations: Obligation[]; rounds: { round: number; result: string | null; concludedAt: string | null; dueOn: string }[];
  labels: { change: Record<string, string>; level: Record<string, string>; decision: Record<string, string>; obligation: Record<string, string>; verdict: Record<string, string>; level3: Record<string, string> };
  threeWay: Partial<ThreeWay>; basisLaw: { id: string; number: string; title: string } | null; signedFiles: number;
  can: { edit: boolean; compare: boolean; decide: boolean; conclude: boolean; signed: boolean; ai: boolean };
}
interface ThreeRow { label: string; template: string | null; rule: string | null; contract: string | null; verdict: string; level: string; note: string }
interface ThreeWay { at: string; basis: string; mode: 'LAW' | 'CHECKLIST'; template: string | null; rows: ThreeRow[]; warnings: string[] }
const VERDICT_TONE: Record<string, Tone> = { OK: 'success', MISSING: 'danger', DIFFERENT: 'warning', AGAINST_RULE: 'danger', EXTRA: 'info' };
const LEVEL3_TONE: Record<string, Tone> = { NONE: 'neutral', LOW: 'info', MEDIUM: 'warning', HIGH: 'danger' };
const loadLaws = async (q: string) => (await api<{ items: { id: string; number: string; title: string }[] }>(`/api/legal/laws?q=${encodeURIComponent(q)}`)).items.slice(0, 30).map((l) => ({ value: l.id, label: `${l.number} · ${l.title}` }));
const ORIGIN: Record<string, string> = { SENT: 'Đơn vị gửi', LEGAL: 'Pháp chế chỉnh sửa', SIGNED: 'Bản đã ký' };
const LEVEL_TONE: Record<string, Tone> = { NONE: 'neutral', LOW: 'info', MEDIUM: 'warning', HIGH: 'danger', SEVERE: 'danger' };
const CHANGE_TONE: Record<string, Tone> = { ADDED: 'info', MISSING: 'danger', MODIFIED: 'warning' };

/**
 * SCR-P03-08: two panes. Left, the contract text with every saved version; right, what the review found against the template,
 * the risks with their legal basis, the duties after signing, and the rounds. Conclusion and approval are those of LG-02.
 */
export function IntegratedReviewScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: r, reload } = useData<Review>(`/api/legal/integrated-reviews/${id}`);
  const [pick, setPick] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [tab, setTab] = useState('deviations');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'more' | 'conclude' | 'signed' | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const current = r ? r.texts.find((t) => t.no === pick) ?? r.texts.at(-1) : undefined;
  useEffect(() => { if (current) setText(current.body); }, [current?.no, r]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!r) return <><PageHeader title="Thẩm định hợp đồng tích hợp" /><Skeleton className="h-96" /></>;
  const latest = !pick || pick === r.texts.at(-1)?.no;
  const editable = r.can.edit && latest;
  const saveText = async () => {
    setBusy(true);
    if (await run(() => api(`/api/legal/integrated-reviews/${id}/text`, { method: 'PUT', body: { body: text } }), 'Đã lưu phiên bản mới.')) { setPick(null); reload(); }
    setBusy(false);
  };
  const compare = async () => {
    setBusy(true);
    try {
      const x = await api<{ deviations: number; risks: number; warnings: string[] }>(`/api/legal/integrated-reviews/${id}/compare`, { method: 'POST' });
      setWarnings(x.warnings);
      toast.success(`Đã so mẫu: ${x.deviations} sai lệch, ${x.risks} rủi ro.`);
      setTab(x.deviations ? 'deviations' : 'risks');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const devs = r.findings.filter((f) => f.kind === 'DEVIATION');
  const risks = r.findings.filter((f) => f.kind === 'RISK');
  return (
    <>
      <PageHeader title={r.subject} description={`${r.code} · ${r.reviewLabel}`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push('/tham-dinh-hop-dong')}><ArrowLeft />Thẩm định hợp đồng tích hợp</Button>
          {r.can.compare && <Button size="sm" variant="primary" disabled={busy} onClick={compare}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}AI so mẫu</Button>}
          {r.can.conclude && <Button size="sm" onClick={() => setDialog('more')}><RotateCcw />Yêu cầu bổ sung</Button>}
          {r.can.conclude && <Button size="sm" onClick={() => setDialog('conclude')}><BadgeCheck />Kết luận, trình duyệt</Button>}
          {r.can.signed && <Button size="sm" onClick={() => setDialog('signed')}><FileSignature />Bản đã ký</Button>}
          <Button size="sm" onClick={() => window.open(`/api/legal/integrated-reviews/${id}/docx`, '_blank')}><FileDown />Tải Word</Button>
        </div>} />
      <Card className="mb-4">
        <CardContent className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
          <Line label="Trạng thái"><Badge tone={SOURCE_TONE[r.status]}>{r.statusLabel}</Badge> · vòng {r.round}</Line>
          <Line label="Nguồn">{r.source}</Line>
          <Line label="Loại">{r.group || '—'}</Line>
          <Line label="Pháp nhân">{r.entity || '—'}</Line>
          <Line label="Đối tác">{r.partner || '—'}</Line>
          <Line label="Giá trị">{r.value ? formatMoney(Number(r.value)) : '—'}</Line>
          <Line label="Người gửi">{r.requestedBy}</Line>
          <Line label="Hạn thẩm định">{vnDate(r.dueOn)}</Line>
          <Line label="Mẫu áp dụng">{r.template ? <Link className="text-link" href={`/thu-vien-mau?id=${r.template.id}`}>{r.template.code} · {r.template.name} (bản {r.template.version})</Link> : 'Không theo mẫu'}</Line>
          {r.context && <div className="sm:col-span-2 xl:col-span-3"><Line label="Mô tả yêu cầu"><span className="whitespace-pre-wrap">{r.context}</span></Line></div>}
          {r.opinion && <div className="sm:col-span-2 xl:col-span-3"><Line label={`Ý kiến · ${RESULT_LABEL[r.result ?? ''] ?? ''}`}><span className="whitespace-pre-wrap">{r.opinion}</span></Line></div>}
        </CardContent>
      </Card>
      {warnings.length > 0 && <div className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">{warnings.map((w) => <p key={w}>{w}</p>)}</div>}
      <div className={tab === 'three' ? 'grid gap-4' : 'grid gap-4 xl:grid-cols-2'}>
        <Card>
          <CardHeader title="Văn bản hợp đồng" actions={<div className="flex items-center gap-2">
            <div className="w-72"><Select aria-label="Phiên bản" value={String(current?.no ?? '')} options={r.texts.map((t) => ({ value: String(t.no), label: `Bản ${t.no} · ${ORIGIN[t.origin]} · ${t.byName} · ${new Date(t.at).toLocaleDateString('vi-VN')}` }))} onChange={(v) => setPick(Number(v))} /></div>
            {editable && <Button size="sm" variant="primary" disabled={busy || !text.trim() || text === current?.body} onClick={saveText}><Save />Lưu phiên bản</Button>}
          </div>} />
          <CardContent>
            {r.texts.length ? <Textarea aria-label="Văn bản hợp đồng" className="min-h-[560px] font-mono text-sm leading-relaxed" readOnly={!editable} value={text} onChange={(e) => setText(e.target.value)} /> : <p className="text-sm text-muted">Đơn vị chưa gửi văn bản.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'deviations', label: 'Sai lệch so với mẫu', count: devs.length }, { value: 'three', label: 'So sánh 3 nguồn', count: r.threeWay.rows?.length ?? 0 }, { value: 'risks', label: 'Rủi ro & căn cứ', count: risks.length }, { value: 'after', label: 'Sau ký', count: r.obligations.length }, { value: 'rounds', label: 'Nguồn & phiên bản', count: r.texts.length }]} />
            {tab === 'deviations' && <Findings list={devs} r={r} onDone={reload} empty={r.template ? 'Chưa so mẫu hoặc không có sai lệch.' : 'Hợp đồng không soạn từ mẫu.'} />}
            {tab === 'three' && <ThreeWayPanel r={r} onDone={reload} />}
            {tab === 'risks' && <Findings list={risks} r={r} onDone={reload} empty={r.can.ai ? 'Bấm «AI so mẫu» để rà rủi ro.' : 'Chưa cấu hình dịch vụ AI: Pháp chế ghi rủi ro trong ý kiến.'} />}
            {tab === 'after' && <Duties r={r} onDone={reload} />}
            {tab === 'rounds' && (
              <div className="flex flex-col gap-3 text-sm">
                {r.rounds.map((x) => <Line key={x.round} label={`Vòng ${x.round}`}>{x.result ? RESULT_LABEL[x.result] : 'Đang thẩm định'} · hạn {vnDate(x.dueOn)}{x.concludedAt ? ` · kết luận ${new Date(x.concludedAt).toLocaleDateString('vi-VN')}` : ''}</Line>)}
                <div className="border-t border-border pt-2">{r.texts.map((t) => <Line key={t.no} label={`Bản ${t.no}`}>{ORIGIN[t.origin]} · {t.byName} · {new Date(t.at).toLocaleString('vi-VN')}</Line>)}</div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'more' && <Conclude r={r} more onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'conclude' && <Conclude r={r} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'signed' && <Signed id={id} count={r.signedFiles} onDone={() => { setDialog(null); setTab('after'); reload(); }} />}
      </Dialog>
    </>
  );
}

function Findings({ list, r, onDone, empty }: { list: Finding[]; r: Review; onDone: () => void; empty: string }) {
  const decide = async (f: Finding, decision: string) => (await run(() => api(`/api/legal/integrated-reviews/${r.id}/findings/${f.id}`, { method: 'POST', body: { decision } }))) && onDone();
  if (!list.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      {list.map((f) => (
        <div key={f.id} className="rounded-md border border-border p-3 text-sm">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            {f.change && <Badge tone={CHANGE_TONE[f.change]}>{r.labels.change[f.change]}</Badge>}
            {f.level && <Badge tone={LEVEL_TONE[f.level]}>{r.labels.level[f.level]}</Badge>}
            {f.clause && <span className="font-medium text-navy">{f.clause}</span>}
            {f.decision && <Badge tone={f.decision === 'ACCEPT' ? 'success' : f.decision === 'REJECT' ? 'danger' : 'warning'}>{r.labels.decision[f.decision]}</Badge>}
          </div>
          {f.template && <p className="text-muted"><span className="font-medium">Mẫu:</span> {f.template}</p>}
          {f.draft && <p><span className="font-medium">{f.kind === 'RISK' ? 'Rủi ro' : 'Hợp đồng'}:</span> {f.draft}</p>}
          {f.basis && <p className="text-muted"><span className="font-medium">Căn cứ:</span> {f.basis}</p>}
          {f.suggestion && <p className="text-muted"><span className="font-medium">Đề xuất sửa:</span> {f.suggestion}</p>}
          {r.can.decide && (
            <div className="mt-2 flex gap-1">
              {Object.entries(r.labels.decision).map(([k, label]) => <Button key={k} size="sm" variant={f.decision === k ? 'primary' : 'secondary'} onClick={() => decide(f, k)}>{label}</Button>)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Duties({ r, onDone }: { r: Review; onDone: () => void }) {
  if (!r.obligations.length) return <p className="text-sm text-muted">Lưu «Bản đã ký» để hệ thống đọc các nghĩa vụ có thời hạn.</p>;
  const toggle = async (o: Obligation) => (await run(() => api(`/api/legal/integrated-reviews/${r.id}/obligations/${o.id}/done`, { method: 'POST' }))) && onDone();
  return (
    <div className="flex flex-col gap-2 text-sm">
      {r.obligations.map((o) => (
        <div key={o.id} className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
          <div><Badge tone={o.done ? 'success' : 'info'}>{r.labels.obligation[o.kind] ?? o.kind}</Badge> <span className="font-medium">{vnDate(o.dueOn)}</span><p className="mt-1">{o.content}</p></div>
          <Button size="sm" variant={o.done ? 'primary' : 'secondary'} onClick={() => toggle(o)}><Check />{o.done ? 'Đã xong' : 'Đánh dấu xong'}</Button>
        </div>
      ))}
    </div>
  );
}

function Conclude({ r, more, onDone }: { r: Review; more?: boolean; onDone: () => void }) {
  const [result, setResult] = useState(more ? 'NOT_OK' : r.result ?? 'OK');
  const [risk, setRisk] = useState(r.risk ?? 'MEDIUM');
  const [opinion, setOpinion] = useState(r.opinion);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    if (await run(() => api(`/api/legal/reviews/${r.id}/conclude`, { method: 'POST', body: { result, risk, opinion, checklist: r.checklist } }), result === 'OK' ? 'Đã trình duyệt ý kiến pháp lý.' : 'Đã trả đơn vị bổ sung.')) onDone();
    setBusy(false);
  };
  return (
    <DialogContent title={more ? 'Yêu cầu đơn vị bổ sung' : 'Kết luận thẩm định'} size="lg" footer={<Button variant="primary" disabled={busy || opinion.trim().length < 5} onClick={save}>{result === 'OK' ? 'Trình duyệt' : 'Gửi yêu cầu bổ sung'}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {!more && <Field label="Kết luận" htmlFor="c-r"><Select id="c-r" value={result} options={RESULT_OPTIONS} onChange={setResult} /></Field>}
        <Field label="Mức rủi ro" htmlFor="c-k"><Select id="c-k" value={risk} options={RISK_OPTIONS} onChange={setRisk} /></Field>
        <div className="sm:col-span-2"><Field label={more ? 'Nội dung cần bổ sung' : 'Ý kiến pháp lý, đề xuất sửa'} htmlFor="c-o"><Textarea id="c-o" rows={6} value={opinion} onChange={(e) => setOpinion(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function Signed({ id, count, onDone }: { id: string; count: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState(count);
  const read = async () => {
    setBusy(true);
    try {
      const x = await api<{ no: number | null; obligations: number | null; note: string | null }>(`/api/legal/integrated-reviews/${id}/signed-file`, { method: 'POST', body: {} });
      if (x.note) toast.success(x.note);
      else toast.success(`Đã lưu bản chính thức · ${x.obligations} nghĩa vụ đề xuất.`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <DialogContent title="Bản đã ký" description="Tải bản đã ký lên (Word, PDF hoặc ảnh scan). Bản Word được đọc để lập phiên bản chính thức và các nghĩa vụ sau ký." size="lg"
      footer={<Button variant="primary" disabled={busy || !files} onClick={read}>{busy && <Loader2 className="animate-spin" />}Lưu bản chính thức</Button>}>
      <Attachments ownerType="legalsigned" ownerId={id} canEdit onChange={() => setFiles((n) => n + 1)} />
    </DialogContent>
  );
}

function ThreeWayPanel({ r, onDone }: { r: Review; onDone: () => void }) {
  const [basis, setBasis] = useState<string | null>(r.basisLaw?.id ?? null);
  const [busy, setBusy] = useState(false);
  const t = r.threeWay;
  const go = async () => {
    setBusy(true);
    if (await run(() => api(`/api/legal/integrated-reviews/${r.id}/three-way`, { method: 'POST', body: { basisLawId: basis } }), 'Đã lập bảng so sánh 3 nguồn.')) onDone();
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      {r.can.compare && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-72 flex-1"><Field label="Văn bản căn cứ (mẫu theo quy định)" htmlFor="tw-b"><SearchSelect id="tw-b" value={basis} label={r.basisLaw ? `${r.basisLaw.number} · ${r.basisLaw.title}` : null} load={loadLaws} onChange={(v) => setBasis(v)} placeholder="Không chọn: dùng checklist pháp lý" clearable /></Field></div>
          <Button variant="primary" disabled={busy} onClick={go}>{busy ? <Loader2 className="animate-spin" /> : <Scale />}{t.rows ? 'So sánh lại' : 'So sánh 3 nguồn'}</Button>
        </div>
      )}
      {!t.rows ? <p className="text-muted">Chưa lập bảng. Chọn văn bản căn cứ (nếu có) rồi bấm «So sánh 3 nguồn».</p> : (
        <>
          <p className="text-muted">Cột giữa: {t.basis}{t.mode === 'CHECKLIST' ? ' (không phải mẫu)' : ''} · lập lúc {new Date(t.at!).toLocaleString('vi-VN')}</p>
          {t.warnings && t.warnings.length > 0 && <div className="rounded-md bg-warning-soft px-3 py-2 text-warning">{t.warnings.map((w) => <p key={w}>{w}</p>)}</div>}
          {/* short list: the clauses of one contract */}
          <DataTable
            rows={t.rows}
            rowKey={(x) => `${x.label}${x.rule ?? ''}`}
            emptyText="Không có điều khoản"
            columns={[
              { id: 'label', header: 'Điều khoản', value: (x) => x.label },
              { id: 'tpl', header: 'Mẫu CTG', wrap: true, cell: (x) => <span className="line-clamp-6 whitespace-pre-line">{x.template ?? '—'}</span> },
              { id: 'rule', header: t.mode === 'CHECKLIST' ? 'Checklist pháp lý' : 'Theo quy định', cell: (x) => <span className="line-clamp-6 whitespace-pre-line">{x.rule ?? '—'}</span> },
              { id: 'ct', header: 'Hợp đồng người gửi', wrap: true, cell: (x) => <span className="line-clamp-6 whitespace-pre-line">{x.contract ?? '—'}</span> },
              { id: 'v', header: 'Đánh giá', kind: 'status', value: (x) => r.labels.verdict[x.verdict], cell: (x) => <div className="flex flex-col items-start gap-1"><Badge tone={VERDICT_TONE[x.verdict]}>{r.labels.verdict[x.verdict]}</Badge><Badge tone={LEVEL3_TONE[x.level]}>{r.labels.level3[x.level]}</Badge></div> },
              { id: 'note', header: 'Ghi chú', value: (x) => x.note },
            ]}
          />
        </>
      )}
    </div>
  );
}
