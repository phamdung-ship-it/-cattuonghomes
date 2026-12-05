'use client';

import { api, Badge, Button, confirm, DataTable, downloadXlsx, Field, formatMoney, formatUnit, MoneyInput, PageHeader, RowAction, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Tone } from '@home/ui';
import { CheckCheck, Download, FileCheck2, Hourglass, Landmark, RotateCcw, Send, Wallet } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Bị trả lại', tone: 'danger' },
};
interface Row { id: string; number: string; name: string; kind: string; contractor: string; lotCode: string | null; status: string; value: string; settledValue: string | null; settlement: { id: string; status: Status; works: string; balance: string } | null }
interface Figures { works: string; penalty: string; paid: string; retention: string; balance: string; lines: { code: string; name: string; unit: string; accepted: string; unitPrice: string; amount: string }[] }
interface Detail { contract: { id: string; number: string | null; name: string; contractor: string; lotCode: string | null; status: string; value: string; appendixValue: string | null }; live: Figures; saved: (Figures & { id: string; status: Status; extraPenalty: string; note: string }) | null; blockers: string[] }
interface Group { costGroupCode: string | null; name: string; budget: string; settled: string }
interface Project { live: { groups: Group[]; contracts: string; others: string; total: string; open: string[]; count: number }; saved: { status: Status; groups: Group[]; contracts: string; others: string; total: string; note: string } | null }

const fail = (e: Error) => toast.error(e.message);

/** TT-07 and TT-08: each contract's final account, then the project's capital settlement. */
export function SettlementsScreen({ canEdit, canProject }: { canEdit: boolean; canProject: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get('tab') === 'du-an' ? 'du-an' : 'hop-dong';
  const go = (q: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(q)) v === null ? next.delete(k) : next.set(k, v);
    router.replace(`${pathname}?${next}`);
  };
  return (
    <>
      <PageHeader title="Quyết toán" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={[{ value: 'hop-dong', label: 'Quyết toán hợp đồng' }, { value: 'du-an', label: 'Quyết toán vốn dự án' }]} value={tab} onChange={(v) => go({ tab: v === 'du-an' ? 'du-an' : null, contract: null })} />
      {project.code && (tab === 'hop-dong'
        ? <Contracts project={project.code} canEdit={canEdit} open={params.get('contract')} onOpen={(id) => go({ contract: id })} />
        : <ProjectSettlement project={project.code} canEdit={canProject} />)}
    </>
  );
}

