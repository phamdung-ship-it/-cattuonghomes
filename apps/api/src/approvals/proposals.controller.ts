import { BadRequestException, Body, Controller, Get, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { ApprovalsService } from './approvals.service';

export const PROPOSAL_RULE = 'PROPOSAL';

class ProposalDto {
  @Transform(trim) @IsString() @Length(1, 100) department!: string;
  @IsString() @Length(1, 50) approverSeat!: string;
  @Transform(trim) @IsString() @Length(5, 4000) content!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) executor?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1e15) amount?: number;
  @IsOptional() @IsISO8601({ strict: true }) plannedOn?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) url?: string;
}

/**
 * A request for a decision that fits no other paper (a policy, a one-off matter): its maker names who decides,
 * and it then runs through the same approval engine, inbox and notifications as every other document.
 */
@Controller('proposals')
@UseGuards(AccessTokenGuard)
export class ProposalsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  /** Seats that may approve, with who sits in them today, so the maker picks a person and the engine keeps the seat. */
  @Get('approvers')
  async approvers() {
    const today = new Date(vnDay(new Date()));
    const seats = await this.prisma.position.findMany({
      where: { active: true, approvalRole: 'APPROVE', unit: { inBlock: true } },
      orderBy: { sortOrder: 'asc' },
      select: { code: true, title: true, department: true, holders: { where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } }, select: { user: { select: { fullName: true } } } } },
    });
    return seats.filter((s) => s.holders.length).map((s) => ({ seat: s.code, title: s.title, department: s.department, names: s.holders.map((h) => h.user.fullName) }));
  }

  @Post()
  async create(@Body(body(ProposalDto)) dto: ProposalDto, @Req() req: AuthedRequest) {
    const seat = await this.prisma.position.findUnique({ where: { code: dto.approverSeat }, select: { title: true, active: true, approvalRole: true } });
    if (!seat?.active || seat.approvalRole !== 'APPROVE') throw new BadRequestException('Người phê duyệt phải giữ một vị trí có thẩm quyền duyệt.');
    if (req.auth.positions.includes(dto.approverSeat)) throw new BadRequestException('Không tự phê duyệt đề xuất của mình; chọn người khác.');
    // The rule has no tiers, the maker names the step; it only has to exist for the request to hang from.
    await this.prisma.approvalRule.upsert({ where: { code: PROPOSAL_RULE }, create: { code: PROPOSAL_RULE, name: 'Đề xuất phê duyệt' }, update: {} });
    const n = await this.prisma.approvalRequest.count({ where: { ruleCode: PROPOSAL_RULE } });
    const docRef = `DX-${vnDay(new Date()).slice(0, 4)}-${String(n + 1).padStart(4, '0')}`;
    const request = await this.approvals.submit({
      ruleCode: PROPOSAL_RULE, docRef, title: `Đề xuất: ${dto.content.replace(/\s+/g, ' ').slice(0, 120)}`, amount: dto.amount ?? 0, createdById: req.auth.sub,
      payload: { proposal: { department: dto.department, content: dto.content, executor: dto.executor ?? '', plannedOn: dto.plannedOn ?? null, note: dto.note ?? '', url: dto.url ?? '' } },
      steps: [{ token: dto.approverSeat, positionCode: dto.approverSeat, label: seat.title, check: false }],
    });
    return { id: request.id, docRef };
  }
}
