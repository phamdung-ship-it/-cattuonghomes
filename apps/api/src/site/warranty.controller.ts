import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { addMonths } from '../finance/rules';
import type { WarrantyClaim, WarrantySeverity } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day, ScheduleService } from '../schedule/schedule.service';
import { SIGNER } from './site-logs.controller';

/** Working days the contractor has to fix a claim. */
export const WARRANTY_DAYS: Record<WarrantySeverity, number> = { NORMAL: 7, URGENT: 2 };
/** A contract whose warranty ends this soon is shown first. */
const ENDING_DAYS = 30;

/** The same day n months later, or the month's last day when it has no such day (31/01 + 1 month = 28/02). */
export function warrantyEnd(from: string, months: number): string {
  const month = addMonths(from.slice(0, 7), months);
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(from.slice(8, 10)), last)).padStart(2, '0')}`;
}

class ClaimFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) location?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(1, 4000) description?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) reportedBy?: string;
}

class CreateClaim extends ClaimFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) lotCode!: string;
  @IsOptional() @IsIn(['NORMAL', 'URGENT']) severity?: WarrantySeverity;
  @Transform(trim) @IsString() @Length(1, 200) declare location: string;
  @Transform(lines) @IsString() @Length(1, 4000) declare description: string;
}

class CancelDto {
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
}

class ContractWarranty {
  @IsOptional() @IsInt() @Min(0) @Max(240) warrantyMonths?: number | null;
  @IsOptional() @IsDateString() handedOverOn?: string | null;
}

const link = (c: Pick<WarrantyClaim, 'id' | 'projectCode'>) => `/bao-hanh?project=${c.projectCode}&open=${c.id}`;

/** CL-10: warranty claims routed to the lot's contractor, and each contract's warranty end and retention release. */
@Controller('warranty')
export class WarrantyController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const today = vnDay(new Date());
    const rows = await this.prisma.warrantyClaim.findMany({ where: { projectCode: project ?? '' }, include: { contract: { select: { number: true, contractor: true } } }, orderBy: { number: 'desc' } });
    const ids = [...new Set(rows.map((r) => r.createdById))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return rows.map(({ search: _, ...r }) => ({
      ...r, dueOn: day(r.dueOn)!, overdue: (r.status === 'NEW' || r.status === 'SENT') && day(r.dueOn)! < today, dueToday: (r.status === 'NEW' || r.status === 'SENT') && day(r.dueOn) === today,
      createdBy: people.get(r.createdById) ?? '',
    }));
  }

  /** Construction contracts with their warranty end; the retention is released the day it ends. */
  @Get('contracts')
  @Need('pm.contracts.view')
  async contracts(@Query('project') project: string) {
    const today = vnDay(new Date());
    const rows = await this.prisma.contract.findMany({
      where: { projectCode: project ?? '', kind: 'CONSTRUCTION' },
      select: { id: true, number: true, name: true, lotCode: true, contractor: true, value: true, retentionRate: true, warrantyMonths: true, handedOverOn: true },
      orderBy: [{ lotCode: 'asc' }, { number: 'asc' }],
    });
    return rows.map((c) => {
      const handedOverOn = day(c.handedOverOn);
      const endsOn = handedOverOn && c.warrantyMonths !== null ? warrantyEnd(handedOverOn, c.warrantyMonths) : null;
      return {
        ...c, value: c.value.toString(), retentionRate: c.retentionRate === null ? null : Number(c.retentionRate), handedOverOn, endsOn, releaseOn: endsOn,
        retention: c.retentionRate === null ? null : Math.round((Number(c.value) * Number(c.retentionRate)) / 100),
        endingSoon: !!endsOn && endsOn >= today && endsOn <= addDays(today, ENDING_DAYS),
      };
    });
  }

  @Patch('contracts/:id')
  @Need('pm.contracts')
  async setContract(@Param('id', ParseUUIDPipe) id: string, @Body(body(ContractWarranty)) dto: ContractWarranty) {
    const c = await this.prisma.contract.findUnique({ where: { id }, select: { kind: true } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return this.prisma.contract.update({
      where: { id },
      data: { ...(dto.warrantyMonths !== undefined && { warrantyMonths: dto.warrantyMonths }), ...(dto.handedOverOn !== undefined && { handedOverOn: dto.handedOverOn ? new Date(dto.handedOverOn) : null }) },
      select: { id: true, warrantyMonths: true, handedOverOn: true },
    });
  }

  /**
   * Contractors have no accounts here, so the claim goes to the supervisor seat to pass on; it counts as sent
   * once the lot has a construction contract to name the contractor.
   */
  @Post()
  @Need('pm.site')
  async create(@Body(body(CreateClaim)) dto: CreateClaim, @Req() req: AuthedRequest) {
    if (!(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    const contract = await this.contractOf(dto.projectCode, dto.lotCode);
    const severity = dto.severity ?? 'NORMAL';
    const cal = await this.schedule.calendar(dto.projectCode);
    const last = await this.prisma.warrantyClaim.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const made = await this.prisma.warrantyClaim.create({
      data: {
        projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, lotCode: dto.lotCode, contractId: contract?.id ?? null, location: dto.location, description: dto.description,
        reportedBy: dto.reportedBy ?? '', severity, status: contract ? 'SENT' : 'NEW', dueOn: new Date(cal.add(cal.prev(vnDay(new Date())), WARRANTY_DAYS[severity])),
        createdById: req.auth.sub, search: searchText(dto.location, dto.description, dto.reportedBy, contract?.contractor),
      },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có yêu cầu khác cùng số; gửi lại.', inUse: 'Không tìm thấy dự án.' }));
    await this.tell(made, (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== req.auth.sub), contract ? `chuyển ${contract.contractor}` : 'chưa có nhà thầu của gói');
    return made;
  }

  @Patch(':id')
  @Need('pm.site')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ClaimFields)) dto: ClaimFields) {
    const cur = await this.find(id);
    if (cur.status === 'CLOSED' || cur.status === 'CANCELLED') throw new ConflictException('Yêu cầu đã đóng, không sửa được.');
    // Unset DTO fields are own properties holding undefined; spread as is they would blank the current values.
    const next = { ...cur, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as typeof cur;
    return this.prisma.warrantyClaim.update({ where: { id }, data: { ...dto, search: searchText(next.location, next.description, next.reportedBy) } });
  }

  @Delete(':id')
  @Need('pm.site')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    // Once the contractor has it, the claim belongs to the warranty record: it is cancelled with a reason instead.
    if (cur.status !== 'NEW') throw new ConflictException('Yêu cầu đã chuyển nhà thầu, hãy huỷ kèm lý do.');
    await this.prisma.warrantyClaim.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/cancel')
  @Need('pm.site')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(body(CancelDto)) dto: CancelDto) {
    const cur = await this.find(id);
    if (cur.status !== 'SENT') throw new ConflictException('Chỉ huỷ yêu cầu đang chờ nhà thầu sửa.');
    return this.prisma.warrantyClaim.update({ where: { id }, data: { status: 'CANCELLED', closedAt: new Date(), cancelReason: dto.reason } });
  }

  /** The lot got its contract after the claim was made: route it now. */
  @Post(':id/send')
  @Need('pm.site')
  async send(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'NEW') throw new ConflictException('Yêu cầu đã chuyển nhà thầu.');
    const contract = await this.contractOf(cur.projectCode, cur.lotCode);
    if (!contract) throw new ConflictException('Gói chưa có hợp đồng thi công để chuyển.');
    return this.prisma.warrantyClaim.update({ where: { id }, data: { status: 'SENT', contractId: contract.id } });
  }

  @Post(':id/fixed')
  @Need('pm.site')
  async fixed(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'SENT') throw new ConflictException('Chỉ ghi đã sửa cho yêu cầu đã chuyển nhà thầu.');
    const saved = await this.prisma.warrantyClaim.update({ where: { id }, data: { status: 'FIXED', fixedAt: new Date() } });
    await this.tell(saved, (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== req.auth.sub), 'đã sửa, chờ đóng');
    return saved;
  }

  /** The supervisor closes it once the fix is seen on site. */
  @Post(':id/close')
  @Need('pm.site.sign')
  async close(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'FIXED') throw new ConflictException('Chỉ đóng được yêu cầu đã sửa.');
    return this.prisma.warrantyClaim.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
  }

  private async tell(c: WarrantyClaim, users: string[], what: string) {
    await this.notifications.notify(users, { title: `Bảo hành số ${c.number} · ${c.lotCode} ${what}`, body: `${c.location}: ${c.description.slice(0, 200)}`, link: link(c) });
  }

  /** The lot's construction contract, the latest signed one first. */
  private contractOf(project: string, lot: string) {
    return this.prisma.contract.findFirst({ where: { projectCode: project, lotCode: lot, kind: 'CONSTRUCTION' }, orderBy: { signedOn: { sort: 'desc', nulls: 'last' } }, select: { id: true, contractor: true } });
  }

  private async find(id: string) {
    const cur = await this.prisma.warrantyClaim.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy yêu cầu bảo hành.');
    return cur;
  }
}
