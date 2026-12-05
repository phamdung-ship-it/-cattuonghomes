'use client';

import { api, Badge, Button, Checkbox, DataTable, downloadXlsx, Field, Input, MultiSelect, PageHeader, RecordSheet, RowAction, Select, Sheet, Tabs, Textarea, toast, useList, type Column, type Option, type Page } from '@home/ui';
import { FileDown, Pencil, Power } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ALERT_LEVEL, MODULES } from '@/lib/milestones';
import { loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';


interface Param { code: string; name: string; module: string; valueType: string; value: string; unit: string; durationUnit: string | null; comparator: string; basis: string; brRefs: string; internal: boolean; validFrom: string | null; validTo: string | null; note: string }
interface Rule { code: string; name: string; module: string; level: string; watched: string; condition: string; schedule: string; enabled: boolean; message: string; params: string[]; seats: string[]; runnable: boolean }
const TYPE: Record<string, string> = { SO_NGUYEN: 'Số nguyên', TY_LE: 'Tỷ lệ', SO_TIEN: 'Số tiền', GIO_PHUT: 'Giờ phút', CO_KHONG: 'Có / Không', DANH_SACH: 'Danh sách', CHUOI: 'Chuỗi', SO_THAP_PHAN: 'Số thập phân' };
const SCHEDULE: Record<string, string> = { HANG_NGAY: 'Hằng ngày', CA_HAI: 'Khi lưu và hằng ngày', KHI_LUU: 'Khi lưu', THU_CONG: 'Thủ công' };
const UNIT: Record<string, string> = { NGAY_LICH: 'ngày', NGAY_LAM_VIEC: 'ngày làm việc', THANG: 'tháng', NAM: 'năm', GIO: 'giờ' };

/** SCR-CM-10 «Tham số và quy tắc cảnh báo»: the thresholds the rules read, and the rules with their level and seats. */
export function ParametersScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get('tab') === 'quy-tac' ? 'rules' : 'params';
  return (
    <>
      <PageHeader title="Tham số và quy tắc cảnh báo" />
      <Tabs className="mb-4" tabs={[{ value: 'params', label: 'Tham số' }, { value: 'rules', label: 'Quy tắc cảnh báo' }]} value={tab} onChange={(v) => router.replace(`${pathname}${v === 'rules' ? '?tab=quy-tac' : ''}`, { scroll: false })} />
      {tab === 'params' ? <Params /> : <Rules />}
    </>
  );
}

function paramState(p: Param): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (!p.value?.trim()) return { label: 'Chưa có giá trị', tone: 'warning' };
  if (p.validTo && p.validTo < new Date().toISOString().slice(0, 10)) return { label: 'Hết hiệu lực', tone: 'neutral' };
  return { label: 'Đang áp dụng', tone: 'success' };
}

function Params() {
  const list = useList<Param, Page<Param> & { modules: string[]; canEdit: boolean }>('/api/parameters', { id: 'code', dir: 'asc' });
  const [open, setOpen] = useState<Param | null>(null);
  const columns: Column<Param>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (p) => p.code },
    { id: 'name', header: 'Tên', value: (p) => p.name },
    { id: 'module', header: 'Phạm vi', sortable: true, value: (p) => MODULES[p.module] ?? p.module },
    { id: 'value', header: 'Giá trị', cell: (p) => <b className="text-navy">{p.comparator && p.comparator !== '=' ? `${p.comparator} ` : ''}{p.value} {p.unit || (p.durationUnit ? UNIT[p.durationUnit] : '')}</b> },
    { id: 'type', header: 'Kiểu', value: (p) => TYPE[p.valueType] ?? p.valueType },
    { id: 'basis', header: 'Căn cứ', value: (p) => p.basis || null },
    { id: 'internal', header: 'Nguồn · độ tin cậy', cell: (p) => (p.internal ? <Badge tone="violet">Quy định nội bộ</Badge> : <Badge tone="info">Theo pháp luật</Badge>) },
    { id: 'valid', header: 'Hiệu lực', kind: 'date', value: (p) => (p.validFrom ? `từ ${vnDate(p.validFrom)}` : null) },
    { id: 'rules', header: 'Mã quy tắc dùng', value: (p) => p.brRefs || null },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (p) => { const st = paramState(p); return <Badge tone={st.tone}>{st.label}</Badge>; } },
    { id: 'act', header: '', kind: 'actions', cell: (p) => (list.data?.canEdit ? <RowAction label="Sửa giá trị" icon={<Pencil />} onClick={() => setOpen(p)} /> : null) },
  ];
  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(p) => p.code} loading={list.loading} onRowClick={list.data?.canEdit ? setOpen : undefined}
        search={{ ...list.search, placeholder: 'Tìm kiếm…' }}
        filters={[
          { id: 'module', label: 'Phân hệ', options: (list.data?.modules ?? []).map((m) => ({ value: m, label: MODULES[m] ?? m })), ...list.filter('module') },
          { id: 'internal', label: 'Căn cứ', options: [{ value: 'true', label: 'Nội bộ' }, { value: 'false', label: 'Theo pháp luật' }], ...list.filter('internal') },
        ]}
        actions={<Button size="sm" disabled={!list.data?.total} onClick={async () => { try { const rows = await list.all(); downloadXlsx('Tham-so', ['Mã', 'Tên', 'Phạm vi', 'Giá trị', 'Đơn vị', 'Kiểu', 'Căn cứ', 'Nguồn', 'Hiệu lực từ', 'Mã quy tắc dùng', 'Trạng thái'], rows.map((p) => [p.code, p.name, MODULES[p.module] ?? p.module, p.value, p.unit || (p.durationUnit ? UNIT[p.durationUnit] : ''), TYPE[p.valueType] ?? p.valueType, p.basis, p.internal ? 'Quy định nội bộ' : 'Theo pháp luật', p.validFrom ? vnDate(p.validFrom) : '', p.brRefs, paramState(p).label])); } catch (e) { toast.error((e as Error).message); } }}><FileDown />Xuất Excel</Button>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có tham số" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <ParamForm p={open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function ParamForm({ p, onDone }: { p: Param; onDone: () => void }) {
  const [value, setValue] = useState(p.value);
  const [note, setNote] = useState(p.note);
  return (
    <RecordSheet title={p.code} description={p.name} canSave={!!value.trim()} onSave={() => api(`/api/parameters/${p.code}`, { method: 'PATCH', body: { value, note } })} saved="Đã lưu tham số" onDone={onDone}>
      <p className="text-sm text-text-2">{TYPE[p.valueType] ?? p.valueType}{p.unit ? ` · ${p.unit}` : ''}{p.basis ? ` · ${p.basis}` : ''}</p>
      {p.valueType === 'CO_KHONG'
        ? <Field label="Giá trị" htmlFor="p-v"><Select id="p-v" value={value} options={[{ value: 'Có', label: 'Có' }, { value: 'Không', label: 'Không' }]} onChange={setValue} /></Field>
        : <Field label="Giá trị" htmlFor="p-v"><Input id="p-v" value={value} inputMode={/SO_|TY_LE/.test(p.valueType) ? 'decimal' : undefined} onChange={(e) => setValue(e.target.value)} /></Field>}
      <Field label="Ghi chú" htmlFor="p-n"><Textarea id="p-n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </RecordSheet>
  );
}

