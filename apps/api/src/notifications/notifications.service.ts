import { Inject, Injectable } from '@nestjs/common';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { sendMail } from './mail';
import { push } from './push';

export interface Notice {
  title: string;
  body?: string;
  link?: string;
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** `mail` also e-mails those with an address (legal spec v3 §6.2 reminders); its subject and text default to the notice. */
  async notify(userIds: Iterable<string>, notice: Notice, mail?: { subject?: string; text?: string }): Promise<void> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    await this.prisma.notification.createMany({ data: ids.map((userId) => ({ userId, ...notice })) });
    void this.pushTo(ids, notice);
    if (mail) void this.mailTo(ids, mail.subject ?? notice.title, mail.text ?? notice.body ?? notice.title, notice.link);
  }

  private async mailTo(userIds: string[], subject: string, text: string, link?: string) {
    const to = (await this.prisma.user.findMany({ where: { id: { in: userIds }, status: 'ACTIVE', email: { not: null } }, select: { email: true } }))
      .map((u) => u.email!.trim())
      .filter((e) => e.includes('@'));
    await sendMail(to, subject, text, link);
  }

  /** The same notice pushed to the browsers and phones of these people that asked for it. */
  private async pushTo(userIds: string[], notice: Notice) {
    try {
      const tokens = (await this.prisma.pushToken.findMany({ where: { userId: { in: userIds } }, select: { token: true } })).map((t) => t.token);
      const dead = await push(tokens, notice);
      if (dead.length) await this.prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
    } catch {
      // Pushing is a courtesy on top of the bell; never let it break the caller.
    }
  }

  /** For streams of the same kind of work (papers dropped in bulk): one unread notice per person until they open it. */
  async notifyOnce(userIds: Iterable<string>, notice: Notice & { link: string }): Promise<void> {
    const ids = [...new Set(userIds)];
    const waiting = new Set((await this.prisma.notification.findMany({ where: { userId: { in: ids }, link: notice.link, readAt: null }, select: { userId: true } })).map((n) => n.userId));
    await this.notify(ids.filter((u) => !waiting.has(u)), notice);
  }

  /** Everyone sitting in the seat now, by holding or by a running delegation. */
  async holdersOf(positionCode: string, now = new Date()): Promise<string[]> {
    const today = new Date(vnDay(now));
    const [holders, delegates] = await Promise.all([
      this.prisma.positionHolder.findMany({
        where: { positionCode, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE' } },
        select: { userId: true },
      }),
      this.prisma.delegation.findMany({
        where: { positionCode, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now }, toUser: { status: 'ACTIVE' } },
        select: { toUserId: true },
      }),
    ]);
    return [...holders.map((h) => h.userId), ...delegates.map((d) => d.toUserId)];
  }

  /** Everyone whose seat carries this right now; system admins are left out, they hold every right only to check the pilot. */
  async holdersWith(permission: string, now = new Date()): Promise<string[]> {
    const seats = await this.prisma.position.findMany({ where: { active: true, permissions: { has: permission } }, select: { code: true } });
    return [...new Set((await Promise.all(seats.map((s) => this.holdersOf(s.code, now)))).flat())];
  }
}
