import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

class DrawingFields {
  @IsOptional() @IsString() @Length(0, 20) lotCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 100) discipline?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CreateDrawing extends DrawingFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 60) code!: string;
  @Transform(trim) @IsString() @Length(1, 10) revision!: string;
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
  @Transform(trim) @IsString() @Length(1, 100) declare discipline: string;
}

class StatusDto {
  @IsIn(['ISSUED', 'CHANGE']) status!: 'ISSUED' | 'CHANGE';
}

/** TK-01: drawings by revision; only sheets PMO-03 released for construction reach the site (gate C-06). */
@Controller('drawings')
export class DrawingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string, @Query('issued') issued?: string) {
    const rows = await this.prisma.drawing.findMany({
      where: { projectCode: project ?? '', ...(issued === 'true' && { status: 'ISSUED' }) },
      orderBy: [{ code: 'asc' }, { createdAt: 'desc' }],
    });
    const files = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'drawing', ownerId: { in: rows.map((r) => r.id) }, deletedAt: null }, _count: true });
    const count = new Map(files.map((f) => [f.ownerId, f._count]));
    return rows.map((r) => ({ ...r, issuedOn: day(r.issuedOn), files: count.get(r.id) ?? 0 }));
  }

  /**
   * TK-02: two revisions of one sheet side by side, with the changes, acceptances and requests that cite each.
   * The impact is what the design changes on the newer one recorded; the files are not compared.
   */
  @Get('compare')
  @UseGuards(AccessTokenGuard)
  async compare(@Query('a', ParseUUIDPipe) a: string, @Query('b', ParseUUIDPipe) b: string) {
    const rows = await this.prisma.drawing.findMany({ where: { id: { in: [a, b] } }, orderBy: { createdAt: 'asc' } });
    if (rows.length !== 2 || rows[0]!.projectCode !== rows[1]!.projectCode || rows[0]!.code !== rows[1]!.code) throw new BadRequestException('Chọn hai phiên bản của cùng một bản vẽ.');
    const ids = rows.map((r) => r.id);
    const [changes, inspections, rfis, people] = await Promise.all([
      this.prisma.designChange.findMany({ where: { drawingIds: { hasSome: ids } }, orderBy: { number: 'asc' } }),
      this.prisma.inspection.findMany({ where: { drawingId: { in: ids } }, select: { id: true, number: true, drawingId: true, activity: true, location: true, status: true }, orderBy: { number: 'asc' } }),
      this.prisma.rfi.findMany({ where: { drawingId: { in: ids } }, select: { id: true, number: true, drawingId: true, question: true, status: true }, orderBy: { number: 'asc' } }),
      this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.issuedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    ]);
    const names = new Map(people.map((u) => [u.id, u.fullName]));
    const side = (r: (typeof rows)[number]) => ({
      ...r, issuedOn: day(r.issuedOn), issuedBy: r.issuedById ? names.get(r.issuedById) ?? '' : null,
      changes: changes.filter((c) => c.drawingIds.includes(r.id)).map((c) => ({ id: c.id, number: c.number, title: c.title, status: c.status, costImpact: c.costImpact.toFixed(0), scheduleDays: c.scheduleDays })),
      inspections: inspections.filter((i) => i.drawingId === r.id),
      rfis: rfis.filter((i) => i.drawingId === r.id),
    });
    const newer = side(rows[1]!);
    const counted = newer.changes.filter((c) => c.status === 'APPROVED' || c.status === 'PENDING');
    return {
      older: side(rows[0]!), newer,
      impact: { cost: counted.reduce((s, c) => s + BigInt(c.costImpact), 0n).toString(), days: counted.reduce((s, c) => s + c.scheduleDays, 0), changes: counted.length },
    };
  }

  @Post()
  @Need('pm.design')
  async create(@Body(body(CreateDrawing)) dto: CreateDrawing) {
    await this.checkLot(dto.projectCode, dto.lotCode);
    return this.prisma.drawing.create({ data: { ...dto, lotCode: dto.lotCode || null } }).catch((e) => friendlyWriteError(e, { unique: 'Bản vẽ này đã có phiên bản đó.', inUse: 'Không tìm thấy dự án.' }));
  }

  @Patch(':id')
  @Need('pm.design')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(DrawingFields)) dto: DrawingFields) {
    const cur = await this.find(id);
    await this.checkLot(cur.projectCode, dto.lotCode);
    return this.prisma.drawing.update({ where: { id }, data: { ...dto, ...(dto.lotCode !== undefined && { lotCode: dto.lotCode || null }) } });
  }

  /** Releasing a revision withdraws the earlier ones of the same sheet: the site sees one current sheet. */
  @Post(':id/status')
  @Need('pm.design')
  async status(@Param('id', ParseUUIDPipe) id: string, @Body(body(StatusDto)) dto: StatusDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status === 'SUPERSEDED') throw new ConflictException('Phiên bản này đã bị thay thế.');
    if (dto.status === 'ISSUED') {
      const files = await this.prisma.storedFile.count({ where: { ownerType: 'drawing', ownerId: id, deletedAt: null } });
      if (!files) throw new BadRequestException('Tải tệp bản vẽ lên trước khi phát hành.');
      const issued = await this.prisma.$transaction(async (tx) => {
        await tx.drawing.updateMany({ where: { projectCode: cur.projectCode, code: cur.code, id: { not: id }, status: { not: 'SUPERSEDED' } }, data: { status: 'SUPERSEDED' } });
        return tx.drawing.update({ where: { id }, data: { status: 'ISSUED', issuedOn: new Date(vnDay(new Date())), issuedById: req.auth.sub } });
      });
      // The site builds from the current sheet only, so it hears at once that a new one replaced it.
      await this.notifications.notify((await this.notifications.holdersWith('pm.site')).filter((u) => u !== req.auth.sub), { title: `Bản vẽ ${issued.code} bản ${issued.revision} đã phát hành thi công`, body: issued.name, link: `/ban-ve?project=${issued.projectCode}` });
      return issued;
    }
    return this.prisma.drawing.update({ where: { id }, data: { status: 'CHANGE' } });
  }

  @Delete(':id')
  @Need('pm.design')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được bản vẽ chưa phát hành.');
    await this.prisma.drawing.delete({ where: { id } });
    return { ok: true };
  }

  private async find(id: string) {
    const cur = await this.prisma.drawing.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy bản vẽ.');
    return cur;
  }

  private async checkLot(project: string, lot: string | null | undefined) {
    if (lot && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: lot } } }))) throw new BadRequestException('Gói không có trong dự án.');
  }
}
