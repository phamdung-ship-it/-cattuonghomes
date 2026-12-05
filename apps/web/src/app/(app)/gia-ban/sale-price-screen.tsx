'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, cn, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, useData } from '@home/ui';
import { CheckCircle2, ChevronRight, Circle, CircleDashed, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FileLink } from '@/components/file-link';
import { useProject, vnDate } from '@/lib/schedule';

type Kind = 'PROPOSED' | 'SETTLED';
type State = 'done' | 'waiting' | 'later';
interface Line { item: string; amount: string }
interface Price { route: 'A' | 'B'; costs: Line[]; profitRate: number; saleArea: number; vatRate: number; note: string; cost: string; profit: string; perM2BeforeVat: number; perM2: number }
interface Paper { id: string; name: string; title: string; number: string; issuedOn: string | null }
interface Data {
  route: 'A' | 'B'; proposed: Price | null; settled: Price | null; suggest: Line[]; maxProfit: number;
  steps: { code: string; name: string; settled: boolean; state: State; papers: Paper[] }[];
  needs: { name: string; basis: string; ok: boolean }[];
  difference: { perM2: number; refundPer60m2: number } | null;
}

const ROUTE = { A: 'Chủ đầu tư quyết định sau thẩm tra (Nghị quyết 201/2025)', B: 'Sở Xây dựng thẩm định trước (Nghị định 100/2024)' };
const ICON: Record<State, React.ReactNode> = { done: <CheckCircle2 className="size-4 text-success" />, waiting: <Circle className="size-4 text-warning" />, later: <CircleDashed className="size-4 text-muted" /> };
const perM2 = (v: number) => `${formatMoney(v)}/m²`;

