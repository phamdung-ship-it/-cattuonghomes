'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { Badge, Button, DataTable, DatePicker, downloadXlsx, Field, PageHeader, RowAction, Tabs, useData, useList, type Column } from '@home/ui';
import { Download, ExternalLink } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LEVEL, pct } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

interface Scope { code: string; name: string; packages: number; withoutPrice: number; packagePrice: string; tmdt: string | null; pct: number | null; level: 'RED' | 'YELLOW' | null; note: string }
interface Alert { id: string; code: string; ruleCode: string; rule: string; level: 'RED' | 'YELLOW' | 'INFO'; content: string; objectLabel: string; compareValue: string; dueOn: string | null; status: string; link: string | null }
interface Block { id: string; at: string; seat: string; rule: string; kind: string; ref: string; summary: string }
interface Run { notRunnable: { rule: string; reason: string }[]; finishedAt: string | null }
const STATUS: Record<string, string> = { NEW: 'Mới', ACKNOWLEDGED: 'Đã nhận', WORKING: 'Đang xử lý', RESOLVED: 'Đã xử lý', DISMISSED: 'Bỏ qua', AUTO_CLOSED: 'Tự đóng' };
const LEVEL_TONE = { RED: 'danger', YELLOW: 'warning', INFO: 'info' } as const;
type Tab = 'mo' | 'dong' | 'chan';

