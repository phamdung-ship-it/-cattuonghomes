import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { MaterialDelivery } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { SIGNER } from './site-logs.controller';

/**
 * Stand-in for the Khối's material standard table (MD-16) until it is handed over: one test sample set
 * per `per` units delivered. Replace these rows with MD-16; nothing else reads the numbers.
 */
export const MATERIALS = [
  { code: 'BT', name: 'Bê tông thương phẩm', unit: 'm³', per: 100, standard: 'TCVN 4453:1995' },
  { code: 'THEP', name: 'Thép xây dựng', unit: 'tấn', per: 50, standard: 'TCVN 1651:2018' },
  { code: 'XM', name: 'Xi măng', unit: 'tấn', per: 50, standard: 'TCVN 2682:2020' },
  { code: 'CAT', name: 'Cát xây dựng', unit: 'm³', per: 200, standard: 'TCVN 7570:2006' },
  { code: 'DA', name: 'Đá dăm', unit: 'm³', per: 200, standard: 'TCVN 7570:2006' },
  { code: 'GACH', name: 'Gạch xây', unit: 'viên', per: 100_000, standard: 'TCVN 6477:2016' },
] as const;
const CODES = MATERIALS.map((m) => m.code);

/** Every delivery needs at least one sample set, then one more for each started `per` units. */
export const samplesNeeded = (material: string, quantity: number) => {
  const m = MATERIALS.find((x) => x.code === material);
  return m ? Math.max(1, Math.ceil(quantity / m.per)) : 0;
};

class MaterialFields {
  @IsOptional() @IsString() @Length(1, 20) lotCode?: string;
  @IsOptional() @IsIn(CODES) material?: string;
  @IsOptional() @IsNumberString() quantity?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) supplier?: string;
  @IsOptional() @IsDateString() deliveredOn?: string;
  @IsOptional() @IsInt() @Min(0) samplesTaken?: number;
  @IsOptional() @IsInt() @Min(0) samplesPassed?: number;
  @IsOptional() @IsInt() @Min(0) samplesFailed?: number;
}

class CreateMaterial extends MaterialFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) declare lotCode: string;
  @IsIn(CODES) declare material: string;
  @IsNumberString() declare quantity: string;
  @Transform(trim) @IsString() @Length(1, 200) declare supplier: string;
  @IsDateString() declare deliveredOn: string;
}

class ReturnDto {
  @Transform(trim) @IsString() @Length(1, 1000) reason!: string;
}

const link = (m: Pick<MaterialDelivery, 'id' | 'projectCode'>) => `/vat-lieu?project=${m.projectCode}&open=${m.id}`;