/** Social-housing price: the dossier asking for it, the price itself, and the price worked out again after the final account. */
export function SalePriceScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const path = project.code ? `/api/projects/${project.code}/sale-price` : null;
  const { data, reload } = useData<Data>(path);
  const [open, setOpen] = useState<Kind | null>(null);
  return (
    <>
      <PageHeader title="Giá bán nhà ở xã hội" description={data ? ROUTE[data.route] : undefined} />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <ol className="flex flex-wrap items-center gap-1.5">
            {data.steps.map((s, i) => (
              <li key={s.code} className="flex items-center gap-1.5">
                {i > 0 && <ChevronRight className="size-4 text-muted" />}
                <span className={cn('rounded-full border px-3 py-1 text-sm', s.state === 'done' && 'border-success/40 bg-success-soft text-success', s.state === 'waiting' && 'border-primary bg-primary text-primary-foreground', s.state === 'later' && 'border-border text-muted')}>{s.name}</span>
              </li>
            ))}
          </ol>
          <div className="grid gap-5 xl:grid-cols-2">
            {(['PROPOSED', 'SETTLED'] as const).map((k) => {
              const p = k === 'PROPOSED' ? data.proposed : data.settled;
              return (
                <Card key={k}>
                  <CardHeader title={k === 'PROPOSED' ? 'Giá bán xin phê duyệt' : 'Giá bán sau quyết toán'} actions={canEdit && <Button size="sm" variant={p ? 'secondary' : 'primary'} onClick={() => setOpen(k)}>{p ? <Pencil /> : <Plus />}{p ? 'Sửa' : 'Lập giá'}</Button>} />
                  <CardContent>
                    {!p ? <p className="text-sm text-muted">{k === 'PROPOSED' ? 'Chưa lập giá bán.' : 'Lập khi dự án đã kiểm toán, quyết toán.'}</p> : (
                      <div className="grid grid-cols-2 gap-3">
                        <StatCard label="Giá bán bình quân (gồm VAT)" value={perM2(p.perM2)} hint={`Chưa VAT ${perM2(p.perM2BeforeVat)}`} tone="info" />
                        <StatCard label="Tổng chi phí đầu tư" value={formatMoney(p.cost)} hint={`${p.costs.length} khoản`} tone="neutral" />
                        <StatCard label={`Lợi nhuận ${p.profitRate.toLocaleString('vi-VN')} %`} value={formatMoney(p.profit)} tone="success" />
                        <StatCard label="Diện tích sàn bán" value={`${p.saleArea.toLocaleString('vi-VN')} m²`} hint={`VAT ${p.vatRate.toLocaleString('vi-VN')} %`} tone="neutral" />
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {data.difference && (
            <Card>
              <CardHeader title="Chênh lệch sau quyết toán" />
              <CardContent className="text-sm">
                {data.difference.perM2 < 0
                  ? <p>Giá quyết toán thấp hơn {perM2(-data.difference.perM2)}: hoàn trả người mua, ví dụ căn 60 m² được hoàn {formatMoney(data.difference.refundPer60m2)}.</p>
                  : <p>Giá quyết toán cao hơn {perM2(data.difference.perM2)}: không thu thêm của người mua.</p>}
              </CardContent>
            </Card>
          )}
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Hồ sơ cần có" />
              <CardContent>
                <ul className="flex flex-col gap-2.5">
                  {data.needs.map((n) => (
                    <li key={n.name} className="flex gap-2 text-sm">
                      <span className="mt-0.5 shrink-0">{n.ok ? ICON.done : ICON.waiting}</span>
                      <span className="flex flex-col"><span className={n.ok ? undefined : 'text-foreground'}>{n.name}</span><span className="text-xs text-muted">{n.basis}</span></span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Tài liệu theo bước" />
              <CardContent>
                <ol className="flex flex-col divide-y divide-border">
                  {data.steps.map((s) => (
                    <li key={s.code} className="flex gap-2 py-2.5 first:pt-0 last:pb-0 text-sm">
                      <span className="mt-0.5 shrink-0">{ICON[s.state]}</span>
                      <span className="flex min-w-0 flex-col gap-1">
                        <b className={s.state === 'later' ? 'font-medium text-muted' : 'font-medium'}>{s.name}</b>
                        {s.papers.length ? s.papers.map((p) => (
                          <FileLink key={p.id} id={p.id} name={p.name} className="flex min-w-0 items-center gap-1"><FileText className="size-3.5 shrink-0" /><span className="truncate">{p.title || p.name}</span><span className="shrink-0 text-xs text-muted">{[p.number, p.issuedOn && vnDate(p.issuedOn)].filter(Boolean).join(' · ')}</span></FileLink>
                        )) : <span className="text-xs text-muted">{s.state === 'later' ? 'Chưa đến bước này' : 'Chưa có tài liệu'}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && path && data && <PriceForm path={path} kind={open} data={data} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function PriceForm({ path, kind, data, onDone }: { path: string; kind: Kind; data: Data; onDone: () => void }) {
  const from = (kind === 'PROPOSED' ? data.proposed : data.settled) ?? data.proposed;
  const [route, setRoute] = useState<'A' | 'B'>(data.route);
  const [costs, setCosts] = useState<Line[]>(from?.costs ?? data.suggest);
  const [profitRate, setProfit] = useState(String(from?.profitRate ?? data.maxProfit));
  const [saleArea, setArea] = useState(from ? String(from.saleArea) : '');
  const [vatRate, setVat] = useState(String(from?.vatRate ?? 5));
  const cost = costs.reduce((s, c) => s + Number(c.amount || 0), 0);
  const rate = Number(profitRate.replace(',', '.')) || 0;
  const area = Number(saleArea.replace(',', '.')) || 0;
  const vat = Number(vatRate.replace(',', '.')) || 0;
  const price = area ? Math.round((cost * (1 + rate / 100)) / area * (1 + vat / 100)) : 0;
  const set = (i: number, patch: Partial<Line>) => setCosts((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <RecordSheet
      title={kind === 'PROPOSED' ? 'Giá bán xin phê duyệt' : 'Giá bán sau quyết toán'}
      canSave={costs.length > 0 && costs.every((c) => c.item.trim() && c.amount) && area > 0 && rate <= data.maxProfit}
      onSave={() => api(`${path}/${kind}`, { method: 'PUT', body: { ...(kind === 'PROPOSED' && { route }), costs, profitRate: rate, saleArea: area, vatRate: vat } })}
      saved="Đã lưu giá bán"
      onDone={onDone}
    >
      {kind === 'PROPOSED' && <Field label="Cách duyệt giá" htmlFor="route"><Select id="route" value={route} options={[{ value: 'A', label: ROUTE.A }, { value: 'B', label: ROUTE.B }]} onChange={(v) => setRoute(v as 'A' | 'B')} /></Field>}
      <Field label="Chi phí đầu tư phần nhà ở xã hội" htmlFor="cost-0">
        <div className="flex flex-col gap-2">
          {costs.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_11rem_auto] gap-2">
              <Input id={`cost-${i}`} value={c.item} onChange={(e) => set(i, { item: e.target.value })} placeholder="Khoản mục" />
              <MoneyInput value={c.amount ? Number(c.amount) : null} onChange={(v) => set(i, { amount: v === null ? '' : String(Math.round(v)) })} />
              <Button size="sm" variant="ghost" aria-label="Bỏ khoản này" onClick={() => setCosts((cs) => cs.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setCosts((cs) => [...cs, { item: '', amount: '' }])}><Plus />Thêm khoản</Button>
        </div>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label={`Lợi nhuận (%, tối đa ${data.maxProfit})`} htmlFor="profit"><Input id="profit" inputMode="decimal" value={profitRate} onChange={(e) => setProfit(e.target.value)} /></Field>
        <Field label="Diện tích sàn bán (m²)" htmlFor="area"><Input id="area" inputMode="decimal" value={saleArea} onChange={(e) => setArea(e.target.value)} /></Field>
        <Field label="VAT (%)" htmlFor="vat"><Input id="vat" inputMode="decimal" value={vatRate} onChange={(e) => setVat(e.target.value)} /></Field>
      </div>
      <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
        <span>Tổng chi phí {formatMoney(cost)}</span>
        <Badge tone={price ? 'info' : 'neutral'}>{price ? perM2(price) : 'Chưa đủ số liệu'}</Badge>
      </div>
    </RecordSheet>
  );
}
