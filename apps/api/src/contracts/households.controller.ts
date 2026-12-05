import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { markSensitive } from '../audit/audit.interceptor';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

const PAPERS = ['Đủ', 'Thiếu', 'Chưa có'] as const;

class HouseholdFields {
  @IsOptional() @IsUUID() planId?: string | null;
  @IsOptional() @IsBoolean() isOrganization?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) decisionRef?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) mapSheet?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) parcelNo?: string;
  // free text: land codes follow each decision's own list (LUC, ONT, CLN…).
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) landType?: string;
  @IsOptional() @IsNumberString() areaM2?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) planAmount?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) paidAmount?: string;
  @IsOptional() @IsDateString({ strict: true }) paidOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
  @IsOptional() @IsIn(PAPERS) papers?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
}
class CreateHousehold extends HouseholdFields {
  @IsInt() @Min(1) @Max(100000) householdNo!: number;
}

const stateOf = (plan: number, paid: number) => (paid <= 0 ? 'Chưa chi' : paid < plan ? 'Chi một phần' : 'Đã chi đủ');

/**
 * MN-72 «Bồi thường từng hộ» (user decision 30/11/2026): the register by household. Names are personal data: only
 * pm.dossier.private (the GPMB owner seats and leadership) sees them, everyone else sees the row without the name, and
 * each read that returns names is logged as a sensitive read for «Bảo vệ dữ liệu cá nhân».
 */
@Controller()
export class HouseholdsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('projects/:project/households')
  @Need('pm.menu.mn72', 'pm.legal', 'pm.dossier.private', 'pm.legal.view')
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    const named = can(req.auth, 'pm.dossier.private');
    if (named) markSensitive(req);
    const rows = await this.prisma.compensationHousehold.findMany({ where: { projectCode: project }, orderBy: { householdNo: 'asc' } });
    const items = rows.map((h) => {
      const plan = Number(h.planAmount), paid = Number(h.paidAmount);
      return {
        id: h.id, householdNo: h.householdNo, isOrganization: h.isOrganization, name: named ? h.name : null, planId: h.planId, decisionRef: h.decisionRef,
        mapSheet: h.mapSheet, parcelNo: h.parcelNo, landType: h.landType, areaM2: h.areaM2?.toString() ?? null, planAmount: h.planAmount.toFixed(0), paidAmount: h.paidAmount.toFixed(0),
        paidOn: day(h.paidOn), voucherNo: h.voucherNo, papers: h.papers, note: h.note, state: stateOf(plan, paid),
      };
    });
    const sum = (f: (x: (typeof items)[number]) => number) => items.reduce((t, x) => t + f(x), 0);
    return {
      named, canEdit: can(req.auth, 'pm.legal'), items,
      cards: { households: items.length, area: sum((x) => Number(x.areaM2 ?? 0)), plan: sum((x) => Number(x.planAmount)), paid: sum((x) => Number(x.paidAmount)), unpaid: items.filter((x) => x.state !== 'Đã chi đủ').length, missingPapers: items.filter((x) => x.papers !== 'Đủ').length },
    };
  }

  @Post('projects/:project/households')
  @Need('pm.legal')
  async create(@Param('project') project: string, @Body(body(CreateHousehold)) dto: CreateHousehold) {
    if (!dto.name) throw new BadRequestException('Nhập tên hộ hoặc tổ chức.');
    return this.prisma.compensationHousehold
      .create({ data: { ...this.fields(dto), projectCode: project, householdNo: dto.householdNo, name: dto.name }, select: { id: true } })
      .catch((e) => friendlyWriteError(e, { unique: `Đã có hộ số ${dto.householdNo} trong dự án này.` }));
  }

  @Patch('households/:id')
  @Need('pm.legal')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(HouseholdFields)) dto: HouseholdFields) {
    await this.find(id);
    return this.prisma.compensationHousehold.update({ where: { id }, data: this.fields(dto), select: { id: true } });
  }

  @Delete('households/:id')
  @Need('pm.legal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.find(id);
    await this.prisma.compensationHousehold.delete({ where: { id } });
    return { ok: true };
  }

  private async find(id: string) {
    const h = await this.prisma.compensationHousehold.findUnique({ where: { id }, select: { id: true } });
    if (!h) throw new NotFoundException('Không tìm thấy hộ này.');
    return h;
  }

  private fields(d: HouseholdFields) {
    return {
      ...(d.planId !== undefined && { planId: d.planId }), ...(d.isOrganization !== undefined && { isOrganization: d.isOrganization }), ...(d.name !== undefined && { name: d.name }),
      ...(d.decisionRef !== undefined && { decisionRef: d.decisionRef }), ...(d.mapSheet !== undefined && { mapSheet: d.mapSheet }), ...(d.parcelNo !== undefined && { parcelNo: d.parcelNo }),
      ...(d.landType !== undefined && { landType: d.landType }), ...(d.areaM2 !== undefined && { areaM2: d.areaM2 }), ...(d.planAmount !== undefined && { planAmount: d.planAmount }),
      ...(d.paidAmount !== undefined && { paidAmount: d.paidAmount }), ...(d.paidOn !== undefined && { paidOn: d.paidOn ? new Date(d.paidOn) : null }),
      ...(d.voucherNo !== undefined && { voucherNo: d.voucherNo }), ...(d.papers !== undefined && { papers: d.papers }), ...(d.note !== undefined && { note: d.note }),
    };
  }
}
