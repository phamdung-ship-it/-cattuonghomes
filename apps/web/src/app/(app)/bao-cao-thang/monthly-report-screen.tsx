'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, confirm, DataTable, Delta, Field, formatMoney, PageHeader, Select, Skeleton, StatCard, Textarea, toast, useData, type Column } from '@home/ui';
import { Banknote, ClipboardCheck, Gauge, Loader2, Save, Send, ShieldAlert, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Milestone { name: string; planned: string | null; forecast: string | null; reached: string | null }
interface Figures {
  month: string; from: string; to: string;
  progress: { planned: number; actual: number; late: number; missing: number };
  milestones: Milestone[];
  quality: { requested: number; passed: number; failed: number; ncrOpened: number; ncrClosed: number; ncrOpen: number };
  money: { claims: number; approved: string; paid: string };
  risks: { title: string; level: 'HIGH' | 'MEDIUM' | 'LOW'; measure: string }[];
  photos: { id: string; name: string }[];
  /** Absent from reports published before the records section existed. */
  records?: Records;
}
interface RecordGroup { code: string; name: string; received: number; empty: number }
interface Records { received: number; filed: number; auto: number; waiting: number; registers: { legal: number; contracts: number; letters: number; drawings: number }; groups: RecordGroup[] }
interface Monthly { status: 'DRAFT' | 'PUBLISHED'; assessment: string; saved: boolean; publishedAt: string | null; publishedBy: string | null; figures: Figures; before: Figures }

const LEVEL = { HIGH: { label: 'Cao', tone: 'danger' }, MEDIUM: { label: 'Trung bình', tone: 'warning' }, LOW: { label: 'Thấp', tone: 'neutral' } } as const;
const GROUPS: Column<RecordGroup>[] = [
  { id: 'g', header: 'Nhóm hồ sơ', value: (g) => `${g.code} ${g.name}` },
  { id: 'r', header: 'Tài liệu lưu trong tháng', kind: 'number', value: (g) => g.received.toLocaleString('vi-VN') },
  { id: 'e', header: 'Thư mục chưa có hồ sơ', kind: 'number', cell: (g) => (g.empty ? <Badge tone="warning">{g.empty}</Badge> : <Badge tone="success">Đủ</Badge>) },
];
const MILESTONES: Column<Milestone>[] = [
  { id: 'name', header: 'Mốc', value: (m) => m.name },
  { id: 'planned', header: 'Kế hoạch', kind: 'date', value: (m) => vnDate(m.planned) },
  { id: 'forecast', header: 'Dự báo', kind: 'date', value: (m) => vnDate(m.forecast) },
  { id: 'state', header: 'Trạng thái', kind: 'status', cell: (m) => (m.reached ? <Badge tone="success">Đạt {vnDate(m.reached)}</Badge> : m.forecast && m.planned && m.forecast > m.planned ? <Badge tone="danger">Có nguy cơ trễ</Badge> : <Badge tone="info">Đúng kế hoạch</Badge>) },
];

function months(today: string): { value: string; label: string }[] {
  const out = [];
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  for (let i = 0; i < 18; i++) {
    const m = d.toISOString().slice(0, 7);
    out.push({ value: m, label: `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}` });
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

/** NK-05: the month in figures with the assessment PMO-01 writes, published to the Giám đốc Khối. */
export function MonthlyReportScreen({ canPublish, canWrite }: { canPublish: boolean; canWrite: boolean }) {
  const project = useProject();
  const options = useMemo(() => months(new Date().toISOString().slice(0, 10)), []);
  const [month, setMonth] = useState(options[0]!.value);
  useEffect(() => { const m = new URLSearchParams(window.location.search).get('month'); if (m) setMonth(m); }, []);
  const { data, reload } = useData<Monthly>(project.code ? `/api/reports/monthly/${project.code}/${month}` : null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(data?.assessment ?? ''), [data]);
  const published = data?.status === 'PUBLISHED';
  const base = `/api/reports/monthly/${project.code}/${month}`;

  async function act(method: 'PUT' | 'POST', path: string, ok: string, ask?: string) {
    if (ask && !(await confirm(ask))) return;
    setBusy(true);
    try {
      await api(`${base}${path}`, { method, body: { assessment: text } });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const f = data?.figures, b = data?.before;
  const vs = (now: number, before: number, upIsGood = true) => ({ now, before, upIsGood, vs: 'so với tháng trước' });
  const compare = f && b ? [
    { label: 'Tiến độ thực tế (%)', now: f.progress.actual, before: b.progress.actual, money: false, up: true, points: true },
    { label: 'Tiến độ kế hoạch (%)', now: f.progress.planned, before: b.progress.planned, money: false, up: true, points: true },
    { label: 'Việc chậm', now: f.progress.late, before: b.progress.late, money: false, up: false },
    { label: 'Yêu cầu nghiệm thu', now: f.quality.requested, before: b.quality.requested, money: false, up: true },
    { label: 'Nghiệm thu đạt', now: f.quality.passed, before: b.quality.passed, money: false, up: true },
    { label: 'Nghiệm thu không đạt', now: f.quality.failed, before: b.quality.failed, money: false, up: false },
    { label: 'Phiếu không phù hợp mới', now: f.quality.ncrOpened, before: b.quality.ncrOpened, money: false, up: false },
    { label: 'Phiếu không phù hợp đã đóng', now: f.quality.ncrClosed, before: b.quality.ncrClosed, money: false, up: true },
    { label: 'Thanh toán đã duyệt', now: Number(f.money.approved), before: Number(b.money.approved), money: true, up: true },
    { label: 'Đã chi', now: Number(f.money.paid), before: Number(b.money.paid), money: true, up: true },
  ] : [];
  const monthLabel = (x: Figures) => `T${Number(x.month.slice(5))}/${x.month.slice(0, 4)}`;
  return (
    <>
      <PageHeader
        title="Báo cáo tháng"
        description={project.current ? `${project.current.displayName ?? project.current.name}${published ? ` · Đã phát hành${data?.publishedBy ? ` bởi ${data.publishedBy}` : ''}` : ''}` : undefined}
        actions={<div className="w-48"><Select value={month} options={options} onChange={setMonth} /></div>}
      />
      <ScreenTabs />
      {!data || !f ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Tiến độ thực tế" value={`${f.progress.actual.toLocaleString('vi-VN')}%`} hint={`Kế hoạch ${f.progress.planned.toLocaleString('vi-VN')}% · ${f.progress.late} việc chậm`} change={b && { ...vs(f.progress.actual, b.progress.actual), points: true }} icon={Gauge} tone={f.progress.actual + 5 < f.progress.planned ? 'danger' : 'success'} />
            <StatCard label="Nghiệm thu" value={`${f.quality.passed}/${f.quality.passed + f.quality.failed}`} hint={`${f.quality.ncrOpen} phiếu không phù hợp đang mở`} change={b && vs(f.quality.passed, b.quality.passed)} icon={ClipboardCheck} tone={f.quality.ncrOpen ? 'warning' : 'info'} />
            <StatCard label="Thanh toán đã duyệt" value={formatMoney(f.money.approved)} hint={`${f.money.claims} đợt · đã chi ${formatMoney(f.money.paid)}`} change={b && vs(Number(f.money.approved), Number(b.money.approved))} icon={Banknote} tone="violet" />
            <StatCard label="Rủi ro đang mở" value={String(f.risks.length)} hint={`${f.risks.filter((r) => r.level === 'HIGH').length} rủi ro cao`} icon={ShieldAlert} tone={f.risks.some((r) => r.level === 'HIGH') ? 'danger' : 'neutral'} />
          </div>
          {b && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader title="Tiến độ" description="Thực tế so với kế hoạch, %, chốt cuối mỗi tháng" />
                <CardContent>
                  <BarsChart data={[b, f].map((x) => ({ m: monthLabel(x), planned: x.progress.planned, actual: x.progress.actual }))} x="m" series={[{ key: 'planned', label: 'Kế hoạch' }, { key: 'actual', label: 'Thực tế' }]} format={(v) => `${v.toLocaleString('vi-VN')}%`} axisFormat={(v) => `${v}%`} height={220} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader title="Chất lượng" description={`${monthLabel(f)} so với ${monthLabel(b)}`} />
                <CardContent>
                  <BarsChart data={compare.slice(3, 8).map((r) => ({ k: r.label, before: r.before, now: r.now }))} x="k" horizontal series={[{ key: 'before', label: monthLabel(b) }, { key: 'now', label: monthLabel(f) }]} height={240} />
                </CardContent>
              </Card>
              <Card className="xl:col-span-2">
                <CardHeader title="So với tháng trước" />
                <CardContent>
                  {/* short list: one month's figures against the plan. */}
                  <DataTable columns={[
                    { id: 'l', header: 'Chỉ tiêu', value: (r) => r.label },
                    { id: 'n', header: monthLabel(f), kind: 'number', value: (r) => (r.money ? formatMoney(r.now) : r.now.toLocaleString('vi-VN')) },
                    { id: 'b', header: monthLabel(b), kind: 'number', value: (r) => (r.money ? formatMoney(r.before) : r.before.toLocaleString('vi-VN')) },
                    { id: 'c', header: 'Thay đổi', cell: (r) => <Delta now={r.now} before={r.before} upIsGood={r.up} points={'points' in r && r.points} /> },
                  ]} rows={compare} rowKey={(r) => r.label} />
                </CardContent>
              </Card>
            </div>
          )}
          <Card>
            <CardHeader title="Nhận định" />
            <CardContent>
              <Field label="" htmlFor="assessment"><Textarea id="assessment" rows={8} value={text} disabled={published || !canWrite} onChange={(e) => setText(e.target.value)} /></Field>
              {canWrite && (
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  {published
                    ? canPublish && <Button disabled={busy} onClick={() => act('POST', '/reopen', 'Đã mở lại báo cáo', 'Mở lại báo cáo đã phát hành để sửa?')}><Undo2 />Mở lại để sửa</Button>
                    : (
                      <>
                        <Button disabled={busy} onClick={() => act('PUT', '', 'Đã lưu nhận định')}><Save />Lưu</Button>
                        {canPublish && <Button variant="primary" disabled={busy || !text.trim()} onClick={() => act('POST', '/publish', 'Đã phát hành, Giám đốc Khối đã nhận thông báo', 'Phát hành báo cáo tháng? Số liệu sẽ được chốt.')}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Phát hành</Button>}
                      </>
                    )}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Mốc trong tháng" />
            <CardContent><DataTable columns={MILESTONES} rows={f.milestones} rowKey={(m) => m.name} emptyText="Không có mốc trong tháng" /></CardContent>
          </Card>
          {f.records && (
            <Card>
              <CardHeader
                title="Hồ sơ dự án"
                description={`Nhận ${f.records.received} tài liệu · đã lưu ${f.records.filed}, AI tự lưu ${f.records.auto} · còn ${f.records.waiting} chờ xác nhận · vào sổ: ${f.records.registers.legal} văn bản pháp lý, ${f.records.registers.contracts} hợp đồng, ${f.records.registers.letters} công văn, ${f.records.registers.drawings} bản vẽ`}
                actions={<><Button size="sm" asChild><Link href="/hop-nap">Hộp nạp</Link></Button><Button size="sm" asChild><Link href="/ho-so">Cây hồ sơ</Link></Button></>}
              />
              <CardContent><DataTable columns={GROUPS} rows={f.records.groups} rowKey={(g) => g.code} /></CardContent>
            </Card>
          )}
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Rủi ro đang mở" />
              <CardContent>
                {!f.risks.length ? <p className="text-sm text-muted">Không có rủi ro đang mở.</p> : (
                  <ul className="flex flex-col gap-2 text-sm">{f.risks.map((r, i) => <li key={i} className="flex items-start gap-2"><Badge tone={LEVEL[r.level].tone}>{LEVEL[r.level].label}</Badge><span>{r.title}{r.measure ? <span className="text-muted"> · {r.measure}</span> : null}</span></li>)}</ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Ảnh hiện trường" />
              <CardContent>
                {!f.photos.length ? <p className="text-sm text-muted">Chưa có ảnh nhật ký trong tháng.</p> : (
                  <div className="grid grid-cols-3 gap-2">{f.photos.map((p) => <a key={p.id} href={`/api/files/${p.id}/download`} target="_blank" rel="noreferrer"><img src={`/api/files/${p.id}/download`} alt={p.name} className="aspect-square w-full rounded-md object-cover" /></a>)}</div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
