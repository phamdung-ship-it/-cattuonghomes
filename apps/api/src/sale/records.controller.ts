import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';

/** The record kinds of the shared detail panel, and the model behind each. */
const MODELS = {
  contract: 'saleContract', booking: 'saleBooking', customer: 'saleCustomer', notice: 'saleNotice', noxh: 'saleNoxhFile', termination: 'saleTermination',
  title: 'saleTitle', ticket: 'saleTicket', agent: 'saleAgent', receipt: 'saleReceipt', unit: 'saleUnit', appendix: 'saleAppendix', handover: 'saleHandover',
  lease: 'saleLease', building: 'saleBuilding', payment: 'salePayment', handovernotice: 'saleHandoverNotice', refund: 'saleRefund',
  pricelist: 'salePriceList', contactlog: 'saleInteraction', customernotice: 'saleCustomerNotice',
} as const;
type Entity = keyof typeof MODELS;

/** Words for the actions the audit log records by path, so the history reads in Vietnamese. */
const ACTION: Record<string, string> = {
  ready: 'Gửi rà soát / sẵn sàng ký', sign: 'Ký', submit: 'Trình duyệt', approve: 'Duyệt', reject: 'Từ chối', return: 'Trả lại', cancel: 'Hủy', void: 'Hủy phiếu',
  extend: 'Gia hạn', release: 'Giải phóng', liquidate: 'Thanh lý', deposit: 'Ghi nhận cọc', convert: 'Lập hợp đồng', send: 'Gửi', resend: 'Gửi lại', close: 'Đóng',
  reopen: 'Mở lại', assign: 'Giao xử lý', answer: 'Trả lời', notes: 'Thêm trao đổi', sxd: 'Ghi kết quả Sở Xây dựng', import: 'Nhập từ tệp', print: 'In',
};

class NoteDto {
  @Transform(lines) @IsString() @Length(1, 2000) body!: string;
}

/** «Tệp · Trao đổi · Phê duyệt · Lịch sử» of the Khối's sales record panel, for every kind of sales record. */
@Controller('sale/records')
@Need('sale.view')
export class SaleRecordsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get(':entity/:id')
  async summary(@Param('entity') entity: string, @Param('id', ParseUUIDPipe) id: string) {
    const row = await this.row(entity, id);
    const by = typeof row.createdById === 'string' ? await this.prisma.user.findUnique({ where: { id: row.createdById }, select: { fullName: true } }) : null;
    const code = typeof row.code === 'string' ? row.code : null;
    const [notes, history, approvals] = await Promise.all([this.notes(entity as Entity, id), this.history(id), this.approvals(id, code)]);
    return { createdAt: row.createdAt ?? null, createdBy: by?.fullName ?? null, notes, history, approvals };
  }

  @Post(':entity/:id/notes')
  async addNote(@Param('entity') entity: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    await this.row(entity, id);
    await this.prisma.saleNote.create({ data: { entity, recordId: id, userId: req.auth.sub, body: dto.body } });
    return this.notes(entity as Entity, id);
  }

  private async row(entity: string, id: string) {
    if (!(entity in MODELS)) throw new BadRequestException('Loại bản ghi không có trong Kinh doanh.');
    // shortcut: one generic lookup across the sales models; each kind only needs id, code, createdById and createdAt.
    const model = this.prisma[MODELS[entity as Entity]] as unknown as { findUnique(a: object): Promise<Record<string, unknown> | null> };
    // A handover is keyed by its contract.
    const row = (await model.findUnique({ where: entity === 'handover' ? { contractId: id } : { id } }))
      // A cancelled receipt keeps its id in the void table, so its notes and history stay reachable.
      ?? (entity === 'receipt' ? ((await this.prisma.saleReceiptVoid.findUnique({ where: { id } })) as Record<string, unknown> | null) : null)
      // A contract not yet notified has no handover row; its handover panel still takes notes.
      ?? (entity === 'handover' ? ((await this.prisma.saleContract.findUnique({ where: { id }, select: { id: true } })) as Record<string, unknown> | null) : null);
    if (!row) throw new NotFoundException('Không tìm thấy bản ghi.');
    return row;
  }

  private async notes(entity: Entity, id: string) {
    const rows = await this.prisma.saleNote.findMany({ where: { entity, recordId: id }, orderBy: { createdAt: 'asc' } });
    const names = await this.names(rows.map((r) => r.userId));
    return rows.map((r) => ({ id: r.id, body: r.body, at: r.createdAt, by: names.get(r.userId) ?? '' }));
  }

  private async history(id: string) {
    const rows = await this.prisma.auditLog.findMany({ where: { recordId: id, kind: 'WRITE', status: { lt: 400 } }, orderBy: { at: 'asc' }, take: 200, select: { at: true, userId: true, method: true, path: true } });
    const names = await this.names(rows.flatMap((r) => (r.userId ? [r.userId] : [])));
    return rows.map((r) => {
      const last = r.path.split('?')[0]!.split('/').filter(Boolean).pop() ?? '';
      const what = r.method === 'DELETE' ? 'Xóa' : ACTION[last] ?? (r.method === 'POST' && /^[0-9a-f-]{36}$/.test(last) ? 'Cập nhật' : r.method === 'POST' ? 'Tạo' : 'Cập nhật');
      return { at: r.at, by: r.userId ? names.get(r.userId) ?? '' : '', what };
    });
  }

  /** Approval requests about this record: their link names its id, or their reference its code. */
  private async approvals(id: string, code: string | null) {
    const rows = await this.prisma.approvalRequest.findMany({
      where: { OR: [{ link: { contains: id } }, ...(code ? [{ docRef: { contains: `/${code}` } }] : [])] },
      orderBy: { createdAt: 'desc' }, take: 20,
      include: { steps: { orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, decidedById: true, note: true } } },
    });
    const names = await this.names(rows.flatMap((r) => r.steps.flatMap((s) => (s.decidedById ? [s.decidedById] : []))));
    return rows.map((r) => ({
      id: r.id, title: r.title, status: r.status, createdAt: r.createdAt, decidedAt: r.decidedAt,
      steps: r.steps.map((s) => ({ label: s.label, status: s.status, decidedAt: s.decidedAt, by: s.decidedById ? names.get(s.decidedById) ?? '' : '', note: s.note ?? '' })),
    }));
  }

  private async names(ids: string[]) {
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
