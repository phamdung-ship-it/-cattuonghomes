'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, confirm, DataTable, Delta, Field, formatMoney, PageHeader, Skeleton, StatCard, Textarea, toast, useData, type Tone } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { AlertTriangle, Bot, Building2, ChevronLeft, ChevronRight, HandCoins, Save, Scale, Send, ShoppingBag, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

type Light = 'green' | 'yellow' | 'red' | null;
interface Tile { key: string; label: string; light: Light; note: string }
interface Figure { label: string; now: number | null; before: number | null; plan: number | null; unit: string }
interface Item { title: string; who: string; due: string | null; link: string | null }
interface Figures {
  week: string; end: string; tiles: Tile[]; numbers: Figure[]; late: Item[]; lateCount: number;
  lastDecisions: { content: string; decision: boolean; who: string; due: string | null; done: boolean }[];
  calendar: { on: string; kind: string; title: string }[];
}
interface Report { week: string; figures: Figures; decisions: string; risks: string; sentAt: string | null; sentBy: string | null; canWrite: boolean; aiReady: boolean; prev: string; next: string | null }

const LIGHT: Record<Exclude<Light, null>, { label: string; tone: Tone }> = { green: { label: 'Xanh', tone: 'success' }, yellow: { label: 'Vàng', tone: 'warning' }, red: { label: 'Đỏ', tone: 'danger' } };
const ICON = { project: Building2, sales: ShoppingBag, cash: HandCoins, staff: Users, legal: Scale, risk: AlertTriangle } as Record<string, typeof Building2>;
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
// Figures where a rise is bad news, so the «Thay đổi» column colours them the other way.
const DOWN_IS_GOOD = new Set(['Đã chi tuần qua', 'Phải chi 4 tuần tới', 'Việc quá hạn', 'Hồ sơ chờ duyệt']);
const value = (n: number | null, unit: string) => (n === null ? '—' : unit === 'đ' ? formatMoney(n) : `${n.toLocaleString('vi-VN')}${unit ? ` ${unit}` : ''}`);

/** BC-W-01: the one-page Monday report; ADM-03 writes parts 3–4 (with AI) and sends it to BOD-01, which freezes it. */
export function ExecReportScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const week = params.get('week') ?? today();
  const { data: r, reload } = useData<Report>(`/api/ops/exec-reports/${week}`);
  const go = (w: string) => router.replace(`${pathname}?week=${w}`);
  if (!r) return <><PageHeader title="Báo cáo điều hành tuần" /><Skeleton className="h-96" /></>;
  return <Body key={`${r.week}:${r.sentAt ?? ''}`} r={r} onWeek={go} onSaved={reload} />;
}

