import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, pageArgs, paged, searchWhere, type ListQuery } from '../common/list';
import type { MailStatus, Prisma, RoomBookingStatus } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';

/** Rooms and their bookings are kept by whoever keeps the office's assets. */
const ROOMS = 'ops.assets' as const;
/** Parcels go out through the records office. */
const MAIL = 'ops.letters' as const;

class RoomDto {
  @Transform(trim) @IsString() @Length(1, 20) code!: string;
  @Transform(trim) @IsString() @Length(2, 100) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) location?: string;
  @IsOptional() @IsInt() @Min(1) capacity?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class BookingDto {
  @IsUUID() roomId!: string;
  @IsDateString() startsAt!: string;
  @IsDateString() endsAt!: string;
  @Transform(lines) @IsString() @Length(2, 500) purpose!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) chair?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) logistics?: string;
}

class MailDto {
  @IsDateString({ strict: true }) sentOn!: string;
  @Transform(lines) @IsString() @Length(2, 500) content!: string;
  @Transform(trim) @IsString() @Length(2, 200) recipient!: string;
  @Transform(trim) @IsString() @Length(2, 300) destination!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) note?: string;
}

class MailStepDto {
  @IsIn(['SENT', 'DELIVERED', 'FAILED', 'WAITING']) status!: MailStatus;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) carrier?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) billNo?: string;
  @IsOptional() @IsNumber() @Min(0) fee?: number | null;
  @IsOptional() @IsDateString({ strict: true }) deliveredOn?: string | null;
}

const names = async (prisma: PrismaService, ids: string[]) => new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));

