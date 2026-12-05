import { Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { ApprovalStatus, type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { approvalDue, dueAtOf } from './due';
import { isGroupStep } from './matrix';

const SPEND_KIND = { CONTRACT_PAYMENT: 'Thanh toán hợp đồng', ADVANCE: 'Tạm ứng', SETTLEMENT: 'Hoàn ứng', EXPENSE: 'Chi phí' } as const;
import { ApprovalsService, decidingSeats, waitingOnSeats } from './approvals.service';

class Decision {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

const LIST_INCLUDE = {
  rule: { select: { code: true, name: true } },
  createdBy: { select: { id: true, fullName: true, employeeCode: true } },
  steps: { where: { status: 'PENDING' as const }, orderBy: { order: 'asc' as const }, select: { label: true, positionCode: true, token: true } },
} as const;

/**
 * The approval centre. Documents arrive here from the subsystems through ApprovalsService.submit;
 * this controller only lists, shows and decides them.
 */
@Controller('approvals')
@UseGuards(AccessTokenGuard)
export class ApprovalsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  /** box=waiting: waiting for one of my seats · mine: sent by me · all: everything, for those who oversee. */
  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const me = req.auth.sub;
    let scope: Prisma.ApprovalRequestWhereInput;
    if (q.box === 'mine') scope = { createdById: me };
    else if (q.box === 'all' && can(req.auth, 'approval.viewAll')) scope = {};
    else if (q.box === 'all') scope = { OR: [{ createdById: me }, { steps: { some: { decidedById: me } } }] };
    else {
      const seats = await this.auth.positionsOf(me);
      scope = { status: 'PENDING', createdById: { not: me }, ...waitingOnSeats(seats, undefined, await this.approvals.standInsOf(seats)) };
    }
    const where: Prisma.ApprovalRequestWhereInput = { AND: [scope, searchWhere(q.q), { status: { in: listParam(q.status, Object.values(ApprovalStatus)) }, ruleCode: { in: q.rule?.split(',') }, ...(q.project && { projectCode: { in: q.project.split(',') } }) }] };
    const page = await paged(
      this.prisma.approvalRequest.findMany({ where, omit: { search: true }, include: LIST_INCLUDE, ...pageArgs(q, ['createdAt', 'amount', 'title'], 'createdAt:desc') }),
      this.prisma.approvalRequest.count({ where }),
    );
    // The mock-up's «Hạn» and «Điểm cần lưu ý»: the step's due day and what the requester asks to be weighed.
    return {
      ...page,
      items: page.items.map(({ payload, ...r }) => {
        const p = payload as { override?: string | null; dto?: { override?: string }; blockers?: string[] };
        const why = p.override ?? p.dto?.override ?? null;
        // A group step refuses an approval without the number of its basis document, so the list asks for it first.
        const needsBasis = !!r.steps[0] && isGroupStep(r.steps[0].token);
        return { ...r, due: approvalDue(r.ruleCode, r.createdAt, payload), dueAt: dueAtOf(payload), needsBasis, note: [why, p.blockers?.length ? `Đang vướng: ${p.blockers.join('; ')}` : null].filter(Boolean).join('. ') || null };
      }),
    };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const request = await this.approvals.get(id);
    if (!request) throw new NotFoundException('Không tìm thấy hồ sơ duyệt.');
    const seats = await this.auth.positionsOf(req.auth.sub);
    const reach = decidingSeats(seats, request.ruleCode, await this.approvals.standInsOf(seats));
    const involved = request.createdById === req.auth.sub || request.steps.some((s) => s.decidedById === req.auth.sub || reach.includes(s.positionCode));
    if (!involved && !can(req.auth, 'approval.viewAll')) throw new NotFoundException('Không tìm thấy hồ sơ duyệt.');
    const current = request.status === 'PENDING' ? request.steps[request.currentStep] : undefined;
    const mine = request.createdById === req.auth.sub;
    return { ...request, mine, canDecide: !!current && reach.includes(current.positionCode) && !mine, content: await this.content(request) };
  }

  /**
   * What is being approved, read from the record behind the request: an approver decides on the spend, the
   * date or the exception itself, so it comes first on the page and the steps after.
   */
  private async content(r: { id: string; ruleCode: string; payload: Prisma.JsonValue; amount: Prisma.Decimal }): Promise<{ facts: [string, string][]; files: { id: string; name: string }[] }> {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const money = (v: unknown) => `${Number(v).toLocaleString('vi-VN')} đ`;
    const date = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 10).split('-').reverse().join('/') : '—');
    const facts: [string, string][] = [];
    let files: { id: string; name: string }[] = [];
    if (typeof p.spendId === 'string') {
      const s = await this.prisma.spendRequest.findUnique({ where: { id: p.spendId }, include: { budgetLine: { select: { name: true } } } });
      if (s) {
        const contract = s.contractId ? await this.prisma.contract.findUnique({ where: { id: s.contractId }, select: { number: true, name: true } }) : null;
        facts.push(['Loại', SPEND_KIND[s.kind]], ['Nội dung', s.purpose], ['Người nhận', s.payee], ...(s.bankAccount ? [['Tài khoản nhận', s.bankAccount] as [string, string]] : []),
          ['Số tiền', money(s.amount)], ['Cần chi ngày', date(s.dueOn)], ...(contract ? [['Hợp đồng', `${contract.number ?? ''} · ${contract.name}`] as [string, string]] : []),
          ...(s.budgetLine ? [['Dòng ngân sách', s.budgetLine.name] as [string, string]] : []), ...(s.overBudget ? [['Vượt ngân sách', s.overReason ?? 'Có'] as [string, string]] : []));
        files = await this.prisma.storedFile.findMany({ where: { ownerType: 'spend', ownerId: s.id, latest: true, deletedAt: null }, select: { id: true, name: true } });
      }
    } else if (Array.isArray(p.lineIds)) {
      const lines = await this.prisma.budgetLine.findMany({ where: { id: { in: p.lineIds as string[] } }, select: { name: true, amount: true, pendingAmount: true } });
      for (const l of lines) facts.push([l.name, `${money(l.amount)} → ${money(l.pendingAmount ?? l.amount)}`]);
    } else if (p.dto && typeof p.dto === 'object') {
      const d = p.dto as Record<string, string>;
      facts.push(['Gói · vị trí', `${d.lotCode} · ${d.location}`], ['Công tác', d.activity ?? ''], ...(Array.isArray(p.blockers) ? [['Đang vướng', (p.blockers as string[]).join('; ')] as [string, string]] : []), ['Lý do xin ngoại lệ', d.override ?? '']);
    } else if (p.proposal && typeof p.proposal === 'object') {
      const d = p.proposal as Record<string, string | null>;
      facts.push(['Bộ phận đề xuất', d.department ?? ''], ['Nội dung', d.content ?? ''], ...(d.executor ? [['Đơn vị thực hiện', d.executor] as [string, string]] : []),
        ...(Number(r.amount) ? [['Số tiền', money(r.amount)] as [string, string]] : []),
        ...(d.plannedOn ? [['Dự kiến thực hiện', date(d.plannedOn)] as [string, string]] : []), ...(d.note ? [['Ghi chú', d.note] as [string, string]] : []), ...(d.url ? [['Đường dẫn', d.url] as [string, string]] : []));
      files = await this.prisma.storedFile.findMany({ where: { ownerType: 'proposal', ownerId: r.id, latest: true, deletedAt: null }, select: { id: true, name: true } });
    } else if (p.t1On) {
      facts.push(['Ngày bắt đầu mới', date(p.t1On)], ...(typeof p.milestones === 'number' ? [['Mốc dịch ngày', String(p.milestones)] as [string, string]] : []));
      const moved = (p.tasks as { moved?: number } | undefined)?.moved;
      if (typeof moved === 'number') facts.push(['Việc đổi ngày', String(moved)]);
    }
    if (typeof p.reason === 'string' && p.reason) facts.push(['Lý do', p.reason]);
    return { facts, files };
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(body(Decision)) dto: Decision, @Req() req: AuthedRequest) {
    return this.approvals.decide(id, req.auth.sub, true, dto.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body(body(Decision)) dto: Decision, @Req() req: AuthedRequest) {
    return this.approvals.decide(id, req.auth.sub, false, dto.note);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.approvals.cancel(id, req.auth.sub);
  }
}
