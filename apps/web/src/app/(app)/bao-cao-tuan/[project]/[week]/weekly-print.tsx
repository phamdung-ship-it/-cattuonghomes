'use client';

import { Badge, formatDateTime } from '@home/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { projectLabel } from '@/lib/catalog';
import { COLOR, type Color } from '@/lib/milestones';
import { vnDate } from '@/lib/schedule';
import type { Report } from './report-screen';

interface Ms { id: string; code: string; name: string; plannedOn: string | null; forecastOn: string | null; actualOn: string | null; slip: number | null; status: string; color: Color; text: string; owner: string | null; proof: string | null; reason: string }
export interface Sections {
  on: string; tentative: boolean; cutoffAt: string; deadline: string; period: string; from: string; to: string; concept: string | null; lookAhead: number;
  phases: { code: string; name: string; light: Color }[];
  kpis: { code: string; label: string; value: number | null; unit: string; note: string; missing: string }[];
  completeness: { phase: string | null; value: number | null };
  critical: Ms[]; completed: Ms[]; late: Ms[]; upcoming: Ms[];
  filings: { waiting: number; overdue: number; resulted: number; statutory: { id: string; kind: string; period: string; dueOn: string | null; status: string; overdue: boolean }[] };
  changes: { kind: string; code: string; text: string }[];
  redAlerts: { id: string; code: string; rule: string; ruleName: string; content: string; status: string }[];
  lineIssues: { code: string; text: string }[];
  missing: string[];
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="mb-4 break-inside-avoid-page">
      <h3 className="mb-1.5 border-b border-border pb-1 text-base font-semibold text-navy">{n}. {title}</h3>
      {children}
    </section>
  );
}

