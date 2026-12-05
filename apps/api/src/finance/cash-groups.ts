import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { CASH_CATEGORIES } from './cash.controller';
import { OUT_GROUP } from './plans';

/** Actual receipts and payments are put in these groups by kind (plans.ts), so they must keep their names. */
const ACTUAL_GROUPS = new Set<string>(['Thu bán hàng', 'Thu tiền đặt cọc', 'Giải ngân vay', 'Trả nợ vay', ...Object.values(OUT_GROUP)]);

/** The groups a plan line may be put in, in the catalogue's order; with `all`, stopped ones too (reports still show them). */
export async function cashGroups(db: Pick<PrismaClient, 'cashFlowGroup'>, direction: 'IN' | 'OUT', all = false): Promise<string[]> {
  const rows = await db.cashFlowGroup.findMany({ where: { direction, ...(!all && { active: true }) }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { name: true } });
  return rows.map((r) => r.name);
}

/** Pay rules whose plan lines are paid straight from the approved plan, without a request of their own going to approval. */
export const STRAIGHT_RULES = ['OPERATING', 'TAX', 'LOAN_PRINCIPAL'];
export const PAY_RULES = [...STRAIGHT_RULES, 'WORK'] as const;

/** The pay rule of an outgoing group by its name, or null for an ordinary group. */
export async function payRuleOf(db: Pick<PrismaClient, 'cashFlowGroup'>, name: string | null | undefined): Promise<string | null> {
  if (!name) return null;
  return (await db.cashFlowGroup.findFirst({ where: { direction: 'OUT', name }, select: { payRule: true } }))?.payRule ?? null;
}

export async function checkCashGroup(db: Pick<PrismaClient, 'cashFlowGroup'>, direction: 'IN' | 'OUT', name: string) {
  if (!(await db.cashFlowGroup.findFirst({ where: { direction, name, active: true } }))) throw new BadRequestException(direction === 'IN' ? 'Chọn nhóm thu trong danh mục.' : 'Chọn nhóm chi trong danh mục.');
}

/** The list the app had fixed; a new install starts from it (the migration does the same on running servers). */
export async function seedCashFlowGroups(db: Pick<PrismaClient, 'cashFlowGroup'>) {
  for (const direction of ['IN', 'OUT'] as const) {
    for (const [i, name] of CASH_CATEGORIES[direction].entries()) {
      const code = `${direction === 'IN' ? 'CI' : 'CO'}-${String(i + 1).padStart(2, '0')}`;
      await db.cashFlowGroup.upsert({ where: { code }, create: { code, name, direction, sortOrder: i + 1, search: searchText(code, name) }, update: {} });
    }
  }
}

class GroupFields {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) parentCode?: string | null;
  @IsOptional() @IsIn([...PAY_RULES, null]) payRule?: string | null;
}

class CreateGroup extends GroupFields {
  @Transform(trim) @Matches(/^[A-Z0-9_.-]{2,20}$/, { message: 'Mã nhóm gồm chữ in hoa, số, «-», «_», từ 2 đến 20 ký tự.' }) code!: string;
  @IsIn(['IN', 'OUT']) direction!: 'IN' | 'OUT';
  @Transform(trim) @IsString() @Length(2, 120) declare name: string;
}

/** FIN-14 «Danh mục» tab «Nhóm dòng tiền» of the Khối's app: add, rename, stop, delete what nothing uses. */
@Controller('finance/cash-groups')
export class CashGroupsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  // L27 02/12: the shared catalogue shows the groups to every module; writing still needs fin.budget.
  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const direction = listParam(q.direction, ['IN', 'OUT'] as const);
    const where = { ...searchWhere(q.q), ...(direction && { direction: { in: direction } }), ...(q.active === 'true' ? { active: true } : q.active === 'false' ? { active: false } : {}) };
    const page = await paged(this.prisma.cashFlowGroup.findMany({ where, ...pageArgs(q, ['code', 'name', 'direction', 'sortOrder'], 'sortOrder:asc', 'code') }), this.prisma.cashFlowGroup.count({ where }));
    const used = new Set((await this.prisma.cashPlanLine.groupBy({ by: ['category'], where: { category: { in: page.items.map((g) => g.name) } } })).map((g) => g.category));
    return { ...page, items: page.items.map((g) => ({ ...g, used: used.has(g.name) || ACTUAL_GROUPS.has(g.name) })), canEdit: can(req.auth, 'fin.budget') };
  }

  @Post()
  @Need('fin.budget')
  async create(@Body(body(CreateGroup)) dto: CreateGroup) {
    const parent = dto.parentCode ? await this.prisma.cashFlowGroup.findUnique({ where: { code: dto.parentCode } }) : null;
    if (dto.parentCode && (!parent || parent.direction !== dto.direction)) throw new BadRequestException('Nhóm cha phải là nhóm cùng chiều thu hoặc chi trong danh mục.');
    // A child group pays as its parent does unless told otherwise (HTQT walked the tree for this).
    return this.prisma.cashFlowGroup.create({ data: { ...dto, parentCode: dto.parentCode || null, payRule: dto.payRule === undefined ? parent?.payRule ?? null : dto.payRule, search: searchText(dto.code, dto.name) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã hoặc tên nhóm đã có trong danh mục.' }));
  }

  @Patch(':id')
  @Need('fin.budget')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(GroupFields)) dto: GroupFields) {
    const g = await this.prisma.cashFlowGroup.findUniqueOrThrow({ where: { id } }).catch((e) => friendlyWriteError(e));
    if (dto.name !== undefined && dto.name !== g.name && (await this.inUse(g.name))) throw new ConflictException('Nhóm đã có dòng kế hoạch hoặc số thực tế: không đổi tên được, chỉ ngưng dùng.');
    return this.prisma.cashFlowGroup.update({ where: { id }, data: { ...dto, search: searchText(g.code, dto.name ?? g.name) } })
      .catch((e) => friendlyWriteError(e, { unique: 'Tên nhóm đã có trong danh mục.' }));
  }

  @Delete(':id')
  @Need('fin.budget')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const g = await this.prisma.cashFlowGroup.findUniqueOrThrow({ where: { id } }).catch((e) => friendlyWriteError(e));
    if (await this.inUse(g.name)) throw new ConflictException('Nhóm đã có dòng kế hoạch hoặc số thực tế: không xoá được, hãy ngưng dùng.');
    await this.prisma.cashFlowGroup.delete({ where: { id } });
    return { ok: true };
  }

  private async inUse(name: string) {
    return ACTUAL_GROUPS.has(name) || !!(await this.prisma.cashPlanLine.findFirst({ where: { category: name }, select: { id: true } }));
  }
}
