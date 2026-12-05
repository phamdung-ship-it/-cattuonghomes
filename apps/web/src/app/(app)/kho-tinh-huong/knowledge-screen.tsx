'use client';

import { Badge, Button, Card, CardContent, Checkbox, DataTable, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, Select, Skeleton, Tabs, Textarea, api, confirm, useData } from '@home/ui';
import { FolderOpen, History, Pencil, Plus } from 'lucide-react';
import { GROUP_OPTIONS, run } from '@/lib/legal-office';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';

interface Version { version: number; title: string; body: string; riskNote: string; at: string }
interface Clause { id: string; title: string; topic: string; body: string; riskNote: string; version: number; active: boolean; groups: string[]; groupKeys: string[]; history: Version[]; settled: { by: string; at: string } | null }
interface Case { kind: 'ADVICE' | 'REVIEW'; kindLabel: string; id: string; code: string; link: string; issue: string; topic: string; conclusion: string; party: string; by: string; on: string | null }
interface Risk { item: string; times: number; high: number }
interface Data { full: boolean; canEditClauses: boolean; clauses: Clause[]; cases: Case[]; risks: Risk[] }
type Tab = 'clauses' | 'cases' | 'risks';

/** Legal spec v3 §3 «Kho tình huống & điều khoản»: standard clauses, settled answers to reuse, and the points that keep failing. */
export function KnowledgeScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'clauses');
  const { data, reload } = useData<Data>('/api/legal/knowledge');
  const [editing, setEditing] = useState<Clause | 'new' | null>(null);
  const [versions, setVersions] = useState<Clause | null>(null);
  const clauses = useQuickFind(data?.clauses);
  const crows = clauses.rows ?? [];
  const clauseCols = numbered<Clause>(crows, [
    { id: 'template', header: 'Mẫu', value: (r) => (r.groupKeys.length ? r.groupKeys.map((g) => `Nhóm ${g}`).join(', ') : 'Mọi mẫu') },
    { id: 'kind', header: 'Loại hợp đồng', value: (r) => (r.groups.length ? r.groups.map((g) => g.replace(/^Nhóm [A-D] – /, '')).join(', ') : 'Mọi loại hợp đồng') },
    { id: 'title', header: 'Điều', value: (r) => r.title, cell: (r) => <div><div className="font-medium text-navy">{r.title}</div>{r.topic && <div className="text-xs text-muted">{r.topic}</div>}</div> },
    { id: 'body', header: 'Nội dung chuẩn', value: (r) => r.body, cell: (r) => <span className="block truncate text-xs">{r.body}</span> },
    { id: 'risk', header: 'Lưu ý rủi ro', wrap: true, value: (r) => r.riskNote, cell: (r) => <span className="whitespace-pre-wrap text-xs">{r.riskNote}</span> },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (r) => r.version },
    { id: 'settled', header: 'Người chốt', value: (r) => (r.settled ? `${r.settled.by} ${vnDate(r.settled.at.slice(0, 10))}` : null) },
    ...(data?.canEditClauses ? [{ id: 'state', header: 'Trạng thái', kind: 'status' as const, value: (r: Clause) => (r.active ? 'Đang dùng' : 'Ngưng dùng'), cell: (r: Clause) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Ngưng dùng'}</Badge> }] : []),
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {r.history.length > 0 && <RowAction label="Các phiên bản" icon={<History />} onClick={() => setVersions(r)} />}
        {data?.canEditClauses && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} />}
      </span>
    ) },
  ]);
  if (!data) return <><PageHeader title="Kho tình huống & điều khoản" /><Skeleton className="h-96" /></>;
  const shown: Tab = data.full ? tab : 'clauses';
  const max = Math.max(1, ...data.risks.map((r) => r.times));
  return (
    <>
      <PageHeader title="Kho tình huống & điều khoản" />
      {data.full && (
        <Tabs className="mb-4" value={shown} onChange={setTab} tabs={[
          { value: 'clauses', label: 'Điều khoản chuẩn', count: data.clauses.length },
          { value: 'cases', label: 'Tình huống đã xử lý', count: data.cases.length },
          { value: 'risks', label: 'Nhóm rủi ro lặp lại', count: data.risks.length },
        ]} />
      )}
      {shown === 'clauses' && (
        <DataTable rows={clauses.rows} rowKey={(r) => r.id} paging="local" search={clauses.search} emptyText="Chưa có điều khoản chuẩn" onRowClick={(r) => (data.canEditClauses ? setEditing(r) : setVersions(r))}
          actions={<span className="flex gap-2"><CsvButton name="dieu-khoan-chuan" columns={clauseCols} rows={clauses.rows} />{data.canEditClauses && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm điều khoản</Button>}</span>}
          columns={clauseCols}
        />
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <ClauseForm clause={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
      <Dialog open={!!versions} onOpenChange={(v) => !v && setVersions(null)}>{versions && <Versions clause={versions} />}</Dialog>
      {shown === 'cases' && (
        <DataTable rows={data.cases} rowKey={(r) => `${r.kind}-${r.id}`} paging="local" emptyText="Chưa có thư tư vấn hay phiếu thẩm định nào được duyệt" onRowClick={(r) => router.push(r.link)}
          columns={[
            { id: 'kind', header: 'Loại', kind: 'status', value: (r) => r.kindLabel, cell: (r) => <Badge tone={r.kind === 'ADVICE' ? 'info' : 'violet'}>{r.kindLabel}</Badge> },
            { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
            { id: 'issue', header: 'Vấn đề', cell: (r) => <div><div className="font-medium text-navy">{r.issue}</div>{r.topic && <div className="text-xs text-muted">{r.topic}</div>}</div> },
            { id: 'conclusion', header: 'Kết luận đã duyệt', value: (r) => r.conclusion },
            { id: 'party', header: 'Pháp nhân', value: (r) => r.party, optional: true },
            { id: 'by', header: 'Người duyệt', value: (r) => (r.on ? `${r.by} · ${vnDate(r.on.slice(0, 10))}` : r.by) },
            { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction icon={<FolderOpen />} label="Mở" onClick={() => router.push(r.link)} /> },
          ]}
        />
      )}
      {shown === 'risks' && (
        <Card>
          <CardContent>
            {data.risks.length ? (
              <ul className="flex flex-col gap-2.5">
                {data.risks.map((r) => (
                  <li key={r.item} className="grid grid-cols-[minmax(0,22rem)_1fr_auto] items-center gap-3 text-sm">
                    <span className="truncate" title={r.item}>{r.item}</span>
                    <span className="h-2.5 rounded-full bg-muted/20"><span className="block h-2.5 rounded-full bg-warning" style={{ width: `${(r.times / max) * 100}%` }} /></span>
                    <span className="whitespace-nowrap tabular-nums text-muted">{r.times} lần{r.high ? ` · ${r.high} rủi ro cao` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Chưa có điểm kiểm tra nào bị đánh «không đạt» trong các phiếu thẩm định đã duyệt.</p>}
            <p className="mt-3 text-xs text-muted">Từ danh mục kiểm tra của các phiếu <Link href="/ra-soat-phap-ly" className="text-primary hover:underline">thẩm định hợp đồng</Link> đã có kết luận.</p>
          </CardContent>
        </Card>
      )}
    </>
  );
}

const TOPICS = ['Thanh toán', 'Bảo lãnh', 'Phạt vi phạm', 'Bất khả kháng', 'Giải quyết tranh chấp', 'Bảo hành', 'Chấm dứt hợp đồng', 'Khác'].map((v) => ({ value: v, label: v }));

/** A change of wording or risk note is kept as a numbered version (CTG One template_clause). */
function ClauseForm({ clause, onDone }: { clause: Clause | null; onDone: () => void }) {
  const [f, setF] = useState({ title: clause?.title ?? '', topic: clause?.topic ?? '', groups: clause?.groupKeys ?? [] as string[], body: clause?.body ?? '', riskNote: clause?.riskNote ?? '', active: clause?.active ?? true });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { if (await run(() => api(clause ? `/api/legal/clauses/${clause.id}` : '/api/legal/clauses', { method: clause ? 'PATCH' : 'POST', body: f }), 'Đã lưu điều khoản')) onDone(); };
  const remove = async () => { if (clause && (await confirm('Xoá điều khoản này?', { confirmLabel: 'Xoá', danger: true })) && (await run(() => api(`/api/legal/clauses/${clause.id}`, { method: 'DELETE' }), 'Đã xoá'))) onDone(); };
  return (
    <DialogContent title={clause ? `Sửa điều khoản · phiên bản ${clause.version}` : 'Thêm điều khoản chuẩn'} description={clause ? 'Sửa nội dung hoặc lưu ý rủi ro lập phiên bản mới; bản cũ được giữ.' : undefined} size="lg"
      footer={<div className="flex gap-2">{clause && <Button variant="danger" onClick={remove}>Xoá</Button>}<Button variant="primary" disabled={f.title.trim().length < 2 || f.body.trim().length < 5} onClick={save}>Lưu</Button></div>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên điều khoản" htmlFor="t"><Input id="t" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field>
        <Field label="Chủ đề" htmlFor="tp"><Select id="tp" value={f.topic} onChange={set('topic')} options={TOPICS} placeholder="Chọn chủ đề" /></Field>
        <Field label="Áp dụng cho nhóm" htmlFor="g"><MultiSelect id="g" value={f.groups} options={GROUP_OPTIONS} onChange={set('groups')} placeholder="Mọi nhóm" /></Field>
        <Field label="Nội dung" htmlFor="b"><Textarea id="b" rows={8} value={f.body} onChange={(e) => set('body')(e.target.value)} /></Field>
        <Field label="Lưu ý rủi ro" htmlFor="r"><Textarea id="r" rows={3} value={f.riskNote} placeholder="Rủi ro khi sửa hoặc bỏ điều này" onChange={(e) => set('riskNote')(e.target.value)} /></Field>
        {clause && <Checkbox checked={f.active} onChange={set('active')}>Đang dùng</Checkbox>}
      </div>
    </DialogContent>
  );
}

function Versions({ clause }: { clause: Clause }) {
  return (
    <DialogContent title={`${clause.title} · các phiên bản`} size="lg">
      <div className="flex flex-col gap-3">
        <div className="rounded-lg border border-primary p-3 text-sm"><div className="mb-1 text-xs text-muted">Phiên bản {clause.version} · đang dùng</div><p className="whitespace-pre-wrap">{clause.body}</p>{clause.riskNote && <p className="mt-1 text-xs text-warning">Lưu ý rủi ro: {clause.riskNote}</p>}</div>
        {clause.history.map((v) => (
          <div key={v.version} className="rounded-lg border border-border p-3 text-sm"><div className="mb-1 text-xs text-muted">Phiên bản {v.version} · đến {vnDate(v.at.slice(0, 10))}{v.title !== clause.title ? ` · «${v.title}»` : ''}</div><p className="whitespace-pre-wrap">{v.body}</p>{v.riskNote && <p className="mt-1 text-xs text-warning">Lưu ý rủi ro: {v.riskNote}</p>}</div>
        ))}
      </div>
    </DialogContent>
  );
}
