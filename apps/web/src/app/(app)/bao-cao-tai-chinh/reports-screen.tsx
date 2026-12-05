'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, confirm, DataTable, downloadXlsx, Field, formatMoney, PageHeader, RowAction, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, type Column } from '@home/ui';
import { Download, Lock, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CashCharts } from '@/lib/cash-charts';
import { monthLabel } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

type Kind = 'MONTH' | 'QUARTER';
interface Row { id: string; period: string; dueOn: string; late: boolean; approvedAt: string | null; approvedBy: string | null }
interface List { kind: Kind; last: string; lastMissing: boolean; canApprove: boolean; rows: Row[] }
interface Figures {
  from: string; to: string;
  summary: { cash: string | null; paidOut: string; operatingBudget: string; operatingActual: string; projectForecastOver: number; owed: string; advancesLate: number; shortfall: { month: string; closing: string; floor: string; urgent: boolean } | null };
  operating: { department: string; budget: string; actual: string; variance: string }[];
  projects: { project: string; budget: string; committed: string; spent: string; forecast: string; paid: string }[];
  debts: { owed: string; misa: string; unconfirmed: number; dueOut: string; dueCount: number; advancesLate: { code: string; purpose: string; person: string; amount: string; settleBy: string; days: number }[]; deduct: number };
  cash: { closing: string | null; paidOut: string; rows: { month: string; inflow: string; outflow: string; closing: string; short: boolean }[]; shortfall: Figures['summary']['shortfall'] };
  capital: { loans: string; loanCount: number; overdue: number; interestPaid: string; guarantees: string; guaranteeCount: number };
}
interface Report { id: string; kind: Kind; period: string; figures: Figures; note: string; dueOn: string; approvedAt: string | null; approvedBy: string | null; canApprove: boolean }

const label = (kind: Kind, p: string) => (kind === 'MONTH' ? `Tháng ${monthLabel(p)}` : `Quý ${p.slice(6)} năm tài chính ${p.slice(0, 4)}`);
const fail = (e: Error) => toast.error(e.message);
const m = (v: string | null) => (v === null ? '—' : formatMoney(v));

