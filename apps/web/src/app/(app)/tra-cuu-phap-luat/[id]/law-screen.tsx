'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, SearchSelect, Select, Skeleton, Textarea, toast, useData } from '@home/ui';
import { ArrowLeft, DatabaseZap, ExternalLink, FileText, Link2, Loader2, Pencil, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Line, run, todayVn } from '@/lib/legal-office';
import { anchor, LawSheet, Marked, STATE_TONE, TextFromFile } from '@/lib/laws';
import { vnDate } from '@/lib/schedule';

interface Relation { id: string; way: 'ACTS' | 'AFFECTED'; kind: string; kindLabel: string; appliesFrom: string | null; note: string; other: { id: string; number: string; title: string } }
interface Law {
  on: string; canEdit: boolean; canVerify: boolean; id: string; number: string; title: string; docType: string; typeLabel: string; issuer: string;
  issuedOn: string | null; validFrom: string | null; validTo: string | null; sourceUrl: string; note: string; state: string; stateLabel: string;
  types: Record<string, string>; relationKinds: Record<string, string>; issuers: string[];
  signer: string; checkedSource: string; checkedOn: string | null; scope: string; reliability: string; reliabilityLabel: string;
  verified: boolean; verifiedAt: string | null; verifiedBy: string | null; createdBy: string | null;
  provisions: { id: string; label: string; heading: string; content: string }[]; relations: Relation[];
}

