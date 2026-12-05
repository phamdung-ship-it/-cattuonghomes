import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, code, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { ApprovalsService } from './approvals.service';
import { validToken } from './matrix';

class TierDto {
  @IsOptional() @IsInt() @Min(0) maxAmount?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1000) maxPercent?: number | null;
  @IsOptional() @IsBoolean() eitherLimit?: boolean;
  @IsArray() @ArrayMinSize(1, { message: 'Mỗi bậc cần ít nhất một bước duyệt.' }) @IsString({ each: true }) steps!: string[];
}

/** «Cài đặt ủy quyền»: whoever sits in `standIn` may decide this rule's steps waiting on `seat`, as well as its own holder. */
class StandInDto {
  @IsString() @Length(1, 20) seat!: string;
  @IsString() @Length(1, 20) standIn!: string;
}

class RuleFields {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) percentBase?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
  /** The whole ladder, replaced at once: tiers only make sense in order. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => TierDto) tiers?: TierDto[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => StandInDto) standIns?: StandInDto[];
}

class CreateRule extends RuleFields {
  @Transform(code) @Matches(/^[A-Z][A-Z0-9_]{1,39}$/, { message: 'Mã loại chứng từ: chữ in hoa, số, gạch dưới, VD: PAYMENT.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
}

class UpdateRule extends RuleFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
}

class Simulation {
  @IsString() ruleCode!: string;
  @IsInt() @Min(0) amount!: number;
  @IsOptional() @IsNumber() percent?: number | null;
  @IsOptional() @IsString() preparerPosition?: string | null;
}

const INCLUDE = { tiers: { orderBy: { sortOrder: 'asc' as const } }, standIns: { select: { positionCode: true, standInCode: true }, orderBy: [{ positionCode: 'asc' as const }, { standInCode: 'asc' as const }] } };

/** Điều 4 as data. Changing it does not move documents already sent (their steps are copied). */
@Controller('approval-rules')
export class ApprovalRulesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery) {
    const where = { active: boolParam(q.active), ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim().toUpperCase() } }, { name: { contains: q.q.trim(), mode: 'insensitive' as const } }] }) };
    return paged(this.prisma.approvalRule.findMany({ where, include: INCLUDE, ...pageArgs(q, ['code', 'name'], 'code:asc', 'code') }), this.prisma.approvalRule.count({ where }));
  }

  @Get(':code')
  @UseGuards(AccessTokenGuard)
  async get(@Param('code') ruleCode: string) {
    const rule = await this.prisma.approvalRule.findUnique({ where: { code: ruleCode }, include: INCLUDE });
    if (!rule) throw new NotFoundException('Không tìm thấy loại chứng từ.');
    return rule;
  }

  @Post()
  @Need('system.approvalRules')
  async create(@Body(body(CreateRule)) { tiers, standIns, ...dto }: CreateRule) {
    const data = await this.tiers(tiers);
    const lent = await this.standIns(standIns);
    return this.prisma.approvalRule
      .create({ data: { ...dto, tiers: data && { create: data }, standIns: lent && { create: lent } }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã loại chứng từ đã có.' }));
  }

  @Patch(':code')
  @Need('system.approvalRules')
  async update(@Param('code') ruleCode: string, @Body(body(UpdateRule)) { tiers, standIns, ...dto }: UpdateRule) {
    const data = await this.tiers(tiers);
    const lent = await this.standIns(standIns);
    return this.prisma.approvalRule
      .update({ where: { code: ruleCode }, data: { ...dto, tiers: data && { deleteMany: {}, create: data }, standIns: lent && { deleteMany: {}, create: lent } }, include: INCLUDE })
      .catch((e) => friendlyWriteError(e));
  }

  @Delete(':code')
  @Need('system.approvalRules')
  async remove(@Param('code') ruleCode: string) {
    await this.prisma.approvalRule.delete({ where: { code: ruleCode } })
      .catch((e) => friendlyWriteError(e, { inUse: 'Đã có hồ sơ duyệt theo loại này nên không xoá được. Hãy chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }

  /** Who would sign a document of this kind and amount, for checking the matrix before using it. */
  @Post('simulate')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  simulate(@Body(body(Simulation)) dto: Simulation, @Req() req: AuthedRequest) {
    return this.approvals.plan({ ...dto, createdById: dto.preparerPosition ? undefined : req.auth.sub });
  }

  private async standIns(list?: StandInDto[]) {
    if (!list) return undefined;
    const seats = await this.approvals.seats();
    for (const l of list) {
      if (!seats.has(l.seat) || !seats.has(l.standIn)) throw new BadRequestException(`«${seats.has(l.seat) ? l.standIn : l.seat}» không phải vị trí hợp lệ.`);
      if (l.seat === l.standIn) throw new BadRequestException('Người thay thế phải là vị trí khác với vị trí được thay.');
    }
    return [...new Map(list.map((l) => [`${l.seat}|${l.standIn}`, { positionCode: l.seat, standInCode: l.standIn }])).values()];
  }

  private async tiers(tiers?: TierDto[]) {
    if (!tiers) return undefined;
    const seats = await this.approvals.seats();
    let lastAmount = -1;
    let lastPercent = -1;
    for (const [i, t] of tiers.entries()) {
      // Tiers are tried top-down, so a smaller limit below a bigger one is never reached.
      if (t.maxAmount != null) {
        if (t.maxAmount <= lastAmount) throw new BadRequestException(`Bậc ${i + 1}: số tiền phải lớn hơn bậc trên, nếu không bậc này không bao giờ được dùng.`);
        lastAmount = t.maxAmount;
      }
      if (t.maxPercent != null) {
        if (t.maxPercent <= lastPercent) throw new BadRequestException(`Bậc ${i + 1}: tỷ lệ % phải lớn hơn bậc trên, nếu không bậc này không bao giờ được dùng.`);
        lastPercent = t.maxPercent;
      }
      const bad = t.steps.find((s) => !validToken(s, seats));
      if (bad) throw new BadRequestException(`Bậc ${i + 1}: «${bad}» không phải vị trí hay cấp duyệt hợp lệ.`);
      if (t.maxAmount == null && t.maxPercent == null && i < tiers.length - 1) throw new BadRequestException(`Bậc ${i + 1} không có giới hạn nên các bậc sau không bao giờ được dùng.`);
    }
    return tiers.map((t, sortOrder) => ({ sortOrder, maxAmount: t.maxAmount ?? null, maxPercent: t.maxPercent ?? null, eitherLimit: t.eitherLimit ?? false, steps: t.steps }));
  }
}
