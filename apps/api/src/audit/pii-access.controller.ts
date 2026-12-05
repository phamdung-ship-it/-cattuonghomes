import { Controller, Get, Inject, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { paged, pageArgs, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { describe } from './describe';

const day = (v: string | undefined, end = false) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(Date.parse(`${v}T00:00:00+07:00`) + (end ? 86_400_000 : 0)) : undefined);

/**
 * MN-24 «Bảo vệ dữ liệu cá nhân» as their «Nhật ký truy cập DLCN»: every read of personal data (IC-04 sensitive reads:
 * pay, staff files, customers, bank lines, private dossiers, the household register) and every refused one.
 */
@Controller('pii-access')
@Need('pm.menu.mn24', 'system.audit')
export class PiiAccessController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query() q: ListQuery) {
    const where = {
      kind: 'READ',
      at: { gte: day(q.from), lt: day(q.to, true) },
      ...(q.user && { userId: { in: q.user.split(',') } }),
      ...(q.entity && { entity: { in: q.entity.split(',') } }),
      ...(q.result === 'ok' ? { status: { lt: 300 } } : q.result === 'denied' ? { status: { gte: 300 } } : {}),
    };
    const page = await paged(this.prisma.auditLog.findMany({ where, ...pageArgs(q, ['at'], 'at:desc') }), this.prisma.auditLog.count({ where }));
    const [entities, readers] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['entity'], where: { kind: 'READ', entity: { not: null } }, _count: true }),
      this.prisma.auditLog.groupBy({ by: ['userId'], where: { kind: 'READ', userId: { not: null } }, _count: true }),
    ]);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: readers.map((r) => r.userId!) } }, select: { id: true, fullName: true, username: true } })).map((u) => [u.id, u]));
    return {
      total: page.total,
      items: page.items.map((r) => ({
        id: String(r.id), at: r.at, user: r.userId ? users.get(r.userId)?.fullName ?? null : null, username: r.userId ? users.get(r.userId)?.username ?? null : null,
        positions: r.positions, recordId: r.recordId, action: r.path.endsWith('/xlsx') || r.path.includes('/export') ? 'Xuất' : 'Xem', what: describe(r.method, r.path),
        entity: r.entity, project: r.project, ok: r.status < 300, status: r.status, ip: r.ip,
      })),
      entities: entities.map((e) => ({ value: e.entity!, label: describe('GET', `/${e.entity}`), count: e._count })),
      users: readers.map((r) => ({ value: r.userId!, label: users.get(r.userId!)?.fullName ?? r.userId! })),
    };
  }
}
