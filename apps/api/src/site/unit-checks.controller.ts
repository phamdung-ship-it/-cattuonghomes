import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { HandoverDefect, HandoverUnit } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

const MAX_UNITS = 3000;

export type UnitStatus = 'UNCHECKED' | 'OPEN' | 'PASSED';

/** Open defects keep a unit back; it passes once every room is passed with nothing left open. */
export function unitStatus(u: Pick<HandoverUnit, 'rooms' | 'passedRooms'>, defects: Pick<HandoverDefect, 'fixedAt'>[]): UnitStatus {
  if (defects.some((d) => !d.fixedAt)) return 'OPEN';
  return u.rooms.every((r) => u.passedRooms.includes(r)) ? 'PASSED' : 'UNCHECKED';
}

/** «A-12-05»: building prefix, floor and unit number, two digits each. */
export const unitCode = (prefix: string, floor: number, n: number) => `${prefix}-${String(floor).padStart(2, '0')}-${String(n).padStart(2, '0')}`;

class GenerateDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 40) workCode!: string;
  @Transform(trim) @IsString() @Length(1, 10) prefix!: string;
  @IsInt() @Min(-5) @Max(200) floorFrom!: number;
  @IsInt() @Min(-5) @Max(200) floorTo!: number;
  @IsInt() @Min(1) @Max(100) perFloor!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsString({ each: true }) @Length(1, 60, { each: true }) rooms!: string[];
}

class RoomDto {
  @IsString() @Length(1, 60) room!: string;
  @IsBoolean() passed!: boolean;
}

class DefectDto {
  @IsString() @Length(1, 60) room!: string;
  @Transform(lines) @IsString() @Length(1, 2000) note!: string;
}

