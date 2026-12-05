'use client';

import { api, Badge, Button, Card, confirm as ask, DatePicker, Field, formatMoney, Input, SearchSelect, Select, Skeleton, toast } from '@home/ui';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Lock, RefreshCw, Trash2, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DocViewer } from '@/components/doc-viewer';
import { INTAKE_STATUS } from './inbox-screen';

interface Choice { docType: string; folderId: string; lotCode: string | null; stepCode: string | null; title: string; number: string; issuedOn: string | null; issuer: string; fields: Record<string, string> }
interface Detail {
  id: string; projectCode: string | null; status: keyof typeof INTAKE_STATUS; hint: string; reasons: string[]; error: string | null; models: string[];
  file: { id: string; name: string; mime: string; size: number } | null;
  choice: Choice | null; confidence: Record<string, number>; typeConfidence: number | null; folderConfidence: number | null; signed: boolean | null; summary: string;
  contract: { number: string; name: string; contractor: string; value: string; appendixValue: string | null; settledValue: string | null; paid: string; status: string } | null;
  canConfirm: boolean;
  canAssign: boolean;
  canUnfile: boolean;
  canDiscard: boolean;
  options: {
    projects: { value: string; label: string }[];
    docTypes: { key: string; label: string; fields: string[]; steps: string[]; mustConfirm: boolean; allowed: boolean; owner: string }[];
    fields: Record<string, string>;
    folders: { id: string; path: string }[];
    lots: { code: string; name: string }[];
    steps: { code: string; name: string }[];
  };
}

const SURE = 0.95;
const EMPTY: Choice = { docType: '', folderId: '', lotCode: null, stepCode: null, title: '', number: '', issuedOn: null, issuer: '', fields: {} };
const DATES = new Set(['startsOn', 'endsOn', 'expiresOn', 'paidOn', 'validUntil']);
const MONEY = new Set(['lotPrice', 'awardPrice', 'value', 'amount', 'settledValue', 'debt']);

function Doubt({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || value >= SURE) return null;
  return <Badge tone="warning">{Math.round(value * 100)}%</Badge>;
}

