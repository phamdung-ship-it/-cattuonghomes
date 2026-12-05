'use client';

import { api, Badge, Button, Card, cn, confirm, DataTable, PageHeader, RowAction, Select, StatCard, toast, useData, type Column, type Tone } from '@home/ui';
import { AlertTriangle, CheckCheck, CheckCircle2, CircleHelp, FilePen, Inbox, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { InboxUpload } from '@/components/inbox-upload';
import { useProject } from '@/lib/schedule';
import { ItemPane } from './item-pane';
import { ScreenTabs } from '@/components/screen-tabs';

type Status = 'QUEUED' | 'READING' | 'WAITING' | 'FILED' | 'UNCLASSIFIED' | 'DUPLICATE' | 'DRAFT' | 'FAILED';
interface Item {
  id: string; projectCode: string | null; status: Status; name: string; savedAs: string; hint: string; typeLabel: string | null; confidence: number | null; title: string; number: string;
  reasons: string[]; error: string | null; createdAt: string; lotCode: string | null; stepCode: string | null; read: string[]; folder: string | null; auto: boolean;
}
interface Queue { configured: boolean; canConfirm: boolean; canUpload: boolean; projects: { code: string; name: string }[]; counts: Partial<Record<Status, number>>; received: number; autoFiled: number; inbox: string | null; accuracy: { docType: string; label: string; filed: number; auto: number; corrected: number }[]; items: Item[] }

// The hint shows on hover over the status, so the table explains itself without a legend on the page.
export const INTAKE_STATUS: Record<Status, { label: string; tone: Tone; hint: string }> = {
  QUEUED: { label: 'Đang chờ đọc', tone: 'neutral', hint: 'Đang xếp hàng chờ đọc' },
  READING: { label: 'Đang đọc', tone: 'info', hint: 'Đang đọc nội dung tài liệu' },
  WAITING: { label: 'Chờ xác nhận', tone: 'warning', hint: 'Đã đọc nhưng cần người phụ trách xem cột Lý do, sửa nếu sai rồi bấm Xác nhận và nạp' },
  FILED: { label: 'Đã lưu', tone: 'success', hint: 'Người phụ trách đã xác nhận: tệp đã lưu và số liệu đã ghi vào sổ' },
  UNCLASSIFIED: { label: 'Cần gán tay', tone: 'danger', hint: 'Không nhận ra loại tài liệu: chọn loại và thư mục, hoặc xoá' },
  DUPLICATE: { label: 'Trùng tệp', tone: 'neutral', hint: 'Tệp này đã có trong dự án; không ghi gì thêm' },
  DRAFT: { label: 'Bản nháp', tone: 'warning', hint: 'Chưa thấy chữ ký, dấu: lưu làm nháp, chưa đóng bước' },
  FAILED: { label: 'Lỗi đọc', tone: 'danger', hint: 'Không đọc được tệp: bấm Đọc lại hoặc xoá' },
};

// Each card is a filter: `only` for what is not a status, `status` for the rest.
const CARDS: { key: string; label: string; hint: string; icon: typeof Inbox; tone: Tone; only?: string; statuses?: Status[] }[] = [
  { key: 'today', label: 'Nhận hôm nay', hint: 'Mọi nguồn', icon: Inbox, tone: 'info', only: 'today' },
  { key: 'auto', label: 'Đã tự nạp', hint: 'Không cần người xử lý', icon: CheckCircle2, tone: 'success', only: 'auto' },
  { key: 'waiting', label: 'Chờ xác nhận', hint: 'Theo chủ dữ liệu', icon: FilePen, tone: 'warning', statuses: ['WAITING'] },
  { key: 'stuck', label: 'Chưa xử lý được', hint: 'Cần gán tay', icon: CircleHelp, tone: 'danger', statuses: ['UNCLASSIFIED', 'FAILED'] },
];

const pct = (v: number | null) => (v === null ? null : `${Math.round(v * 100)}%`);
const lastTwo = (path: string | null) => path?.split(' / ').slice(-2).join(' / ') ?? null;
const result = (i: Item) => (i.auto ? <Badge tone="success" title="Đọc chắc chắn, không có gì cần soát: app tự lưu và ghi số liệu, không cần người xác nhận">Đã tự nạp</Badge> : <Badge tone={INTAKE_STATUS[i.status].tone} title={INTAKE_STATUS[i.status].hint}>{INTAKE_STATUS[i.status].label}</Badge>);

const ALL = 'all';
const around = (items: Item[], id: string) => {
  const at = items.findIndex((i) => i.id === id);
  return { prev: at > 0 ? items[at - 1]!.id : undefined, next: at >= 0 ? items[at + 1]?.id : undefined };
};

const COLUMNS: Column<Item>[] = [
  { id: 'name', header: 'Tệp gốc', cell: (i) => <span className="flex min-w-0 flex-col"><span className="truncate">{i.name}</span>{i.savedAs !== i.name && <span className="max-w-[28rem] truncate text-xs text-muted" title={i.savedAs}>Lưu thành {i.savedAs}</span>}{i.hint && <span className="truncate text-xs text-muted">{i.hint}</span>}</span> },
  { id: 'type', header: 'Loại giấy tờ', value: (i) => i.typeLabel },
  { id: 'project', header: 'Dự án', kind: 'status', cell: (i) => (i.projectCode ? <Badge tone="info">{i.projectCode}</Badge> : <Badge tone="danger">Chưa rõ dự án</Badge>) },
  { id: 'lot', header: 'Gói · bước', kind: 'code', value: (i) => (i.lotCode ? `${i.lotCode}${i.stepCode ? ` · ${i.stepCode}` : ''}` : i.projectCode && i.typeLabel ? 'Chung' : null) },
  { id: 'read', header: 'Dữ liệu trích', value: (i) => [i.number, ...i.read].filter(Boolean).join(', ') || null },
  { id: 'confidence', header: 'Độ chắc chắn', kind: 'number', value: (i) => pct(i.confidence) },
  { id: 'folder', header: 'Lưu tại', value: (i) => lastTwo(i.folder) },
  { id: 'status', header: 'Kết quả', kind: 'status', cell: result },
  { id: 'reasons', header: 'Lý do', value: (i) => i.error ?? (i.reasons.join(' ') || null) },
  { id: 'createdAt', header: 'Nạp lúc', kind: 'datetime', value: (i) => i.createdAt },
];

/**
 * Spec 16: the one way papers come in. Every project's papers and those still looking for one; a row opens
 * the paper beside what was read from it, to confirm, correct or reassign.
 */
export function InboxScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const card = CARDS.find((c) => c.key === params.get('show'));
  const project = useProject();
  // The project picked at the top follows into the inbox; «Mọi dự án» is asked for explicitly.
  const all = params.get('scope') === ALL;
  const scope = all ? null : project.code;
  const ready = all || project.projects !== undefined;
  const item = params.get('item');
  const query = new URLSearchParams({ ...(card?.only && { only: card.only }), ...(card?.statuses && { status: card.statuses.join(',') }) });
  const { data, loading, reload } = useData<Queue>(ready ? `/api/intake/${scope ?? 'khoi'}?${query}` : null);
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const reading = data?.configured ? (data.counts.QUEUED ?? 0) + (data.counts.READING ?? 0) : 0;
  // Reading runs on the server a paper at a time; refresh until the queue is empty so results appear on their own.
  useEffect(() => {
    if (!reading) return;
    const t = setTimeout(reload, 4000);
    return () => clearTimeout(t);
  }, [data, reading, reload]);
  const count = (c: (typeof CARDS)[number]) => (c.only === 'today' ? data?.received : c.only === 'auto' ? data?.autoFiled : c.statuses!.reduce((n, s) => n + (data?.counts[s] ?? 0), 0));

  async function scan() {
    try {
      const { queued } = await api<{ queued: number }>(`/api/intake/${scope}/scan`, { method: 'POST' });
      toast.success(queued ? `Đã đưa ${queued} tệp vào hàng đọc` : 'Không còn tệp nào chưa đọc');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const act = (i: Item, path: string, method: string, ok: string) => api(`/api/intake/item/${i.id}${path}`, { method }).then(() => { toast.success(ok); reload(); }, (e: Error) => toast.error(e.message));
  // canUpload is pm.dossier, the right the API asks for both re-reading and discarding. Confirming needs the item pane's form.
  const columns: Column<Item>[] = [...COLUMNS, { id: 'act', header: '', kind: 'actions', cell: (i) => (data?.canUpload ? (
    <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
      {i.status === 'FAILED' && <RowAction label="Đọc lại" icon={<RefreshCw />} onClick={() => act(i, '/retry', 'POST', 'Đã đưa vào hàng đọc lại')} />}
      {i.status !== 'FILED' && i.status !== 'READING' && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(i.name, { title: 'Xoá tài liệu khỏi Hộp nạp?', danger: true })) await act(i, '', 'DELETE', 'Đã xoá khỏi Hộp nạp'); }} />}
    </span>
  ) : null) }];
  const rows = data?.items;
  // Papers waiting only because their kind needs a person can be filed together; any doubt keeps them for the item pane.
  const waiting = card?.key === 'waiting';
  const [picked, setPicked] = useState<Set<string>>(new Set());
  async function confirmPicked() {
    try {
      const r = await api<{ done: number; skipped: { id: string; reason: string }[] }>('/api/intake/confirm-many', { method: 'POST', body: { ids: [...picked] } });
      if (r.done) toast.success(`Đã xác nhận ${r.done} tài liệu`, r.skipped.length ? { description: `${r.skipped.length} tài liệu còn lý do cần xem từng cái` } : undefined);
      else toast.warning('Không tài liệu nào xác nhận được', { description: r.skipped[0]?.reason });
      setPicked(new Set());
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <>
      <PageHeader
        title="Hộp nạp tài liệu"
        actions={<div className="w-64"><Select value={scope ?? '-'} options={[{ value: '-', label: 'Mọi dự án' }, ...(data?.projects ?? []).map((p) => ({ value: p.code, label: p.name, hint: p.code }))]} onChange={(v) => { go(v === '-' ? { scope: ALL, item: null } : { scope: null, item: null, project: v }); }} /></div>}
      />
      <ScreenTabs />
      {data && !data.configured && <p className="mb-4 flex items-center gap-2 text-sm text-warning"><AlertTriangle className="size-4" />Tệp vẫn được lưu; hệ thống chưa tự phân loại, bạn có thể gán loại giấy tờ bằng tay.</p>}
      {!item && reading > 0 && <p className="mb-4 flex items-center gap-2 text-sm text-info"><Loader2 className="size-4 animate-spin" />Đang đọc {reading} tài liệu, kết quả tự hiện khi đọc xong.</p>}
      {!item && data?.canUpload && <div className="mb-5"><InboxUpload key={scope ?? 'khoi'} ownerType={data.inbox ? 'dossier' : 'intake'} ownerId={data.inbox ?? 'khoi'} archivePath={`/upload/intake/${data.inbox ? scope : 'khoi'}/archive`} onDone={reload} /></div>}
      {!item && (
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {CARDS.map((c) => <StatCard key={c.key} label={c.label} hint={c.hint} value={data ? String(count(c) ?? 0) : undefined} icon={c.icon} tone={c.tone} active={card?.key === c.key} onClick={() => { go({ show: card?.key === c.key ? null : c.key }); }} />)}
        </div>
      )}
      {item ? (
        <ItemPane key={item} id={item} onClose={() => go({ item: null })} onChanged={reload} onGo={(id) => go({ item: id })} {...around(data?.items ?? [], item)} />
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(i) => i.id}
          loading={loading && !data}
          paging="local"
          onRowClick={(i) => go({ item: i.id })}
          selection={waiting && data?.canUpload ? { selected: picked, onChange: setPicked } : undefined}
          actions={<>
            {waiting && data?.canUpload && <Button size="sm" onClick={() => setPicked(new Set((rows ?? []).filter((i) => !i.reasons.length && !i.error).map((i) => i.id)))}>Chọn tài liệu không có lý do</Button>}
            {waiting && picked.size > 0 && <Button size="sm" variant="primary" onClick={confirmPicked}><CheckCheck />Xác nhận {picked.size} tài liệu</Button>}
            {scope && <Button size="sm" onClick={scan}><RefreshCw />Phân loại lại các tệp chưa xử lý</Button>}
          </>}
          emptyText="Hộp nạp chưa có tài liệu nào"
        />
      )}
      {!item && !!data?.accuracy.length && (
        <Card className="mt-5 p-4">
          <h2 className="mb-3 text-sm font-semibold">Độ chính xác theo loại tài liệu</h2>
          <DataTable
            columns={[
              { id: 'label', header: 'Loại tài liệu', value: (a) => a.label },
              { id: 'filed', header: 'Đã lưu', kind: 'number', value: (a) => a.filed },
              { id: 'auto', header: 'Tự lưu', kind: 'number', value: (a) => a.auto },
              { id: 'corrected', header: 'Người sửa', kind: 'number', value: (a) => a.corrected },
              { id: 'right', header: 'Đúng không cần sửa', kind: 'number', value: (a) => `${Math.round(((a.filed - a.corrected) / a.filed) * 100)}%` },
            ]}
            // short list: one row per kind of paper, about twenty at most
            rows={data.accuracy}
            rowKey={(a) => a.docType}
          />
        </Card>
      )}
    </>
  );
}
