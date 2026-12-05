import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleRepair } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addWorkHours, BAN_HEAD, BAN_LEASE, BAN_RULE, isBan, workCalendar } from './ban';
import { big, filesOn, holdersOf, nextCode, vnToday } from './common';
import { money } from './deal';
import { LEASE_RULES, LIVE_LEASE, rulesOf } from './lease';
import { settingOf } from './products.controller';

const STATUSES = ['OPEN', 'ESTIMATED', 'IN_APPROVAL', 'APPROVED', 'DONE', 'ACCEPTED', 'REJECTED', 'CLOSED'] as const;
export const REPAIR_LABEL: Record<string, string> = {
  OPEN: 'Mới tiếp nhận', ESTIMATED: 'Đã dự toán', IN_APPROVAL: 'Chờ duyệt chi phí', APPROVED: 'Đang thi công', DONE: 'Chờ nghiệm thu', ACCEPTED: 'Đã nghiệm thu', REJECTED: 'Không được duyệt', CLOSED: 'Chuyển bên khác xử lý',
};
export const PRIORITY_LABEL: Record<string, string> = { URGENT: 'Khẩn cấp', NORMAL: 'Thông thường', UPGRADE: 'Nâng cấp' };
export const PAYER_LABEL: Record<string, string> = { BAN: 'Ban chịu', TENANT: 'Người thuê chịu', WARRANTY: 'Bảo hành nhà thầu', BUILDING: 'Phần chung toà nhà' };
const SOURCE_LABEL: Record<string, string> = { TENANT: 'Người thuê yêu cầu', CHECK: 'Kiểm tra định kỳ', SALE: 'Chuẩn bị bán, cho thuê' };
const HOUR = 3_600_000;

class RepairDto {
  @IsUUID() unitId!: string;
  @Transform(trim) @IsString() @Length(2, 200) requester!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsIn(Object.keys(SOURCE_LABEL)) source!: string;
  @Transform(lines) @IsString() @Length(5, 2000) description!: string;
}
class RespondDto {
  @IsIn(Object.keys(PRIORITY_LABEL)) priority!: string;
  @IsIn(Object.keys(PAYER_LABEL)) payer!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class QuoteDto {
  @Transform(trim) @IsString() @Length(2, 200) supplier!: string;
  @IsInt() @Min(1) @Max(100_000_000_000) amount!: number;
}
class ItemDto {
  @Transform(trim) @IsString() @Length(2, 300) item!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) contractor?: string;
  @IsInt() @Min(0) @Max(100_000_000_000) estimate!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => QuoteDto) quotes?: QuoteDto[];
}
class EstimateDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ItemDto) items!: ItemDto[];
}
class DoneDto {
  @IsDateString({ strict: true }) doneOn!: string;
  @IsInt() @Min(0) @Max(100_000_000_000) cost!: number;
}
class AcceptDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) tenantConfirm?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

/**
 * QT-10 (BM-12): a repair answered within the working hours, sorted urgent / normal / upgrade, paid by whoever the lease says;
 * the Ban's cost is estimated with quotes above the threshold and approved per the matrix (SALE_REPAIR_BAN), done within 24 hours
 * or 7 days, accepted with photos before and after and the tenant's confirmation, and the cost lands on the unit's file.
 */
