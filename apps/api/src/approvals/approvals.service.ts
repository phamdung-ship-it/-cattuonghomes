import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { searchText } from '@home/server-kit';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import type { ApprovalRequest, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { isGroupStep, pickTier, planSteps, type PlannedStep, type Seat } from './matrix';

/** Điều 4: the split check looks back this far for the same partner and package. */
const SPLIT_WINDOW_DAYS = 30;

/** dac-ta KD §12.2: «TP/Giám đốc Khối» approve these, so the Giám đốc Khối may decide a step waiting on Trưởng phòng Kinh doanh. */
const SALE_STAND_IN_RULES = ['SALE_NOTICE', 'SALE_COLLECT_PLAN', 'SALE_CUSTOMER_NOTICE', 'SALE_CONTRACT_SIGN', 'SALE_APPENDIX', 'SALE_HANDOVER_NOTICE', 'SALE_REFUND', 'SALE_TERMINATION'];
const STAND_IN: Record<string, string> = { 'HOME-BOD-01': 'HOME-SAL-01' };
const standIns = (seats: string[]) => seats.flatMap((s) => (STAND_IN[s] ? [STAND_IN[s]] : []));

/** A stand-in named in the matrix: whoever sits in `standInCode` may decide this rule's steps waiting on `positionCode`, next to its own holder. */
export type StandIn = { ruleCode: string; positionCode: string; standInCode: string };

/** The seats a person decides with on a request of this rule. */
export const decidingSeats = (seats: string[], ruleCode: string, lent: StandIn[] = []) => [
  ...seats,
  ...(SALE_STAND_IN_RULES.includes(ruleCode) ? standIns(seats) : []),
  ...lent.filter((l) => l.ruleCode === ruleCode).map((l) => l.positionCode),
];

/** Requests whose current step waits on one of these seats (stand-ins included). */
export function waitingOnSeats(seats: string[], check?: boolean, lent: StandIn[] = []): Prisma.ApprovalRequestWhereInput {
  const step = (codes: string[]) => ({ steps: { some: { status: 'PENDING' as const, positionCode: { in: codes }, ...(check === undefined ? {} : { check }) } } });
  const extra = standIns(seats);
  const ors: Prisma.ApprovalRequestWhereInput[] = [step(seats)];
  if (extra.length) ors.push({ ruleCode: { in: SALE_STAND_IN_RULES }, ...step(extra) });
  for (const l of lent) ors.push({ ruleCode: l.ruleCode, ...step([l.positionCode]) });
  return ors.length > 1 ? { OR: ors } : ors[0]!;
}

export interface Submission {
  ruleCode: string;
  docRef: string;
  title: string;
  /** Including VAT, whole đồng. */
  amount: number;
  percent?: number | null;
  link?: string;
  projectCode?: string | null;
  partnerKey?: string | null;
  packageCode?: string | null;
  createdById: string;
  /** The seat the document is prepared in; defaults to the preparer's first seat. */
  preparerPosition?: string | null;
  /** What the subsystem needs to act once it is approved. */
  payload?: Prisma.InputJsonValue;
  /** Steps named by the maker (a proposal to a chosen approver) instead of the matrix's tiers. */
  steps?: PlannedStep[];
}

/** Runs when the last step approves; throwing stops the approval and tells the approver why. */
export type OnApproved = (request: ApprovalRequest) => Promise<void>;

export interface Plan {
  ruledAmount: number;
  earlier: number;
  steps: PlannedStep[];
}

/**
 * The approval engine every subsystem sends its documents through (PF-02, Quy chế tài chính
 * Điều 4–5). Who may sign is checked here, against the seats the person holds at this moment, not
 * against the screen or the token issued at sign-in.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /** Several subsystems may share a rule (MARKETING: campaigns and spending); each handler skips requests not its own. */
  private readonly handlers = new Map<string, OnApproved[]>();

  /** A subsystem whose document does something once approved (a start order, a new T1) registers it here. */
  onApproved(ruleCode: string, handler: OnApproved) {
    this.handlers.set(ruleCode, [...(this.handlers.get(ruleCode) ?? []), handler]);
  }

  /** What the given seats may decide besides their own steps, as the matrix names it. */
  standInsOf(seats: string[]): Promise<StandIn[]> {
    return seats.length ? this.prisma.approvalStandIn.findMany({ where: { standInCode: { in: seats } }, select: { ruleCode: true, positionCode: true, standInCode: true } }) : Promise.resolve([]);
  }

  async seats(): Promise<Map<string, Seat>> {
    const rows = await this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true, reportsTo: true } });
    return new Map(rows.map((r) => [r.code, r]));
  }

  /** What a document would go through, without sending it. Also used to try out the matrix. */
  async plan(s: Omit<Submission, 'docRef' | 'title' | 'createdById'> & { createdById?: string }, now = new Date()): Promise<Plan> {
    const rule = await this.prisma.approvalRule.findUnique({ where: { code: s.ruleCode }, include: { tiers: { orderBy: { sortOrder: 'asc' } } } });
    if (!rule?.active) throw new BadRequestException('Loại chứng từ này chưa có trong ma trận phê duyệt.');
    let earlier = 0;
    if (s.partnerKey && s.packageCode) {
      const sum = await this.prisma.approvalRequest.aggregate({
        where: { ruleCode: s.ruleCode, partnerKey: s.partnerKey, packageCode: s.packageCode, status: { in: ['PENDING', 'APPROVED'] }, createdAt: { gte: new Date(now.getTime() - SPLIT_WINDOW_DAYS * 86_400_000) } },
        _sum: { amount: true },
      });
      earlier = Number(sum._sum.amount ?? 0);
    }
    const ruledAmount = s.amount + earlier;
    const percent = s.percent ?? null;
    const tier = pickTier(rule.tiers.map((t) => ({ ...t, maxAmount: t.maxAmount === null ? null : Number(t.maxAmount), maxPercent: t.maxPercent === null ? null : Number(t.maxPercent) })), ruledAmount, percent);
    if (!tier) throw new BadRequestException('Ma trận chưa có bậc duyệt cho giá trị này.');
    const own = s.createdById ? await this.auth.positionsOf(s.createdById, now) : [];
    const preparer = s.preparerPosition ? [s.preparerPosition, ...own.filter((p) => p !== s.preparerPosition)] : own;
    const steps = planSteps(tier.steps, preparer, await this.seats());
    if (typeof steps === 'string') throw new BadRequestException(steps);
    return { ruledAmount, earlier, steps };
  }

  async submit(s: Submission, now = new Date()) {
    if (s.preparerPosition && !(await this.auth.positionsOf(s.createdById, now)).includes(s.preparerPosition)) {
      throw new ForbiddenException('Bạn không giữ vị trí lập chứng từ này.');
    }
    const plan = s.steps?.length ? { ruledAmount: s.amount, earlier: 0, steps: s.steps } : await this.plan(s, now);
    const request = await this.prisma.approvalRequest.create({
      data: {
        ruleCode: s.ruleCode,
        docRef: s.docRef,
        title: s.title,
        link: s.link,
        amount: s.amount,
        percent: s.percent ?? null,
        ruledAmount: plan.ruledAmount,
        projectCode: s.projectCode ?? null,
        partnerKey: s.partnerKey ?? null,
        packageCode: s.packageCode ?? null,
        createdById: s.createdById,
        preparerPosition: s.preparerPosition ?? null,
        payload: s.payload ?? {},
        search: searchText(s.title, s.docRef),
        steps: { create: plan.steps.map((p, order) => ({ ...p, order, status: order === 0 ? 'PENDING' : 'WAITING' })) },
      },
      include: { steps: { orderBy: { order: 'asc' } } },
    });
    await this.tellNext(request.id, request.title, request.ruleCode, plan.steps[0]!.positionCode);
    return request;
  }

  async decide(id: string, userId: string, approve: boolean, note?: string, now = new Date()) {
    const request = await this.prisma.approvalRequest.findUnique({ where: { id }, include: { steps: { orderBy: { order: 'asc' } } } });
    if (!request) throw new NotFoundException('Không tìm thấy hồ sơ duyệt.');
    if (request.status !== 'PENDING') throw new ConflictException('Hồ sơ này đã xong, không còn chờ duyệt.');
    const step = request.steps[request.currentStep]!;
    const own = await this.auth.positionsOf(userId, now);
    const seats = decidingSeats(own, request.ruleCode, await this.standInsOf(own));

    if (!seats.includes(step.positionCode)) throw new ForbiddenException(`Bước này cần ${step.label} duyệt.`);
    if (request.createdById === userId) throw new ForbiddenException('Người lập không được tự duyệt chứng từ của mình.');
    const seat = await this.prisma.position.findUnique({ where: { code: step.positionCode }, select: { title: true, approvalRole: true } });
    if (seat?.approvalRole === 'NEVER') throw new ForbiddenException(`${seat.title} không có thẩm quyền phê duyệt.`);
    if (seat?.approvalRole === 'CHECK_ONLY' && !step.check) throw new ForbiddenException(`${seat.title} chỉ kiểm soát, không phê duyệt.`);
    if (!isGroupStep(step.token) && request.steps.some((s) => s.order < step.order && s.decidedById === userId)) {
      throw new ForbiddenException('Một người không duyệt hai bước của cùng một hồ sơ.');
    }
    if (isGroupStep(step.token) && approve && !note?.trim()) {
      throw new BadRequestException('Bước Tập đoàn cần ghi số văn bản thẩm định hoặc nghị quyết làm căn cứ.');
    }
    if (!approve && !note?.trim()) throw new BadRequestException('Hãy ghi lý do từ chối.');
    await this.checkDelegationLimit(userId, step.positionCode, Number(request.amount), now);

    const last = request.currentStep === request.steps.length - 1;
    const done = !approve || last;
    // Acted on before the approval is recorded: if the data moved on meanwhile, the approver sees why it cannot go through.
    if (approve && last) for (const handler of this.handlers.get(request.ruleCode) ?? []) await handler(request);
    await this.prisma.$transaction(async (tx) => {
      // Two people in the same seat may press at once; only the first one counts.
      const moved = await tx.approvalRequest.updateMany({
        where: { id, status: 'PENDING', currentStep: request.currentStep },
        data: done ? { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: now } : { currentStep: request.currentStep + 1 },
      });
      if (!moved.count) throw new ConflictException('Hồ sơ vừa được người khác xử lý, hãy tải lại.');
      await tx.approvalStep.update({ where: { id: step.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: userId, decidedAt: now, note: note?.trim() || null } });
      if (!done) await tx.approvalStep.update({ where: { requestId_order: { requestId: id, order: step.order + 1 } }, data: { status: 'PENDING' } });
    });

    if (done) {
      await this.notifications.notify([request.createdById], {
        title: approve ? `Đã duyệt: ${request.title}` : `Bị từ chối: ${request.title}`,
        body: approve ? undefined : note?.trim(),
        link: `/phe-duyet/${id}`,
      });
    } else {
      const next = request.steps[request.currentStep + 1]!;
      await this.tellNext(id, request.title, request.ruleCode, next.positionCode);
      // The maker follows each step, not only the end (customer log 02/12: nothing arrived after the initialling step).
      await this.notifications.notify([request.createdById], { title: `${step.label} đã duyệt: ${request.title}`, body: `Chờ ${next.label}`, link: `/phe-duyet/${id}` });
    }
    return this.get(id);
  }

  async cancel(id: string, userId: string) {
    const before = await this.prisma.approvalRequest.findUnique({ where: { id }, include: { steps: true } });
    const moved = await this.prisma.approvalRequest.updateMany({ where: { id, createdById: userId, status: 'PENDING' }, data: { status: 'CANCELLED', decidedAt: new Date() } });
    if (!moved.count) throw new ConflictException('Chỉ người lập rút được hồ sơ đang chờ duyệt.');
    const asked = before?.steps.find((s) => s.order === before.currentStep);
    if (asked) await this.notifications.notify(await this.holdersOf(before!.ruleCode, asked.positionCode), { title: `Đã rút, không cần duyệt nữa: ${before!.title}`, link: `/phe-duyet/${id}` });
    return this.get(id);
  }

  /** Who a pending request waits on, and whether this person can decide that step now. */
  async waitingOn(id: string | null, userId: string, seats: string[]) {
    if (!id) return null;
    const r = await this.prisma.approvalRequest.findUnique({ where: { id }, select: { status: true, ruleCode: true, currentStep: true, createdById: true, steps: { orderBy: { order: 'asc' }, select: { label: true, positionCode: true } } } });
    const step = r?.status === 'PENDING' ? r.steps[r.currentStep] : undefined;
    return step ? { label: step.label, canDecide: decidingSeats(seats, r!.ruleCode, await this.standInsOf(seats)).includes(step.positionCode) && r!.createdById !== userId } : null;
  }

  get(id: string) {
    return this.prisma.approvalRequest.findUnique({
      where: { id },
      omit: { search: true },
      include: {
        rule: { select: { code: true, name: true, percentBase: true } },
        createdBy: { select: { id: true, fullName: true, employeeCode: true } },
        steps: { orderBy: { order: 'asc' }, include: { decidedBy: { select: { id: true, fullName: true, employeeCode: true } } } },
      },
    });
  }

  /** Điều 5.2–5.3: someone sitting in a seat only by delegation signs up to the delegation's limit. */
  private async checkDelegationLimit(userId: string, positionCode: string, amount: number, now: Date) {
    const holds = await this.prisma.positionHolder.findMany({ where: { userId, positionCode } });
    const today = vnDay(now);
    if (holds.some((h) => h.startsOn.toISOString().slice(0, 10) <= today && (!h.endsOn || h.endsOn.toISOString().slice(0, 10) >= today))) return;
    const lent = await this.prisma.delegation.findMany({ where: { toUserId: userId, positionCode, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } } });
    if (lent.length && lent.every((d) => d.maxAmount !== null && amount > Number(d.maxAmount))) {
      throw new ForbiddenException('Khoản này vượt hạn mức ủy quyền của bạn.');
    }
  }

  /** The seat's holders and, for this rule, the seats the matrix names to stand in for it. */
  private async holdersOf(ruleCode: string, positionCode: string) {
    const lent = await this.prisma.approvalStandIn.findMany({ where: { ruleCode, positionCode }, select: { standInCode: true } });
    const lists = await Promise.all([positionCode, ...lent.map((l) => l.standInCode)].map((c) => this.notifications.holdersOf(c)));
    return [...new Set(lists.flat())];
  }

  private async tellNext(id: string, title: string, ruleCode: string, positionCode: string) {
    await this.notifications.notify(await this.holdersOf(ruleCode, positionCode), { title: `Chờ bạn duyệt: ${title}`, link: `/phe-duyet/${id}` });
  }
}
