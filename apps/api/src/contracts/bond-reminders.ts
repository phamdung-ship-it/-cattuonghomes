import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, daysBetween } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

/** Spec 3.3: reminders at 45, 30 and 15 days, then once more when it has run out (0). */
export const BOND_REMINDER_DAYS = [45, 30, 15, 0];
const KIND: Record<string, string> = { PERFORMANCE: 'Bảo lãnh thực hiện', ADVANCE: 'Bảo lãnh tạm ứng', WARRANTY: 'Bảo lãnh bảo hành', INSURANCE: 'Bảo hiểm công trình' };
/** Hourly is enough for a day-grained deadline and catches up soon after a restart. */
const EVERY_MS = 60 * 60 * 1000;

/** The level a bond is due for today: the smallest threshold its days left have reached. */
export function reminderLevel(daysLeft: number): number | null {
  const reached = BOND_REMINDER_DAYS.filter((d) => daysLeft <= d);
  return reached.length ? Math.min(...reached) : null;
}

/** Tells the contract seat (QS) and the head of PMO when a guarantee or policy of a signed contract nears its end. */
@Injectable()
export class BondReminders implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    // Tests call run() themselves; a timer there would fire into a database being wiped.
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run().catch((e) => console.error('bond reminders', e)), EVERY_MS);
    this.timer.unref();
    void this.run().catch((e) => console.error('bond reminders', e));
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async run(today = vnDay(new Date())) {
    const bonds = await this.prisma.contractBond.findMany({
      where: { contract: { status: 'ACTIVE' }, expiresOn: { lte: new Date(addDays(today, Math.max(...BOND_REMINDER_DAYS))) } },
      include: { contract: { select: { number: true, projectCode: true, lotCode: true } } },
    });
    let sent = 0;
    for (const b of bonds) {
      const left = daysBetween(today, day(b.expiresOn)!);
      const level = reminderLevel(left);
      if (level === null || (b.remindedDays !== null && b.remindedDays <= level)) continue;
      // Claimed in one write, so two API instances never send the same reminder twice.
      const claimed = await this.prisma.contractBond.updateMany({ where: { id: b.id, OR: [{ remindedDays: null }, { remindedDays: { gt: level } }] }, data: { remindedDays: level } });
      if (!claimed.count) continue;
      const what = `${KIND[b.kind] ?? 'Bảo lãnh'}${b.number ? ` ${b.number}` : ''} của hợp đồng ${b.contract.number}`;
      const people = [...(await this.notifications.holdersOf('HOME-PMO-04')), ...(await this.notifications.holdersOf('HOME-PMO-01'))];
      await this.notifications.notify(people, {
        title: left < 0 ? `${what} đã hết hạn` : left === 0 ? `${what} hết hạn hôm nay` : `${what} còn ${left} ngày`,
        body: `Hết hạn ngày ${day(b.expiresOn)!.split('-').reverse().join('/')}`,
        link: `/so-hop-dong?project=${b.contract.projectCode}`,
      });
      sent++;
    }
    return sent;
  }
}
