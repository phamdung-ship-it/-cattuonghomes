'use client';

import { api, Badge, Button, DataTable, downloadXlsx, formatMoneyShort, StatCard, DatePicker, Field, formatDateTime, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Sheet, Tabs, Textarea, useData, useList, type Column } from '@home/ui';
import { CalendarClock, Download, FileSignature, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { options } from '@/lib/contracts';
import { useProject, vnDate } from '@/lib/schedule';

type BondKind = 'PERFORMANCE' | 'ADVANCE' | 'WARRANTY' | 'INSURANCE';
type BondState = 'expired' | 'soon' | 'ok';
interface Bond { id: string; kind: BondKind; number: string; issuer: string; amount: string | null; expiresOn: string; days: number; state: BondState; version: number; pending: boolean; obligation: string; contract: { id: string; number: string | null; name: string } }
interface BondDetail extends Omit<Bond, 'days' | 'state' | 'pending' | 'obligation'> {
  history: { version: number; number: string; issuer: string; amount: string | null; expiresOn: string; reason: string; at: string }[];
  proposal: { number?: string; issuer?: string; amount?: string | null; expiresOn: string; reason: string } | null; request: { id: string; status: string } | null;
}
interface Held {
  id: string; number: string | null; name: string; contractor: string; retained: string; released: string; holding: string; lastClaim: { number: number; periodTo: string } | null;
  warranty: { number: string; expiresOn: string } | null; performance: { number: string; expiresOn: string } | null; warning: string | null;
}
interface Alert { id: string; kind: BondKind; number: string; contract: string; expiresOn: string; days: number; state: BondState }
const KIND: Record<BondKind, string> = { PERFORMANCE: 'Bảo lãnh thực hiện', ADVANCE: 'Bảo lãnh tạm ứng', WARRANTY: 'Bảo lãnh bảo hành', INSURANCE: 'Bảo hiểm công trình' };
const STATE: Record<BondState, { label: string; tone: 'danger' | 'warning' | 'success' }> = { expired: { label: 'Hết hạn', tone: 'danger' }, soon: { label: 'Sắp hết hạn', tone: 'warning' }, ok: { label: 'Còn hiệu lực', tone: 'success' } };

/** MN-61 «Giữ lại và bảo lãnh» (SCR-T5-15): bonds of every contract of the project, and the retention each contract holds. */
export function RetentionScreen() {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get('tab') === 'giu-lai' ? 'giu-lai' : 'bao-lanh';
  const [asOf, setAsOf] = useState('');
  const bonds = useList<Bond, { items: Bond[]; total: number; asOf?: string; cards?: { valid: number; soon: number; expiredOwed: number; validValue: number }; alerts?: Alert[]; contracts?: { id: string; number: string | null; name: string }[] }>('/api/contract-retention/bonds', { id: 'expiresOn', dir: 'asc' }, { project: project.code ?? undefined, asOf: asOf || undefined });
  const alerts = bonds.data?.alerts ?? [];
  const held = useList<Held>('/api/contract-retention', { id: 'number', dir: 'asc' }, { project: project.code ?? undefined });
  const open = (id: string) => router.push(`/so-hop-dong/${id}`);
  const [bond, setBond] = useState<string | null>(params.get('bond'));
  const bondColumns: Column<Bond>[] = [
    { id: 'number', header: 'Số hiệu', kind: 'code', value: (b) => b.number || '—' },
    { id: 'kind', header: 'Loại', value: (b) => KIND[b.kind] },
    { id: 'contract', header: 'Hợp đồng', value: (b) => b.contract.number ?? b.contract.name },
    { id: 'issuer', header: 'Bên phát hành', value: (b) => b.issuer },
    { id: 'amount', header: 'Giá trị', kind: 'money', sortable: true, value: (b) => (b.amount === null ? null : Number(b.amount)) },
    { id: 'expiresOn', header: 'Hiệu lực đến', kind: 'date', sortable: true, value: (b) => vnDate(b.expiresOn) },
    { id: 'days', header: 'Số ngày còn lại', kind: 'number', value: (b) => b.days },
    { id: 'obligation', header: 'Nghĩa vụ còn', value: (b) => b.obligation },
    { id: 'version', header: 'Phiên bản', kind: 'number', cell: (b) => <span className="flex items-center gap-1">v{b.version}{b.pending && <Badge tone="warning">Chờ duyệt</Badge>}</span> },
    { id: 'state', header: `Trạng thái tại ${bonds.data?.asOf ? vnDate(bonds.data.asOf) : 'hôm nay'}`, kind: 'status', cell: (b) => <Badge tone={STATE[b.state].tone}>{STATE[b.state].label}</Badge> },
    { id: 'actions', header: '', kind: 'actions', cell: (b) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Gia hạn, điều chỉnh" icon={<CalendarClock />} onClick={() => setBond(b.id)} />
        <RowAction label="Mở hợp đồng" icon={<FileSignature />} onClick={() => open(b.contract.id)} />
      </span>
    ) },
  ];
  const heldColumns: Column<Held>[] = [
    { id: 'number', header: 'Hợp đồng', sortable: true, cell: (h) => <span className="flex flex-col"><b className="text-navy">{h.number ?? 'Chưa có số'}</b><span className="text-xs text-muted">{h.contractor}</span></span>, value: (h) => h.number },
    { id: 'retained', header: 'Giữ lại lũy kế', kind: 'money', value: (h) => Number(h.retained) },
    { id: 'released', header: 'Đã hoàn trả', kind: 'money', value: (h) => Number(h.released) },
    { id: 'holding', header: 'Đang giữ', kind: 'money', value: (h) => Number(h.holding) },
    { id: 'last', header: 'Đợt gần nhất', value: (h) => (h.lastClaim ? `Đợt ${h.lastClaim.number} · ${vnDate(h.lastClaim.periodTo)}` : null) },
    { id: 'warranty', header: 'Bảo lãnh bảo hành còn hiệu lực', value: (h) => (h.warranty ? `${h.warranty.number || 'Có'} · đến ${vnDate(h.warranty.expiresOn)}` : 'Không có') },
    { id: 'performance', header: 'Bảo lãnh thực hiện', value: (h) => (h.performance ? `${h.performance.number || 'Có'} · đến ${vnDate(h.performance.expiresOn)}` : 'Không có') },
    { id: 'warning', header: 'Cảnh báo', kind: 'status', cell: (h) => (h.warning ? <Badge tone="warning" title={h.warning}>Đổi sang bảo lãnh</Badge> : null), filter: false },
    { id: 'actions', header: '', kind: 'actions', cell: (h) => <RowAction label="Mở hợp đồng" icon={<FileSignature />} onClick={() => open(h.id)} /> },
  ];
  return (
    <>
      <PageHeader title="Giữ lại và bảo lãnh" actions={<Button disabled={!bonds.rows?.length} onClick={async () => downloadXlsx('bao-lanh', ['Số hiệu', 'Loại', 'Hợp đồng', 'Bên phát hành', 'Giá trị', 'Hiệu lực đến', 'Số ngày còn lại', 'Nghĩa vụ còn', `Trạng thái tại ${vnDate(bonds.data?.asOf ?? null)}`], (await bonds.all()).map((b) => [b.number, KIND[b.kind], b.contract.number ?? b.contract.name, b.issuer, b.amount === null ? null : Number(b.amount), vnDate(b.expiresOn), b.days, b.obligation, STATE[b.state].label]))}><Download />Xuất Excel</Button>} />
      <Tabs className="mb-4" tabs={[{ value: 'bao-lanh', label: 'Bảo lãnh' }, { value: 'giu-lai', label: 'Giữ lại' }]} value={tab}
        onChange={(v) => { const next = new URLSearchParams(params); next.set('tab', v); router.replace(`${pathname}?${next}`, { scroll: false }); }} />
      {tab === 'bao-lanh' && bonds.data?.cards && (
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Còn hiệu lực" value={String(bonds.data.cards.valid)} icon={ShieldCheck} tone="success" />
          <StatCard label="Sắp hết hạn" value={String(bonds.data.cards.soon)} icon={CalendarClock} tone={bonds.data.cards.soon ? 'warning' : 'success'} />
          <StatCard label="Đã hết hạn còn nghĩa vụ" value={String(bonds.data.cards.expiredOwed)} icon={ShieldAlert} tone={bonds.data.cards.expiredOwed ? 'danger' : 'success'} />
          <StatCard label="Giá trị bảo lãnh còn hiệu lực" value={formatMoneyShort(bonds.data.cards.validValue)} icon={Wallet} tone="info" />
        </div>
      )}
      {tab === 'bao-lanh' && bonds.data && (
        <section className="mb-5 rounded-lg border border-border bg-card p-4">
          <h3 className="text-sm font-semibold text-navy">Cảnh báo bảo lãnh{alerts.length ? <span className="ml-2 font-normal text-muted">{alerts.length} bảo lãnh cần xử lý</span> : null}</h3>
          {alerts.length ? (
            <ul className="mt-2 flex flex-col gap-1.5 text-sm">
              {alerts.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left hover:text-primary" onClick={() => setBond(a.id)}>
                    <Badge tone={STATE[a.state].tone}>{a.state === 'expired' ? `Hết hạn ${-a.days} ngày, còn nghĩa vụ` : `Còn ${a.days} ngày`}</Badge>
                    <span>{KIND[a.kind]} {a.number}</span><span className="text-muted">· {a.contract} · đến {vnDate(a.expiresOn)}</span>
                  </button>
                </li>
              ))}
              {alerts.length > 8 && <li className="text-muted">và {alerts.length - 8} bảo lãnh khác</li>}
            </ul>
          ) : <p className="mt-1 text-sm text-muted">Không có bảo lãnh sắp hết hạn hoặc đã hết hạn mà nghĩa vụ còn.</p>}
        </section>
      )}
      {tab === 'bao-lanh' ? (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={bondColumns} rows={bonds.rows} rowKey={(b) => b.id} loading={bonds.loading} onRowClick={(b) => setBond(b.id)}
          search={{ ...bonds.search, placeholder: 'Tìm số hợp đồng, nhà thầu…' }}
          filters={[
            { id: 'contract', label: 'Hợp đồng', options: (bonds.data?.contracts ?? []).map((c) => ({ value: c.id, label: c.number ?? c.name })), ...bonds.filter('contract') },
            { id: 'kind', label: 'Loại bảo đảm', options: options(KIND), ...bonds.filter('kind') },
            { id: 'state', label: 'Trạng thái', options: options(STATE), ...bonds.filter('state') },
          ]}
          actions={<span className="flex items-center gap-2 text-sm text-muted"><label htmlFor="as-of">Tại ngày</label><DatePicker id="as-of" value={asOf} onChange={setAsOf} /></span>}
          sort={bonds.sort} onSortChange={bonds.onSortChange} paging={bonds.paging} emptyText="Chưa có bảo lãnh nào" />
      ) : (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={heldColumns} rows={held.rows} rowKey={(h) => h.id} loading={held.loading} onRowClick={(h) => open(h.id)}
          search={{ ...held.search, placeholder: 'Tìm số hợp đồng, nhà thầu…' }} sort={held.sort} onSortChange={held.onSortChange} paging={held.paging} emptyText="Chưa có hợp đồng nào đang giữ lại" />
      )}
      <Sheet open={!!bond} onOpenChange={(v) => !v && setBond(null)}>{bond && <BondSheet id={bond} onDone={() => { setBond(null); bonds.reload(); }} />}</Sheet>
    </>
  );
}