function Body({ r, onWeek, onSaved }: { r: Report; onWeek: (w: string) => void; onSaved: () => void }) {
  const [decisions, setDecisions] = useState(r.decisions);
  const [risks, setRisks] = useState(r.risks);
  const f = r.figures;
  const changed = decisions !== r.decisions || risks !== r.risks;
  const progress = f.numbers.filter((n) => n.unit === '%').map((n) => ({ label: n.label.replace(/^Tiến độ /, ''), now: n.now ?? 0, plan: n.plan ?? 0 }));
  const cash = f.numbers.filter((n) => n.unit === 'đ').map((n) => ({ label: n.label, now: n.now ?? 0, before: n.before ?? 0 }));
  const fail = (e: Error) => toast.error(e.message);
  const draft = () => api<{ decisions: string; risks: string }>(`/api/ops/exec-reports/${r.week}/ai`, { method: 'POST' }).then((a) => { setDecisions(a.decisions); setRisks(a.risks); toast.success('AI đã soạn nháp'); }, fail);
  const save = () => api(`/api/ops/exec-reports/${r.week}`, { method: 'PATCH', body: { decisions, risks } }).then(() => { toast.success('Đã lưu'); onSaved(); }, fail);
  const send = async () => {
    if (!(await confirm('Gửi báo cáo cho Giám đốc Khối? Sau khi gửi, số liệu được chốt và không sửa được nữa.'))) return;
    await api(`/api/ops/exec-reports/${r.week}/send`, { method: 'POST' }).then(() => { toast.success('Đã gửi Giám đốc Khối'); onSaved(); }, fail);
  };
  const text = (label: string, id: string, v: string, set: (s: string) => void) => (r.canWrite
    ? <Field label={label} htmlFor={id}><Textarea id={id} rows={6} value={v} onChange={(e) => set(e.target.value)} /></Field>
    : <p className="whitespace-pre-line text-sm">{v || '—'}</p>);
  return (
    <>
      <PageHeader
        title="Báo cáo điều hành tuần"
        description={`Tuần ${vnDate(f.week)} – ${vnDate(f.end)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" aria-label="Tuần trước" onClick={() => onWeek(r.prev)}><ChevronLeft /></Button>
            <Button size="sm" aria-label="Tuần sau" disabled={!r.next} onClick={() => r.next && onWeek(r.next)}><ChevronRight /></Button>
            {r.sentAt ? <Badge tone="success">Đã gửi {vnDate(r.sentAt.slice(0, 10))} · {r.sentBy}</Badge> : <Badge tone="neutral">Nháp, chưa gửi Giám đốc</Badge>}
            {r.canWrite && <AiButton ready={r.aiReady} size="sm" onClick={draft}><Bot />AI soạn</AiButton>}
            {r.canWrite && <Button size="sm" disabled={!changed} onClick={save}><Save />Lưu</Button>}
            {r.canWrite && <Button size="sm" variant="primary" disabled={changed || !decisions.trim()} onClick={send}><Send />Gửi Giám đốc</Button>}
          </div>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {f.tiles.map((t) => <StatCard key={t.key} label={t.label} value={t.light ? LIGHT[t.light].label : undefined} hint={t.note || undefined} icon={ICON[t.key]} tone={t.light ? LIGHT[t.light].tone : 'neutral'} />)}
      </div>
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Tiền tuần này so với tuần trước" description={f.numbers.some((n) => n.unit === 'đ' && n.before !== null) ? undefined : 'Chưa có số tuần trước'} />
          <CardContent>
            <BarsChart data={cash} x="label" horizontal series={f.numbers.some((n) => n.unit === 'đ' && n.before !== null) ? [{ key: 'before', label: 'Tuần trước' }, { key: 'now', label: 'Tuần này' }] : [{ key: 'now', label: 'Tuần này' }]} format={(v) => formatMoney(v)} height={Math.max(180, cash.length * 48)} />
          </CardContent>
        </Card>
        {progress.length > 0 && (
          <Card>
            <CardHeader title="Tiến độ dự án" description="Thực tế so với kế hoạch, %" />
            <CardContent>
              <BarsChart data={progress} x="label" horizontal series={[{ key: 'plan', label: 'Kế hoạch' }, { key: 'now', label: 'Thực tế' }]} format={(v) => `${v.toLocaleString('vi-VN')}%`} axisFormat={(v) => `${v}%`} height={Math.max(160, progress.length * 48)} />
            </CardContent>
          </Card>
        )}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Số liệu chính" />
          <CardContent>
            {/* short list: about ten fixed figures plus one line per project */}
            <DataTable columns={[
              { id: 'l', header: 'Chỉ số', value: (n) => n.label },
              { id: 'n', header: 'Tuần này', kind: 'number', value: (n) => value(n.now, n.unit) },
              { id: 'p', header: 'Kế hoạch', kind: 'number', value: (n) => (n.plan === null ? null : value(n.plan, n.unit)) },
              { id: 'b', header: 'Tuần trước', kind: 'number', value: (n) => (n.before === null ? null : value(n.before, n.unit)) },
              { id: 'c', header: 'Thay đổi', cell: (n) => (n.now !== null && n.before !== null ? <Delta now={n.now} before={n.before} upIsGood={!DOWN_IS_GOOD.has(n.label)} /> : null) },
            ]} rows={f.numbers} rowKey={(n) => n.label} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Việc cần Giám đốc Khối quyết" />
          <CardContent>{text('Nội dung, phương án đề xuất, người trình', 'decisions', decisions, setDecisions)}</CardContent>
        </Card>
        <Card>
          <CardHeader title="Rủi ro, sự cố" />
          <CardContent>{text('Rủi ro mới hoặc đổi mức, sự cố tuần qua và xử lý', 'risks', risks, setRisks)}</CardContent>
        </Card>
        <Card>
          <CardHeader title={`Việc quá hạn (${f.lateCount})`} />
          <CardContent>
            {/* short list: the report keeps the thirty oldest */}
            <DataTable columns={[
              { id: 't', header: 'Việc', cell: (i) => (i.link ? <Link className="text-link hover:underline" href={i.link}>{i.title}</Link> : i.title) },
              { id: 'w', header: 'Người xử lý', value: (i) => i.who },
              { id: 'd', header: 'Hạn', kind: 'status', cell: (i) => (i.due ? <Badge tone="danger">{vnDate(i.due)}</Badge> : '—') },
            ]} rows={f.late} rowKey={(i) => `${i.title}:${i.due}`} emptyText="Không có việc quá hạn" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Quyết định, việc giao tuần trước" />
          <CardContent>
            {/* short list: one weekly meeting's conclusions */}
            <DataTable columns={[
              { id: 'c', header: 'Nội dung', value: (a) => a.content },
              { id: 'w', header: 'Người nhận', value: (a) => (a.decision ? 'Quyết định' : a.who) },
              { id: 'd', header: 'Hạn', kind: 'date', value: (a) => (a.due ? vnDate(a.due) : null) },
              { id: 's', header: 'Tình trạng', kind: 'status', cell: (a) => (a.decision ? '—' : a.done ? 'Xong' : a.due && a.due < today() ? <Badge tone="danger">Quá hạn</Badge> : 'Đang làm') },
            ]} rows={f.lastDecisions} rowKey={(a) => a.content} emptyText="Tuần trước chưa có biên bản họp điều hành" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Lịch tuần" />
          <CardContent>
            {/* short list: one week's dates */}
            <DataTable columns={[
              { id: 'o', header: 'Ngày', kind: 'date', value: (c) => vnDate(c.on) },
              { id: 'k', header: 'Loại', value: (c) => c.kind },
              { id: 't', header: 'Nội dung', value: (c) => c.title },
            ]} rows={f.calendar} rowKey={(c) => `${c.on}:${c.kind}:${c.title}`} emptyText="Không có mốc trong tuần" />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
