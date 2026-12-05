'use client';

import { api, Button, cn, Field, Input, Select } from '@home/ui';
import { List, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

const UNITS = ['m³', 'm²', 'm', 'md', 'km', 'tấn', 'kg', 'cái', 'chiếc', 'bộ', 'cọc', 'tim', 'điểm', 'lít', 'công', 'ca máy', 'gói'];
const OTHER = '__other';

/** Units picked from the usual list so «m3», «m³» and «M3» do not become three units; anything else is typed. */
export function UnitField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [typing, setTyping] = useState(!!value && !UNITS.includes(value));
  if (disabled) return <Input id={id} disabled value={value} />;
  return typing ? (
    <div className="flex gap-1.5">
      <Input id={id} autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Đơn vị" />
      <Button size="icon" variant="ghost" aria-label="Chọn từ danh sách" onClick={() => { setTyping(false); onChange(''); }}><List /></Button>
    </div>
  ) : (
    <Select id={id} value={value || undefined} options={[...UNITS.map((u) => ({ value: u, label: u })), { value: OTHER, label: 'Khác…' }]} onChange={(v) => (v === OTHER ? (setTyping(true), onChange('')) : onChange(v))} placeholder="Chọn" />
  );
}

export interface EquipmentRow { machineCode: string; name: string; quantity: string; unit: string }
interface SiteMachine { code: string; name: string; unit: string }
export const blankEquipment = (): EquipmentRow => ({ machineCode: '', name: '', quantity: '1', unit: '' });

/** The paper form's 2.2 table: each row a machine from «Máy thi công», how many, its unit. Typed only while that list is empty. */
export function EquipmentField({ rows, onChange }: { rows: EquipmentRow[]; onChange: (rows: EquipmentRow[]) => void }) {
  const [machines, setMachines] = useState<SiteMachine[]>();
  useEffect(() => {
    void api<{ items: SiteMachine[] }>('/api/site-machines?active=true&size=100').then((p) => setMachines(p.items), () => setMachines([]));
  }, []);
  const set = (i: number, patch: Partial<EquipmentRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const options = (machines ?? []).map((m) => ({ value: m.code, label: m.name }));
  const typed = machines?.length === 0;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_5rem_6rem_auto] gap-2">
          {typed
            ? <Input aria-label="Tên máy, thiết bị" value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Tên máy, thiết bị" />
            : <Select value={r.machineCode || undefined} options={options} onChange={(v) => set(i, { machineCode: v, unit: machines?.find((m) => m.code === v)?.unit ?? '' })} placeholder="Chọn máy, thiết bị" />}
          <Input aria-label="Số lượng" inputMode="numeric" className="text-right" value={r.quantity} onChange={(e) => set(i, { quantity: e.target.value.replace(/\D/g, '') })} placeholder="SL" />
          {typed ? <UnitField id={`eq-unit-${i}`} value={r.unit} onChange={(v) => set(i, { unit: v })} /> : <Input aria-label="Đơn vị" disabled value={r.unit} placeholder="Đơn vị" />}
          <Button size="icon" variant="ghost" aria-label="Bỏ dòng" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>
      ))}
      <div><Button size="sm" disabled={!machines} onClick={() => onChange([...rows, blankEquipment()])}><Plus />Thêm máy, thiết bị</Button></div>
    </div>
  );
}

/** A pick among a few answers shown side by side; picking the chosen one again clears it. */
export function Segmented({ id, label, value, options, onChange }: { id?: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div id={id} role="radiogroup" aria-label={label} className="inline-flex w-fit rounded-md border border-border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(value === o.value ? '' : o.value)}
          className={cn('rounded px-3 py-1 text-sm font-medium', value === o.value ? 'bg-primary-soft text-primary' : 'text-muted hover:text-navy')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface Places { works: { code: string; name: string }[]; used: string[] }

/**
 * «Công trình · vị trí trên công trình»: the work is picked from the project's structure and the place
 * offers the ones already used on it, so a log and an acceptance request name the same spot the same way.
 */
export function PlaceField({ project, lot, value, onChange }: { project: string; lot: string; value: string; onChange: (v: string) => void }) {
  const [places, setPlaces] = useState<Places>({ works: [], used: [] });
  const [work, setWork] = useState('');
  const [spot, setSpot] = useState('');
  const list = useId();
  useEffect(() => {
    void api<Places>(`/api/site-logs/places?project=${project}&lot=${lot}`).then(setPlaces, () => setPlaces({ works: [], used: [] }));
  }, [project, lot]);
  // A value set from outside (prefilled from a log) is split back into its two parts once the works are known.
  useEffect(() => {
    if (value === (work ? `${work} · ${spot}` : spot)) return;
    const hit = places.works.find((w) => value.startsWith(`${w.name} · `));
    setWork(hit?.name ?? '');
    setSpot(hit ? value.slice(hit.name.length + 3) : value);
  }, [value, places.works]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (w: string, s: string) => { setWork(w); setSpot(s); onChange(w ? (s.trim() ? `${w} · ${s}` : w) : s); };
  const prefix = work ? `${work} · ` : '';
  const offered = places.used.filter((u) => (work ? u.startsWith(prefix) : true)).map((u) => u.slice(prefix.length));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Công trình" htmlFor="work">
        <Select id="work" value={work || undefined} options={places.works.map((w) => ({ value: w.name, label: w.name }))} onChange={(v) => emit(v, spot)} placeholder={places.works.length ? 'Chọn công trình' : 'Dự án chưa có công trình'} />
      </Field>
      <Field label="Vị trí trên công trình" htmlFor="spot">
        <datalist id={list}>{offered.map((u) => <option key={u} value={u} />)}</datalist>
        <Input id="spot" list={list} value={spot} onChange={(e) => emit(work, e.target.value)} placeholder="Móng trục 1–5, Tầng 3…" />
      </Field>
    </div>
  );
}
