'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { api, Badge, Button, Checkbox, DataTable, DatePicker, DateTimePicker, Dialog, DialogContent, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, RowActions, SearchSelect, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column, type Option } from '@home/ui';
import { ArrowLeft, Check, Download, FileSearch, Inbox, Layers, Play, Plus, Send, ShieldQuestion, Signature, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { loadPeople } from '@/lib/people';
import { editable, FlowActions, RECORD_STATUS, SELECTION_METHODS, StatusBadge, whole, type RecordStatus } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

interface Row { id: string; code: string; name: string; methodCode: string | null; method: string | null; step: string; nextDeadline: string | null; bids: number | null; result: string | null; flags: string[] }

/** MN-54 «HSYC, HSĐX» (SCR-T4-02): packages in selection; a package opens its HSYC, proposals and result. */
export function SelectionScreen({ canEdit, canPay }: { canEdit: boolean; canPay: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const pkg = params.get('goi');
  const [stage, setStage] = useState<'' | 'BIDS'>('');
  const list = useList<Row, { items: Row[]; total: number; cards: { all: number; receiving: number }; methods: Option[] }>('/api/procurement/selecting', { id: 'code', dir: 'asc' }, { project: project.code ?? undefined, stage: stage || undefined });
  const cards = list.data?.cards;
  const exportXlsx = async () => downloadXlsx('goi-dang-lua-chon', ['Mã gói', 'Tên gói', 'Hình thức', 'Bước hiện tại', 'Hạn kế tiếp', 'Số HSĐX', 'Hồ sơ trình KQ', 'Cờ'],
    (await list.all()).map((r) => [r.code, r.name, r.method, r.step, r.nextDeadline ? new Date(r.nextDeadline).toLocaleString('vi-VN') : null, r.bids, r.result ? RECORD_STATUS[r.result as RecordStatus]?.label ?? r.result : null, r.flags.join(', ')]));
  const [start, setStart] = useState(false);
  if (pkg) return <PackageSelection id={pkg} canEdit={canEdit} canPay={canPay} onBack={() => router.push(pathname)} initialTab={params.get('tab')} />;
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã gói', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên gói', value: (r) => r.name },
    { id: 'method', header: 'Hình thức', value: (r) => r.method },
    { id: 'step', header: 'Bước hiện tại', value: (r) => r.step },
    { id: 'deadline', header: 'Hạn kế tiếp', kind: 'datetime', value: (r) => (r.nextDeadline ? new Date(r.nextDeadline) : null) },
    { id: 'bids', header: 'Số HSĐX', kind: 'number', value: (r) => r.bids },
    { id: 'result', header: 'Hồ sơ trình KQ', kind: 'status', cell: (r) => (r.result ? <StatusBadge s={r.result as RecordStatus} /> : null) },
    { id: 'flags', header: 'Cờ', kind: 'status', cell: (r) => <span className="flex gap-1">{r.flags.map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</span>, filter: false },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở hồ sơ" icon={<FileSearch />} onClick={() => router.push(`${pathname}?goi=${r.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title="Gói đang lựa chọn nhà thầu" description="Gói đang ở bước nào của quy trình lựa chọn, còn thiếu văn bản nào theo hình thức. Bấm mã gói để mở hồ sơ lựa chọn." actions={canEdit && <Button size="sm" variant="primary" onClick={() => setStart(true)}><Plus />Lập hồ sơ yêu cầu</Button>} />
      <ScreenTabs />
      <div className="mb-4 grid grid-cols-2 gap-3">
        <StatCard label="Tất cả" value={String(cards?.all ?? 0)} icon={Layers} tone="info" onClick={() => setStage('')} active={!stage} />
        <StatCard label="Nhận HSĐX" value={String(cards?.receiving ?? 0)} hint="Đã phát hành, chờ hồ sơ đề xuất" icon={Inbox} tone="warning" onClick={() => setStage('BIDS')} active={stage === 'BIDS'} />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => router.push(`${pathname}?goi=${r.id}`)} search={{ ...list.search, placeholder: 'Tìm mã, tên gói…' }}
        filters={[{ id: 'method', label: 'Hình thức lựa chọn', options: list.data?.methods ?? [], ...list.filter('method') }]}
        actions={<Button size="sm" disabled={!list.rows?.length} onClick={exportXlsx}><Download />Xuất Excel</Button>}
        paging={list.paging} emptyText="Chưa có gói đang lựa chọn nhà thầu" />
      <Dialog open={start} onOpenChange={setStart}>{start && project.code && <StartRfp project={project.code} onDone={(id) => { setStart(false); router.push(`${pathname}?goi=${id}`); }} />}</Dialog>
    </>
  );
}

