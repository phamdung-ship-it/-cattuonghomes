'use client';

import { api, Button, Card, CardContent, CardHeader, Checkbox, confirm, Field, formatMoney, Input, MoneyInput, PageHeader, Select, Skeleton, toast } from '@home/ui';
import { ArrowDown, ArrowUp, Plus, Save, Trash2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { labelOf } from '@/lib/catalog';
import { useStepOptions } from '@/lib/approvals';
import type { Rule } from '../rules-screen';

interface Step { seat: string; check: boolean }
interface StandIn { seat: string; standIn: string }
interface TierForm { maxAmount: number | null; maxPercent: string; eitherLimit: boolean; steps: Step[] }

const CHECK = 'CHECK:';
const GROUPS = new Set(['MANAGER', 'GROUP_CEO', 'GROUP_BOARD']);
const toStandIns = (r: Rule): StandIn[] => (r.standIns ?? []).map((l) => ({ seat: l.positionCode, standIn: l.standInCode }));
const toForm = (r: Rule): TierForm[] => r.tiers.map((t) => ({
  maxAmount: t.maxAmount === null ? null : Number(t.maxAmount),
  maxPercent: t.maxPercent === null ? '' : String(Number(t.maxPercent)),
  eitherLimit: t.eitherLimit,
  steps: t.steps.map((s) => ({ seat: s.replace(CHECK, ''), check: s.startsWith(CHECK) })),
}));

export function RuleScreen({ code, canEdit }: { code: string; canEdit: boolean }) {
  const router = useRouter();
  const options = useStepOptions();
  const [rule, setRule] = useState<Rule | null>(null);
  const [name, setName] = useState('');
  const [percentBase, setPercentBase] = useState('');
  const [active, setActive] = useState(true);
  const [tiers, setTiers] = useState<TierForm[]>([]);
  const [standIns, setStandIns] = useState<StandIn[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Rule>(`/api/approval-rules/${code}`).then((r) => {
      setRule(r); setName(r.name); setPercentBase(r.percentBase ?? ''); setActive(r.active); setTiers(toForm(r)); setStandIns(toStandIns(r));
    }).catch((e) => toast.error(e.message));
  }, [code]);

  const edit = (i: number, change: Partial<TierForm>) => setTiers((ts) => ts.map((t, j) => (j === i ? { ...t, ...change } : t)));
  const editStep = (i: number, k: number, change: Partial<Step>) => edit(i, { steps: tiers[i]!.steps.map((s, j) => (j === k ? { ...s, ...change } : s)) });

  async function save() {
    setSaving(true);
    try {
      const body = {
        name, percentBase: percentBase || null, active,
        standIns: standIns.filter((l) => l.seat && l.standIn),
        tiers: tiers.map((t) => ({
          maxAmount: t.maxAmount, maxPercent: t.maxPercent === '' ? null : Number(t.maxPercent.replace(',', '.')), eitherLimit: t.eitherLimit,
          steps: t.steps.filter((s) => s.seat).map((s) => (s.check ? CHECK : '') + s.seat),
        })),
      };
      const r = await api<Rule>(`/api/approval-rules/${code}`, { method: 'PATCH', body });
      setRule(r); setTiers(toForm(r)); setStandIns(toStandIns(r));
      toast.success('Đã lưu ma trận. Hồ sơ đã trình vẫn đi theo bậc cũ.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!(await confirm(`Xoá loại chứng từ ${code}?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await api(`/api/approval-rules/${code}`, { method: 'DELETE' });
      toast.success('Đã xoá');
      router.push('/ma-tran-duyet');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!rule) return <Skeleton className="h-64" />;
  const ro = !canEdit;
  return (
    <>
      <PageHeader
        title={rule.name}
        description={`Mã ${rule.code}`}
        actions={canEdit && (
          <>
            <Button variant="danger" onClick={remove}><Trash2 />Xoá</Button>
            <Button variant="primary" loading={saving} onClick={save}><Save />Lưu</Button>
          </>
        )}
      />
      <div className="grid gap-5 2xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-2">
              <Field label="Tên loại chứng từ" htmlFor="name"><Input id="name" value={name} disabled={ro} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Tỷ lệ % tính trên" htmlFor="percentBase"><Input id="percentBase" value={percentBase} disabled={ro} onChange={(e) => setPercentBase(e.target.value)} placeholder="VD: ngân sách hạng mục" /></Field>
              <Checkbox checked={active} disabled={ro} onChange={setActive}>Đang dùng</Checkbox>
            </CardContent>
          </Card>
          {tiers.map((t, i) => (
            <Card key={i}>
              <CardHeader
                title={`Bậc ${i + 1}`}
                description={tierText(t)}
                actions={canEdit && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" aria-label="Lên" disabled={i === 0} onClick={() => setTiers((ts) => swap(ts, i, i - 1))}><ArrowUp /></Button>
                    <Button size="sm" variant="ghost" aria-label="Xuống" disabled={i === tiers.length - 1} onClick={() => setTiers((ts) => swap(ts, i, i + 1))}><ArrowDown /></Button>
                    <Button size="sm" variant="ghost" aria-label="Bỏ bậc" disabled={tiers.length === 1} onClick={() => setTiers((ts) => ts.filter((_, j) => j !== i))}><X /></Button>
                  </div>
                )}
              />
              <CardContent className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Đến số tiền (để trống: không giới hạn)" htmlFor={`amount-${i}`}><MoneyInput id={`amount-${i}`} value={t.maxAmount} disabled={ro} onChange={(v) => edit(i, { maxAmount: v })} /></Field>
                  <Field label="Đến tỷ lệ %" htmlFor={`pct-${i}`}><Input id={`pct-${i}`} inputMode="decimal" value={t.maxPercent} disabled={ro} onChange={(e) => edit(i, { maxPercent: e.target.value })} /></Field>
                  <div className="flex items-end pb-2"><Checkbox checked={t.eitherLimit} disabled={ro} onChange={(v) => edit(i, { eitherLimit: v })}>Chỉ cần đạt một trong hai</Checkbox></div>
                </div>
                <ol className="flex flex-col gap-2">
                  {t.steps.map((s, k) => (
                    <li key={k} className="flex flex-wrap items-center gap-2">
                      <span className="w-6 text-sm text-muted">{k + 1}.</span>
                      <div className="min-w-56 flex-1">{ro ? <span className="text-base">{labelOf(options, s.seat)}</span> : <Select value={s.seat} options={options} onChange={(v) => editStep(i, k, { seat: v })} />}</div>
                      <Checkbox checked={s.check} disabled={ro} onChange={(v) => editStep(i, k, { check: v })}>Chỉ kiểm soát</Checkbox>
                      {canEdit && <Button size="sm" variant="ghost" aria-label="Bỏ bước" disabled={t.steps.length === 1} onClick={() => edit(i, { steps: t.steps.filter((_, j) => j !== k) })}><X /></Button>}
                    </li>
                  ))}
                </ol>
                {canEdit && <Button size="sm" className="self-start" onClick={() => edit(i, { steps: [...t.steps, { seat: '', check: false }] })}><Plus />Thêm bước</Button>}
              </CardContent>
            </Card>
          ))}
          <Card>
            <CardHeader title="Ủy quyền duyệt" description="Người thay thế cùng duyệt được bước của vị trí được thay; cả hai đều thấy hồ sơ trong hộp việc." />
            <CardContent className="flex flex-col gap-2">
              {standIns.map((l, k) => (
                <div key={k} className="flex flex-wrap items-center gap-2">
                  <div className="min-w-56 flex-1">{ro ? <span className="text-base">{labelOf(options, l.seat)}</span> : <Select value={l.seat} options={options.filter((o) => !GROUPS.has(o.value))} placeholder="Vị trí được thay" onChange={(v) => setStandIns((xs) => xs.map((x, j) => (j === k ? { ...x, seat: v } : x)))} />}</div>
                  <span className="text-sm text-muted">do</span>
                  <div className="min-w-56 flex-1">{ro ? <span className="text-base">{labelOf(options, l.standIn)}</span> : <Select value={l.standIn} options={options.filter((o) => !GROUPS.has(o.value))} placeholder="Vị trí thay thế" onChange={(v) => setStandIns((xs) => xs.map((x, j) => (j === k ? { ...x, standIn: v } : x)))} />}</div>
                  {canEdit && <Button size="sm" variant="ghost" aria-label="Bỏ ủy quyền" onClick={() => setStandIns((xs) => xs.filter((_, j) => j !== k))}><X /></Button>}
                </div>
              ))}
              {!standIns.length && <p className="text-sm text-muted">Chưa có ủy quyền nào.</p>}
              {canEdit && <Button size="sm" className="self-start" onClick={() => setStandIns((xs) => [...xs, { seat: '', standIn: '' }])}><Plus />Thêm ủy quyền</Button>}
            </CardContent>
          </Card>
          {canEdit && <Button className="self-start" onClick={() => setTiers((ts) => [...ts, { maxAmount: null, maxPercent: '', eitherLimit: false, steps: [{ seat: 'HOME-BOD-01', check: false }] }])}><Plus />Thêm bậc</Button>}
        </div>
        <TryIt code={code} options={options} />
      </div>
    </>
  );
}

function tierText(t: TierForm): string {
  const amount = t.maxAmount === null ? null : `≤ ${formatMoney(t.maxAmount)}`;
  const pct = t.maxPercent === '' ? null : `≤ ${t.maxPercent}%`;
  if (amount && pct) return `${amount} ${t.eitherLimit ? 'hoặc' : 'và'} ${pct}`;
  return amount ?? pct ?? 'Không giới hạn';
}

const swap = <T,>(list: T[], a: number, b: number) => list.map((x, i) => (i === a ? list[b]! : i === b ? list[a]! : x));

function TryIt({ code, options }: { code: string; options: { value: string; label: string }[] }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [percent, setPercent] = useState('');
  const [preparer, setPreparer] = useState<string | undefined>();
  const [result, setResult] = useState<{ steps: { label: string; check: boolean }[] } | null>(null);
  const [error, setError] = useState('');
  async function run() {
    setError('');
    try {
      setResult(await api('/api/approval-rules/simulate', { method: 'POST', body: { ruleCode: code, amount: amount ?? 0, percent: percent === '' ? null : Number(percent.replace(',', '.')), preparerPosition: preparer ?? null } }));
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    }
  }
  return (
    <Card className="self-start">
      <CardHeader title="Thử ma trận đã lưu" />
      <CardContent className="flex flex-col gap-3">
        <Field label="Giá trị (gồm VAT)" htmlFor="try-amount"><MoneyInput id="try-amount" value={amount} onChange={setAmount} /></Field>
        <Field label="Tỷ lệ %" htmlFor="try-pct"><Input id="try-pct" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} /></Field>
        <Field label="Vị trí người lập" htmlFor="try-seat"><Select id="try-seat" value={preparer} options={options.filter((o) => o.value.startsWith('HOME-'))} onChange={setPreparer} /></Field>
        <Button onClick={run}>Xem các bước</Button>
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {result && <ol className="flex flex-col gap-1 text-base">{result.steps.map((s, i) => <li key={i}>{i + 1}. {s.label}</li>)}</ol>}
      </CardContent>
    </Card>
  );
}
