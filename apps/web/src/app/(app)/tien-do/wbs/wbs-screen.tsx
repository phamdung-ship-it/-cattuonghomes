'use client';

import { api, Badge, Button, cn, confirm, DataTable, Field, Input, PageHeader, prompt, RecordSheet, RowAction, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { Check, GitBranch, ListTree, Milestone as Flag, Pencil, Plus, Send, Trash2, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { PHASES } from '@/lib/legal-plan';
import { COLOR, type Color, type Milestone } from '@/lib/milestones';
import { loadSeats, seatOptions } from '@/lib/people';
import { useProject, vnDate } from '@/lib/schedule';

interface Node { id: string; code: string; name: string; level: number; parentCode: string | null; phase: string | null; owner: string | null; ownerPosition: string | null; description: string; tasks: string[]; milestones: number; from: string | null; to: string | null; worst: Color | null }
interface Wbs {
  versions: { id: string; code: string; name: string; version: number; status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REPLACED'; nodes: number; changeReason: string; decidedAt: string | null; createdAt: string }[];
  current: { id: string; code: string; version: number; status: string; name: string } | null;
  nodes: Node[]; counters: { level1: number; level2: number; milestones: number; unplaced: number }; canEdit: boolean; canApprove: boolean;
}
const STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'success' }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Bản hiệu lực', tone: 'success' }, REPLACED: { label: 'Bị thay thế', tone: 'neutral' } };

/** SCR-T1-02 «Cơ cấu công việc và danh sách mốc»: the versioned WBS tree, and the milestones placed on its leaves. */
export function WbsScreen() {
  const project = useProject();
  const router = useRouter();
  const [version, setVersion] = useState<string>('');
  const path = project.code ? `/api/projects/${project.code}/wbs` : null;
  const { data: w, reload } = useData<Wbs>(path ? `${path}${version ? `?version=${version}` : ''}` : null);
  const { data: ms, reload: reloadMs } = useData<{ milestones: Milestone[]; canEdit: boolean }>(project.code ? `/api/projects/${project.code}/milestones` : null);
  const [view, setView] = useState<'tree' | 'milestones'>('tree');
  const [node, setNode] = useState<Node | 'new' | null>(null);
  const [placing, setPlacing] = useState<Milestone | null>(null);
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const draft = w?.current?.status === 'DRAFT';
  const newVersion = async () => {
    const reason = w?.versions.some((v) => v.status === 'APPROVED') ? await prompt('Lý do điều chỉnh cơ cấu công việc') : '';
    if (reason === null) return;
    await run(api(path!, { method: 'POST', body: { changeReason: reason } }), 'Đã tạo phiên bản nháp');
  };
  const nodeCols: Column<Node>[] = [
    { id: 'code', header: 'Mã nút', kind: 'code', cell: (n) => <span className={cn(n.level === 2 && 'pl-5', n.level === 1 && 'font-semibold text-navy')}>{n.code}</span> },
    { id: 'name', header: 'Tên nút', cell: (n) => <span className={n.level === 1 ? 'font-semibold text-navy' : undefined}>{n.name}</span> },
    { id: 'owner', header: 'Chủ trì', value: (n) => n.owner },
    { id: 'count', header: 'Số mốc', kind: 'number', value: (n) => n.milestones || null },
    { id: 'span', header: 'Khoảng thời gian', value: (n) => (n.from ? `${vnDate(n.from)} → ${vnDate(n.to)}` : null) },
    { id: 'worst', header: 'Màu xấu nhất', kind: 'status', cell: (n) => (n.worst ? <Badge tone={COLOR[n.worst].tone}>{COLOR[n.worst].label}</Badge> : '—') },
    { id: 'act', header: '', kind: 'actions', cell: (n) => (draft && w?.canEdit ? (
      <div className="flex gap-1">
        <RowAction label="Sửa nút" icon={<Pencil />} onClick={() => setNode(n)} />
        <RowAction label="Bỏ nút" icon={<Trash2 />} onClick={async () => (await confirm(`Bỏ nút ${n.code}?`, { danger: true, confirmLabel: 'Bỏ nút' })) && run(api(`${path}/${w!.current!.id}/nodes/${n.id}`, { method: 'DELETE' }), 'Đã bỏ nút')} />
      </div>
    ) : null) },
  ];
  const leaves = (w?.nodes ?? []).filter((n) => n.level === 2).map((n) => ({ value: n.code, label: n.name, hint: n.code }));
  const msCols: Column<Milestone>[] = [
    { id: 'code', header: 'Mã mốc dự án', kind: 'code', value: (m) => m.code },
    { id: 'name', header: 'Tên hiển thị', value: (m) => m.name },
    { id: 'def', header: 'Mốc thư viện', kind: 'code', value: (m) => m.defCode },
    { id: 'phase', header: 'GĐ', value: (m) => m.phase },
    { id: 'critical', header: 'Găng', cell: (m) => (m.critical ? <Badge tone="danger">Găng {m.criticalOrder}</Badge> : '—') },
    { id: 'wbs', header: 'Mục công việc', cell: (m) => (m.wbsCode ?? <Badge tone="warning">Chưa gắn nút lá</Badge>) },
    { id: 'app', header: 'Áp dụng', cell: (m) => (m.applicable ? 'Có' : <span title={m.notApplicableReason}>Không</span>) },
    { id: 'owner', header: 'Phụ trách', value: (m) => m.owner },
    { id: 'gates', header: 'Cổng', value: (m) => m.gates.filter((g) => /^G\d/.test(g)).map((g) => g.slice(0, 2)).join(', ') || null },
    { id: 'commit', header: 'Hạn cam kết', kind: 'date', value: (m) => (m.commitmentOn ? vnDate(m.commitmentOn) : null) },
    { id: 'param', header: 'Tham số thời hạn', value: (m) => m.deadlineParam },
    { id: 'act', header: '', kind: 'actions', cell: (m) => (ms?.canEdit ? <RowAction label="Gắn nút lá" icon={<GitBranch />} onClick={() => setPlacing(m)} /> : null) },
  ];
  return (
    <>
      <PageHeader title="Cơ cấu công việc" description={w?.current ? `${w.current.name} · ${STATUS[w.current.status]!.label}` : undefined} actions={w && (
        <div className="flex flex-wrap items-center gap-2">
          {w.versions.length > 1 && <div className="w-56"><Select value={String(w.current?.version ?? '')} options={w.versions.map((v) => ({ value: String(v.version), label: `Bản ${v.version} · ${STATUS[v.status]!.label}` }))} onChange={setVersion} /></div>}
          {w.canEdit && !w.versions.some((v) => v.status === 'DRAFT' || v.status === 'PENDING') && <Button size="sm" onClick={newVersion}><Plus />{w.versions.length ? 'Tạo phiên bản điều chỉnh' : 'Tạo phiên bản Nháp từ mẫu'}</Button>}
          {draft && w.canEdit && <Button size="sm" onClick={() => setNode('new')}><Plus />Thêm nút</Button>}
          {draft && w.canEdit && <Button size="sm" variant="primary" onClick={() => run(api(`${path}/${w.current!.id}/submit`, { method: 'POST' }), 'Đã gửi duyệt')}><Send />Gửi duyệt</Button>}
          {w.current?.status === 'PENDING' && w.canApprove && <Button size="sm" variant="primary" onClick={() => run(api(`${path}/${w.current!.id}/approve`, { method: 'POST' }), 'Đã duyệt, phiên bản có hiệu lực')}><Check />Duyệt</Button>}
        </div>
      )} />
      <ScreenTabs />
      {!w ? <Skeleton className="h-96" /> : !w.versions.length ? (
        <p className="rounded-lg border border-border bg-card p-6 text-sm text-muted">Dự án chưa có cơ cấu công việc.{w.canEdit && <Button className="ml-3" size="sm" onClick={newVersion}><Plus />Tạo phiên bản Nháp từ mẫu nhà ở xã hội</Button>}</p>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Nút cấp 1" value={String(w.counters.level1)} icon={ListTree} tone="info" />
            <StatCard label="Nút cấp 2" value={String(w.counters.level2)} icon={ListTree} tone="info" />
            <StatCard label="Mốc áp dụng" value={String(w.counters.milestones)} icon={Flag} tone="success" onClick={() => setView('milestones')} active={view === 'milestones'} />
            <StatCard label="Mốc chưa gắn nút lá" value={String(w.counters.unplaced)} icon={TriangleAlert} tone={w.counters.unplaced ? 'warning' : 'success'} onClick={() => setView('milestones')} />
          </div>
          <Tabs className="mb-4" tabs={[{ value: 'tree', label: 'Cây cơ cấu công việc' }, { value: 'milestones', label: 'Danh sách mốc' }]} value={view} onChange={setView} />
          {view === 'tree'
            // short list: one project's breakdown, 60 nodes at most
            ? <DataTable columns={nodeCols} rows={w.nodes} rowKey={(n) => n.id} emptyText="Phiên bản chưa có nút" />
            : <DataTable columns={msCols} rows={ms?.milestones} rowKey={(m) => m.id} paging="local" onRowClick={(m) => router.push(`/moc/${m.id}?project=${project.code}`)} emptyText="Dự án chưa có mốc" />}
        </>
      )}
      <Sheet open={!!node} onOpenChange={(v) => !v && setNode(null)}>{node && w?.current && path && <NodeForm path={`${path}/${w.current.id}/nodes`} node={node === 'new' ? null : node} parents={w.nodes.filter((n) => n.level === 1)} onDone={() => { setNode(null); reload(); }} />}</Sheet>
      <Sheet open={!!placing} onOpenChange={(v) => !v && setPlacing(null)}>{placing && project.code && <PlaceForm path={`/api/projects/${project.code}/milestones/${placing.id}`} m={placing} leaves={leaves} onDone={() => { setPlacing(null); reload(); reloadMs(); }} />}</Sheet>
    </>
  );
}

function NodeForm({ path, node, parents, onDone }: { path: string; node: Node | null; parents: Node[]; onDone: () => void }) {
  const [f, setF] = useState({ parent: node?.parentCode ?? '', code: node?.code ?? '', name: node?.name ?? '', phase: node?.phase ?? '', ownerPosition: node?.ownerPosition ?? '', description: node?.description ?? '', tasks: node?.tasks.join(', ') ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s)), () => setSeats([])); }, []);
  const body = { code: f.code, name: f.name, phase: f.phase || null, ownerPosition: f.ownerPosition || null, description: f.description, tasks: f.tasks.split(/[,;\s]+/).filter(Boolean) };
  return (
    <RecordSheet title={node ? `Sửa ${node.code}` : 'Thêm nút'} canSave={!!f.code && !!f.name.trim()} onSave={() => (node ? api(`${path}/${node.id}`, { method: 'PATCH', body }) : api(path, { method: 'POST', body }))} saved={node ? 'Đã lưu nút' : 'Đã thêm nút'} onDone={onDone}>
      {!node && <Field label="Nút cha" htmlFor="n-parent"><Select id="n-parent" value={f.parent || undefined} options={parents.map((p) => ({ value: p.code, label: p.name, hint: p.code }))} onChange={(v) => { set('parent', v); set('code', `${v}.`); }} placeholder="Không có (nút cấp 1)" /></Field>}
      <Field label="Mã nút" htmlFor="n-code"><Input id="n-code" value={f.code} disabled={!!node} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="VD: DHP.4.7" /></Field>
      <Field label="Tên nút" htmlFor="n-name"><Input id="n-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Giai đoạn" htmlFor="n-phase"><Select id="n-phase" value={f.phase || undefined} options={PHASES} onChange={(v) => set('phase', v)} /></Field>
        <Field label="Vai trò chủ trì" htmlFor="n-owner"><Select id="n-owner" value={f.ownerPosition || undefined} options={seats} onChange={(v) => set('ownerPosition', v)} /></Field>
      </div>
      <Field label="Công việc liên quan (mã DA.nn)" htmlFor="n-tasks"><Input id="n-tasks" value={f.tasks} onChange={(e) => set('tasks', e.target.value)} placeholder="VD: DA.14, DA.15" /></Field>
      <Field label="Mô tả" htmlFor="n-desc"><Textarea id="n-desc" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
    </RecordSheet>
  );
}

function PlaceForm({ path, m, leaves, onDone }: { path: string; m: Milestone; leaves: Option[]; onDone: () => void }) {
  const [wbs, setWbs] = useState(m.wbsCode ?? '');
  return (
    <RecordSheet title={`Gắn ${m.code} vào nút lá`} canSave={!!wbs} onSave={() => api(path, { method: 'PATCH', body: { wbsCode: wbs } })} saved="Đã gắn mốc" onDone={onDone}>
      <Field label="Mục công việc (nút lá)" htmlFor="pl-wbs"><Select id="pl-wbs" value={wbs || undefined} options={leaves} onChange={setWbs} /></Field>
    </RecordSheet>
  );
}