function StartRfp({ project, onDone }: { project: string; onDone: (packageId: string) => void }) {
  const { data: pkgs } = useData<{ items: { id: string; code: string; name: string; packageType: string; status: string }[] }>(`/api/procurement/packages?project=${project}&status=PLANNED,SELECTING&size=100`);
  const [f, setF] = useState({ packageId: '', templateId: '', inviter: '' });
  const type = pkgs?.items.find((p) => p.id === f.packageId)?.packageType;
  const { data: tpls } = useData<{ items: { id: string; code: string; name: string }[] }>(type ? `/api/procurement/templates?approved=true&packageType=${type}&size=100` : null);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    void api(`/api/procurement/packages/${f.packageId}/rfp`, { method: 'POST', body: { templateId: f.templateId, inviter: f.inviter } }).then(() => onDone(f.packageId), (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title="Lập hồ sơ yêu cầu" footer={<Button variant="primary" loading={busy} disabled={!f.packageId || !f.templateId} onClick={save}>Lập</Button>}>
      <Field label="Gói thầu" htmlFor="spkg"><Select id="spkg" value={f.packageId || undefined} options={(pkgs?.items ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.code }))} onChange={(v) => setF((x) => ({ ...x, packageId: v, templateId: '' }))} placeholder="Chọn gói" /></Field>
      <Field label="Mẫu HSYC hiệu lực" htmlFor="stpl"><Select id="stpl" value={f.templateId || undefined} options={(tpls?.items ?? []).map((t) => ({ value: t.id, label: t.name, hint: t.code }))} onChange={(v) => setF((x) => ({ ...x, templateId: v }))} placeholder={type ? 'Chọn mẫu đã duyệt' : 'Chọn gói trước'} /></Field>
      <Field label="Bên mời thầu" htmlFor="sinv"><Input id="sinv" value={f.inviter} onChange={(e) => setF((x) => ({ ...x, inviter: e.target.value }))} /></Field>
    </DialogContent>
  );
}

interface Rfp {
  id: string; template: { code: string; name: string }; selectionMethod: string; inviter: string; values: Record<string, string>; documents: { code: string; name: string; required: boolean }[]; issuedOn: string | null; deadline: string | null;
  status: RecordStatus; requestId: string | null; criteria: { code: string; group: string; content: string; method: string; threshold: string }[]; fields: { key: string; label: string; required: boolean }[];
  invitees: { id: string; bidder: string; taxCode: string | null; letterRef: string; sentOn: string | null }[]; segments: { text?: string; key?: string; label?: string; value?: string | null; masked?: boolean; auto?: boolean }[];
}
interface Check { id: string; criterion: string; group: string; content: string; proposal: string | null; conclusion: string | null; reason: string; value: string; evidence: string }
interface Bid { id: string; code: string; bidder: string; taxCode: string | null; channel: string; receivedAt: string; afterTax: string | null; beforeTax: string | null; bondValue: string | null; bondUntil: string | null; invited: boolean; flags: string[]; checks: Check[] }
interface Bids { rfp: { deadline: string | null } | null; cards: { bids: number; lines: number; proposals: number; agreement: number | null }; bids: Bid[]; panel: { id: string; userId: string; name: string; expertise: string; role: string; appointmentRef: string; noConflict: boolean; signedReport: boolean }[]; mine: { member: boolean; drafter: boolean } }
interface Result { id: string; winner: string; methodLabel: string; afterTax: string; beforeTax: string; tax: string; decisionRef: string; decisionOn: string | null; status: RecordStatus; requestId: string | null; needsConsent: boolean | null; consentReason: string; signedRef: string | null; signedOn: string | null; signer: string }
const VERDICT: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' }> = { PASS: { label: 'Đạt', tone: 'success' }, FAIL: { label: 'Không đạt', tone: 'danger' }, NOT_APPLICABLE: { label: 'Không áp dụng', tone: 'neutral' } };
const CHANNEL: Record<string, string> = { DIRECT: 'Nộp trực tiếp', POST: 'Bưu điện', EMAIL: 'Thư điện tử', SYSTEM: 'Trên hệ thống' };

