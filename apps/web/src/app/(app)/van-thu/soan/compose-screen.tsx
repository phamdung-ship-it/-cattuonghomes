'use client';

import { api, Button, Checkbox, DatePicker, Field, Input, PageHeader, Select, Skeleton, Textarea, toast, useData } from '@home/ui';
import { ArrowLeft, Save, TriangleAlert } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { KIND_OPTIONS, regNo, REPLACE_MODE, RULE_KINDS, type LetterKind, type LetterRow, type ReplaceMode } from '@/lib/office';

const EMPTY = { kind: 'LETTER' as LetterKind, counterpart: '', subject: '', body: '', projectCode: '', entityCode: '', urgent: false, confidential: false, legalReview: false, replacesId: '', replaceMode: '' as ReplaceMode | '', effectiveOn: '' };
interface Similar { id: string; number: string; subject: string; kind: string; issuedOn: string }

/** QT-HC-01 step 3: a letter out written on its own page; the draft file and the submission follow on the letter's page. */
export function ComposeScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get('id');
  const reply = params.get('reply');
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects?all=1');
  const { data: entities } = useData<{ items: { code: string; name: string }[] }>('/api/legal-entities?size=100&active=true');
  const { data: source } = useData<LetterRow & { replyDraft?: string }>(id ? `/api/office/letters/${id}` : reply ? `/api/office/letters/${reply}` : null);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!source) return;
    if (id) setF({ kind: source.kind, counterpart: source.counterpart, subject: source.subject, body: source.body, projectCode: source.projectCode ?? '', entityCode: source.entityCode ?? '', urgent: source.urgent, confidential: source.confidential, legalReview: source.legalReview, replacesId: source.replacesId ?? '', replaceMode: source.replaceMode ?? '', effectiveOn: source.effectiveOn ?? '' });
    else setF({ ...EMPTY, body: source.replyDraft ?? '', counterpart: source.counterpart, subject: `V/v trả lời văn bản ${source.number || `số đến ${regNo(source)}`}`, projectCode: source.projectCode ?? '', urgent: source.urgent, confidential: source.confidential, legalReview: source.fromState });
  }, [source, id]);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const rule = RULE_KINDS.includes(f.kind);
  // Spec v3 §2.4: issued rules on the same subject are shown while the writer types, so a new rule names what it replaces.
  const [topic, setTopic] = useState('');
  useEffect(() => { const t = setTimeout(() => setTopic(f.subject.trim()), 500); return () => clearTimeout(t); }, [f.subject]);
  const { data: similar } = useData<Similar[]>(rule && topic.length > 5 ? `/api/office/letters-similar?q=${encodeURIComponent(topic)}${id ? `&except=${id}` : ''}` : null);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, projectCode: f.projectCode || null, entityCode: f.entityCode || null, replacesId: rule && f.replacesId ? f.replacesId : null, replaceMode: rule && f.replacesId ? f.replaceMode || null : null, effectiveOn: rule && f.effectiveOn ? f.effectiveOn : null, ...(reply && { replyToId: reply }), ...(id && source?.replyToId && { replyToId: source.replyToId }) };
      const target = id ? (await api(`/api/office/letters/${id}/out`, { method: 'PUT', body }), id) : (await api<{ id: string }>('/api/office/letters/out', { method: 'POST', body })).id;
      toast.success('Đã lưu dự thảo');
      router.push(`/van-thu/${target}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  if ((id || reply) && !source) return <><PageHeader title="Soạn văn bản đi" /><Skeleton className="h-96" /></>;
  return (
    <>
      <PageHeader
        title={id ? 'Sửa dự thảo' : reply ? 'Soạn văn bản trả lời' : 'Soạn văn bản đi'}
        description={reply && source ? `Trả lời ${source.counterpart}: ${source.subject}` : undefined}
        actions={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => router.back()}><ArrowLeft />Quay lại</Button>
            <Button size="sm" variant="primary" disabled={busy || !f.entityCode || f.counterpart.trim().length < 2 || f.subject.trim().length < 2 || (rule && !!f.replacesId && !f.replaceMode)} onClick={save}><Save />Lưu dự thảo</Button>
          </div>
        }
      />
      <div className="grid max-w-4xl gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
        <Field label="Loại văn bản" htmlFor="kd"><Select id="kd" value={f.kind} options={KIND_OPTIONS} onChange={(v) => set({ kind: v as LetterKind })} /></Field>
        <Field label="Pháp nhân ban hành" htmlFor="en"><Select id="en" value={f.entityCode} placeholder="Chọn pháp nhân" options={(entities?.items ?? []).map((e) => ({ value: e.code, label: e.name, hint: e.code }))} onChange={(v) => set({ entityCode: v })} /></Field>
        <Field label="Dự án" htmlFor="pj"><Select id="pj" value={f.projectCode} options={[{ value: '', label: 'Không thuộc dự án' }, ...(projects ?? []).map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]} onChange={(v) => set({ projectCode: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Nơi nhận" htmlFor="cp"><Input id="cp" value={f.counterpart} onChange={(e) => set({ counterpart: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="sj"><Input id="sj" placeholder="V/v …" value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field></div>
        {rule && (similar?.length || f.replacesId) ? (
          <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/5 p-3 sm:col-span-2">
            <div className="flex items-center gap-2 text-sm font-medium text-navy"><TriangleAlert className="size-4 text-warning" />Văn bản cùng chủ đề đang có hiệu lực</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3"><Field label="Văn bản này tác động lên" htmlFor="rp"><Select id="rp" value={f.replacesId} options={[{ value: '', label: 'Không thay thế văn bản nào' }, ...(similar ?? []).map((x) => ({ value: x.id, label: `${x.number} · ${x.subject}` })), ...(f.replacesId && !similar?.some((x) => x.id === f.replacesId) && source?.replacesId === f.replacesId ? [{ value: f.replacesId, label: 'Văn bản đã chọn' }] : [])]} onChange={(v) => set({ replacesId: v, replaceMode: v ? f.replaceMode || 'REPLACE' : '' })} /></Field></div>
              {f.replacesId && <Field label="Hình thức" htmlFor="rm"><Select id="rm" value={f.replaceMode} options={Object.entries(REPLACE_MODE).map(([value, label]) => ({ value, label }))} onChange={(v) => set({ replaceMode: v as ReplaceMode })} /></Field>}
              {f.replacesId && <Field label="Ngày hiệu lực" htmlFor="ef"><DatePicker id="ef" value={f.effectiveOn} onChange={(v) => set({ effectiveOn: v })} placeholder="Ngày phát hành" clearable /></Field>}
            </div>
          </div>
        ) : null}
        <div className="sm:col-span-2"><Field label="Nội dung" htmlFor="bd"><Textarea id="bd" rows={12} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field></div>
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <Checkbox checked={f.legalReview} onChange={(v) => set({ legalReview: v })}>Cần Pháp chế rà soát</Checkbox>
          <Checkbox checked={f.urgent} onChange={(v) => set({ urgent: v })}>Khẩn</Checkbox>
          <Checkbox checked={f.confidential} onChange={(v) => set({ confidential: v })}>Mật</Checkbox>
        </div>
      </div>
    </>
  );
}
