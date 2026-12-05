import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { decideOn, mayDecide, SALE_RULE } from './approval';
import { nextCode } from './common';
import { day } from '../schedule/schedule.service';
import { scheduleRows } from './receipts.controller';

export const NOTICE_KINDS = ['SIGN', 'PAYMENT', 'HANDOVER', 'PAPERS', 'TITLE', 'OTHER'] as const;
export const NOTICE_AUDIENCES = ['PROJECT', 'OVERDUE', 'DUE7', 'TO_SIGN', 'HANDOVER_READY', 'UNITS'] as const;
export const NOTICE_CHANNELS = ['ZNS', 'SMS', 'EMAIL', 'LETTER'] as const;

class NoticeDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsIn(NOTICE_KINDS) kind!: string;
  @IsIn(NOTICE_AUDIENCES) audience!: string;
  @IsIn(NOTICE_CHANNELS) channel!: string;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) block?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) content?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds?: string[];
  @IsOptional() @IsDateString({ strict: true }) fillOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) place?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) payDays?: number;
}
class DecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

const EDITABLE = ['DRAFT', 'REJECTED'];

/** Their «Thông báo khách hàng»: drafted, approved by the head of sales, then listed for the channel. */
@Controller('sale/customer-notices')
export class SaleCustomerNoticesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(SALE_RULE.customerNotice, async (r) => {
      await this.prisma.saleCustomerNotice.updateMany({ where: { approvalRequestId: r.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    await this.catchUp();
    const items = await this.prisma.saleCustomerNotice.findMany({ where: project ? { projectCode: project } : {}, orderBy: { createdAt: 'desc' } });
    return { items: await Promise.all(items.map(async (n) => ({ ...n, fillOn: day(n.fillOn), toOn: day(n.toOn), canDecide: n.status === 'PENDING' && (await mayDecide(this.approvals, this.auth, n.approvalRequestId, req.auth.sub)) }))), canEdit: this.canEdit(req) };
  }

  @Post()
  @Need('sale.view')
  async create(@Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    this.guard(req);
    return this.prisma.saleCustomerNotice.create({ data: { ...this.data(dto), code: await nextCode(this.prisma.saleCustomerNotice, 'TBKH'), createdById: req.auth.sub } });
  }

  @Put(':id')
  @Need('sale.view')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    this.guard(req);
    const n = await this.find(id);
    if (!EDITABLE.includes(n.status)) throw new ConflictException('Chỉ sửa thông báo nháp hoặc bị từ chối.');
    return this.prisma.saleCustomerNotice.update({ where: { id }, data: { ...this.data(dto), status: 'DRAFT' } });
  }

  /** «Xem trước người nhận»: the buyers the group picks today, one row per contract. */
  @Get(':id/recipients')
  @Need('sale.view')
  async recipients(@Param('id', ParseUUIDPipe) id: string) {
    return this.audience(await this.find(id));
  }

  @Post(':id/submit')
  @Need('sale.view')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.guard(req);
    const n = await this.find(id);
    if (!EDITABLE.includes(n.status)) throw new ConflictException('Thông báo đã trình duyệt.');
    const request = await this.approvals.submit({
      ruleCode: SALE_RULE.customerNotice, docRef: `SALE_CUSTOMER_NOTICE/${n.code}`, title: `Thông báo khách hàng ${n.code} · ${n.title}`.slice(0, 300), link: '/thong-bao-khach-hang',
      amount: 0, projectCode: n.projectCode, createdById: req.auth.sub, payload: { customerNoticeId: id },
    });
    return this.prisma.saleCustomerNotice.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } });
  }

  @Post(':id/decide')
  @Need('sale.view')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    if (n.status !== 'PENDING') throw new ConflictException('Thông báo không chờ duyệt.');
    await decideOn(this.approvals, n.approvalRequestId, req.auth.sub, dto.decision === 'APPROVE', dto.note);
    await this.catchUp();
    return this.prisma.saleCustomerNotice.update({ where: { id }, data: { decidedById: req.auth.sub } });
  }

  /** A request rejected or withdrawn in the approval centre sends its notice back to be edited. */
  private async catchUp() {
    const waiting = await this.prisma.saleCustomerNotice.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleCustomerNotice.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId)!, approvalRequestId: null } });
  }

  /** «Lập danh sách»: no gateway is connected, so the approved notice becomes the list of recipients to call, print or send. */
  @Post(':id/list')
  @Need('sale.view')
  async makeList(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.guard(req);
    const n = await this.find(id);
    // AC-KD-29: nothing leaves before the head of sales approves it.
    if (n.status !== 'APPROVED' && n.status !== 'LISTED') throw new ConflictException('Thông báo phải được Trưởng phòng duyệt trước khi gửi.');
    const people = await this.audience(n);
    await this.prisma.saleCustomerNotice.update({ where: { id }, data: { status: 'LISTED', recipients: people.length, listedAt: new Date() } });
    return people;
  }

  private async audience(n: { audience: string; projectCode: string | null; block: string; unitIds: string[]; content: string }) {
    const today = vnDay(new Date());
    const place = { ...(n.projectCode && { projectCode: n.projectCode }), ...(n.block && { unit: { block: n.block } }) };
    const pick = { id: true, contractNo: true, code: true, unit: { select: { code: true } }, customer: { select: { name: true, phone: true, email: true } } } as const;
    const byIds = async (ids: string[]) => this.prisma.saleContract.findMany({ where: { id: { in: ids }, ...place }, select: pick });
    let rows;
    if (n.audience === 'OVERDUE' || n.audience === 'DUE7' || n.audience === 'HANDOVER_READY') {
      const sched = await scheduleRows(this.prisma, today, { projectCode: n.projectCode || undefined });
      const late = new Set(sched.filter((r) => r.owed > 0n && r.dueOn < today).map((r) => r.contract.id));
      if (n.audience === 'OVERDUE') rows = await byIds([...late]);
      else if (n.audience === 'DUE7') rows = await byIds([...new Set(sched.filter((r) => r.owed > 0n && r.dueOn >= today && r.dueOn <= addDays(today, 7)).map((r) => r.contract.id))]);
      else rows = (await this.prisma.saleContract.findMany({ where: { status: 'SIGNED', ...place, OR: [{ handover: null }, { handover: { plannedOn: null, handedOn: null } }] }, select: pick })).filter((c) => !late.has(c.id));
    } else if (n.audience === 'UNITS') rows = await this.prisma.saleContract.findMany({ where: { unitId: { in: n.unitIds }, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: pick });
    else if (n.audience === 'TO_SIGN') rows = await this.prisma.saleContract.findMany({ where: { status: { in: ['DRAFT', 'LEGAL_REVIEW', 'READY'] }, ...place }, select: pick });
    else rows = await this.prisma.saleContract.findMany({ where: { status: 'SIGNED', ...place }, select: pick });
    // {cong_no}: what each contract owes today, read only when the text asks for it.
    const owed = new Map<string, bigint>();
    if (n.content.includes('{cong_no}')) for (const r of await scheduleRows(this.prisma, today, { projectCode: n.projectCode || undefined })) if (r.dueOn <= today) owed.set(r.contract.id, (owed.get(r.contract.id) ?? 0n) + r.owed);
    return rows.map((c) => ({
      contract: c.contractNo ?? c.code, unit: c.unit.code, name: c.customer.name, phone: c.customer.phone, email: c.customer.email,
      message: n.content.replaceAll('{ten_kh}', c.customer.name).replaceAll('{ma_can}', c.unit.code).replaceAll('{cong_no}', `${(owed.get(c.id) ?? 0n).toLocaleString('vi-VN')} đ`),
    }));
  }

  private data(dto: NoticeDto) {
    if (dto.audience !== 'PROJECT' && dto.block && !dto.projectCode) throw new BadRequestException('Chọn dự án trước khi chọn tòa.');
    // BR-KD-112: «Chọn từng căn» names its units.
    if (dto.audience === 'UNITS' && !dto.unitIds?.length) throw new BadRequestException('Chọn căn nhận thông báo.');
    return {
      title: dto.title, kind: dto.kind, audience: dto.audience, channel: dto.channel, projectCode: dto.projectCode || null, block: dto.block ?? '', content: dto.content ?? '',
      unitIds: dto.audience === 'UNITS' ? [...new Set(dto.unitIds)] : [], fillOn: dto.fillOn ? new Date(dto.fillOn) : null, toOn: dto.toOn ? new Date(dto.toOn) : null, place: dto.place ?? '', payDays: dto.payDays ?? 10,
    };
  }

  private async find(id: string) {
    const n = await this.prisma.saleCustomerNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('Không tìm thấy thông báo.');
    return n;
  }

  // Their sales, debt, files and care staff all write customer notices.
  private canEdit(req: AuthedRequest) { return req.auth.admin || can(req.auth, 'sale.crm', 'sale.care', 'sale.receipts'); }
  private guard(req: AuthedRequest) { if (!this.canEdit(req)) throw new ForbiddenException('Bạn không có quyền soạn thông báo khách hàng.'); }
}
