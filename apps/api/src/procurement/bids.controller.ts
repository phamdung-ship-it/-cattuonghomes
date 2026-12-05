import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { packagePrices } from '../cost/control';
import type { BidChannel, CheckVerdict } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

const CHANNELS: BidChannel[] = ['DIRECT', 'POST', 'EMAIL', 'SYSTEM'];
const VERDICTS: CheckVerdict[] = ['PASS', 'FAIL', 'NOT_APPLICABLE'];
const PANEL_ROLES = ['Tổ trưởng', 'Thành viên', 'Thư ký'];

class BidDto {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) bidder?: string;
  @IsOptional() @IsString() @Length(0, 20) taxCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) notInvitedReason?: string;
  @IsOptional() @IsIn(CHANNELS) channel?: BidChannel;
  @IsOptional() @IsDateString() receivedAt?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) beforeTax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string;
  @IsOptional() @IsInt() @Min(0) durationDays?: number | null;
  @IsOptional() @IsDateString({ strict: true }) validUntil?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) bondIssuer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bondNumber?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) bondValue?: string | null;
  @IsOptional() @IsDateString({ strict: true }) bondUntil?: string | null;
}
class VerdictDto {
  @IsIn(VERDICTS) conclusion!: CheckVerdict;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) reason?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) value?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) evidence?: string;
}
class MemberDto {
  @IsUUID() userId!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) expertise?: string;
  @IsOptional() @IsIn(PANEL_ROLES) role?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) appointmentRef?: string;
  @IsOptional() @IsBoolean() noConflict?: boolean;
  @IsOptional() @IsBoolean() signedReport?: boolean;
}