function Contracts({ project, canEdit, open, onOpen }: { project: string; canEdit: boolean; open: string | null; onOpen: (id: string | null) => void }) {
  const [rows, setRows] = useState<Row[]>();
  const [q, setQ] = useState('');
  const load = useCallback(() => { api<Row[]>(`/api/settlements?project=${project}`).then(setRows, fail); }, [project]);
  useEffect(load, [load]);
  if (!rows) return <Skeleton className="h-64" />;
  const count = (f: (r: Row) => boolean) => String(rows.filter(f).length);
  const shown = rows.filter((r) => !q.trim() || `${r.number} ${r.name} ${r.contractor} ${r.lotCode ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const columns: Column<Row>[] = [
    { id: 'lot', header: 'Gói', filter: true, optional: true, kind: 'code', value: (r) => r.lotCode },
    { id: 'number', header: 'Số hợp đồng', kind: 'code', value: (r) => r.number },
    { id: 'name', header: 'Nội dung', value: (r) => r.name },
    { id: 'contractor', header: 'Nhà thầu', filter: true, optional: true, value: (r) => r.contractor },
    { id: 'value', header: 'Giá trị kể cả phụ lục', kind: 'number', value: (r) => formatMoney(r.value) },
    { id: 'works', header: 'Giá trị quyết toán', kind: 'number', value: (r) => (r.settledValue ? formatMoney(r.settledValue) : r.settlement ? formatMoney(r.settlement.works) : null) },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => (r.settlement ? <Badge tone={STATUS[r.settlement.status].tone}>{STATUS[r.settlement.status].label}</Badge> : <span className="text-muted">Chưa lập</span>) },
    ...(canEdit ? [{
      id: 'act', header: '', kind: 'actions' as const, cell: (r: Row) => {
        const s = r.settlement;
        const run = (p: Promise<unknown>, ok: string) => p.then(() => { toast.success(ok); load(); }, fail);
        return (
          <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            {!s && <RowAction label="Lập bảng quyết toán" icon={<Wallet />} onClick={() => run(api(`/api/settlements/contract/${r.id}`, { method: 'POST', body: { extraPenalty: '0', note: '' } }), 'Đã lập bảng quyết toán')} />}
            {s && (s.status === 'DRAFT' || s.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(api(`/api/settlements/${s.id}/submit`, { method: 'POST', body: {} }), 'Đã trình duyệt quyết toán')} />}
            {s?.status === 'PENDING' && <RowAction label="Rút về" icon={<RotateCcw />} onClick={async () => { if (await confirm('Rút quyết toán về để sửa?')) await run(api(`/api/settlements/${s.id}/withdraw`, { method: 'POST', body: {} }), 'Đã rút về'); }} />}
          </span>
        );
      },
    }] : []),
  ];
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Hợp đồng đã ký" value={String(rows.length)} icon={FileCheck2} tone="info" />
        <StatCard label="Đang lập" value={count((r) => r.settlement?.status === 'DRAFT' || r.settlement?.status === 'REJECTED')} icon={Hourglass} tone="neutral" />
        <StatCard label="Chờ duyệt" value={count((r) => r.settlement?.status === 'PENDING')} icon={Send} tone="warning" />
        <StatCard label="Đã duyệt quyết toán" value={count((r) => r.settlement?.status === 'APPROVED')} icon={CheckCheck} tone="success" />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={shown} paging="local"
        rowKey={(r) => r.id}
        onRowClick={(r) => onOpen(r.id)}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm số hợp đồng, nhà thầu, gói…' }}
        actions={<Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Quyet-toan-hop-dong', ['Gói', 'Số hợp đồng', 'Nội dung', 'Nhà thầu', 'Giá trị kể cả phụ lục', 'Giá trị quyết toán', 'Trạng thái'], shown.map((r) => [r.lotCode, r.number, r.name, r.contractor, Number(r.value), r.settledValue ? Number(r.settledValue) : r.settlement ? Number(r.settlement.works) : null, r.settlement ? STATUS[r.settlement.status].label : 'Chưa lập']))}><Download />Xuất Excel</Button>}
        emptyText="Chưa có hợp đồng đã ký"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && onOpen(null)}>
        {open && <ContractPanel id={open} canEdit={canEdit} onChanged={load} />}
      </Sheet>
    </>
  );
}

function ContractPanel({ id, canEdit, onChanged }: { id: string; canEdit: boolean; onChanged: () => void }) {
  const [d, setD] = useState<Detail>();
  const [extra, setExtra] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<Detail>(`/api/settlements/contract/${id}`).then((x) => { setD(x); setExtra(Number(x.saved?.extraPenalty ?? 0) || null); setNote(x.saved?.note ?? ''); }, fail);
  }, [id]);
  useEffect(load, [load]);
  const run = async (p: Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await p; toast.success(ok); load(); onChanged(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  if (!d) return <SheetContent title="Quyết toán hợp đồng" size="lg"><Skeleton className="h-64" /></SheetContent>;
  const s = d.saved;
  const open = !s || s.status === 'DRAFT' || s.status === 'REJECTED';
  // A draft shows today's records with the penalty being typed; a submitted one its frozen figures.
  const f = open ? d.live : s!;
  const penalty = open ? BigInt(d.live.penalty) - BigInt(s?.extraPenalty ?? 0) + BigInt(extra ?? 0) : BigInt(s!.penalty);
  const balance = BigInt(f.works) - penalty - BigInt(f.paid);
  const rows: [string, bigint | string][] = [['Giá trị khối lượng đã nghiệm thu', f.works], ['Phạt, khấu trừ', penalty], ['Đã thanh toán', f.paid], ['Còn phải trả', balance], ['Trong đó giữ lại bảo hành', f.retention], ['Trả ngay khi duyệt', balance - BigInt(f.retention)]];
  return (
    <SheetContent title={`Quyết toán ${d.contract.number ?? d.contract.name}`} description={`${d.contract.contractor}${d.contract.lotCode ? ` · gói ${d.contract.lotCode}` : ''}${s ? ` · ${STATUS[s.status].label}` : ''}`} size="lg">
      <div className="flex flex-col gap-5">
        {open && d.blockers.length > 0 && (
          <section className="rounded-md border border-danger/40 p-3">
            <h3 className="mb-1.5 text-sm font-semibold text-danger">Chưa đủ điều kiện trình duyệt</h3>
            <ul className="list-disc pl-5 text-sm">{d.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            {d.contract.lotCode && <Link href={`/ho-so-goi-thau/${d.contract.lotCode}`} className="mt-2 inline-block text-sm text-link">Mở hồ sơ gói {d.contract.lotCode}</Link>}
          </section>
        )}
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right tabular-nums">{formatMoney(String(v))}</dd></div>)}
        </dl>
        {open && canEdit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phạt thêm khi quyết toán" htmlFor="extra"><MoneyInput id="extra" value={extra} onChange={setExtra} /></Field>
            <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
        )}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Khối lượng đã nghiệm thu</h3>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={[
              { id: 'code', header: 'Mã', kind: 'code', value: (l) => l.code },
              { id: 'name', header: 'Công việc', value: (l) => l.name },
              { id: 'q', header: 'Khối lượng', kind: 'number', value: (l) => `${Number(l.accepted).toLocaleString('vi-VN')} ${formatUnit(l.unit)}` },
              { id: 'p', header: 'Đơn giá', kind: 'number', value: (l) => formatMoney(l.unitPrice) },
              { id: 'a', header: 'Thành tiền', kind: 'number', value: (l) => formatMoney(l.amount) },
            ]}
            rows={f.lines}
            rowKey={(l) => l.code}
            emptyText="Chưa có khối lượng nghiệm thu"
          />
        </section>
        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {s?.status === 'PENDING' && <Button disabled={busy} onClick={async () => { if (await confirm('Rút quyết toán về để sửa?')) await run(api(`/api/settlements/${s.id}/withdraw`, { method: 'POST', body: {} }), 'Đã rút về'); }}><RotateCcw />Rút về</Button>}
            {open && <Button disabled={busy} onClick={() => run(api(`/api/settlements/contract/${id}`, { method: 'POST', body: { extraPenalty: String(extra ?? 0), note } }), 'Đã lập bảng quyết toán')}><Wallet />{s ? 'Lập lại theo số liệu mới' : d.blockers.length ? 'Lưu nháp quyết toán' : 'Lập bảng quyết toán'}</Button>}
            {open && s && <Button variant="primary" disabled={busy || d.blockers.length > 0} onClick={() => run(api(`/api/settlements/${s.id}/submit`, { method: 'POST', body: {} }), 'Đã trình duyệt quyết toán')}><Send />Trình duyệt</Button>}
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function ProjectSettlement({ project, canEdit }: { project: string; canEdit: boolean }) {
  const [d, setD] = useState<Project>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api<Project>(`/api/settlements/project/${project}`).then(setD, fail); }, [project]);
  useEffect(load, [load]);
  if (!d) return <Skeleton className="h-64" />;
  const s = d.saved;
  const open = !s || s.status === 'DRAFT' || s.status === 'REJECTED';
  const view = open ? d.live : s!;
  const run = async (path: string, ok: string) => {
    setBusy(true);
    try { await api(`/api/settlements/project/${project}${path}`, { method: 'POST', body: {} }); toast.success(ok); load(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng quyết toán" value={formatMoney(view.total)} icon={Landmark} tone="info" />
        <StatCard label="Các hợp đồng" value={formatMoney(view.contracts)} icon={FileCheck2} tone="neutral" />
        <StatCard label="Chi phí khác" value={formatMoney(view.others)} icon={Wallet} tone="neutral" />
        <StatCard label="Hợp đồng chưa quyết toán" value={`${d.live.open.length}/${d.live.count}`} icon={Hourglass} tone={d.live.open.length ? 'danger' : 'success'} />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={[
          { id: 'g', header: 'Nhóm chi phí', value: (g: Group) => g.name },
          { id: 'b', header: 'Ngân sách duyệt', kind: 'number', value: (g: Group) => formatMoney(g.budget) },
          { id: 's', header: 'Quyết toán', kind: 'number', value: (g: Group) => formatMoney(g.settled) },
          { id: 'd', header: 'Chênh lệch', kind: 'number', cell: (g: Group) => { const diff = BigInt(g.settled) - BigInt(g.budget); return <span className={diff > 0n ? 'text-danger' : ''}>{formatMoney(String(diff))}</span>; } },
        ]}
        rows={view.groups}
        rowKey={(g) => g.costGroupCode ?? '-'}
        actions={(
          <div className="flex gap-2">
            {s && <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>}
            <Button size="sm" disabled={!view.groups.length} onClick={() => downloadXlsx(`Quyet-toan-du-an-${project}`, ['Nhóm chi phí', 'Ngân sách duyệt', 'Quyết toán', 'Chênh lệch'], view.groups.map((g) => [g.name, Number(g.budget), Number(g.settled), Number(g.settled) - Number(g.budget)]))}><Download />Xuất Excel</Button>
            {canEdit && s?.status === 'PENDING' && <Button size="sm" disabled={busy} onClick={() => run('/withdraw', 'Đã rút về')}><RotateCcw />Rút về</Button>}
            {canEdit && open && <Button size="sm" disabled={busy} onClick={() => run('', 'Đã lập hồ sơ quyết toán dự án')}><Wallet />{s ? 'Lập lại' : 'Lập hồ sơ quyết toán'}</Button>}
            {canEdit && open && s && <Button size="sm" variant="primary" disabled={busy || d.live.open.length > 0} onClick={() => run('/submit', 'Đã trình duyệt quyết toán dự án')}><Send />Trình duyệt</Button>}
          </div>
        )}
        emptyText="Chưa có ngân sách hay hợp đồng nào"
      />
    </>
  );
}
