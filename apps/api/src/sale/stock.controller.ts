import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import type { Prisma, SaleLegalLevel } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { costsOf, GROUP_LABEL, GROUPS, LEGAL_LABEL } from './ban';
import { nextCode, UNIT_STATUS_LABEL } from './common';
import { settingOf } from './products.controller';
import { SaleRepairsController } from './repairs.controller';

const LEVELS: SaleLegalLevel[] = ['READY', 'READY_NOTED', 'NOT_READY'];
export const OCCUPANCY: Record<string, string> = { EMPTY: 'Trống', TENANT: 'Người thuê theo hợp đồng', OWNER: 'Người của chủ đầu tư', UNAUTHORIZED: 'Người ở không có hợp đồng' };

class GroupDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds!: string[];
  @IsIn(GROUPS) group!: string;
}

class LegalDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds!: string[];
  @IsIn(LEVELS) level!: SaleLegalLevel;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class CostDto {
  @IsInt() @Min(1) @Max(1_000_000_000_000) cost!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) note?: string;
}

class SurveyDto {
  @IsUUID() unitId!: string;
  @IsDateString({ strict: true }) surveyedOn!: string;
  @IsIn(Object.keys(OCCUPANCY)) occupancy!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) occupant?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) damage?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) electricity?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) water?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class MissingDto {
  @Transform(trim) @IsString() @Length(2, 300) item!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) units?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) party?: string;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsOptional() @IsDateString({ strict: true }) doneOn?: string | null;
}

class HandoverDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsDateString({ strict: true }) handedOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) decisionNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) fromParty?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => MissingDto) missing?: MissingDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));
type Missing = { item: string; units: string; party: string; dueOn: string; doneOn: string | null };

/**
 * QT-01 for Ban projects: Pháp chế's answer per unit at three levels, the group A–D set by the Giám đốc Ban, the cost price
 * (sent only to whoever holds sale.cost), the condition sheet with photos and meter readings, the stock handover record
 * with what is missing and by when, and the start-of-quarter review.
 */
