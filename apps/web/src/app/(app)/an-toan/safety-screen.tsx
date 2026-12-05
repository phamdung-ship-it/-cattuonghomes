'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, PageHeader, RowAction, Select, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Option } from '@home/ui';
import { CalendarCheck, CalendarX, Download, OctagonX, Pencil, Play, Plus, Siren, Trash2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Severity = 'MINOR' | 'MODERATE' | 'SEVERE';
type Stop = 'DRAFT' | 'ISSUED' | 'LIFTED' | 'DISCARDED';
interface Item { code: string; name: string }
interface Lot { code: string; name: string; checked: boolean; missed: string[] }
interface Check { id: string; lotCode: string; weekOf: string; checkedOn: string; failed: string[]; note: string; createdBy: string }
interface Incident { id: string; number: number; lotCode: string; occurredOn: string; severity: Severity; description: string; stopStatus: Stop | null; createdBy: string }
interface Overview { today: string; weekOf: string; weekEnd: string; schedule: Lot[]; checks: Check[]; incidents: Incident[] }

const SEVERITY: Record<Severity, string> = { MINOR: 'Nhẹ', MODERATE: 'Trung bình', SEVERE: 'Nghiêm trọng' };
const SEVERITIES: Option[] = (Object.keys(SEVERITY) as Severity[]).map((value) => ({ value, label: SEVERITY[value] }));
const STOP: Record<Stop, string> = { DRAFT: 'Dự thảo lệnh dừng', ISSUED: 'Đang dừng thi công', LIFTED: 'Đã dỡ lệnh dừng', DISCARDED: 'Bỏ dự thảo' };
type Tab = 'schedule' | 'checks' | 'incidents';

/** CL-07: the weekly safety and environment check of every started lot, incidents and stop-work orders. */
export function SafetyScreen({ canRecord, canStop }: { canRecord: boolean; canStop: boolean }) {
  const project = useProject();
  const lots = useLots(project.code);
  const [items, setItems] = useState<Item[]>([]);
  const [data, setData] = useState<Overview>();
  const [tab, setTab] = useState<Tab>('schedule');
  const [lotFilter, setLotFilter] = useState<string[]>([]);
  const [severityFilter, setSeverityFilter] = useState<string[]>([]);
  const [checkForm, setCheckForm] = useState<Check | { lotCode: string } | null>(null);
  const [incidentForm, setIncidentForm] = useState(false);

  useEffect(() => { void api<Item[]>('/api/safety/checklist').then(setItems, () => setItems([])); }, []);
  const load = useCallback(() => {
    if (project.code) api<Overview>(`/api/safety?project=${project.code}`).then(setData, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  const done = () => { setCheckForm(null); setIncidentForm(false); load(); };
  const fail = (e: Error) => toast.error(e.message);
  const itemName = (c: string) => items.find((i) => i.code === c)?.name ?? c;
  const switchTab = (t: Tab) => setTab(t);
  const byLot = <T extends { lotCode?: string; code?: string }>(r: T) => !lotFilter.length || lotFilter.includes(r.lotCode ?? r.code ?? '');

  async function stop(r: Incident, action: 'issue' | 'discard' | 'lift') {
    const ask = { issue: `Phát lệnh dừng thi công gói ${r.lotCode}?`, discard: `Bỏ dự thảo lệnh dừng của sự cố số ${r.number}?`, lift: `Dỡ lệnh dừng thi công gói ${r.lotCode}?` }[action];
    if (!(await confirm(ask, action === 'issue' ? { danger: true, confirmLabel: 'Phát lệnh' } : undefined))) return;
    await api(`/api/safety/incidents/${r.id}/stop`, { method: 'POST', body: { action } }).then(() => { toast.success({ issue: 'Đã phát lệnh dừng thi công', discard: 'Đã bỏ dự thảo', lift: 'Đã dỡ lệnh dừng' }[action]); load(); }, fail);
  }

  if (!data) return <><PageHeader title="An toàn, môi trường" /><ScreenTabs /><Skeleton className="h-64" /></>;

  const schedule = data.schedule.filter(byLot);
  const checks = data.checks.filter(byLot);
  const incidents = data.incidents.filter((r) => byLot(r) && (!severityFilter.length || severityFilter.includes(r.severity)));
  const failedItems = data.checks.reduce((n, c) => n + c.failed.length, 0);
  const severeCount = data.incidents.filter((i) => i.severity === 'SEVERE').length;
  const stopped = data.incidents.filter((i) => i.stopStatus === 'ISSUED').length;
  const drafts = data.incidents.filter((i) => i.stopStatus === 'DRAFT').length;
  const lotOptions = lots.filter((l) => data.schedule.some((s) => s.code === l.value) || tab !== 'schedule');
  const weekLabel = `${vnDate(data.weekOf)} – ${vnDate(data.weekEnd)}`;

  const scheduleColumns: Column<Lot>[] = [
    { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên gói', value: (r) => r.name },
    { id: 'week', header: `Tuần ${weekLabel}`, kind: 'status', cell: (r) => (r.checked ? 'Đã kiểm tra' : data.today === data.weekEnd ? <Badge tone="danger">Hạn hôm nay</Badge> : 'Chưa kiểm tra') },
    { id: 'missed', header: 'Tuần bỏ sót', kind: 'status', cell: (r) => (r.missed.length ? <Badge tone="danger">{r.missed.length} tuần · từ {vnDate(r.missed[0])}</Badge> : '—') },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (canRecord && !r.checked ? <RowAction label="Ghi kết quả tuần này" icon={<Plus />} onClick={() => setCheckForm({ lotCode: r.code })} /> : null) },
  ];
  const checkColumns: Column<Check>[] = [
    { id: 'week', header: 'Tuần', kind: 'date', value: (r) => vnDate(r.weekOf) },
    { id: 'on', header: 'Ngày kiểm tra', kind: 'date', value: (r) => vnDate(r.checkedOn) },
    { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.lotCode },
    { id: 'failed', header: 'Hạng mục không đạt', value: (r) => (r.failed.length ? r.failed.map(itemName).join(', ') : 'Đạt cả') },
    { id: 'note', header: 'Ghi chú', value: (r) => r.note },
    { id: 'by', header: 'Người kiểm tra', value: (r) => r.createdBy },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (canRecord ? (
        <span className="flex justify-end">
          <RowAction label="Sửa" icon={<Pencil />} onClick={() => setCheckForm(r)} />
          <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá kết quả kiểm tra tuần ${vnDate(r.weekOf)} của gói ${r.lotCode}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/safety/checks/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, fail); }} />
        </span>
      ) : null),
    },
  ];
  const incidentColumns: Column<Incident>[] = [
    { id: 'n', header: 'Số', kind: 'code', value: (r) => String(r.number) },
    { id: 'on', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.occurredOn) },
    { id: 'lot', header: 'Gói', kind: 'code', value: (r) => r.lotCode },
    { id: 'sev', header: 'Mức độ', kind: 'status', cell: (r) => <Badge>{SEVERITY[r.severity]}</Badge> },
    { id: 'desc', header: 'Diễn biến', value: (r) => r.description },
    { id: 'stop', header: 'Lệnh dừng', kind: 'status', cell: (r) => (r.stopStatus ? <Badge tone={r.stopStatus === 'DRAFT' ? 'danger' : 'neutral'}>{STOP[r.stopStatus]}</Badge> : '—') },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <span className="flex justify-end">
          {canStop && r.stopStatus === 'DRAFT' && <RowAction label="Phát lệnh dừng" icon={<OctagonX />} onClick={() => stop(r, 'issue')} />}
          {canStop && r.stopStatus === 'DRAFT' && <RowAction label="Bỏ dự thảo" icon={<X />} onClick={() => stop(r, 'discard')} />}
          {canStop && r.stopStatus === 'ISSUED' && <RowAction label="Dỡ lệnh dừng" icon={<Play />} onClick={() => stop(r, 'lift')} />}
          {canRecord && r.stopStatus !== 'ISSUED' && r.stopStatus !== 'LIFTED' && (
            <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá sự cố số ${r.number}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/safety/incidents/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, fail); }} />
          )}
        </span>
      ),
    },
  ];

  const filters = [{ id: 'lot', label: 'Gói', options: lotOptions, value: lotFilter, onChange: setLotFilter }];

  return (
    <>
      <PageHeader title="An toàn, môi trường" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Kiểm tra tuần này" value={`${data.schedule.filter((s) => s.checked).length}/${data.schedule.length}`} icon={CalendarCheck} tone="neutral" onClick={() => switchTab('schedule')} active={tab === 'schedule'} />
        <StatCard label="Tuần bỏ sót" value={String(data.schedule.reduce((n, s) => n + s.missed.length, 0))} icon={CalendarX} tone="danger" onClick={() => switchTab('schedule')} />
        <StatCard label="Hạng mục không đạt" value={String(failedItems)} icon={TriangleAlert} tone="neutral" onClick={() => switchTab('checks')} active={tab === 'checks'} />
        <StatCard label="Sự cố nghiêm trọng" value={String(severeCount)} hint={stopped || drafts ? `${stopped} đang dừng · ${drafts} dự thảo` : undefined} icon={Siren} tone={drafts ? 'danger' : 'neutral'} onClick={() => switchTab('incidents')} active={tab === 'incidents'} />
      </div>
      <Tabs
        className="mb-4"
        value={tab}
        onChange={switchTab}
        tabs={[{ value: 'schedule', label: 'Lịch kiểm tra tuần', count: data.schedule.length }, { value: 'checks', label: 'Kết quả kiểm tra', count: data.checks.length }, { value: 'incidents', label: 'Sự cố', count: data.incidents.length }]}
      />
      {tab === 'schedule' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={scheduleColumns}
          rows={schedule}
          rowKey={(r) => r.code}
          filters={filters}
          paging="local"
          actions={<Button size="sm" disabled={!schedule.length} onClick={() => downloadXlsx('Lich-kiem-tra-an-toan', ['Gói', 'Tên gói', `Tuần ${weekLabel}`, 'Số tuần bỏ sót', 'Các tuần bỏ sót'], schedule.map((r) => [r.code, r.name, r.checked ? 'Đã kiểm tra' : 'Chưa kiểm tra', r.missed.length, r.missed.map(vnDate).join(', ')]))}><Download />Xuất Excel</Button>}
          emptyText="Chưa có gói nào khởi công"
        />
      )}
      {tab === 'checks' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={checkColumns}
          rows={checks}
          rowKey={(r) => r.id}
          filters={filters}
          paging="local"
          actions={(
            <div className="flex gap-2">
              <Button size="sm" disabled={!checks.length} onClick={() => downloadXlsx('Ket-qua-kiem-tra-an-toan', ['Tuần', 'Ngày kiểm tra', 'Gói', ...items.map((i) => i.name), 'Ghi chú', 'Người kiểm tra'], checks.map((r) => [vnDate(r.weekOf), vnDate(r.checkedOn), r.lotCode, ...items.map((i) => (r.failed.includes(i.code) ? 'Không đạt' : 'Đạt')), r.note, r.createdBy]))}><Download />Xuất Excel</Button>
              {canRecord && <Button size="sm" variant="primary" onClick={() => setCheckForm({ lotCode: '' })}><Plus />Ghi kết quả</Button>}
            </div>
          )}
          emptyText="Chưa có kết quả kiểm tra nào"
        />
      )}
      {tab === 'incidents' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={incidentColumns}
          rows={incidents}
          rowKey={(r) => r.id}
          filters={[...filters, { id: 'sev', label: 'Mức độ', options: SEVERITIES.map((o) => ({ ...o, label: `${o.label} (${data.incidents.filter((i) => i.severity === o.value).length})` })), value: severityFilter, onChange: setSeverityFilter }]}
          paging="local"
          actions={(
            <div className="flex gap-2">
              <Button size="sm" disabled={!incidents.length} onClick={() => downloadXlsx('Su-co-an-toan', ['Số', 'Ngày', 'Gói', 'Mức độ', 'Diễn biến', 'Lệnh dừng', 'Người ghi'], incidents.map((r) => [r.number, vnDate(r.occurredOn), r.lotCode, SEVERITY[r.severity], r.description, r.stopStatus ? STOP[r.stopStatus] : null, r.createdBy]))}><Download />Xuất Excel</Button>
              {canRecord && <Button size="sm" variant="primary" onClick={() => setIncidentForm(true)}><Plus />Ghi sự cố</Button>}
            </div>
          )}
          emptyText="Chưa có sự cố nào"
        />
      )}
      <Dialog open={!!checkForm} onOpenChange={(v) => !v && setCheckForm(null)}>
        {checkForm && project.code && <CheckForm project={project.code} today={data.today} row={checkForm} lots={lots.filter((l) => data.schedule.some((s) => s.code === l.value))} items={items} onDone={done} />}
      </Dialog>
      <Dialog open={incidentForm} onOpenChange={setIncidentForm}>
        {incidentForm && project.code && <IncidentForm project={project.code} today={data.today} lots={lots} onDone={done} />}
      </Dialog>
    </>
  );
}

