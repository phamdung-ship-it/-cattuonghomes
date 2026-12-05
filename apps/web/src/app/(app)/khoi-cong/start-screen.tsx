'use client';

import { api, Badge, Button, cn, DataTable, DatePicker, Field, Input, PageHeader, RowAction, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, type Column, type Tone } from '@home/ui';
import { CircleCheck, CircleX, Flag, Hourglass, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Check { key: string; label: string; ok: boolean; detail: string; owner: string; ownerTitle: string; href: string | null }
interface Lot {
  code: string; name: string; startMonth: number; startOn: string | null; milestone: { code: string | null; name: string } | null;
  siteHandedOn: string | null; siteHandoverRef: string | null; supervisor: string | null; supervisorCert: string | null;
  order: { on: string; ref: string | null; by: string | null; override: string | null } | null;
  pending: { id: string; on: string; ref: string; override: string } | null;
  checks: Check[]; ready: boolean;
}

function state(l: Lot): { label: string; tone: Tone } {
  if (l.order) return { label: `Đã khởi công ${vnDate(l.order.on)}`, tone: 'success' };
  if (l.pending) return { label: 'Chờ Giám đốc Khối duyệt', tone: 'info' };
  if (l.ready) return { label: 'Đủ điều kiện', tone: 'info' };
  return { label: `Còn thiếu ${l.checks.filter((c) => !c.ok).length}`, tone: 'warning' };
}

const COLUMNS: Column<Lot>[] = [
  { id: 'code', header: 'Gói', kind: 'code', value: (l) => l.code },
  { id: 'name', header: 'Tên gói', value: (l) => l.name },
  { id: 'start', header: 'Khởi công theo kế hoạch', kind: 'date', value: (l) => vnDate(l.startOn) },
  {
    id: 'checks', header: 'Điều kiện',
    cell: (l) => (
      <span className="flex items-center gap-1" aria-label={`${l.checks.filter((c) => c.ok).length}/${l.checks.length} điều kiện đạt`}>
        {l.checks.map((c) => <span key={c.key} title={`${c.label}: ${c.detail}`} className={cn('size-2.5 rounded-full', c.ok ? 'bg-success' : 'bg-border-strong')} />)}
        <span className="ml-1.5 text-sm tabular-nums text-muted">{l.checks.filter((c) => c.ok).length}/{l.checks.length}</span>
      </span>
    ),
  },
  { id: 'state', header: 'Trạng thái', kind: 'status', cell: (l) => <span className="flex flex-wrap gap-1"><Badge tone={state(l).tone}>{state(l).label}</Badge>{l.order?.override && <Badge tone="danger">Vượt cổng</Badge>}</span> },
];

/** C-01 / PL-03: each lot's readiness to start, the way a site readiness checklist reads, and its start order. */
export function StartScreen({ canPrepare, canOrder, approver, bare = false }: { canPrepare: boolean; canOrder: boolean; approver: boolean; bare?: boolean }) {
  const project = useProject();
  const [data, setData] = useState<{ today: string; lots: Lot[] }>();
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    if (project.code) api<{ today: string; lots: Lot[] }>(`/api/schedule/${project.code}/start`).then(setData, (e: Error) => toast.error(e.message));
  }, [project.code]);
  useEffect(load, [load]);
  const lots = data?.lots ?? [];
  const current = lots.find((l) => l.code === open);
  // Issuing needs a date and order number, so the row's step opens the lot's panel at its order form.
  const columns: Column<Lot>[] = [...COLUMNS, {
    id: 'act', header: '', kind: 'actions', cell: (l) => (canOrder && !l.order && !l.pending
      ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={l.ready ? 'Phát lệnh khởi công' : approver ? 'Vượt cổng và phát lệnh' : 'Gửi Giám đốc Khối duyệt'} icon={<Flag />} onClick={() => setOpen(l.code)} /></span>
      : null),
  }];

  return (
    <>
      {!bare && <><PageHeader title="Điều kiện khởi công" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} /><ScreenTabs /></>}
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Đã khởi công" value={`${lots.filter((l) => l.order).length}/${lots.length}`} hint={lots.some((l) => l.order?.override) ? `${lots.filter((l) => l.order?.override).length} gói vượt cổng` : undefined} icon={Flag} tone="success" />
            <StatCard label="Đủ điều kiện, chờ phát lệnh" value={String(lots.filter((l) => !l.order && l.ready).length)} icon={Hourglass} tone="info" />
            <StatCard label="Đang bị chặn" value={String(lots.filter((l) => !l.order && !l.ready).length)} icon={ShieldAlert} tone={lots.some((l) => !l.order && !l.ready) ? 'warning' : 'success'} />
          </div>
          {/* short list: one row per lot, nine for Đại Hưng Phát */}
          <DataTable columns={columns} rows={lots} rowKey={(l) => l.code} onRowClick={(l) => setOpen(l.code)} emptyText="Dự án chưa có gói nào" />
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && project.code && data && <LotPanel key={current.code} project={project.code} lot={current} today={data.today} canPrepare={canPrepare} canOrder={canOrder} approver={approver} onDone={load} onClose={() => { setOpen(null); load(); }} />}
      </Sheet>
    </>
  );
}

