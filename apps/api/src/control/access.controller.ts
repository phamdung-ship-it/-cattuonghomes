import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { seatTitles } from './common';
import { describe } from '../audit/describe';

/** IC-04 «truy cập bất thường»: working hours in Vietnam, and what counts as a burst or a heavy reader. */
export const WORK_FROM = 6;
export const WORK_TO = 22;
export const FAILED_BURST = 5;
export const HEAVY_READS = 50;
const ROWS = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const VN_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' });
const vnHour = (d: Date) => Number(VN_HOUR.format(d));
export const offHours = (d: Date) => vnHour(d) < WORK_FROM || vnHour(d) >= WORK_TO;
const vnHourKey = (d: Date) => `${vnDay(d)} ${String(vnHour(d)).padStart(2, '0')}`;

/**
 * IC-04: the abnormal access report (failed sign-ins in bursts, sign-ins and sensitive reads outside 06:00–22:00,
 * one person reading many sensitive records in a day, refused calls) beside the changes to seat rights and holders.
 */
@Controller('control/access')
@Need('ic.view', 'system.audit')
export class ControlAccessController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async report(@Query('from') fromRaw?: string, @Query('to') toRaw?: string) {
    const today = vnDay(new Date());
    const from = fromRaw ?? addDays(today, -6);
    const to = toRaw ?? today;
    if (!DAY.test(from) || !DAY.test(to) || to < from) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const window = { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) };
    await this.settle();
    const [failed, sessions, reads, denied, changes, holders, titles] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { at: window, path: '/auth/login', status: { gte: 400 } }, select: { at: true, ip: true } }),
      this.prisma.session.findMany({ where: { createdAt: window }, select: { userId: true, createdAt: true, ip: true } }),
      this.prisma.auditLog.findMany({ where: { at: window, kind: 'READ', status: { lt: 400 } }, select: { at: true, userId: true, path: true, ip: true } }),
      this.prisma.auditLog.findMany({ where: { at: window, status: 403 }, orderBy: { at: 'desc' }, take: ROWS, select: { id: true, at: true, userId: true, method: true, path: true, ip: true } }),
      this.prisma.accessChange.findMany({ where: { createdAt: window }, orderBy: { createdAt: 'desc' }, take: ROWS }),
      this.prisma.auditLog.findMany({ where: { at: window, kind: 'WRITE', status: { lt: 300 }, OR: [{ path: { startsWith: '/position-holders/' } }, { path: { contains: '/holders' } }, { path: { startsWith: '/delegations' } }] }, orderBy: { at: 'desc' }, take: ROWS, select: { id: true, at: true, userId: true, method: true, path: true } }),
      seatTitles(this.prisma),
    ]);

    const bursts = new Map<string, number>();
    for (const f of failed) bursts.set(`${f.ip ?? '?'}|${vnHourKey(f.at)}`, (bursts.get(`${f.ip ?? '?'}|${vnHourKey(f.at)}`) ?? 0) + 1);
    const failedBursts = [...bursts].filter(([, n]) => n >= FAILED_BURST).map(([k, count]) => { const [ip, hour] = k.split('|'); return { ip, hour, count }; }).sort((a, b) => b.hour!.localeCompare(a.hour!));

    const lateSignIns = sessions.filter((s) => offHours(s.createdAt)).map((s) => ({ userId: s.userId, at: s.createdAt, ip: s.ip, what: 'Đăng nhập' }));
    const lateReads = reads.filter((r) => offHours(r.at)).map((r) => ({ userId: r.userId, at: r.at, ip: r.ip, what: r.path }));
    const perDay = new Map<string, number>();
    for (const r of reads) if (r.userId) perDay.set(`${r.userId}|${vnDay(r.at)}`, (perDay.get(`${r.userId}|${vnDay(r.at)}`) ?? 0) + 1);
    const heavy = [...perDay].filter(([, n]) => n >= HEAVY_READS).map(([k, count]) => { const [userId, day] = k.split('|'); return { userId: userId!, day: day!, count }; }).sort((a, b) => b.count - a.count);

    const people = [...new Set([...lateSignIns, ...lateReads, ...heavy, ...denied, ...holders].map((r) => r.userId).concat(changes.map((c) => c.requestedById)).filter((u): u is string => !!u))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const name = (id: string | null) => (id ? names.get(id) ?? '' : '');
    const approvals = new Map((await this.prisma.approvalRequest.findMany({ where: { id: { in: changes.flatMap((c) => (c.approvalId ? [c.approvalId] : [])) } }, select: { id: true, status: true } })).map((a) => [a.id, a.status]));

    return {
      from, to,
      failedBursts,
      offHours: [...lateSignIns, ...lateReads].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, ROWS).map((r) => ({ ...r, name: name(r.userId) })),
      heavy: heavy.slice(0, ROWS).map((r) => ({ ...r, name: name(r.userId) })),
      denied: denied.map((r) => ({ ...r, id: String(r.id), name: name(r.userId), what: describe(r.method, r.path) })),
      changes: changes.map((c) => {
        const before = c.before as { permissions: string[]; approvalRole: string };
        const after = c.after as { permissions: string[]; approvalRole: string };
        return {
          id: c.id, at: c.createdAt, status: c.status, appliedAt: c.appliedAt, seat: titles.get(c.positionCode) ?? c.positionCode, by: name(c.requestedById), approvalId: c.approvalId, approvalStatus: c.approvalId ? approvals.get(c.approvalId) ?? null : null,
          added: after.permissions.filter((p) => !before.permissions.includes(p)), removed: before.permissions.filter((p) => !after.permissions.includes(p)),
          roleBefore: before.approvalRole, roleAfter: after.approvalRole,
        };
      }),
      holders: holders.map((h) => ({ ...h, id: String(h.id), name: name(h.userId) })),
      totals: { failed: failed.length, sensitiveReads: reads.length, denied: denied.length },
    };
  }

  /** A change whose approval was refused or withdrawn is closed here; there is no rejection hook in the engine. */
  private async settle() {
    const pending = await this.prisma.accessChange.findMany({ where: { status: 'PENDING', approvalId: { not: null } }, select: { id: true, approvalId: true } });
    if (!pending.length) return;
    const done = await this.prisma.approvalRequest.findMany({ where: { id: { in: pending.map((p) => p.approvalId!) }, status: { in: ['REJECTED', 'CANCELLED'] } }, select: { id: true } });
    const ids = new Set(done.map((d) => d.id));
    await this.prisma.accessChange.updateMany({ where: { id: { in: pending.filter((p) => ids.has(p.approvalId!)).map((p) => p.id) } }, data: { status: 'REJECTED' } });
  }
}
