'use client';

import { api, Badge, Button, Card, CardContent, Checkbox, confirm, DataTable, Field, Input, MultiSelect, PageHeader, RecordSheet, SearchSelect, Select, Sheet, Skeleton, Tabs, toast, withRowActions, type Column, type Option } from '@home/ui';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { TRACK_LABEL, TRACK_OPTIONS, type Track } from '@/lib/schedule';

interface Line { key: string; name: string; track: Track; owner: string | null; days: number | null; startMonth: number | null; endMonth: number | null; after: string[]; milestone: boolean; lot: string | null; parent: string | null; condition: string | null }
interface Lot { code: string; name: string; scope: string; startMonth: number; endMonth: number }
interface Template { code: string; name: string; months: number | null; source: string; active: boolean; projects: number; lines: Line[]; lots: Lot[] }

const num = (v: string) => (v.trim() ? Number(v.replace(/\D/g, '')) : null);
const when = (l: Line) => (l.startMonth || l.endMonth ? `T${l.startMonth ?? l.endMonth}${l.endMonth && l.endMonth !== l.startMonth && !l.milestone ? `–T${l.endMonth}` : ''}` : null);

/** One template: its frame, the lots it brings and its plan lines, each edited on its own. */
export function TemplateScreen({ code, canEdit }: { code: string; canEdit: boolean }) {
  const router = useRouter();
  const [t, setT] = useState<Template | null>(null);
  const [tab, setTab] = useState<'lines' | 'lots'>('lines');
  const [line, setLine] = useState<Line | 'new' | null>(null);
  const [lot, setLot] = useState<Lot | 'new' | null>(null);
  const [q, setQ] = useState('');
  const [seats, setSeats] = useState<Option[]>([]);
  const [head, setHead] = useState({ name: '', months: '' });
  const load = useCallback(() => api<Template>(`/api/templates/${code}`).then((x) => { setT(x); setHead({ name: x.name, months: x.months ? String(x.months) : '' }); }, (e: Error) => toast.error(e.message)), [code]);
  useEffect(() => { load(); void api<{ code: string; title: string }[]>('/api/positions/options').then((p) => setSeats(p.map((s) => ({ value: s.code, label: s.title }))), () => undefined); }, [load]);

  const titles = useMemo(() => new Map(seats.map((s) => [s.value, s.label])), [seats]);
  const names = useMemo(() => new Map((t?.lines ?? []).map((l) => [l.key, l.name])), [t]);
  if (!t) return <Skeleton className="h-96" />;

  const save = (patch: Partial<Pick<Template, 'lines' | 'lots' | 'name' | 'months' | 'active'>>) => api(`/api/templates/${code}`, { method: 'PATCH', body: patch }).then(load);
  const shown = t.lines.filter((l) => !q || `${l.key} ${l.name}`.toLowerCase().includes(q.toLowerCase()));
  // Removing a line or a lot also removes what pointed at it, so the template stays whole.
  const dropLine = (key: string) => t.lines.filter((l) => l.key !== key).map((l) => ({ ...l, after: l.after.filter((k) => k !== key), parent: l.parent === key ? null : l.parent }));

  const ownKeys = t.lines.some((l) => l.key !== l.name);
  const lineColumns: Column<Line>[] = [
    ...(ownKeys ? [{ id: 'key', header: 'Mã', kind: 'code' as const, value: (l: Line) => l.key }] : []),
    { id: 'name', header: 'Dòng kế hoạch', cell: (l) => <span className="flex items-center gap-2">{l.parent && <span className="text-muted">↳</span>}{l.name}{l.milestone && <Badge tone="info">Mốc</Badge>}</span> },
    { id: 'track', header: 'Nhóm việc', value: (l) => TRACK_LABEL[l.track] },
    { id: 'lot', header: 'Gói', kind: 'code', value: (l) => l.lot },
    { id: 'owner', header: 'Vị trí phụ trách', value: (l) => (l.owner ? titles.get(l.owner) ?? l.owner : null) },
    { id: 'days', header: 'Ngày công', kind: 'number', value: (l) => l.days, cell: (l) => (!l.milestone && !l.days ? <Badge tone="warning">Cần nhập</Badge> : l.days) },
    { id: 'months', header: 'Tháng', kind: 'code', value: when },
    { id: 'after', header: 'Làm sau khi xong', value: (l) => (l.after.length ? l.after.map((k) => names.get(k) ?? k).join('; ') : null) },
  ];
  const lotColumns: Column<Lot>[] = [
    { id: 'code', header: 'Mã gói', kind: 'code', value: (l) => l.code },
    { id: 'name', header: 'Tên gói thầu', value: (l) => l.name },
    { id: 'scope', header: 'Phạm vi', value: (l) => l.scope || null },
    { id: 'months', header: 'Thời gian', kind: 'code', value: (l) => `T${l.startMonth}–T${l.endMonth}` },
  ];

  async function remove() {
    if (!(await confirm(`Xoá khuôn «${t!.name}»?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/templates/${code}`, { method: 'DELETE' }); toast.success('Đã xoá khuôn'); router.push('/khuon-du-an'); } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <>
      <PageHeader title={t.name} description={t.source || undefined} actions={<Link href="/khuon-du-an" className="text-sm text-primary hover:underline">Khuôn dự án</Link>} />
      <Card className="mb-4">
        <CardContent className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_10rem_auto_auto]">
          <Field label="Tên khuôn" htmlFor="t-name"><Input id="t-name" value={head.name} disabled={!canEdit} onChange={(e) => setHead((h) => ({ ...h, name: e.target.value }))} /></Field>
          <Field label="Thời gian (tháng)" htmlFor="t-months"><Input id="t-months" inputMode="numeric" value={head.months} disabled={!canEdit} onChange={(e) => setHead((h) => ({ ...h, months: e.target.value.replace(/\D/g, '') }))} placeholder="VD: 36" /></Field>
          <Checkbox checked={t.active} disabled={!canEdit} onChange={(v) => void save({ active: v })}>Đang dùng</Checkbox>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="primary" disabled={!head.name.trim() || (head.name === t.name && head.months === String(t.months ?? ''))} onClick={() => save({ name: head.name, months: num(head.months) }).then(() => toast.success('Đã lưu khuôn'), (e: Error) => toast.error(e.message))}>Lưu</Button>
              {t.projects === 0 && <Button variant="ghost" onClick={remove}><Trash2 />Xoá khuôn</Button>}
            </div>
          )}
        </CardContent>
      </Card>
      {(() => {
        const gaps = [
          !t.lots.length && 'chưa có gói thầu',
          t.lines.filter((l) => l.startMonth === null).length && `${t.lines.filter((l) => l.startMonth === null).length}/${t.lines.length} dòng chưa có tháng`,
          t.lines.filter((l) => !l.milestone && !l.days).length && `${t.lines.filter((l) => !l.milestone && !l.days).length} dòng chưa có ngày công`,
        ].filter(Boolean);
        return gaps.length > 0 && <p className="mb-3 text-sm text-warning">Khuôn còn thiếu: {gaps.join(', ')}.</p>;
      })()}
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'lines', label: 'Dòng kế hoạch', count: t.lines.length }, { value: 'lots', label: 'Gói thầu', count: t.lots.length }]} />
      {tab === 'lines' ? (
        <DataTable
          columns={withRowActions(lineColumns, canEdit, { onEdit: setLine, onDelete: (l) => save({ lines: dropLine(l.key) }), deleteQuestion: (l) => `Xoá dòng «${l.name}»?`, onDeleted: () => undefined })}
          rows={shown}
          rowKey={(l) => l.key}
          onRowClick={setLine}
          search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm mã hoặc tên dòng…' }}
          paging="local"
          actions={canEdit && <Button variant="primary" size="sm" onClick={() => setLine('new')}><Plus />Thêm dòng</Button>}
          emptyText="Khuôn chưa có dòng kế hoạch nào"
        />
      ) : (
        // short list: a project has a handful of lots, nine for Đại Hưng Phát
        <DataTable
          columns={withRowActions(lotColumns, canEdit, { onEdit: setLot, onDelete: (l) => save({ lots: t.lots.filter((x) => x.code !== l.code), lines: t.lines.map((x) => (x.lot === l.code ? { ...x, lot: null } : x)) }), deleteQuestion: (l) => `Xoá gói ${l.code} khỏi khuôn?`, onDeleted: () => undefined })}
          rows={t.lots}
          rowKey={(l) => l.code}
          onRowClick={setLot}
          actions={canEdit && <Button variant="primary" size="sm" onClick={() => setLot('new')}><Plus />Thêm gói</Button>}
          emptyText="Khuôn không tạo sẵn gói nào"
        />
      )}
      <Sheet open={!!line} onOpenChange={(v) => !v && setLine(null)}>
        {line && <LineForm row={line === 'new' ? null : line} t={t} seats={seats} readOnly={!canEdit}
          onSave={(next, old) => save({ lines: old ? t.lines.map((l) => (l.key === old ? next : { ...l, after: l.after.map((k) => (k === old ? next.key : k)), parent: l.parent === old ? next.key : l.parent })) : [...t.lines, next] })}
          onDone={() => setLine(null)} />}
      </Sheet>
      <Sheet open={!!lot} onOpenChange={(v) => !v && setLot(null)}>
        {lot && <LotForm row={lot === 'new' ? null : lot} t={t} readOnly={!canEdit}
          onSave={(next, old) => save({ lots: old ? t.lots.map((l) => (l.code === old ? next : l)) : [...t.lots, next], lines: old && old !== next.code ? t.lines.map((l) => (l.lot === old ? { ...l, lot: next.code } : l)) : t.lines })}
          onDone={() => setLot(null)} />}
      </Sheet>
    </>
  );
}

