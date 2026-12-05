'use client';

import { api, Badge, Button, DataTable, DatePicker, Field, formatDate, Input, PageHeader, RecordSheet, RowAction, RowActions, Select, Sheet, Skeleton, StatCard, Textarea, toast, useData, useList, type Column, type Page } from '@home/ui';
import { BadgeCheck, CircleCheck, Plus, ScanSearch, Send, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useProjectOptions } from '@/lib/catalog';
import { RISK_CATEGORY, RISK_CATEGORY_OPTIONS, RISK_LEVEL, SCALE_OPTIONS, useDepartmentOptions, useSeatOptions } from '@/lib/control';

interface Risk {
  id: string; title: string; projectCode: string | null; category: string; department: string | null; departmentName?: string | null; ownerPosition: string | null; ownerTitle: string | null;
  impact: string; likelihood: number | null; severity: number | null; score: number | null; level: string; measure: string; dueOn: string | null; status: 'OPEN' | 'CLOSED';
  high: boolean; reportDue: string | null; reportLate: boolean; reportedAt: string | null; reviewedAt: string | null; items: { id: string; year: number; title: string }[];
  project?: { name: string; displayName: string | null } | null;
}
type RiskPage = Page<Risk> & { kpi: { open: number; high: number; highNoMeasure: number; unreported: number; unreviewed: number }; canWork: boolean; canReport: boolean };

const STATUS_OPTIONS = [{ value: 'OPEN', label: 'Đang theo dõi' }, { value: 'CLOSED', label: 'Đã đóng' }];