/** A print table drawn with a grid: these rows are a document, not a list to search or page. */
function Grid({ head, rows, cols }: { head: string[]; rows: ReactNode[][]; cols: string }) {
  return (
    <div className="grid text-xs" style={{ gridTemplateColumns: cols }}>
      {head.map((h) => <div key={h} className="border-b border-border-strong bg-surface-2 px-1.5 py-1 font-semibold text-navy">{h}</div>)}
      {rows.flatMap((r, i) => r.map((c, j) => <div key={`${i}-${j}`} className="border-b border-border px-1.5 py-1 text-text-2">{c ?? '—'}</div>))}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <p className="text-sm text-muted">{text}</p>;

function Milestones({ rows, empty, reason }: { rows: Ms[]; empty: string; reason?: boolean }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <Grid cols="minmax(9rem,2fr) repeat(4,5.5rem) 3.5rem minmax(6rem,1fr) minmax(7rem,1.4fr)" head={['Mốc', 'Concept', 'Dự báo', 'Thực tế', 'Màu', 'Lệch', 'Trạng thái', reason ? 'Lý do · phụ trách' : 'Văn bản chứng minh']}
      rows={rows.map((m) => [
        <Link key="c" href={`/moc/${m.id}`} className="text-primary hover:underline"><b>{m.code}</b> {m.name}</Link>, vnDate(m.plannedOn), vnDate(m.forecastOn), vnDate(m.actualOn),
        <Badge key="b" tone={COLOR[m.color].tone}>{COLOR[m.color].label}</Badge>, m.slip ?? '—', m.status, reason ? [m.reason, m.owner].filter(Boolean).join(' · ') || '—' : m.proof ?? '—',
      ])} />
  );
}

/** The customer's A4 portrait report, sections 1–11 in their order; «In» hides the app around it. */
export function WeeklyPrint({ data, text }: { data: Report; text: { issues: string; proposals: string; decisions: string } }) {
  const s = data.qlda;
  const r = data.report;
  const top = text.decisions.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
  const foot = <p className="mt-2 flex justify-between border-t border-border pt-1 text-xs text-muted"><span>{r.code} · kỳ {s.period} · chốt số liệu {r.cutoffAt ? formatDateTime(r.cutoffAt) : 'chưa chốt'}</span></p>;
  return (
    <article className="print-a4 mx-auto max-w-[210mm] rounded-md border border-border bg-surface p-8 print:max-w-none print:border-0 print:p-0">
      <h2 className="text-xl font-semibold text-navy">Báo cáo tiến độ tuần {s.period} ({vnDate(s.from)} – {vnDate(s.to)})</h2>
      <p className="mb-4 text-sm text-text-2">{projectLabel(data.project)}{!data.frozen ? ' · Số liệu tạm — chốt khi gửi' : ''}</p>
      <Section n={1} title="Thông tin chung">
        <dl className="grid grid-cols-[12rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Dự án</dt><dd>{data.project.code} — {data.project.name}</dd>
          <dt className="text-muted">Kỳ</dt><dd>{s.period} ({vnDate(s.from)} – {vnDate(s.to)})</dd>
          <dt className="text-muted">Thời điểm chốt số liệu</dt><dd>{r.cutoffAt ? formatDateTime(r.cutoffAt) : `Chưa chốt (hạn chốt ${formatDateTime(s.cutoffAt)})`}</dd>
          <dt className="text-muted">Concept dự án áp dụng</dt><dd>{s.concept ?? 'Chưa có cơ cấu công việc được duyệt'}</dd>
          <dt className="text-muted">Người lập</dt><dd>{r.submittedBy ?? '—'}</dd>
          <dt className="text-muted">Phát hành</dt><dd>{r.status === 'APPROVED' && r.decidedAt ? `${formatDateTime(r.decidedAt)}${r.onTime === false ? ' · Phát hành trễ' : ' · Đúng hạn'}` : 'Chưa phát hành'}</dd>
          <dt className="text-muted">Mã báo cáo · phiên bản</dt><dd>{r.code} · phiên bản {r.version}</dd>
        </dl>
      </Section>
      <Section n={2} title="Tóm tắt">
        <div className="mb-2 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4 print:grid-cols-4">
          {s.phases.map((p) => <div key={p.code} className="rounded border border-border px-2 py-1"><b>{p.code}</b> {p.name}<div><Badge tone={COLOR[p.light].tone}>{COLOR[p.light].label}</Badge></div></div>)}
        </div>
        <Grid cols="1.4fr 0.8fr 2fr" head={['Chỉ số', 'Giá trị', 'Ghi chú']} rows={[
          ...s.kpis.map((k) => [k.label, k.value === null ? `[chưa có] ${k.missing}` : `${k.value}${k.unit}`, k.note]),
          ['Độ đầy đủ dữ liệu giai đoạn đang thực hiện', s.completeness.value === null ? '[chưa có]' : `${s.completeness.value}%`, s.completeness.phase ?? 'Tỷ lệ mốc đủ dữ liệu'],
          ['Tiến độ thi công lũy kế', `${data.actual}% / KH ${data.planned}%`, 'Theo dòng kế hoạch chi tiết'],
        ]} />
        <p className="mt-2 text-sm font-semibold text-navy">Việc cần Lãnh đạo quyết</p>
        {top.length ? <ul className="list-disc pl-5 text-sm">{top.map((q, i) => <li key={i}>{q}</li>)}</ul> : <Empty text="Không có." />}
      </Section>
      {foot}
      <div className="print:break-before-page" />
      <Section n={3} title="Đường găng"><Milestones rows={s.critical} empty="Chưa có mốc găng." reason /></Section>
      <Section n={4} title="Mốc hoàn thành trong kỳ"><Milestones rows={s.completed} empty="Không có mốc hoàn thành trong kỳ." /></Section>
      <Section n={5} title="Mốc trễ (Đỏ, Vàng)"><Milestones rows={s.late} empty="Không có mốc trễ." reason /></Section>
      <Section n={6} title={`Mốc sắp tới (${s.lookAhead} ngày)`}><Milestones rows={s.upcoming} empty="Không có mốc sắp tới trong cửa sổ nhìn trước." reason /></Section>
      <Section n={7} title="Hồ sơ tại cơ quan, kỳ báo cáo pháp định">
        <dl className="mb-2 grid grid-cols-[12rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Đang chờ cơ quan</dt><dd>{s.filings.waiting}</dd>
          <dt className="text-muted">Quá hạn</dt><dd>{s.filings.overdue}</dd>
          <dt className="text-muted">Có kết quả trong kỳ</dt><dd>{s.filings.resulted}</dd>
        </dl>
        {s.filings.statutory.length > 0 && <Grid cols="2fr 1fr 1fr" head={['Kỳ báo cáo pháp định', 'Hạn nộp', 'Trạng thái']} rows={s.filings.statutory.map((x) => [`${x.period} · ${x.kind}`, vnDate(x.dueOn), `${x.status === 'SIGNED' ? 'Đã ký' : 'Nháp'}${x.overdue ? ' · Quá hạn' : ''}`])} />}
      </Section>
      <Section n={8} title="Thay đổi trong kỳ">
        {s.changes.length ? <ul className="list-disc pl-5 text-sm">{s.changes.map((c, i) => <li key={i}><b>{c.kind === 'FORECAST' ? 'Dự báo' : 'Cơ cấu công việc'}</b> {c.code}: {c.text}</li>)}</ul> : <Empty text="Không có thay đổi dự báo, Concept dự án, cơ cấu công việc trong kỳ." />}
      </Section>
      <Section n={9} title="Cảnh báo tiến độ mức Đỏ đang mở">
        {s.redAlerts.length ? <Grid cols="8rem 10rem 1fr" head={['Cảnh báo', 'Quy tắc', 'Nội dung']} rows={s.redAlerts.map((a) => [<Link key="a" href={`/canh-bao-du-an?id=${a.id}`} className="text-primary hover:underline">{a.code}</Link>, a.rule, a.content])} /> : <Empty text="Không có cảnh báo Đỏ đang mở." />}
      </Section>
      <Section n={10} title="Vướng mắc, đề xuất, việc cần Lãnh đạo quyết (nhập tay)">
        <dl className="grid grid-cols-[12rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Vướng mắc</dt><dd className="whitespace-pre-wrap">{text.issues || '—'}</dd>
          <dt className="text-muted">Đề xuất</dt><dd className="whitespace-pre-wrap">{text.proposals || '—'}</dd>
          <dt className="text-muted">Việc cần Lãnh đạo quyết</dt><dd className="whitespace-pre-wrap">{text.decisions || '—'}</dd>
        </dl>
        {s.lineIssues.length > 0 && <ul className="mt-1 list-disc pl-5 text-sm">{s.lineIssues.map((l, i) => <li key={i}><b>{l.code}</b>: {l.text}</li>)}</ul>}
      </Section>
      <Section n={11} title="Dữ liệu còn thiếu; đèn các module khác">
        {s.missing.length ? <ul className="list-disc pl-5 text-sm">{s.missing.map((m, i) => <li key={i}>{m}</li>)}</ul> : <Empty text="Không có." />}
      </Section>
      {foot}
    </article>
  );
}
