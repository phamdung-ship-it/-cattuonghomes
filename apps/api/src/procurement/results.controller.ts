import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { assertEditable, catchUp, sendRecord, withdrawRecord } from '../common/record-flow';
import { logBlock } from '../cost/blocks';
import { packagePrices } from '../cost/control';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { SELECTION_METHODS } from './catalog';

export const RESULT_RULE = 'SELECTION_RESULT';

class ResultDto {
  @IsOptional() @IsUUID() bidId?: string | null;
  @IsOptional() @IsIn(Object.keys(SELECTION_METHODS)) selectionMethod?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) winner?: string;
  @IsOptional() @IsString() @Length(0, 20) taxCode?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) beforeTax?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string;
  @IsOptional() @IsIn(['CONSTRUCTION', 'CONSULTING', 'INSPECTION', 'OTHER']) contractKind?: string;
  @IsOptional() @IsIn(['LUMP_SUM', 'FIXED_UNIT', 'ADJUSTED_UNIT', 'TIME_BASED']) priceType?: string;
  @IsOptional() @IsInt() @Min(0) durationDays?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) funding?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) decisionRef?: string;
  @IsOptional() @IsDateString({ strict: true }) decisionOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) summary?: string;
}
class ConsentDto {
  @IsBoolean() needsConsent!: boolean;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 1000) reason?: string;
}
class SignDto {
  @Transform(trim) @IsString() @Length(1, 120) signedRef!: string;
  @IsDateString({ strict: true }) signedOn!: string;
  @Transform(trim) @IsString() @Length(1, 200) signer!: string;
}

