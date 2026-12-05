'use client';

import { api, Badge, Button, Card, confirm, Field, Input, PageHeader, Skeleton, Tabs, Textarea, useData } from '@home/ui';
import { ArrowLeft, FileDown, GitCompare, Loader2, Save, Send, Sparkles, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BULLETIN_TONE, BulletinBody, CompareTable, type BulletinDraft, type BulletinItem } from '@/lib/bulletins';
import { run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';
import type { Bulletin } from '../../[id]/bulletin-screen';

/** Legal spec v3 §1 «Quản lý bản tin»: write each text up, preview the issue as readers will see it, send it to the head. */
export function EditorScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: b, reload } = useData<Bulletin>(`/api/legal/bulletins/${id}`);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [title, setTitle] = useState('');
  const [intro, setIntro] = useState('');
  const [items, setItems] = useState<BulletinItem[]>([]);
  const [drafts, setDrafts] = useState<BulletinDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (b) { setTitle(b.title); setIntro(b.intro); setItems(b.items); setDrafts(b.drafts); setDirty(false); } }, [b]);
  if (!b) return <><PageHeader title="Quản lý bản tin" /><Skeleton className="h-96" /></>;
  if (!b.can.edit) return <><PageHeader title={b.title} /><Card className="p-6 text-sm">{b.statusLabel}. <Link className="text-link" href={`/ban-tin-phap-luat/${id}`}>Mở bản tin</Link></Card></>;
  const touch = () => setDirty(true);
  const setItem = (i: number, patch: Partial<BulletinItem>) => { setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x))); touch(); };
  const setDraft = (i: number, patch: Partial<BulletinDraft>) => { setDrafts((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x))); touch(); };
  const save = () => api(`/api/legal/bulletins/${id}`, { method: 'PUT', body: { title, intro, items, drafts } });
  const onSave = async () => { setBusy(true); if (await run(save, 'Đã lưu bản tin.')) { reload(); } setBusy(false); };
  const submit = async () => {
    setBusy(true);
    const ok = await run(async () => { if (dirty) await save(); await api(`/api/legal/bulletins/${id}/submit`, { method: 'POST' }); }, 'Đã gửi Trưởng phòng duyệt.');
    setBusy(false);
    if (ok) router.push('/ban-tin-phap-luat/quan-ly');
  };
  const compare = async (i: number) => {
    setBusy(true);
    if (await run(async () => { if (dirty) await save(); await api(`/api/legal/bulletins/${id}/items/${i}/compare`, { method: 'POST' }); }, 'Đã lập bảng so sánh. Kiểm lại từng dòng trước khi gửi duyệt.')) reload();
    setBusy(false);
  };
  const writeAi = async () => {
    setBusy(true);
    // Unsaved edits are kept first: the AI only fills what is still empty.
    if (await run(async () => { if (dirty) await save(); await api(`/api/legal/bulletins/${id}/ai`, { method: 'POST' }); }, 'Jessica đã viết phần còn trống. Đọc lại trước khi gửi duyệt.')) reload();
    setBusy(false);
  };
  const remove = async () => {
    if (!(await confirm(b.title, { title: 'Xoá bản tin nháp?', confirmLabel: 'Xoá', danger: true }))) return;
    if (await run(() => api(`/api/legal/bulletins/${id}`, { method: 'DELETE' }), 'Đã xoá.')) router.push('/ban-tin-phap-luat/quan-ly');
  };
  return (
    <>
      <PageHeader title={title || b.title} description={`${b.code} · ${items.length + drafts.length} văn bản`}
        actions={<div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push('/ban-tin-phap-luat/quan-ly')}><ArrowLeft />Quản lý bản tin</Button>
          <Button size="sm" variant="ghost" onClick={remove}><Trash2 />Xoá</Button>
          <Button size="sm" disabled={busy || !items.length} onClick={writeAi}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}Jessica viết bản tin</Button>
          <Button size="sm" onClick={() => window.open(`/api/legal/bulletins/${id}/docx`, '_blank')}><FileDown />Xuất Word</Button>
          <Button size="sm" disabled={busy || !dirty} onClick={onSave}><Save />Lưu</Button>
          <Button size="sm" variant="primary" disabled={busy || title.trim().length < 3 || !(items.length + drafts.length)} onClick={submit}><Send />Gửi duyệt</Button>
        </div>} />
      {b.returnNote && <p className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Trưởng phòng trả lại: {b.returnNote}</p>}
      <div className="mb-3 flex items-center gap-2"><Badge tone={BULLETIN_TONE[b.status]}>{b.statusLabel}</Badge>{b.correction && <Badge tone="warning">Đính chính: {b.correction}</Badge>}</div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'edit', label: 'Biên tập' }, { value: 'preview', label: 'Xem trước' }]} />
      {tab === 'preview' ? <div className="max-w-4xl"><BulletinBody intro={intro} items={items} drafts={drafts} correction={b.correction} /></div> : (
        <div className="flex max-w-4xl flex-col gap-4">
          <Card className="grid gap-3 p-4">
            <Field label="Tiêu đề" htmlFor="b-t"><Input id="b-t" value={title} onChange={(e) => { setTitle(e.target.value); touch(); }} /></Field>
            <Field label="Phần mở đầu" htmlFor="b-i"><Textarea id="b-i" rows={3} value={intro} onChange={(e) => { setIntro(e.target.value); touch(); }} /></Field>
          </Card>
          {items.map((m, i) => (
            <Card key={`${m.lawChangeId ?? m.lawId}-${i}`} className="grid gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm text-muted">{[m.number, m.title, m.effectiveOn && `hiệu lực ${vnDate(m.effectiveOn)}`].filter(Boolean).join(' · ')}</div>
                <Button size="icon" variant="ghost" aria-label="Bỏ khỏi bản tin" title="Bỏ khỏi bản tin" onClick={() => { setItems((xs) => xs.filter((_, j) => j !== i)); touch(); }}><X /></Button>
              </div>
              {m.lawId && <div className="flex flex-wrap items-center gap-2"><Button size="sm" disabled={busy} onClick={() => compare(i)}><GitCompare />{m.compare ? 'Lập lại bảng so sánh' : 'So sánh quy định cũ – mới'}</Button>{m.compare && <span className="text-xs text-muted">{m.compare.rows.length} dòng</span>}</div>}
              {m.compare && m.compare.rows.length > 0 && <CompareTable c={m.compare} />}
              <Field label="Tiêu đề mục" htmlFor={`h-${i}`}><Input id={`h-${i}`} value={m.headline} onChange={(e) => setItem(i, { headline: e.target.value })} /></Field>
              <Field label="Tóm tắt" htmlFor={`s-${i}`}><Textarea id={`s-${i}`} rows={3} value={m.summary} onChange={(e) => setItem(i, { summary: e.target.value })} /></Field>
              <Field label="Điểm mới (mỗi dòng một ý)" htmlFor={`p-${i}`}><Textarea id={`p-${i}`} rows={3} value={m.points.join('\n')} onChange={(e) => setItem(i, { points: e.target.value.split('\n') })} /></Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Tác động" htmlFor={`im-${i}`}><Textarea id={`im-${i}`} rows={2} value={m.impact} onChange={(e) => setItem(i, { impact: e.target.value })} /></Field>
                <Field label="Kiến nghị" htmlFor={`a-${i}`}><Textarea id={`a-${i}`} rows={2} value={m.advice} onChange={(e) => setItem(i, { advice: e.target.value })} /></Field>
                <Field label="Bộ phận lưu ý" htmlFor={`d-${i}`}><Textarea id={`d-${i}`} rows={2} value={m.departments} onChange={(e) => setItem(i, { departments: e.target.value })} /></Field>
              </div>
            </Card>
          ))}
          {drafts.length > 0 && <h3 className="text-lg font-semibold text-navy">Dự thảo đang lấy ý kiến</h3>}
          {drafts.map((d, i) => (
            <Card key={d.draftId} className="grid gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm text-muted">{[d.kind, d.agency, d.commentDue && `góp ý đến ${vnDate(d.commentDue)}`].filter(Boolean).join(' · ')}</div>
                <Button size="icon" variant="ghost" aria-label="Bỏ khỏi bản tin" title="Bỏ khỏi bản tin" onClick={() => { setDrafts((xs) => xs.filter((_, j) => j !== i)); touch(); }}><X /></Button>
              </div>
              <Field label="Tiêu đề mục" htmlFor={`dh-${i}`}><Input id={`dh-${i}`} value={d.headline} onChange={(e) => setDraft(i, { headline: e.target.value })} /></Field>
              <Field label="Tóm tắt" htmlFor={`ds-${i}`}><Textarea id={`ds-${i}`} rows={3} value={d.summary} onChange={(e) => setDraft(i, { summary: e.target.value })} /></Field>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
