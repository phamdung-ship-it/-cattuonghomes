'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, MultiSelect, PageHeader, prompt, RowActions, SearchSelect, Select, Skeleton, Textarea, useData, type Column, type Option } from '@home/ui';
import { ArrowLeft, CheckCheck, FilePlus2, Inbox, Plus, Send, Undo2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments, type StoredFile } from '@/components/attachments';
import { CHANGE_TONE, fieldText, personText, type Data, type Lists } from '@/lib/entities';
import { Line, run, todayVn } from '@/lib/legal-office';
import { loadPeople } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface ChangeLine { id: string; kind: 'PROFILE' | 'OFFICER' | 'MEMBER'; key: string; action: string; field: string | null; fieldLabel: string; before: unknown; after: unknown; hidden: boolean; proofSource: string; proof: string; proofFileId: string | null; proofNote: string }
interface Change {
  id: string; code: string; entityCode: string; entityName: string; title: string; types: string[]; typeLabels: string[]; filing: boolean; status: string; statusLabel: string;
  filedOn: string | null; resultOn: string | null; effectiveOn: string | null; receiptNo: string; authority: string; note: string; returnNote: string; createdBy: string;
  owners: boolean; canEdit: boolean; canSubmit: boolean; lines: ChangeLine[];
  log: { fromLabel: string; toLabel: string; note: string; at: string; by: string }[];
  steps: { label: string; status: string; decidedAt: string | null; note: string | null }[];
  current: { profile: Data; officers: { key: string; data: Data }[]; members: { key: string; data: Data }[] };
}
interface RecordLists { lists: Lists }
const ACTION: Record<string, string> = { SET: 'Sửa', ADD: 'Thêm mới', EDIT: 'Sửa', END: 'Thôi' };
const KIND: Record<string, string> = { PROFILE: 'Thông tin doanh nghiệp', OFFICER: 'Người quản lý', MEMBER: 'Thành viên, cổ đông' };