/** BC-M-03 / BC-Q-02: drafted from the books on the 1st, approved by the chief accountant, which closes the month. */
export function FinanceReportsScreen({ canDraft }: { canDraft: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const kind: Kind = params.get('kind') === 'QUARTER' ? 'QUARTER' : 'MONTH';
  const openId = params.get('id');
  const [data, setData] = useState<List>();
  const load = useCallback(() => { api<List>(`/api/finance/reports?kind=${kind}`).then(setData, fail); }, [kind]);
  useEffect(load, [load]);
  const post = (r: Row, path: string, ok: string) => api(`/api/finance/reports/${r.id}/${path}`, { method: 'POST' }).then(() => { toast.success(ok); load(); }, fail);
  const go = (k: Kind, id?: string | null) => router.replace(`${pathname}?kind=${k}${id ? `&id=${id}` : ''}`);
  const columns: Column<Row>[] = [
    { id: 'p', header: 'Kỳ', value: (r) => label(kind, r.period) },
    { id: 'd', header: 'Hạn duyệt', kind: 'status', cell: (r) => (r.late ? <Badge tone="danger">{vnDate(r.dueOn)}</Badge> : vnDate(r.dueOn)) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => (r.approvedAt ? <Badge tone="success">{kind === 'MONTH' ? 'Đã duyệt, đã khoá sổ' : 'Đã duyệt'}</Badge> : <Badge tone={r.late ? 'danger' : 'warning'}>Chờ Kế toán trưởng duyệt{r.late ? ` · trễ ${Math.max(1, Math.round((Date.parse(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })) - Date.parse(r.dueOn.slice(0, 10))) / 86_400_000))} ngày` : ''}</Badge>) },
    { id: 'b', header: 'Người duyệt', value: (r) => r.approvedBy },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {!r.approvedAt && data?.canApprove && <RowAction label={kind === 'MONTH' ? 'Duyệt và khoá sổ' : 'Duyệt'} icon={<Lock />} onClick={async () => { if (await confirm(kind === 'MONTH' ? 'Duyệt báo cáo và khoá sổ tháng? Sau khi khoá không ghi chi, huỷ chứng từ trong tháng này được nữa.' : 'Duyệt báo cáo quý?')) await post(r, 'approve', 'Đã duyệt'); }} />}
        {!r.approvedAt && canDraft && <RowAction label="Lấy lại số liệu" icon={<RefreshCw />} onClick={() => post(r, 'refresh', 'Đã lấy lại số liệu')} />}
        {r.approvedAt && data?.canApprove && <RowAction label="Mở lại" icon={<RotateCcw />} onClick={async () => { if (await confirm('Mở lại kỳ đã khoá để điều chỉnh?')) await post(r, 'reopen', 'Đã mở lại'); }} />}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Báo cáo tài chính" actions={canDraft && data?.lastMissing && <Button size="sm" variant="primary" onClick={() => api<{ id: string }>('/api/finance/reports', { method: 'POST', body: { kind, period: data.last } }).then((r) => { load(); go(kind, r.id); }, fail)}><Plus />Lập báo cáo {label(kind, data.last).toLowerCase()}</Button>} />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={[{ value: 'MONTH', label: 'Tháng' }, { value: 'QUARTER', label: 'Quý' }]} value={kind} onChange={(v) => go(v as Kind)} />
      {!data ? <Skeleton className="h-64" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={data.rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => go(kind, r.id)} emptyText="Báo cáo được lập nháp tự động ngày đầu kỳ sau" />}
      <Sheet open={!!openId} onOpenChange={(v) => !v && go(kind)}>
        {openId && <ReportPanel id={openId} canDraft={canDraft} onChanged={load} />}
      </Sheet>
    </>
  );
}

function ReportPanel({ id, canDraft, onChanged }: { id: string; canDraft: boolean; onChanged: () => void }) {
  const [r, setR] = useState<Report>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api<Report>(`/api/finance/reports/${id}`).then((x) => { setR(x); setNote(x.note); }, fail); }, [id]);
  useEffect(load, [load]);
  if (!r) return <SheetContent title="Báo cáo tài chính" size="xl"><Skeleton className="h-96" /></SheetContent>;
  const f = r.figures;
  const run = async (p: Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await p; toast.success(ok); load(); onChanged(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  const draft = !r.approvedAt;
  const s = f.summary;
  const facts: [string, string][] = [
    ['Số dư cuối kỳ', m(s.cash)], ['Đã chi trong kỳ', m(s.paidOut)], ['Chi phí hoạt động: ngân sách / thực tế', `${m(s.operatingBudget)} / ${m(s.operatingActual)}`],
    ['Dự án dự báo vượt ngân sách', String(s.projectForecastOver)], ['Còn phải trả theo hợp đồng', m(s.owed)], ['Tạm ứng quá hạn', String(s.advancesLate)],
    ['Thiếu hụt dòng tiền', s.shortfall ? `${monthLabel(s.shortfall.month)} · cuối kỳ ${formatMoney(s.shortfall.closing)}` : 'Không'],
  ];
  const excel = () => downloadXlsx(`Bao-cao-tai-chinh-${r.period}`, ['Phần', 'Mục', 'Ngân sách', 'Thực tế / cam kết', 'Chênh lệch / dự báo', 'Ghi chú'], [
    ...facts.map(([k, v]) => ['1. Tóm tắt', k, null, v, null, null]),
    ...f.operating.map((o) => ['2. Chi phí hoạt động', o.department, Number(o.budget), Number(o.actual), Number(o.variance), null]),
    ...f.projects.map((p) => ['3. Chi phí dự án', p.project, Number(p.budget), Number(p.committed), Number(p.forecast), `Đã chi trong kỳ ${formatMoney(p.paid)}`]),
    ['4. Công nợ', 'Phải trả theo sổ hợp đồng', null, Number(f.debts.owed), null, `MISA ${formatMoney(f.debts.misa)}`],
    ...f.debts.advancesLate.map((a) => ['4. Công nợ', `Tạm ứng ${a.code} · ${a.person}`, null, Number(a.amount), null, `Quá hạn ${a.days} ngày`]),
    ...f.cash.rows.map((c) => ['5. Dòng tiền', monthLabel(c.month), Number(c.inflow), Number(c.outflow), Number(c.closing), c.short ? 'Thiếu hụt' : null]),
    ['6. Vốn', 'Dư nợ vay', null, Number(f.capital.loans), null, `${f.capital.loanCount} khoản`], ['6. Vốn', 'Lãi vay đã trả trong kỳ', null, Number(f.capital.interestPaid), null, null], ['6. Vốn', 'Bảo lãnh còn hiệu lực', null, Number(f.capital.guarantees), null, `${f.capital.guaranteeCount} bảo lãnh`],
    ['7. Kiến nghị', note, null, null, null, null],
  ]);
  return (
    <SheetContent
      title={`Báo cáo tài chính ${label(r.kind, r.period).toLowerCase()}`}
      description={draft ? `Nháp · hạn duyệt ${vnDate(r.dueOn)}` : `Đã duyệt ${vnDate(r.approvedAt!.slice(0, 10))} · ${r.approvedBy ?? ''}`}
      size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button onClick={excel}><Download />Xuất Excel</Button>
        {draft && canDraft && <Button disabled={busy} onClick={() => run(api(`/api/finance/reports/${id}/refresh`, { method: 'POST' }), 'Đã lấy lại số liệu')}><RefreshCw />Lấy lại số liệu</Button>}
        {draft && canDraft && <Button disabled={busy || note === r.note} onClick={() => run(api(`/api/finance/reports/${id}`, { method: 'PATCH', body: { note } }), 'Đã lưu')}>Lưu</Button>}
        {draft && r.canApprove && <Button variant="primary" disabled={busy || note !== r.note} onClick={async () => { if (await confirm(r.kind === 'MONTH' ? 'Duyệt báo cáo và khoá sổ tháng? Sau khi khoá không ghi chi, huỷ chứng từ trong tháng này được nữa.' : 'Duyệt báo cáo quý?')) await run(api(`/api/finance/reports/${id}/approve`, { method: 'POST' }), 'Đã duyệt'); }}><Lock />{r.kind === 'MONTH' ? 'Duyệt và khoá sổ' : 'Duyệt'}</Button>}
        {!draft && r.canApprove && <Button disabled={busy} onClick={async () => { if (await confirm('Mở lại kỳ đã khoá để điều chỉnh?')) await run(api(`/api/finance/reports/${id}/reopen`, { method: 'POST' }), 'Đã mở lại'); }}><RotateCcw />Mở lại</Button>}
      </div>}
    >
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader title="1. Tóm tắt" />
          <CardContent><dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right tabular-nums">{v}</dd></div>)}</dl></CardContent>
        </Card>
        <Card>
          <CardHeader title="2. Chi phí hoạt động theo phòng" />
          <CardContent>
            {f.operating.length > 0 && <div className="mb-4"><BarsChart data={f.operating.map((o) => ({ d: o.department, budget: Number(o.budget), actual: Number(o.actual) }))} x="d" horizontal format={formatMoney} height={Math.max(160, f.operating.length * 44)} series={[{ key: 'budget', label: 'Ngân sách kỳ', color: 'var(--border-strong)' }, { key: 'actual', label: 'Thực tế' }]} /></div>}
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[
              { id: 'd', header: 'Phòng', value: (o) => o.department },
              { id: 'b', header: 'Ngân sách kỳ', kind: 'number', value: (o) => formatMoney(o.budget) },
              { id: 'a', header: 'Thực tế (MISA)', kind: 'number', value: (o) => formatMoney(o.actual) },
              { id: 'v', header: 'Chênh lệch', kind: 'number', cell: (o) => <span className={Number(o.variance) < 0 ? 'text-danger' : ''}>{formatMoney(o.variance)}</span> },
            ]} rows={f.operating} rowKey={(o) => o.department} emptyText="Chưa có ngân sách hoặc số MISA của kỳ" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="3. Chi phí dự án" />
          <CardContent>
            {f.projects.length > 0 && <div className="mb-4"><BarsChart data={f.projects.map((p) => ({ p: p.project, budget: Number(p.budget), committed: Number(p.committed), forecast: Number(p.forecast) }))} x="p" horizontal format={formatMoney} height={Math.max(160, f.projects.length * 56)} series={[{ key: 'budget', label: 'Ngân sách', color: 'var(--border-strong)' }, { key: 'committed', label: 'Đã cam kết' }, { key: 'forecast', label: 'Dự báo hoàn thành', color: 'var(--chart-2)' }]} /></div>}
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[
              { id: 'p', header: 'Dự án', value: (p) => p.project },
              { id: 'b', header: 'Ngân sách', kind: 'number', value: (p) => formatMoney(p.budget) },
              { id: 'c', header: 'Đã cam kết', kind: 'number', value: (p) => formatMoney(p.committed) },
              { id: 'f', header: 'Dự báo hoàn thành', kind: 'number', cell: (p) => <span className={BigInt(p.forecast) > BigInt(p.budget) ? 'text-danger' : ''}>{formatMoney(p.forecast)}</span> },
              { id: 'k', header: 'Đã chi trong kỳ', kind: 'number', value: (p) => formatMoney(p.paid) },
            ]} rows={f.projects} paging="local" rowKey={(p) => p.project} emptyText="Chưa có ngân sách dự án" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="4. Công nợ và tạm ứng" />
          <CardContent className="flex flex-col gap-3">
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">Còn phải trả theo sổ hợp đồng</dt><dd className="text-right tabular-nums">{formatMoney(f.debts.owed)}</dd>
              <dt className="text-muted">MISA ghi nhận</dt><dd className="text-right tabular-nums">{formatMoney(f.debts.misa)}</dd>
              <dt className="text-muted">Công nợ chưa xác nhận</dt><dd className="text-right tabular-nums">{f.debts.unconfirmed}</dd>
              <dt className="text-muted">Đề nghị đã duyệt đến hạn chưa chi</dt><dd className="text-right tabular-nums">{f.debts.dueCount} · {formatMoney(f.debts.dueOut)}</dd>
            </dl>
            {f.debts.advancesLate.length > 0 && <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[
              { id: 'c', header: 'Tạm ứng', kind: 'code', value: (a) => a.code },
              { id: 'p', header: 'Người nhận', value: (a) => a.person },
              { id: 'n', header: 'Nội dung', value: (a) => a.purpose },
              { id: 'd', header: 'Hạn hoàn ứng', kind: 'status', cell: (a) => <Badge tone="danger">{vnDate(a.settleBy)} · {a.days} ngày</Badge> },
              { id: 'a', header: 'Số tiền', kind: 'number', value: (a) => formatMoney(a.amount) },
            ]} rows={f.debts.advancesLate} rowKey={(a) => a.code} />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="5. Dòng tiền 12 tháng tới" />
          <CardContent>
            <CashCharts plain rows={f.cash.rows} />
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={[
              { id: 'm', header: 'Tháng', kind: 'code', value: (c) => monthLabel(c.month) },
              { id: 'i', header: 'Thu', kind: 'number', value: (c) => formatMoney(c.inflow) },
              { id: 'o', header: 'Chi', kind: 'number', value: (c) => formatMoney(c.outflow) },
              { id: 'c', header: 'Cuối kỳ', kind: 'number', cell: (c) => <span className={c.short ? 'font-semibold text-danger' : ''}>{formatMoney(c.closing)}</span> },
            ]} rows={f.cash.rows} rowKey={(c) => c.month} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="6. Vốn" />
          <CardContent>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">Dư nợ vay</dt><dd className="text-right tabular-nums">{formatMoney(f.capital.loans)} · {f.capital.loanCount} khoản{f.capital.overdue ? ` · ${f.capital.overdue} quá hạn` : ''}</dd>
              <dt className="text-muted">Lãi vay đã trả trong kỳ</dt><dd className="text-right tabular-nums">{formatMoney(f.capital.interestPaid)}</dd>
              <dt className="text-muted">Bảo lãnh còn hiệu lực</dt><dd className="text-right tabular-nums">{formatMoney(f.capital.guarantees)} · {f.capital.guaranteeCount}</dd>
            </dl>
          </CardContent>
        </Card>
        <Field label="7. Thuế, tuân thủ và kiến nghị" htmlFor="note"><Textarea id="note" rows={5} disabled={!draft || !canDraft} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </SheetContent>
  );
}