/** SCR-T3-09 «Cảnh báo chi phí»; menu MN-57 «Kiểm soát vượt giá trị hợp đồng» opens its blocked-attempt tab. */
export function CostAlertsScreen() {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = params.get('tab') === 'chan' ? 'chan' : params.get('tab') === 'dong' ? 'dong' : 'mo';
  const go = (v: Tab) => { const next = new URLSearchParams(params); next.set('tab', v); router.replace(`${pathname}?${next}`, { scroll: false }); };
  const { data: scopes } = useData<Scope[]>(project.code ? `/api/cost/scopes?project=${project.code}` : null);
  const { data: runs } = useData<{ items: Run[] }>('/api/alert-runs?size=1');
  const notRunnable = (runs?.items[0]?.notRunnable ?? []).filter((r) => /^BR-3/.test(r.rule));
  const alerts = useList<Alert>(project.code ? `/api/projects/${project.code}/alerts` : '/api/projects/_/alerts', { id: 'raisedAt', dir: 'desc' }, { module: 'T3', state: tab === 'dong' ? 'closed' : 'open' });
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const blocks = useList<Block, { items: Block[]; total: number; kinds: string[]; rules: string[] }>('/api/cost/blocks', { id: 'at', dir: 'desc' }, { project: project.code ?? undefined, from: from || undefined, to: to || undefined });
  const scopeColumns: Column<Scope>[] = [
    { id: 'code', header: 'Phạm vi', cell: (s) => <b className="text-navy">{s.code} · {s.name}</b> },
    { id: 'packages', header: 'Số gói', kind: 'number', value: (s) => s.packages },
    { id: 'without', header: 'Gói thiếu giá', kind: 'number', value: (s) => s.withoutPrice },
    { id: 'price', header: 'Σ giá gói kiểm soát', kind: 'money', value: (s) => Number(s.packagePrice) },
    { id: 'tmdt', header: 'TMĐT kiểm soát', kind: 'money', value: (s) => (s.tmdt === null ? null : Number(s.tmdt)) },
    { id: 'pct', header: '% TMĐT', kind: 'number', value: (s) => pct(s.pct) },
    { id: 'level', header: 'Mức cảnh báo', kind: 'status', cell: (s) => (s.level ? <Badge tone={LEVEL[s.level].tone}>{LEVEL[s.level].label}</Badge> : <Badge tone="success">Trong ngưỡng</Badge>) },
    { id: 'note', header: 'Ghi chú', value: (s) => s.note, optional: true },
  ];
  const alertColumns: Column<Alert>[] = [
    { id: 'level', header: 'Mức', kind: 'status', cell: (a) => <Badge tone={LEVEL_TONE[a.level]}>{a.level === 'RED' ? 'Đỏ' : a.level === 'YELLOW' ? 'Vàng' : 'Thông tin'}</Badge> },
    { id: 'rule', header: 'Quy tắc', value: (a) => `${a.ruleCode} · ${a.rule}` },
    { id: 'object', header: 'Đối tượng', value: (a) => a.content },
    { id: 'compare', header: 'Giá trị so sánh', value: (a) => a.compareValue, optional: true },
    { id: 'dueOn', header: 'Hạn', kind: 'date', value: (a) => vnDate(a.dueOn) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone="neutral">{STATUS[a.status] ?? a.status}</Badge> },
    { id: 'actions', header: '', kind: 'actions', cell: (a) => <RowAction label="Xử lý" icon={<ExternalLink />} onClick={() => router.push(`/canh-bao-du-an?project=${project.code}&id=${a.id}`)} /> },
  ];
  const blockColumns: Column<Block>[] = [
    { id: 'at', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (b) => new Date(b.at) },
    { id: 'seat', header: 'Người thao tác (vị trí)', value: (b) => b.seat },
    { id: 'rule', header: 'Quy tắc', kind: 'code', value: (b) => b.rule },
    { id: 'kind', header: 'Loại hồ sơ', value: (b) => b.kind },
    { id: 'ref', header: 'Mã bản ghi', kind: 'code', value: (b) => b.ref },
    { id: 'summary', header: 'Số liệu vi phạm tóm tắt', value: (b) => b.summary },
  ];
  return (
    <>
      <PageHeader title="Cảnh báo chi phí" />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={go} tabs={[{ value: 'mo', label: 'Cảnh báo đang mở' }, { value: 'dong', label: 'Đã đóng' }, { value: 'chan', label: 'Lịch sử chặn', count: blocks.data?.total }]} />
      {tab !== 'chan' && (
        <>
          {notRunnable.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{notRunnable.map((r) => <Badge key={r.rule} tone="warning" title={r.reason}>{r.rule} chưa chạy được</Badge>)}</div>}
          {/* short list: one row per cost group; read only: package prices against TMĐT */}
          <div className="mb-5"><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={scopeColumns} rows={scopes} loading={!scopes} rowKey={(s) => s.code} emptyText="Chưa có gói thầu hay TMĐT kiểm soát" /></div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={alertColumns} rows={alerts.rows} rowKey={(a) => a.id} loading={alerts.loading} onRowClick={(a) => router.push(`/canh-bao-du-an?project=${project.code}&id=${a.id}`)}
            search={{ ...alerts.search, placeholder: 'Tìm mã, nội dung cảnh báo…' }} paging={alerts.paging} emptyText={tab === 'mo' ? 'Không có cảnh báo chi phí đang mở' : 'Chưa có cảnh báo đã đóng'} />
        </>
      )}
      {tab === 'chan' && (
        <>
          <div className="mb-3 grid max-w-md grid-cols-2 gap-3">
            <Field label="Từ ngày" htmlFor="bfrom"><DatePicker id="bfrom" value={from} onChange={setFrom} /></Field>
            <Field label="Đến ngày" htmlFor="bto"><DatePicker id="bto" value={to} onChange={setTo} /></Field>
          </div>
          {/* read only: the history of refusals is never edited */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={blockColumns} rows={blocks.rows} rowKey={(b) => b.id} loading={blocks.loading} search={{ ...blocks.search, placeholder: 'Tìm quy tắc, mã bản ghi, nội dung…' }}
            filters={[
              { id: 'kind', label: 'Loại hồ sơ', options: (blocks.data?.kinds ?? []).map((x) => ({ value: x, label: x })), ...blocks.filter('kind') },
              { id: 'rule', label: 'Quy tắc', options: (blocks.data?.rules ?? []).map((x) => ({ value: x, label: x })), ...blocks.filter('rule') },
            ]}
            actions={<Button size="sm" disabled={!blocks.rows?.length} onClick={async () => downloadXlsx('lich-su-chan', ['Thời điểm', 'Người thao tác (vị trí)', 'Quy tắc', 'Loại hồ sơ', 'Mã bản ghi', 'Số liệu vi phạm tóm tắt'], (await blocks.all()).map((b) => [new Date(b.at).toLocaleString('vi-VN'), b.seat, b.rule, b.kind, b.ref, b.summary]))}><Download />Xuất Excel</Button>}
            sort={blocks.sort} onSortChange={blocks.onSortChange} paging={blocks.paging} emptyText="Chưa có lần nào bị chặn" />
        </>
      )}
    </>
  );
}
