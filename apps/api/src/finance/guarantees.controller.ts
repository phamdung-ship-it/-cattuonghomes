import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { GuaranteeKind, Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

const KINDS: GuaranteeKind[] = ['ADVANCE', 'PERFORMANCE', 'WARRANTY', 'BUYER', 'OTHER'];
/** A guarantee is chased this long before it lapses, so it can be extended or claimed in time. */
export const GUARANTEE_NOTICE_DAYS = 30;

class Fields {
  @IsOptional() @IsIn(KINDS) kind?: GuaranteeKind;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 80) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) bank?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) party?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) expiresOn?: string;
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'RELEASED']) status?: 'ACTIVE' | 'RELEASED';
  @IsOptional() @IsDateString({ strict: true }) releasedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}
class Create extends Fields {
  @IsIn(KINDS) declare kind: GuaranteeKind;
  @Transform(trim) @IsString() @Length(1, 80) declare number: string;
  @Transform(trim) @IsString() @Length(1, 200) declare bank: string;
  @Transform(trim) @IsString() @Length(1, 300) declare party: string;
  @IsNumberString({ no_symbols: true }) declare amount: string;
  @IsDateString({ strict: true }) declare expiresOn: string;
}

/** FI-05: bank guarantees from contractors (advance, performance, warranty) and for home buyers, with their expiry. */
@Controller('finance/guarantees')
export class GuaranteesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash')
  async list(@Query('kind') kind: string | undefined, @Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const soon = addDays(today, GUARANTEE_NOTICE_DAYS);
    const rows = await this.prisma.guarantee.findMany({
      where: { ...(kind && KINDS.includes(kind as GuaranteeKind) && { kind: kind as GuaranteeKind }), ...(project && { projectCode: project }) },
      orderBy: [{ status: 'asc' }, { expiresOn: 'asc' }],
    });
    const contracts = new Map((await this.prisma.contract.findMany({ where: { id: { in: rows.map((r) => r.contractId).filter((x): x is string => !!x) } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    const items = rows.map((g) => {
      const exp = day(g.expiresOn)!;
      const state = g.status === 'RELEASED' ? 'released' : exp < today ? 'expired' : exp <= soon ? 'soon' : 'active';
      return { ...g, amount: g.amount.toFixed(0), issuedOn: day(g.issuedOn), expiresOn: exp, releasedOn: day(g.releasedOn), contract: g.contractId ? contracts.get(g.contractId) ?? null : null, state };
    });
    const sum = (xs: typeof items) => xs.reduce((s, x) => s + BigInt(x.amount), 0n).toString();
    const live = items.filter((i) => i.state !== 'released');
    return {
      items, canEdit: can(req.auth, 'fin.cash'),
      totals: { active: sum(live), activeCount: live.length, soon: sum(live.filter((i) => i.state === 'soon')), soonCount: live.filter((i) => i.state === 'soon').length, expired: sum(live.filter((i) => i.state === 'expired')), expiredCount: live.filter((i) => i.state === 'expired').length },
    };
  }

  @Post()
  @Need('fin.cash')
  async create(@Body(body(Create)) dto: Create) {
    return this.prisma.guarantee.create({ data: await this.data(dto) as Prisma.GuaranteeUncheckedCreateInput }).catch(this.duplicate);
  }

  @Patch(':id')
  @Need('fin.cash')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(Fields)) dto: Fields) {
    if (!(await this.prisma.guarantee.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy bảo lãnh.');
    return this.prisma.guarantee.update({ where: { id }, data: await this.data(dto) }).catch(this.duplicate);
  }

  @Delete(':id')
  @Need('fin.cash')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.guarantee.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy bảo lãnh.'); });
    return { ok: true };
  }

  private duplicate = (e: { code?: string }) => {
    if (e.code === 'P2002') throw new BadRequestException('Ngân hàng này đã có thư bảo lãnh cùng số.');
    throw e;
  };

  /** A guarantee tied to a contract takes the contract's project. */
  private async data(d: Fields) {
    let projectCode = d.projectCode === undefined ? undefined : d.projectCode || null;
    if (d.contractId) {
      const c = await this.prisma.contract.findUnique({ where: { id: d.contractId }, select: { projectCode: true } });
      if (!c) throw new BadRequestException('Không tìm thấy hợp đồng.');
      projectCode = c.projectCode;
    }
    const released = d.status === 'RELEASED';
    return {
      ...d, projectCode, contractId: d.contractId === undefined ? undefined : d.contractId || null,
      issuedOn: d.issuedOn === undefined ? undefined : d.issuedOn ? new Date(d.issuedOn) : null,
      expiresOn: d.expiresOn ? new Date(d.expiresOn) : undefined,
      releasedOn: d.status === undefined ? undefined : released ? new Date(d.releasedOn ?? vnDay(new Date())) : null,
    };
  }
}
