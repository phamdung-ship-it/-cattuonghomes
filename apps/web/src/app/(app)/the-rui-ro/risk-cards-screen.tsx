'use client';

import { Badge, Button, Card, CardContent, Dialog, DialogContent, Field, Input, PageHeader, SearchSelect, Select, Skeleton, StatCard, Textarea, api, useData, type Option, type Tone } from '@home/ui';
import { CircleCheck, Hourglass, Plus, ShieldAlert, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

interface CardRow {
  id: string; code: string; title: string; category: string; categoryLabel: string; description: string; rootCause: string; entityCode: string | null; status: string; statusLabel: string;
  likelihood: number | null; impact: number | null; level: string | null; levelLabel: string | null; mitigation: string; confirmedAt: string | null; confirmedBy: string | null; riskId: string | null;
  ai?: { level: string | null; levelLabel: string | null; likelihood: number | null; impact: number | null; reason: string };
  source: { kind: string; kindLabel: string; label: string; link: string | null } | null;
}
interface Data { canEdit: boolean; sources: Record<string, string>; categories: Record<string, string>; levels: Record<string, string>; statuses: Record<string, string>; entities: Option[]; items: CardRow[] }

const STATUS_TONE: Record<string, Tone> = { PROPOSED: 'warning', CONFIRMED: 'success', IN_PROGRESS: 'info', CLOSED: 'neutral', REJECTED: 'neutral' };
const LEVEL_TONE: Record<string, Tone> = { LOW: 'neutral', MEDIUM: 'info', HIGH: 'warning', CRITICAL: 'danger' };
const SCALE: Option[] = [{ value: '', label: 'Chưa đủ dữ liệu' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))];
const levelOf = (s: number) => (s >= 16 ? 'CRITICAL' : s >= 10 ? 'HIGH' : s >= 5 ? 'MEDIUM' : 'LOW');

/**
 * CTG One SCR-P05-09 «Thẻ rủi ro pháp lý»: each card shows the AI's suggestion and the person's confirmation side by side.
 * A card raised as a proposal turns into a risk of the Khối register only once its level is confirmed.
 */