/** Spec v3 §5.3: one registration change, its old → new lines with their proof, its filing steps and the head's confirmation. */
export function ChangeScreen({ code, id }: { code: string; id: string }) {
  const router = useRouter();
  const { data: c, reload } = useData<Change>(`/api/legal-entity-changes/${id}`);
  const { data: rec } = useData<RecordLists>(`/api/legal-entities/${encodeURIComponent(code)}/record`);
  const [line, setLine] = useState<ChangeLine | 'new' | null>(null);
  const [step, setStep] = useState<'FILED' | 'RESULT' | 'SUBMIT' | 'EDIT' | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);
  if (!c || !rec) return <><PageHeader title="Thay đổi ĐKDN" /><Skeleton className="h-96" /></>;
  const lists = rec.lists;
  const post = (to: string, body: object, ok: string) => run(() => api(`/api/legal-entity-changes/${id}/status`, { method: 'POST', body: { to, ...body } }), ok).then((done) => done && reload());
  const askInfo = async () => { const note = await prompt('Nội dung cơ quan đăng ký yêu cầu bổ sung', { title: 'Cần bổ sung', confirmLabel: 'Lưu' }); if (note) await post('NEEDS_INFO', { note }, 'Đã ghi cần bổ sung'); };
  const cancel = async () => { const note = await prompt('Lý do hủy', { title: 'Hủy hồ sơ', confirmLabel: 'Hủy hồ sơ', danger: true }); if (note) await post('CANCELLED', { note }, 'Đã hủy hồ sơ'); };
  const remove = async () => { if (await run(() => api(`/api/legal-entity-changes/${id}`, { method: 'DELETE' }), 'Đã xoá hồ sơ')) router.push(`/phap-nhan/${code}?tab=changes`); };
  const show = (l: ChangeLine, v: unknown) => {
    if (l.hidden) return 'Hạn chế';
    if (l.kind === 'PROFILE') return fieldText(lists.profileFields[l.field!], v);
    return personText(l.kind, v as Data | null, lists);
  };
  const columns: Column<ChangeLine>[] = [
    { id: 'what', header: 'Thông tin', cell: (l) => <div><div className="font-medium text-navy">{l.kind === 'PROFILE' ? l.fieldLabel : KIND[l.kind]}</div><div className="text-xs text-muted">{ACTION[l.action]}</div></div> },
    { id: 'before', header: 'Hiện tại', wrap: true, cell: (l) => <span className="whitespace-pre-wrap text-muted">{show(l, l.before)}</span> },
    { id: 'after', header: 'Mới', wrap: true, cell: (l) => <span className="whitespace-pre-wrap font-medium">{l.action === 'END' ? 'Thôi' : show(l, l.after)}</span> },
    { id: 'proof', header: 'Nguồn chứng minh', value: (l) => [l.proof, l.proofNote].filter(Boolean).join(' · ') },
    ...(c.canEdit ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (l: ChangeLine) => <RowActions onEdit={() => setLine(l)} onDelete={() => api(`/api/legal-entity-changes/${id}/lines/${l.id}`, { method: 'DELETE' })} deleteQuestion="Bỏ dòng thay đổi này?" onDeleted={reload} /> }] : []),
  ];
  const open = ['DRAFT', 'FILED', 'NEEDS_INFO', 'RESULT'].includes(c.status);
  return (
    <>
      <PageHeader
        title={`${c.code} · ${c.title}`}
        description={`${c.entityName} · ${c.filing ? 'Nộp cơ quan đăng ký' : 'Cập nhật không nộp'}`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push(`/phap-nhan/${code}?tab=changes`)}><ArrowLeft />{code}</Button>
          <Badge tone={CHANGE_TONE[c.status]}>{c.statusLabel}</Badge>
          {c.canEdit && c.filing && c.status === 'DRAFT' && <Button size="sm" variant="primary" onClick={() => setStep('FILED')}><Send />Đã nộp hồ sơ</Button>}
          {c.canEdit && c.status === 'FILED' && <><Button size="sm" onClick={askInfo}><Inbox />Cần bổ sung</Button><Button size="sm" variant="primary" onClick={() => setStep('RESULT')}><CheckCheck />Có kết quả</Button></>}
          {c.canEdit && c.status === 'NEEDS_INFO' && <Button size="sm" variant="primary" onClick={() => post('FILED', {}, 'Đã ghi nộp lại')}><Undo2 />Đã nộp bổ sung</Button>}
          {c.canSubmit && <Button size="sm" variant="primary" onClick={() => setStep('SUBMIT')}><Send />Trình xác nhận</Button>}
          {c.canEdit && c.status === 'DRAFT' && <Button size="sm" variant="danger" onClick={remove}>Xoá</Button>}
          {c.canEdit && c.status !== 'DRAFT' && open && <Button size="sm" variant="danger" onClick={cancel}><XCircle />Hủy hồ sơ</Button>}
        </div>}
      />
      <div className="flex flex-col gap-4">
        {c.returnNote && open && <Card><CardHeader title="Trưởng Pháp chế trả lại" /><CardContent><p className="whitespace-pre-wrap text-sm">{c.returnNote}</p></CardContent></Card>}
        {c.note && (c.status === 'NEEDS_INFO' || c.status === 'CANCELLED') && <Card><CardHeader title={c.status === 'CANCELLED' ? 'Lý do hủy' : 'Cơ quan yêu cầu bổ sung'} /><CardContent><p className="whitespace-pre-wrap text-sm">{c.note}</p></CardContent></Card>}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader title="Hồ sơ" actions={c.canEdit ? <Button size="sm" variant="ghost" onClick={() => setStep('EDIT')}>Sửa</Button> : undefined} />
            <CardContent>
              <Line label="Loại thay đổi">{c.typeLabels.join(', ')}</Line>
              {c.filing && <><Line label="Ngày nộp">{c.filedOn ? vnDate(c.filedOn) : '—'}</Line><Line label="Số biên nhận">{c.receiptNo || '—'}</Line><Line label="Cơ quan tiếp nhận">{c.authority || '—'}</Line><Line label="Ngày có kết quả">{c.resultOn ? vnDate(c.resultOn) : '—'}</Line></>}
              <Line label="Hiệu lực">{c.effectiveOn ? vnDate(c.effectiveOn) : '—'}</Line>
              <Line label="Người lập">{c.createdBy}</Line>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title="Thông tin thay đổi" actions={c.canEdit ? <Button size="sm" variant="primary" onClick={() => setLine('new')}><Plus />Thêm</Button> : undefined} />
            {/* short list: the few fields one registration change touches */}
            <DataTable columns={columns} rows={c.lines} rowKey={(l) => l.id} emptyText="Chưa có thông tin thay đổi" emptyAction={c.canEdit ? <Button size="sm" onClick={() => setLine('new')}><FilePlus2 />Thêm thông tin thay đổi</Button> : undefined} />
          </Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader title="Tài liệu chứng minh" /><CardContent><Attachments ownerType="legalentitychange" ownerId={id} canEdit={c.canEdit} onChange={() => setFilesVersion((v) => v + 1)} /></CardContent></Card>
          <Card>
            <CardHeader title="Lịch sử xử lý" />
            <CardContent>
              {c.log.map((l, i) => <Line key={i} label={`${new Date(l.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · ${l.by}`}>{l.toLabel}{l.note ? ` · ${l.note}` : ''}</Line>)}
              {c.steps.map((s, i) => <Line key={`s${i}`} label={s.label}>{s.status === 'APPROVED' ? 'Đã xác nhận' : s.status === 'REJECTED' ? `Trả lại${s.note ? `: ${s.note}` : ''}` : 'Chờ xác nhận'}</Line>)}
            </CardContent>
          </Card>
        </div>
      </div>
      <Dialog open={!!line} onOpenChange={(v) => !v && setLine(null)}>
        {line && <LineForm change={c} lists={lists} row={line === 'new' ? null : line} filesVersion={filesVersion} onDone={() => { setLine(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>
        {step && <StepForm change={c} lists={lists} step={step} onDone={() => { setStep(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function StepForm({ change: c, lists, step, onDone }: { change: Change; lists: Lists; step: 'FILED' | 'RESULT' | 'SUBMIT' | 'EDIT'; onDone: () => void }) {
  const [f, setF] = useState({ on: step === 'SUBMIT' ? c.resultOn ?? todayVn() : todayVn(), receiptNo: c.receiptNo, authority: c.authority, title: c.title, types: c.types, filing: c.filing, filedOn: c.filedOn ?? '', resultOn: c.resultOn ?? '' });
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const url = `/api/legal-entity-changes/${c.id}`;
    const done = step === 'SUBMIT' ? await run(() => api(`${url}/submit`, { method: 'POST', body: { effectiveOn: f.on } }), 'Đã trình Trưởng Pháp chế xác nhận')
      : step === 'EDIT' ? await run(() => api(url, { method: 'PATCH', body: { title: f.title, types: f.types, filing: f.filing, ...(f.filing && { filedOn: f.filedOn || null, receiptNo: f.receiptNo, authority: f.authority, resultOn: f.resultOn || null }) } }), 'Đã lưu')
      : await run(() => api(`${url}/status`, { method: 'POST', body: { to: step, on: f.on, ...(step === 'FILED' && { receiptNo: f.receiptNo, authority: f.authority }) } }), step === 'FILED' ? 'Đã ghi nộp hồ sơ' : 'Đã ghi có kết quả');
    if (done) onDone();
  };
  const title = { FILED: 'Đã nộp hồ sơ', RESULT: 'Có kết quả', SUBMIT: 'Trình xác nhận', EDIT: 'Sửa hồ sơ' }[step];
  return (
    <DialogContent title={title} footer={<Button variant="primary" disabled={step === 'EDIT' ? f.title.trim().length < 3 || !f.types.length : !f.on} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {step === 'EDIT' ? (
          <>
            <Field label="Tiêu đề" htmlFor="t"><Input id="t" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
            <Field label="Loại thay đổi" htmlFor="ty"><MultiSelect id="ty" value={f.types} options={Object.entries(lists.changeTypes).map(([value, label]) => ({ value, label }))} onChange={(v) => set('types', v)} /></Field>
            {c.status === 'DRAFT' && <Checkbox checked={f.filing} onChange={(v) => set('filing', v)}>Nộp hồ sơ tại cơ quan đăng ký kinh doanh</Checkbox>}
            {f.filing && c.status !== 'DRAFT' && <>
              <Field label="Ngày nộp" htmlFor="fo"><DatePicker id="fo" value={f.filedOn} onChange={(v) => set('filedOn', v)} /></Field>
              <Field label="Số biên nhận" htmlFor="rn"><Input id="rn" value={f.receiptNo} onChange={(e) => set('receiptNo', e.target.value)} /></Field>
              <Field label="Cơ quan tiếp nhận" htmlFor="au"><Input id="au" value={f.authority} onChange={(e) => set('authority', e.target.value)} /></Field>
              {f.resultOn && <Field label="Ngày có kết quả" htmlFor="ro"><DatePicker id="ro" value={f.resultOn} onChange={(v) => set('resultOn', v)} /></Field>}
            </>}
          </>
        ) : (
          <>
            <Field label={step === 'SUBMIT' ? 'Ngày hiệu lực của thay đổi' : step === 'FILED' ? 'Ngày nộp' : 'Ngày có kết quả'} htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => set('on', v)} /></Field>
            {step === 'FILED' && <>
              <Field label="Số biên nhận" htmlFor="rn"><Input id="rn" value={f.receiptNo} onChange={(e) => set('receiptNo', e.target.value)} /></Field>
              <Field label="Cơ quan tiếp nhận" htmlFor="au"><Input id="au" value={f.authority} placeholder="Phòng Đăng ký kinh doanh – Sở Tài chính" onChange={(e) => set('authority', e.target.value)} /></Field>
            </>}
          </>
        )}
      </div>
    </DialogContent>
  );
}

const DEFAULT_PROOF: Record<string, string> = { PROFILE: 'ERC', OFFICER: 'RESOLUTION', MEMBER: 'SHARE_REGISTER' };

function LineForm({ change: c, lists, row, filesVersion, onDone }: { change: Change; lists: Lists; row: ChangeLine | null; filesVersion: number; onDone: () => void }) {
  const after = (row?.after ?? {}) as Data;
  const [f, setF] = useState<Data>({
    kind: row?.kind ?? 'PROFILE', action: row?.action ?? 'SET', key: row && row.action !== 'ADD' ? row.key : '', field: row?.field ?? '', value: row?.kind === 'PROFILE' ? String(row.after ?? '') : '',
    ...after, proofSource: row?.proofSource ?? 'ERC', proofFileId: row?.proofFileId ?? '', proofNote: row?.proofNote ?? '',
  });
  const { data: files } = useData<{ items: StoredFile[] }>(`/api/files?ownerType=legalentitychange&ownerId=${c.id}&size=100&v=${filesVersion}`);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const kind = f.kind as string;
  const def = lists.profileFields[f.field as string];
  const existing = kind === 'OFFICER' ? c.current.officers : c.current.members;
  const pickKind = (k: string) => setF((x) => ({ ...x, kind: k, action: k === 'PROFILE' ? 'SET' : 'ADD', key: '', proofSource: DEFAULT_PROOF[k] }));
  const pickPerson = (key: string) => setF((x) => ({ ...x, key, ...(existing.find((p) => p.key === key)?.data ?? {}) }));
  const save = async () => {
    const body: Data = { kind, action: f.action, proofSource: f.proofSource, proofFileId: f.proofFileId || null, proofNote: f.proofNote ?? '' };
    if (kind === 'PROFILE') Object.assign(body, { field: f.field, value: String(f.value ?? '') });
    else {
      if (f.action !== 'ADD') body.key = f.key;
      if (f.action !== 'END') {
        const pick = kind === 'OFFICER' ? ['role', 'name', 'userId', 'title', 'decision', 'decisionOn', 'termTo'] : ['memberKind', 'name', 'capital', 'shares'];
        for (const k of pick) body[k] = f[k] === '' ? null : f[k] ?? null;
        if (c.owners) body.idNumber = String(f.idNumber ?? '');
        if (kind === 'MEMBER') body.pct = f.pct === '' || f.pct === null || f.pct === undefined ? null : Number(String(f.pct).replace(',', '.'));
        for (const k of ['title', 'decision', 'capital', 'shares']) if (body[k] === null) delete body[k];
      }
    }
    const url = `/api/legal-entity-changes/${c.id}/lines${row ? `/${row.id}` : ''}`;
    if (await run(() => api(url, { method: row ? 'PATCH' : 'POST', body }), row ? 'Đã sửa' : 'Đã thêm')) onDone();
  };
  const opts = (o: Record<string, string>): Option[] => Object.entries(o).map(([value, label]) => ({ value, label }));
  const kinds = opts(c.owners ? { PROFILE: KIND.PROFILE!, OFFICER: KIND.OFFICER!, MEMBER: KIND.MEMBER! } : { PROFILE: KIND.PROFILE!, OFFICER: KIND.OFFICER! });
  const ready = kind === 'PROFILE' ? !!f.field && String(f.value ?? '') !== '' : (f.action === 'ADD' || !!f.key) && (f.action === 'END' || (!!String(f.name ?? '').trim() && (kind !== 'OFFICER' || !!f.role)));
  const s = (k: string) => String(f[k] ?? '');
  return (
    <DialogContent title={row ? 'Sửa thông tin thay đổi' : 'Thêm thông tin thay đổi'} size="lg" footer={<Button variant="primary" disabled={!ready} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nhóm thông tin" htmlFor="k"><Select id="k" value={kind} options={kinds} onChange={(v) => pickKind(v)} /></Field>
        {kind === 'PROFILE' ? (
          <Field label="Thông tin" htmlFor="fd"><Select id="fd" value={s('field')} options={Object.entries(lists.profileFields).map(([value, d]) => ({ value, label: d.label }))} onChange={(v) => setF((x) => ({ ...x, field: v, value: '' }))} /></Field>
        ) : (
          <Field label="Thay đổi" htmlFor="ac"><Select id="ac" value={s('action')} options={opts({ ADD: 'Thêm mới', EDIT: 'Sửa', END: 'Thôi' })} onChange={(v) => set('action', v)} /></Field>
        )}
        {kind === 'PROFILE' && def && (
          <>
            <div className="sm:col-span-2 text-sm text-muted">Hiện tại: {fieldText(def, c.current.profile[f.field as string])}</div>
            <div className="sm:col-span-2"><Field label={`${def.label} mới`} htmlFor="val">
              {def.type === 'pick' ? <Select id="val" value={s('value')} options={opts(def.options ?? {})} onChange={(v) => set('value', v)} />
                : def.type === 'date' ? <DatePicker id="val" value={s('value')} onChange={(v) => set('value', v)} />
                : def.type === 'money' ? <MoneyInput id="val" value={f.value ? Number(f.value) : null} onChange={(v) => set('value', v === null ? '' : String(v))} />
                : def.type === 'int' ? <Input id="val" inputMode="numeric" value={s('value')} onChange={(e) => set('value', e.target.value.replace(/\D/g, ''))} />
                : <Textarea id="val" rows={f.field === 'businessLines' ? 6 : 2} value={s('value')} onChange={(e) => set('value', e.target.value)} />}
            </Field></div>
          </>
        )}
        {kind !== 'PROFILE' && f.action !== 'ADD' && (
          <div className="sm:col-span-2"><Field label={kind === 'OFFICER' ? 'Người quản lý' : 'Thành viên, cổ đông'} htmlFor="who"><Select id="who" value={s('key')} options={existing.map((p) => ({ value: p.key, label: personText(kind, p.data, lists) }))} onChange={pickPerson} /></Field></div>
        )}
        {kind === 'OFFICER' && f.action !== 'END' && (
          <>
            <Field label="Chức vụ" htmlFor="role"><Select id="role" value={s('role')} options={opts(lists.roles)} onChange={(v) => set('role', v)} /></Field>
            <Field label="Họ tên" htmlFor="nm"><Input id="nm" value={s('name')} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Tài khoản trên hệ thống" htmlFor="uid"><SearchSelect id="uid" value={s('userId') || null} label={s('name') || null} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, userId: v ?? '', name: x.name || (o?.label.split(' · ')[0] ?? '') }))} clearable /></Field>
            <Field label="Chức danh ghi trên hồ sơ" htmlFor="tt"><Input id="tt" value={s('title')} onChange={(e) => set('title', e.target.value)} /></Field>
            {c.owners && <Field label="Số CCCD" htmlFor="idn"><Input id="idn" inputMode="numeric" value={s('idNumber')} onChange={(e) => set('idNumber', e.target.value.replace(/\D/g, ''))} /></Field>}
            <Field label="Số quyết định bổ nhiệm" htmlFor="dc"><Input id="dc" value={s('decision')} onChange={(e) => set('decision', e.target.value)} /></Field>
            <Field label="Ngày quyết định" htmlFor="dco"><DatePicker id="dco" value={s('decisionOn')} onChange={(v) => set('decisionOn', v)} clearable /></Field>
            <Field label="Nhiệm kỳ đến" htmlFor="tto"><DatePicker id="tto" value={s('termTo')} onChange={(v) => set('termTo', v)} clearable /></Field>
          </>
        )}
        {kind === 'MEMBER' && f.action !== 'END' && (
          <>
            <Field label="Loại" htmlFor="mk"><Select id="mk" value={s('memberKind') || 'PERSON'} options={opts(lists.memberKinds)} onChange={(v) => set('memberKind', v)} /></Field>
            <Field label="Tên thành viên / cổ đông" htmlFor="nm"><Input id="nm" value={s('name')} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label={s('memberKind') === 'ORG' ? 'Mã số doanh nghiệp' : 'Số CCCD'} htmlFor="idn"><Input id="idn" inputMode="numeric" value={s('idNumber')} onChange={(e) => set('idNumber', e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Vốn góp (đồng)" htmlFor="cap"><MoneyInput id="cap" value={f.capital ? Number(f.capital) : null} onChange={(v) => set('capital', v === null ? '' : String(v))} /></Field>
            <Field label="Tỷ lệ (%)" htmlFor="pct"><Input id="pct" inputMode="decimal" value={s('pct')} onChange={(e) => set('pct', e.target.value.replace(/[^\d.,]/g, ''))} /></Field>
            <Field label="Số cổ phần" htmlFor="sh"><Input id="sh" inputMode="numeric" value={s('shares')} onChange={(e) => set('shares', e.target.value.replace(/\D/g, ''))} /></Field>
          </>
        )}
        <Field label="Nguồn chứng minh" htmlFor="ps"><Select id="ps" value={s('proofSource')} options={opts(lists.proof)} onChange={(v) => set('proofSource', v)} /></Field>
        <Field label="Tệp chứng minh" htmlFor="pf"><Select id="pf" value={s('proofFileId')} placeholder={files?.items.length ? 'Chọn tệp đã đính kèm' : 'Đính kèm tệp ở hồ sơ trước'} options={(files?.items ?? []).map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('proofFileId', v)} /></Field>
        <div className="sm:col-span-2"><Field label="Trang, đoạn trích" htmlFor="pn"><Input id="pn" value={s('proofNote')} placeholder="VD: GCN ĐKDN thay đổi lần 3, trang 1" onChange={(e) => set('proofNote', e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}
