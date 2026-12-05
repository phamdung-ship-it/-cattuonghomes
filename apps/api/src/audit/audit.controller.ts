import { BadRequestException, Controller, Get, Inject, Query, Req, Res } from '@nestjs/common';
import { can } from '@home/auth';
import type { AuthedRequest } from '../auth/auth.guard';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { Need } from '../access/need';
import { fold } from '@home/server-kit';
import { listParam, paged, pageArgs, type ListQuery as Q } from '../common/list';
import { PrismaService } from '../prisma.service';
import { describe } from './describe';

const METHODS = ['POST', 'PATCH', 'PUT', 'DELETE'] as const;
const RESULTS = ['ok', 'denied'] as const;
const UUID = /^[0-9a-f-]{36}$/i;
const date = (v?: string) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : undefined);
const KINDS = ['WRITE', 'READ'] as const;
const MAX_EXPORT = 10_000;
/** A day typed as «2026-11-28» runs to the end of that day in Vietnam. */
const until = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(Date.parse(`${v}T00:00:00+07:00`) + 86_400_000) : date(v));
const since = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00+07:00`) : date(v));

@Controller('audit-log')
// `sale.audit` holders see only what was done on the sales screens.
@Need('system.audit', 'sale.audit')
export class AuditController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query() q: Q, @Req() req: AuthedRequest) {
    const where = await this.where(q, req);
    // Two changes in the same millisecond keep the order they came in.
    const args = pageArgs(q, ['at'], 'at:desc');
    // pageArgs already adds an ascending id tiebreak; here the id follows the time's direction instead.
    const [byTime] = args.orderBy as unknown as object[];
    const page = await paged(
      this.prisma.auditLog.findMany({ where, ...args, orderBy: [byTime, { id: JSON.stringify(byTime).includes('"asc"') ? 'asc' : 'desc' }] as never }),
      this.prisma.auditLog.count({ where }),
    );
    const ids = [...new Set(page.items.map((r) => r.userId).filter((id): id is string => !!id))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const [entities, projects] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['entity'], where: { entity: { not: null }, kind: 'WRITE' }, _count: true, orderBy: { _count: { entity: 'desc' } }, take: 60 }),
      this.prisma.project.findMany({ select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } }),
    ]);
    return {
      total: page.total, items: page.items.map((r) => ({ ...r, id: String(r.id), what: describe(r.method, r.path), userName: r.userId ? users.get(r.userId) ?? null : null })),
      entities: entities.map((e) => ({ value: e.entity!, label: describe('POST', `/${e.entity}`).split(' · ')[1]!, count: e._count })), projects: projects.map((p) => ({ value: p.code, label: `${p.code} · ${p.displayName ?? p.name}` })),
    };
  }

  /** «Xuất Excel» of the rows the filters pick, at most 10 000. */
  @Get('xlsx')
  async xlsx(@Query() q: Q, @Req() req: AuthedRequest, @Res() res: Response) {
    const where = await this.where(q, req);
    const total = await this.prisma.auditLog.count({ where });
    if (total > MAX_EXPORT) throw new BadRequestException(`Bộ lọc chọn ${total.toLocaleString('vi-VN')} dòng; thu hẹp xuống dưới ${MAX_EXPORT.toLocaleString('vi-VN')} dòng để xuất.`);
    const rows = await this.prisma.auditLog.findMany({ where, orderBy: [{ at: 'desc' }, { id: 'desc' }] });
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Nhat-ky');
    ws.addRow(['Thời điểm', 'Người làm', 'Vị trí', 'Dự án', 'Việc', 'Đối tượng', 'Mã bản ghi', 'Trường đã gửi', 'Kết quả', 'Đường dẫn']).font = { bold: true };
    for (const r of rows) ws.addRow([r.at.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }), r.userId ? users.get(r.userId) ?? '' : 'Chưa đăng nhập', r.positions.join(', '), r.project ?? '', describe(r.method, r.path), r.entity ?? '', r.recordId ?? '', r.fields.join(', '), r.status < 300 ? 'Thành công' : `Bị từ chối · ${r.status}`, r.path]);
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Nhat-ky-thao-tac')}.xlsx`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  private async where(q: Q, req: AuthedRequest) {
    const text = q.q?.trim();
    const people = text ? (await this.prisma.user.findMany({ where: { search: { contains: fold(text) } }, select: { id: true }, take: 200 })).map((u) => u.id) : [];
    const methods = listParam(q.method, METHODS)?.flatMap((m) => (m === 'PATCH' ? ['PATCH', 'PUT'] : [m]));
    const results = listParam(q.result, RESULTS);
    const kinds = listParam(q.kind, KINDS);
    return {
      ...(text && { OR: [{ userId: { in: people } }, { path: { contains: text, mode: 'insensitive' as const } }, { recordId: text }] }),
      ...(methods && { method: { in: methods } }),
      // Reads and session refreshes bury the real changes; they show only when asked for.
      ...(listParam(q.noise, ['yes'] as const)?.length || kinds?.includes('READ') ? {} : { NOT: [{ method: 'GET' }, { path: { startsWith: '/auth/' } }] }),
      ...(kinds && { kind: { in: kinds } }),
      ...(results?.length === 1 && { status: results[0] === 'ok' ? { lt: 300 } : { gte: 300 } }),
      ...(q.user && UUID.test(q.user) && { userId: { in: q.user.split(',').filter((u) => UUID.test(u)) } }),
      ...(q.path && { path: { startsWith: q.path } }),
      ...(!can(req.auth, 'system.audit') && { AND: [{ path: { startsWith: '/sale/' } }] }),
      ...(q.entity && { entity: { in: q.entity.split(',') } }),
      ...(q.project && { project: { in: q.project.split(',') } }),
      at: { gte: since(q.from), lt: until(q.to) },
    };
  }
}
