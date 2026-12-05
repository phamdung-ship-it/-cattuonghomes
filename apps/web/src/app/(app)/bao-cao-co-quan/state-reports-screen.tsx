'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, type Column, type Tone } from '@home/ui';
import { AlarmClock, Download, FilePen, FileSignature, Plus, Printer, RefreshCw, RotateCcw, Send } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { printText } from '@/lib/print';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'DRAFT' | 'SIGNED' | 'SENT';
interface Kind { key: string; name: string; to: string; basis: string; months: number[] }
interface Report { id: string; kind: string; period: string; dueOn: string; overdue: boolean; name: string; to: string; basis: string; figures: { label: string; value: string }[]; note: string; status: Status; sentOn: string | null; sentRef: string | null }
const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Chờ ký', tone: 'warning' }, SIGNED: { label: 'Đã ký, chưa gửi', tone: 'info' }, SENT: { label: 'Đã gửi', tone: 'success' } };
const month = (p: string) => `${p.slice(5)}/${p.slice(0, 4)}`;
const fail = (e: Error) => toast.error(e.message);

/** NK-06: reports to the authorities, drafted on the 20th from the app's figures, signed, then sent. */
export function StateReportsScreen({ canDraft, canSign }: { canDraft: boolean; canSign: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<{ kinds: Kind[]; rows: Report[] }>();
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { if (project.code) api<{ kinds: Kind[]; rows: Report[] }>(`/api/state-reports?project=${project.code}`).then(setData, fail); }, [project.code]);
  useEffect(load, [load]);
  const openId = params.get('id');
  const setOpen = (id: string | null) => router.replace(`${pathname}?project=${project.code}${id ? `&id=${id}` : ''}`);
  const current = openId ? data?.rows.find((r) => r.id === openId) ?? null : null;
  const rows = data?.rows ?? [];
  const post = (r: Report, path: string, ok: string) => api(`/api/state-reports/${r.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); load(); }, fail);
  const columns: Column<Report>[] = [
    { id: 'p', header: 'Tháng', kind: 'code', value: (r) => month(r.period) },
    { id: 'n', header: 'Báo cáo', value: (r) => r.name },
    { id: 'to', header: 'Gửi', value: (r) => r.to },
    { id: 'due', header: 'Hạn', kind: 'status', cell: (r) => (r.overdue ? <Badge tone="danger">{vnDate(r.dueOn)}</Badge> : vnDate(r.dueOn)) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => (r.overdue && r.status !== 'SENT'
      ? <Badge tone="danger">{STATUS[r.status].label} · quá hạn {Math.max(1, Math.floor((Date.now() - Date.parse(`${r.dueOn.slice(0, 10)}T17:00:00Z`)) / 86_400_000) + 1)} ngày</Badge>
      : <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>) },
    { id: 'sent', header: 'Ngày gửi', kind: 'date', value: (r) => (r.sentOn ? vnDate(r.sentOn) : null) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {r.status === 'DRAFT' && canSign && <RowAction label="Ký" icon={<FileSignature />} onClick={async () => { if (await confirm('Ký báo cáo này? Số liệu sẽ được chốt.')) await post(r, 'sign', 'Đã ký'); }} />}
        {r.status === 'DRAFT' && canDraft && <RowAction label="Lấy lại số liệu" icon={<RefreshCw />} onClick={() => post(r, 'refresh', 'Đã lấy lại số liệu')} />}
        {r.status === 'SIGNED' && canDraft && <RowAction label="Ghi đã gửi" icon={<Send />} onClick={() => setOpen(r.id)} />}
        {r.status === 'SIGNED' && canSign && <RowAction label="Huỷ ký" icon={<RotateCcw />} onClick={() => post(r, 'unsign', 'Đã huỷ ký')} />}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Báo cáo gửi cơ quan nhà nước" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Chờ ký" value={String(rows.filter((r) => r.status === 'DRAFT').length)} icon={FilePen} tone="warning" />
            <StatCard label="Đã ký, chưa gửi" value={String(rows.filter((r) => r.status === 'SIGNED').length)} icon={FileSignature} tone="info" />
            <StatCard label="Quá hạn" value={String(rows.filter((r) => r.overdue).length)} icon={AlarmClock} tone={rows.some((r) => r.overdue) ? 'danger' : 'neutral'} />
            <StatCard label="Đã gửi" value={String(rows.filter((r) => r.status === 'SENT').length)} icon={Send} tone="success" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={rows} paging="local"
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpen(r.id)}
            actions={(
              <div className="flex gap-2">
                <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Bao-cao-co-quan', ['Tháng', 'Báo cáo', 'Gửi', 'Hạn', 'Trạng thái', 'Ngày gửi', 'Số tiếp nhận'], rows.map((r) => [month(r.period), r.name, r.to, vnDate(r.dueOn), STATUS[r.status].label, r.sentOn ? vnDate(r.sentOn) : null, r.sentRef]))}><Download />Xuất Excel</Button>
                {canDraft && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập báo cáo</Button>}
              </div>
            )}
            emptyText="Báo cáo được lập tự động ngày 20 của tháng đến hạn"
          />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && <Panel row={current} canDraft={canDraft} canSign={canSign} onChanged={load} />}
      </Sheet>
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && data && project.code && <AddDialog project={project.code} kinds={data.kinds} onDone={(id) => { setAdding(false); load(); setOpen(id); }} />}
      </Dialog>
    </>
  );
}

function Panel({ row, canDraft, canSign, onChanged }: { row: Report; canDraft: boolean; canSign: boolean; onChanged: () => void }) {
  const [note, setNote] = useState(row.note);
  const [sentOn, setSentOn] = useState('');
  const [sentRef, setSentRef] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(row.note), [row.id, row.note]);
  const run = async (p: Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await p; toast.success(ok); onChanged(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  const post = (path: string, body: object = {}) => api(`/api/state-reports/${row.id}/${path}`, { method: 'POST', body });
  const draft = row.status === 'DRAFT';
  return (
    <SheetContent title={row.name} description={`Tháng ${month(row.period)} · gửi ${row.to} · ${STATUS[row.status].label}`} size="lg">
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted">{row.basis}</p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
          {row.figures.map((f) => <div key={f.label} className="contents"><dt className="text-muted">{f.label}</dt><dd className="text-right tabular-nums">{f.value}</dd></div>)}
        </dl>
        <Field label="Nội dung báo cáo" htmlFor="note"><Textarea id="note" rows={6} disabled={!draft || !canDraft} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {row.status !== 'DRAFT' && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Bản đã ký</h3>
            <Attachments ownerType="state-report" ownerId={row.id} canEdit={canDraft && row.status === 'SIGNED'} />
          </section>
        )}
        {row.sentRef && <p className="text-sm">Số tiếp nhận: {row.sentRef}</p>}
        <div className="flex flex-wrap items-end justify-end gap-2 border-t border-border pt-4">
          <Button onClick={() => printText(row.name, [row.name.toUpperCase(), `Kính gửi: ${row.to}`, `Kỳ báo cáo: tháng ${month(row.period)}`, row.basis, '', ...row.figures.map((f) => `${f.label}: ${f.value}`), '', row.note].join('\n'))}><Printer />In</Button>
          {draft && canDraft && <Button disabled={busy} onClick={() => run(post('refresh'), 'Đã lấy lại số liệu')}><RefreshCw />Lấy lại số liệu</Button>}
          {draft && canDraft && <Button disabled={busy || note === row.note} onClick={() => run(api(`/api/state-reports/${row.id}`, { method: 'PATCH', body: { note } }), 'Đã lưu')}>Lưu</Button>}
          {draft && canSign && <Button variant="primary" disabled={busy || note !== row.note} onClick={async () => { if (await confirm('Ký báo cáo này? Số liệu sẽ được chốt.')) await run(post('sign'), 'Đã ký'); }}><FileSignature />Ký</Button>}
          {row.status === 'SIGNED' && canSign && <Button disabled={busy} onClick={() => run(post('unsign'), 'Đã huỷ ký')}><RotateCcw />Huỷ ký</Button>}
          {row.status === 'SIGNED' && canDraft && (
            <>
              <div className="w-44"><DatePicker value={sentOn} onChange={setSentOn} placeholder="Ngày gửi" /></div>
              <div className="w-44"><Input value={sentRef} onChange={(e) => setSentRef(e.target.value)} placeholder="Số tiếp nhận" /></div>
              <Button variant="primary" disabled={busy || !sentOn} onClick={() => run(post('sent', { sentOn, sentRef }), 'Đã ghi đã gửi')}><Send />Đã gửi</Button>
            </>
          )}
        </div>
      </div>
    </SheetContent>
  );
}

function AddDialog({ project, kinds, onDone }: { project: string; kinds: Kind[]; onDone: (id: string) => void }) {
  const now = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
  const [kind, setKind] = useState(kinds[0]?.key ?? '');
  const [period, setPeriod] = useState(now);
  const [busy, setBusy] = useState(false);
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(`${now}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); const p = d.toISOString().slice(0, 7); return { value: p, label: `Tháng ${month(p)}` }; });
  return (
    <DialogContent title="Lập báo cáo" size="md" footer={<Button variant="primary" disabled={busy || !kind} onClick={() => { setBusy(true); api<Report>('/api/state-reports', { method: 'POST', body: { projectCode: project, kind, period } }).then((r) => onDone(r.id), fail).finally(() => setBusy(false)); }}>Lập</Button>}>
      <Field label="Báo cáo" htmlFor="kind"><Select id="kind" value={kind} options={kinds.map((k) => ({ value: k.key, label: `${k.name} · ${k.to}` }))} onChange={setKind} /></Field>
      <Field label="Tháng" htmlFor="period"><Select id="period" value={period} options={months} onChange={setPeriod} /></Field>
    </DialogContent>
  );
}