@Controller('sale/stock')
export class SaleStockController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('units')
  @Need('sale.view')
  async units(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    if (!q.project) throw new BadRequestException('Chọn dự án.');
    const groups = listParam(q.group, GROUPS);
    const levels = listParam(q.legal, LEVELS);
    const unanswered = !!q.legal?.split(',').includes('NONE');
    const where: Prisma.SaleUnitWhereInput = {
      projectCode: q.project, ...searchWhere(q.q), ...(groups && { group: { in: groups } }),
      ...((levels || unanswered) && { OR: [...(levels ? [{ legalLevel: { in: levels } }] : []), ...(unanswered ? [{ legalLevel: null }] : [])] }),
      ...(q.review === 'true' && { reviewDue: true }),
    };
    const page = await paged(this.prisma.saleUnit.findMany({ where, include: { surveys: { orderBy: { surveyedOn: 'desc' }, take: 1 } }, ...pageArgs(q, ['code', 'block', 'group?', 'status'], 'code:asc') }), this.prisma.saleUnit.count({ where }));
    const seeCost = can(req.auth, 'sale.cost', 'sale.cost.view');
    const costs = seeCost ? await costsOf(this.prisma, page.items.map((u) => u.id)) : new Map<string, bigint>();
    const repairs = seeCost ? await SaleRepairsController.unitCosts(this.prisma, page.items.map((u) => u.id)) : new Map<string, bigint>();
    const photos = await this.photos(page.items.flatMap((u) => u.surveys.map((s) => s.id)));
    const counts = await this.prisma.saleUnit.groupBy({ by: ['group'], where: { projectCode: q.project }, _count: true });
    const s = await settingOf(this.prisma, q.project);
    return {
      ...page,
      items: page.items.map((u) => {
        const last = u.surveys[0];
        return {
          id: u.id, code: u.code, block: u.block, floor: u.floor, kind: u.kind, area: num(u.floorArea) ?? num(u.landArea), status: u.status, statusLabel: UNIT_STATUS_LABEL[u.status], leasedTo: u.leasedTo,
          group: u.group, groupLabel: u.group ? GROUP_LABEL[u.group] : null, legalLevel: u.legalLevel, legalLabel: u.legalLevel ? LEGAL_LABEL[u.legalLevel] : null, legalNote: u.legalNote, legalAt: u.legalAt, reviewDue: u.reviewDue,
          ...(seeCost && { cost: costs.has(u.id) ? costs.get(u.id)!.toString() : null, repairCost: (repairs.get(u.id) ?? 0n).toString() }),
          survey: last ? { id: last.id, surveyedOn: day(last.surveyedOn), occupancy: OCCUPANCY[last.occupancy] ?? last.occupancy, photos: photos.get(last.id) ?? 0 } : null,
        };
      }),
      groups: counts.map((c) => ({ group: c.group, count: c._count })),
      owner: s.owner, surveyPhotos: s.surveyPhotos,
      can: { group: can(req.auth, 'sale.ban'), legal: can(req.auth, 'sale.launch'), seeCost, cost: can(req.auth, 'sale.cost'), survey: can(req.auth, 'sale.survey') },
    };
  }

  /** Step 5: the Giám đốc Ban sorts units into groups, in bulk; looking again after a cancellation ends here too. */
  @Post('units/group')
  @Need('sale.ban')
  async group(@Body(body(GroupDto)) dto: GroupDto) {
    const r = await this.prisma.saleUnit.updateMany({ where: { id: { in: dto.unitIds } }, data: { group: dto.group, reviewDue: false } });
    return { changed: r.count };
  }

  /** Step 4: only Pháp chế answers; a unit not found ready is locked for holds and leases. */
  @Post('units/legal')
  @Need('sale.launch')
  async legal(@Body(body(LegalDto)) dto: LegalDto, @Req() req: AuthedRequest) {
    if (dto.level !== 'READY' && !dto.note) throw new BadRequestException(dto.level === 'NOT_READY' ? 'Ghi việc cần làm để đủ điều kiện.' : 'Ghi lưu ý.');
    const r = await this.prisma.saleUnit.updateMany({ where: { id: { in: dto.unitIds } }, data: { legalLevel: dto.level, legalNote: dto.note ?? '', legalById: req.auth.sub, legalAt: new Date() } });
    return { changed: r.count };
  }

  @Put('units/:id/cost')
  @Need('sale.cost')
  async setCost(@Param('id', ParseUUIDPipe) id: string, @Body(body(CostDto)) dto: CostDto, @Req() req: AuthedRequest) {
    await this.unit(id);
    const data = { cost: dto.cost, note: dto.note ?? '', updatedById: req.auth.sub };
    await this.prisma.saleUnitCost.upsert({ where: { unitId: id }, create: { unitId: id, ...data }, update: data });
    return { cost: String(dto.cost) };
  }

  @Delete('units/:id/cost')
  @Need('sale.cost')
  async dropCost(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.unit(id);
    if (u.status !== 'NOT_LAUNCHED' && u.status !== 'LEASED' && u.status !== 'BLOCKED') throw new ConflictException('Sản phẩm đã mở bán; sửa giá vốn thay vì xoá.');
    await this.prisma.saleUnitCost.deleteMany({ where: { unitId: id } });
    return { ok: true };
  }

  @Get('units/:id/surveys')
  @Need('sale.view')
  async surveys(@Param('id', ParseUUIDPipe) id: string) {
    await this.unit(id);
    const rows = await this.prisma.saleUnitSurvey.findMany({ where: { unitId: id }, orderBy: { surveyedOn: 'desc' } });
    const photos = await this.photos(rows.map((r) => r.id));
    return rows.map((r) => this.surveyView(r, photos.get(r.id) ?? 0));
  }

  @Post('surveys')
  @Need('sale.survey')
  async addSurvey(@Body(body(SurveyDto)) dto: SurveyDto, @Req() req: AuthedRequest) {
    await this.unit(dto.unitId);
    if (dto.surveyedOn > vnDay(new Date())) throw new BadRequestException('Ngày khảo sát không được sau hôm nay.');
    return this.surveyView(await this.prisma.saleUnitSurvey.create({ data: { ...this.survey(dto), unitId: dto.unitId, createdById: req.auth.sub } }), 0);
  }

  @Patch('surveys/:id')
  @Need('sale.survey')
  async editSurvey(@Param('id', ParseUUIDPipe) id: string, @Body(body(SurveyDto)) dto: SurveyDto) {
    const s = await this.findSurvey(id);
    if (dto.unitId !== s.unitId) throw new BadRequestException('Không chuyển phiếu sang sản phẩm khác.');
    if (dto.surveyedOn > vnDay(new Date())) throw new BadRequestException('Ngày khảo sát không được sau hôm nay.');
    const photos = await this.photos([id]);
    return this.surveyView(await this.prisma.saleUnitSurvey.update({ where: { id }, data: this.survey(dto) }), photos.get(id) ?? 0);
  }

  @Delete('surveys/:id')
  @Need('sale.survey')
  async dropSurvey(@Param('id', ParseUUIDPipe) id: string) {
    await this.findSurvey(id);
    if ((await this.photos([id])).get(id)) throw new ConflictException('Phiếu đã có ảnh; xoá ảnh trước khi xoá phiếu.');
    await this.prisma.saleUnitSurvey.delete({ where: { id } });
    return { ok: true };
  }

  @Get('handovers')
  @Need('sale.view')
  async handovers(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where: Prisma.SaleStockHandoverWhereInput = { ...(q.project && { projectCode: q.project }), ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { decisionNo: { contains: q.q.trim(), mode: 'insensitive' } }] }) };
    const page = await paged(this.prisma.saleStockHandover.findMany({ where, ...pageArgs(q, ['code', 'handedOn'], 'handedOn:desc') }), this.prisma.saleStockHandover.count({ where }));
    return { ...page, items: page.items.map((h) => this.handoverView(h)), canEdit: can(req.auth, 'sale.ban') };
  }

  @Get('handovers/:id')
  @Need('sale.view')
  async handover(@Param('id', ParseUUIDPipe) id: string) {
    return this.handoverView(await this.findHandover(id));
  }

  @Post('handovers')
  @Need('sale.ban')
  async addHandover(@Body(body(HandoverDto)) dto: HandoverDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: dto.projectCode } }))) throw new NotFoundException('Không có dự án này.');
    const code = await nextCode(this.prisma.saleStockHandover, 'BBTK');
    const unitCount = await this.prisma.saleUnit.count({ where: { projectCode: dto.projectCode } });
    return this.handoverView(await this.prisma.saleStockHandover.create({ data: { ...this.handoverData(dto), code, projectCode: dto.projectCode, unitCount, createdById: req.auth.sub } }));
  }

  @Patch('handovers/:id')
  @Need('sale.ban')
  async editHandover(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandoverDto)) dto: HandoverDto) {
    const h = await this.findHandover(id);
    if (dto.projectCode !== h.projectCode) throw new BadRequestException('Không chuyển biên bản sang dự án khác.');
    return this.handoverView(await this.prisma.saleStockHandover.update({ where: { id }, data: this.handoverData(dto) }));
  }

  @Delete('handovers/:id')
  @Need('sale.ban')
  async dropHandover(@Param('id', ParseUUIDPipe) id: string) {
    await this.findHandover(id);
    if (await this.prisma.storedFile.count({ where: { ownerType: 'salestock', ownerId: id, deletedAt: null } })) throw new ConflictException('Biên bản đã có bản ký đính kèm, không xoá được.');
    await this.prisma.saleStockHandover.delete({ where: { id } });
    return { ok: true };
  }

  /**
   * Step 7, at the start of each quarter: group C units nobody has held for the project's idle days are offered for group D,
   * and units back from a cancellation or liquidation wait for their group and price to be looked at again.
   */
  @Get('review')
  @Need('sale.view')
  async review(@Query('project') project: string) {
    if (!project) throw new BadRequestException('Chọn dự án.');
    const s = await settingOf(this.prisma, project);
    const since = new Date(`${addDays(vnDay(new Date()), -s.reviewIdleDays)}T00:00:00+07:00`);
    const units = await this.prisma.saleUnit.findMany({
      where: { projectCode: project, status: { in: ['AVAILABLE', 'NOT_LAUNCHED', 'LEASED'] }, OR: [{ reviewDue: true }, { group: 'C', createdAt: { lt: since }, bookings: { none: { createdAt: { gte: since } } } }] },
      orderBy: { code: 'asc' }, take: 500,
    });
    return {
      idleDays: s.reviewIdleDays,
      items: units.map((u) => ({
        id: u.id, code: u.code, block: u.block, kind: u.kind, statusLabel: UNIT_STATUS_LABEL[u.status], group: u.group, groupLabel: u.group ? GROUP_LABEL[u.group] : null,
        suggest: u.reviewDue ? null : 'D', reason: u.reviewDue ? 'Quay lại bảng hàng sau hủy cọc hoặc thanh lý: xem lại nhóm và giá' : `Nhóm C, không có giữ chỗ trong ${s.reviewIdleDays} ngày`,
      })),
    };
  }

  private async photos(surveyIds: string[]) {
    if (!surveyIds.length) return new Map<string, number>();
    const rows = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'salesurvey', ownerId: { in: surveyIds }, latest: true, deletedAt: null }, _count: true });
    return new Map(rows.map((r) => [r.ownerId, r._count]));
  }

  private survey(dto: SurveyDto) {
    return { surveyedOn: new Date(dto.surveyedOn), occupancy: dto.occupancy, occupant: dto.occupant ?? '', damage: dto.damage ?? '', electricity: dto.electricity ?? null, water: dto.water ?? null, note: dto.note ?? '' };
  }

  private surveyView(s: { id: string; unitId: string; surveyedOn: Date; occupancy: string; occupant: string; damage: string; electricity: unknown; water: unknown; note: string; createdAt: Date }, photos: number) {
    return { ...s, surveyedOn: day(s.surveyedOn), occupancyLabel: OCCUPANCY[s.occupancy] ?? s.occupancy, electricity: num(s.electricity as never), water: num(s.water as never), photos };
  }

  private handoverData(dto: HandoverDto) {
    const missing: Missing[] = (dto.missing ?? []).map((m) => ({ item: m.item, units: m.units ?? '', party: m.party ?? '', dueOn: m.dueOn, doneOn: m.doneOn ?? null }));
    return { handedOn: new Date(dto.handedOn), decisionNo: dto.decisionNo ?? '', fromParty: dto.fromParty ?? '', missing, note: dto.note ?? '' };
  }

  private handoverView(h: { handedOn: Date; missing: unknown } & Record<string, unknown>) {
    const missing = (h.missing ?? []) as Missing[];
    const today = vnDay(new Date());
    return { ...h, handedOn: day(h.handedOn), missing, open: missing.filter((m) => !m.doneOn).length, late: missing.filter((m) => !m.doneOn && m.dueOn < today).length };
  }

  private async unit(id: string) {
    const u = await this.prisma.saleUnit.findUnique({ where: { id } });
    if (!u) throw new NotFoundException('Không tìm thấy sản phẩm.');
    return u;
  }

  private async findSurvey(id: string) {
    const s = await this.prisma.saleUnitSurvey.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy phiếu hiện trạng.');
    return s;
  }

  private async findHandover(id: string) {
    const h = await this.prisma.saleStockHandover.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không tìm thấy biên bản.');
    return h;
  }
}
