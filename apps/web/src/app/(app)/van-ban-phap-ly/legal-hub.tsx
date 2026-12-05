'use client';

import { Button, DataTable, PageHeader, StatCard, Tabs, useData, type Column } from '@home/ui';
import { CalendarClock, FileText, FileWarning, ScanLine, Sparkles } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useProject, vnDate } from '@/lib/schedule';
import { LegalScreen } from '../lo-trinh-phap-ly/legal-screen';
import { StartScreen } from '../khoi-cong/start-screen';
import { RegisterScreen } from '../van-ban/register-screen';
import { ScreenTabs } from '@/components/screen-tabs';

interface Paper { title: string; number: string; issuedOn: string | null; dateText: string; status: string }
interface Summary {
  contractEnd: string | null; months: number | null;
  bond: Paper | null;
  plan: { area: number | null; doc: Paper | null };
  land: Paper | null;
  costBreakdown: { item: string; before: string | null; after: string | null }[];
  clearance: { item: string; amount: string; source: string; part: boolean }[];
}

type Tab = 'van-ban' | 'lo-trinh' | 'khoi-cong' | 'tong-muc' | 'gpmb';
const TABS: { value: Tab; label: string }[] = [
  { value: 'van-ban', label: 'Văn bản' },
  { value: 'lo-trinh', label: 'Lộ trình thủ tục' },
  { value: 'khoi-cong', label: 'Điều kiện khởi công' },
  { value: 'tong-muc', label: 'Tổng mức đầu tư' },
  { value: 'gpmb', label: 'Giải phóng mặt bằng' },
];
// Their register shows the papers only; the other views stay reachable by link (?tab=) and from their own screens.
const SHOWN = TABS.slice(0, 1);
interface Doc { status: string; file: unknown }

const ty = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : (Number(v) / 1e9).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const when = (p: Paper) => (p.issuedOn ? vnDate(p.issuedOn) : p.dateText);
const sumOf = (rows: Summary['clearance'], re: RegExp) => { const hit = rows.filter((r) => re.test(r.item)); return hit.length ? hit.reduce((s, r) => s + Number(r.amount), 0) : null; };

/** Mock-up «Pháp lý, văn bản»: the legal state at a glance, then the papers, the procedures, the start gate and the money behind the land. */
export function LegalHub({ canEdit, canPrepare, canOrder, approver }: { canEdit: boolean; canPrepare: boolean; canOrder: boolean; approver: boolean }) {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'van-ban') as Tab;
  const { data: docs } = useData<Doc[]>(project.code ? `/api/projects/${project.code}/legal-documents` : null);
  const { data: s } = useData<Summary>(project.code ? `/api/projects/${project.code}/legal-documents/summary` : null);
  const pick = (v: Tab) => { const next = new URLSearchParams(params); next.set('tab', v); router.replace(`${pathname}?${next}`, { scroll: false }); };
  // Their «Sổ văn bản pháp lý» is the project's document book narrowed to the legal register (78 papers for ĐHP).
  if (tab === 'van-ban') return <RegisterScreen legal tabs={<><ScreenTabs /><Tabs className="mb-4" tabs={[{ value: 'van-ban', label: 'Văn bản' }, { value: 'can-cu', label: 'Căn cứ hết hiệu lực' }]} value="van-ban" onChange={(v) => v === 'can-cu' && router.push(`/van-ban?project=${project.code}&legalRegister=true`)} /></>} />;

  return (
    <>
      <PageHeader
        title="Sổ văn bản pháp lý"
        description='Văn bản "Thuộc sổ pháp lý": bản số, thông tin mô tả văn bản, hiệu lực, bản lưu. Hệ thống chỉ hiển thị, gắn cờ, cảnh báo — không tự kết luận pháp lý.'
        actions={<Button onClick={() => router.push('/hop-nap')}><Sparkles />Thêm bằng AI</Button>}
      />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Văn bản trong sổ pháp lý" value={docs ? String(docs.length) : undefined} icon={FileText} tone="info" />
        <StatCard label="Có bản số" value={docs ? `${docs.filter((d) => d.file).length} / ${docs.length}` : undefined} hint="Văn bản có bản số trong sổ" icon={ScanLine} tone="success" />
        <StatCard label="Chưa đạt bản lưu tối thiểu" value={docs ? String(docs.filter((d) => !d.file).length) : undefined} hint="Chưa có bản số" icon={FileWarning} tone="warning" />
        <StatCard label="Đang làm" value={docs ? String(docs.filter((d) => d.status === 'Đang làm' || d.status === 'Chưa làm').length) : undefined} hint="Văn bản chưa có kết quả" icon={CalendarClock} tone="neutral" />
      </div>
      <Tabs className="mb-4" tabs={TABS.filter((t) => SHOWN.includes(t) || t.value === tab)} value={tab} onChange={pick} />
      {tab === 'lo-trinh' && <LegalScreen canEdit={canEdit} bare />}
      {tab === 'khoi-cong' && <StartScreen canPrepare={canPrepare} canOrder={canOrder} approver={approver} bare />}
      {tab === 'tong-muc' && s && <CostTable rows={s.costBreakdown} />}
      {tab === 'gpmb' && s && <Clearance rows={s.clearance} />}
    </>
  );
}