function LineForm({ row, t, seats, readOnly, onSave, onDone }: { row: Line | null; t: Template; seats: Option[]; readOnly: boolean; onSave: (l: Line, old: string | null) => Promise<unknown>; onDone: () => void }) {
  const fresh = () => { let n = t.lines.length + 1; while (t.lines.some((l) => l.key === `L${n}`)) n++; return `L${n}`; };
  const [f, setF] = useState<Line>(row ?? { key: fresh(), name: '', track: 'MANAGEMENT', owner: null, days: 20, startMonth: null, endMonth: null, after: [], milestone: false, lot: null, parent: null, condition: null });
  const set = <K extends keyof Line>(k: K, v: Line[K]) => setF((x) => ({ ...x, [k]: v }));
  const others = t.lines.filter((l) => l.key !== row?.key).map((l) => ({ value: l.key, label: `${l.key} · ${l.name}` }));
  return (
    <RecordSheet title={row ? row.name : 'Thêm dòng kế hoạch'} readOnly={readOnly} canSave={!!f.name.trim() && !!f.key.trim()} onSave={() => onSave({ ...f, days: f.milestone ? 0 : f.days }, row?.key ?? null)} saved="Đã lưu dòng" onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Field label="Mã dòng" htmlFor="l-key"><Input id="l-key" value={f.key} disabled={readOnly} onChange={(e) => set('key', e.target.value.trim())} /></Field>
        <Field label="Tên dòng" htmlFor="l-name"><Input id="l-name" value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} placeholder="VD: Xin giấy phép xây dựng" autoFocus={!row} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nhóm việc" htmlFor="l-track"><Select id="l-track" value={f.track} options={TRACK_OPTIONS} onChange={(v) => set('track', v as Track)} /></Field>
        <Field label="Vị trí phụ trách" htmlFor="l-owner"><Select id="l-owner" value={f.owner ?? '-'} options={[{ value: '-', label: 'Chưa giao' }, ...seats]} onChange={(v) => set('owner', v === '-' ? null : v)} /></Field>
      </div>
      <Checkbox checked={f.milestone} disabled={readOnly} onChange={(v) => set('milestone', v)}>Là mốc (không có thời lượng)</Checkbox>
      <div className="grid grid-cols-3 gap-3">
        {!f.milestone && <Field label="Ngày công" htmlFor="l-days"><Input id="l-days" inputMode="numeric" value={f.days ?? ''} disabled={readOnly} onChange={(e) => set('days', num(e.target.value))} placeholder="VD: 20" /></Field>}
        <Field label="Từ tháng (T)" htmlFor="l-from"><Input id="l-from" inputMode="numeric" value={f.startMonth ?? ''} disabled={readOnly} onChange={(e) => set('startMonth', num(e.target.value))} placeholder="Tự xếp" /></Field>
        <Field label="Đến tháng (T)" htmlFor="l-to"><Input id="l-to" inputMode="numeric" value={f.endMonth ?? ''} disabled={readOnly} onChange={(e) => set('endMonth', num(e.target.value))} placeholder="Tự xếp" /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gói thầu" htmlFor="l-lot"><Select id="l-lot" value={f.lot ?? '-'} options={[{ value: '-', label: 'Toàn dự án' }, ...t.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))]} onChange={(v) => set('lot', v === '-' ? null : v)} /></Field>
        <Field label="Nằm dưới dòng" htmlFor="l-parent">
          <SearchSelect id="l-parent" value={f.parent} label={others.find((o) => o.value === f.parent)?.label} clearable placeholder="Dòng gốc"
            load={async (s) => others.filter((o) => o.label.toLowerCase().includes(s.toLowerCase())).slice(0, 50)} onChange={(v) => set('parent', v)} />
        </Field>
      </div>
      <Field label="Chờ các dòng xong mới bắt đầu" htmlFor="l-after"><MultiSelect id="l-after" value={f.after} options={others} disabled={readOnly} onChange={(v) => set('after', v)} placeholder="Không chờ dòng nào" /></Field>
      {f.milestone && <Field label="Điều kiện đạt mốc" htmlFor="l-cond"><Input id="l-cond" value={f.condition ?? ''} disabled={readOnly} onChange={(e) => set('condition', e.target.value || null)} placeholder="VD: Lệnh khởi công đã duyệt" /></Field>}
    </RecordSheet>
  );
}

