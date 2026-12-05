'use client';

import { api, Badge, Button, Checkbox, DataTable, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Select, Skeleton, Tabs, toast, useData, type Column, SuggestInput } from '@home/ui';
import { MapPin, Pencil, Plus, Table2, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { BANK_OPTIONS } from '@/lib/banks';

interface Allowance { name: string; amount: number; insured: boolean; taxable: boolean }
interface Profile { grade: string; step: number; p3Percent: number; dependants: number; insured: boolean; unionMember?: boolean; leaveCarried: number; taxCode: string; bankAccount: string; bankName: string; p1?: number; allowances: Allowance[] }
interface Person { userId: string; name: string; code: string; position: string; seat: string; profile: Profile | null; suggest: Omit<Profile, 'dependants' | 'insured' | 'leaveCarried' | 'taxCode' | 'bankAccount' | 'bankName'> | null }
interface Scale { grade: string; step: number; amount: number }
interface Place { id: string; name: string; lat: number; lng: number; radiusM: number; active: boolean }

const GRADES = ['N1', 'N2', 'N3', 'N4', 'N5'].map((g) => ({ value: g, label: g }));
const STEPS = [1, 2, 3, 4, 5].map((s) => ({ value: String(s), label: `Bậc ${s}` }));

/** OP-02: each person's grade, step, allowances and bank (Phụ lục B), the salary scale, and where a punch counts as on site. */
export function ProfilesScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'people' | 'scale' | 'places'>(params.get('tab') === 'places' ? 'places' : 'people');
  return (
    <>
      <PageHeader title="Hồ sơ lương tháng" />
      <div className="mb-3"><Tabs tabs={[{ value: 'people', label: 'Nhân sự' }, { value: 'scale', label: 'Thang lương' }, { value: 'places', label: 'Địa điểm chấm công' }]} value={tab} onChange={setTab} /></div>
      {tab === 'people' ? <People /> : tab === 'scale' ? <ScaleTable /> : <Places />}
    </>
  );
}

