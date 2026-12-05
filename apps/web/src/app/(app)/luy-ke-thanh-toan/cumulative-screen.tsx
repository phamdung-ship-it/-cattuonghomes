'use client';

import { api, Badge, Button, DataTable, downloadXlsx, Field, FilePicker, formatDateTime, formatMoney, Input, PageHeader, RowAction, Skeleton, StatCard, useData, useList, type Column } from '@home/ui';
import { ArrowLeft, Download, Search, Sigma } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';

type ClaimStatus = 'SUBMITTED' | 'CONFIRMED' | 'APPROVED';
interface Row { id: string; number: string | null; name: string; contractor: string; claims: number; latest: { number: number; periodTo: string; status: ClaimStatus } | null; accepted: string; net: string; retained: string }
interface Detail {
  contract: { id: string; number: string | null; name: string; contractor: string };
  claim: { id: string; number: number; periodTo: string; status: ClaimStatus; approved: boolean } | null;
  matrix: { key: string; label: string; previous: string; current: string; toDate: string }[];
  reference: { effective: string; accepted: string; advanced: string; advanceBalance: string; remaining: string; overpaid: string };
  periods: { id: string; number: number; periodTo: string; status: ClaimStatus; requested: string; toDate: string }[];
}
const STATUS: Record<ClaimStatus, { label: string; tone: 'warning' | 'info' | 'success' }> = {
  SUBMITTED: { label: 'Chưa duyệt', tone: 'warning' }, CONFIRMED: { label: 'Chưa duyệt', tone: 'info' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
};

/** MN-62 «Lũy kế thanh toán» (SCR-T3-13): every contract's running totals, and one contract period by period. */
export function CumulativeScreen() {
  const project = useProject();
  const params = useSearchParams();
  const contract = params.get('hop-dong');
  return contract ? <ContractCumulative id={contract} claim={params.get('dot')} /> : <ProjectCumulative project={project.code} />;
}

function ProjectCumulative({ project }: { project: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const list = useList<Row>('/api/payment-cumulative', { id: 'number', dir: 'asc' }, { project: project ?? undefined });
  const columns: Column<Row>[] = [
    { id: 'number', header: 'Hợp đồng', sortable: true, cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.number ?? 'Chưa có số'}</b><span className="text-xs text-muted">{r.contractor}</span></span>, value: (r) => r.number },
    { id: 'claims', header: 'Số đợt', kind: 'number', value: (r) => r.claims },
    { id: 'latest', header: 'Đợt mới nhất', cell: (r) => (r.latest ? <span className="flex items-center gap-2">Đợt {r.latest.number} · {vnDate(r.latest.periodTo)}<Badge tone={STATUS[r.latest.status].tone}>{STATUS[r.latest.status].label}</Badge></span> : '—') },
    { id: 'accepted', header: 'Nghiệm thu lũy kế', kind: 'money', value: (r) => Number(r.accepted) },
    { id: 'net', header: 'Số đề nghị (net) đến đợt đã duyệt', kind: 'money', value: (r) => Number(r.net) },
    { id: 'retained', header: 'Giữ lại đang giữ', kind: 'money', value: (r) => Number(r.retained) },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label="Xem lũy kế" icon={<Sigma />} onClick={() => router.push(`${pathname}?hop-dong=${r.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title="Lũy kế thanh toán" actions={<Button disabled={!list.rows?.length} onClick={async () => downloadXlsx('luy-ke-thanh-toan', ['Số HĐ', 'Nội dung', 'Nhà thầu', 'Số đợt', 'Đợt mới nhất', 'Nghiệm thu lũy kế', 'Số đề nghị (net) đến đợt đã duyệt', 'Giữ lại đang giữ'],
        (await list.all()).map((r) => [r.number, r.name, r.contractor, r.claims, r.latest ? `Đợt ${r.latest.number} · ${vnDate(r.latest.periodTo)} · ${STATUS[r.latest.status].label}` : null, Number(r.accepted), Number(r.net), Number(r.retained)]))}><Download />Xuất Excel</Button>} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => router.push(`${pathname}?hop-dong=${r.id}`)}
        search={{ ...list.search, placeholder: 'Tìm số HĐ, nhà thầu…' }} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Dự án chưa có đợt thanh toán hay tạm ứng nào" />
      {project && <PdfCheck project={project} />}
    </>
  );
}

interface Verdict { kind: 'CONTENT' | 'FILE' | null; intact: boolean; claim?: { number: number; periodTo: string; approvedAt: string | null; contract: { number: string | null; name: string } }; file?: { name: string; createdAt: string } }

/** «Kiểm tra bản PDF»: a code printed on the last page, or a chosen PDF (hashed here, never uploaded), against what was approved. */
function PdfCheck({ project }: { project: string }) {
  const [code, setCode] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const look = async (c: string) => {
    setBusy(true); setError(''); setRes(null);
    try { setRes(await api<Verdict>(`/api/payment-cumulative/verify?project=${project}&code=${encodeURIComponent(c)}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const pick = async (f: File | null) => {
    setFile(f);
    if (!f) return;
    const digest = await crypto.subtle.digest('SHA-256', await f.arrayBuffer());
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    setCode(hex);
    await look(hex);
  };
  return (
    <section className="mt-5 rounded-lg border border-border bg-card p-4">
      <h3 className="text-sm font-semibold text-navy">Kiểm tra bản PDF</h3>
      <p className="mb-3 text-xs text-muted">Tra mã in ở trang cuối hoặc chọn tệp PDF để biết tệp có đúng bản đã xuất, đã duyệt không.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-80 flex-1"><Field label="Mã nội dung hoặc mã tệp" htmlFor="pdf-code"><Input id="pdf-code" value={code} placeholder="64 ký tự 0–9, a–f" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code.trim() && void look(code)} /></Field></div>
        <Button loading={busy} disabled={!code.trim()} onClick={() => look(code)}><Search />Tra mã</Button>
        <FilePicker id="pdf-file" accept="application/pdf,.pdf" file={file} onChange={(f) => void pick(f)} aria-label="Chọn tệp PDF" />
      </div>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      {res && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {res.kind === 'CONTENT' && res.claim ? <>
            <Badge tone={res.intact ? 'success' : 'danger'}>{res.intact ? 'Khớp bản đã duyệt' : 'Không khớp — hồ sơ đã đổi sau khi duyệt'}</Badge>
            <span>{res.claim.contract.number ?? res.claim.contract.name} · đợt {res.claim.number} · {vnDate(res.claim.periodTo)}{res.claim.approvedAt ? ` · duyệt ${formatDateTime(res.claim.approvedAt)}` : ''}</span>
          </> : res.kind === 'FILE' && res.file ? <>
            <Badge tone={res.intact ? 'success' : 'warning'}>{res.intact ? 'Khớp tệp đã lưu' : 'Khớp một phiên bản cũ của tệp'}</Badge>
            <span>{res.file.name} · lưu {formatDateTime(res.file.createdAt)}</span>
          </> : <Badge tone="danger">Không khớp bản xuất nào</Badge>}
        </p>
      )}
    </section>
  );
}

function ContractCumulative({ id, claim }: { id: string; claim: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: d } = useData<Detail>(`/api/payment-cumulative/${id}${claim ? `?claim=${claim}` : ''}`);
  if (!d) return <><PageHeader title="Lũy kế thanh toán" /><Skeleton className="h-96" /></>;
  const pending = d.claim && !d.claim.approved;
  const matrixColumns: Column<Detail['matrix'][number]>[] = [
    { id: 'label', header: 'Khoản', value: (r) => r.label },
    { id: 'previous', header: 'Kỳ trước', kind: 'money', value: (r) => Number(r.previous) },
    { id: 'current', header: pending ? 'Kỳ này (dự kiến)' : 'Kỳ này', kind: 'money', value: (r) => Number(r.current) },
    { id: 'toDate', header: pending ? 'Đến kỳ này (dự kiến)' : 'Đến kỳ này', kind: 'money', value: (r) => Number(r.toDate) },
  ];
  const periodColumns: Column<Detail['periods'][number]>[] = [
    { id: 'number', header: 'Đợt', kind: 'number', value: (p) => p.number },
    { id: 'periodTo', header: 'Ngày đề nghị', kind: 'date', value: (p) => vnDate(p.periodTo) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge> },
    { id: 'requested', header: 'Số đề nghị kỳ này', kind: 'money', value: (p) => Number(p.requested) },
    { id: 'toDate', header: 'Số đề nghị đến kỳ này', kind: 'money', value: (p) => Number(p.toDate) },
    { id: 'actions', header: '', kind: 'actions', cell: (p) => <RowAction label="Xem kỳ" icon={<Sigma />} onClick={() => router.push(`${pathname}?hop-dong=${id}&dot=${p.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title={`Lũy kế thanh toán · ${d.contract.number ?? d.contract.name}`} description={`${d.contract.name} · ${d.contract.contractor}`}
        actions={<Button size="sm" onClick={() => router.push(pathname)}><ArrowLeft />Mọi hợp đồng</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Giá HĐ hiệu lực" value={formatMoney(d.reference.effective)} tone="info" />
        <StatCard label="Nghiệm thu lũy kế" value={formatMoney(d.reference.accepted)} tone="success" />
        <StatCard label="Dư tạm ứng" value={formatMoney(d.reference.advanceBalance)} hint={`Tạm ứng lũy kế ${formatMoney(d.reference.advanced)}`} tone="warning" />
        <StatCard {...(d.reference.overpaid !== '0' ? { label: 'Trả vượt', value: formatMoney(d.reference.overpaid), tone: 'danger' as const } : { label: 'Còn phải trả', value: formatMoney(d.reference.remaining), tone: 'success' as const })} />
      </div>
      {d.claim && (
        <>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">Đợt {d.claim.number} · {vnDate(d.claim.periodTo)}<Badge tone={STATUS[d.claim.status].tone}>{STATUS[d.claim.status].label}</Badge></h2>
          {/* short list: five fixed quantities; read only: worked out from the approved claims */}
          <div className="mb-5"><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={matrixColumns} rows={d.matrix} rowKey={(r) => r.key} /></div>
        </>
      )}
      {/* short list: the periods of one contract */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={periodColumns} rows={d.periods} rowKey={(p) => p.id} onRowClick={(p) => router.push(`${pathname}?hop-dong=${id}&dot=${p.id}`)} emptyText="Hợp đồng chưa có đợt thanh toán" />
    </>
  );
}
