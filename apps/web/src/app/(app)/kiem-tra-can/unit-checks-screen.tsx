'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, MultiSelect, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, type Column, type Option, type Tone } from '@home/ui';
import { Building2, Check, CheckCheck, Download, ListPlus, Printer, TriangleAlert, Trash2, Wrench } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { printText } from '@/lib/print';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'UNCHECKED' | 'OPEN' | 'PASSED';
interface UnitRow { id: string; workCode: string; code: string; floor: number; rooms: string[]; passedRooms: string[]; status: Status; open: number; defects: number }
interface Defect { id: string; room: string; note: string; fixedAt: string | null; createdAt: string; by: string }
interface Unit { id: string; workCode: string; code: string; rooms: string[]; passedRooms: string[]; status: Status; defects: Defect[] }

const STATUS: Record<Status, string> = { UNCHECKED: 'Chưa kiểm tra', OPEN: 'Còn lỗi', PASSED: 'Đạt' };
const STATUS_TONE: Record<Status, Tone> = { UNCHECKED: 'neutral', OPEN: 'danger', PASSED: 'success' };
const STATUSES: Option[] = (Object.keys(STATUS) as Status[]).map((value) => ({ value, label: STATUS[value] }));
// The rooms of a typical apartment, offered until the Khối's MD-17 lists each unit's own.
const ROOMS = ['Phòng khách', 'Bếp', 'Phòng ngủ 1', 'Phòng ngủ 2', 'Vệ sinh 1', 'Vệ sinh 2', 'Ban công', 'Lô gia'];
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase();