function People() {
  const { data, reload } = useData<Person[]>('/api/payroll/profiles/all');
  const [editing, setEditing] = useState<Person | null>(null);
  const cols: Column<Person>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (p) => p.code },
    { id: 'name', header: 'Họ tên', value: (p) => p.name },
    { id: 'position', header: 'Vị trí', value: (p) => p.position },
    { id: 'grade', header: 'Ngạch – bậc', value: (p) => (p.profile ? `${p.profile.grade} – bậc ${p.profile.step}` : '') },
    { id: 'p1', header: 'Lương vị trí (P1)', kind: 'money', value: (p) => p.profile?.p1 ?? null },
    { id: 'p2', header: 'Phụ cấp năng lực (P2)', kind: 'money', value: (p) => (p.profile ? p.profile.allowances.reduce((s, a) => s + a.amount, 0) : null) },
    { id: 'p3', header: 'Thưởng hiệu quả (P3, % lương vị trí)', kind: 'number', value: (p) => (p.profile ? `${p.profile.p3Percent}%` : '') },
    { id: 'state', header: 'Hồ sơ', kind: 'status', cell: (p) => (p.profile ? <Badge tone="success">Đã lập</Badge> : <Badge tone="warning">Chưa lập</Badge>) },
    { id: 'row', header: '', kind: 'actions', cell: (p) => <RowAction label={p.profile ? 'Sửa' : 'Lập hồ sơ'} icon={p.profile ? <Pencil /> : <Plus />} onClick={() => setEditing(p)} /> },
  ];
  return (
    <>
      {!data ? <Skeleton className="h-64" /> : <DataTable columns={cols} rows={data} paging="local" rowKey={(p) => p.userId} onRowClick={setEditing} emptyText="Chưa có ai giữ vị trí" />}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ProfileForm person={editing} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function ProfileForm({ person, onDone }: { person: Person; onDone: () => void }) {
  const start = person.profile ?? { ...(person.suggest ?? { grade: 'N4', step: 1, p3Percent: 20, allowances: [] }), dependants: 0, insured: true, leaveCarried: 0, taxCode: '', bankAccount: '', bankName: '' };
  const [f, setF] = useState<Profile>(start);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Profile>) => setF((x) => ({ ...x, ...patch }));
  const setA = (i: number, patch: Partial<Allowance>) => set({ allowances: f.allowances.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  async function save() {
    setBusy(true);
    try {
      const { p1: _, ...body } = f;
      await api(`/api/payroll/profiles/${person.userId}`, { method: 'PUT', body });
      toast.success('Đã lưu hồ sơ lương');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Hồ sơ lương · ${person.name}`} description={person.profile ? person.position : `${person.position} · điền sẵn theo thang lương`} size="lg" footer={<Button variant="primary" disabled={busy || f.allowances.some((a) => a.name.trim().length < 2)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Ngạch" htmlFor="grade"><Select id="grade" value={f.grade} options={GRADES} onChange={(v) => set({ grade: v })} /></Field>
          <Field label="Bậc" htmlFor="step"><Select id="step" value={String(f.step)} options={STEPS} onChange={(v) => set({ step: Number(v) })} /></Field>
          <Field label="Thưởng hiệu quả P3 (% lương vị trí)" htmlFor="p3"><Input id="p3" type="number" min={0} max={100} value={f.p3Percent} onChange={(e) => set({ p3Percent: Number(e.target.value) })} /></Field>
          <Field label="Người phụ thuộc" htmlFor="dep"><Input id="dep" type="number" min={0} max={20} value={f.dependants} onChange={(e) => set({ dependants: Number(e.target.value) })} /></Field>
          <Field label="Phép năm trước chuyển sang" htmlFor="carry"><Input id="carry" type="number" min={0} max={5} step={0.5} value={f.leaveCarried} onChange={(e) => set({ leaveCarried: Number(e.target.value) })} /></Field>
          <Field label="Mã số thuế" htmlFor="tax"><Input id="tax" value={f.taxCode} onChange={(e) => set({ taxCode: e.target.value })} /></Field>
          <Field label="Số tài khoản" htmlFor="acc"><Input id="acc" value={f.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} /></Field>
          <Field label="Ngân hàng" htmlFor="bank"><Select id="bank" value={f.bankName || undefined} onChange={(v) => set({ bankName: v })} options={BANK_OPTIONS} placeholder="Chọn ngân hàng" /></Field>
        </div>
        <Checkbox checked={f.insured} onChange={(v) => set({ insured: v })}>Đóng bảo hiểm bắt buộc</Checkbox>
        <Checkbox checked={!!f.unionMember} onChange={(v) => set({ unionMember: v })}>Đoàn viên công đoàn (trừ đoàn phí)</Checkbox>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-navy">Phụ cấp (P2)</span>
          <Button size="sm" onClick={() => set({ allowances: [...f.allowances, { name: '', amount: 0, insured: false, taxable: true }] })}><Plus />Thêm phụ cấp</Button>
        </div>
        {f.allowances.map((a, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_auto_auto_auto]">
            <Field label={i === 0 ? 'Tên' : ''} htmlFor={`an${i}`}><Input id={`an${i}`} value={a.name} onChange={(e) => setA(i, { name: e.target.value })} /></Field>
            <Field label={i === 0 ? 'Mức/tháng' : ''} htmlFor={`am${i}`}><MoneyInput id={`am${i}`} value={a.amount} onChange={(v) => setA(i, { amount: v ?? 0 })} /></Field>
            <Checkbox checked={a.insured} onChange={(v) => setA(i, { insured: v })}>Đóng BH</Checkbox>
            <Checkbox checked={a.taxable} onChange={(v) => setA(i, { taxable: v })}>Chịu thuế</Checkbox>
            <Button size="sm" aria-label="Bỏ phụ cấp" onClick={() => set({ allowances: f.allowances.filter((_, j) => j !== i) })}><X /></Button>
          </div>
        ))}
      </div>
    </DialogContent>
  );
}

function ScaleTable() {
  const { data, reload } = useData<Scale[]>('/api/payroll/scale/all');
  const [edit, setEdit] = useState<Record<string, number | null> | null>(null);
  const key = (g: string, s: number) => `${g}:${s}`;
  async function save() {
    try {
      await api('/api/payroll/scale/all', { method: 'PUT', body: { rows: Object.entries(edit!).map(([k, amount]) => ({ grade: k.split(':')[0], step: Number(k.split(':')[1]), amount })) } });
      toast.success('Đã lưu thang lương');
      setEdit(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  if (!data) return <Skeleton className="h-64" />;
  const amount = (g: string, s: number) => data.find((x) => x.grade === g && x.step === s)?.amount ?? null;
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="mb-2 flex justify-end gap-2">
        {edit ? <><Button size="sm" onClick={() => setEdit(null)}>Huỷ</Button><Button size="sm" variant="primary" onClick={save}>Lưu thang lương</Button></>
          : <Button size="sm" onClick={() => setEdit(Object.fromEntries(GRADES.flatMap((g) => STEPS.map((s) => [key(g.value, Number(s.value)), amount(g.value, Number(s.value))]))))}><Table2 />Sửa thang lương</Button>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-muted"><th className="p-2 text-left">Ngạch</th>{STEPS.map((s) => <th key={s.value} className="p-2 text-right">{s.label}</th>)}</tr></thead>
          <tbody>
            {GRADES.map((g) => (
              <tr key={g.value} className="border-t border-border">
                <td className="p-2 font-semibold">{g.label}</td>
                {STEPS.map((s) => (
                  <td key={s.value} className="p-2 text-right tabular-nums">
                    {edit ? <MoneyInput value={edit[key(g.value, Number(s.value))] ?? null} onChange={(v) => setEdit((x) => ({ ...x!, [key(g.value, Number(s.value))]: v }))} /> : formatMoney(amount(g.value, Number(s.value)))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Places() {
  const { data, reload } = useData<{ canEdit: boolean; places: Place[] }>('/api/attendance/places');
  const [editing, setEditing] = useState<Place | 'new' | null>(null);
  const cols: Column<Place>[] = [
    { id: 'name', header: 'Địa điểm', value: (p) => p.name },
    { id: 'pos', header: 'Toạ độ', value: (p) => `${p.lat}, ${p.lng}` },
    { id: 'r', header: 'Bán kính', kind: 'number', value: (p) => `${p.radiusM} m` },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (p) => (p.active ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="neutral">Tạm dừng</Badge>) },
    { id: 'row', header: '', kind: 'actions', cell: (p) => data?.canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(p)} /> },
  ];
  return (
    <>
      <div className="mb-2 flex justify-end">{data?.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><MapPin />Thêm địa điểm</Button>}</div>
      {!data ? <Skeleton className="h-40" /> : <DataTable columns={cols} rows={data.places} rowKey={(p) => p.id} emptyText="Chưa có địa điểm; mọi lượt chấm công đều được tính, không đánh dấu ngoài địa điểm" />}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <PlaceForm place={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function PlaceForm({ place, onDone }: { place: Place | null; onDone: () => void }) {
  const [f, setF] = useState({ name: place?.name ?? '', lat: String(place?.lat ?? ''), lng: String(place?.lng ?? ''), radiusM: String(place?.radiusM ?? 200), active: place?.active ?? true });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const here = () => navigator.geolocation?.getCurrentPosition((p) => set({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }), () => toast.error('Không lấy được vị trí'));
  async function save() {
    setBusy(true);
    try {
      const body = { name: f.name, lat: Number(f.lat), lng: Number(f.lng), radiusM: Number(f.radiusM), active: f.active };
      await api(place ? `/api/attendance/places/${place.id}` : '/api/attendance/places', { method: place ? 'PATCH' : 'POST', body });
      toast.success('Đã lưu địa điểm');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={place ? place.name : 'Địa điểm chấm công mới'} footer={<Button variant="primary" disabled={busy || f.name.trim().length < 2 || !f.lat || !f.lng} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên" htmlFor="pn"><Input id="pn" placeholder="Văn phòng Khối, công trường Đại Hưng Phát…" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Vĩ độ" htmlFor="lat"><Input id="lat" value={f.lat} onChange={(e) => set({ lat: e.target.value })} /></Field>
          <Field label="Kinh độ" htmlFor="lng"><Input id="lng" value={f.lng} onChange={(e) => set({ lng: e.target.value })} /></Field>
          <Field label="Bán kính (m)" htmlFor="rad"><Input id="rad" type="number" min={20} value={f.radiusM} onChange={(e) => set({ radiusM: e.target.value })} /></Field>
        </div>
        <Button size="sm" onClick={here}><MapPin />Lấy vị trí đang đứng</Button>
        {place && <Checkbox checked={f.active} onChange={(v) => set({ active: v })}>Đang dùng</Checkbox>}
      </div>
    </DialogContent>
  );
}
