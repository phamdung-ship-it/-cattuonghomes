'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, QuantityInput, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, type Column } from '@home/ui';
import { CheckCheck, Download, FlaskConical, Hourglass, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { qty, useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'PENDING' | 'CONFIRMED' | 'RETURNED';
interface Standard { code: string; name: string; unit: string; per: number; standard: string }
interface Delivery {
  id: string; number: number; lotCode: string; material: string; quantity: string; unit: string; supplier: string; deliveredOn: string;
  samplesTaken: number; samplesPassed: number; samplesFailed: number; needed: number; failed: boolean; status: Status; reason: string;
  createdById: string; createdBy: string; confirmedBy: string | null;
}

const STATUS: Record<Status, string> = { PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', RETURNED: 'Trả lại' };
type Filter = Status | 'failed' | null;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase();
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/** CL-05: material deliveries checked against the standard table, their samples and the supervisor's confirmation. */
export function MaterialsScreen({ me, canRecord, canConfirm }: { me: string; canRecord: boolean; canConfirm: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lots = useLots(project.code);
  const [standards, setStandards] = useState<Standard[]>([]);
  const [rows, setRows] = useState<Delivery[]>();
  const [filter, setFilter] = useState<Filter>(null);
  const [lotFilter, setLotFilter] = useState<string[]>([]);
  const [materialFilter, setMaterialFilter] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const [form, setForm] = useState<Delivery | 'new' | null>(null);
  const [returning, setReturning] = useState<Delivery | null>(null);

  useEffect(() => { void api<Standard[]>('/api/materials/standards').then(setStandards, () => setStandards([])); }, []);
  const load = useCallback(() => {
    if (project.code) api<Delivery[]>(`/api/materials?project=${project.code}`).then(setRows, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);

  const nameOf = (code: string) => standards.find((s) => s.code === code)?.name ?? code;
  const close = () => {
    setOpenId(null);
    if (params.get('open')) router.replace(`${pathname}?project=${project.code}`);
  };
  const done = () => { setForm(null); setReturning(null); close(); load(); };
  const fail = (e: Error) => toast.error(e.message);

  function actions(r: Delivery) {
    const out: { label: string; icon: React.ReactNode; run: () => unknown; danger?: boolean; primary?: boolean }[] = [];
    if (r.status === 'PENDING' && canConfirm && r.createdById !== me) {
      // A failed sample cannot be confirmed (the API refuses); the only way on is to return the lot.
      if (!r.failed) out.push({ label: 'Xác nhận', icon: <CheckCheck />, primary: true, run: async () => { if (await confirm(`Xác nhận lô vật liệu số ${r.number}?`)) await api(`/api/materials/${r.id}/confirm`, { method: 'POST', body: {} }).then(() => { toast.success('Đã xác nhận'); done(); }, fail); } });
      out.push({ label: 'Trả lại', icon: <Undo2 />, run: () => setReturning(r) });
    }
    if (r.status !== 'CONFIRMED' && canRecord) {
      out.push({ label: 'Sửa', icon: <Pencil />, run: () => setForm(r) });
      out.push({ label: 'Xoá', icon: <Trash2 />, danger: true, run: async () => { if (await confirm(`Xoá lô vật liệu số ${r.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/materials/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); done(); }, fail); } });
    }
    return out;
  }

  const shown = (rows ?? []).filter((r) =>
    (filter === 'failed' ? r.failed : !filter || r.status === filter)
    && (!lotFilter.length || lotFilter.includes(r.lotCode))
    && (!materialFilter.length || materialFilter.includes(r.material))
    && (!q.trim() || fold(`${r.number} ${nameOf(r.material)} ${r.supplier} ${r.lotCode}`).includes(fold(q.trim()))));
  const pick = (f: Filter) => { setFilter((cur) => (cur === f ? null : f)); };
  const count = (f: (r: Delivery) => boolean) => String((rows ?? []).filter(f).length);
  const samples = (r: Delivery) => `${r.samplesTaken}/${r.needed}`;

  const columns: Column<Delivery>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (r) => String(r.number) },
    { id: 'on', header: 'Ngày nhập', kind: 'date', value: (r) => vnDate(r.deliveredOn) },
    { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.lotCode },
    { id: 'm', header: 'Vật liệu', value: (r) => nameOf(r.material) },
    { id: 'q', header: 'Khối lượng', kind: 'number', value: (r) => `${qty(r.quantity)} ${r.unit}` },
    { id: 'sup', header: 'Nhà cung cấp', value: (r) => r.supplier },
    { id: 'taken', header: 'Mẫu đã lấy / cần', kind: 'number', value: samples },
    { id: 'res', header: 'Đạt / không đạt', kind: 'status', cell: (r) => (r.failed ? <Badge tone="danger">{r.samplesPassed} / {r.samplesFailed}</Badge> : `${r.samplesPassed} / ${r.samplesFailed}`) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => (r.status === 'PENDING' && r.failed ? <Badge tone="danger">Có mẫu không đạt, chờ trả lại nhà thầu</Badge> : <Badge>{STATUS[r.status]}</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(r).map((a) => <RowAction key={a.label} label={a.label} icon={a.icon} onClick={a.run} danger={a.danger} />)}</span> },
  ];
  const current = openId ? rows?.find((r) => r.id === openId) ?? null : null;

  return (
    <>
      <PageHeader title="Vật liệu đầu vào" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!rows ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Chờ xác nhận" value={count((r) => r.status === 'PENDING')} icon={Hourglass} tone="neutral" onClick={() => pick('PENDING')} active={filter === 'PENDING'} />
            <StatCard label="Có mẫu không đạt" value={count((r) => r.failed)} icon={FlaskConical} tone="danger" onClick={() => pick('failed')} active={filter === 'failed'} />
            <StatCard label="Trả lại" value={count((r) => r.status === 'RETURNED')} icon={Undo2} tone="neutral" onClick={() => pick('RETURNED')} active={filter === 'RETURNED'} />
            <StatCard label="Đã xác nhận" value={count((r) => r.status === 'CONFIRMED')} icon={CheckCheck} tone="neutral" onClick={() => pick('CONFIRMED')} active={filter === 'CONFIRMED'} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={shown}
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpenId(r.id)}
            search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm vật liệu, nhà cung cấp…' }}
            filters={[
              { id: 'lot', label: 'Gói', options: lots, value: lotFilter, onChange: (v) => { setLotFilter(v); } },
              { id: 'material', label: 'Vật liệu', options: standards.map((s) => ({ value: s.code, label: s.name })), value: materialFilter, onChange: (v) => { setMaterialFilter(v); } },
            ]}
            paging="local"
            actions={(
              <div className="flex gap-2">
                <Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Vat-lieu-dau-vao', ['Số', 'Ngày nhập', 'Gói', 'Vật liệu', 'Khối lượng', 'Đơn vị', 'Nhà cung cấp', 'Mẫu cần', 'Mẫu đã lấy', 'Đạt', 'Không đạt', 'Trạng thái', 'Lý do trả lại'], shown.map((r) => [r.number, vnDate(r.deliveredOn), r.lotCode, nameOf(r.material), Number(r.quantity), r.unit, r.supplier, r.needed, r.samplesTaken, r.samplesPassed, r.samplesFailed, STATUS[r.status], r.reason || null]))}><Download />Xuất Excel</Button>
                {canRecord && <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Ghi lô vật liệu</Button>}
              </div>
            )}
            emptyText="Chưa có lô vật liệu nào"
          />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && close()}>
        {current && (
          <SheetContent title={`Lô vật liệu số ${current.number}`} description={`${nameOf(current.material)} · ${STATUS[current.status]}`} size="lg">
            <div className="flex flex-col gap-5">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {([['Gói', current.lotCode], ['Khối lượng', `${qty(current.quantity)} ${current.unit}`], ['Nhà cung cấp', current.supplier], ['Ngày nhập', vnDate(current.deliveredOn)], ['Tổ mẫu cần', String(current.needed)], ['Đã lấy', String(current.samplesTaken)], ['Đạt', String(current.samplesPassed)], ['Không đạt', String(current.samplesFailed)], ['Người ghi', current.createdBy], ['Giám sát', current.confirmedBy ?? '—']] as const).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className={k === 'Không đạt' && current.failed ? 'font-semibold text-danger' : undefined}>{v}</dd></div>
                ))}
              </dl>
              {current.status === 'RETURNED' && current.reason && (
                <section>
                  <h3 className="mb-1.5 text-sm font-semibold text-navy">Lý do trả lại</h3>
                  <p className="whitespace-pre-line text-sm">{current.reason}</p>
                </section>
              )}
              <section>
                <h3 className="mb-1.5 text-sm font-semibold text-navy">Chứng chỉ, kết quả thí nghiệm</h3>
                <Attachments ownerType="material" ownerId={current.id} canEdit={(canRecord || canConfirm) && current.status !== 'CONFIRMED'} />
              </section>
              {actions(current).length > 0 && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                  {actions(current).map((a) => <Button key={a.label} variant={a.danger ? 'danger' : a.primary ? 'primary' : 'secondary'} onClick={a.run}>{a.icon}{a.label}</Button>)}
                </div>
              )}
            </div>
          </SheetContent>
        )}
      </Sheet>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && <DeliveryForm project={project.code} row={form === 'new' ? null : form} lots={lots} standards={standards} suppliers={[...new Set(rows?.map((r) => r.supplier))]} onDone={done} />}
      </Dialog>
      <Dialog open={!!returning} onOpenChange={(v) => !v && setReturning(null)}>
        {returning && <ReturnDialog row={returning} onDone={done} />}
      </Dialog>
    </>
  );
}

function DeliveryForm({ project, row, lots, standards, suppliers, onDone }: { project: string; row: Delivery | null; lots: { value: string; label: string }[]; standards: Standard[]; suppliers: string[]; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState({
    lotCode: row?.lotCode ?? (lots.length === 1 ? lots[0]!.value : ''), material: row?.material ?? '', quantity: row?.quantity ?? '', supplier: row?.supplier ?? '', deliveredOn: row?.deliveredOn ?? today(),
    samplesTaken: String(row?.samplesTaken ?? 0), samplesPassed: String(row?.samplesPassed ?? 0), samplesFailed: String(row?.samplesFailed ?? 0),
  });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const std = standards.find((s) => s.code === f.material);
  const needed = std && Number(f.quantity) > 0 ? Math.max(1, Math.ceil(Number(f.quantity) / std.per)) : null;
  const int = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  async function save() {
    setBusy(true);
    try {
      const body = { ...f, samplesTaken: int(f.samplesTaken), samplesPassed: int(f.samplesPassed), samplesFailed: int(f.samplesFailed) };
      await (row ? api(`/api/materials/${row.id}`, { method: 'PATCH', body }) : api<{ id: string }>('/api/materials', { method: 'POST', body: { ...body, projectCode: project } }).then((r) => uploadPending('material', r.id, files)));
      toast.success(row ? 'Đã lưu lô vật liệu' : 'Đã ghi lô vật liệu, chờ giám sát xác nhận');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={row ? `Sửa lô vật liệu số ${row.number}` : 'Ghi lô vật liệu'} size="lg" footer={<Button variant="primary" disabled={busy || !f.lotCode || !f.material || !(Number(f.quantity) > 0) || !f.supplier.trim() || !f.deliveredOn} onClick={save}>{row ? 'Lưu' : 'Gửi giám sát'}</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chọn gói" /></Field>
        <Field label="Vật liệu" htmlFor="material"><Select id="material" value={f.material || undefined} options={standards.map((s) => ({ value: s.code, label: s.name }))} onChange={(v) => set('material', v)} placeholder="Chọn vật liệu" /></Field>
        <Field label={std ? `Khối lượng (${std.unit})` : 'Khối lượng'} htmlFor="qty"><QuantityInput id="qty" value={f.quantity} onChange={(v) => set('quantity', v)} /></Field>
        <Field label="Ngày nhập" htmlFor="on"><DatePicker id="on" value={f.deliveredOn} onChange={(v) => set('deliveredOn', v)} /></Field>
        <Field label="Nhà cung cấp" htmlFor="sup">
          <Input id="sup" list="suppliers" value={f.supplier} onChange={(e) => set('supplier', e.target.value)} />
          <datalist id="suppliers">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Tổ mẫu cần lấy" htmlFor="needed"><Input id="needed" value={needed === null ? '' : `${needed}${std ? ` · ${std.standard}` : ''}`} readOnly disabled /></Field>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Mẫu đã lấy" htmlFor="taken"><Input id="taken" inputMode="numeric" value={f.samplesTaken} onChange={(e) => set('samplesTaken', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Đạt" htmlFor="passed"><Input id="passed" inputMode="numeric" value={f.samplesPassed} onChange={(e) => set('samplesPassed', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Không đạt" htmlFor="failed"><Input id="failed" inputMode="numeric" value={f.samplesFailed} onChange={(e) => set('samplesFailed', e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      {!row && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </DialogContent>
  );
}

function ReturnDialog({ row, onDone }: { row: Delivery; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const send = () => {
    setBusy(true);
    void api(`/api/materials/${row.id}/return`, { method: 'POST', body: { reason } }).then(() => { toast.success('Đã trả lại nhà thầu'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Trả lại lô vật liệu số ${row.number}`} size="md" footer={<Button variant="primary" disabled={busy || !reason.trim()} onClick={send}>Trả lại</Button>}>
      <Field label="Lý do" htmlFor="reason"><Textarea id="reason" rows={4} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </DialogContent>
  );
}