/** The paper beside what was read from it: the person corrects what is in doubt and files it (TL-03). */
export function ItemPane({ id, onClose, onChanged, prev, next, onGo }: { id: string; onClose: () => void; onChanged: () => void; prev?: string; next?: string; onGo: (id: string) => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [c, setC] = useState<Choice>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<string | undefined>();
  const load = useCallback(() => api<Detail>(`/api/intake/item/${id}`).then((d) => { setData(d); setC(d.choice ?? EMPTY); }).catch((e) => toast.error(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <Skeleton className="h-96" />;
  const type = data.options.docTypes.find((t) => t.key === c.docType);
  const set = <K extends keyof Choice>(k: K, v: Choice[K]) => setC((x) => ({ ...x, [k]: v }));
  const field = (k: string, v: string) => setC((x) => ({ ...x, fields: { ...x.fields, [k]: v } }));
  const read = data.status === 'FILED' || !data.canConfirm;
  const step = c.lotCode && c.stepCode ? data.options.steps.find((s) => s.code === c.stepCode) : null;
  const folder = data.options.folders.find((f) => f.id === c.folderId)?.path;

  async function confirm() {
    setBusy(true);
    try {
      await api(`/api/intake/item/${id}/confirm`, { method: 'POST', body: { ...c, lotCode: c.lotCode || null, stepCode: c.lotCode ? c.stepCode || null : null } });
      toast.success('Đã lưu tài liệu và nạp dữ liệu');
      onChanged();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function assign() {
    setBusy(true);
    try {
      await api(`/api/intake/item/${id}/project`, { method: 'POST', body: { projectCode: target } });
      toast.success('Đã chuyển tài liệu vào dự án; app sẽ đọc lại trong dự án đó');
      load();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function unfile() {
    if (!(await ask('Số liệu tài liệu đã ghi vào sổ được gỡ ra, bước đã đóng mở lại; tài liệu về Chờ xác nhận để sửa hoặc xoá.', { title: 'Huỷ nạp tài liệu này?', confirmLabel: 'Huỷ nạp' }))) return;
    try {
      await api(`/api/intake/item/${id}/unfile`, { method: 'POST' });
      toast.success('Đã huỷ nạp; tài liệu về Chờ xác nhận');
      await load();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function discard() {
    if (!(await ask(data?.file?.name ?? 'Tài liệu này', { title: 'Xoá tài liệu khỏi Hộp nạp?', danger: true }))) return;
    try {
      await api(`/api/intake/item/${id}`, { method: 'DELETE' });
      toast.success('Đã xoá khỏi Hộp nạp');
      onChanged();
      if (next ?? prev) onGo((next ?? prev)!);
      else onClose();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function retry() {
    try {
      await api(`/api/intake/item/${id}/retry`, { method: 'POST' });
      toast.success('Đã đưa vào hàng đọc lại');
      load();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-navy" title={data.file?.name}>{data.file?.name ?? 'Tài liệu'}</h2>
          {(data.summary || data.hint) && <p className="line-clamp-2 text-sm text-muted">{data.summary || data.hint}</p>}
        </div>
        <Badge tone={INTAKE_STATUS[data.status].tone} title={INTAKE_STATUS[data.status].hint}>{INTAKE_STATUS[data.status].label}</Badge>
        <Button size="sm" variant="ghost" aria-label="Tài liệu trước" disabled={!prev} onClick={() => prev && onGo(prev)}><ChevronLeft /></Button>
        <Button size="sm" variant="ghost" aria-label="Tài liệu sau" disabled={!next} onClick={() => next && onGo(next)}><ChevronRight /></Button>
        <Button size="sm" variant="ghost" aria-label="Đóng" onClick={onClose}><X /></Button>
      </div>
      {/* The paper and the form share the screen; only the form scrolls, so there is one scrollbar beside the paper's own. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card className="overflow-hidden">
          {data.file && <DocViewer fileId={data.file.id} name={data.file.name} mime={data.file.mime} className="h-[calc(100vh-11rem)] min-h-96" />}
        </Card>
        <div className="flex flex-col gap-4 xl:max-h-[calc(100vh-11rem)] xl:overflow-y-auto xl:pr-1">
          {(data.reasons.length > 0 || data.error) && (
            <Card className="flex flex-col gap-1 border-warning p-3 text-sm">
              {[...(data.error ? [data.error] : []), ...data.reasons].map((r) => <p key={r} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />{r}</p>)}
            </Card>
          )}
          {!data.projectCode ? (
            <Card className="flex flex-col gap-3 p-4">
              <Field label="Dự án của tài liệu" htmlFor="project">
                <Select id="project" value={target} options={data.options.projects} onChange={setTarget} placeholder="Chọn dự án…" />
              </Field>
              {data.canAssign && <div><Button variant="primary" disabled={busy || !target} onClick={assign}><Check />Chuyển vào dự án</Button></div>}
            </Card>
          ) : (
            <>
          <Card className="flex flex-col gap-3 p-4">
            <Field label="Loại tài liệu" htmlFor="type">
              <div className="flex items-center gap-2">
                <div className="flex-1"><Select id="type" value={c.docType || undefined} options={data.options.docTypes.map((t) => ({ value: t.key, label: t.label }))} onChange={(v) => setC((x) => ({ ...x, docType: v, stepCode: null }))} /></div>
                <Doubt value={data.typeConfidence} />
              </div>
            </Field>
            <Field label="Thư mục lưu" htmlFor="folder">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <SearchSelect id="folder" value={c.folderId || null} label={data.options.folders.find((f) => f.id === c.folderId)?.path}
                    load={async (q) => data.options.folders.filter((f) => f.path.toLowerCase().includes(q.toLowerCase())).slice(0, 50).map((f) => ({ value: f.id, label: f.path }))}
                    onChange={(v) => set('folderId', v ?? '')} />
                </div>
                <Doubt value={data.folderConfidence} />
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Gói thầu" htmlFor="lot">
                <Select id="lot" value={c.lotCode ?? '-'} options={[{ value: '-', label: 'Không thuộc gói' }, ...data.options.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))]} onChange={(v) => setC((x) => ({ ...x, lotCode: v === '-' ? null : v }))} />
              </Field>
              {c.lotCode && type && type.steps.length > 0 && (
                <Field label="Bước của gói" htmlFor="step">
                  <Select id="step" value={c.stepCode ?? '-'} options={[{ value: '-', label: 'Không đóng bước' }, ...data.options.steps.filter((s) => type.steps.includes(s.code)).map((s) => ({ value: s.code, label: `${s.code} ${s.name}` }))]} onChange={(v) => set('stepCode', v === '-' ? null : v)} />
                </Field>
              )}
            </div>
            <Field label="Trích yếu" htmlFor="title"><Input id="title" value={c.title} onChange={(e) => set('title', e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Số văn bản" htmlFor="number"><Input id="number" value={c.number} onChange={(e) => set('number', e.target.value)} /></Field>
              <Field label="Ngày văn bản" htmlFor="issuedOn"><DatePicker id="issuedOn" value={c.issuedOn ?? ''} onChange={(v) => set('issuedOn', v || null)} clearable /></Field>
            </div>
            <Field label="Đơn vị ban hành, ký" htmlFor="issuer"><Input id="issuer" value={c.issuer} onChange={(e) => set('issuer', e.target.value)} /></Field>
            {type?.fields.map((k) => (
              <Field key={k} label={data.options.fields[k] ?? k} htmlFor={`f-${k}`}>
                <div className="flex items-center gap-2">
                  {DATES.has(k) && (!c.fields[k] || /^\d{4}-\d{2}-\d{2}$/.test(c.fields[k]!))
                    ? <div className="flex-1"><DatePicker id={`f-${k}`} value={c.fields[k] ?? ''} onChange={(v) => field(k, v)} clearable /></div>
                    : <Input id={`f-${k}`} className={data.confidence[k] !== undefined && data.confidence[k]! < SURE ? 'border-warning' : undefined} value={c.fields[k] ?? ''} onChange={(e) => field(k, e.target.value)} />}
                  <Doubt value={data.confidence[k]} />
                </div>
                {MONEY.has(k) && c.fields[k] && /^\d+$/.test(c.fields[k]!) && <span className="text-xs text-muted">{formatMoney(Number(c.fields[k]))} đồng</span>}
              </Field>
            ))}
            {data.signed === false && <p className="flex items-center gap-2 text-sm text-warning"><AlertTriangle className="size-4" />Chưa thấy chữ ký, dấu trên tài liệu.</p>}
          </Card>
          {data.contract && (
            <Card className="flex flex-col gap-1 p-4 text-sm">
              <h2 className="font-semibold">Sổ hợp đồng đang ghi</h2>
              <p>{data.contract.number} · {data.contract.name}</p>
              <p className="text-muted">{data.contract.contractor}</p>
              <p>Giá trị {formatMoney(Number(data.contract.value))}{data.contract.appendixValue && ` · phụ lục ${formatMoney(Number(data.contract.appendixValue))}`}{data.contract.settledValue && ` · quyết toán ${formatMoney(Number(data.contract.settledValue))}`} · đã trả {formatMoney(Number(data.contract.paid))}</p>
            </Card>
          )}
          {!read && c.docType && (step || folder || data.contract) && (
            <Card className="flex flex-col gap-1 p-4 text-sm">
              <h2 className="font-semibold">Sau khi xác nhận</h2>
              {step && <p>Đóng bước {c.lotCode} · {step.code} {step.name}</p>}
              {data.contract && <p>Ghi vào sổ hợp đồng {data.contract.number}</p>}
              {folder && <p className="text-muted">Lưu vào {folder}</p>}
            </Card>
          )}
          <div className="flex flex-wrap gap-2">
            {!read && type && !type.allowed && <p className="flex w-full items-center gap-2 text-sm text-warning"><Lock className="size-4 shrink-0" />Loại này do {type.owner} xác nhận; bạn chưa có quyền này.</p>}
            {!read && <Button variant="primary" disabled={busy || !c.docType || !c.folderId || (!!type && !type.allowed)} onClick={confirm}><Check />{data.status === 'UNCLASSIFIED' ? 'Gán và lưu' : 'Xác nhận và nạp'}</Button>}
            {!read && c.docType && <Button onClick={() => setC((x) => ({ ...x, docType: '', stepCode: null, fields: {} }))}>Không phải loại này</Button>}
            {data.status !== 'FILED' && <Button onClick={retry}><RefreshCw />Đọc lại</Button>}
            {data.canUnfile && <Button onClick={unfile}><Undo2 />Huỷ nạp</Button>}
            {data.canDiscard && <Button variant="danger" className="ml-auto" onClick={discard}><Trash2 />Xoá</Button>}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
