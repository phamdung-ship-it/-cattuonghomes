'use client';

import { api, Badge, Button, Card, cn, DataTable, fold, Input, PageHeader, RowAction, Sheet, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { CalendarClock, Check, ChevronLeft, CircleCheck, FileDown, FileWarning, Pencil, Plus, Search, TriangleAlert, Upload } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { FileLink } from '@/components/file-link';
import { dueText, ITEM_STATE, PAPER_FORM, partName, partOf, plusDays, sheetTitle, stageOf, STEP_STATUS, weekday, type Item, type PaperForm, type Plan } from '@/lib/legal-plan';
import { useProject, vnDate } from '@/lib/schedule';
import { ItemForm, PaperRow } from '../step-sheet';

const FILTERS = ['Tất cả', 'Còn thiếu', 'Quá hạn', 'Đến hạn 7 ngày', 'Hồ sơ bổ sung', 'Đã có', 'Hạn hôm nay'] as const;
const matches = (i: Item, f: number, today: string) => {
  switch (f) {
    case 1: return !i.ok && i.required;
    case 2: return i.state === 'OVERDUE';
    case 3: return i.state === 'TODAY' || i.state === 'SOON' || i.state === 'OVERDUE';
    case 4: return i.supplement;
    case 5: return i.ok;
    case 6: return !i.ok && i.due === today;
    default: return true;
  }
};
const STAGE_NAME = (g: string) => (g === 'III. Kết thúc xây dựng' ? 'III. Kết thúc dự án xây dựng' : g || 'Công việc khác');

function groupBySteps(items: Item[]) {
  const out: { id: string; name: string; seq: string | null; sheet: string | null; from: string | null; to: string | null; status: Item['stepStatus']; items: Item[] }[] = [];
  for (const i of items) {
    let s = out.find((x) => x.id === i.stepId);
    if (!s) out.push((s = { id: i.stepId, name: i.step, seq: i.seq, sheet: i.sheet, from: i.planStart, to: i.planEnd, status: i.stepStatus, items: [] }));
    s.items.push(i);
  }
  return out;
}

/** SCR-T5-24 «Checklist hồ sơ»: every paper of the plan, what is on file, missing, due and late, by step or by due date. */
export function ChecklistScreen() {
  const project = useProject();
  const base = project.code ? `/api/projects/${project.code}/legal-plan` : null;
  const { data, reload } = useData<Plan>(base);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(0);
  const [view, setView] = useState<'step' | 'date'>('step');
  const [adding, setAdding] = useState<{ stepId: string | null } | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const part = params.get('phan');
  const stepId = params.get('buoc');
  const go = (k: 'phan' | 'buoc', v: string | null) => { const n = new URLSearchParams(params); n.delete('phan'); n.delete('buoc'); if (v) n.set(k, v); router.replace(`${pathname}?${n}`, { scroll: false }); };

  const header = <PageHeader title="Checklist hồ sơ" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={base && <Button size="sm" disabled={!data?.items.some((i) => i.files.length)} onClick={() => { window.location.href = `${base}/export`; }}><FileDown />Xuất bộ hồ sơ</Button>} />;
  if (!data || !base) return <>{header}<Skeleton className="h-96" /></>;
  const t = data.today;
  const all = data.items.filter((i) => i.listed);
  if (!all.length) return <>{header}<Card className="p-6 text-sm text-muted">Chưa có danh mục hồ sơ. <Link className="text-primary hover:underline" href="/phap-ly/ke-hoach">Mở Kế hoạch pháp lý</Link></Card></>;
  const I = part ? all.filter((i) => partOf(i.sheet) === part) : all;
  const req = I.filter((i) => i.required);
  const have = req.filter((i) => i.ok).length;
  const overdue = req.filter((i) => i.state === 'OVERDUE').sort((a, b) => b.late - a.late);
  const dueToday = I.filter((i) => !i.ok && i.due === t);
  const soon = req.filter((i) => i.state === 'SOON');
  const waiting = I.filter((i) => i.supplement && !i.ok);
  const term = fold(q.trim());
  const rows = I.filter((i) => matches(i, filter, t) && (!term || fold(`${i.name} ${i.step} ${i.section ?? ''} ${i.sheet ?? ''} ${i.reason} ${i.requestedBy} ${i.files.map((f) => f.name).join(' ')}`).includes(term)));
  const busy = filter !== 0 || !!term;
  const card = (k: number) => () => setFilter((x) => (x === k ? 0 : k));
  const stepOptions = data.steps.filter((s) => s.status !== 'SKIPPED').map((s) => ({ value: s.id, label: `${s.seq ? `${s.seq}. ` : ''}${s.name}` }));
  const paper = (i: Item, withStep?: boolean) => <PaperRow key={i.id} i={i} canEdit={data.canEdit} base={base} onChanged={reload} showStep={withStep} />;
  const register = (L: Item[]) => <Register items={L} canEdit={data.canEdit} base={base} onChanged={reload} onEdit={setEditing} />;

  let body: React.ReactNode;
  if (!rows.length) body = <Card className="p-4 text-sm text-muted">{term ? `Không có hồ sơ khớp «${q.trim()}».` : filter === 6 ? `Hôm nay ${vnDate(t)} không có hồ sơ nào đến hạn.` : `Không có hồ sơ nào: ${FILTERS[filter]}.`}</Card>;
  else if (view === 'date') {
    const by = new Map<string, Item[]>();
    for (const i of rows) by.set(i.due ?? '9999', [...(by.get(i.due ?? '9999') ?? []), i]);
    body = [...by.keys()].sort().map((k) => {
      const L = by.get(k)!;
      return (
        <Card key={k} className="p-4">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="flex-1 text-sm font-semibold text-navy">{k === '9999' ? 'Chưa có hạn' : `${weekday(k)}, ${vnDate(k)}`}</h3>
            {k === t && <Badge tone="warning">Hôm nay</Badge>}{k !== '9999' && k < t && <Badge tone="danger">Đã qua</Badge>}
            <span className="text-xs text-muted">{L.filter((i) => !i.ok).length} còn thiếu / {L.length} hồ sơ</span>
          </div>
          {L.map((i) => paper(i, true))}
        </Card>
      );
    });
  } else if (stepId) {
    const G = groupBySteps(all.filter((i) => i.stepId === stepId));
    body = G.length ? G.map((s) => <StepBlock key={s.id} s={s} all={all} open canAdd={data.canEdit} onAdd={() => setAdding({ stepId: s.id })} register={register} />) : <Card className="p-4 text-sm text-muted">Công việc chưa có danh mục hồ sơ.</Card>;
  } else if (!part && !busy) {
    const parts = [...new Set(all.map((i) => partOf(i.sheet)))];
    body = (
      <div className="grid gap-3 md:grid-cols-2">
        {parts.map((p) => {
          const L = all.filter((i) => partOf(i.sheet) === p);
          const ok = L.filter((i) => i.ok).length;
          const late = L.filter((i) => i.state === 'OVERDUE').length;
          return (
            <button key={p} type="button" onClick={() => go('phan', p)} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-left shadow-card hover:bg-surface-2">
              <span className="text-lg font-semibold text-navy">{partName(p)}</span>
              <span className="text-sm">{new Set(L.map((i) => i.stepId)).size} công việc · <b>{ok}/{L.length}</b> hồ sơ đã có</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-success" style={{ width: `${L.length ? (ok / L.length) * 100 : 0}%` }} /></span>
              <span>{late ? <Badge tone="danger">{late} hồ sơ quá hạn</Badge> : <Badge tone="success">Không có hồ sơ quá hạn</Badge>}</span>
              <span className="text-sm text-primary">Xem trình tự công việc ›</span>
            </button>
          );
        })}
      </div>
    );
  } else if (!part) {
    let last: string | null | undefined;
    body = groupBySteps(rows).map((s) => {
      const h = s.sheet !== last ? <h2 className="mt-2 text-base font-semibold text-navy">{sheetTitle(s.sheet)}</h2> : null;
      last = s.sheet;
      return <div key={s.id} className="flex flex-col gap-2">{h}<StepBlock s={s} all={all} open canAdd={data.canEdit} onAdd={() => setAdding({ stepId: s.id })} register={register} /></div>;
    });
  } else {
    const steps = groupBySteps(rows);
    const stages = [...new Set(steps.map((s) => stageOf(s.sheet) || 'Công việc khác'))];
    body = stages.map((g) => {
      const S = steps.filter((s) => (stageOf(s.sheet) || 'Công việc khác') === g);
      const L = S.flatMap((s) => s.items);
      const late = L.filter((i) => i.state === 'OVERDUE').length;
      const ok = L.filter((i) => i.ok).length;
      return (
        <details key={g} className={cn('rounded-lg border bg-card shadow-card', late ? 'border-danger/40' : 'border-border')} open={busy || undefined}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3">
            <b className="flex-1 text-sm text-navy">{STAGE_NAME(g)}</b>
            {late ? <Badge tone="danger">{late} hồ sơ quá hạn</Badge> : ok === L.length ? <Badge tone="success">Đủ hồ sơ</Badge> : null}
            <span className="text-xs text-muted">{S.length} công việc · <b>{ok}/{L.length}</b> hồ sơ</span>
          </summary>
          <div className="flex flex-col gap-2 border-t border-border p-3">{S.map((s) => <StepBlock key={s.id} s={s} all={all} open={busy} canAdd={data.canEdit} onAdd={() => setAdding({ stepId: s.id })} register={register} />)}</div>
        </details>
      );
    });
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {(part || stepId) && (
          <Card className="flex flex-wrap items-center gap-3 p-3">
            <Button size="sm" variant="ghost" onClick={() => go('phan', null)}><ChevronLeft />Tất cả phần dự án</Button>
            {part ? <span className="text-sm"><b className="text-navy">{partName(part)}</b> <span className="text-muted">{new Set(I.map((i) => i.stepId)).size} công việc · {I.filter((i) => i.ok).length}/{I.length} hồ sơ đã có</span></span> : <span className="text-sm text-muted">Hồ sơ của một công việc</span>}
          </Card>
        )}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Hồ sơ đã có" value={`${have}/${req.length}`} hint={`${req.length ? Math.round((have / req.length) * 100) : 0}% hồ sơ bắt buộc`} icon={CircleCheck} tone="success" onClick={card(5)} active={filter === 5} />
          <StatCard label="Quá hạn" value={String(overdue.length)} hint="đã qua hạn mà chưa có" icon={TriangleAlert} tone={overdue.length ? 'danger' : 'success'} onClick={card(2)} active={filter === 2} />
          <StatCard label="Hạn hôm nay" value={String(dueToday.length)} hint={vnDate(t)} icon={CalendarClock} tone={dueToday.length ? 'warning' : 'success'} onClick={card(6)} active={filter === 6} />
          <StatCard label="Còn thiếu" value={String(req.length - have)} hint={`${soon.length} hồ sơ đến hạn trong 7 ngày (đến ${vnDate(plusDays(t, 7))})`} icon={FileWarning} tone="info" onClick={card(1)} active={filter === 1} />
        </div>
        {overdue.length > 0 && (
          <Card className="border-danger/40 bg-danger-soft p-4 text-sm">
            <b className="text-danger">Quá hạn — cần bổ sung ngay {overdue.length} hồ sơ</b>
            <ul className="mt-1 list-disc pl-5">{overdue.slice(0, 8).map((i) => <li key={i.id}>{i.name} <span className="text-text-2">· {i.step} · quá {i.late} ngày</span></li>)}{overdue.length > 8 && <li>… và {overdue.length - 8} hồ sơ khác</li>}</ul>
          </Card>
        )}
        {waiting.length > 0 && (
          <Card className="border-info/40 bg-info-soft p-4 text-sm">
            <b className="text-info">Đang chờ bổ sung {waiting.length} hồ sơ</b>
            <ul className="mt-1 list-disc pl-5">{waiting.slice(0, 8).map((i) => <li key={i.id}>{i.name} <span className="text-text-2">· {i.step} · lý do: {i.reason} · {i.startOn ? `${vnDate(i.startOn)} → ` : ''}hạn {vnDate(i.due)}</span></li>)}</ul>
          </Card>
        )}
        {dueToday.length > 0 && (
          <Card className="border-warning/40 bg-warning-soft p-4 text-sm">
            <b className="text-warning">Hôm nay {vnDate(t)} cần có {dueToday.length} hồ sơ</b>
            <ul className="mt-1 list-disc pl-5">{dueToday.map((i) => <li key={i.id}>{i.name} <span className="text-text-2">· {i.step}</span></li>)}</ul>
          </Card>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-80"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-faint" /><Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm hồ sơ, tên tệp, công việc, GPMB / DTXD…" aria-label="Tìm hồ sơ" /></div>
          {data.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding({ stepId })}><Plus />Lập hồ sơ bổ sung</Button>}
          <Tabs className="ml-auto" tabs={[{ value: 'step', label: 'Theo công việc' }, { value: 'date', label: 'Theo ngày' }]} value={view} onChange={setView} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc hồ sơ">
          {FILTERS.map((label, k) => <Button key={label} size="sm" variant={filter === k ? 'primary' : 'secondary'} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</Button>)}
        </div>
        {body}
      </div>
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ItemForm base={base} stepId={editing.stepId} item={editing} onDone={() => { setEditing(null); reload(); }} />}
      </Sheet>
      <Sheet open={!!adding} onOpenChange={(v) => !v && setAdding(null)}>
        {adding && <ItemForm base={base} stepId={adding.stepId} item={null} supplement steps={adding.stepId ? undefined : stepOptions} onDone={() => { setAdding(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function StepBlock({ s, all, open, canAdd, onAdd, register }: { s: ReturnType<typeof groupBySteps>[number]; all: Item[]; open?: boolean; canAdd: boolean; onAdd: () => void; register: (items: Item[]) => React.ReactNode }) {
  const mine = all.filter((i) => i.stepId === s.id);
  const ok = mine.filter((i) => i.ok).length;
  const late = mine.filter((i) => i.state === 'OVERDUE').length;
  return (
    <details className={cn('rounded-lg border bg-card', late ? 'border-danger/40' : 'border-border')} open={open || undefined}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
        <span className="min-w-0 flex-1"><b className="text-sm text-navy">{s.seq ? `${s.seq}. ` : ''}{s.name}</b> <span className="text-xs text-muted">{s.from || s.to ? `${vnDate(s.from)} → ${vnDate(s.to)}` : 'chưa có ngày'}</span></span>
        {late > 0 && <Badge tone="danger">{late} quá hạn</Badge>}
        <Badge tone={STEP_STATUS[s.status].tone}>{STEP_STATUS[s.status].label}</Badge>
        <span className="text-xs text-muted"><b>{ok}/{mine.length}</b> hồ sơ</span>
      </summary>
      <div className="border-t border-border px-3 pb-2">
        {register(s.items)}
        {canAdd && <Button className="mt-2" size="sm" variant="ghost" onClick={onAdd}><Plus />Lập hồ sơ bổ sung cho công việc này</Button>}
      </div>
    </details>
  );
}


const formCol = (k: PaperForm): Column<Item> => ({ id: k, header: PAPER_FORM[k], kind: 'status', filter: false, cell: (i) => (i.paperForm === k ? <Check className="size-4 text-success" aria-label={PAPER_FORM[k]} /> : null) });

/** Their «Danh mục hồ sơ» register: one row a paper, with its number, issuer, date and the form kept on file. */
function Register({ items, canEdit, base, onChanged, onEdit }: { items: Item[]; canEdit: boolean; base: string; onChanged: () => void; onEdit: (i: Item) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Item | null>(null);
  const upload = async (files: FileList | null) => {
    if (!target || !files?.length) return;
    try {
      for (const f of Array.from(files)) {
        const form = new FormData();
        form.set('ownerType', 'legalitem');
        form.set('ownerId', target.id);
        form.set('file', f);
        await api('/upload/files', { method: 'POST', body: form });
      }
      toast.success('Đã tải hồ sơ lên');
      onChanged();
    } catch (e) { toast.error((e as Error).message); } finally { if (picker.current) picker.current.value = ''; setTarget(null); }
  };
  const columns: Column<Item>[] = [
    { id: 'no', header: 'STT', kind: 'number', value: (i) => items.indexOf(i) + 1 },
    { id: 'name', header: 'Nội dung', wrap: true, cell: (i) => (
      <span className="flex flex-col gap-0.5">
        <span>{i.supplement && <Badge tone="info">Bổ sung</Badge>} {i.name}{!i.required && <span className="text-muted"> (nếu có)</span>}</span>
        {i.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} className="text-xs" />)}
      </span>
    ), value: (i) => i.name },
    { id: 'docNumber', header: 'Số VB', value: (i) => i.docNumber || null },
    { id: 'issuer', header: 'CQ ban hành', value: (i) => i.issuer || null },
    { id: 'issuedOn', header: 'Ngày tháng', kind: 'date', value: (i) => (i.issuedOn ? vnDate(i.issuedOn) : null) },
    formCol('ORIGINAL'), formCol('COPY'), formCol('PHOTO'), formCol('SCAN'),
    { id: 'note', header: 'Ghi chú', value: (i) => i.note || null },
    { id: 'state', header: 'Tình trạng', kind: 'status', filter: false, cell: (i) => <Badge tone={ITEM_STATE[i.state].tone}>{dueText(i, vnDate)}</Badge> },
    ...(canEdit ? [{ id: 'actions', header: '', kind: 'actions' as const, cell: (i: Item) => (
      <span className="flex justify-end">
        <RowAction label={i.files.length ? 'Thêm tệp' : 'Tải hồ sơ'} icon={<Upload />} onClick={() => { setTarget(i); picker.current?.click(); }} />
        <RowAction label="Sửa" icon={<Pencil />} onClick={() => onEdit(i)} />
      </span>
    ) }] : []),
  ];
  return (
    <>
      <input ref={picker} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
      {/* short list: the papers of one step. no search: the search box above the checklist filters these rows. */}
      {/* no export: the checklist has its own «Tải hồ sơ» download above. */}
      <DataTable noExport columns={columns} rows={items} rowKey={(i) => i.id} onRowClick={canEdit ? onEdit : undefined} emptyText="Chưa có hồ sơ" />
    </>
  );
}
