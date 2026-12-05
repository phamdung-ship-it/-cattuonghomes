'use client';

import { Badge, BarsChart, Button, Card, CardContent, CardHeader, DataTable, DonutChart, downloadXlsx, formatMoneyShort, PageHeader, Skeleton, StatCard, Tabs, useData, type Column } from '@home/ui';
import { AlarmClock, Download, FileSignature, HandCoins, Printer, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ALL, LoadButton, ProjectPicker, SECTION, share, type Money, type Section } from '@/lib/ledger';
import { dong, money, useLedgerSource } from '@/lib/sales';
import { statementLink } from './journal';
import { JournalTab, NotesTab } from './journal-tabs';

interface Row extends Money { project: string; source: 'FILE' | 'APP'; section: Section; house: string; unitCode: string; customer: string; contractNo: string; signedOn: string | null; titleStatus: string; flags: string[]; group?: boolean }
interface Data {
  projects: ({ code: string; name: string; contracts: number; overdueUnits: number } & Money)[];
  houses: { project: string; house: string; units: number; overdue: number; remaining: number }[];
  bands: { band: string; units: number; amount: number }[];
  titles: { status: string; units: number; remaining: number }[];
  checks: { project: string; name: string; fileName: string; loadedAt: string; stated: Money; computed: Money }[];
  rows: Row[]; total: Money; ledgerCount: number;
}
interface Loaded { project: string; projectName: string; lines: number; mismatched: string[] }

type Scope = 'overdue' | 'dueClear' | 'open' | 'paidUp' | 'ahead' | 'flags' | 'all';
// Their «Tình trạng công nợ» conditions (views.js DS_COND), then ours.
const SCOPES: { value: Scope; label: string; test: (r: Row) => boolean }[] = [
  { value: 'overdue', label: 'Còn nợ theo tiến độ (đến hạn chưa thu)', test: (r) => r.overdue > 0 },
  { value: 'dueClear', label: 'Đã thu đủ theo tiến độ', test: (r) => r.overdue <= 0 },
  { value: 'open', label: 'Còn nợ theo hợp đồng', test: (r) => r.remaining > 0 },
  { value: 'paidUp', label: 'Đã thu đủ hợp đồng', test: (r) => r.remaining <= 0 },
  { value: 'ahead', label: 'Thu trước tiến độ', test: (r) => r.paid > r.dueToDate },
  { value: 'flags', label: 'Có cảnh báo', test: (r) => r.flags.length > 0 },
  { value: 'all', label: 'Tất cả', test: () => true },
];
const vnDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
// A full project name does not fit under a bar; the tables keep the full name.
const short = (n: string) => n.replace(/^(khu nhà ở xã hội|nhà ở xã hội|dự án)\s+/i, '');
const initials = (n: string) => short(n).split(/\s+/).map((w) => w[0]?.toUpperCase() ?? '').join('');
const METRICS: { key: keyof Money; label: string }[] = [
  { key: 'total', label: 'Tổng phải thu' }, { key: 'dueToDate', label: 'Phải thu theo tiến độ' }, { key: 'paid', label: 'Đã thu' }, { key: 'overdue', label: 'Còn lại theo tiến độ' }, { key: 'remaining', label: 'Công nợ còn lại' },
];

