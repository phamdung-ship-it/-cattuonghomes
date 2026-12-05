'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, DataTable, Dialog, DialogContent, DonutChart, Field, Input, MoneyInput, PageHeader, Skeleton, StatCard, Textarea, api, useData } from '@home/ui';
import { AlarmClock, BadgeCheck, CalendarClock, FileSignature, Gavel, Settings2, ShieldQuestion, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { run } from '@/lib/legal-office';
import { money } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

export interface Figures {
  reviews: { requested: number; concluded: number; onTime: number; onTimeRate: number | null; cleared: number; open: number; late: number; waiting: number; returned: number; clearedUnsigned: number; saleReview: number };
  signed: { construction: number; sale: number };
  cases: { open: number; material: number; opened: number; closed: number; cost: string; costYear: string; value: string };
  duties: { done: number; onTime: number; overdue: number; soon: number };
  laws: { added: number; noImpact: number };
}
export interface Standing {
  reviews: { id: string; code: string; subject: string; partner: string; dueOn: string; statusLabel: string; late: boolean }[];
  cases: { id: string; code: string; title: string; counterparty: string; stageLabel: string; value: string | null; material: boolean }[];
  deadlines: { id: string; title: string; dueOn: string; caseId: string; caseTitle: string; late: boolean }[];
  duties: { id: string; title: string; dueOn: string; owner: string; late: boolean }[];
  records: { id: string; name: string; expiresOn: string; owner: string; late: boolean }[];
  filings: { id: string; name: string; project: string; authority: string; filedOn: string; dueOn: string | null; receiptNo: string | null; late: boolean }[];
  nextWeek: { id: string; name: string; project: string; projectCode: string; endsOn: string }[];
  guarantees: { id: string; number: string; party: string; amount: string | null; expiresOn: string; link: string }[];
  launch: { project: string; total: number; confirmed: number }[];
  onTimeYellow: number;
}
interface Week { week: string; requested: number; concluded: number; onTime: number; onTimeRate: number | null; cleared: number; opened: number; closed: number; cost: string }
interface Data extends Standing { week: Figures; before: Figures; trend: Week[] }
interface Setting { reviewFrom: string; reviewDays: number; complexDays: number; assessDays: number; planDays: number; lessonsDays: number; noticeDays: number; reminderDays: number[]; reminderSubject: string; reminderBody: string }

/** The Pháp chế desk: this week's review pace against Phụ lục F, and what falls due — reviews, procedural limits, duties, licences. */
export function LegalDashboard({ canSet, bare }: { canSet: boolean; bare?: boolean }) {
  const { data } = useData<Data>('/api/legal/dashboard');
  const router = useRouter();
  const [setting, setSetting] = useState(false);
  if (!data) return bare ? <Skeleton className="h-96" /> : <><PageHeader title="Bảng điều hành" /><Skeleton className="h-96" /></>;
  const w = data.week;
  const rate = w.reviews.onTimeRate, b = data.before;
  const vsWeek = (now: number, before: number, upIsGood = true) => ({ now, before, upIsGood, vs: 'so với tuần trước' });
  const weekRows = data.trend.map((r) => ({ ...r, w: vnDate(r.week).slice(0, 5) }));
  const queue = Object.entries(data.reviews.reduce<Record<string, number>>((a, r) => ({ ...a, [r.statusLabel]: (a[r.statusLabel] ?? 0) + 1 }), {})).map(([label, value]) => ({ label, value }));
  const due = [...data.duties.map((d) => ({ key: `d${d.id}`, what: d.title, who: d.owner, on: d.dueOn, late: d.late, href: '/ho-so-phap-ly' })), ...data.records.map((r) => ({ key: `r${r.id}`, what: `Hết hạn: ${r.name}`, who: r.owner, on: r.expiresOn, late: r.late, href: '/giay-phep' }))].sort((a, b) => a.on.localeCompare(b.on));
  return (
    <>
      {!bare && <PageHeader title="Bảng điều hành" actions={canSet ? <Button size="sm" onClick={() => setSetting(true)}><Settings2 />Thông số</Button> : null} />}
      {bare && canSet && <div className="mb-3 flex justify-end"><Button size="sm" onClick={() => setSetting(true)}><Settings2 />Thông số</Button></div>}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Rà soát đúng hạn tuần này" value={rate === null ? '—' : `${rate.toLocaleString('vi-VN')}%`} hint={`${w.reviews.onTime}/${w.reviews.concluded} lượt kết luận`} change={rate !== null && b.reviews.onTimeRate !== null ? { ...vsWeek(rate, b.reviews.onTimeRate), points: true } : undefined} trend={data.trend.flatMap((r) => (r.onTimeRate === null ? [] : [r.onTimeRate]))} icon={BadgeCheck} tone={rate !== null && rate < data.onTimeYellow ? 'warning' : 'success'} onClick={() => router.push('/ra-soat-phap-ly')} />
        <StatCard label="Đang rà soát" value={String(w.reviews.open)} hint={[w.reviews.late ? `${w.reviews.late} quá hạn` : 'không có quá hạn', w.reviews.saleReview ? `${w.reviews.saleReview} HĐ mua bán chờ rà soát` : ''].filter(Boolean).join(' · ')} icon={ShieldQuestion} tone={w.reviews.late ? 'danger' : 'info'} onClick={() => router.push('/ra-soat-phap-ly')} />
        <StatCard label="Đủ điều kiện, chờ ký" value={String(w.reviews.clearedUnsigned)} icon={FileSignature} tone="info" onClick={() => router.push('/ra-soat-phap-ly')} />
        <StatCard label="Vụ việc đang mở" value={String(w.cases.open)} hint={w.cases.material ? `${w.cases.material} vụ trọng yếu` : undefined} icon={Gavel} tone={w.cases.material ? 'warning' : 'info'} onClick={() => router.push('/tranh-chap')} />
        <StatCard label="Thời hạn tố tụng 14 ngày tới" value={String(data.deadlines.length)} hint={data.deadlines.some((d) => d.late) ? 'có thời hạn đã qua' : undefined} icon={AlarmClock} tone={data.deadlines.some((d) => d.late) ? 'danger' : 'info'} onClick={() => router.push('/tranh-chap')} />
        <StatCard label="Nghĩa vụ tuân thủ" value={String(w.duties.soon)} hint={w.duties.overdue ? `${w.duties.overdue} quá hạn` : 'sắp đến hạn'} icon={CalendarClock} tone={w.duties.overdue ? 'danger' : 'info'} onClick={() => router.push('/ho-so-phap-ly?tab=tuan-thu')} />
        <StatCard label="Giấy phép sắp hết hạn" value={String(data.records.length)} hint={data.records.some((r) => r.late) ? 'có giấy phép đã hết hạn' : undefined} icon={CalendarClock} tone={data.records.some((r) => r.late) ? 'danger' : 'info'} onClick={() => router.push('/giay-phep')} />
        <StatCard label="Chi phí pháp lý năm nay" value={money(w.cases.costYear) || '0'} icon={Wallet} tone="violet" onClick={() => router.push('/tranh-chap')} />
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Rà soát hợp đồng 6 tuần" description="Theo tuần, tính từ thứ Hai" />
          <CardContent>
            <BarsChart data={weekRows} x="w" series={[{ key: 'requested', label: 'Yêu cầu mới' }, { key: 'concluded', label: 'Lượt kết luận' }, { key: 'onTime', label: 'Đúng hạn' }]} height={240} onSelect={() => router.push('/ra-soat-phap-ly')} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Hồ sơ chờ rà soát theo trạng thái" />
          <CardContent>
            <DonutChart data={queue} total={{ value: String(data.reviews.length), label: 'hồ sơ' }} onSelect={() => router.push('/ra-soat-phap-ly')} />
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Hợp đồng, văn bản chờ rà soát" />
          <CardContent>
            <DataTable columns={[
              { id: 's', header: 'Văn bản', cell: (r) => <Link className="text-link" href={`/ra-soat-phap-ly?id=${r.id}`}>{r.subject}</Link> },
              { id: 'p', header: 'Đối tác', value: (r) => r.partner },
              { id: 'd', header: 'Hạn', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{vnDate(r.dueOn)}</span> },
              { id: 't', header: 'Trạng thái', value: (r) => r.statusLabel },
            ]} rows={data.reviews} paging="local" rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Thời hạn tố tụng" />
          <CardContent>
            <DataTable columns={[
              { id: 'd', header: 'Ngày', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{vnDate(r.dueOn)}</span> },
              { id: 't', header: 'Việc', value: (r) => r.title },
              { id: 'c', header: 'Vụ việc', cell: (r) => <Link className="text-link" href={`/tranh-chap?id=${r.caseId}`}>{r.caseTitle}</Link> },
            ]} rows={data.deadlines} paging="local" rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Nghĩa vụ, giấy phép sắp đến hạn" />
          <CardContent>
            <DataTable columns={[
              { id: 'd', header: 'Hạn', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{vnDate(r.on)}</span> },
              { id: 'w', header: 'Việc', cell: (r) => <Link className="text-link" href={r.href}>{r.what}</Link> },
              { id: 'o', header: 'Phụ trách', value: (r) => r.who },
            ]} rows={due} paging="local" rowKey={(r) => r.key} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Hồ sơ đang nằm ở cơ quan nhà nước" />
          <CardContent>
            <DataTable columns={[
              { id: 'n', header: 'Thủ tục', cell: (r) => <div>{r.name}<div className="text-xs text-muted">{r.project}</div></div> },
              { id: 'a', header: 'Cơ quan', value: (r) => r.authority },
              { id: 'f', header: 'Nộp', value: (r) => vnDate(r.filedOn) },
              { id: 'd', header: 'Hạn trả lời', cell: (r) => <span className={r.late ? 'text-danger' : ''}>{r.dueOn ? vnDate(r.dueOn) : ''}</span> },
            ]} rows={data.filings} paging="local" rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
      </div>
      <Dialog open={setting} onOpenChange={setSetting}>{setting && <SettingForm onDone={() => setSetting(false)} />}</Dialog>
    </>
  );
}

function SettingForm({ onDone }: { onDone: () => void }) {
  const { data } = useData<Setting>('/api/legal/settings');
  const [f, setF] = useState<Setting | null>(null);
  // «30, 14, 7, 3, -1»: days before the due date; a negative number is days after it.
  const [marks, setMarks] = useState<string | null>(null);
  const v = f ?? data;
  if (!v) return <DialogContent title="Thông số pháp chế"><Skeleton className="h-40" /></DialogContent>;
  const set = (k: keyof Setting) => (x: string | number | null) => setF({ ...v, [k]: k === 'reviewFrom' ? String(x ?? 0) : Number(x) });
  const text = (k: 'reminderSubject' | 'reminderBody') => (x: string) => setF({ ...v, [k]: x });
  const markText = marks ?? v.reminderDays.join(', ');
  const parsed = markText.split(/[,\s]+/).filter(Boolean).map(Number);
  const marksOk = parsed.length > 0 && parsed.length <= 10 && parsed.every((x) => Number.isInteger(x) && x >= -30 && x <= 180);
  const num = (k: keyof Setting, label: string) => <Field label={label} htmlFor={k}><Input id={k} type="number" min={1} value={String(v[k])} onChange={(e) => set(k)(e.target.value)} /></Field>;
  // The GET row also carries id and updatedAt, which the API refuses; send the settings alone.
  const save = async () => {
    const { reviewFrom, reviewDays, complexDays, assessDays, planDays, lessonsDays, noticeDays, reminderSubject, reminderBody } = v;
    if (await run(() => api('/api/legal/settings', { method: 'PUT', body: { reviewFrom, reviewDays, complexDays, assessDays, planDays, lessonsDays, noticeDays, reminderDays: parsed, reminderSubject, reminderBody } }), 'Đã lưu thông số')) onDone();
  };
  return (
    <DialogContent title="Thông số pháp chế" size="lg" footer={<Button variant="primary" disabled={!marksOk} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Hợp đồng nhóm B, C phải rà soát từ (đồng)" htmlFor="rf"><MoneyInput id="rf" value={Number(v.reviewFrom)} onChange={set('reviewFrom')} /></Field></div>
        {num('reviewDays', 'Hạn rà soát (ngày làm việc)')}
        {num('complexDays', 'Hạn rà soát hợp đồng phức tạp')}
        {num('assessDays', 'Hạn đánh giá ban đầu vụ việc')}
        {num('planDays', 'Hạn trình phương án vụ việc')}
        {num('lessonsDays', 'Hạn ghi bài học sau vụ việc (ngày)')}
        {num('noticeDays', 'Báo trước khi giấy phép, nghĩa vụ đến hạn (ngày)')}
        <div className="md:col-span-2 mt-2 text-sm font-medium text-navy">Mẫu nhắc lịch nghĩa vụ tuân thủ</div>
        <div className="md:col-span-2"><Field label="Nhắc trước hạn (ngày; số âm là sau hạn)" htmlFor="rd" error={marksOk ? undefined : 'Nhập các số nguyên cách nhau dấu phẩy, ví dụ 30, 14, 7, 3, -1'}><Input id="rd" value={markText} onChange={(e) => setMarks(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Tiêu đề thư nhắc" htmlFor="rs"><Input id="rs" value={v.reminderSubject} onChange={(e) => text('reminderSubject')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Nội dung thư nhắc · tự điền {nghia_vu} {ky} {han} {noi_nop} {can_cu} {phu_trach}" htmlFor="rb"><Textarea id="rb" rows={7} value={v.reminderBody} onChange={(e) => text('reminderBody')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}