function CheckForm({ project, today, row, lots, items, onDone }: { project: string; today: string; row: Check | { lotCode: string }; lots: Option[]; items: Item[]; onDone: () => void }) {
  const saved = 'id' in row ? row : null;
  const [lotCode, setLotCode] = useState(row.lotCode || (lots.length === 1 ? lots[0]!.value : ''));
  const [checkedOn, setCheckedOn] = useState(saved?.checkedOn ?? today);
  const [failed, setFailed] = useState<string[]>(saved?.failed ?? []);
  const [note, setNote] = useState(saved?.note ?? '');
  const [busy, setBusy] = useState(false);
  const toggle = (code: string, bad: boolean) => setFailed((f) => (bad ? [...f, code] : f.filter((c) => c !== code)));
  async function save() {
    setBusy(true);
    try {
      await (saved ? api(`/api/safety/checks/${saved.id}`, { method: 'PATCH', body: { failed, note } }) : api('/api/safety/checks', { method: 'POST', body: { projectCode: project, lotCode, checkedOn, failed, note } }));
      toast.success('Đã ghi kết quả kiểm tra');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={saved ? `Kết quả kiểm tra tuần ${vnDate(saved.weekOf)} · ${saved.lotCode}` : 'Kiểm tra an toàn tuần'} size="lg" footer={<Button variant="primary" disabled={busy || !lotCode || !checkedOn} onClick={save}>Lưu</Button>}>
      {!saved && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gói" htmlFor="lot"><Select id="lot" value={lotCode || undefined} options={lots} onChange={setLotCode} placeholder="Chọn gói" /></Field>
          <Field label="Ngày kiểm tra" htmlFor="on"><DatePicker id="on" value={checkedOn} onChange={setCheckedOn} /></Field>
        </div>
      )}
      <Field label="Đánh dấu hạng mục không đạt" htmlFor="failed">
        <div id="failed" className="grid gap-2.5 sm:grid-cols-2">
          {items.map((i) => <Checkbox key={i.code} checked={failed.includes(i.code)} onChange={(v) => toggle(i.code, v)}>{i.name}</Checkbox>)}
        </div>
      </Field>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

function IncidentForm({ project, today, lots, onDone }: { project: string; today: string; lots: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ lotCode: lots.length === 1 ? lots[0]!.value : '', occurredOn: today, severity: '', description: '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api('/api/safety/incidents', { method: 'POST', body: { ...f, projectCode: project } });
      toast.success(f.severity === 'SEVERE' ? 'Đã ghi sự cố, lệnh dừng thi công dự thảo đã gửi giám sát' : 'Đã ghi sự cố');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Ghi sự cố" size="lg" footer={<Button variant="primary" disabled={busy || !f.lotCode || !f.severity || !f.description.trim()} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Gói" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder="Chọn gói" /></Field>
        <Field label="Ngày xảy ra" htmlFor="on"><DatePicker id="on" value={f.occurredOn} onChange={(v) => set('occurredOn', v)} /></Field>
        <Field label="Mức độ" htmlFor="sev"><Select id="sev" value={f.severity || undefined} options={SEVERITIES} onChange={(v) => set('severity', v)} placeholder="Chọn mức độ" /></Field>
      </div>
      <Field label="Diễn biến" htmlFor="desc"><Textarea id="desc" rows={4} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
    </DialogContent>
  );
}
