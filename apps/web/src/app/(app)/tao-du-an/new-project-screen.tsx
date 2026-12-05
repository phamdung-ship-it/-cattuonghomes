'use client';

import { api, Badge, Button, Card, CardContent, cn, DatePicker, Field, FilePicker, Input, PageHeader, SearchSelect, Select, Skeleton, toast } from '@home/ui';
import { Boxes, CalendarRange, ChevronRight, Diamond, ListTree, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { loadEntities } from '@/lib/catalog';
import { TRACK_LABEL, type Track } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

export interface TemplateSummary {
  code: string; name: string; months: number | null; source: string; active: boolean; projects: number; projectCodes?: string[];
  lines: number; milestones: number; lots: { code: string; name: string }[]; tracks: Partial<Record<Track, number>>;
}

/** The first day of next month: where a new plan usually starts. */
function nextMonth() {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** DA-02: a new project from a template: MD-01, the template's lots and plan, then phase A from its Concept file. */
export function NewProjectScreen() {
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [f, setF] = useState({ template: '', code: '', name: '', displayName: '', investorCode: null as string | null, location: '', t1On: nextMonth(), months: '' });
  const [investorLabel, setInvestorLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const pick = (code: string, all = templates ?? []) => {
    const t = all.find((x) => x.code === code);
    setF((x) => ({ ...x, template: code, months: t?.months ? String(t.months) : x.months }));
  };

  useEffect(() => {
    void api<TemplateSummary[]>('/api/templates').then((all) => { const active = all.filter((t) => t.active); setTemplates(active); if (active[0]) pick(active[0].code, active); }, (e: Error) => toast.error(e.message));
    void api<{ code: string | null }>('/api/projects/next-code').then((r) => r.code && setF((x) => ({ ...x, code: x.code || r.code! })), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const t = templates?.find((x) => x.code === f.template);

  async function create() {
    setBusy(true);
    try {
      await api('/api/projects', { method: 'POST', body: { code: f.code, name: f.name, displayName: f.displayName || null, investorCode: f.investorCode, location: f.location || null, t1On: f.t1On || undefined, months: f.months ? Number(f.months) : undefined, templateCode: f.template || undefined } });
      if (file) {
        const form = new FormData();
        form.append('file', file);
        // The project exists by now; a file that fails to load can be loaded again from «Quy trình theo bước».
        try {
          const r = await api<{ steps: number; review: number }>(`/api/concept/${f.code}/import?apply=1`, { method: 'POST', body: form });
          toast.success(`Đã tạo dự án ${f.code} và nạp ${r.steps} bước giai đoạn A`);
        } catch (e) {
          toast.error(`Đã tạo dự án ${f.code}, nhưng chưa nạp được tệp Concept: ${(e as Error).message}`);
        }
      } else toast.success(`Đã tạo dự án ${f.code} từ khuôn «${t?.name ?? ''}»`);
      // A full load, so the project picker in the header lists the new project too.
      window.location.assign(`/ke-hoach?project=${f.code}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Tạo dự án từ khuôn" actions={<Link href="/khuon-du-an" className="text-sm text-primary hover:underline">Quản lý khuôn</Link>} />
      <ScreenTabs />
      <ol className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
        {[
          ['1 · Chọn khuôn', !!f.template],
          ['2 · Thông tin dự án', f.code.length === 2 && !!f.name.trim() && !!f.t1On && !!f.months],
          ['3 · Nạp tệp Concept', !!file],
          ['4 · Kiểm tra và tạo', false],
        ].map(([label, done], i) => (
          <li key={label as string} className="flex items-center gap-1.5">
            {i > 0 && <ChevronRight className="size-4 text-muted" />}
            <span className={cn('rounded-full border px-3 py-1', done ? 'border-success/40 bg-success-soft text-success' : 'border-border text-muted')}>{label}</span>
          </li>
        ))}
      </ol>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <Field label="Khuôn dự án" htmlFor="template">
              {templates ? <Select id="template" value={f.template || undefined} options={templates.map((x) => ({ value: x.code, label: x.name }))} onChange={(v) => pick(v)} /> : <Skeleton className="h-10" />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
              <Field label="Mã dự án" htmlFor="code"><Input id="code" inputMode="numeric" maxLength={2} value={f.code} onChange={(e) => set('code', e.target.value.replace(/\D/g, ''))} /></Field>
              <Field label="Tên dự án" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="VD: Khu nhà ở xã hội Yên Trung" autoFocus /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tên thường gọi" htmlFor="display"><Input id="display" value={f.displayName} onChange={(e) => set('displayName', e.target.value)} placeholder="VD: Yên Trung" /></Field>
              <Field label="Chủ đầu tư" htmlFor="investor"><SearchSelect id="investor" value={f.investorCode} label={investorLabel} load={loadEntities} clearable onChange={(v, o) => { set('investorCode', v); setInvestorLabel(o?.label ?? ''); }} placeholder="Gõ tên pháp nhân…" /></Field>
            </div>
            <Field label="Địa điểm" htmlFor="location"><Input id="location" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="VD: Xã Tam Đa, tỉnh Bắc Ninh" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ngày bắt đầu dự án (tháng đầu tiên của kế hoạch)" htmlFor="t1"><DatePicker id="t1" value={f.t1On} onChange={(v) => set('t1On', v)} /></Field>
              <Field label="Tổng thời gian (tháng)" htmlFor="months"><Input id="months" inputMode="numeric" value={f.months} onChange={(e) => set('months', e.target.value.replace(/\D/g, ''))} placeholder="VD: 36" /></Field>
            </div>
            <Field label="Tệp Concept của dự án (.xlsx, nếu có)" htmlFor="concept">
              <FilePicker id="concept" accept=".xlsx" file={file} onChange={setFile} />
            </Field>
            <div className="flex justify-end">
              <Button variant="primary" loading={busy} disabled={f.code.length !== 2 || !f.name.trim() || !f.t1On || !f.months} onClick={create}>Tạo dự án</Button>
            </div>
          </CardContent>
        </Card>
        {t ? <TemplatePreview t={t} concept={!!file} /> : <Skeleton className="h-64" />}
      </div>
    </>
  );
}

/** What the chosen template lays down, so the choice is made knowing what comes with it. */
function TemplatePreview({ t, concept }: { t: TemplateSummary; concept: boolean }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold text-navy">{t.name}</h2>
            {t.source && <p className="text-sm text-muted">{t.source}</p>}
          </div>
          <Link href={`/khuon-du-an/${t.code}`} className="inline-flex shrink-0 items-center gap-1 text-sm text-primary hover:underline"><Pencil className="size-3.5" />Sửa khuôn</Link>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div className="flex flex-col gap-1"><dt className="flex items-center gap-1 text-muted"><CalendarRange className="size-3.5" />Thời gian</dt><dd className="font-semibold">{t.months ? `${t.months} tháng` : 'Chưa đặt'}</dd></div>
          <div className="flex flex-col gap-1"><dt className="flex items-center gap-1 text-muted"><ListTree className="size-3.5" />Dòng kế hoạch</dt><dd className="font-semibold">{t.lines}</dd></div>
          <div className="flex flex-col gap-1"><dt className="flex items-center gap-1 text-muted"><Diamond className="size-3.5" />Mốc</dt><dd className="font-semibold">{t.milestones}</dd></div>
        </dl>
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1 text-sm text-muted"><Boxes className="size-3.5" />Gói thầu tạo sẵn</h3>
          {t.lots.length
            ? <div className="flex flex-wrap gap-1.5">{t.lots.map((l) => <Badge key={l.code} tone="info" title={l.name}>{l.code} · {l.name}</Badge>)}</div>
            : <p className="text-sm">Chưa có gói: thêm ở màn Gói thầu sau khi tạo dự án.</p>}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm text-muted">Hệ thống sẽ sinh</h3>
          <ul className="flex flex-col gap-1 text-sm">
            <li>Giai đoạn A: {concept ? 'khối và bước kèm tình trạng, đọc từ tệp Concept' : 'nạp sau từ tệp Concept'}</li>
            <li>Giai đoạn B: {t.lots.length} gói × 7 chặng hồ sơ gói thầu</li>
            <li>Giai đoạn C: 5 khối kết thúc, neo vào mốc bàn giao và quyết toán</li>
            <li>Kế hoạch {t.lines} dòng, {t.milestones} mốc{t.months ? `, ${t.months} tháng` : ''}</li>
          </ul>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm text-muted">Dòng kế hoạch theo nhóm việc</h3>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {Object.entries(t.tracks).map(([k, n]) => <li key={k} className="flex justify-between"><span>{TRACK_LABEL[k as Track]}</span><span className="tabular-nums text-muted">{n}</span></li>)}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