function PackageSelection({ id, canEdit, canPay, onBack, initialTab }: { id: string; canEdit: boolean; canPay: boolean; onBack: () => void; initialTab: string | null }) {
  const { data: pkg } = useData<{ code: string; name: string; control: string | null; statusLabel: string }>(`/api/procurement/packages/${id}`);
  const [tab, setTab] = useState(initialTab === 'ket-qua' ? 'ket-qua' : initialTab === 'hsdx' ? 'hsdx' : 'hsyc');
  return (
    <>
      <PageHeader title={pkg ? `${pkg.code} · ${pkg.name}` : 'Gói thầu'} description={pkg?.statusLabel} actions={<Button size="sm" onClick={onBack}><ArrowLeft />Danh sách</Button>} />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'hsyc', label: 'Hồ sơ yêu cầu' }, { value: 'hsdx', label: 'HSĐX và đánh giá' }, { value: 'ket-qua', label: 'Kết quả lựa chọn' }]} />
      {tab === 'hsyc' && <RfpTab packageId={id} canEdit={canEdit} />}
      {tab === 'hsdx' && <BidsTab packageId={id} canEdit={canEdit} canPay={canPay} />}
      {tab === 'ket-qua' && <ResultTab packageId={id} canEdit={canEdit} />}
    </>
  );
}

/** SCR-T4-03b: the preview on the left, placeholders as buttons; fields, documents and invitees on the right. */
function RfpTab({ packageId, canEdit }: { packageId: string; canEdit: boolean }) {
  const { data: r, reload } = useData<Rfp | null>(`/api/procurement/packages/${packageId}/rfp`);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [issue, setIssue] = useState(false);
  const [invitees, setInvitees] = useState<{ bidder: string; taxCode: string | null; letterRef: string }[] | null>(null);
  const [docs, setDocs] = useState<Rfp['documents'] | null>(null);
  if (r === undefined) return <Skeleton className="h-64" />;
  if (r === null) return <p className="text-sm text-muted">Gói chưa có hồ sơ yêu cầu.</p>;
  const v = values ?? r.values;
  const inv = invitees ?? r.invitees;
  const dc = docs ?? r.documents;
  const can = canEdit && editable(r.status);
  const save = () => api(`/api/procurement/rfps/${r.id}`, { method: 'PATCH', body: { values: v, invitees: inv, documents: dc } }).then(() => { toast.success('Đã lưu hồ sơ yêu cầu'); setValues(null); setInvitees(null); setDocs(null); reload(); }, (e: Error) => toast.error(e.message));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
      <article className="whitespace-pre-wrap rounded-md border border-border p-4 text-sm leading-relaxed">
        {r.segments.map((s, i) => (s.text !== undefined ? <span key={i}>{s.text}</span> : (
          <button key={i} type="button" className={s.masked ? 'rounded bg-surface-2 px-1 text-muted' : (s.value ? 'rounded bg-info-soft px-1 text-navy' : 'rounded bg-warning-soft px-1 text-warning')} onClick={() => setFocus(s.key ?? null)}>
            {s.masked ? '[Hạn chế]' : s.key && v[s.key] ? v[s.key] : s.value || `[${s.label}]`}
          </button>
        )))}
      </article>
      <aside className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge s={r.status} /><span className="text-sm">{r.template.code} · {SELECTION_METHODS[r.selectionMethod] ?? r.selectionMethod}</span></div>
        {r.issuedOn && <p className="text-sm">Phát hành {vnDate(r.issuedOn)} · hạn nộp {r.deadline ? new Date(r.deadline).toLocaleString('vi-VN') : '—'}</p>}
        {r.fields.map((f) => (
          <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} htmlFor={`f-${f.key}`}>
            <Input id={`f-${f.key}`} autoFocus={focus === f.key} disabled={!can} value={v[f.key] ?? ''} onChange={(e) => setValues({ ...v, [f.key]: e.target.value })} />
          </Field>
        ))}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-navy">Nhà thầu mời</h3>{can && <Button size="sm" onClick={() => setInvitees([...inv, { bidder: '', taxCode: null, letterRef: '' }])}><Plus />Thêm</Button>}</div>
          {inv.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
              <Input aria-label="Nhà thầu" value={x.bidder} disabled={!can} onChange={(e) => setInvitees(inv.map((y, j) => (j === i ? { ...y, bidder: e.target.value } : y)))} />
              {can && <Button size="icon" variant="ghost" aria-label="Bỏ nhà thầu" onClick={() => setInvitees(inv.filter((_, j) => j !== i))}><Trash2 /></Button>}
            </div>
          ))}
        </section>
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-navy">Tài liệu phải nộp</h3>{can && <Button size="sm" onClick={() => setDocs([...dc, { code: `TL${dc.length + 1}`, name: '', required: true }])}><Plus />Thêm</Button>}</div>
          {dc.map((d, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
              <Input aria-label="Tên tài liệu" value={d.name} disabled={!can} onChange={(e) => setDocs(dc.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
              <Checkbox checked={d.required} disabled={!can} onChange={(b) => setDocs(dc.map((y, j) => (j === i ? { ...y, required: b } : y)))}>Bắt buộc</Checkbox>
              {can && <Button size="icon" variant="ghost" aria-label="Bỏ tài liệu" onClick={() => setDocs(dc.filter((_, j) => j !== i))}><Trash2 /></Button>}
            </div>
          ))}
        </section>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {can && <Button size="sm" variant="primary" onClick={save}>Lưu</Button>}
            <FlowActions path={`/api/procurement/rfps/${r.id}`} status={r.status} requestId={r.requestId} label="hồ sơ yêu cầu" onChange={reload} />
            {r.status === 'APPROVED' && <Button size="sm" variant="primary" onClick={() => setIssue(true)}><Send />Phát hành</Button>}
          </div>
        )}
      </aside>
      <Dialog open={issue} onOpenChange={setIssue}>{issue && <IssueForm id={r.id} onDone={() => { setIssue(false); reload(); }} />}</Dialog>
    </div>
  );
}

function IssueForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ issuedOn: '', deadline: '' });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); void api(`/api/procurement/rfps/${id}/issue`, { method: 'POST', body: f }).then(() => { toast.success('Đã phát hành'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <DialogContent title="Phát hành hồ sơ yêu cầu" footer={<Button variant="primary" loading={busy} disabled={!f.issuedOn || !f.deadline} onClick={save}>Phát hành</Button>}>
      <Field label="Ngày phát hành" htmlFor="ion"><DatePicker id="ion" value={f.issuedOn} onChange={(v) => setF((x) => ({ ...x, issuedOn: v }))} /></Field>
      <Field label="Hạn nộp HSĐX" htmlFor="idl"><DateTimePicker id="idl" value={f.deadline} onChange={(v) => setF((x) => ({ ...x, deadline: v }))} /></Field>
    </DialogContent>
  );
}

function BidsTab({ packageId, canEdit, canPay }: { packageId: string; canEdit: boolean; canPay: boolean }) {
  const { data: d, reload } = useData<Bids>(`/api/procurement/packages/${packageId}/bids`);
  const [add, setAdd] = useState(false);
  const [member, setMember] = useState(false);
  const [judge, setJudge] = useState<Check | null>(null);
  const [inner, setInner] = useState<'hsdx' | 'kiem-tra' | 'to-cham'>('hsdx');
  if (!d) return <Skeleton className="h-64" />;
  const run = () => api(`/api/procurement/packages/${packageId}/run-checks`, { method: 'POST', body: {} }).then(() => { toast.success('Đã chạy kiểm tra'); reload(); }, (e: Error) => toast.error(e.message));
  const checks = d.bids.flatMap((b) => b.checks.map((c) => ({ ...c, bidder: b.bidder })));
  const bidColumns: Column<Bid>[] = [
    { id: 'code', header: 'Mã HSĐX', kind: 'code', value: (b) => b.code },
    { id: 'bidder', header: 'Nhà thầu', value: (b) => b.bidder },
    { id: 'channel', header: 'Hình thức nộp', value: (b) => CHANNEL[b.channel] ?? b.channel },
    { id: 'received', header: 'Ngày giờ nhận', kind: 'datetime', value: (b) => new Date(b.receivedAt) },
    { id: 'price', header: 'Giá dự thầu sau thuế', kind: 'money', value: (b) => (b.afterTax === null ? null : Number(b.afterTax)) },
    { id: 'bond', header: 'Bảo lãnh', value: (b) => (b.bondValue ? `${formatMoney(b.bondValue)} · đến ${vnDate(b.bondUntil)}` : null) },
    { id: 'flags', header: 'Cờ', kind: 'status', cell: (b) => <span className="flex gap-1">{b.flags.map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</span>, filter: false },
    { id: 'actions', header: '', kind: 'actions', cell: (b) => (canEdit ? <RowActions onDelete={() => api(`/api/procurement/bids/${b.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá ${b.code}?`} onDeleted={reload} /> : null) },
  ];
  const checkColumns: Column<(typeof checks)[number]>[] = [
    { id: 'bidder', header: 'Nhà thầu', value: (c) => c.bidder },
    { id: 'criterion', header: 'Tiêu chí', value: (c) => `${c.criterion} · ${c.content}` },
    { id: 'proposal', header: 'Kết quả đề xuất', kind: 'status', cell: (c) => (c.proposal ? <span className="flex flex-col gap-1"><Badge tone={VERDICT[c.proposal]!.tone}>{VERDICT[c.proposal]!.label}</Badge><span className="text-xs text-muted">Đề xuất — chưa phải kết luận</span></span> : null) },
    { id: 'conclusion', header: 'Kết luận tổ chấm', kind: 'status', cell: (c) => (c.conclusion ? <Badge tone={VERDICT[c.conclusion]!.tone}>{VERDICT[c.conclusion]!.label}</Badge> : <Badge tone="warning">Chưa kết luận</Badge>) },
    { id: 'reason', header: 'Lý do khác đề xuất', value: (c) => c.reason, optional: true },
    { id: 'value', header: 'Giá trị trích', value: (c) => c.value, optional: true },
    { id: 'evidence', header: 'Dẫn chứng', value: (c) => c.evidence, optional: true },
    { id: 'actions', header: '', kind: 'actions', cell: (c) => (d.mine.member && !d.mine.drafter ? <RowAction label="Kết luận" icon={<Check />} onClick={() => setJudge(c)} /> : null) },
  ];
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="HSĐX đã ghi nhận" value={String(d.cards.bids)} tone="info" />
        <StatCard label="Dòng kiểm tra" value={String(d.cards.lines)} tone="info" />
        <StatCard label="Đề xuất chờ xem xét" value={String(d.cards.proposals)} tone={d.cards.proposals ? 'warning' : 'success'} />
        <StatCard label="Tỷ lệ trùng tạm tính" value={d.cards.agreement === null ? '—' : `${d.cards.agreement}%`} tone="neutral" />
      </div>
      <Tabs className="mb-3" value={inner} onChange={setInner} tabs={[{ value: 'hsdx', label: 'Hồ sơ đề xuất', count: d.bids.length }, { value: 'kiem-tra', label: 'Kiểm tra theo tiêu chí', count: checks.length }, { value: 'to-cham', label: 'Tổ chấm', count: d.panel.length }]} />
      {inner === 'hsdx' && (
        // short list: the proposals of one package
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={bidColumns} rows={d.bids} rowKey={(b) => b.id} emptyText={d.rfp ? 'Chưa ghi nhận HSĐX' : 'Gói chưa phát hành hồ sơ yêu cầu'}
          actions={canEdit && d.rfp && <Button size="sm" variant="primary" onClick={() => setAdd(true)}><Plus />Ghi nhận HSĐX</Button>} />
      )}
      {inner === 'kiem-tra' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={checkColumns} rows={checks} rowKey={(c) => c.id} paging="local" emptyText="Chưa chạy kiểm tra"
          actions={canEdit && <Button size="sm" onClick={run}><Play />Chạy kiểm tra</Button>} />
      )}
      {inner === 'to-cham' && (
        // short list: a panel has a few members
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          rows={d.panel} rowKey={(m) => m.id} emptyText="Chưa lập tổ chấm" actions={canEdit && <Button size="sm" onClick={() => setMember(true)}><Plus />Thêm thành viên</Button>} columns={[
          { id: 'name', header: 'Thành viên', value: (m) => m.name }, { id: 'expertise', header: 'Chuyên môn', value: (m) => m.expertise }, { id: 'role', header: 'Vai trò trong tổ', value: (m) => m.role },
          { id: 'ref', header: 'Văn bản cử', value: (m) => m.appointmentRef }, { id: 'nc', header: 'Cam kết không xung đột', kind: 'status', cell: (m) => <Badge tone={m.noConflict ? 'success' : 'warning'}>{m.noConflict ? 'Đã cam kết' : 'Chưa'}</Badge> },
          { id: 'signed', header: 'Đã ký báo cáo', kind: 'status', cell: (m) => <Badge tone={m.signedReport ? 'success' : 'warning'}>{m.signedReport ? 'Đã ký' : 'Chưa'}</Badge> },
          {
            id: 'actions', header: '', kind: 'actions', cell: (m) => (canEdit ? (
              <RowActions onDelete={() => api(`/api/procurement/panel/${m.id}`, { method: 'DELETE' })} deleteQuestion={`Bỏ ${m.name} khỏi tổ chấm?`} onDeleted={reload}>
                {!m.noConflict && <RowAction label="Ghi cam kết" icon={<ShieldQuestion />} onClick={() => api(`/api/procurement/panel/${m.id}`, { method: 'PATCH', body: { noConflict: true } }).then(reload, (e: Error) => toast.error(e.message))} />}
                {!m.signedReport && <RowAction label="Ghi đã ký báo cáo" icon={<Signature />} onClick={() => api(`/api/procurement/panel/${m.id}`, { method: 'PATCH', body: { signedReport: true } }).then(reload, (e: Error) => toast.error(e.message))} />}
              </RowActions>
            ) : null),
          },
        ]} />
      )}
      <Dialog open={add} onOpenChange={setAdd}>{add && <BidForm packageId={packageId} canPay={canPay} onDone={() => { setAdd(false); reload(); }} />}</Dialog>
      <Dialog open={member} onOpenChange={setMember}>{member && <MemberForm packageId={packageId} onDone={() => { setMember(false); reload(); }} />}</Dialog>
      <Dialog open={!!judge} onOpenChange={(v) => !v && setJudge(null)}>{judge && <JudgeForm check={judge} onDone={() => { setJudge(null); reload(); }} />}</Dialog>
    </>
  );
}

function BidForm({ packageId, onDone }: { packageId: string; canPay: boolean; onDone: () => void }) {
  const [f, setF] = useState({ bidder: '', notInvitedReason: '', channel: 'DIRECT', receivedAt: '', beforeTax: null as number | null, tax: null as number | null, durationDays: null as number | null, validUntil: '', bondIssuer: '', bondNumber: '', bondValue: null as number | null, bondUntil: '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    const body = { ...f, beforeTax: whole(f.beforeTax), tax: whole(f.tax) ?? '0', bondValue: whole(f.bondValue), validUntil: f.validUntil || null, bondUntil: f.bondUntil || null };
    void api(`/api/procurement/packages/${packageId}/bids`, { method: 'POST', body }).then(() => { toast.success('Đã ghi nhận HSĐX'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title="Ghi nhận HSĐX" size="lg" footer={<Button variant="primary" loading={busy} disabled={!f.bidder || !f.receivedAt || !f.beforeTax} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nhà thầu" htmlFor="bbid"><Input id="bbid" value={f.bidder} onChange={(e) => set('bidder', e.target.value)} /></Field>
        <Field label="Lý do nhận khi không được mời" htmlFor="bwhy"><Input id="bwhy" value={f.notInvitedReason} onChange={(e) => set('notInvitedReason', e.target.value)} /></Field>
        <Field label="Hình thức nộp" htmlFor="bch"><Select id="bch" value={f.channel} options={Object.entries(CHANNEL).map(([value, label]) => ({ value, label }))} onChange={(v) => set('channel', v)} /></Field>
        <Field label="Ngày giờ nhận" htmlFor="brec"><DateTimePicker id="brec" value={f.receivedAt} onChange={(v) => set('receivedAt', v)} /></Field>
        <Field label="Giá dự thầu trước thuế" htmlFor="bbefore"><MoneyInput id="bbefore" value={f.beforeTax} onChange={(v) => set('beforeTax', v)} /></Field>
        <Field label="Thuế" htmlFor="btax"><MoneyInput id="btax" value={f.tax} onChange={(v) => set('tax', v)} /></Field>
        <Field label="Thời gian thực hiện đề xuất (ngày)" htmlFor="bdur"><Input id="bdur" inputMode="numeric" value={f.durationDays ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set('durationDays', v === '' ? null : Number(v)); }} /></Field>
        <Field label="Hiệu lực HSĐX đến" htmlFor="bvalid"><DatePicker id="bvalid" value={f.validUntil} onChange={(v) => set('validUntil', v)} /></Field>
        <Field label="Bên bảo lãnh" htmlFor="bbi"><Input id="bbi" value={f.bondIssuer} onChange={(e) => set('bondIssuer', e.target.value)} /></Field>
        <Field label="Số bảo lãnh" htmlFor="bbn"><Input id="bbn" value={f.bondNumber} onChange={(e) => set('bondNumber', e.target.value)} /></Field>
        <Field label="Giá trị bảo lãnh" htmlFor="bbv"><MoneyInput id="bbv" value={f.bondValue} onChange={(v) => set('bondValue', v)} /></Field>
        <Field label="Hiệu lực bảo lãnh đến" htmlFor="bbu"><DatePicker id="bbu" value={f.bondUntil} onChange={(v) => set('bondUntil', v)} /></Field>
      </div>
    </DialogContent>
  );
}

function MemberForm({ packageId, onDone }: { packageId: string; onDone: () => void }) {
  const [f, setF] = useState({ userId: '', label: '', expertise: '', role: 'Thành viên', appointmentRef: '' });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); void api(`/api/procurement/packages/${packageId}/panel`, { method: 'POST', body: { userId: f.userId, expertise: f.expertise, role: f.role, appointmentRef: f.appointmentRef } }).then(() => { toast.success('Đã thêm vào tổ chấm'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <DialogContent title="Thêm thành viên tổ chấm" footer={<Button variant="primary" loading={busy} disabled={!f.userId} onClick={save}>Thêm</Button>}>
      <Field label="Thành viên" htmlFor="muser"><SearchSelect id="muser" value={f.userId || null} label={f.label || null} load={loadPeople as (q: string) => Promise<Option[]>} onChange={(v, o) => setF((x) => ({ ...x, userId: v ?? '', label: o?.label ?? '' }))} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Chuyên môn" htmlFor="mexp"><Input id="mexp" value={f.expertise} onChange={(e) => setF((x) => ({ ...x, expertise: e.target.value }))} /></Field>
        <Field label="Vai trò trong tổ" htmlFor="mrole"><Select id="mrole" value={f.role} options={['Tổ trưởng', 'Thành viên', 'Thư ký'].map((x) => ({ value: x, label: x }))} onChange={(v) => setF((x) => ({ ...x, role: v }))} /></Field>
        <Field label="Văn bản cử" htmlFor="mref"><Input id="mref" value={f.appointmentRef} onChange={(e) => setF((x) => ({ ...x, appointmentRef: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function JudgeForm({ check, onDone }: { check: Check; onDone: () => void }) {
  const [f, setF] = useState({ conclusion: check.conclusion ?? check.proposal ?? 'PASS', reason: check.reason, evidence: check.evidence });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); void api(`/api/procurement/checks/${check.id}/conclude`, { method: 'POST', body: f }).then(() => { toast.success('Đã ghi kết luận'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <DialogContent title={`Kết luận: ${check.criterion} · ${check.content}`} footer={<Button variant="primary" loading={busy} onClick={save}>Lưu</Button>}>
      <Field label="Kết luận tổ chấm" htmlFor="jc"><Select id="jc" value={f.conclusion} options={Object.entries(VERDICT).map(([value, x]) => ({ value, label: x.label }))} onChange={(v) => setF((x) => ({ ...x, conclusion: v }))} /></Field>
      {check.proposal && f.conclusion !== check.proposal && <Field label="Lý do khác đề xuất" htmlFor="jr"><Textarea id="jr" rows={2} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>}
      <Field label="Dẫn chứng" htmlFor="je"><Input id="je" value={f.evidence} onChange={(e) => setF((x) => ({ ...x, evidence: e.target.value }))} /></Field>
    </DialogContent>
  );
}

/** SCR-T4-05: the result, its BR-404 dry run, Pháp chế's consent check and the signing record. */
function ResultTab({ packageId, canEdit }: { packageId: string; canEdit: boolean }) {
  const { data: r, reload } = useData<Result | null>(`/api/procurement/packages/${packageId}/result`);
  const { data: bids } = useData<Bids>(`/api/procurement/packages/${packageId}/bids`);
  // The API answers «no result yet» with an empty body, which the client reads as {}.
  const none = !r?.id;
  const { data: dry } = useData<{ blockers: string[] }>(!none ? `/api/procurement/results/${r!.id}/dry-run` : null);
  const [dialog, setDialog] = useState<'new' | 'consent' | 'sign' | null>(null);
  if (r === undefined) return <Skeleton className="h-64" />;
  return (
    <div className="flex flex-col gap-3">
      {none || !r ? (
        <div>{canEdit && <Button size="sm" variant="primary" onClick={() => setDialog('new')}><Plus />Trình kết quả lựa chọn</Button>}</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2"><StatusBadge s={r.status} />{r.needsConsent !== null && <Badge tone="info">{r.needsConsent ? 'Thuộc diện chấp thuận Đ167' : 'Không thuộc diện chấp thuận'}</Badge>}</div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">
            {([['Nhà thầu được chọn', r.winner], ['Hình thức', r.methodLabel], ['Giá đề nghị trúng sau thuế', formatMoney(r.afterTax)], ['Quyết định', r.decisionRef ? `${r.decisionRef} · ${vnDate(r.decisionOn)}` : '—'], ['Bản ký', r.signedRef ? `${r.signedRef} · ${vnDate(r.signedOn)} · ${r.signer}` : '—']] as [string, string][])
              .map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {dry && dry.blockers.length > 0 && editable(r.status) && <ul className="flex flex-col gap-1 rounded-md border border-danger p-3 text-sm">{dry.blockers.map((b) => <li key={b}>Chưa trình được: {b}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            {canEdit && <FlowActions path={`/api/procurement/results/${r.id}`} status={r.status} requestId={r.requestId} label="kết quả lựa chọn" onChange={reload} />}
            {r.status === 'PENDING' && <Button size="sm" onClick={() => setDialog('consent')}><ShieldQuestion />Xác nhận diện chấp thuận</Button>}
            {canEdit && r.status === 'APPROVED' && !r.signedRef && <Button size="sm" variant="primary" onClick={() => setDialog('sign')}><Signature />Gắn bản đã ký</Button>}
          </div>
        </>
      )}
      <Dialog open={!!dialog} onOpenChange={(v) => !v && setDialog(null)}>
        {dialog === 'new' && <ResultForm packageId={packageId} bids={bids?.bids ?? []} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'consent' && r && <ConsentForm id={r.id} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'sign' && r && <SignForm id={r.id} onDone={() => { setDialog(null); reload(); }} />}
      </Dialog>
    </div>
  );
}

function ResultForm({ packageId, bids, onDone }: { packageId: string; bids: Bid[]; onDone: () => void }) {
  const [f, setF] = useState({ bidId: '', winner: '', beforeTax: null as number | null, tax: null as number | null, decisionRef: '', decisionOn: '', issuer: '', summary: '' });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    const body = { bidId: f.bidId || null, winner: f.bidId ? undefined : f.winner, beforeTax: f.bidId ? undefined : whole(f.beforeTax), tax: f.bidId ? undefined : whole(f.tax), decisionRef: f.decisionRef, decisionOn: f.decisionOn || null, issuer: f.issuer, summary: f.summary };
    void api(`/api/procurement/packages/${packageId}/result`, { method: 'POST', body }).then(() => { toast.success('Đã lập kết quả'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title="Trình kết quả lựa chọn nhà thầu" size="lg" footer={<Button variant="primary" loading={busy} disabled={!f.bidId && (!f.winner || !f.beforeTax)} onClick={save}>Lưu</Button>}>
      <Field label="Hồ sơ đề xuất trúng" htmlFor="rbid"><Select id="rbid" value={f.bidId || undefined} options={bids.map((b) => ({ value: b.id, label: `${b.code} · ${b.bidder}` }))} onChange={(v) => setF((x) => ({ ...x, bidId: v }))} placeholder="Chỉ định thầu: nhập nhà thầu bên dưới" /></Field>
      {!f.bidId && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nhà thầu được chọn" htmlFor="rwin"><Input id="rwin" value={f.winner} onChange={(e) => setF((x) => ({ ...x, winner: e.target.value }))} /></Field>
          <Field label="Giá đề nghị trúng trước thuế" htmlFor="rbefore"><MoneyInput id="rbefore" value={f.beforeTax} onChange={(v) => setF((x) => ({ ...x, beforeTax: v }))} /></Field>
          <Field label="Thuế" htmlFor="rtax"><MoneyInput id="rtax" value={f.tax} onChange={(v) => setF((x) => ({ ...x, tax: v }))} /></Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Số hiệu QĐ" htmlFor="rdec"><Input id="rdec" value={f.decisionRef} onChange={(e) => setF((x) => ({ ...x, decisionRef: e.target.value }))} /></Field>
        <Field label="Ngày ký" htmlFor="ron"><DatePicker id="ron" value={f.decisionOn} onChange={(v) => setF((x) => ({ ...x, decisionOn: v }))} /></Field>
        <Field label="Pháp nhân ban hành" htmlFor="riss"><Input id="riss" value={f.issuer} onChange={(e) => setF((x) => ({ ...x, issuer: e.target.value }))} /></Field>
      </div>
      <Field label="Trích yếu" htmlFor="rsum"><Input id="rsum" value={f.summary} onChange={(e) => setF((x) => ({ ...x, summary: e.target.value }))} /></Field>
    </DialogContent>
  );
}

function ConsentForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ needsConsent: 'no', reason: '' });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); void api(`/api/procurement/results/${id}/consent`, { method: 'POST', body: { needsConsent: f.needsConsent === 'yes', reason: f.reason } }).then(() => { toast.success('Đã ghi xác nhận'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <DialogContent title="Thuộc diện chấp thuận Đ167" footer={<Button variant="primary" loading={busy} onClick={save}>Lưu</Button>}>
      <Field label="Kết luận" htmlFor="cn"><Select id="cn" value={f.needsConsent} options={[{ value: 'yes', label: 'Thuộc diện chấp thuận' }, { value: 'no', label: 'Không thuộc diện' }]} onChange={(v) => setF((x) => ({ ...x, needsConsent: v }))} /></Field>
      {f.needsConsent === 'no' && <Field label="Lý do không thuộc diện" htmlFor="cr"><Textarea id="cr" rows={2} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>}
    </DialogContent>
  );
}

function SignForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ signedRef: '', signedOn: '', signer: '' });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); void api(`/api/procurement/results/${id}/sign`, { method: 'POST', body: f }).then(() => { toast.success('Đã gắn bản đã ký'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false)); };
  return (
    <DialogContent title="Gắn bản đã ký" footer={<Button variant="primary" loading={busy} disabled={!f.signedRef || !f.signedOn || !f.signer} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Số hiệu QĐ" htmlFor="sref"><Input id="sref" value={f.signedRef} onChange={(e) => setF((x) => ({ ...x, signedRef: e.target.value }))} /></Field>
        <Field label="Ngày ký trên văn bản" htmlFor="son"><DatePicker id="son" value={f.signedOn} onChange={(v) => setF((x) => ({ ...x, signedOn: v }))} /></Field>
        <Field label="Người ký (chức danh)" htmlFor="ssig"><Input id="ssig" value={f.signer} onChange={(e) => setF((x) => ({ ...x, signer: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}