/** IC-01 «Sổ rủi ro Khối»: department and project risks scored likelihood × impact, high ones sent to the group within two days. */
export function RiskRegisterScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const list = useList<Risk, RiskPage>('/api/control/risks', { id: 'level', dir: 'asc' }, {}, { status: ['OPEN'] });
  const [open, setOpen] = useState<string | 'new' | null>(params.get('id'));
  const [editing, setEditing] = useState<Risk | null>(null);
  const close = () => { setOpen(null); if (params.get('id')) router.replace('/so-rui-ro'); list.reload(); };
  const projects = useProjectOptions();
  const departments = useDepartmentOptions();
  const kpi = list.data?.kpi;
  const toggle = (key: string) => { const f = list.filter(key); f.onChange(f.value.length ? [] : ['true']); };

  const columns: Column<Risk>[] = [
    { id: 'title', header: 'Rủi ro', sortable: true, cell: (r) => <div><div className={r.status === 'CLOSED' ? 'text-muted line-through' : 'font-medium text-navy'}>{r.title}</div><div className="text-xs text-muted">{RISK_CATEGORY[r.category] ?? r.category} · {r.projectCode ? `Dự án ${r.project?.displayName || r.project?.name || r.projectCode}` : r.departmentName ?? 'Khối'}</div></div> },
    { id: 'level', header: 'Điểm', sortable: true, cell: (r) => <span className={r.high && r.status === 'OPEN' ? 'font-semibold text-danger' : ''}>{r.score !== null ? `${r.score} (${r.likelihood}×${r.severity})` : RISK_LEVEL[r.level]}</span> },
    { id: 'owner', header: 'Chủ rủi ro', value: (r) => r.ownerTitle },
    { id: 'measure', header: 'Biện pháp', cell: (r) => (r.measure ? <span title={r.measure}>{r.measure}</span> : r.high ? <span className="text-danger">Chưa có biện pháp</span> : '—') },
    { id: 'dueOn', header: 'Hạn', kind: 'date', sortable: true, value: (r) => (r.dueOn ? formatDate(r.dueOn) : null) },
    {
      id: 'state', header: 'Tình trạng', kind: 'status', cell: (r) => (
        <div className="flex flex-col items-start gap-1">
          {r.status === 'CLOSED' ? <Badge>Đã đóng</Badge> : r.reportDue ? <Badge tone={r.reportLate ? 'danger' : 'warning'}>Báo cáo Tập đoàn trước {formatDate(r.reportDue)}</Badge> : <Badge>{r.reportedAt ? 'Đã báo cáo Tập đoàn' : 'Đang theo dõi'}</Badge>}
          {r.reviewedAt && <span className="text-xs text-muted">Đã đánh giá độc lập</span>}
        </div>
      ),
    },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <RowActions
          onEdit={canEdit ? () => setEditing(r) : undefined}
          onDelete={canEdit ? () => api(`/api/control/risks/${r.id}`, { method: 'DELETE' }) : undefined}
          deleteQuestion={`Xoá rủi ro «${r.title}»?`}
          onDeleted={list.reload}
        >
          {list.data?.canReport && r.reportDue && <RowAction label="Đã báo cáo Tập đoàn" icon={<CircleCheck />} onClick={async () => {
            try { await api(`/api/control/risks/${r.id}/reported`, { method: 'POST' }); toast.success('Đã ghi nhận báo cáo Tập đoàn'); list.reload(); } catch (e) { toast.error((e as Error).message); }
          }} />}
        </RowActions>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Sổ rủi ro Khối" actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm rủi ro</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Đang theo dõi" value={kpi && String(kpi.open)} icon={ShieldAlert} tone="info" />
        <StatCard label="Rủi ro cao" value={kpi && String(kpi.high)} hint={kpi ? `${kpi.highNoMeasure} chưa có biện pháp` : undefined} icon={TriangleAlert} tone={kpi?.high ? 'danger' : 'success'} onClick={() => toggle('high')} active={!!list.filter('high').value.length} />
        <StatCard label="Chưa báo cáo Tập đoàn" value={kpi && String(kpi.unreported)} icon={Send} tone={kpi?.unreported ? 'warning' : 'success'} onClick={() => toggle('unreported')} active={!!list.filter('unreported').value.length} />
        <StatCard label="Chưa đánh giá độc lập" value={kpi && String(kpi.unreviewed)} icon={ScanSearch} tone="neutral" onClick={() => toggle('unreviewed')} active={!!list.filter('unreviewed').value.length} />
      </div>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.loading}
        onRowClick={(r) => setOpen(r.id)}
        search={{ ...list.search, placeholder: 'Tìm rủi ro, biện pháp…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: STATUS_OPTIONS, ...list.filter('status') },
          { id: 'scope', label: 'Phạm vi', options: [{ value: 'KHOI', label: 'Rủi ro Khối' }, { value: 'PROJECT', label: 'Rủi ro dự án' }], ...list.filter('scope') },
          { id: 'category', label: 'Nhóm', options: RISK_CATEGORY_OPTIONS, ...list.filter('category') },
          { id: 'department', label: 'Phòng', options: departments, ...list.filter('department') },
          { id: 'project', label: 'Dự án', options: projects, ...list.filter('project') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có rủi ro nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open === 'new' ? <RiskForm risk={null} canWork={!!list.data?.canWork} onDone={close} /> : open && <RiskSheet id={open} canEdit={canEdit} canWork={!!list.data?.canWork} canReport={!!list.data?.canReport} onDone={close} />}
      </Sheet>
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <RiskForm risk={editing} canWork={!!list.data?.canWork} onDone={() => { setEditing(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function RiskSheet({ id, canEdit, canWork, canReport, onDone }: { id: string; canEdit: boolean; canWork: boolean; canReport: boolean; onDone: () => void }) {
  const { data: r } = useData<Risk>(`/api/control/risks/${id}`);
  const [mode, setMode] = useState<'view' | 'edit' | 'review'>('view');
  if (!r) return <RecordSheet title="Rủi ro" onDone={onDone}><Skeleton className="h-96" /></RecordSheet>;
  if (mode === 'edit') return <RiskForm risk={r} canWork={canWork} onDone={onDone} />;
  if (mode === 'review') return <ReviewForm risk={r} onDone={onDone} />;
  const reported = async () => {
    try { await api(`/api/control/risks/${r.id}/reported`, { method: 'POST' }); toast.success('Đã ghi nhận báo cáo Tập đoàn'); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <RecordSheet
      title={r.title}
      description={`${RISK_CATEGORY[r.category] ?? r.category}${r.ownerTitle ? ` · ${r.ownerTitle}` : ''}`}
      size="lg"
      readOnly
      actions={<>
        {canEdit && <Button onClick={() => setMode('edit')}>Sửa</Button>}
        {canWork && <Button onClick={() => setMode('review')}><BadgeCheck />Đánh giá độc lập</Button>}
        {canReport && r.reportDue && <Button onClick={reported}><CircleCheck />Đã báo cáo Tập đoàn</Button>}
      </>}
      onDone={onDone}
    >
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div><div className="text-xs text-muted">Điểm</div><span className={r.high ? 'font-semibold text-danger' : ''}>{r.score !== null ? `${r.score} = khả năng ${r.likelihood} × tác động ${r.severity}` : RISK_LEVEL[r.level]}</span></div>
        <div><div className="text-xs text-muted">Hạn xử lý</div>{r.dueOn ? formatDate(r.dueOn) : '—'}</div>
        {r.reportDue && <div><div className="text-xs text-muted">Báo cáo Tập đoàn</div><span className={r.reportLate ? 'text-danger' : 'text-warning'}>Trước {formatDate(r.reportDue)}</span></div>}
        {r.reportedAt && <div><div className="text-xs text-muted">Đã báo cáo Tập đoàn</div>{formatDate(r.reportedAt)}</div>}
        {r.reviewedAt && <div><div className="text-xs text-muted">Đánh giá độc lập</div>{formatDate(r.reviewedAt)}</div>}
      </div>
      {r.impact && <div><div className="text-xs text-muted">Mô tả, tác động</div><p className="whitespace-pre-line text-sm">{r.impact}</p></div>}
      <div><div className="text-xs text-muted">Biện pháp</div><p className={`whitespace-pre-line text-sm ${!r.measure && r.high ? 'text-danger' : ''}`}>{r.measure || 'Chưa có biện pháp'}</p></div>
      {r.items.length > 0 && <div><div className="text-xs text-muted">Kế hoạch kiểm soát</div><ul className="text-sm">{r.items.map((i) => <li key={i.id}>{i.year} · {i.title}</li>)}</ul></div>}
    </RecordSheet>
  );
}

function RiskForm({ risk, canWork, onDone }: { risk: Risk | null; canWork: boolean; onDone: () => void }) {
  const seats = useSeatOptions();
  const projects = useProjectOptions();
  const departments = useDepartmentOptions();
  const [f, setF] = useState({
    title: risk?.title ?? '', projectCode: risk?.projectCode ?? '', category: risk?.category ?? 'OPERATIONS', department: risk?.department ?? '', ownerPosition: risk?.ownerPosition ?? '',
    impact: risk?.impact ?? '', likelihood: String(risk?.likelihood ?? 3), severity: String(risk?.severity ?? 3), measure: risk?.measure ?? '', dueOn: risk?.dueOn?.slice(0, 10) ?? '', status: risk?.status ?? 'OPEN',
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const score = Number(f.likelihood) * Number(f.severity);
  const body = { ...f, projectCode: f.projectCode || null, department: f.department || null, ownerPosition: f.ownerPosition || null, likelihood: Number(f.likelihood), severity: Number(f.severity), dueOn: f.dueOn || null };
  return (
    <RecordSheet
      title={risk ? 'Sửa rủi ro' : 'Thêm rủi ro'}
      size="lg"
      canSave={f.title.trim().length >= 2}
      onSave={() => (risk ? api(`/api/control/risks/${risk.id}`, { method: 'PATCH', body }) : api('/api/control/risks', { method: 'POST', body }))}
      saved={score >= 16 ? 'Đã lưu, Giám đốc Khối đã được báo rủi ro cao' : 'Đã lưu rủi ro'}
      onDelete={risk ? () => api(`/api/control/risks/${risk.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={risk ? `Xoá rủi ro «${risk.title}»?` : undefined}
      onDone={onDone}
    >
      <Field label="Rủi ro" htmlFor="rt"><Input id="rt" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nhóm rủi ro" htmlFor="rc"><Select id="rc" value={f.category} options={RISK_CATEGORY_OPTIONS} onChange={(v) => set({ category: v })} /></Field>
        <Field label="Dự án" htmlFor="rp"><Select id="rp" value={f.projectCode} options={[{ value: '', label: 'Rủi ro cấp Khối' }, ...projects]} onChange={(v) => set({ projectCode: v })} /></Field>
        {canWork && <Field label="Phòng" htmlFor="rd"><Select id="rd" value={f.department} options={[{ value: '', label: 'Không gắn phòng' }, ...departments]} onChange={(v) => set({ department: v })} /></Field>}
        <Field label="Chủ rủi ro" htmlFor="ro"><Select id="ro" value={f.ownerPosition} options={[{ value: '', label: 'Chưa giao' }, ...seats]} onChange={(v) => set({ ownerPosition: v })} /></Field>
        <Field label="Khả năng xảy ra" htmlFor="rl"><Select id="rl" value={f.likelihood} options={SCALE_OPTIONS} onChange={(v) => set({ likelihood: v })} /></Field>
        <Field label="Mức tác động" htmlFor="rs"><Select id="rs" value={f.severity} options={SCALE_OPTIONS} onChange={(v) => set({ severity: v })} /></Field>
        <div><div className="text-xs text-muted">Điểm</div><div className={`text-lg font-semibold ${score >= 16 ? 'text-danger' : 'text-navy'}`}>{score}</div></div>
        <Field label="Hạn xử lý" htmlFor="rdue"><DatePicker id="rdue" value={f.dueOn} onChange={(v) => set({ dueOn: v })} clearable /></Field>
        {risk && <Field label="Trạng thái" htmlFor="rst"><Select id="rst" value={f.status} options={STATUS_OPTIONS} onChange={(v) => set({ status: v as 'OPEN' | 'CLOSED' })} /></Field>}
      </div>
      <Field label="Mô tả, tác động" htmlFor="ri"><Textarea id="ri" rows={3} value={f.impact} onChange={(e) => set({ impact: e.target.value })} /></Field>
      <Field label="Biện pháp" htmlFor="rm"><Textarea id="rm" rows={3} value={f.measure} onChange={(e) => set({ measure: e.target.value })} /></Field>
    </RecordSheet>
  );
}

function ReviewForm({ risk, onDone }: { risk: Risk; onDone: () => void }) {
  const [l, setL] = useState(String(risk.likelihood ?? 3));
  const [s, setS] = useState(String(risk.severity ?? 3));
  return (
    <RecordSheet title={`Đánh giá độc lập: ${risk.title}`} onSave={() => api(`/api/control/risks/${risk.id}/review`, { method: 'POST', body: { likelihood: Number(l), severity: Number(s) } })} saved="Đã ghi đánh giá độc lập" onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Khả năng xảy ra" htmlFor="vl"><Select id="vl" value={l} options={SCALE_OPTIONS} onChange={setL} /></Field>
        <Field label="Mức tác động" htmlFor="vs"><Select id="vs" value={s} options={SCALE_OPTIONS} onChange={setS} /></Field>
        <div><div className="text-xs text-muted">Điểm</div><div className={`text-lg font-semibold ${Number(l) * Number(s) >= 16 ? 'text-danger' : 'text-navy'}`}>{Number(l) * Number(s)}</div></div>
      </div>
    </RecordSheet>
  );
}