@Controller('sale/repairs')
export class SaleRepairsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(BAN_RULE.repair, async (r) => {
      const t = await this.prisma.saleRepair.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!t) return;
      const now = new Date();
      await this.prisma.saleRepair.update({ where: { id: t.id }, data: { status: 'APPROVED', approvedAt: now, dueBy: t.dueBy ?? (await this.due(t, now)) } });
      await this.notifications.notify([t.createdById], { title: `Đã duyệt chi phí sửa chữa ${t.code}`, body: 'Báo lịch thi công cho người thuê.', link: this.link(t.id) });
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.catchUp();
    const status = listParam(q.status, STATUSES);
    const now = new Date();
    const where: Prisma.SaleRepairWhereInput = {
      ...(q.project && { projectCode: q.project }), ...(status && { status: { in: status } }), ...(q.unit && { unitId: q.unit }),
      ...(q.q?.trim() && { OR: [{ code: { contains: q.q.trim(), mode: 'insensitive' } }, { unit: { code: { contains: q.q.trim(), mode: 'insensitive' } } }, { requester: { contains: q.q.trim(), mode: 'insensitive' } }] }),
      ...(q.late === 'true' && { OR: [{ respondedAt: null, respondBy: { lt: now } }, { status: 'APPROVED', dueBy: { lt: now } }] }),
    };
    const page = await paged(this.prisma.saleRepair.findMany({ where, include: { unit: { select: { code: true } } }, ...pageArgs(q, ['code', 'receivedAt', 'estimate'], 'receivedAt:desc') }), this.prisma.saleRepair.count({ where }));
    return { ...page, items: page.items.map((t) => ({ ...this.view(t, now), unit: t.unit.code })), canEdit: can(req.auth, 'sale.lease') };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const t = await this.prisma.saleRepair.findUnique({ where: { id }, include: { unit: { select: { code: true, kind: true } } } });
    if (!t) throw new NotFoundException('Không tìm thấy phiếu bảo trì.');
    const rules = rulesOf((await settingOf(this.prisma, t.projectCode)).leaseRules, LEASE_RULES);
    const lease = t.leaseId ? await this.prisma.saleLease.findUnique({ where: { id: t.leaseId }, select: { id: true, code: true, tenantName: true } }) : null;
    const edit = can(req.auth, 'sale.lease');
    return {
      ...this.view(t, new Date()), unit: t.unit, lease, items: t.items, note: t.note, approvalRequestId: t.approvalRequestId, photos: await filesOn(this.prisma, 'salerepair', id),
      rules: { quoteAbove: rules.quoteAbove, quotes: rules.quotes, repairPhotos: rules.repairPhotos },
      can: {
        edit: edit && t.status === 'OPEN', respond: edit && t.status === 'OPEN', estimate: edit && ['OPEN', 'ESTIMATED', 'REJECTED'].includes(t.status) && t.payer === 'BAN',
        submit: edit && t.status === 'ESTIMATED', done: edit && (t.status === 'APPROVED' || (t.status === 'IN_APPROVAL' && t.priority === 'URGENT')), accept: edit && t.status === 'DONE', files: edit,
      },
    };
  }

  /** Step 1: from the tenant, a quarterly check or getting a unit ready; the answer is due within the working hours. */
  @Post()
  @Need('sale.lease')
  async create(@Body(body(RepairDto)) dto: RepairDto, @Req() req: AuthedRequest) {
    const unit = await this.prisma.saleUnit.findUnique({ where: { id: dto.unitId }, select: { projectCode: true } });
    if (!unit) throw new NotFoundException('Không tìm thấy sản phẩm.');
    if (!(await isBan(this.prisma, unit.projectCode))) throw new ConflictException('Phiếu bảo trì áp dụng cho dự án của Ban.');
    const s = await settingOf(this.prisma, unit.projectCode);
    const rules = rulesOf(s.leaseRules, LEASE_RULES);
    const now = new Date();
    const line = await this.prisma.saleLeaseLine.findFirst({ where: { unitId: dto.unitId, endedOn: null, lease: { status: { in: LIVE_LEASE } } }, select: { leaseId: true } });
    const t = await this.prisma.saleRepair.create({
      data: {
        code: await nextCode(this.prisma.saleRepair, 'BT', now), projectCode: unit.projectCode, unitId: dto.unitId, leaseId: line?.leaseId ?? null, requester: dto.requester, phone: dto.phone ?? '',
        source: dto.source, description: dto.description, receivedAt: now, respondBy: addWorkHours(now, rules.respondHours, await workCalendar(this.prisma), s.workFrom, s.workTo), createdById: req.auth.sub,
      },
    });
    await this.notifications.notify((await holdersOf(this.prisma, BAN_LEASE)).filter((u) => u !== req.auth.sub), { title: `Phiếu bảo trì mới ${t.code}`, body: `Phản hồi trong ${rules.respondHours} giờ làm việc`, link: this.link(t.id) });
    return this.get(t.id, req);
  }

  @Patch(':id')
  @Need('sale.lease')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RepairDto)) dto: RepairDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (t.status !== 'OPEN') throw new ConflictException('Phiếu đã xử lý, không sửa được.');
    if (dto.unitId !== t.unitId) throw new BadRequestException('Không chuyển phiếu sang sản phẩm khác.');
    await this.prisma.saleRepair.update({ where: { id }, data: { requester: dto.requester, phone: dto.phone ?? '', source: dto.source, description: dto.description } });
    return this.get(id, req);
  }

  @Delete(':id')
  @Need('sale.lease')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.find(id);
    if (t.status !== 'OPEN' || t.respondedAt) throw new ConflictException('Phiếu đã phản hồi; đóng phiếu thay vì xoá.');
    await this.prisma.saleRepair.delete({ where: { id } });
    return { ok: true };
  }

  /**
   * Steps 1–3: the answer, the priority and who pays. Common parts and contractor warranty go to whoever owns them (no Ban budget);
   * the tenant's own cost needs no approval; the Ban's cost is estimated next.
   */
  @Post(':id/respond')
  @Need('sale.lease')
  async respond(@Param('id', ParseUUIDPipe) id: string, @Body(body(RespondDto)) dto: RespondDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (t.status !== 'OPEN') throw new ConflictException('Phiếu đã phản hồi.');
    const now = new Date();
    const status = dto.payer === 'WARRANTY' || dto.payer === 'BUILDING' ? 'CLOSED' : dto.payer === 'TENANT' ? 'APPROVED' : 'OPEN';
    const draft = { ...t, priority: dto.priority };
    await this.prisma.saleRepair.update({
      where: { id },
      data: { respondedAt: t.respondedAt ?? now, priority: dto.priority, payer: dto.payer, note: dto.note ?? '', status, ...(status === 'APPROVED' && { approvedAt: now, dueBy: await this.due(draft, now) }), ...(dto.priority === 'URGENT' && { dueBy: await this.due(draft, now) }) },
    });
    return this.get(id, req);
  }

  /** Step 3: items and estimates; an item above the project's threshold carries at least the required number of quotes. */
  @Post(':id/estimate')
  @Need('sale.lease')
  async estimate(@Param('id', ParseUUIDPipe) id: string, @Body(body(EstimateDto)) dto: EstimateDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!['OPEN', 'ESTIMATED', 'REJECTED'].includes(t.status) || t.payer !== 'BAN') throw new ConflictException('Chỉ dự toán phiếu Ban chịu chi phí, chưa trình duyệt.');
    const rules = rulesOf((await settingOf(this.prisma, t.projectCode)).leaseRules, LEASE_RULES);
    const short = dto.items.find((x) => x.estimate > rules.quoteAbove && (x.quotes?.length ?? 0) < rules.quotes);
    if (short) throw new BadRequestException(`Hạng mục «${short.item}» trên ${money(rules.quoteAbove)} cần tối thiểu ${rules.quotes} báo giá.`);
    const total = dto.items.reduce((s, x) => s + x.estimate, 0);
    await this.prisma.saleRepair.update({ where: { id }, data: { items: dto.items as unknown as Prisma.InputJsonValue, estimate: total, status: 'ESTIMATED' } });
    return this.get(id, req);
  }

  /** Step 4: the amount decides who signs (matrix); urgent work may start on the Giám đốc Ban's word while the papers follow. */
  @Post(':id/submit')
  @Need('sale.lease')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.prisma.saleRepair.findUnique({ where: { id }, include: { unit: { select: { code: true } } } });
    if (!t) throw new NotFoundException('Không tìm thấy phiếu bảo trì.');
    if (t.status !== 'ESTIMATED') throw new ConflictException('Lập dự toán trước khi trình duyệt.');
    const request = await this.approvals.submit({
      ruleCode: BAN_RULE.repair, docRef: `SALE_REPAIR/${t.code}`, link: this.link(id), amount: Number(t.estimate), projectCode: t.projectCode, createdById: req.auth.sub,
      title: `Sửa chữa ${t.code} · căn ${t.unit.code} · ${PRIORITY_LABEL[t.priority ?? 'NORMAL']} · ${money(big(t.estimate))}`.slice(0, 300), payload: { repairId: id },
    });
    await this.prisma.saleRepair.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
    if (t.priority === 'URGENT') await this.notifications.notify(await holdersOf(this.prisma, BAN_HEAD), { title: `Sửa chữa khẩn cấp ${t.code} chờ duyệt`, body: 'Duyệt qua điện thoại, hoàn thiện hồ sơ sau.', link: this.link(id) });
    return this.get(id, req);
  }

  @Post(':id/done')
  @Need('sale.lease')
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!(t.status === 'APPROVED' || (t.status === 'IN_APPROVAL' && t.priority === 'URGENT'))) throw new ConflictException('Chi phí chưa được duyệt.');
    if (dto.doneOn > vnToday()) throw new BadRequestException('Ngày hoàn thành không được sau hôm nay.');
    await this.prisma.saleRepair.update({ where: { id }, data: { status: 'DONE', doneAt: new Date(`${dto.doneOn}T12:00:00+07:00`), cost: dto.cost } });
    return this.get(id, req);
  }

  /** Step 6: photos before and after on the ticket, and the tenant's confirmation when the unit is leased. */
  @Post(':id/accept')
  @Need('sale.lease')
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body(body(AcceptDto)) dto: AcceptDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (t.status !== 'DONE') throw new ConflictException('Chỉ nghiệm thu hạng mục đã hoàn thành.');
    const rules = rulesOf((await settingOf(this.prisma, t.projectCode)).leaseRules, LEASE_RULES);
    if ((await filesOn(this.prisma, 'salerepair', id)) < rules.repairPhotos) throw new ConflictException(`Đính kèm tối thiểu ${rules.repairPhotos} ảnh trước và sau khi sửa.`);
    if (t.leaseId && !dto.tenantConfirm) throw new BadRequestException('Ghi tên người thuê xác nhận nghiệm thu.');
    await this.prisma.saleRepair.update({ where: { id }, data: { status: 'ACCEPTED', acceptedAt: new Date(), tenantConfirm: dto.tenantConfirm ?? '', ...(dto.note && { note: [t.note, dto.note].filter(Boolean).join('\n') }) } });
    return this.get(id, req);
  }

  /** Step 7: the cost of each unit's accepted work the Ban paid for, for its file and price. */
  static async unitCosts(prisma: PrismaService, unitIds: string[]) {
    const rows = await prisma.saleRepair.groupBy({ by: ['unitId'], where: { unitId: { in: unitIds }, status: 'ACCEPTED', payer: 'BAN' }, _sum: { cost: true } });
    return new Map(rows.map((r) => [r.unitId, big(r._sum.cost)]));
  }

  private async due(t: Pick<SaleRepair, 'projectCode' | 'priority'>, from: Date) {
    const rules = rulesOf((await settingOf(this.prisma, t.projectCode)).leaseRules, LEASE_RULES);
    return new Date(from.getTime() + (t.priority === 'URGENT' ? rules.urgentHours : rules.normalDays * 24) * HOUR);
  }

  private async catchUp() {
    const waiting = await this.prisma.saleRepair.findMany({ where: { status: 'IN_APPROVAL' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleRepair.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId) === 'REJECTED' ? 'REJECTED' : 'ESTIMATED', approvalRequestId: null } });
  }

  private link = (id: string) => `/bao-tri?id=${id}`;

  private async find(id: string) {
    const t = await this.prisma.saleRepair.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy phiếu bảo trì.');
    return t;
  }

  private view(t: SaleRepair, now: Date) {
    return {
      id: t.id, code: t.code, projectCode: t.projectCode, unitId: t.unitId, leaseId: t.leaseId, requester: t.requester, phone: t.phone, source: t.source, sourceLabel: SOURCE_LABEL[t.source] ?? t.source, description: t.description,
      receivedAt: t.receivedAt, respondBy: t.respondBy, respondedAt: t.respondedAt, priority: t.priority, priorityLabel: t.priority ? PRIORITY_LABEL[t.priority] : null, payer: t.payer, payerLabel: t.payer ? PAYER_LABEL[t.payer] : null,
      estimate: t.estimate.toString(), status: t.status, statusLabel: REPAIR_LABEL[t.status], dueBy: t.dueBy, doneAt: t.doneAt, cost: t.cost?.toString() ?? null, acceptedAt: t.acceptedAt, tenantConfirm: t.tenantConfirm,
      respondLate: !t.respondedAt && t.respondBy < now, doneLate: !!t.dueBy && !t.doneAt && t.dueBy < now && !['CLOSED', 'REJECTED'].includes(t.status),
    };
  }
}
