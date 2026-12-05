'use client';

import { api, Badge, Button, Card, CardContent, Checkbox, confirm, DataTable, Dialog, DialogContent, Field, formatDateTime, formatMoney, Input, PageHeader, prompt, RowAction, SearchSelect, Select, Sheet, Skeleton, Tabs, toast, useData, type Column, type Option } from '@home/ui';
import { Check, ChevronLeft, CopyPlus, ExternalLink, Pencil, Plus, Send, Trash2, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { PHASES } from '@/lib/legal-plan';
import { APPROVAL, COPY_KINDS, LINK_KINDS, LINK_ROLES, labelOf, RELIABILITY, type DocRow } from '@/lib/register';
import { useProject, vnDate } from '@/lib/schedule';
import { DocForm, type DocFields } from '../register-screen';

type Record_ = DocRow & DocFields & {
  receivedOn: string | null; signerTitle: string; validFrom: string | null; validTo: string | null; procedureCode: string | null; copyKind: string; paperLocation: string; note: string; source: string;
  decisionNote: string; createdBy: string | null; submittedBy: string | null; decidedBy: string | null; decidedAt: string | null; updatedAt: string;
  bases: { id: string; lawNumber: string; article: string; exception: boolean; title: string | null; valid: boolean; known: boolean }[];
  links: { id: string; targetKind: string; label: string; role: string; note: string }[];
  changes: { id: string; field: string; before: string | null; after: string | null; by: string | null; at: string }[];
  versions: { id: string; version: number; current: boolean; approval: DocRow['approval']; number: string; issuedOn: string | null; docStatus: string; createdAt: string; decidedAt: string | null }[];
  canEdit: boolean; canSubmit: boolean; canDecide: boolean; canRevise: boolean; canCancel: boolean; canDelete: boolean;
};

type Tab = 'content' | 'source' | 'files' | 'basis' | 'links' | 'changes' | 'versions';
const v = (x: string | null | undefined) => x || '—';

/** SCR-CM-05 for a register document: its fields, source and reliability, scan, legal basis, links, change log and versions. */
export function RecordScreen({ id }: { id: string }) {
  const project = useProject();
  const router = useRouter();
  const path = `/api/projects/${project.code ?? '_'}/register`;
  const { data: r, reload } = useData<Record_>(project.code ? `${path}/${id}` : null);
  const { data: opts } = useData<{ options: { docTypes: Option[]; issuers: string[] } }>(project.code ? `${path}?size=1` : null);
  const [tab, setTab] = useState<Tab>('content');
  const [edit, setEdit] = useState(false);
  if (!r) return <Skeleton className="h-96" />;
  const run = async (p: Promise<unknown>, ok: string, then?: (x: unknown) => void) => { try { const x = await p; toast.success(ok); then ? then(x) : reload(); } catch (e) { toast.error((e as Error).message); } };
  const note = async (verb: string, url: string, ok: string) => { const n = await prompt(`Lý do ${verb}`, { confirmLabel: verb[0]!.toUpperCase() + verb.slice(1), danger: true }); if (n) await run(api(url, { method: 'POST', body: { note: n } }), ok); };
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'content', label: 'Nội dung' }, { value: 'source', label: 'Nguồn và độ tin cậy' }, { value: 'files', label: 'Tệp văn bản' },
    { value: 'basis', label: 'Căn cứ', count: r.bases.length }, { value: 'links', label: 'Văn bản liên kết', count: r.links.length },
    { value: 'changes', label: 'Nhật ký thay đổi', count: r.changes.length }, { value: 'versions', label: 'Phiên bản', count: r.versions.length },
  ];
  return (
    <>
      <PageHeader title={r.number || 'Không số'} description={`${r.code} · phiên bản ${r.version}${r.current ? '' : ' (chưa hiệu lực)'} · ${r.docTypeName}`} actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`/van-ban?project=${project.code}`} className="inline-flex h-8 items-center gap-1 text-sm text-primary hover:underline"><ChevronLeft className="size-4" />Sổ văn bản</Link>
          {r.canEdit && <Button size="sm" onClick={() => setEdit(true)}><Pencil />Sửa</Button>}
          {r.canSubmit && <Button size="sm" variant="primary" onClick={() => run(api(`${path}/${id}/submit`, { method: 'POST' }), 'Đã gửi kiểm tra')}><Send />Gửi kiểm tra</Button>}
          {r.canDecide && <Button size="sm" variant="primary" onClick={() => run(api(`${path}/${id}/approve`, { method: 'POST', body: {} }), 'Đã duyệt văn bản')}><Check />Duyệt</Button>}
          {r.canDecide && <Button size="sm" onClick={() => note('trả lại', `${path}/${id}/return`, 'Đã trả lại')}><Undo2 />Trả lại</Button>}
          {r.canRevise && <Button size="sm" onClick={() => run(api<{ id: string }>(`${path}/${id}/revise`, { method: 'POST' }), 'Đã lập phiên bản điều chỉnh', (x) => router.push(`/van-ban/${(x as { id: string }).id}?project=${project.code}`))}><CopyPlus />Điều chỉnh</Button>}
          {r.canCancel && <Button size="sm" variant="ghost" onClick={() => note('hủy', `${path}/${id}/cancel`, 'Đã hủy văn bản')}><X />Hủy</Button>}
          {r.canDelete && <Button size="sm" variant="ghost" onClick={async () => (await confirm('Xoá văn bản nháp này?', { danger: true, confirmLabel: 'Xoá' })) && run(api(`${path}/${id}`, { method: 'DELETE' }), 'Đã xoá văn bản', () => router.push(`/van-ban?project=${project.code}`))}><Trash2 />Xoá</Button>}
        </div>
      } />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={APPROVAL[r.approval].tone}>{APPROVAL[r.approval].label}</Badge>
        <Badge tone={RELIABILITY[r.reliability]?.warn ? 'warning' : 'neutral'}>{RELIABILITY[r.reliability]?.label ?? r.reliability}</Badge>
        {!r.hasFile && <Badge tone="warning">Thiếu tệp</Badge>}{r.unsigned && <Badge tone="warning">Bản chưa ký/không dấu</Badge>}{r.legalRegister && <Badge tone="info">Sổ pháp lý</Badge>}
        {r.bases.some((b) => !b.valid && !b.exception) && <Badge tone="warning">Căn cứ hết hiệu lực</Badge>}
        {r.decisionNote && <span className="text-sm text-text-2">Ý kiến: {r.decisionNote}</span>}
      </div>
      <Tabs className="mb-4" tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'content' && (
        <Card><CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            {[
              ['Loại văn bản', r.docTypeName], ['Số hiệu', r.number || 'Không số'], ['Ngày ban hành', r.issuedOn && vnDate(r.issuedOn)], ['Ngày nhận', r.receivedOn && vnDate(r.receivedOn)],
              ['Bên ban hành', `${r.issuer}${r.issuerTemp ? ' (tên tạm)' : ''}`], ['Chức vụ người ký', r.signerTitle], ['Trạng thái văn bản', r.docStatus],
              ['Hiệu lực', r.validFrom || r.validTo ? `${vnDate(r.validFrom)} → ${vnDate(r.validTo)}` : null], ['Giai đoạn', r.phase && labelOf(PHASES, r.phase)],
              ['Giá trị', r.faceValue === undefined ? 'Hạn chế — không hiển thị giá' : r.faceValue === null ? null : formatMoney(r.faceValue)], ['Loại bản lưu', labelOf(COPY_KINDS, r.copyKind)], ['Nơi lưu bản giấy', r.paperLocation],
              ['Ghi chú', r.note],
            ].map(([k, x]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="text-navy">{v(x)}</dd></div>)}
            <div className="md:col-span-2"><dt className="text-muted">Trích yếu</dt><dd className="text-navy">{r.summary}</dd></div>
          </dl>
        </CardContent></Card>
      )}
      {tab === 'source' && (
        <Card><CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
            {[
              ['Nguồn', r.source], ['Văn bản nguồn, tệp quét', r.sourceFile], ['Độ tin cậy', RELIABILITY[r.reliability]?.label ?? r.reliability],
              ['Người tạo', r.createdBy], ['Ngày thêm vào sổ', formatDateTime(r.createdAt)], ['Người gửi kiểm tra', r.submittedBy],
              ['Người duyệt', r.decidedBy], ['Ngày duyệt', r.decidedAt && formatDateTime(r.decidedAt)], ['Sửa lần cuối', formatDateTime(r.updatedAt)],
            ].map(([k, x]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="break-words text-navy">{v(x)}</dd></div>)}
          </dl>
        </CardContent></Card>
      )}
      {tab === 'files' && <Attachments ownerType="register" ownerId={id} canEdit={r.canEdit || r.canRevise} onChange={reload} />}
      {tab === 'basis' && <Bases r={r} path={`${path}/${id}`} onChanged={reload} />}
      {tab === 'links' && <Links r={r} path={`${path}/${id}`} onChanged={reload} />}
      {tab === 'changes' && (
        // short list: the changes of one record; read only: a log
        <DataTable rows={r.changes} rowKey={(c) => c.id} emptyText="Chưa có thay đổi nào" columns={[
          { id: 'at', header: 'Thời điểm', kind: 'date', value: (c) => formatDateTime(c.at) },
          { id: 'field', header: 'Trường', value: (c) => c.field },
          { id: 'before', header: 'Cũ', value: (c) => c.before },
          { id: 'after', header: 'Mới', value: (c) => c.after },
          { id: 'by', header: 'Người sửa', value: (c) => c.by },
        ]} />
      )}
      {tab === 'versions' && (
        // short list: the versions of one document
        <DataTable rows={r.versions} rowKey={(x) => x.id} onRowClick={(x) => router.push(`/van-ban/${x.id}?project=${project.code}`)} columns={[
          { id: 'version', header: 'Phiên bản', kind: 'number', value: (x) => x.version },
          { id: 'current', header: 'Hiệu lực', cell: (x) => (x.current ? <Badge tone="success">Đang hiệu lực</Badge> : '—') },
          { id: 'approval', header: 'Duyệt', kind: 'status', cell: (x) => <Badge tone={APPROVAL[x.approval].tone}>{APPROVAL[x.approval].label}</Badge> },
          { id: 'number', header: 'Số hiệu', value: (x) => x.number || 'Không số' },
          { id: 'issuedOn', header: 'Ngày ban hành', kind: 'date', value: (x) => (x.issuedOn ? vnDate(x.issuedOn) : null) },
          { id: 'status', header: 'Trạng thái văn bản', value: (x) => x.docStatus },
          { id: 'created', header: 'Lập lúc', kind: 'date', value: (x) => formatDateTime(x.createdAt) },
          { id: 'open', header: '', kind: 'actions', cell: (x) => <RowAction label="Mở phiên bản" icon={<ExternalLink />} onClick={() => router.push(`/van-ban/${x.id}?project=${project.code}`)} /> },
        ] satisfies Column<Record_['versions'][number]>[]} />
      )}
      <Sheet open={edit} onOpenChange={setEdit}>{edit && <DocForm path={path} row={r} docTypes={opts?.options.docTypes ?? []} issuers={opts?.options.issuers} onDone={() => { setEdit(false); reload(); }} />}</Sheet>
    </>
  );
}

