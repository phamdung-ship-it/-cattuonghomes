'use client';

import { api, Button, DatePicker, Field, FilePicker, Input, Select, Sheet, SheetContent, SuggestInput, Textarea, toast, type Tone } from '@home/ui';
import { useState } from 'react';
import { run } from '@/lib/legal-office';

/** In-page anchor of an article: «Điều 76» → dieu-76. */
export const anchor = (label: string) => label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export const STATE_TONE: Record<string, Tone> = { IN_FORCE: 'success', NOT_YET: 'info', ENDED: 'neutral', UNKNOWN: 'warning' };

export interface LawForm {
  number: string; title: string; docType: string; issuer: string; issuedOn: string; validFrom: string; validTo: string; sourceUrl: string; note: string; text?: string;
  signer?: string; checkedSource?: string; checkedOn?: string; scope?: string; reliability?: string;
}

export const RELIABILITY: Record<string, string> = {
  ORIGINAL: 'Văn bản gốc', CHECKED: 'Đã đối chiếu', SECONDARY: 'Nguồn thứ cấp', MACHINE: 'Máy đọc — chưa duyệt', AI: 'Jessica suy luận', DIRECT: 'Nhập trực tiếp',
};
const CHECK_SOURCES = ['Công báo (congbao.chinhphu.vn)', 'Cơ sở dữ liệu quốc gia về VBQPPL (vbpl.vn)', 'Bản gốc có dấu'];

/** Marks every match of `term` in `text`, ignoring case. */
export function Marked({ text, term }: { text: string; term: string }) {
  const t = term.trim();
  if (t.length < 2) return <>{text}</>;
  const parts = text.split(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-warning/30 px-0.5 text-inherit">{p}</mark> : p))}</>;
}

/** «Lấy toàn văn từ tệp»: a Word, text or saved web page file fills the full-text box, so a long law is not pasted by hand. */
export function TextFromFile({ onText }: { onText: (text: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | null) => {
    setFile(f);
    if (!f) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', f);
      const r = await api<{ text: string; articles: number }>('/api/legal/laws/text-from-file', { method: 'POST', body: form });
      onText(r.text);
      toast.success(r.articles ? `Đã lấy ${r.articles} điều từ tệp.` : 'Đã lấy chữ từ tệp, chưa thấy dòng «Điều …».');
    } catch (e) {
      toast.error((e as Error).message);
      setFile(null);
    } finally {
      setBusy(false);
    }
  };
  return <FilePicker accept=".docx,.txt,.html,.htm" file={file} onChange={pick} disabled={busy} aria-label="Lấy toàn văn từ tệp" />;
}

/** Add or edit a document. On add, the full text pasted here is split into articles by the API. */
export function LawSheet({ initial, types, issuers, onClose, onSaved }: { initial: (LawForm & { id?: string }) | null; types: Record<string, string>; issuers?: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const blank: LawForm = { number: '', title: '', docType: '', issuer: '', issuedOn: '', validFrom: '', validTo: '', sourceUrl: '', note: '', text: '', signer: '', checkedSource: '', checkedOn: '', scope: '', reliability: 'DIRECT' };
  const [f, setF] = useState<LawForm>(initial ?? blank);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof LawForm) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const editing = !!initial?.id;
  const ok = f.number.trim().length >= 2 && f.title.trim().length >= 3 && !!f.docType;
  const save = async () => {
    setBusy(true);
    const payload = { ...f, issuedOn: f.issuedOn || null, validFrom: f.validFrom || null, validTo: f.validTo || null, checkedOn: f.checkedOn || null, text: editing ? undefined : f.text };
    let id = initial?.id ?? '';
    const done = await run(async () => {
      if (editing) await api(`/api/legal/laws/${id}`, { method: 'PATCH', body: payload });
      else id = (await api<{ id: string }>('/api/legal/laws', { method: 'POST', body: payload })).id;
    }, editing ? 'Đã lưu. Văn bản cần xác minh lại.' : 'Đã thêm văn bản.');
    setBusy(false);
    if (done) onSaved(id);
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={editing ? `Sửa ${initial?.number}` : 'Thêm văn bản pháp luật'} size="lg" footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Số hiệu" htmlFor="lw-no"><Input id="lw-no" value={f.number} onChange={(e) => set('number')(e.target.value)} placeholder="27/2023/QH15" /></Field>
          <Field label="Loại văn bản" htmlFor="lw-type"><Select id="lw-type" value={f.docType || undefined} options={Object.entries(types).map(([value, label]) => ({ value, label }))} onChange={set('docType')} /></Field>
          <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="lw-title"><Input id="lw-title" value={f.title} onChange={(e) => set('title')(e.target.value)} placeholder="Luật Nhà ở" /></Field></div>
          <Field label="Cơ quan ban hành" htmlFor="lw-iss"><SuggestInput id="lw-iss" value={f.issuer} options={issuers} onChange={set('issuer')} placeholder="Chọn hoặc ghi tên cơ quan" /></Field>
          <Field label="Người ký" htmlFor="lw-sg"><Input id="lw-sg" value={f.signer ?? ''} onChange={(e) => set('signer')(e.target.value)} /></Field>
          <Field label="Ngày ban hành" htmlFor="lw-on"><DatePicker id="lw-on" value={f.issuedOn} onChange={set('issuedOn')} clearable /></Field>
          <Field label="Có hiệu lực từ" htmlFor="lw-from"><DatePicker id="lw-from" value={f.validFrom} onChange={set('validFrom')} clearable /></Field>
          <Field label="Hết hiệu lực từ" htmlFor="lw-to"><DatePicker id="lw-to" value={f.validTo} onChange={set('validTo')} placeholder="Còn hiệu lực" clearable /></Field>
          <div className="sm:col-span-2"><Field label="Đường dẫn bản gốc" htmlFor="lw-url"><Input id="lw-url" value={f.sourceUrl} onChange={(e) => set('sourceUrl')(e.target.value)} placeholder="https://congbao.chinhphu.vn/…" /></Field></div>
          <Field label="Nguồn chính thức đã đối chiếu" htmlFor="lw-cs"><SuggestInput id="lw-cs" value={f.checkedSource ?? ''} options={CHECK_SOURCES} onChange={set('checkedSource')} /></Field>
          <Field label="Ngày đối chiếu" htmlFor="lw-co"><DatePicker id="lw-co" value={f.checkedOn ?? ''} onChange={set('checkedOn')} clearable /></Field>
          <Field label="Mức tin cậy" htmlFor="lw-rl"><Select id="lw-rl" value={f.reliability || 'DIRECT'} options={Object.entries(RELIABILITY).map(([value, label]) => ({ value, label }))} onChange={set('reliability')} /></Field>
          <div className="sm:col-span-2"><Field label="Phạm vi điều chỉnh" htmlFor="lw-sc"><Textarea id="lw-sc" rows={2} value={f.scope ?? ''} onChange={(e) => set('scope')(e.target.value)} /></Field></div>
          <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="lw-note"><Textarea id="lw-note" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
          {!editing && (
            <div className="sm:col-span-2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted">Lấy toàn văn từ bản Word (.docx), hoặc dán vào ô dưới</span><TextFromFile onText={set('text')} /></div>
              <Field label="Toàn văn" htmlFor="lw-text"><Textarea id="lw-text" rows={10} value={f.text} onChange={(e) => set('text')(e.target.value)} placeholder="Dán toàn văn từ Công báo hoặc bản Word. Mỗi dòng bắt đầu bằng «Điều …» thành một điều." /></Field>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