/** CL-09: units checked room by room on a phone before handover; defects stay open until fixed and re-checked. */
export function UnitChecksScreen({ canCheck }: { canCheck: boolean }) {
  const project = useProject();
  const [works, setWorks] = useState<Option[]>([]);
  const [rows, setRows] = useState<UnitRow[]>();
  const [workFilter, setWorkFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (project.code) void api<{ items: { code: string; name: string }[] }>(`/api/works?project=${project.code}&size=100`).then((p) => setWorks(p.items.map((w) => ({ value: w.code, label: w.name || w.code }))), () => setWorks([]));
  }, [project.code]);
  const load = useCallback(() => {
    if (project.code) api<UnitRow[]>(`/api/unit-checks?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);

  const all = rows ?? [];
  const shown = all.filter((r) => (!workFilter.length || workFilter.includes(r.workCode)) && (!statusFilter.length || statusFilter.includes(r.status)) && (!q.trim() || fold(r.code).includes(fold(q.trim()))));
  const quick = (s: Status) => { setStatusFilter((cur) => (cur.length === 1 && cur[0] === s ? [] : [s])); };
  const checked = all.filter((r) => r.passedRooms.length || r.defects).length;

  const columns: Column<UnitRow>[] = [
    { id: 'code', header: 'Căn', kind: 'code', value: (r) => r.code },
    { id: 'work', header: 'Công trình', optional: true, value: (r) => (works.length > 1 ? works.find((w) => w.value === r.workCode)?.label ?? r.workCode : null) },
    { id: 'floor', header: 'Tầng', kind: 'number', value: (r) => r.floor },
    { id: 'rooms', header: 'Phòng đạt', kind: 'number', value: (r) => `${r.passedRooms.length}/${r.rooms.length}` },
    { id: 'open', header: 'Lỗi đang mở', kind: 'number', value: (r) => r.open || null },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{STATUS[r.status]}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (canCheck && r.status === 'UNCHECKED' && !r.defects && !r.passedRooms.length ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá căn ${r.code}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/unit-checks/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, (e: Error) => toast.error(e.message)); }} />
        </span>
      ) : null),
    },
  ];

  return (
    <>
      <PageHeader title="Kiểm tra căn trước bàn giao" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Căn đã kiểm tra" value={`${checked}/${all.length}`} icon={Building2} tone="neutral" onClick={() => { setStatusFilter([]); }} active={!statusFilter.length} />
            <StatCard label="Căn còn lỗi" value={String(all.filter((r) => r.status === 'OPEN').length)} icon={TriangleAlert} tone="neutral" onClick={() => quick('OPEN')} active={statusFilter.length === 1 && statusFilter[0] === 'OPEN'} />
            <StatCard label="Lỗi đang mở" value={String(all.reduce((n, r) => n + r.open, 0))} icon={Wrench} tone="neutral" onClick={() => quick('OPEN')} />
            <StatCard label="Căn đạt" value={String(all.filter((r) => r.status === 'PASSED').length)} icon={CheckCheck} tone="neutral" onClick={() => quick('PASSED')} active={statusFilter.length === 1 && statusFilter[0] === 'PASSED'} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={shown}
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpenId(r.id)}
            search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm mã căn…' }}
            filters={[
              { id: 'work', label: 'Công trình', options: works, value: workFilter, onChange: (v) => { setWorkFilter(v); } },
              { id: 'status', label: 'Trạng thái', options: STATUSES, value: statusFilter, onChange: (v) => { setStatusFilter(v); } },
            ]}
            paging="local"
            actions={(
              <div className="flex gap-2">
                <Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Kiem-tra-can', ['Căn', 'Công trình', 'Tầng', 'Số phòng', 'Phòng đạt', 'Lỗi đang mở', 'Tổng lỗi', 'Trạng thái'], shown.map((r) => [r.code, r.workCode, r.floor, r.rooms.length, r.passedRooms.length, r.open, r.defects, STATUS[r.status]]))}><Download />Xuất Excel</Button>
                {canCheck && <Button size="sm" variant="primary" onClick={() => setGenerating(true)}><ListPlus />Tạo danh sách căn</Button>}
              </div>
            )}
            emptyText="Chưa có căn nào; tạo danh sách căn theo công trình"
          />
        </>
      )}
      <Sheet open={!!openId} onOpenChange={(v) => { if (!v) { setOpenId(null); load(); } }}>
        {openId && <UnitPanel id={openId} canCheck={canCheck} />}
      </Sheet>
      <Dialog open={generating} onOpenChange={setGenerating}>
        {generating && project.code && <GenerateForm project={project.code} works={works} onDone={() => { setGenerating(false); load(); }} />}
      </Dialog>
    </>
  );
}

/** One room per row, with «Đạt» and «Có lỗi» in thumb reach: a defect is note + photo, no more. */
function UnitPanel({ id, canCheck }: { id: string; canCheck: boolean }) {
  const [unit, setUnit] = useState<Unit>();
  const [noting, setNoting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Unit>(`/api/unit-checks/${id}`).then(setUnit, (e: Error) => toast.error(e.message)), [id]);
  useEffect(() => { void load(); }, [load]);
  const run = (p: Promise<unknown>, ok?: string) => {
    setBusy(true);
    void p.then(() => { if (ok) toast.success(ok); return load(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  const pass = (room: string) => run(api(`/api/unit-checks/${id}/rooms`, { method: 'POST', body: { room, passed: true } }));
  const addDefect = (room: string) => run(api(`/api/unit-checks/${id}/defects`, { method: 'POST', body: { room, note } }).then(() => { setNoting(null); setNote(''); }), 'Đã ghi lỗi');
  const fix = (d: Defect) => run(api(`/api/unit-checks/defects/${d.id}/fix`, { method: 'POST', body: {} }), 'Đã ghi đã sửa');
  const drop = async (d: Defect) => { if (await confirm('Xoá lỗi này?', { danger: true, confirmLabel: 'Xoá' })) run(api(`/api/unit-checks/defects/${d.id}`, { method: 'DELETE' })); };

  if (!unit) return <SheetContent title="Căn" size="lg"><Skeleton className="h-64" /></SheetContent>;
  return (
    <SheetContent title={`Căn ${unit.code}`} description={STATUS[unit.status]} size="lg">
      <div className="flex flex-col gap-3">
        <Button variant="secondary" onClick={() => printText(`Biên bản kiểm tra căn ${unit.code}`, minutes(unit))}><Printer />In biên bản kiểm tra</Button>
        {canCheck && unit.status !== 'PASSED' && <Button variant="secondary" disabled={busy} onClick={() => run(api(`/api/unit-checks/${id}/pass-all`, { method: 'POST', body: {} }), 'Đã ghi đạt các phòng không có lỗi')}><CheckCheck />Đạt các phòng còn lại</Button>}
        {unit.rooms.map((room) => {
          const defects = unit.defects.filter((d) => d.room === room);
          const open = defects.some((d) => !d.fixedAt);
          const passed = unit.passedRooms.includes(room);
          return (
            <section key={room} className="rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-navy">{room}</h3>
                {open ? <Badge tone="danger">Còn lỗi</Badge> : passed ? <Badge tone="success">Đạt</Badge> : null}
              </div>
              {canCheck && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button variant={passed ? 'primary' : 'secondary'} disabled={busy || open || passed} onClick={() => pass(room)}><Check />Đạt</Button>
                  <Button variant="secondary" disabled={busy} onClick={() => { setNoting(room); setNote(''); }}><TriangleAlert />Có lỗi</Button>
                </div>
              )}
              {noting === room && (
                <div className="mt-2 flex flex-col gap-2">
                  <Textarea aria-label={`Lỗi ở ${room}`} rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" onClick={() => setNoting(null)}>Huỷ</Button>
                    <Button variant="primary" disabled={busy || !note.trim()} onClick={() => addDefect(room)}>Lưu lỗi</Button>
                  </div>
                </div>
              )}
              {defects.map((d) => (
                <div key={d.id} className="mt-3 border-t border-border pt-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className={d.fixedAt ? 'text-sm text-muted line-through' : 'text-sm'}>{d.note}</p>
                      <p className="text-xs text-muted">{[d.by, vnDate(d.createdAt.slice(0, 10)), d.fixedAt && `đã sửa ${vnDate(d.fixedAt.slice(0, 10))}`].filter(Boolean).join(' · ')}</p>
                    </div>
                    {canCheck && !d.fixedAt && (
                      <div className="flex shrink-0 gap-1">
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => fix(d)}><Wrench />Đã sửa</Button>
                        <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => drop(d)} />
                      </div>
                    )}
                  </div>
                  <div className="mt-2"><Attachments ownerType="handover-defect" ownerId={d.id} canEdit={canCheck && !d.fixedAt} /></div>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </SheetContent>
  );
}

/** The paper the customer signs before handover: each room, passed or with what is still open. */
function minutes(u: Unit) {
  const lines = u.rooms.map((room) => {
    const open = u.defects.filter((d) => d.room === room && !d.fixedAt);
    return open.length ? `- ${room}: còn lỗi\n${open.map((d) => `    + ${d.note} (${vnDate(d.createdAt.slice(0, 10))})`).join('\n')}` : `- ${room}: ${u.passedRooms.includes(room) ? 'đạt' : 'chưa kiểm tra'}`;
  });
  return [`BIÊN BẢN KIỂM TRA CĂN ${u.code}`, `Công trình: ${u.workCode}`, `Ngày in: ${vnDate(new Date().toISOString().slice(0, 10))}`, `Kết luận: ${STATUS[u.status]}`, '', ...lines, '', 'Đại diện chủ đầu tư                    Đại diện nhà thầu                    Khách hàng'].join('\n');
}

function GenerateForm({ project, works, onDone }: { project: string; works: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ workCode: works.length === 1 ? works[0]!.value : '', prefix: '', floorFrom: '2', floorTo: '', perFloor: '' });
  const [rooms, setRooms] = useState<string[]>(ROOMS);
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const n = (v: string) => Number.parseInt(v, 10);
  const count = n(f.floorTo) >= n(f.floorFrom) && n(f.perFloor) > 0 ? (n(f.floorTo) - n(f.floorFrom) + 1) * n(f.perFloor) : 0;
  const digits = (v: string) => v.replace(/[^\d-]/g, '');
  async function save() {
    setBusy(true);
    try {
      const r = await api<{ created: number; skipped: number }>('/api/unit-checks/generate', { method: 'POST', body: { projectCode: project, workCode: f.workCode, prefix: f.prefix, floorFrom: n(f.floorFrom), floorTo: n(f.floorTo), perFloor: n(f.perFloor), rooms } });
      toast.success(r.skipped ? `Đã tạo ${r.created} căn, ${r.skipped} căn đã có` : `Đã tạo ${r.created} căn`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Tạo danh sách căn" size="lg" footer={<Button variant="primary" disabled={busy || !f.workCode || !f.prefix.trim() || !count || !rooms.length} onClick={save}>{count ? `Tạo ${count.toLocaleString('vi-VN')} căn` : 'Tạo'}</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Công trình" htmlFor="work"><Select id="work" value={f.workCode || undefined} options={works} onChange={(v) => set('workCode', v)} placeholder="Chọn công trình" /></Field>
        <Field label="Ký hiệu toà" htmlFor="prefix"><Input id="prefix" value={f.prefix} placeholder="A" onChange={(e) => set('prefix', e.target.value.toUpperCase())} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Từ tầng" htmlFor="from"><Input id="from" inputMode="numeric" value={f.floorFrom} onChange={(e) => set('floorFrom', digits(e.target.value))} /></Field>
        <Field label="Đến tầng" htmlFor="to"><Input id="to" inputMode="numeric" value={f.floorTo} onChange={(e) => set('floorTo', digits(e.target.value))} /></Field>
        <Field label="Căn mỗi tầng" htmlFor="per"><Input id="per" inputMode="numeric" value={f.perFloor} onChange={(e) => set('perFloor', digits(e.target.value))} /></Field>
      </div>
      {f.prefix && count > 0 && <p className="text-sm text-muted">{`${f.prefix}-${String(n(f.floorFrom)).padStart(2, '0')}-01 … ${f.prefix}-${String(n(f.floorTo)).padStart(2, '0')}-${String(n(f.perFloor)).padStart(2, '0')}`}</p>}
      <Field label="Phòng trong căn" htmlFor="rooms"><MultiSelect id="rooms" value={rooms} options={ROOMS.map((r) => ({ value: r, label: r }))} onChange={setRooms} /></Field>
    </DialogContent>
  );
}
