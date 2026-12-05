import type { RiskLevel } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';
import type { ScheduleService } from '../schedule/schedule.service';
import { day } from '../schedule/schedule.service';

/** A live figure of the project that tells a risk is growing (DH-04 «cập nhật mức độ từ dữ liệu thực tế»). */
export interface Signal { key: string; label: string; level: RiskLevel; note: string; title: string }

export const SIGNALS: Record<string, { label: string; title: string }> = {
  milestone_slip: { label: 'Mốc trễ so với kế hoạch cơ sở', title: 'Mốc dự án trễ so với kế hoạch' },
  legal_overdue: { label: 'Bước pháp lý quá hạn', title: 'Thủ tục pháp lý chậm' },
  tasks_overdue: { label: 'Việc kế hoạch quá hạn', title: 'Nhiều việc kế hoạch quá hạn' },
  ncr_open: { label: 'Phiếu không phù hợp đang mở', title: 'Chất lượng thi công: lỗi chưa khắc phục' },
  bond_expiring: { label: 'Bảo lãnh, bảo hiểm sắp hết hạn', title: 'Bảo lãnh, bảo hiểm hợp đồng hết hạn' },
};

const by = (n: number, high: number, medium: number): RiskLevel => (n >= high ? 'HIGH' : n >= medium ? 'MEDIUM' : 'LOW');

/** Every signal of one project, worked out from the plan, site and contract data now. */
export async function signalsOf(prisma: PrismaService, plans: ScheduleService, project: string): Promise<Signal[]> {
  const today = vnDay(new Date());
  const [tasks, base, ncrs, bonds] = await Promise.all([
    prisma.scheduleTask.findMany({ where: { projectCode: project, children: { none: {} }, actualFinish: null, progress: { lt: 100 } }, select: { id: true, name: true, track: true, milestone: true, endsOn: true } }),
    plans.baseline(project),
    prisma.inspection.findMany({ where: { projectCode: project, ncrNumber: { not: null }, ncrClosedAt: null }, select: { ncrSevere: true, ncrDue: true } }),
    prisma.contractBond.findMany({ where: { contract: { projectCode: project, status: 'ACTIVE' }, expiresOn: { lte: new Date(addDays(today, 30)) } }, select: { expiresOn: true } }),
  ]);
  const slips = tasks.filter((t) => t.milestone && t.endsOn && base.get(t.id)?.endsOn).map((t) => ({ name: t.name, days: daysBetween(base.get(t.id)!.endsOn!, day(t.endsOn)!) })).sort((a, b) => b.days - a.days);
  const worst = slips[0]?.days ?? 0;
  const overdue = tasks.filter((t) => !t.milestone && t.endsOn && day(t.endsOn)! < today);
  const legal = overdue.filter((t) => t.track === 'LEGAL').length;
  const work = overdue.length - legal;
  const lateNcr = ncrs.filter((n) => n.ncrDue && day(n.ncrDue)! < today).length;
  const expired = bonds.filter((b) => day(b.expiresOn)! < today).length;
  const make = (key: string, level: RiskLevel, note: string): Signal => ({ key, label: SIGNALS[key]!.label, title: SIGNALS[key]!.title, level, note });
  return [
    make('milestone_slip', by(worst, 30, 7), worst > 0 ? `${slips[0]!.name} trễ ${worst} ngày` : 'Các mốc đúng kế hoạch'),
    make('legal_overdue', by(legal, 3, 1), legal ? `${legal} bước pháp lý quá hạn` : 'Không có bước quá hạn'),
    make('tasks_overdue', by(work, 10, 3), work ? `${work} việc quá hạn${legal ? `, chưa kể ${legal} bước pháp lý` : ''}` : 'Không có việc quá hạn'),
    make('ncr_open', ncrs.some((n) => n.ncrSevere) || lateNcr ? 'HIGH' : ncrs.length ? 'MEDIUM' : 'LOW', ncrs.length ? `${ncrs.length} phiếu đang mở${lateNcr ? `, ${lateNcr} quá hạn` : ''}` : 'Không có phiếu đang mở'),
    make('bond_expiring', expired ? 'HIGH' : bonds.length ? 'MEDIUM' : 'LOW', expired ? `${expired} đã hết hạn` : bonds.length ? `${bonds.length} hết hạn trong 30 ngày` : 'Không có'),
  ];
}