function CostTable({ rows }: { rows: Summary['costBreakdown'] }) {
  const columns: Column<Summary['costBreakdown'][number]>[] = [
    { id: 'item', header: 'Khoản mục', cell: (r) => <span className={/^Tổng/i.test(r.item) ? 'font-semibold text-navy' : undefined}>{r.item}</span> },
    { id: 'before', header: 'Quyết định ban đầu (tỷ đồng)', kind: 'number', value: (r) => ty(r.before) },
    { id: 'after', header: 'Quyết định điều chỉnh (tỷ đồng)', kind: 'number', value: (r) => ty(r.after) },
    { id: 'diff', header: 'Chênh', kind: 'number', value: (r) => (r.after ? `${Number(r.after) >= Number(r.before ?? 0) ? '+' : ''}${ty(Number(r.after) - Number(r.before ?? 0))}` : null) },
  ];
  // short list: eight cost items and the total
  return <DataTable columns={columns} rows={rows} rowKey={(r) => r.item} emptyText="Chưa nhập tổng mức đầu tư theo khoản mục" />;
}

function Clearance({ rows }: { rows: Summary['clearance'] }) {
  const approved = sumOf(rows, /phương án được duyệt/i);
  const total = sumOf(rows, /sổ nội bộ.*tổng/i);
  const paid = sumOf(rows, /đã đền bù/i);
  const unpaid = sumOf(rows, /chưa đền bù/i);
  return (
    <>
      {rows.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Phương án được duyệt" value={approved === null ? 'Chưa có' : `${ty(approved)} tỷ`} tone="info" />
          <StatCard label="Tổng chi theo sổ nội bộ" value={total === null ? 'Chưa có' : `${ty(total)} tỷ`} tone="info" />
          <StatCard label="Đã đền bù" value={paid === null ? 'Chưa có' : `${ty(paid)} tỷ`} tone="success" />
          <StatCard label="Chưa đền bù" value={unpaid === null ? 'Chưa có' : `${ty(unpaid)} tỷ`} tone="warning" />
        </div>
      )}
      {/* short list: about ten clearance lines */}
      <DataTable
        columns={[
          { id: 'item', header: 'Khoản', cell: (r) => <span className={r.part ? 'pl-5 text-text-2' : 'font-medium text-navy'}>{r.item}</span> },
          { id: 'amount', header: 'Số tiền (tỷ đồng)', kind: 'number', value: (r) => ty(r.amount) },
          { id: 'source', header: 'Nguồn', value: (r) => r.source || null },
        ]}
        rows={rows}
        rowKey={(r) => r.item}
        emptyText="Chưa nhập số liệu giải phóng mặt bằng"
      />
    </>
  );
}