function LotPanel({ project, lot, today, canPrepare, canOrder, approver, onDone, onClose }: { project: string; lot: Lot; today: string; canPrepare: boolean; canOrder: boolean; approver: boolean; onDone: () => void; onClose: () => void }) {
  // Short of the conditions, only Giám đốc Khối issues at once; anyone else sends it to her.
  const asks = !lot.ready && !approver;
  const [f, setF] = useState({ siteHandedOn: lot.siteHandedOn ?? today, siteHandoverRef: lot.siteHandoverRef ?? '', supervisor: lot.supervisor ?? '', supervisorCert: lot.supervisorCert ?? '' });
  const [o, setO] = useState({ on: today, ref: '', override: '' });
  const [busy, setBusy] = useState(false);
  const editable = canPrepare && !lot.order;
  const dirty = f.siteHandedOn !== (lot.siteHandedOn ?? '') || f.siteHandoverRef !== (lot.siteHandoverRef ?? '') || f.supervisor !== (lot.supervisor ?? '') || f.supervisorCert !== (lot.supervisorCert ?? '');

  async function send(run: () => Promise<unknown>, ok: string, close = false) {
    setBusy(true);
    try {
      await run();
      toast.success(ok);
      if (close) onClose();
      else onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetContent title={`${lot.code} · ${lot.name}`} description={state(lot).label} size="lg">
      <div className="flex flex-col gap-5">
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {lot.checks.map((c) => (
            <li key={c.key} className="flex gap-3 p-3">
              {c.ok ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" /> : <CircleX className="mt-0.5 size-5 shrink-0 text-danger" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{c.label}</p>
                <p className="text-sm text-muted">{c.href && c.ok ? <Link className="text-link" href={c.href}>{c.detail}</Link> : c.detail}</p>
                {!c.ok && <p className="mt-0.5 text-sm text-muted">{c.ownerTitle}{c.href && <> · <Link className="text-primary hover:underline" href={c.href}>Mở</Link></>}</p>}
              </div>
            </li>
          ))}
        </ul>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-navy">Hồ sơ hiện trường</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày bàn giao mặt bằng" htmlFor="siteOn"><DatePicker id="siteOn" value={f.siteHandedOn} disabled={!editable} onChange={(v) => setF({ ...f, siteHandedOn: v })} /></Field>
            <Field label="Số biên bản bàn giao" htmlFor="siteRef"><Input id="siteRef" value={f.siteHandoverRef} disabled={!editable} onChange={(e) => setF({ ...f, siteHandoverRef: e.target.value })} placeholder={`VD: 01/BBBG-${lot.code}`} /></Field>
            <Field label="Giám sát được phân công" htmlFor="sup"><Input id="sup" value={f.supervisor} disabled={!editable} onChange={(e) => setF({ ...f, supervisor: e.target.value })} placeholder="VD: Nguyễn Văn A" /></Field>
            <Field label="Số chứng chỉ hành nghề giám sát" htmlFor="cert"><Input id="cert" value={f.supervisorCert} disabled={!editable} onChange={(e) => setF({ ...f, supervisorCert: e.target.value })} placeholder="VD: BNI-00012345" /></Field>
          </div>
          {editable && (
            <div className="flex justify-end">
              <Button disabled={busy || !dirty} onClick={() => send(() => api(`/api/schedule/${project}/start/${lot.code}`, { method: 'PATCH', body: { ...f, siteHandedOn: f.siteHandedOn || null } }), 'Đã lưu hồ sơ hiện trường')}>Lưu</Button>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-navy">Lệnh khởi công</h3>
          {lot.order ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">Số lệnh</dt><dd>{lot.order.ref}</dd>
              <dt className="text-muted">Ngày phát</dt><dd>{vnDate(lot.order.on)}</dd>
              {lot.order.by && <><dt className="text-muted">Người phát</dt><dd>{lot.order.by}</dd></>}
              {lot.order.override && <><dt className="text-muted">Lý do vượt cổng</dt><dd className="text-danger">{lot.order.override}</dd></>}
            </dl>
          ) : lot.pending ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">Trạng thái</dt><dd><Link className="text-primary hover:underline" href={`/phe-duyet/${lot.pending.id}`}>Chờ Giám đốc Khối duyệt</Link></dd>
              <dt className="text-muted">Số lệnh</dt><dd>{lot.pending.ref}</dd>
              <dt className="text-muted">Ngày phát</dt><dd>{vnDate(lot.pending.on)}</dd>
              <dt className="text-muted">Lý do vượt cổng</dt><dd>{lot.pending.override}</dd>
            </dl>
          ) : canOrder ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ngày phát lệnh" htmlFor="orderOn"><DatePicker id="orderOn" value={o.on} onChange={(v) => setO({ ...o, on: v })} /></Field>
                <Field label="Số lệnh khởi công" htmlFor="orderRef"><Input id="orderRef" value={o.ref} onChange={(e) => setO({ ...o, ref: e.target.value })} placeholder={`VD: 01/LKC-${lot.code}`} /></Field>
              </div>
              {!lot.ready && <Field label="Lý do vượt cổng" htmlFor="override"><Textarea id="override" rows={2} value={o.override} onChange={(e) => setO({ ...o, override: e.target.value })} placeholder="VD: Giấy phép xây dựng đã có kết quả thẩm định, chờ ký; nhà thầu đã huy động đủ" /></Field>}
              <div className="flex justify-end">
                <Button
                  variant={lot.ready ? 'primary' : 'danger'}
                  disabled={busy || dirty || !o.on || !o.ref.trim() || (!lot.ready && o.override.trim().length < 10)}
                  onClick={() => send(() => api(`/api/schedule/${project}/start/${lot.code}/order`, { method: 'POST', body: { on: o.on, ref: o.ref, ...(!lot.ready && { override: o.override }) } }), asks ? 'Đã gửi Giám đốc Khối duyệt' : `Đã phát lệnh khởi công ${lot.code}`, true)}
                >
                  <Flag />{lot.ready ? 'Phát lệnh khởi công' : asks ? 'Gửi Giám đốc Khối duyệt' : 'Vượt cổng và phát lệnh'}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">{lot.ready ? 'Đủ điều kiện, chờ Trưởng phòng QLDA hoặc Giám đốc Khối phát lệnh.' : 'Chưa phát lệnh.'}</p>
          )}
        </section>
      </div>
    </SheetContent>
  );
}