const lawPicker = (q: string) => api<Option[]>(`/api/legal/law-picker?q=${encodeURIComponent(q)}`);

function Bases({ r, path, onChanged }: { r: Record_; path: string; onChanged: () => void }) {
  const [rows, setRows] = useState(r.bases.map((b) => ({ lawNumber: b.lawNumber, article: b.article, exception: b.exception })));
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<{ number: string; article: string }>({ number: '', article: '' });
  const save = async (next: typeof rows) => { try { await api(`${path}/bases`, { method: 'PUT', body: { bases: next } }); setRows(next); toast.success('Đã lưu căn cứ'); onChanged(); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<Record_['bases'][number]>[] = [
    { id: 'law', header: 'Văn bản căn cứ', cell: (b) => <div className="min-w-0"><b className="text-navy">{b.lawNumber}</b>{b.title && <div className="truncate text-xs text-muted">{b.title}</div>}</div> },
    { id: 'article', header: 'Điều, khoản', value: (b) => b.article },
    { id: 'valid', header: 'Hiệu lực tại ngày văn bản', kind: 'status', cell: (b) => (!b.known ? <Badge tone="neutral">Chưa có trong kho văn bản</Badge> : b.valid ? <Badge tone="success">Còn hiệu lực</Badge> : b.exception ? <Badge tone="info">Hết hiệu lực, giữ theo ngoại lệ</Badge> : <Badge tone="warning">Hết hiệu lực</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (b) => (r.canEdit ? <RowAction label="Bỏ căn cứ" icon={<Trash2 />} onClick={() => save(rows.filter((x) => x.lawNumber !== b.lawNumber || x.article !== b.article))} /> : null) },
  ];
  return (
    <>
      {/* short list: the laws one document cites */}
      <DataTable rows={r.bases} rowKey={(b) => b.id} columns={columns} emptyText="Văn bản chưa ghi căn cứ" actions={r.canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm căn cứ</Button>} />
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && (
          <DialogContent title="Thêm căn cứ" footer={<Button variant="primary" disabled={!pick.number} onClick={async () => { await save([...rows, { lawNumber: pick.number, article: pick.article, exception: false }]); setAdding(false); setPick({ number: '', article: '' }); }}>Thêm</Button>}>
            <div className="grid gap-3">
              <Field label="Văn bản pháp luật" htmlFor="b-law"><SearchSelect id="b-law" value={pick.number || null} label={pick.number || null} load={lawPicker} onChange={(_v, o) => setPick((x) => ({ ...x, number: o ? o.label.split(' — ')[0]! : '' }))} placeholder="Gõ số hoặc tên văn bản" /></Field>
              <Field label="Điều, khoản" htmlFor="b-art"><Input id="b-art" value={pick.article} onChange={(e) => setPick((x) => ({ ...x, article: e.target.value }))} placeholder="VD: Điều 87 khoản 2" /></Field>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function Links({ r, path, onChanged }: { r: Record_; path: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ targetKind: 'CONTRACT', label: '', role: 'BANG_CHUNG', note: '' });
  const [keep, setKeep] = useState(false);
  const add = async () => { try { await api(`${path}/links`, { method: 'POST', body: f }); toast.success('Đã thêm liên kết'); onChanged(); if (!keep) setOpen(false); setF((x) => ({ ...x, label: '', note: '' })); } catch (e) { toast.error((e as Error).message); } };
  const remove = async (id: string) => { if (!(await confirm('Bỏ liên kết này?', { danger: true, confirmLabel: 'Bỏ liên kết' }))) return; try { await api(`${path}/links/${id}`, { method: 'DELETE' }); toast.success('Đã bỏ liên kết'); onChanged(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <>
      {/* short list: what one document stands behind */}
      <DataTable rows={r.links} rowKey={(l) => l.id} emptyText="Chưa liên kết với hồ sơ nào" actions={r.canEdit && <Button size="sm" onClick={() => setOpen(true)}><Plus />Thêm liên kết</Button>} columns={[
        { id: 'kind', header: 'Loại', value: (l) => labelOf(LINK_KINDS, l.targetKind) },
        { id: 'label', header: 'Đối tượng', value: (l) => l.label },
        { id: 'role', header: 'Vai trò', value: (l) => labelOf(LINK_ROLES, l.role) },
        { id: 'note', header: 'Ghi chú', value: (l) => l.note },
        { id: 'act', header: '', kind: 'actions', cell: (l) => (r.canEdit ? <RowAction label="Bỏ liên kết" icon={<Trash2 />} onClick={() => remove(l.id)} /> : null) },
      ]} />
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent title="Thêm liên kết" footer={<Button variant="primary" disabled={!f.label.trim()} onClick={add}>Thêm</Button>}>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Loại" htmlFor="l-kind"><Select id="l-kind" value={f.targetKind} options={LINK_KINDS} onChange={(x) => setF((y) => ({ ...y, targetKind: x }))} /></Field>
                <Field label="Vai trò" htmlFor="l-role"><Select id="l-role" value={f.role} options={LINK_ROLES} onChange={(x) => setF((y) => ({ ...y, role: x }))} /></Field>
              </div>
              <Field label="Đối tượng" htmlFor="l-label"><Input id="l-label" value={f.label} onChange={(e) => setF((y) => ({ ...y, label: e.target.value }))} placeholder="VD: HĐ 01/2025/HĐ-TV · Tư vấn lập quy hoạch" /></Field>
              <Field label="Ghi chú" htmlFor="l-note"><Input id="l-note" value={f.note} onChange={(e) => setF((y) => ({ ...y, note: e.target.value }))} /></Field>
              <Checkbox checked={keep} onChange={setKeep}>Thêm tiếp liên kết khác</Checkbox>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