/** PH-DM and PH01 of the Khối's HCNS app. */
@Controller('rooms')
@UseGuards(AccessTokenGuard)
export class RoomsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async rooms(@Req() req: AuthedRequest) {
    return { canEdit: can(req.auth, ROOMS), rooms: await this.prisma.meetingRoom.findMany({ orderBy: { code: 'asc' } }) };
  }

  @Post()
  @Need(ROOMS)
  async addRoom(@Body(body(RoomDto)) dto: RoomDto) {
    return this.prisma.meetingRoom.create({ data: { code: dto.code, name: dto.name, location: dto.location ?? '', capacity: dto.capacity ?? null, active: dto.active ?? true } }).catch((e) => friendlyWriteError(e, { unique: 'Mã phòng này đã có.' }));
  }

  @Patch(':id')
  @Need(ROOMS)
  async editRoom(@Param('id', ParseUUIDPipe) id: string, @Body(body(RoomDto)) dto: RoomDto) {
    return this.prisma.meetingRoom.update({ where: { id }, data: { name: dto.name, location: dto.location ?? '', capacity: dto.capacity ?? null, active: dto.active ?? true } }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':id')
  @Need(ROOMS)
  @HttpCode(200)
  async dropRoom(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.meetingRoom.delete({ where: { id } }).catch((e) => friendlyWriteError(e, { inUse: 'Phòng đã có lịch đăng ký nên không xoá được. Hãy chuyển sang «Ngưng dùng».' }));
    return { ok: true };
  }

  /** Everyone sees every booking (the room calendar is public in the office); edits are the requester's or Hành chính's. */
  @Get('bookings')
  async bookings(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const status = listParam(q.status, ['REQUESTED', 'APPROVED', 'DONE', 'CANCELLED'] as const);
    const where: Prisma.RoomBookingWhereInput = { ...searchWhere(q.q), ...(status ? { status: { in: status } } : {}), ...(q.room ? { roomId: q.room } : {}) };
    const page = await paged(this.prisma.roomBooking.findMany({ where, include: { room: { select: { name: true } } }, ...pageArgs(q, ['code', 'startsAt', 'status'], 'startsAt:desc') }), this.prisma.roomBooking.count({ where }));
    const who = await names(this.prisma, page.items.map((b) => b.requesterId));
    const office = can(req.auth, ROOMS);
    return {
      total: page.total, canApprove: office,
      items: page.items.map((b) => ({ ...b, room: b.room.name, requester: who.get(b.requesterId) ?? '', mine: b.requesterId === req.auth.sub, canEdit: office || b.requesterId === req.auth.sub })),
    };
  }

  @Post('bookings')
  async book(@Body(body(BookingDto)) dto: BookingDto, @Req() req: AuthedRequest) {
    const slot = await this.checkSlot(dto);
    const room = await this.prisma.meetingRoom.findUnique({ where: { id: dto.roomId }, select: { name: true, active: true } });
    if (!room?.active) throw new BadRequestException('Phòng này đang ngưng dùng.');
    const code = await nextCode(this.prisma.roomBooking, 'PH');
    return this.prisma.roomBooking.create({ data: { code, roomId: dto.roomId, requesterId: req.auth.sub, ...slot, purpose: dto.purpose, chair: dto.chair ?? '', logistics: dto.logistics ?? '', search: searchText(code, room.name, dto.purpose, dto.chair) } });
  }

  @Patch('bookings/:id')
  async rebook(@Param('id', ParseUUIDPipe) id: string, @Body(body(BookingDto)) dto: BookingDto, @Req() req: AuthedRequest) {
    const b = await this.own(id, req);
    if (b.status === 'DONE' || b.status === 'CANCELLED') throw new ConflictException('Lịch đã đóng, không sửa được.');
    const slot = await this.checkSlot(dto, id);
    const room = await this.prisma.meetingRoom.findUniqueOrThrow({ where: { id: dto.roomId }, select: { name: true } });
    return this.prisma.roomBooking.update({ where: { id }, data: { roomId: dto.roomId, ...slot, purpose: dto.purpose, chair: dto.chair ?? '', logistics: dto.logistics ?? '', search: searchText(b.code, room.name, dto.purpose, dto.chair) } });
  }

  @Delete('bookings/:id')
  @HttpCode(200)
  async unbook(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const b = await this.own(id, req);
    if (b.status !== 'REQUESTED') throw new ConflictException('Lịch đã duyệt: dùng «Hủy lịch» để giữ lại dấu vết.');
    await this.prisma.roomBooking.delete({ where: { id } });
    return { ok: true };
  }

  /** «Duyệt», «Đóng lịch (đã họp xong)», «Hủy lịch». */
  @Post('bookings/:id/:step')
  @HttpCode(200)
  async step(@Param('id', ParseUUIDPipe) id: string, @Param('step') step: string, @Body() dto: { cleaned?: boolean }, @Req() req: AuthedRequest) {
    const b = await this.own(id, req);
    const next: Record<string, { from: RoomBookingStatus[]; to: RoomBookingStatus; office: boolean }> = {
      approve: { from: ['REQUESTED'], to: 'APPROVED', office: true },
      close: { from: ['APPROVED'], to: 'DONE', office: true },
      cancel: { from: ['REQUESTED', 'APPROVED'], to: 'CANCELLED', office: false },
    };
    const s = next[step];
    if (!s) throw new NotFoundException('Không có bước này.');
    if (s.office && !can(req.auth, ROOMS)) throw new ForbiddenException('Chỉ Hành chính duyệt và đóng lịch phòng họp.');
    if (!s.from.includes(b.status)) throw new ConflictException('Lịch không ở bước cho phép thao tác này.');
    if (s.to === 'APPROVED') await this.checkSlot({ roomId: b.roomId, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() }, id);
    return this.prisma.roomBooking.update({ where: { id }, data: { status: s.to, ...(s.to === 'DONE' ? { endedAt: new Date(), cleaned: !!dto?.cleaned } : {}) } });
  }

  private async own(id: string, req: AuthedRequest) {
    const b = await this.prisma.roomBooking.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy lịch.');
    if (b.requesterId !== req.auth.sub && !can(req.auth, ROOMS)) throw new ForbiddenException('Lịch của người khác.');
    return b;
  }

  private async checkSlot(dto: { roomId: string; startsAt: string; endsAt: string }, except?: string) {
    const slot = { startsAt: new Date(dto.startsAt), endsAt: new Date(dto.endsAt) };
    if (!(slot.endsAt > slot.startsAt)) throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu.');
    const taken = await this.prisma.roomBooking.findMany({ where: { roomId: dto.roomId, status: { in: ['REQUESTED', 'APPROVED'] }, id: except ? { not: except } : undefined, startsAt: { lt: slot.endsAt }, endsAt: { gt: slot.startsAt } }, select: { code: true } });
    if (taken.length) throw new ConflictException(`Phòng đã có lịch ${taken[0]!.code} trùng giờ.`);
    return slot;
  }
}