/** CL-09: units checked room by room before handover, and their defects until fixed and re-checked. */
@Controller('unit-checks')
export class UnitChecksController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const units = await this.prisma.handoverUnit.findMany({ where: { projectCode: project ?? '' }, include: { defects: { select: { fixedAt: true } } }, orderBy: [{ workCode: 'asc' }, { code: 'asc' }] });
    return units.map(({ defects, ...u }) => ({ ...u, status: unitStatus(u, defects), open: defects.filter((d) => !d.fixedAt).length, defects: defects.length }));
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.prisma.handoverUnit.findUnique({ where: { id }, include: { defects: { orderBy: { createdAt: 'asc' } } } });
    if (!u) throw new NotFoundException('Không tìm thấy căn.');
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(u.defects.map((d) => d.createdById))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    return { ...u, status: unitStatus(u, u.defects), defects: u.defects.map((d) => ({ ...d, by: people.get(d.createdById) ?? '' })) };
  }

  /** Units already there are kept as they are, so running the generator again only adds what is missing. */
  @Post('generate')
  @Need('pm.site')
  async generate(@Body(body(GenerateDto)) dto: GenerateDto) {
    if (dto.floorTo < dto.floorFrom) throw new BadRequestException('Tầng đến phải từ tầng bắt đầu trở lên.');
    const count = (dto.floorTo - dto.floorFrom + 1) * dto.perFloor;
    if (count > MAX_UNITS) throw new BadRequestException(`Mỗi lần tạo tối đa ${MAX_UNITS} căn.`);
    if (!(await this.prisma.work.findFirst({ where: { code: dto.workCode, projectCode: dto.projectCode } }))) throw new BadRequestException('Công trình không thuộc dự án.');
    const rooms = [...new Set(dto.rooms.map((r) => r.trim()).filter(Boolean))];
    const data = [];
    for (let floor = dto.floorFrom; floor <= dto.floorTo; floor++) {
      for (let n = 1; n <= dto.perFloor; n++) data.push({ projectCode: dto.projectCode, workCode: dto.workCode, code: unitCode(dto.prefix, floor, n), floor, rooms });
    }
    const made = await this.prisma.handoverUnit.createMany({ data, skipDuplicates: true });
    return { created: made.count, skipped: count - made.count };
  }

  @Delete(':id')
  @Need('pm.site')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.find(id);
    if (u.passedRooms.length || (await this.prisma.handoverDefect.count({ where: { unitId: id } }))) throw new ConflictException('Căn đã có kết quả kiểm tra, không xoá được.');
    await this.prisma.handoverUnit.delete({ where: { id } });
    return { ok: true };
  }

  /** «Đạt» on a room with an open defect would hide it; the defect is marked fixed instead. */
  @Post(':id/rooms')
  @Need('pm.site')
  async room(@Param('id', ParseUUIDPipe) id: string, @Body(body(RoomDto)) dto: RoomDto) {
    const u = await this.find(id);
    if (!u.rooms.includes(dto.room)) throw new BadRequestException('Căn không có phòng này.');
    if (dto.passed && (await this.prisma.handoverDefect.count({ where: { unitId: id, room: dto.room, fixedAt: null } }))) throw new ConflictException('Phòng còn lỗi chưa sửa.');
    const passedRooms = dto.passed ? [...new Set([...u.passedRooms, dto.room])] : u.passedRooms.filter((r) => r !== dto.room);
    await this.prisma.handoverUnit.update({ where: { id }, data: { passedRooms } });
    return this.one(id);
  }

  @Post(':id/pass-all')
  @Need('pm.site')
  async passAll(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.find(id);
    const open = new Set((await this.prisma.handoverDefect.findMany({ where: { unitId: id, fixedAt: null }, select: { room: true } })).map((d) => d.room));
    await this.prisma.handoverUnit.update({ where: { id }, data: { passedRooms: u.rooms.filter((r) => !open.has(r)) } });
    return this.one(id);
  }

  @Post(':id/defects')
  @Need('pm.site')
  async addDefect(@Param('id', ParseUUIDPipe) id: string, @Body(body(DefectDto)) dto: DefectDto, @Req() req: AuthedRequest) {
    const u = await this.find(id);
    if (!u.rooms.includes(dto.room)) throw new BadRequestException('Căn không có phòng này.');
    const made = await this.prisma.handoverDefect.create({ data: { unitId: id, room: dto.room, note: dto.note, createdById: req.auth.sub } });
    await this.prisma.handoverUnit.update({ where: { id }, data: { passedRooms: u.passedRooms.filter((r) => r !== dto.room) } });
    return made;
  }

  /** Fixed and re-checked: the room passes again once none of its defects is open. */
  @Post('defects/:defectId/fix')
  @Need('pm.site')
  async fix(@Param('defectId', ParseUUIDPipe) defectId: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.handoverDefect.findUnique({ where: { id: defectId }, include: { unit: true } });
    if (!d) throw new NotFoundException('Không tìm thấy lỗi.');
    if (d.fixedAt) throw new ConflictException('Lỗi đã được sửa.');
    await this.prisma.handoverDefect.update({ where: { id: defectId }, data: { fixedAt: new Date(), fixedById: req.auth.sub } });
    if (!(await this.prisma.handoverDefect.count({ where: { unitId: d.unitId, room: d.room, fixedAt: null } }))) {
      await this.prisma.handoverUnit.update({ where: { id: d.unitId }, data: { passedRooms: [...new Set([...d.unit.passedRooms, d.room])] } });
    }
    return this.one(d.unitId);
  }

  @Delete('defects/:defectId')
  @Need('pm.site')
  async removeDefect(@Param('defectId', ParseUUIDPipe) defectId: string) {
    const d = await this.prisma.handoverDefect.findUnique({ where: { id: defectId } });
    if (!d) throw new NotFoundException('Không tìm thấy lỗi.');
    if (d.fixedAt) throw new ConflictException('Lỗi đã sửa xong, không xoá được.');
    await this.prisma.handoverDefect.delete({ where: { id: defectId } });
    return { ok: true };
  }

  private async find(id: string) {
    const u = await this.prisma.handoverUnit.findUnique({ where: { id } });
    if (!u) throw new NotFoundException('Không tìm thấy căn.');
    return u;
  }
}