/** MN-54 → SCR-T4-05 «Trình kết quả lựa chọn nhà thầu», its BR-404 dry run, Pháp chế's Đ167 check and the signing record. */
@Controller('procurement')
export class ResultsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(RESULT_RULE, async (r) => {
      const id = (r.payload as { selectionResultId?: string }).selectionResultId;
      if (!id) return;
      const res = await this.prisma.selectionResult.findUnique({ where: { id } });
      if (!res || res.status !== 'PENDING') throw new ConflictException('Kết quả này không còn chờ duyệt.');
      if (res.needsConsent === null) throw new ConflictException('Pháp chế chưa xác nhận kết quả có thuộc diện chấp thuận của Tập đoàn hay không.');
      await this.prisma.$transaction([
        this.prisma.selectionResult.update({ where: { id }, data: { status: 'APPROVED', approvedAt: new Date() } }),
        this.prisma.procPackage.update({ where: { id: res.packageId }, data: { status: 'AWARDED', expectedContractor: res.winner } }),
      ]);
    });
  }

  @Get('packages/:packageId/result')
  @Need('pm.contracts.view')
  async get(@Param('packageId', ParseUUIDPipe) packageId: string) {
    const r = await this.prisma.selectionResult.findFirst({ where: { packageId }, orderBy: { createdAt: 'desc' } });
    if (!r) return null;
    const [row] = await catchUp(this.prisma, this.prisma.selectionResult as never, [r]);
    return { ...r, status: row!.status, beforeTax: r.beforeTax.toFixed(0), tax: r.tax.toFixed(0), afterTax: r.afterTax.toFixed(0), decisionOn: day(r.decisionOn), signedOn: day(r.signedOn), methodLabel: SELECTION_METHODS[r.selectionMethod] ?? r.selectionMethod };
  }

  @Post('packages/:packageId/result')
  @Need('pm.contracts')
  async create(@Param('packageId', ParseUUIDPipe) packageId: string, @Body(body(ResultDto)) dto: ResultDto, @Req() req: AuthedRequest) {
    const p = await this.prisma.procPackage.findUnique({ where: { id: packageId } });
    if (!p) throw new NotFoundException('Không tìm thấy gói thầu.');
    if (await this.prisma.selectionResult.count({ where: { packageId, status: { not: 'REJECTED' } } })) throw new ConflictException('Gói đã có kết quả lựa chọn.');
    const bid = dto.bidId ? await this.prisma.bid.findUnique({ where: { id: dto.bidId } }) : null;
    if (dto.bidId && (!bid || bid.packageId !== packageId)) throw new BadRequestException('HSĐX không thuộc gói này.');
    const winner = dto.winner ?? bid?.bidder, before = dto.beforeTax ?? bid?.beforeTax.toFixed(0), tax = dto.tax ?? bid?.tax.toFixed(0) ?? '0';
    if (!winner || !before) throw new BadRequestException('Cần nhà thầu được chọn và giá đề nghị trúng.');
    return this.prisma.selectionResult.create({ data: {
      ...this.data(dto), packageId, bidId: bid?.id ?? null, selectionMethod: dto.selectionMethod ?? p.selectionMethod ?? 'HTLC-CDT', winner, taxCode: dto.taxCode ?? bid?.taxCode ?? null,
      beforeTax: before, tax, afterTax: (BigInt(before) + BigInt(tax)).toString(), createdById: req.auth.sub,
    } });
  }

  @Patch('results/:id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ResultDto)) dto: ResultDto) {
    const r = await this.find(id);
    assertEditable(r);
    const before = dto.beforeTax ?? r.beforeTax.toFixed(0), tax = dto.tax ?? r.tax.toFixed(0);
    return this.prisma.selectionResult.update({ where: { id }, data: { ...this.data(dto), ...(dto.winner && { winner: dto.winner }), ...(dto.selectionMethod && { selectionMethod: dto.selectionMethod }), beforeTax: before, tax, afterTax: (BigInt(before) + BigInt(tax)).toString() } });
  }

  /** BR-404 dry run: what would stop the submission; no figure is shown, whoever asks. */
  @Get('results/:id/dry-run')
  @Need('pm.contracts.view')
  async dryRun(@Param('id', ParseUUIDPipe) id: string) {
    return { blockers: await this.blockers(await this.find(id)) };
  }

  @Post('results/:id/submit')
  @Need('pm.contracts')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.find(id);
    const p = await this.prisma.procPackage.findUniqueOrThrow({ where: { id: r.packageId } });
    const blocked = await this.blockers(r);
    if (blocked.length) {
      await logBlock(this.prisma, req.auth, { project: p.projectCode, rule: 'BR-404', kind: 'Kết quả lựa chọn', ref: p.code, summary: blocked.join('; ') });
      throw new ConflictException(`Chưa trình được: ${blocked.join('; ')}.`);
    }
    return sendRecord(this.approvals, this.prisma.selectionResult as never, r, {
      ruleCode: RESULT_RULE, docRef: `KQLCNT-${p.code}`, title: `Kết quả lựa chọn nhà thầu gói ${p.code} · ${r.winner}`, amount: Number(r.afterTax), link: `/goi-dang-lua-chon?project=${p.projectCode}&goi=${p.id}&tab=ket-qua`,
      projectCode: p.projectCode, packageCode: p.code, createdById: req.auth.sub, payload: { selectionResultId: r.id },
    });
  }

  @Post('results/:id/withdraw')
  @Need('pm.contracts')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.selectionResult as never, await this.find(id), req.auth.sub);
  }

  /** PCKS at the check step: whether the award needs the Group's consent (Đ167). */
  @Post('results/:id/consent')
  @Need('pm.vouchers.confirm')
  async consent(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConsentDto)) dto: ConsentDto) {
    const r = await this.find(id);
    if (r.status !== 'PENDING' && r.status !== 'DRAFT') throw new ConflictException('Kết quả đã xử lý xong.');
    if (!dto.needsConsent && !dto.reason?.trim()) throw new BadRequestException('Ghi lý do không thuộc diện chấp thuận.');
    return this.prisma.selectionResult.update({ where: { id }, data: { needsConsent: dto.needsConsent, consentReason: dto.reason ?? '' } });
  }

  /** The signed decision: its number and date on the paper, the time it was filed here, who signed. */
  @Post('results/:id/sign')
  @Need('pm.contracts')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignDto)) dto: SignDto) {
    const r = await this.find(id);
    if (r.status !== 'APPROVED') throw new ConflictException('Kết quả cần được duyệt trước khi ghi bản ký.');
    return this.prisma.selectionResult.update({ where: { id }, data: { signedRef: dto.signedRef, signedOn: new Date(dto.signedOn), signer: dto.signer, signedAt: new Date() } });
  }

  private async find(id: string) {
    const r = await this.prisma.selectionResult.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy kết quả lựa chọn.');
    return { ...r, status: (await catchUp(this.prisma, this.prisma.selectionResult as never, [r]))[0]!.status };
  }

  /** BR-404: an issued HSYC past its deadline, a winner among the bids passing every criterion the panel concluded, within the control price, the report signed. */
  private async blockers(r: { packageId: string; bidId: string | null; afterTax: { toFixed(n: number): string }; selectionMethod: string }) {
    const out: string[] = [];
    const p = await this.prisma.procPackage.findUniqueOrThrow({ where: { id: r.packageId }, include: { rfps: { where: { status: 'ISSUED' } }, panel: true } });
    // Direct appointment and own execution take no proposals: the decision itself is the record.
    const competitive = r.selectionMethod === 'HTLC-CGCT' || r.selectionMethod === 'HTLC-DTRR';
    if (competitive) {
      const rfp = p.rfps[0];
      if (!rfp) out.push('chưa phát hành hồ sơ yêu cầu');
      else if (rfp.deadline && rfp.deadline > new Date()) out.push('chưa đến hạn nộp hồ sơ đề xuất');
      if (!r.bidId) out.push('chưa chọn hồ sơ đề xuất trúng');
      else {
        const checks = await this.prisma.bidCheck.findMany({ where: { bidId: r.bidId } });
        if (!checks.length || checks.some((c) => !c.conclusion)) out.push('tổ chấm chưa kết luận đủ các tiêu chí');
        if (checks.some((c) => c.conclusion === 'FAIL')) out.push('hồ sơ được chọn không đạt tiêu chí');
      }
      if (!p.panel.length || p.panel.some((m) => !m.signedReport || !m.noConflict)) out.push('tổ chấm chưa ký báo cáo hoặc chưa cam kết không xung đột lợi ích');
    }
    const price = (await packagePrices(this.prisma, p.projectCode)).find((x) => x.id === p.id)?.control ?? null;
    if (price === null) out.push('gói chưa có giá gói kiểm soát');
    else if (BigInt(r.afterTax.toFixed(0)) > price) out.push('giá đề nghị trúng vượt giá gói');
    return out;
  }

  private data(d: ResultDto) {
    return {
      ...(d.contractKind !== undefined && { contractKind: d.contractKind }), ...(d.priceType !== undefined && { priceType: d.priceType }), ...(d.durationDays !== undefined && { durationDays: d.durationDays }),
      ...(d.funding !== undefined && { funding: d.funding }), ...(d.decisionRef !== undefined && { decisionRef: d.decisionRef }), ...(d.decisionOn !== undefined && { decisionOn: d.decisionOn ? new Date(d.decisionOn) : null }),
      ...(d.issuer !== undefined && { issuer: d.issuer }), ...(d.summary !== undefined && { summary: d.summary }), ...(d.taxCode !== undefined && { taxCode: d.taxCode || null }),
    };
  }
}
