import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body } from '@home/server-kit';
import { IsString, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';

class PushTokenDto {
  @IsString() @Length(20, 4096) token!: string;
}

/** A person's own notifications only. */
/** A notification's kind follows from the screen it opens (SCR-CM-06 «Trung tâm thông báo» filter). */
export const KIND_LINKS: Record<string, string[]> = {
  approval: ['/phe-duyet'], alert: ['/canh-bao-du-an', '/canh-bao', '/rui-ro'], task: ['/nhiem-vu', '/viec-sau-hop', '/cong-viec'], legal: ['/phap-ly', '/van-ban', '/lo-trinh-phap-ly'],
};

@Controller('notifications')
@UseGuards(AccessTokenGuard)
export class NotificationsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const prefix = q.kind ? KIND_LINKS[q.kind] : undefined;
    const where = { userId: req.auth.sub, ...(q.unread === 'true' && { readAt: null }), ...(prefix && { OR: prefix.map((p) => ({ link: { startsWith: p } })) }) };
    return paged(
      this.prisma.notification.findMany({ where, ...pageArgs(q, ['createdAt'], 'createdAt:desc') }),
      this.prisma.notification.count({ where }),
    );
  }

  @Get('unread-count')
  async unread(@Req() req: AuthedRequest) {
    return { count: await this.prisma.notification.count({ where: { userId: req.auth.sub, readAt: null } }) };
  }

  @Post(':id/read')
  @HttpCode(200)
  async read(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.prisma.notification.updateMany({ where: { id, userId: req.auth.sub, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  @Post('read-all')
  @HttpCode(200)
  async readAll(@Req() req: AuthedRequest) {
    await this.prisma.notification.updateMany({ where: { userId: req.auth.sub, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  /** This browser asks for pushed notifications; a token seen again moves to whoever is signed in now. */
  @Post('push-token')
  @HttpCode(200)
  async addToken(@Body(body(PushTokenDto)) dto: PushTokenDto, @Req() req: AuthedRequest) {
    await this.prisma.pushToken.upsert({ where: { token: dto.token }, create: { token: dto.token, userId: req.auth.sub }, update: { userId: req.auth.sub, lastSeenAt: new Date() } });
    return { ok: true };
  }

  /** Signing out or turning pushes off on this browser. */
  @Post('push-token/remove')
  @HttpCode(200)
  async removeToken(@Body(body(PushTokenDto)) dto: PushTokenDto, @Req() req: AuthedRequest) {
    await this.prisma.pushToken.deleteMany({ where: { token: dto.token, userId: req.auth.sub } });
    return { ok: true };
  }
}