/** One law read article by article, with its state on the chosen day and the documents that amend or replace it. */
export function LawScreen({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [on, setOn] = useState(params.get('on') || todayVn());
  const [term, setTerm] = useState(params.get('q') ?? '');
  const [editing, setEditing] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [relating, setRelating] = useState(false);
  const [fetching, setFetching] = useState(false);
  const { data: d, reload } = useData<Law>(`/api/legal/laws/${id}?on=${on}`);
  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    return (d?.provisions ?? []).filter((p) => t.length < 2 || `${p.label} ${p.heading} ${p.content}`.toLowerCase().includes(t));
  }, [d, term]);
  const loaded = !!d;
  // The text arrives after the page, so the browser's own jump to #dieu-76 finds nothing; jump once it is there.
  useEffect(() => { if (loaded && window.location.hash) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'start' }); }, [loaded]);
  if (!d) return <><PageHeader title="Tra cứu pháp luật" /><Skeleton className="h-96" /></>;
  const verify = async () => (await run(() => api(`/api/legal/laws/${id}/verify`, { method: 'POST' }), 'Đã xác minh. Mọi người tra cứu được văn bản này.')) && reload();
  const remove = async () => {
    if (!(await confirm('Văn bản chưa xác minh sẽ bị xoá cùng toàn văn.', { title: `Xoá ${d.number}?`, confirmLabel: 'Xoá', danger: true }))) return;
    if (await run(() => api(`/api/legal/laws/${id}`, { method: 'DELETE' }), 'Đã xoá.')) router.push('/tra-cuu-phap-luat');
  };
  const fetchOriginal = async () => {
    setFetching(true);
    try {
      const r = await api<{ articles: number }>(`/api/legal/laws/${id}/from-gazette`, { method: 'POST' });
      toast.success(`Đã lấy bản gốc từ Công báo, tách ${r.articles} điều. Văn bản cần xác minh lại.`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setFetching(false);
  };
  const unrelate = async (r: Relation) => (await run(() => api(`/api/legal/law-relations/${r.id}`, { method: 'DELETE' }), 'Đã bỏ liên kết.')) && reload();
  return (
    <>
      <PageHeader
        title={d.number}
        description={d.title}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push('/tra-cuu-phap-luat')}><ArrowLeft />Danh sách</Button>
          <div className="w-44"><DatePicker value={on} onChange={(v) => setOn(v || todayVn())} placeholder="Áp dụng tại ngày" /></div>
          {d.canVerify && <Button size="sm" variant="primary" onClick={verify}><ShieldCheck />Xác minh</Button>}
          {d.canEdit && <Button size="sm" onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
          {d.canEdit && !d.verified && <Button size="sm" variant="ghost" onClick={remove}><Trash2 />Xoá</Button>}
        </div>}
      />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Thông tin" />
            <CardContent>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <Badge tone={STATE_TONE[d.state]}>{d.stateLabel}{on !== todayVn() ? ` ngày ${vnDate(on)}` : ''}</Badge>
                {d.verified ? <Badge tone="success">Đã xác minh</Badge> : <Badge tone="warning">Chưa xác minh</Badge>}
              </div>
              <Line label="Loại">{d.typeLabel}</Line>
              {d.issuer && <Line label="Cơ quan ban hành">{d.issuer}</Line>}
              <Line label="Ngày ban hành">{d.issuedOn ? vnDate(d.issuedOn) : '—'}</Line>
              <Line label="Có hiệu lực từ">{d.validFrom ? vnDate(d.validFrom) : 'Chưa rõ'}</Line>
              {d.validTo && <Line label="Hết hiệu lực từ">{vnDate(d.validTo)}</Line>}
              {d.signer && <Line label="Người ký">{d.signer}</Line>}
              <Line label="Mức tin cậy">{d.reliabilityLabel}</Line>
              {d.checkedSource && <Line label="Đối chiếu">{d.checkedSource}{d.checkedOn ? ` · ${vnDate(d.checkedOn)}` : ''}</Line>}
              {d.scope && <Line label="Phạm vi điều chỉnh"><span className="whitespace-pre-wrap">{d.scope}</span></Line>}
              {d.verified && <Line label="Xác minh">{d.verifiedBy} · {d.verifiedAt ? vnDate(d.verifiedAt.slice(0, 10)) : ''}</Line>}
              {d.sourceUrl && <a href={d.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"><ExternalLink className="size-4" />Bản gốc</a>}
              {d.note && <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{d.note}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Văn bản liên quan" actions={d.canEdit ? <Button size="sm" variant="ghost" onClick={() => setRelating(true)}><Link2 />Thêm</Button> : null} />
            <CardContent>
              {d.relations.length ? (
                <ul className="flex flex-col gap-2 text-sm">
                  {d.relations.map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs text-muted">{r.way === 'ACTS' ? `${r.kindLabel} văn bản` : `Bị ${r.kindLabel.toLowerCase()} bởi`}{r.appliesFrom ? ` · từ ${vnDate(r.appliesFrom)}` : ''}</div>
                        <Link href={`/tra-cuu-phap-luat/${r.other.id}?on=${on}`} className="font-medium text-primary hover:underline">{r.other.number}</Link>
                        <div className="truncate text-xs text-muted" title={r.other.title}>{r.other.title}</div>
                      </div>
                      {d.canEdit && <button type="button" aria-label={`Bỏ liên kết ${r.other.number}`} className="text-muted hover:text-danger" onClick={() => unrelate(r)}><X className="size-4" /></button>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">Chưa ghi văn bản sửa đổi, thay thế hay hướng dẫn.</p>}
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader
            title={`Toàn văn · ${d.provisions.filter((p) => p.label !== 'Phần mở đầu').length} điều`}
            actions={<div className="flex items-center gap-2">
              <div className="relative w-64"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" /><Input className="pl-8" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Tìm trong văn bản" aria-label="Tìm trong văn bản" /></div>
              {d.canEdit && <Button size="sm" variant="ghost" disabled={fetching} onClick={fetchOriginal}>{fetching ? <Loader2 className="animate-spin" /> : <DatabaseZap />}Lấy bản gốc từ Công báo</Button>}
              {d.canEdit && <Button size="sm" variant="ghost" onClick={() => setPasting(true)}><FileText />{d.provisions.length ? 'Thay toàn văn' : 'Dán toàn văn'}</Button>}
            </div>}
          />
          <CardContent>
            {term.trim().length >= 2 && shown.length > 0 && shown.length < d.provisions.length && (
              <div className="mb-3 flex items-center gap-2 text-sm text-muted">{shown.length}/{d.provisions.length} phần khớp «{term.trim()}»<Button size="sm" variant="ghost" onClick={() => setTerm('')}>Xem toàn văn</Button></div>
            )}
            {!d.provisions.length ? (
              <p className="text-sm text-muted">Chưa có toàn văn.{d.canEdit ? ' Bấm «Dán toàn văn» để thêm.' : ''}</p>
            ) : !shown.length ? (
              <p className="text-sm text-muted">Không có điều nào chứa «{term}».</p>
            ) : (
              <div className="flex flex-col divide-y divide-border">
                {shown.map((p) => (
                  <section key={p.id} id={anchor(p.label)} className="scroll-mt-20 py-3 first:pt-0">
                    <h3 className="font-semibold text-navy"><Marked text={p.label} term={term} />{p.heading && <>. <Marked text={p.heading} term={term} /></>}</h3>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6"><Marked text={p.content} term={term} /></p>
                  </section>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      {editing && (
        <LawSheet
          initial={{ id: d.id, number: d.number, title: d.title, docType: d.docType, issuer: d.issuer, issuedOn: d.issuedOn ?? '', validFrom: d.validFrom ?? '', validTo: d.validTo ?? '', sourceUrl: d.sourceUrl, note: d.note, signer: d.signer, checkedSource: d.checkedSource, checkedOn: d.checkedOn ?? '', scope: d.scope, reliability: d.reliability }}
          types={d.types}
          issuers={d.issuers}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); reload(); }}
        />
      )}
      {pasting && <PasteDialog id={id} replacing={!!d.provisions.length} onClose={() => setPasting(false)} onDone={() => { setPasting(false); reload(); }} />}
      {relating && <RelationDialog id={id} kinds={d.relationKinds} onClose={() => setRelating(false)} onDone={() => { setRelating(false); reload(); }} />}
    </>
  );
}

function PasteDialog({ id, replacing, onClose, onDone }: { id: string; replacing: boolean; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const articles = (text.match(/^\s*Điều\s+\d+/gimu) ?? []).length;
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/laws/${id}/text`, { method: 'PUT', body: { text } }), `Đã lưu ${articles} điều.`);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={replacing ? 'Thay toàn văn' : 'Dán toàn văn'} description={replacing ? 'Toàn văn cũ được thay hết; văn bản cần xác minh lại.' : 'Mỗi dòng bắt đầu bằng «Điều …» thành một điều.'} size="lg"
        footer={<Button variant="primary" disabled={busy || articles < 1} onClick={save}>{busy ? 'Đang lưu…' : articles ? `Lưu ${articles} điều` : 'Chưa thấy điều nào'}</Button>}>
        <div className="mb-2 flex justify-end"><TextFromFile onText={setText} /></div>
        <Textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} aria-label="Toàn văn" placeholder="Dán toàn văn từ Công báo hoặc bản Word" />
      </DialogContent>
    </Dialog>
  );
}

function RelationDialog({ id, kinds, onClose, onDone }: { id: string; kinds: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const [toId, setToId] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async (query: string) => {
    const r = await api<{ items: { id: string; number: string; title: string }[] }>(`/api/legal/laws?q=${encodeURIComponent(query)}`);
    return r.items.filter((x) => x.id !== id).slice(0, 20).map((x) => ({ value: x.id, label: `${x.number} · ${x.title}` }));
  };
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api(`/api/legal/laws/${id}/relations`, { method: 'POST', body: { toId, kind, appliesFrom: from || null } }), 'Đã thêm liên kết.');
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Văn bản này tác động tới" footer={<Button variant="primary" disabled={busy || !toId || !kind} onClick={save}>Thêm</Button>}>
        <div className="flex flex-col gap-3">
          <Field label="Cách tác động" htmlFor="rl-kind"><Select id="rl-kind" value={kind || undefined} options={Object.entries(kinds).map(([value, l]) => ({ value, label: l }))} onChange={setKind} /></Field>
          <Field label="Văn bản bị tác động" htmlFor="rl-to"><SearchSelect id="rl-to" value={toId} label={label} load={load} onChange={(v, o) => { setToId(v); setLabel(o?.label ?? null); }} placeholder="Tìm số hiệu hoặc tên" /></Field>
          <Field label="Áp dụng từ ngày" htmlFor="rl-from"><DatePicker id="rl-from" value={from} onChange={setFrom} clearable /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