function LotForm({ row, t, readOnly, onSave, onDone }: { row: Lot | null; t: Template; readOnly: boolean; onSave: (l: Lot, old: string | null) => Promise<unknown>; onDone: () => void }) {
  const next = `G${String(t.lots.length + 1).padStart(2, '0')}`;
  const [f, setF] = useState({ code: row?.code ?? next, name: row?.name ?? '', scope: row?.scope ?? '', startMonth: String(row?.startMonth ?? 1), endMonth: String(row?.endMonth ?? (t.months ?? 12)) });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet title={row ? `${row.code} · ${row.name}` : 'Thêm gói vào khuôn'} readOnly={readOnly} canSave={!!f.code.trim() && !!f.name.trim() && !!f.startMonth && !!f.endMonth}
      onSave={() => onSave({ code: f.code.toUpperCase(), name: f.name, scope: f.scope, startMonth: Number(f.startMonth), endMonth: Number(f.endMonth) }, row?.code ?? null)} saved="Đã lưu gói" onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Field label="Mã gói" htmlFor="g-code"><Input id="g-code" value={f.code} disabled={readOnly} onChange={(e) => set('code', e.target.value.toUpperCase())} /></Field>
        <Field label="Tên gói thầu" htmlFor="g-name"><Input id="g-name" value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} placeholder="VD: Thi công nhà OXH-01" autoFocus={!row} /></Field>
      </div>
      <Field label="Phạm vi" htmlFor="g-scope"><Input id="g-scope" value={f.scope} disabled={readOnly} onChange={(e) => set('scope', e.target.value)} placeholder="VD: Móng, thân, hoàn thiện tòa OXH-01" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Từ tháng (T)" htmlFor="g-from"><Input id="g-from" inputMode="numeric" value={f.startMonth} disabled={readOnly} onChange={(e) => set('startMonth', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Đến tháng (T)" htmlFor="g-to"><Input id="g-to" inputMode="numeric" value={f.endMonth} disabled={readOnly} onChange={(e) => set('endMonth', e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
    </RecordSheet>
  );
}