function Rules() {
  const list = useList<Rule, Page<Rule> & { canEdit: boolean }>('/api/alert-rules', { id: 'code', dir: 'asc' });
  const [open, setOpen] = useState<Rule | null>(null);
  const toggle = async (r: Rule) => { try { await api(`/api/alert-rules/${r.code}`, { method: 'PATCH', body: { enabled: !r.enabled } }); toast.success(r.enabled ? 'Đã tắt quy tắc' : 'Đã bật quy tắc'); list.reload(); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<Rule>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'name', header: 'Quy tắc', value: (r) => r.name },
    { id: 'module', header: 'Phân hệ', sortable: true, value: (r) => MODULES[r.module] ?? r.module },
    { id: 'level', header: 'Mức', kind: 'status', cell: (r) => <Badge tone={ALERT_LEVEL[r.level]!.tone}>{ALERT_LEVEL[r.level]!.label}</Badge> },
    { id: 'schedule', header: 'Lịch chạy', value: (r) => SCHEDULE[r.schedule] ?? r.schedule },
    { id: 'params', header: 'Tham số', value: (r) => r.params.join(', ') || null },
    { id: 'runnable', header: 'Bộ đánh giá', cell: (r) => (r.runnable ? <Badge tone="success">Đang chạy trên ERP Home</Badge> : <Badge tone="neutral">Chưa chạy được</Badge>) },
    { id: 'enabled', header: 'Bật', kind: 'status', cell: (r) => <Badge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'Bật' : 'Tắt'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (list.data?.canEdit ? <div className="flex gap-1"><RowAction label="Sửa quy tắc" icon={<Pencil />} onClick={() => setOpen(r)} /><RowAction label={r.enabled ? 'Tắt' : 'Bật'} icon={<Power />} onClick={() => toggle(r)} /></div> : null) },
  ];
  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.code} loading={list.loading} onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, tên quy tắc…' }}
        filters={[{ id: 'module', label: 'Phân hệ', options: Object.entries(MODULES).map(([value, label]) => ({ value, label })), ...list.filter('module') }]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có quy tắc" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <RuleForm r={open} readOnly={!list.data?.canEdit} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function RuleForm({ r, readOnly, onDone }: { r: Rule; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({ level: r.level, enabled: r.enabled, seats: r.seats });
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s)), () => setSeats([])); }, []);
  return (
    <RecordSheet title={`${r.code} · ${r.name}`} readOnly={readOnly} onSave={() => api(`/api/alert-rules/${r.code}`, { method: 'PATCH', body: f })} saved="Đã lưu quy tắc" onDone={onDone}>
      <p className="text-sm text-text-2">{r.condition}</p>
      {r.message && <p className="text-xs text-muted">Mẫu nội dung: {r.message}</p>}
      <Field label="Mức mặc định" htmlFor="r-level"><Select id="r-level" value={f.level} options={Object.entries(ALERT_LEVEL).map(([value, l]) => ({ value, label: l.label }))} onChange={(v) => setF((x) => ({ ...x, level: v }))} /></Field>
      <Field label="Vị trí nhận khi chưa giao" htmlFor="r-seats"><MultiSelect id="r-seats" value={f.seats} options={seats} onChange={(v) => setF((x) => ({ ...x, seats: v }))} /></Field>
      <Checkbox checked={f.enabled} onChange={(v) => setF((x) => ({ ...x, enabled: v }))}>Bật quy tắc</Checkbox>
    </RecordSheet>
  );
}