export function RiskCardsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<Data>('/api/legal/risk-cards');
  const [filter, setFilter] = useState('');
  const [confirming, setConfirming] = useState<CardRow | null>(null);
  const [creating, setCreating] = useState(false);
  // From a period, a case or «Cảnh báo liên thông»: ?new=KIND:id&title=… opens a new card tied to that record.
  const seed = params.get('new');
  useEffect(() => { if (seed) setCreating(true); }, [seed]);
  if (!data) return <><PageHeader title="Thẻ rủi ro pháp lý" /><Skeleton className="h-96" /></>;
  const n = (s: string) => data.items.filter((c) => c.status === s).length;
  const pick = (s: string) => () => setFilter(filter === s ? '' : s);
  const rows = filter ? data.items.filter((c) => c.status === filter) : data.items;
  const state = async (c: CardRow, status: string, ok: string) => { if (await run(() => api(`/api/legal/risk-cards/${c.id}/state`, { method: 'POST', body: { status } }), ok)) reload(); };
  return (
    <>
      <PageHeader title="Thẻ rủi ro pháp lý" actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Lập thẻ rủi ro</Button> : undefined} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {data.canEdit && <StatCard label="Đề xuất — chưa xác nhận" value={String(n('PROPOSED'))} icon={Hourglass} tone="warning" onClick={pick('PROPOSED')} active={filter === 'PROPOSED'} />}
        <StatCard label="Đã xác nhận" value={String(n('CONFIRMED'))} icon={ShieldCheck} tone="success" onClick={pick('CONFIRMED')} active={filter === 'CONFIRMED'} />
        <StatCard label="Đang xử lý" value={String(n('IN_PROGRESS'))} icon={CircleCheck} tone="info" onClick={pick('IN_PROGRESS')} active={filter === 'IN_PROGRESS'} />
        <StatCard label="Rủi ro cao / nghiêm trọng đã xác nhận" value={String(data.items.filter((c) => ['CONFIRMED', 'IN_PROGRESS'].includes(c.status) && ['HIGH', 'CRITICAL'].includes(c.level ?? '')).length)} icon={ShieldAlert} tone="danger" />
      </div>
      {!rows.length && <Card><CardContent><p className="py-6 text-center text-sm text-muted">Chưa có thẻ rủi ro.</p></CardContent></Card>}
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((c) => (
          <Card key={c.id}>
            <CardContent>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">{c.code}</span>
                <Badge tone={STATUS_TONE[c.status]}>{c.statusLabel}</Badge>
                <span className="ml-auto text-xs text-muted">{c.entityCode ?? 'Toàn Khối'}</span>
              </div>
              <div className="font-medium text-navy">{c.title}</div>
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{c.description}</p>
              <div className="mt-1 text-xs text-muted">
                Nguồn: {c.source ? (c.source.link ? <Link className="text-primary hover:underline" href={c.source.link}>{c.source.kindLabel} · {c.source.label}</Link> : `${c.source.kindLabel} · ${c.source.label}`) : 'Ghi tay'} · Nhóm: {c.categoryLabel}
              </div>
              <div className={`mt-3 grid gap-2 ${c.ai ? 'sm:grid-cols-2' : ''}`}>
                {c.ai && (
                  <div className="rounded-lg bg-violet-soft p-2 text-sm">
                    <div className="flex items-center gap-1 text-xs font-medium text-violet"><Sparkles className="size-3.5" />AI gợi ý (chưa xác minh)</div>
                    {c.ai.level ? <div className="mt-1"><Badge tone={LEVEL_TONE[c.ai.level]}>{c.ai.levelLabel}</Badge> <span className="text-xs text-muted">Khả năng {c.ai.likelihood} · Tác động {c.ai.impact}</span>{c.ai.reason && <div className="text-xs text-muted">{c.ai.reason}</div>}</div> : <span className="text-xs text-muted">Chưa có gợi ý</span>}
                  </div>
                )}
                <div className="rounded-lg bg-surface-2 p-2 text-sm">
                  <div className="text-xs font-medium">Người xác nhận</div>
                  {c.confirmedAt && c.level ? (
                    <div className="mt-1">
                      <Badge tone={LEVEL_TONE[c.level]}>{c.levelLabel}</Badge> <span className="text-xs text-muted">Khả năng {c.likelihood ?? '—'} · Tác động {c.impact ?? '—'}</span>
                      {c.ai?.level && c.ai.level !== c.level && <span className="ml-1"><Badge tone="warning">Khác gợi ý AI</Badge></span>}
                      <div className="text-xs text-muted">{c.confirmedBy} · {vnDate(c.confirmedAt.slice(0, 10))}</div>
                      {c.mitigation && <div className="mt-1 text-xs">Biện pháp: {c.mitigation}</div>}
                    </div>
                  ) : <span className="text-xs text-muted">Chưa xác nhận</span>}
                </div>
              </div>
              {data.canEdit && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {c.status === 'PROPOSED' && <Button size="sm" variant="primary" onClick={() => setConfirming(c)}><ShieldCheck />Xác nhận mức</Button>}
                  {c.status === 'PROPOSED' && <Button size="sm" onClick={() => state(c, 'REJECTED', 'Đã bác bỏ thẻ')}><X />Bác bỏ</Button>}
                  {c.status === 'CONFIRMED' && <Button size="sm" onClick={() => state(c, 'IN_PROGRESS', 'Thẻ chuyển sang đang xử lý')}>Đang xử lý</Button>}
                  {['CONFIRMED', 'IN_PROGRESS'].includes(c.status) && <Button size="sm" onClick={() => state(c, 'CLOSED', 'Đã đóng thẻ')}>Đóng thẻ</Button>}
                  {c.riskId && <Button size="sm" variant="ghost" onClick={() => router.push('/so-rui-ro')}>Đã chuyển sang Sổ rủi ro</Button>}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      <Dialog open={!!confirming} onOpenChange={(v) => !v && setConfirming(null)}>
        {confirming && <ConfirmForm card={confirming} levels={data.levels} onDone={() => { setConfirming(null); reload(); }} />}
      </Dialog>
      <Dialog open={creating} onOpenChange={(v) => { if (!v) { setCreating(false); if (seed) router.replace('/the-rui-ro'); } }}>
        {creating && <NewCard data={data} seed={seed} seedTitle={params.get('title') ?? ''} onDone={() => { setCreating(false); router.replace('/the-rui-ro'); reload(); }} />}
      </Dialog>
    </>
  );
}

/** «Xác nhận mức»: likelihood × impact suggests the level, the confirmer may pick another; the AI's suggestion stays as it was. */
function ConfirmForm({ card, levels, onDone }: { card: CardRow; levels: Record<string, string>; onDone: () => void }) {
  const [f, setF] = useState({ likelihood: '', impact: '', level: '', mitigation: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => {
    const next = { ...x, [k]: v };
    if ((k === 'likelihood' || k === 'impact') && next.likelihood && next.impact && !x.level) next.level = levelOf(Number(next.likelihood) * Number(next.impact));
    return next;
  });
  const save = async () => {
    if (await run(() => api(`/api/legal/risk-cards/${card.id}/confirm`, { method: 'POST', body: { likelihood: f.likelihood ? Number(f.likelihood) : null, impact: f.impact ? Number(f.impact) : null, level: f.level, mitigation: f.mitigation } }), 'Đã xác nhận mức rủi ro, đã đưa vào Sổ rủi ro')) onDone();
  };
  return (
    <DialogContent title={`Xác nhận mức — ${card.code}`} description="Mức do người xác nhận chọn, lưu riêng, không ghi đè gợi ý AI. Thiếu căn cứ thì để khả năng, tác động là «Chưa đủ dữ liệu»." footer={<Button variant="primary" disabled={!f.level} onClick={save}><ShieldCheck />Xác nhận mức</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Khả năng (1–5)" htmlFor="cl"><Select id="cl" value={f.likelihood} options={SCALE} onChange={set('likelihood')} /></Field>
        <Field label="Tác động (1–5)" htmlFor="ci"><Select id="ci" value={f.impact} options={SCALE} onChange={set('impact')} /></Field>
        <div className="sm:col-span-2"><Field label="Mức rủi ro" htmlFor="cv"><Select id="cv" value={f.level} options={Object.entries(levels).map(([value, label]) => ({ value, label }))} onChange={set('level')} placeholder="Chọn mức" /></Field></div>
        <div className="sm:col-span-2"><Field label="Biện pháp xử lý" htmlFor="cm"><Textarea id="cm" rows={2} value={f.mitigation} onChange={(e) => set('mitigation')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

/** «Lập thẻ rủi ro pháp lý»: a proposal; never a verdict of breach before someone confirms it. */
function NewCard({ data, seed, seedTitle, onDone }: { data: Data; seed: string | null; seedTitle: string; onDone: () => void }) {
  const [kind, ref] = seed?.split(':') ?? [];
  const [f, setF] = useState({ title: seedTitle, category: '', description: '', rootCause: '', entityCode: '', sourceKind: kind ?? '', sourceId: ref ?? '', sourceLabel: seedTitle });
  const [sources, setSources] = useState<{ kind: string; refId: string; label: string }[]>([]);
  useEffect(() => { api<{ kind: string; refId: string; label: string }[]>('/api/legal/risk-cards/sources').then(setSources).catch(() => setSources([])); }, []);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const { sourceLabel: _l, ...body } = f;
    if (await run(() => api('/api/legal/risk-cards', { method: 'POST', body: { ...body, entityCode: f.entityCode || null, sourceKind: f.sourceKind || null, sourceId: f.sourceId || null } }), 'Đã lập thẻ rủi ro (Đề xuất — chờ xác nhận mức)')) onDone();
  };
  const loadSources = async (q: string) => sources.filter((s) => (!f.sourceKind || s.kind === f.sourceKind) && s.label.toLowerCase().includes(q.toLowerCase())).slice(0, 30).map((s) => ({ value: s.refId, label: s.label }));
  return (
    <DialogContent title="Lập thẻ rủi ro pháp lý" description="Thẻ lập ra ở trạng thái Đề xuất; chỉ thành Đã xác nhận khi có người xác nhận mức." size="lg"
      footer={<Button variant="primary" disabled={f.title.trim().length < 2 || !f.category || f.description.trim().length < 2} onClick={save}>Lập thẻ</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Tiêu đề" htmlFor="nt"><Input id="nt" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Nhóm rủi ro" htmlFor="nc"><Select id="nc" value={f.category} options={Object.entries(data.categories).map(([value, label]) => ({ value, label }))} onChange={set('category')} placeholder="Chọn nhóm" /></Field>
        <Field label="Pháp nhân" htmlFor="ne"><Select id="ne" value={f.entityCode} options={data.entities} onChange={set('entityCode')} placeholder="Toàn Khối" /></Field>
        <Field label="Loại hồ sơ nguồn" htmlFor="nk"><Select id="nk" value={f.sourceKind} options={Object.entries(data.sources).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, sourceKind: v, sourceId: '', sourceLabel: '' }))} placeholder="Ghi tay, không gắn hồ sơ" /></Field>
        <Field label="Hồ sơ nguồn" htmlFor="ns"><SearchSelect id="ns" value={f.sourceId || null} label={f.sourceLabel || null} load={loadSources} onChange={(v, o) => setF((x) => ({ ...x, sourceId: v ?? '', sourceLabel: o?.label ?? '' }))} disabled={!f.sourceKind} clearable /></Field>
        <div className="sm:col-span-2"><Field label="Nguyên nhân" htmlFor="nr"><Input id="nr" value={f.rootCause} onChange={(e) => set('rootCause')(e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Mô tả" htmlFor="nd"><Textarea id="nd" rows={3} value={f.description} onChange={(e) => set('description')(e.target.value)} /></Field></div>
        <p className="flex items-center gap-1 text-xs text-warning sm:col-span-2"><TriangleAlert className="size-3.5" />Không ghi kết luận vi phạm khi chưa có người xác nhận.</p>
      </div>
    </DialogContent>
  );
}
