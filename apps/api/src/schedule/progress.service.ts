import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, LATE_POINTS, measured, plannedPercent, weekOf, weightOf } from './plan';
import { day, ScheduleService } from './schedule.service';

export interface Reading {
  week: string;
  percent: number;
  remaining?: number | null;
  expectedFinish?: string | null;
  actualStart?: string | null;
  actualFinish?: string | null;
  note?: string;
}

/** PM-06's one write: a line's figure for a week, shared by the progress screen and the legal roadmap's results. */
@Injectable()
export class ProgressService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  /**
   * One line's figure for one week. As in MS Project, the first figure above 0 sets the actual start,
   * 100% sets the actual finish, and the days left move the finish; the plan is then rescheduled so
   * the lines that wait on it move too. A past week never overrides a later one's actuals.
   */
  /** `proof`: the record that reaches a milestone (C-07); only the code that holds that record passes it. */
  async record(id: string, dto: Reading, userId: string, proof?: string) {

    const task = await this.prisma.scheduleTask.findUnique({ where: { id }, include: { _count: { select: { children: true } }, updates: { orderBy: { weekOf: 'desc' }, take: 1, select: { weekOf: true } } } });
    if (!task) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    if (task._count.children) throw new BadRequestException('Cập nhật theo từng dòng con; dòng tổng hợp tự tính từ các dòng bên dưới.');
    // Spec 4.3 / C-07: a milestone is reached by its condition record, never ticked by hand.
    if (task.milestone && !proof) throw new ConflictException(`Mốc chỉ đạt khi có bản ghi điều kiện${task.condition ? `: ${task.condition}` : ''}.`);
    // Rule NT-01: a planned lot is tendered only once its contractor selection plan is approved.
    if (task.track === 'TENDER' && task.lotCode && dto.percent > 0) {
      const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: task.projectCode, code: task.lotCode } }, select: { planDecisionRef: true } });
      if (lot && !lot.planDecisionRef) throw new ConflictException(`Gói ${task.lotCode} còn dự kiến: cần quyết định phê duyệt kế hoạch lựa chọn nhà thầu trước khi tổ chức chọn thầu.`);
    }
    const today = vnDay(new Date());
    const week = weekOf(dto.week);
    const end = addDays(week, 6);
    if (week > weekOf(today)) throw new BadRequestException('Chưa tới tuần này nên chưa cập nhật được.');
    await this.assertOpen(task.projectCode, week);
    // BC-W-02 asks for the cause of every delay; it is cheapest to ask while the engineer is on site.
    const due = plannedPercent(measured(await this.plans.baseline(task.projectCode), { id, startsOn: day(task.startsOn), endsOn: day(task.endsOn), weight: null, milestone: task.milestone }), end);
    if (due - dto.percent > LATE_POINTS && !dto.note) throw new BadRequestException(`Chậm ${due - dto.percent} điểm so với kế hoạch, hãy ghi lý do.`);
    // Like MS Project's «update as scheduled»: unless told otherwise, it started when planned, if that is not in the future.
    const planned = day(task.startsOn);
    const start = dto.percent > 0 ? dto.actualStart?.slice(0, 10) ?? day(task.actualStart) ?? (planned && planned <= end && planned <= today ? planned : week) : null;
    const finish = dto.percent === 100 ? dto.actualFinish?.slice(0, 10) ?? day(task.actualFinish) ?? (end < today ? end : today) : null;
    if (start && start > today) throw new BadRequestException('Ngày bắt đầu thực tế chưa tới.');
    if (finish && (finish > today || (start && finish < start))) throw new BadRequestException('Ngày xong thực tế phải từ ngày bắt đầu tới hôm nay.');
    const resume = addDays(end, 1);
    const cal = dto.expectedFinish ? await this.plans.calendar(task.projectCode) : null;
    const left = cal ? Math.max(1, cal.diff(cal.next(resume), cal.prev(dto.expectedFinish!.slice(0, 10))) + 1) : dto.remaining ?? null;
    const remaining = dto.percent > 0 && dto.percent < 100 ? left : null;
    // Recording reschedules the working plan (an early or late start moves the line and those after it). Without a
    // baseline the dates people planned would be lost, so the first figure on such a project freezes them (03/12/2026).
    if (dto.percent > 0 && !(await this.prisma.planBaseline.count({ where: { projectCode: task.projectCode } }))) {
      await this.plans.freeze(task.projectCode, 'Tự lưu kế hoạch gốc khi ghi tiến độ lần đầu', userId).catch(() => null);
    }
    const update = await this.prisma.progressUpdate.upsert({
      where: { taskId_weekOf: { taskId: id, weekOf: new Date(week) } },
      create: { taskId: id, weekOf: new Date(week), percent: dto.percent, remaining, note: dto.note || null, updatedById: userId },
      update: { percent: dto.percent, remaining, note: dto.note || null, updatedById: userId },
      select: { id: true, percent: true, remaining: true, note: true },
    });
    const latest = task.updates[0] ? day(task.updates[0].weekOf)! : week;
    if (week >= latest) {
      await this.prisma.scheduleTask.update({
        where: { id },
        data: { actualStart: start ? new Date(start) : null, actualFinish: finish ? new Date(finish) : null, remaining, remainingFrom: remaining ? new Date(resume) : null },
      });
    }
    await this.refresh(id, task.parentId);
    await this.plans.recalc(task.projectCode);
    return update;
  }

  /** Figures of a sent or approved week stay as they were read and approved. */
  async assertOpen(project: string, week: string) {
    const r = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: project, weekOf: new Date(week) } }, select: { status: true } });
    if (r && (r.status === 'SUBMITTED' || r.status === 'APPROVED')) throw new ConflictException('Báo cáo tuần này đã gửi duyệt nên không sửa số liệu được nữa.');
  }

  /** A line's own latest figure; a công trình with hạng mục takes their weighted average. */
  private async refresh(taskId: string, parentId: string | null) {
    const latest = await this.prisma.progressUpdate.findFirst({ where: { taskId }, orderBy: { weekOf: 'desc' }, select: { percent: true } });
    await this.prisma.scheduleTask.update({ where: { id: taskId }, data: { progress: latest?.percent ?? 0 } });
    if (!parentId) return;
    const kids = await this.prisma.scheduleTask.findMany({ where: { parentId } });
    const plans = kids.map((k) => ({ k, w: weightOf({ id: k.id, startsOn: day(k.startsOn), endsOn: day(k.endsOn), weight: k.weight === null ? null : Number(k.weight), milestone: k.milestone }) }));
    const total = plans.reduce((s, p) => s + p.w, 0);
    const value = total ? Math.round(plans.reduce((s, p) => s + p.w * p.k.progress, 0) / total) : Math.round(kids.reduce((s, k) => s + k.progress, 0) / (kids.length || 1));
    await this.prisma.scheduleTask.update({ where: { id: parentId }, data: { progress: value } });
  }

}
