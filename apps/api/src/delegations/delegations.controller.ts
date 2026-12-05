import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { assertNotSelf } from '../positions/positions';
import { PrismaService } from '../prisma.service';

const STATES = ['upcoming', 'running', 'ended'] as const;
const SELECT = {
  id: true, positionCode: true, startsAt: true, endsAt: true, reason: true, maxAmount: true, revokedAt: true, createdAt: true,
  position: { select: { title: true } },
  toUser: { select: { id: true, fullName: true, employeeCode: true } },
} as const;

class CreateDelegation {
  @IsString() @Length(1, 20) positionCode!: string;
  @IsUUID() toUserId!: string;
  @IsDateString() startsAt!: string;
  @IsDateString() endsAt!: string;
  @Transform(trim) @IsString() @Length(1, 500) reason!: string;
  @IsOptional() @IsInt() @Min(1) maxAmount?: number | null;
}

/** Shortening or extending a running delegation; who and which seat stay fixed. */
class UpdateDelegation {
  @IsOptional() @IsDateString() endsAt?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 500) reason?: string;
  @IsOptional() @IsInt() @Min(1) maxAmount?: number | null;
}

function stateWhere(states: (typeof STATES)[number][] | undefined, now: Date): Prisma.DelegationWhereInput {
  if (!states) return {};
  const by = {
    upcoming: { revokedAt: null, startsAt: { gt: now } },
    running: { revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } },
    ended: { OR: [{ revokedAt: { not: null } }, { endsAt: { lte: now } }] },
  };
  return { OR: states.map((s) => by[s]) };
}

/** Quy chế tài chính, Điều 5: a seat's rights lent to someone for a set time, with a reason. */
@Controller('delegations')
@Need('system.delegations')
export class DelegationsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('system.delegations', 'system.delegations.view')
  list(@Query() q: ListQuery) {
    const text = q.q?.trim();
    const where: Prisma.DelegationWhereInput = {
      AND: [
        stateWhere(listParam(q.state, STATES), new Date()),
        q.position ? { positionCode: { in: q.position.split(',') } } : {},
        text ? { OR: [{ toUser: { search: { contains: fold(text) } } }, { positionCode: { contains: text.toUpperCase() } }, { reason: { contains: text, mode: 'insensitive' } }] } : {},
      ],
    };
    return paged(
      this.prisma.delegation.findMany({ where, select: SELECT, ...pageArgs(q, ['startsAt', 'endsAt', 'createdAt'], 'startsAt:desc') }),
      this.prisma.delegation.count({ where }),
    );
  }

  @Post()
  async create(@Body(body(CreateDelegation)) dto: CreateDelegation, @Req() req: AuthedRequest) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    if (endsAt <= new Date()) throw new BadRequestException('Ủy quyền đã hết hạn trước khi tạo.');
    assertNotSelf(req.auth, dto.toUserId);
    const made = await this.prisma.delegation
      .create({ data: { ...dto, startsAt, endsAt, createdBy: req.auth.sub }, select: SELECT })
      .catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy vị trí hoặc người nhận ủy quyền.' }));
    await this.notifications.notify([dto.toUserId], { title: `Bạn được ủy quyền vị trí ${dto.positionCode}`, body: `Từ ${startsAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} đến ${endsAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`, link: '/phe-duyet' });
    return made;
  }

  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateDelegation)) dto: UpdateDelegation, @Req() req: AuthedRequest) {
    const cur = await this.found(id);
    assertNotSelf(req.auth, cur.toUserId);
    if (cur.revokedAt) throw new ConflictException('Ủy quyền đã thu hồi.');
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : cur.endsAt;
    if (endsAt <= cur.startsAt) throw new BadRequestException('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    return this.prisma.delegation.update({ where: { id }, data: { endsAt, reason: dto.reason, maxAmount: dto.maxAmount }, select: SELECT });
  }

  /** Ends it now and keeps the record: decisions taken under it stay traceable. */
  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.found(id);
    if (cur.revokedAt) return { ok: true };
    await this.prisma.delegation.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.notifications.notify([cur.toUserId], { title: `Đã thu hồi ủy quyền vị trí ${cur.positionCode}` });
    return { ok: true };
  }

  /** Only before it starts: once running, decisions may have been taken under it. */
  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.found(id);
    if (cur.startsAt <= new Date()) throw new ConflictException('Ủy quyền đã bắt đầu nên không xoá được. Hãy thu hồi.');
    await this.prisma.delegation.delete({ where: { id } });
    return { ok: true };
  }

  private async found(id: string) {
    const cur = await this.prisma.delegation.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy ủy quyền.');
    return cur;
  }
}