/** MN-54 «HSĐX + đánh giá» (SCR-T4-04): proposals received, the check by criterion, the panel and its report. */
@Controller('procurement')
export class BidsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('packages/:packageId/bids')
  @Need('pm.contracts.view')
  async list(@Param('packageId', ParseUUIDPipe) packageId: string, @Req() req: AuthedRequest) {
    const p = await this.prisma.procPackage.findUnique({ where: { id: packageId }, include: { rfps: { where: { status: 'ISSUED' }, include: { invitees: true }, take: 1 }, panel: true } });
    if (!p) throw new NotFoundException('Không tìm thấy gói thầu.');
    const bids = await this.prisma.bid.findMany({ where: { packageId }, include: { checks: { orderBy: { criterion: 'asc' } } }, orderBy: { receivedAt: 'asc' } });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: p.panel.map((m) => m.userId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const rfp = p.rfps[0];
    const checks = bids.flatMap((b) => b.checks);
    const prices = can(req.auth, 'pm.payments');
    return {
      rfp: rfp ? { id: rfp.id, deadline: rfp.deadline, invitees: rfp.invitees.map((i) => i.bidder), preparedById: rfp.preparedById } : null,
      cards: { bids: bids.length, lines: checks.length, proposals: checks.filter((c) => c.proposal && !c.conclusion).length, agreement: checks.filter((c) => c.proposal && c.conclusion).length ? Math.round((checks.filter((c) => c.proposal && c.conclusion === c.proposal).length * 1000) / checks.filter((c) => c.proposal && c.conclusion).length) / 10 : null },
      bids: bids.map((b) => ({
        ...b, receivedAt: b.receivedAt, validUntil: day(b.validUntil), bondUntil: day(b.bondUntil), beforeTax: prices ? b.beforeTax.toFixed(0) : null, tax: prices ? b.tax.toFixed(0) : null, afterTax: prices ? b.afterTax.toFixed(0) : null,
        bondValue: b.bondValue?.toFixed(0) ?? null, invited: !rfp || rfp.invitees.some((i) => i.bidder === b.bidder || (i.taxCode && i.taxCode === b.taxCode)),
        flags: [...(rfp?.deadline && b.receivedAt > rfp.deadline ? ['Nộp sau hạn'] : []), ...(b.notInvitedReason ? ['Không trong danh sách mời'] : [])],
      })),
      panel: p.panel.map((m) => ({ ...m, name: people.get(m.userId) ?? '' })),
      mine: { member: p.panel.some((m) => m.userId === req.auth.sub), drafter: rfp?.preparedById === req.auth.sub },
    };
  }

  @Post('packages/:packageId/bids')
  @Need('pm.contracts')
  async create(@Param('packageId', ParseUUIDPipe) packageId: string, @Body(body(BidDto)) dto: BidDto, @Req() req: AuthedRequest) {
    const rfp = await this.prisma.rfp.findFirst({ where: { packageId, status: 'ISSUED' }, include: { invitees: true } });
    if (!rfp) throw new ConflictException('Gói chưa phát hành hồ sơ yêu cầu.');
    if (!dto.bidder || !dto.receivedAt || !dto.beforeTax) throw new BadRequestException('Cần nhà thầu, ngày giờ nhận và giá dự thầu.');
    const invited = rfp.invitees.some((i) => i.bidder === dto.bidder || (i.taxCode && i.taxCode === dto.taxCode));
    if (!invited && !dto.notInvitedReason) throw new BadRequestException('Nhà thầu không trong danh sách mời: ghi lý do nhận hồ sơ.');
    const n = await this.prisma.bid.count({ where: { packageId } });
    return this.prisma.bid.create({ data: { ...this.data(dto), packageId, code: `HSDX-${String(n + 1).padStart(2, '0')}`, bidder: dto.bidder, receivedAt: new Date(dto.receivedAt), beforeTax: dto.beforeTax, afterTax: (BigInt(dto.beforeTax) + BigInt(dto.tax ?? '0')).toString(), createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e));
  }

  @Patch('bids/:id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(BidDto)) dto: BidDto) {
    const b = await this.bid(id);
    if (b.checks.some((c) => c.conclusion)) throw new ConflictException('Hồ sơ đã có kết luận của tổ chấm, không sửa được.');
    const before = dto.beforeTax ?? b.beforeTax.toFixed(0), tax = dto.tax ?? b.tax.toFixed(0);
    return this.prisma.bid.update({ where: { id }, data: { ...this.data(dto), ...(dto.bidder && { bidder: dto.bidder }), ...(dto.receivedAt && { receivedAt: new Date(dto.receivedAt) }), beforeTax: before, afterTax: (BigInt(before) + BigInt(tax)).toString() } });
  }

  @Delete('bids/:id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.bid(id);
    if (b.checks.some((c) => c.conclusion)) throw new ConflictException('Hồ sơ đã có kết luận của tổ chấm, không xoá được.');
    await this.prisma.bid.delete({ where: { id } });
    return { ok: true };
  }

  /** «Chạy kiểm tra»: after the deadline, one line per criterion of the template; the price line is proposed against the control price. */
  @Post('packages/:packageId/run-checks')
  @Need('pm.contracts')
  async run(@Param('packageId', ParseUUIDPipe) packageId: string) {
    const rfp = await this.prisma.rfp.findFirst({ where: { packageId, status: 'ISSUED' }, include: { template: { include: { criteria: true } }, package: true } });
    if (!rfp) throw new ConflictException('Gói chưa phát hành hồ sơ yêu cầu.');
    if (rfp.deadline && rfp.deadline > new Date()) throw new ConflictException('Chưa đến hạn nộp HSĐX; chỉ kiểm tra sau hạn.');
    const price = (await packagePrices(this.prisma, rfp.package.projectCode)).find((x) => x.id === packageId)?.control ?? null;
    const bids = await this.prisma.bid.findMany({ where: { packageId } });
    let made = 0;
    for (const b of bids) {
      for (const c of rfp.template.criteria) {
        const proposal: CheckVerdict | null = c.group === 'PRICE' && price !== null ? (BigInt(b.afterTax.toFixed(0)) <= price ? 'PASS' : 'FAIL') : null;
        const r = await this.prisma.bidCheck.upsert({
          where: { bidId_criterion: { bidId: b.id, criterion: c.code } }, update: { proposal },
          create: { bidId: b.id, criterion: c.code, group: c.group, content: c.content, proposal, value: c.group === 'PRICE' ? b.afterTax.toFixed(0) : '' },
        });
        if (r) made++;
      }
    }
    return { lines: made };
  }

  /** The panel's own conclusion; BR-401a: whoever drafted the HSYC does not judge the proposals. */
  @Post('checks/:id/conclude')
  @Need('pm.contracts.view')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(VerdictDto)) dto: VerdictDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.bidCheck.findUnique({ where: { id }, include: { bid: { include: { package: { include: { panel: true, rfps: true } } } } } });
    if (!c) throw new NotFoundException('Không tìm thấy dòng kiểm tra.');
    if (!c.bid.package.panel.some((m) => m.userId === req.auth.sub)) throw new ForbiddenException('Chỉ thành viên tổ chấm kết luận.');
    if (c.bid.package.rfps.some((r) => r.preparedById === req.auth.sub)) throw new ForbiddenException('Người lập hồ sơ yêu cầu không đánh giá hồ sơ đề xuất của chính gói đó.');
    if (c.proposal && dto.conclusion !== c.proposal && !dto.reason) throw new BadRequestException('Kết luận khác đề xuất: ghi lý do.');
    return this.prisma.bidCheck.update({ where: { id }, data: { conclusion: dto.conclusion, reason: dto.reason ?? '', ...(dto.value !== undefined && { value: dto.value }), ...(dto.evidence !== undefined && { evidence: dto.evidence }), decidedById: req.auth.sub } });
  }

  @Post('packages/:packageId/panel')
  @Need('pm.contracts')
  async addMember(@Param('packageId', ParseUUIDPipe) packageId: string, @Body(body(MemberDto)) dto: MemberDto) {
    if (await this.prisma.rfp.count({ where: { packageId, preparedById: dto.userId } })) throw new ConflictException('Người lập hồ sơ yêu cầu không ở trong tổ chấm của gói (tách vai).');
    return this.prisma.panelMember.create({ data: { packageId, userId: dto.userId, expertise: dto.expertise ?? '', role: dto.role ?? '', appointmentRef: dto.appointmentRef ?? '', noConflict: dto.noConflict ?? false, signedReport: dto.signedReport ?? false } })
      .catch((e) => friendlyWriteError(e, { unique: 'Người này đã ở trong tổ chấm.' }));
  }

  @Patch('panel/:id')
  @Need('pm.contracts')
  async editMember(@Param('id', ParseUUIDPipe) id: string, @Body(body(MemberDto)) dto: Partial<MemberDto>) {
    const { userId: _ignored, ...rest } = dto;
    return this.prisma.panelMember.update({ where: { id }, data: rest }).catch((e) => friendlyWriteError(e));
  }

  @Delete('panel/:id')
  @Need('pm.contracts')
  async removeMember(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.panelMember.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private async bid(id: string) {
    const b = await this.prisma.bid.findUnique({ where: { id }, include: { checks: true } });
    if (!b) throw new NotFoundException('Không tìm thấy HSĐX.');
    return b;
  }

  private data(d: BidDto) {
    const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
    return {
      ...(d.taxCode !== undefined && { taxCode: d.taxCode || null }), ...(d.notInvitedReason !== undefined && { notInvitedReason: d.notInvitedReason }), ...(d.channel && { channel: d.channel }),
      ...(d.tax !== undefined && { tax: d.tax || '0' }), ...(d.durationDays !== undefined && { durationDays: d.durationDays }), validUntil: date(d.validUntil), bondUntil: date(d.bondUntil),
      ...(d.bondIssuer !== undefined && { bondIssuer: d.bondIssuer }), ...(d.bondNumber !== undefined && { bondNumber: d.bondNumber }), ...(d.bondValue !== undefined && { bondValue: d.bondValue || null }),
    };
  }
}