/** K5: a bond's versions; an extension or change is proposed here and takes effect once BOND_VERSION is approved. */
function BondSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: b } = useData<BondDetail>(`/api/contract-retention/bonds/${id}`);
  const [f, setF] = useState<{ number: string; issuer: string; amount: number | null; expiresOn: string; reason: string } | null>(null);
  const form = f ?? (b ? { number: b.number, issuer: b.issuer, amount: b.amount === null ? null : Number(b.amount), expiresOn: b.expiresOn, reason: '' } : null);
  const set = (k: 'number' | 'issuer' | 'expiresOn' | 'reason') => (v: string) => setF({ ...form!, [k]: v });
  const pending = b?.request?.status === 'PENDING';
  return (
    <RecordSheet title={b ? `${KIND[b.kind]} ${b.number}` : 'Bảo lãnh'} description={b ? `${b.contract.number ?? b.contract.name} · phiên bản ${b.version}` : undefined} size="lg" readOnly={!b || pending}
      saveLabel="Gửi duyệt phiên bản mới" canSave={!!form?.expiresOn && (form?.reason.trim().length ?? 0) >= 10}
      onSave={() => api(`/api/contract-retention/bonds/${id}/versions`, { method: 'POST', body: { number: form!.number, issuer: form!.issuer, amount: form!.amount === null ? null : String(Math.round(form!.amount)), expiresOn: form!.expiresOn, reason: form!.reason } })}
      saved="Đã gửi duyệt phiên bản mới" onDone={onDone}
      actions={b?.request ? <Link href={`/phe-duyet/${b.request.id}`} className="text-sm text-primary hover:underline">Hồ sơ duyệt</Link> : undefined}>
      {b && form && (
        <>
          {pending && b.proposal ? (
            <p className="rounded-md bg-warning/10 p-2 text-sm">Chờ duyệt: hiệu lực đến {vnDate(b.proposal.expiresOn)}{b.proposal.amount ? ` · ${Number(b.proposal.amount).toLocaleString('vi-VN')} đ` : ''} · {b.proposal.reason}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Số hiệu" htmlFor="number"><Input id="number" value={form.number} onChange={(e) => set('number')(e.target.value)} /></Field>
                <Field label="Bên phát hành" htmlFor="issuer"><Input id="issuer" value={form.issuer} onChange={(e) => set('issuer')(e.target.value)} /></Field>
                <Field label="Giá trị" htmlFor="amount"><MoneyInput id="amount" value={form.amount} onChange={(v) => setF({ ...form, amount: v })} /></Field>
                <Field label="Hiệu lực đến" htmlFor="expiresOn"><DatePicker id="expiresOn" value={form.expiresOn} onChange={set('expiresOn')} /></Field>
              </div>
              <Field label="Lý do gia hạn, điều chỉnh" htmlFor="reason"><Textarea id="reason" rows={2} value={form.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>
            </>
          )}
          {/* short list: the few earlier versions of one bond. */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            rows={[...b.history].reverse()} rowKey={(h) => String(h.version)} emptyText="Chưa có phiên bản trước"
            columns={[
              { id: 'v', header: 'Phiên bản', value: (h) => `v${h.version}` },
              { id: 'number', header: 'Số hiệu', value: (h) => h.number || null },
              { id: 'amount', header: 'Giá trị', kind: 'money', value: (h) => (h.amount === null ? null : Number(h.amount)) },
              { id: 'expiresOn', header: 'Hiệu lực đến', kind: 'date', value: (h) => vnDate(h.expiresOn) },
              { id: 'reason', header: 'Lý do thay', value: (h) => h.reason },
              { id: 'at', header: 'Thay lúc', value: (h) => formatDateTime(h.at) },
            ]} />
        </>
      )}
    </RecordSheet>
  );
}