export function ReceivablesScreen({ canLoad }: { canLoad: boolean }) {
  const [project, setProject] = useState(ALL);
  const ledger = useLedgerSource();
  const { data, reload } = useData<Data>(`/api/sale/receivables?project=${project}&source=${ledger.source}`);
  const router = useRouter();
  const [tab, setTab] = useState<'overview' | 'units' | 'journal' | 'notes' | 'checks'>('units');
  const [scope, setScope] = useState<Scope>('overdue');
  const [house, setHouse] = useState<string[]>([]);
  const [q, setQ] = useState('');

  const shown = useMemo(() => {
    if (!data) return [];
    const test = SCOPES.find((s) => s.value === scope)!.test;
    const term = q.trim().toLowerCase();
    return data.rows
      .filter((r) => test(r) && (!house.length || house.includes(`${r.project}|${r.house}`)) && (!term || `${r.unitCode} ${r.customer} ${r.contractNo}`.toLowerCase().includes(term)))
      .sort((a, b) => b.overdue - a.overdue || b.remaining - a.remaining);
  }, [data, scope, house, q]);

  const load = canLoad && (
    <LoadButton<Loaded> label="Nạp tệp công nợ" path="/api/sale/ledger" onDone={reload}
      describe={(r) => `${r.project} · ${r.projectName}: ${r.lines.toLocaleString('vi-VN')} dòng${r.mismatched.length ? ', dòng Tổng cộng lệch với chi tiết' : ''}`} />
  );
  const picker = <><ProjectPicker value={project} onChange={(v) => { setProject(v); setHouse([]); }} />{ledger.picker(data?.ledgerCount ?? 0)}</>;
  const header = <><PageHeader title="Theo dõi công nợ — Bảng tổng hợp" actions={<div className="flex items-center gap-2">{(!data?.rows.length || tab !== 'units') && picker}{load}{data?.rows.length ? <><Button size="sm" onClick={() => exportRows()}><Download />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></> : null}</div>} /></>;
  if (!data) return <>{header}<Skeleton className="h-96" /></>;
  if (!data.rows.length) return <>{header}<Card><CardContent className="py-10 text-center text-muted">Chưa có công nợ. Nạp tệp «Bảng tổng hợp công nợ» của từng dự án để bắt đầu.</CardContent></Card></>;

  const t = data.total;
  const flagged = data.rows.filter((r) => r.flags.length);
  const offChecks = data.checks.filter((c) => METRICS.some((m) => Math.abs(c.stated[m.key] - c.computed[m.key]) >= 1000));
  const pickHouse = (key: string) => { setHouse([key]); setScope('overdue'); setTab('units'); };
  const titles = data.titles.length > 5 ? [...data.titles.slice(0, 4), { status: 'Khác', units: data.titles.slice(4).reduce((s, x) => s + x.units, 0), remaining: data.titles.slice(4).reduce((s, x) => s + x.remaining, 0) }] : data.titles;
  const houseOptions = [...new Set(data.rows.map((r) => `${r.project}|${r.house}`))].sort().map((k) => ({ value: k, label: k.replace('|', ' · ') }));

  // Their «Bảng tổng hợp»: the buildings in turn, a subtotal row heading each, the grand total at the foot.
  const sumOf = (xs: Row[]): Money => ({ total: 0, dueToDate: 0, paid: 0, overdue: 0, remaining: 0, ...Object.fromEntries(METRICS.map((m) => [m.key, xs.reduce((t, r) => t + r[m.key], 0)])) }) as Money;
  const grouped: Row[] = [...new Set(shown.map((r) => `${r.project}|${r.house}`))].flatMap((k) => {
    const xs = shown.filter((r) => `${r.project}|${r.house}` === k);
    return [{ ...xs[0]!, ...sumOf(xs), unitCode: '', contractNo: '', signedOn: null, titleStatus: '', flags: [], customer: `${k.split('|')[0]} · Tòa ${k.split('|')[1] || 'chưa xếp'} (${xs.length} căn)`, group: true }, ...xs];
  });
  const all = sumOf(shown);
  const stt = new Map(grouped.filter((r) => !r.group).map((r, i) => [r, i + 1]));
  const money0 = (v: number) => v.toLocaleString('vi-VN');
  const projectName = (code: string) => { const p = data.projects.find((x) => x.code === code); return p?.name ? `${code} · ${p.name}` : code; };
  const cols: Column<Row>[] = [
    { id: 'stt', header: 'Stt', kind: 'number', value: (r) => stt.get(r) ?? null, footer: 'Tổng cộng' },
    { id: 'u', group: 'Căn hộ', header: 'Mã căn hộ', kind: 'code', value: (r) => r.unitCode },
    { id: 'c', group: 'Căn hộ', header: 'Họ và tên', cell: (r) => (r.group ? <b className="text-navy">{r.customer}</b> : r.customer), value: (r) => r.customer },
    { id: 'p', group: 'Căn hộ', header: 'Dự án', value: (r) => (r.group ? null : projectName(r.project)) },
    { id: 'd', group: 'Hợp đồng', header: 'Ngày ký hợp đồng', kind: 'date', value: (r) => vnDate(r.signedOn) },
    { id: 'no', group: 'Hợp đồng', header: 'Số hợp đồng', kind: 'code', value: (r) => r.contractNo },
    { id: 's', group: 'Hợp đồng', header: 'Loại', value: (r) => (r.group ? null : SECTION[r.section]) },
    { id: 'tot', group: 'Hợp đồng', header: 'Giá trị hợp đồng', kind: 'money', value: (r) => r.total, footer: money0(all.total) },
    { id: 'due', group: 'Tổng hợp công nợ', header: 'Tổng phải thu theo tiến độ', kind: 'money', value: (r) => r.dueToDate, footer: money0(all.dueToDate) },
    { id: 'paid', group: 'Tổng hợp công nợ', header: 'Tổng đã thu', kind: 'money', value: (r) => r.paid, footer: money0(all.paid) },
    { id: 'od', group: 'Tổng hợp công nợ', header: 'Số còn lại theo tiến độ', kind: 'status', cell: (r) => (r.overdue > 0 ? <span className="font-medium tabular-nums text-danger">{r.overdue.toLocaleString('vi-VN')}</span> : null), footer: money0(all.overdue) },
    { id: 'rem', group: 'Tổng hợp công nợ', header: 'Còn lại theo hợp đồng', kind: 'money', value: (r) => r.remaining, footer: money0(all.remaining) },
    { id: 'pct5', group: 'Tổng hợp công nợ', header: '5 % theo hợp đồng', kind: 'money', value: (r) => Math.round(r.total * 0.05), footer: money0(Math.round(all.total * 0.05)) },
    { id: 'title', header: 'Sổ đỏ', value: (r) => r.titleStatus },
    { id: 'f', header: 'Cảnh báo', kind: 'status', cell: (r) => (r.flags.length ? <Badge tone="warning">{r.flags.join('; ')}</Badge> : null) },
  ];
  const exportRows = () => downloadXlsx('Cong-no-phai-thu', ['Stt', 'Mã căn hộ', 'Họ và tên', 'Ngày ký hợp đồng', 'Số hợp đồng', 'Loại', 'Dự án', 'Giá trị hợp đồng', 'Tổng phải thu theo tiến độ', 'Tổng đã thu', 'Số còn lại theo tiến độ', 'Còn lại theo hợp đồng', '5 % theo hợp đồng', 'Sổ đỏ', 'Cảnh báo'],
    shown.map((r, i) => [i + 1, r.unitCode, r.customer, vnDate(r.signedOn), r.contractNo, SECTION[r.section], projectName(r.project), r.total, r.dueToDate, r.paid, r.overdue, r.remaining, Math.round(r.total * 0.05), r.titleStatus, r.flags.join('; ')]));

  return (
    <>
      {header}
      {/* Their contract-kind row: lease and loan debts live on their own screens here; finishing contracts are not kept yet. */}
      <Tabs className="mb-3" value="all" onChange={(v) => (v === 'mua-ban' ? setTab('units') : v === 'thue' ? router.push('/cho-thue') : v === 'vay' ? router.push('/hop-dong-3-ben') : v === 'hoan-thien' ? router.push('/hop-dong-can-ho?loai=hoan-thien') : undefined)} tabs={[
        { value: 'all', label: 'Bảng tổng hợp' }, { value: 'mua-ban', label: 'HĐ mua bán' }, { value: 'hoan-thien', label: 'HĐ hoàn thiện căn hộ' }, { value: 'thue', label: 'HĐ thuê / thuê mua' }, { value: 'vay', label: 'HĐ vay' },
      ]} />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Giá trị hợp đồng" value={formatMoneyShort(t.total)} hint={`${data.rows.length.toLocaleString('vi-VN')} hợp đồng`} icon={FileSignature} tone="info" />
        <StatCard label="Đã thu" value={formatMoneyShort(t.paid)} hint={`${share(t.paid, t.total)} giá trị hợp đồng`} icon={Wallet} tone="success" />
        <StatCard label="Còn phải thu đến hạn" value={formatMoneyShort(t.overdue)} hint={`${data.rows.filter((r) => r.overdue > 0).length.toLocaleString('vi-VN')} căn`} icon={AlarmClock} tone={t.overdue > 0 ? 'danger' : 'success'} onClick={() => { setScope('overdue'); setHouse([]); setTab('units'); }} />
        <StatCard label="Còn lại theo hợp đồng" value={formatMoneyShort(t.remaining)} hint="Gồm phần chưa đến hạn" icon={HandCoins} tone="warning" onClick={() => { setScope('open'); setHouse([]); setTab('units'); }} />
      </div>
      <Tabs className="mb-4" value={tab} onChange={(v) => { setTab(v); }} tabs={[
        { value: 'units', label: 'Bảng tổng hợp', count: shown.length }, { value: 'overview', label: 'Biểu đồ' }, { value: 'journal', label: 'Nhật ký chung' }, { value: 'notes', label: 'Trao đổi' }, { value: 'checks', label: 'Đối chiếu dữ liệu', count: flagged.length + offChecks.length },
      ]} />

      {tab === 'overview' && (
        <>
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title="Công nợ còn lại theo dự án" />
              <CardContent>
                <BarsChart data={data.projects.filter((p) => p.remaining > 0).map((p) => ({ p: short(p.name || p.code), overdue: p.overdue, later: Math.max(0, p.remaining - p.overdue) }))} x="p" stacked horizontal format={dong}
                  series={[{ key: 'overdue', label: 'Quá hạn theo tiến độ', color: 'var(--chart-2)' }, { key: 'later', label: 'Chưa đến hạn', color: 'var(--chart-1)' }]} height={Math.max(220, data.projects.filter((p) => p.remaining > 0).length * 44)} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Nhà có nợ quá hạn lớn nhất" description="Bấm một cột để xem các căn" />
              <CardContent>
                <BarsChart data={data.houses.map((h) => ({ h: `${h.house} · ${initials(data.projects.find((p) => p.code === h.project)?.name ?? h.project)}`, key: `${h.project}|${h.house}`, overdue: h.overdue }))} x="h" horizontal format={dong}
                  series={[{ key: 'overdue', label: 'Quá hạn' }]} height={Math.max(200, data.houses.length * 26)} onSelect={(r) => pickHouse(String(r.key))} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Quy mô khoản quá hạn của mỗi căn" />
              <CardContent>
                <BarsChart data={data.bands.map((b) => ({ b: `${b.band} · ${b.units} căn`, amount: b.amount }))} x="b" format={dong} series={[{ key: 'amount', label: 'Tiền quá hạn' }]} height={240} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Sổ đỏ của các căn còn nợ" description="Căn đã có sổ mà chưa bàn giao là chỗ dễ thu nợ nhất" />
              <CardContent>
                <DonutChart data={titles.map((x) => ({ label: `${x.status} (${x.units} căn)`, value: x.remaining }))} format={(v) => money(v)} total={{ value: money(titles.reduce((s, x) => s + x.remaining, 0)), label: 'còn nợ' }} />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader title="Tổng hợp theo dự án" />
            <CardContent>
              {/* read only: computed per-project totals; the row only filters the unit list to that project */}
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                rows={data.projects} rowKey={(p) => p.code} onRowClick={(p) => { setProject(p.code); }} columns={[
                { id: 'n', header: 'Dự án', value: (p) => `${p.code} · ${p.name}` },
                { id: 'c', header: 'Hợp đồng', kind: 'number', value: (p) => p.contracts },
                { id: 't', header: 'Giá trị HĐ', kind: 'money', value: (p) => p.total },
                { id: 'pd', header: 'Đã thu', kind: 'money', value: (p) => p.paid },
                { id: 'o', header: 'Quá hạn', kind: 'money', value: (p) => p.overdue },
                { id: 'ou', header: 'Căn quá hạn', kind: 'number', value: (p) => p.overdueUnits },
                { id: 'r', header: 'Còn phải thu', kind: 'money', value: (p) => p.remaining },
              ]} />
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'units' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols}
          rows={grouped}
          rowKey={(r) => `${r.group ? 'G' : ''}${r.source}|${r.project}|${r.section}|${r.unitCode}|${r.contractNo}|${r.customer}`}
          onRowClick={(r) => (r.group ? setHouse([`${r.project}|${r.house}`]) : r.section !== 'LEASE' && router.push(statementLink(r.project, r.unitCode)))}
          search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm mã căn, khách hàng, số hợp đồng…' }}
          filters={[
            { id: 'scope', label: 'Tình trạng công nợ', options: SCOPES.map(({ value, label }) => ({ value, label })), value: [scope], onChange: (v) => { setScope((v[v.length - 1] as Scope) ?? 'all'); } },
            { id: 'house', label: 'Tòa / nhà', options: houseOptions, value: house, onChange: (v) => { setHouse(v); } },
          ]}
          paging="local" wide
          actions={picker}
          emptyText="Không có căn nào khớp bộ lọc"
        />
      )}

      {tab === 'journal' && <JournalTab project={project} />}
      {tab === 'notes' && <NotesTab />}

      {tab === 'checks' && (
        <div className="grid gap-4">
          <Card>
            <CardHeader title="Dòng Tổng cộng trong tệp so với cộng từ chi tiết" description="Màn này dùng số cộng từ chi tiết" />
            <CardContent>
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                rows={data.checks.flatMap((c) => METRICS.map((m) => ({ ...c, m })))} rowKey={(r) => `${r.project}|${r.m.key}`} emptyText="Chưa nạp tệp công nợ nào" columns={[
                { id: 'p', header: 'Dự án', value: (r) => `${r.project} · ${r.name}` },
                { id: 'm', header: 'Chỉ tiêu', value: (r) => r.m.label },
                { id: 's', header: 'Dòng Tổng cộng', kind: 'money', value: (r) => r.stated[r.m.key] },
                { id: 'c', header: 'Cộng từ chi tiết', kind: 'money', value: (r) => r.computed[r.m.key] },
                { id: 'd', header: 'Lệch', kind: 'status', cell: (r) => { const d = r.stated[r.m.key] - r.computed[r.m.key]; return Math.abs(d) >= 1000 ? <Badge tone="danger">{d.toLocaleString('vi-VN')}</Badge> : <Badge tone="success">Khớp</Badge>; } },
                { id: 'f', header: 'Tệp', value: (r) => r.fileName },
              ]} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Các căn có cảnh báo" />
            <CardContent>
              <DataTable
                // no export: the screen has its own Excel button
                noExport
                rows={flagged} rowKey={(r) => `${r.source}|${r.project}|${r.section}|${r.unitCode}|${r.customer}`} columns={cols} emptyText="Không có căn nào cần xem lại" />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