/** GT01 «Chuyển phát nhanh» of the Khối's HCNS app. */
@Controller('mail')
@UseGuards(AccessTokenGuard)
export class MailController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Hành chính sees every parcel; anyone else their own. */
  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const office = can(req.auth, MAIL);
    const status = listParam(q.status, ['WAITING', 'SENT', 'DELIVERED', 'FAILED'] as const);
    const where: Prisma.MailItemWhereInput = { ...searchWhere(q.q), ...(status ? { status: { in: status } } : {}), ...(office ? {} : { senderId: req.auth.sub }) };
    const page = await paged(this.prisma.mailItem.findMany({ where, ...pageArgs(q, ['code', 'sentOn', 'status'], 'sentOn:desc', 'code') }), this.prisma.mailItem.count({ where }));
    const who = await names(this.prisma, page.items.map((m) => m.senderId));
    return {
      total: page.total, canSend: office,
      items: page.items.map((m) => ({ ...m, sentOn: day(m.sentOn), deliveredOn: day(m.deliveredOn), fee: m.fee === null ? null : Number(m.fee), sender: who.get(m.senderId) ?? '', canEdit: office || (m.senderId === req.auth.sub && m.status === 'WAITING') })),
    };
  }

  @Post()
  async add(@Body(body(MailDto)) dto: MailDto, @Req() req: AuthedRequest) {
    const code = await nextCode(this.prisma.mailItem, 'GT');
    return this.prisma.mailItem.create({ data: { code, senderId: req.auth.sub, sentOn: new Date(dto.sentOn), content: dto.content, recipient: dto.recipient, destination: dto.destination, phone: dto.phone ?? '', note: dto.note ?? '', search: searchText(code, dto.recipient, dto.destination, dto.content) } });
  }

  @Patch(':id')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(MailDto)) dto: MailDto, @Req() req: AuthedRequest) {
    const m = await this.own(id, req);
    return this.prisma.mailItem.update({ where: { id }, data: { sentOn: new Date(dto.sentOn), content: dto.content, recipient: dto.recipient, destination: dto.destination, phone: dto.phone ?? '', note: dto.note ?? '', search: searchText(m.code, dto.recipient, dto.destination, dto.content) } });
  }

  @Delete(':id')
  @HttpCode(200)
  async drop(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.own(id, req);
    if (m.status !== 'WAITING') throw new ConflictException('Bưu kiện đã gửi đi, không xoá được.');
    await this.prisma.mailItem.delete({ where: { id } });
    return { ok: true };
  }

  /** «Đã gửi đi» (carrier and bill number), «Đã giao», «Thất lạc / giao trễ», «Về chờ gửi». */
  @Post(':id/status')
  @Need(MAIL)
  @HttpCode(200)
  async status(@Param('id', ParseUUIDPipe) id: string, @Body(body(MailStepDto)) dto: MailStepDto) {
    const m = await this.prisma.mailItem.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không tìm thấy bưu kiện.');
    if (dto.status === 'SENT' && !(dto.carrier ?? m.carrier)) throw new BadRequestException('Ghi nhà vận chuyển khi gửi đi.');
    return this.prisma.mailItem.update({
      where: { id },
      data: {
        status: dto.status, carrier: dto.carrier ?? m.carrier, billNo: dto.billNo ?? m.billNo, fee: dto.fee === undefined ? m.fee : dto.fee,
        deliveredOn: dto.status === 'DELIVERED' ? new Date(dto.deliveredOn ?? vnDay(new Date())) : dto.status === 'WAITING' ? null : m.deliveredOn,
      },
    });
  }

  private async own(id: string, req: AuthedRequest) {
    const m = await this.prisma.mailItem.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không tìm thấy bưu kiện.');
    if (!can(req.auth, MAIL) && (m.senderId !== req.auth.sub || m.status !== 'WAITING')) throw new ForbiddenException('Bưu kiện đã giao cho Hành chính xử lý.');
    return m;
  }
}