/** CL-05: material deliveries, their certificates and samples, confirmed by the supervisor. */
@Controller('materials')
export class MaterialsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('standards')
  @UseGuards(AccessTokenGuard)
  standards() {
    return MATERIALS;
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const rows = await this.prisma.materialDelivery.findMany({ where: { projectCode: project ?? '' }, orderBy: { number: 'desc' } });
    const ids = [...new Set(rows.flatMap((r) => [r.createdById, r.confirmedById].filter((x): x is string => !!x)))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return rows.map(({ search: _, ...r }) => ({
      ...r, quantity: r.quantity.toString(), deliveredOn: day(r.deliveredOn)!, needed: samplesNeeded(r.material, Number(r.quantity)), failed: r.samplesFailed > 0,
      createdBy: people.get(r.createdById) ?? '', confirmedBy: r.confirmedById ? people.get(r.confirmedById) ?? '' : null,
    }));
  }

  @Post()
  @Need('pm.site')
  async create(@Body(body(CreateMaterial)) dto: CreateMaterial, @Req() req: AuthedRequest) {
    await this.checkLot(dto.projectCode, dto.lotCode);
    this.checkSamples(dto);
    const last = await this.prisma.materialDelivery.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const m = MATERIALS.find((x) => x.code === dto.material)!;
    const made = await this.prisma.materialDelivery.create({
      data: {
        projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, lotCode: dto.lotCode, material: dto.material, quantity: dto.quantity, unit: m.unit,
        supplier: dto.supplier, deliveredOn: new Date(dto.deliveredOn), samplesTaken: dto.samplesTaken ?? 0, samplesPassed: dto.samplesPassed ?? 0, samplesFailed: dto.samplesFailed ?? 0,
        createdById: req.auth.sub, search: searchText(m.name, dto.supplier, dto.lotCode),
      },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có lô vật liệu khác cùng số; gửi lại.', inUse: 'Không tìm thấy dự án.' }));
    await this.notifySupervisor(made, 0, req.auth.sub, true);
    return made;
  }

  /** A returned delivery goes back to the supervisor once it is corrected. */
  @Patch(':id')
  @Need('pm.site')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(MaterialFields)) dto: MaterialFields, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status === 'CONFIRMED') throw new ConflictException('Lô vật liệu đã được xác nhận, không sửa được.');
    if (dto.lotCode) await this.checkLot(cur.projectCode, dto.lotCode);
    // Unset DTO fields are own properties holding undefined; spread as is they would blank the current values.
    const next = { ...cur, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as typeof cur;
    this.checkSamples(next);
    const m = MATERIALS.find((x) => x.code === next.material)!;
    const saved = await this.prisma.materialDelivery.update({
      where: { id },
      data: { ...dto, ...(dto.deliveredOn && { deliveredOn: new Date(dto.deliveredOn) }), unit: m.unit, status: 'PENDING', search: searchText(m.name, next.supplier, next.lotCode) },
    });
    await this.notifySupervisor(saved, cur.samplesFailed, req.auth.sub, cur.status === 'RETURNED');
    return saved;
  }

  @Delete(':id')
  @Need('pm.site')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status === 'CONFIRMED') throw new ConflictException('Lô vật liệu đã được xác nhận, không xoá được.');
    await this.prisma.materialDelivery.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/confirm')
  @Need('pm.site.sign')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'PENDING') throw new ConflictException('Lô vật liệu không ở trạng thái chờ xác nhận.');
    if (cur.createdById === req.auth.sub) throw new ForbiddenException('Người ghi lô vật liệu không tự xác nhận.');
    if (cur.samplesFailed > 0) throw new ConflictException('Lô có mẫu không đạt; trả lại nhà thầu thay vì xác nhận.');
    const needed = samplesNeeded(cur.material, Number(cur.quantity));
    if (cur.samplesTaken < needed) throw new ConflictException(`Cần lấy ${needed} tổ mẫu, mới lấy ${cur.samplesTaken}.`);
    if (!(await this.prisma.storedFile.count({ where: { ownerType: 'material', ownerId: id, deletedAt: null } }))) throw new BadRequestException('Chưa có chứng chỉ vật liệu đính kèm.');
    const saved = await this.prisma.materialDelivery.update({ where: { id }, data: { status: 'CONFIRMED', reason: '', confirmedById: req.auth.sub, confirmedAt: new Date() } });
    await this.tell(saved, [saved.createdById].filter((u) => u !== req.auth.sub), 'đã được xác nhận');
    return saved;
  }

  @Post(':id/return')
  @Need('pm.site.sign')
  async giveBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'PENDING') throw new ConflictException('Lô vật liệu không ở trạng thái chờ xác nhận.');
    const saved = await this.prisma.materialDelivery.update({ where: { id }, data: { status: 'RETURNED', reason: dto.reason, confirmedById: req.auth.sub, confirmedAt: new Date() } });
    await this.tell(saved, [saved.createdById].filter((u) => u !== req.auth.sub), `bị trả lại: ${dto.reason}`);
    return saved;
  }

  /** A newly failed sample reaches the supervisor seat at once; the row stays flagged while any sample failed. */
  private async notifySupervisor(m: MaterialDelivery, failedBefore: number, by: string, submitted: boolean) {
    const failedNow = m.samplesFailed > failedBefore;
    if (!failedNow && !submitted) return;
    const users = (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== by);
    await this.tell(m, users, failedNow ? `có ${m.samplesFailed} tổ mẫu không đạt` : 'chờ xác nhận');
  }

  private async tell(m: MaterialDelivery, users: string[], what: string) {
    const name = MATERIALS.find((x) => x.code === m.material)?.name ?? m.material;
    await this.notifications.notify(users, { title: `Vật liệu số ${m.number} · ${m.lotCode} ${what}`, body: `${name} · ${m.supplier} · ${day(m.deliveredOn)!.split('-').reverse().join('/')}`, link: link(m) });
  }

  private checkSamples(m: { samplesTaken?: number; samplesPassed?: number; samplesFailed?: number }) {
    if ((m.samplesPassed ?? 0) + (m.samplesFailed ?? 0) > (m.samplesTaken ?? 0)) throw new BadRequestException('Số mẫu đạt và không đạt vượt số mẫu đã lấy.');
  }

  private async checkLot(project: string, lot: string) {
    if (!(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: lot } } }))) throw new BadRequestException('Gói không có trong dự án.');
  }

  private async find(id: string) {
    const cur = await this.prisma.materialDelivery.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy lô vật liệu.');
    return cur;
  }
}
