'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DatePicker, Field, Input, MoneyInput, PageHeader, Skeleton, Textarea, useData } from '@home/ui';
import { ArrowLeft, FileDown, Printer, Save, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { printText, REVIEW_LABEL, REVIEW_TONE, run } from '@/lib/legal-office';

interface Tpl { id: string; code: string; name: string; version: number; group: string; groupLabel: string; kindLabel: string }
interface Fieldx { key: string; label: string }
interface Saved { id: string; code: string; title: string; values: Record<string, string>; template: Tpl; fields: Fieldx[]; text: string; review: { id: string; code: string; status: string } | null; canEdit: boolean }
interface Start { template: Tpl; fields: Fieldx[] }
interface TemplateBody { body: string }

/** Fields that usually run to several lines get a text area. */
const LONG = /dieu_khoan|tien_do|noi_dung|pham_vi|ghi_chu|dia_chi/;
const DATE = /^ngay_/;
const MONEY = /^(gia_tri|gia_ban|tong_gia|tien_coc|chiet_khau|thue_vat)$/;
/** Values are kept as they print: dates «dd/mm/yyyy», money «38.100.000». */
const toIso = (v: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const fromIso = (v: string) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '');
const toNumber = (v: string) => { const d = v.replace(/\D/g, ''); return d ? Number(d) : null; };

function FieldInput({ k, value, disabled, onChange }: { k: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const id = `dr-${k}`;
  if (DATE.test(k)) return <DatePicker id={id} value={toIso(value)} disabled={disabled} onChange={(v) => onChange(fromIso(v))} clearable />;
  if (MONEY.test(k)) return <MoneyInput id={id} value={toNumber(value)} disabled={disabled} onChange={(n) => onChange(n === null ? '' : n.toLocaleString('vi-VN'))} />;
  if (LONG.test(k)) return <Textarea id={id} rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  return <Input id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
}

/** Fill a template's fields and read the contract as it will print; unfilled fields stay marked until typed. */
export function DraftScreen({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const isNew = id === 'moi';
  const templateId = params.get('mau');
  const { data: saved, reload } = useData<Saved>(isNew ? null : `/api/legal/contract-drafts/${id}`);
  const { data: start } = useData<Start>(isNew && templateId ? `/api/legal/contract-drafts/template/${templateId}` : null);
  const tplId = saved?.template.id ?? start?.template.id ?? null;
  const { data: tplBody } = useData<TemplateBody>(tplId ? `/api/legal/templates/${tplId}` : null);
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (saved) { setTitle(saved.title); setValues(saved.values); } }, [saved]);
  useEffect(() => { if (start) setTitle((t) => t || start.template.name); }, [start]);
  const tpl = saved?.template ?? start?.template;
  const fields = saved?.fields ?? start?.fields ?? [];
  const editable = isNew || !!saved?.canEdit;
  const parts = useMemo(() => (tplBody?.body ?? '').split(/(\{\{\s*[a-z_]+\s*\}\})/g), [tplBody]);
  const filled = fields.filter((f) => values[f.key]?.trim()).length;
  if (!tpl || !tplBody) return <><PageHeader title="Soạn hợp đồng từ mẫu" /><Skeleton className="h-96" /></>;
  const text = parts.map((p) => { const k = /^\{\{\s*([a-z_]+)\s*\}\}$/.exec(p)?.[1]; return k ? values[k]?.trim() || p : p; }).join('');
  const save = async () => {
    setBusy(true);
    let newId = id;
    const ok = await run(async () => {
      if (isNew) newId = (await api<{ id: string }>('/api/legal/contract-drafts', { method: 'POST', body: { templateId: tpl.id, title, values } })).id;
      else await api(`/api/legal/contract-drafts/${id}`, { method: 'PATCH', body: { title, values } });
    }, 'Đã lưu.');
    setBusy(false);
    if (ok && isNew) router.replace(`/soan-hop-dong/${newId}`);
    else if (ok) reload();
  };
  const send = async () => {
    if (!(await confirm('Bản soạn sẽ khoá lại; Pháp chế nhận yêu cầu và trả ý kiến trong hạn rà soát.', { title: 'Gửi Pháp chế thẩm định?', confirmLabel: 'Gửi' }))) return;
    setBusy(true);
    const value = (values.gia_tri ?? '').replace(/\D/g, '');
    const ok = await run(async () => {
      await api(`/api/legal/contract-drafts/${id}`, { method: 'PATCH', body: { title, values } });
      const r = await api<{ id: string }>('/api/legal/reviews', { method: 'POST', body: { kind: 'CONTRACT', group: tpl.group, subject: title, partner: values.nha_thau || values.ten_khach || '', value: value || undefined, draft: text, templateId: tpl.id } });
      await api(`/api/legal/contract-drafts/${id}/review`, { method: 'POST', body: { reviewId: r.id } });
    }, 'Đã gửi Pháp chế.');
    setBusy(false);
    if (ok) reload();
  };
  const remove = async () => {
    if (!(await confirm('Xoá bản soạn này?', { confirmLabel: 'Xoá', danger: true }))) return;
    if (await run(() => api(`/api/legal/contract-drafts/${id}`, { method: 'DELETE' }), 'Đã xoá.')) router.push('/soan-hop-dong?tab=drafts');
  };
  return (
    <>
      <PageHeader
        title={saved ? `${saved.code} · ${saved.title}` : 'Soạn hợp đồng mới'}
        description={`${tpl.name} · phiên bản ${tpl.version} · ${tpl.groupLabel}`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push(isNew ? '/soan-hop-dong' : '/soan-hop-dong?tab=drafts')}><ArrowLeft />Danh sách</Button>
          <Button size="sm" onClick={() => printText(title, text)}><Printer />In, lưu PDF</Button>
          {!isNew && <Button size="sm" onClick={() => window.open(`/api/legal/contract-drafts/${id}/docx`, '_blank')}><FileDown />Tải Word</Button>}
          {editable && <Button size="sm" variant={isNew ? 'primary' : 'secondary'} disabled={busy || title.trim().length < 3} onClick={save}><Save />Lưu</Button>}
          {!isNew && saved?.canEdit && <Button size="sm" variant="primary" disabled={busy || filled < fields.length} title={filled < fields.length ? 'Điền đủ các ô trước khi gửi' : undefined} onClick={send}><Send />Gửi Pháp chế thẩm định</Button>}
          {!isNew && saved?.canEdit && <Button size="sm" variant="ghost" onClick={remove}><Trash2 />Xoá</Button>}
        </div>}
      />
      {saved?.review && (
        <div className="mb-3 flex items-center gap-2 text-sm">
          <Badge tone={REVIEW_TONE[saved.review.status]}>{REVIEW_LABEL[saved.review.status] ?? saved.review.status}</Badge>
          <Link href={`/ra-soat-phap-ly?id=${saved.review.id}`} className="text-primary hover:underline">Phiếu thẩm định {saved.review.code}</Link>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
        <Card>
          <CardHeader title={`Thông tin hợp đồng · ${filled}/${fields.length} ô`} />
          <CardContent>
            <div className="flex flex-col gap-3">
              <Field label="Tên hợp đồng" htmlFor="dr-title"><Input id="dr-title" value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} /></Field>
              {fields.map((f) => (
                <Field key={f.key} label={f.label} htmlFor={`dr-${f.key}`}>
                  <FieldInput k={f.key} value={values[f.key] ?? ''} disabled={!editable} onChange={(val) => setValues((v) => ({ ...v, [f.key]: val }))} />
                </Field>
              ))}
            </div>
          </CardContent>
        </Card>
        <div className="overflow-auto rounded-xl border border-border bg-white p-10 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] text-[15px] leading-7 text-black shadow-sm" style={{ fontFamily: "'Times New Roman', serif" }}>
          <div className="mx-auto max-w-[720px] whitespace-pre-wrap">
            {parts.map((p, i) => {
              const k = /^\{\{\s*([a-z_]+)\s*\}\}$/.exec(p)?.[1];
              if (!k) return <span key={i}>{p}</span>;
              const v = values[k]?.trim();
              return v ? <span key={i} className="bg-sky-100">{v}</span> : <span key={i} className="rounded bg-amber-200 px-1">{fields.find((f) => f.key === k)?.label ?? k}</span>;
            })}
          </div>
        </div>
      </div>
    </>
  );
}
