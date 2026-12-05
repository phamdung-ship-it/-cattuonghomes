import { writeDocx } from '../common/docx';
import type { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { FINAL, periodLabel } from './duties';

/** The compliance summary of a date range as it stands; issued, it is stored as it was (ComplianceReport.summary). */
export interface ComplianceSummary {
  from: string; to: string; madeOn: string;
  total: number; done: number; onTime: number; late: number; needsInfo: number;
  byUnit: { unit: string; total: number; done: number; onTime: number; late: number; needsInfo: number }[];
  todo: { duty: string; period: string; dueOn: string; unit: string }[];
}

export async function complianceSummary(db: PrismaService, from: string, to: string, today: string): Promise<ComplianceSummary> {
  const rows = await db.compliancePeriod.findMany({ where: { dueOn: { gte: new Date(from), lte: new Date(to) } }, include: { task: { select: { code: true, title: true, ownerSeat: true } } }, orderBy: { dueOn: 'asc' } });
  const seats = new Map((await db.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
  type Row = (typeof rows)[number];
  const done = (p: Row) => p.status === 'ACCEPTED';
  const onTime = (p: Row) => done(p) && !!p.submittedOn && p.submittedOn <= p.dueOn;
  const late = (p: Row) => !FINAL.includes(p.status) && !p.submittedOn && day(p.dueOn)! < today;
  const info = (p: Row) => p.status === 'NEEDS_INFO';
  const count = (ps: Row[]) => ({ total: ps.length, done: ps.filter(done).length, onTime: ps.filter(onTime).length, late: ps.filter(late).length, needsInfo: ps.filter(info).length });
  const by = new Map<string, Row[]>();
  for (const p of rows) by.set(p.task.ownerSeat, [...(by.get(p.task.ownerSeat) ?? []), p]);
  return {
    from, to, madeOn: today, ...count(rows),
    byUnit: [...by].map(([seat, ps]) => ({ unit: seats.get(seat) ?? seat, ...count(ps) })),
    todo: rows.filter((p) => late(p) || info(p)).map((p) => ({ duty: [p.task.code, p.task.title].filter(Boolean).join(' — '), period: periodLabel(p.periodKey), dueOn: day(p.dueOn)!, unit: seats.get(p.task.ownerSeat) ?? p.task.ownerSeat })),
  };
}

const vn = (d: string) => d.split('-').reverse().join('/');
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export function summaryDocx(s: ComplianceSummary, code?: string): Buffer {
  return writeDocx({
    head: ['KHỐI HOME — PHÁP CHẾ'],
    foot: code ? `Báo cáo tuân thủ ${code}` : 'Báo cáo tuân thủ',
    blocks: [
      { kind: 'p', text: 'BÁO CÁO TÌNH HÌNH TUÂN THỦ', bold: true, align: 'center', size: 14 },
      { kind: 'p', text: `${code ? `Số ${code} — ` : ''}Từ ngày ${vn(s.from)} đến ngày ${vn(s.to)} — lập ngày ${vn(s.madeOn)}`, align: 'center', italic: true },
      { kind: 'p', text: `Tổng số kỳ: ${s.total}. Hoàn thành (đã xác nhận tuân thủ): ${s.done} (${pct(s.done, s.total)}). Nộp đúng hạn: ${pct(s.onTime, s.done)}. Quá hạn: ${s.late}. Thiếu hồ sơ: ${s.needsInfo}.` },
      { kind: 'p', text: 'Theo đơn vị', bold: true },
      { kind: 'table', header: true, widths: [4, 1, 1, 1, 1, 1], rows: [['Đơn vị', 'Tổng', 'Hoàn thành', 'Đúng hạn', 'Quá hạn', 'Thiếu hồ sơ'], ...s.byUnit.map((u) => [u.unit, String(u.total), String(u.done), String(u.onTime), String(u.late), String(u.needsInfo)])] },
      { kind: 'p', text: 'Cần xử lý', bold: true },
      s.todo.length
        ? { kind: 'table', header: true, widths: [4, 2, 2, 2], rows: [['Nghĩa vụ', 'Kỳ', 'Hạn', 'Đơn vị'], ...s.todo.map((t) => [t.duty, t.period, vn(t.dueOn), t.unit])] }
        : { kind: 'p', text: 'Không có kỳ nào quá hạn hoặc thiếu hồ sơ.' },
    ],
  });
}
