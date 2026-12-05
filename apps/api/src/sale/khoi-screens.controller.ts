import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { Response } from 'express';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleNoxhFile } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { MONEY_RULES } from './ban-rules';
import { withVat } from './deal';
import { payReached, recon } from './handovers.controller';
import { big, filesOn, maskId, nextCode, ownOnly, seesPii, unmasked } from './common';
import { APPENDIX_LEVEL, appendixCatchUp, CONTRACT_DAYS, drawContract, templates } from './contracts.controller';
import { settingOf } from './products.controller';
import { rulesOf } from './lease';
import { placeUnits, unitPlace } from './place';
import { contractIn, khoiScope, asSource } from './khoi-scope';

class PersonDto {
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) idNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) relation?: string;
  @IsOptional() @IsDateString({ strict: true }) birthDate?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) oldIdNo?: string;
  @IsOptional() @IsDateString({ strict: true }) idIssuedOn?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) idIssuedBy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) job?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) policy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) certifier?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) housing?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) province?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) district?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) ward?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) income?: string;
}
class PaperDto {
  @Transform(trim) @IsString() @Length(1, 300) item!: string;
  @IsInt() @Min(0) @Max(99) qty!: number;
  @IsBoolean() ok!: boolean;
}
class NoxhDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsUUID() unitId?: string | null;
  @IsOptional() @IsUUID() customerId?: string | null;
  @IsIn(['BUY', 'RENT']) kind!: 'BUY' | 'RENT';
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsOptional() @IsDateString({ strict: true }) planSignOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) signPlace?: string;
  @IsOptional() @IsIn(['NOT_REACHED', 'BOOKED']) signStatus?: string;
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PersonDto) household!: PersonDto[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) target?: string;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => PaperDto) items!: PaperDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) supplementNote?: string;
  @IsOptional() @IsDateString({ strict: true }) supplementDue?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) certifier?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) province?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) district?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) ward?: string;
  @IsOptional() @IsDateString({ strict: true }) sxdSubmitOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) sxdResultOn?: string | null;
  @IsOptional() @IsUUID() bookingId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) unitText?: string;
  @IsOptional() @IsIn(['RENT', 'SALE']) salePlan?: 'RENT' | 'SALE';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bankAccount?: string;
}
class NoxhBulkDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[];
  /** Missing: only the SXD submission date is written. */
  @IsOptional() @IsIn(['DRAFT', 'REVIEW', 'APPROVED']) status?: 'DRAFT' | 'REVIEW' | 'APPROVED';
  @IsOptional() @IsDateString({ strict: true }) sxdSubmitOn?: string;
  @IsOptional() @IsIn(['OK', 'REFUSED']) result?: 'OK' | 'REFUSED';
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNo?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class NoxhReviewDto {
  @IsIn(['FIRST', 'CROSS', 'ORIGINAL']) step!: 'FIRST' | 'CROSS' | 'ORIGINAL';
  @IsIn(['PASS', 'MISSING']) conclusion!: 'PASS' | 'MISSING';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class SxdDto {
  @IsIn(['OK', 'REFUSED']) result!: 'OK' | 'REFUSED';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNo?: string;
  @IsOptional() @IsDateString({ strict: true }) on?: string;
}
/** Luật Nhà ở 2023 Điều 76: the groups that may buy or rent social housing. */
export const NOXH_TARGETS = [
  'Người có công với cách mạng, thân nhân liệt sĩ', 'Hộ nghèo, cận nghèo tại khu vực nông thôn', 'Hộ nghèo, cận nghèo tại khu vực nông thôn thường xuyên bị thiên tai',
  'Hộ nghèo, cận nghèo tại khu vực đô thị', 'Người thu nhập thấp tại khu vực đô thị', 'Công nhân, người lao động tại doanh nghiệp, hợp tác xã',
  'Sĩ quan, quân nhân chuyên nghiệp, công an, người làm công tác cơ yếu', 'Cán bộ, công chức, viên chức', 'Người đã trả lại nhà ở công vụ',
  'Hộ gia đình, cá nhân bị thu hồi đất, giải tỏa, phá dỡ nhà ở', 'Học sinh, sinh viên',
];
class LoanDto {
  @IsOptional() @IsIn(['YES', 'NO']) status?: 'YES' | 'NO' | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) bank?: string;
  @IsOptional() @IsBoolean() doc3?: boolean;
}

class SignAppendixDto {
  @IsDateString({ strict: true }) signedOn!: string;
}

const NOXH_STATUS = ['DRAFT', 'REVIEW', 'APPROVED', 'RETURNED'] as const;
type Paper = { item: string; qty: number; ok: boolean };
type Person = { name: string; idNo?: string; phone?: string; relation?: string; policy?: string; certifier?: string; housing?: string; income?: string; province?: string; district?: string; ward?: string };
/** BR-KD-43: the Mẫu 4 columns of the householder that must be filled before the file goes to SXD. */
const M4_NEED = [['policy', 'Đối tượng chính sách được hưởng NOXH'], ['housing', 'Điều kiện nhà ở'], ['income', 'Điều kiện thu nhập'], ['province', 'Tỉnh'], ['ward', 'Thị trấn / xã / phường']] as const;
/** The householder's Mẫu 4 row; files filled before the per-person columns keep these on the file itself. */
const headOf = (f: SaleNoxhFile): Person => {
  const h = (f.household as Person[])[0] ?? { name: '' };
  return { ...h, policy: h.policy || f.target, certifier: h.certifier || f.certifier, province: h.province || f.province, district: h.district || f.district, ward: h.ward || f.ward };
};
const m4Missing = (f: SaleNoxhFile) => { const h = headOf(f); return M4_NEED.filter(([k]) => !h[k]?.trim()).map(([, l]) => l); };
/** «Kết quả kiểm tra» of the Khối's file: unchecked without papers, «đủ» when every paper is in, else «cần bổ sung». */
const check = (items: Paper[]) => (!items.length ? 'UNCHECKED' : items.every((i) => i.ok) ? 'OK' : 'MISSING');
const date = (v?: string | null) => (v ? new Date(v) : null);
const LIVE = ['SIGNED', 'LIQUIDATING'] as const;
const rowHouse = (kind: string) => /liền kề|shophouse/i.test(kind);

/** Screens of the Khối's Kinh doanh menu that Home lacked: NOXH files, signing calendar, tri-party loans, appendices,
 * handover notices, plan and flow, agents' allocation and commission policies. */
/** Their «Nguồn» of a receipt: matched from the bank statement, loaded from a workbook (no one typed it), or typed by sales. */
const sourceOf = (r: { bankLineId?: string | null; createdById: string | null; source?: string }) => (r.source === 'TCKT' ? 'Từ Tài chính' : r.bankLineId ? 'Sao kê ngân hàng' : r.source === 'EXCEL' ? 'Nhập tệp Excel' : r.createdById ? 'Phòng KD nhập' : 'Nhập tệp');

@Controller('sale')
export class SaleKhoiScreensController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('noxh-files')
  @Need('sale.view')
  async noxhList(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const base = await this.noxhWhere(q);
    const where = { ...base, ...(q.status && (NOXH_STATUS as readonly string[]).includes(q.status) && { status: q.status }) };
    const [page, counts] = await Promise.all([
      paged(this.prisma.saleNoxhFile.findMany({ where, ...pageArgs(q, ['receivedOn', 'code', 'planSignOn?'], 'receivedOn:desc', 'code') }), this.prisma.saleNoxhFile.count({ where })),
      this.prisma.saleNoxhFile.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    const ids = (k: 'unitId' | 'customerId' | 'bookingId' | 'createdById') => page.items.flatMap((f) => (f[k] ? [f[k]] : []));
    const [units, customers, bookings, users, projects] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { id: { in: ids('unitId') } }, select: { id: true, code: true, floorArea: true } }),
      this.prisma.saleCustomer.findMany({ where: { id: { in: ids('customerId') } }, select: { id: true, name: true, code: true } }),
      this.prisma.saleBooking.findMany({ where: { id: { in: ids('bookingId') } }, select: { id: true, code: true } }),
      this.prisma.user.findMany({ where: { id: { in: ids('createdById') } }, select: { id: true, fullName: true } }),
      this.prisma.project.findMany({ where: { code: { in: [...new Set(page.items.map((f) => f.projectCode))] } }, select: { code: true, name: true, displayName: true } }),
    ]);
    return {
      ...page,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), targets: NOXH_TARGETS,
      items: page.items.map((f) => {
        const p = projects.find((x) => x.code === f.projectCode);
        return this.view(f, units.find((u) => u.id === f.unitId) ?? null, customers.find((c) => c.id === f.customerId) ?? null, seesPii(req), {
          booking: bookings.find((b) => b.id === f.bookingId)?.code ?? null, receiver: users.find((u) => u.id === f.createdById)?.fullName ?? '', project: p?.displayName ?? p?.name ?? f.projectCode,
        });
      }),
    };
  }

  @Post('noxh-files')
  @Need('sale.deal')
  async noxhCreate(@Body(body(NoxhDto)) dto: NoxhDto, @Req() req: AuthedRequest) {
    this.checkTarget(dto.target, '');
    const code = await nextCode(this.prisma.saleNoxhFile, 'NOXH');
    return this.prisma.saleNoxhFile.create({ data: { ...this.data(dto), code, createdById: req.auth.sub } });
  }

  @Put('noxh-files/:id')
  @Need('sale.deal')
  async noxhUpdate(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoxhDto)) dto: NoxhDto) {
    const f = await this.noxh(id);
    // A file sent to SXD keeps its contents; only the signing date and place still move (their «lockKeep»).
    if (f.status === 'REVIEW' || f.status === 'APPROVED') {
      // The SXD dates are corrected to the stamped papers even after sending.
      const submitOn = dto.sxdSubmitOn ?? day(f.sxdSubmitOn);
      const resultOn = f.sxdResult ? dto.sxdResultOn ?? day(f.sxdResultOn) : null;
      if (submitOn && resultOn && resultOn < submitOn) throw new BadRequestException('Ngày có kết quả phải từ ngày nộp Sở Xây dựng trở đi.');
      return this.prisma.saleNoxhFile.update({ where: { id }, data: { planSignOn: date(dto.planSignOn), signPlace: dto.signPlace ?? '', signStatus: dto.signStatus ?? 'NOT_REACHED', sxdSubmitOn: date(submitOn), sxdResultOn: date(resultOn) } });
    }
    this.checkTarget(dto.target, f.target);
    const stored = f.household as (Person & { oldIdNo?: string })[];
    dto.household = dto.household.map((p, i) => ({ ...p, idNo: unmasked(p.idNo, stored[i]?.idNo ?? ''), ...(p.oldIdNo !== undefined && { oldIdNo: unmasked(p.oldIdNo, stored[i]?.oldIdNo ?? '') }) }));
    if (dto.bankAccount !== undefined) dto.bankAccount = unmasked(dto.bankAccount, f.bankAccount);
    return this.prisma.saleNoxhFile.update({ where: { id }, data: this.data(dto) });
  }

  @Delete('noxh-files/:id')
  @Need('sale.deal')
  async noxhDelete(@Param('id', ParseUUIDPipe) id: string) {
    if ((await this.noxh(id)).status !== 'DRAFT') throw new ConflictException('Chỉ xoá được hồ sơ đang dự thảo.');
    await this.prisma.saleNoxhFile.delete({ where: { id } });
    return { ok: true };
  }

  @Post('noxh-files/:id/submit')
  @Need('sale.deal')
  async noxhSubmit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const f = await this.noxh(id);
    const why = this.unsendable(f);
    if (why) throw (f.status === 'DRAFT' || f.status === 'RETURNED' ? new BadRequestException(why) : new ConflictException(why));
    return this.send(f, vnDay(new Date()), req.auth.sub);
  }

  private unsendable(f: SaleNoxhFile) {
    if (f.status !== 'DRAFT' && f.status !== 'RETURNED') return 'Hồ sơ đã trình xét duyệt.';
    if (!(f.household as unknown[]).length) return 'Khai chủ hộ trước khi trình.';
    const missing = m4Missing(f);
    if (missing.length) return `Chưa khai đủ thông tin Mẫu 4: ${missing.join(', ')}.`;
    if (check(f.items as Paper[]) !== 'OK') return 'Danh mục giấy tờ chưa đủ: đánh dấu đủ từng giấy tờ trước khi trình.';
    return null;
  }

  private async send(f: SaleNoxhFile, on: string, actor: string) {
    const sent = await this.prisma.saleNoxhFile.update({ where: { id: f.id }, data: { status: 'REVIEW', sxdSubmitOn: new Date(on), sxdResult: null } });
    return { ...sent, ...(await this.autoContract(sent, actor)) };
  }

  /**
   * Their «Chuyển trạng thái» on the Mẫu 4 table: the ticked files move together, or none move when one of them cannot.
   * Without a status only the SXD submission date is written.
   */
  @Post('noxh-files/status')
  @HttpCode(200)
  @Need('sale.deal')
  async noxhBulk(@Body(body(NoxhBulkDto)) dto: NoxhBulkDto, @Req() req: AuthedRequest) {
    const files = await this.prisma.saleNoxhFile.findMany({ where: { id: { in: dto.ids } }, orderBy: { code: 'asc' } });
    if (!files.length || files.length !== new Set(dto.ids).size) throw new NotFoundException('Không tìm thấy hồ sơ đã chọn.');
    const today = vnDay(new Date());
    if (!dto.status) {
      if (!dto.sxdSubmitOn) throw new BadRequestException('Chọn ngày nộp hồ sơ Sở Xây dựng.');
      await this.prisma.saleNoxhFile.updateMany({ where: { id: { in: dto.ids } }, data: { sxdSubmitOn: new Date(dto.sxdSubmitOn) } });
      return { n: files.length, warnings: [] };
    }
    if (dto.status === 'APPROVED' && !dto.result) throw new BadRequestException('Chọn kết quả xét duyệt: đủ điều kiện hay không đủ điều kiện.');
    const blocked = files.flatMap((f) => {
      const why = dto.status === 'REVIEW' ? (f.status === 'REVIEW' ? null : this.unsendable(f))
        : dto.status === 'APPROVED' ? (f.status !== 'REVIEW' ? 'chỉ ghi kết quả cho hồ sơ đang chờ xét duyệt.' : f.sxdSubmitOn && (dto.on ?? today) < day(f.sxdSubmitOn)! ? 'ngày được xét duyệt trước ngày nộp Sở Xây dựng.' : null)
        : f.status === 'DRAFT' ? null : f.status === 'APPROVED' && f.sxdResult === 'OK' ? 'hồ sơ đã đủ điều kiện, không trả về dự thảo được.' : null;
      return why ? [`${f.code}: ${why}`] : [];
    });
    if (blocked.length) throw new BadRequestException(`Chưa chuyển được: ${blocked.join(' · ')}`);
    const warnings: string[] = [];
    let contracts = 0;
    for (const f of files) {
      const r = dto.status === 'REVIEW' ? (f.status === 'REVIEW' ? {} : await this.send(f, dto.sxdSubmitOn ?? today, req.auth.sub))
        : dto.status === 'APPROVED' ? await this.decide(f, { result: dto.result!, docNo: dto.docNo, on: dto.on, note: dto.note }, req.auth.sub)
        : f.status === 'DRAFT' ? {} : await this.redraft(f);
      if ('contractId' in r && r.contractId) contracts++;
      if ('warning' in r && r.warning) warnings.push(`${f.code}: ${r.warning}`);
    }
    return { n: files.length, contracts, warnings };
  }

  /** Back to «Dự thảo»: the SXD answer is cleared and the untouched draft contract goes with it. */
  private async redraft(f: SaleNoxhFile) {
    const back = await this.prisma.saleNoxhFile.update({ where: { id: f.id }, data: { status: 'DRAFT', sxdResult: null, sxdResultOn: null } });
    return { ...back, ...(await this.dropContract(back)) };
  }

  /** «Ghi bước kiểm tra»: one line of the internal checks, kept in order on the file. */
  @Post('noxh-files/:id/review')
  @Need('sale.deal')
  async noxhReview(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoxhReviewDto)) dto: NoxhReviewDto, @Req() req: AuthedRequest) {
    const f = await this.noxh(id);
    if (f.status !== 'DRAFT' && f.status !== 'REVIEW') throw new ConflictException('Chỉ ghi bước kiểm tra cho hồ sơ dự thảo hoặc đang chờ xét duyệt.');
    const by = (await this.prisma.user.findUnique({ where: { id: req.auth.sub }, select: { fullName: true } }))?.fullName ?? '';
    const reviews = [...(f.reviews as object[]), { step: dto.step, conclusion: dto.conclusion, note: dto.note ?? '', by, at: new Date().toISOString() }];
    return this.prisma.saleNoxhFile.update({ where: { id }, data: { reviews } });
  }

  @Post('noxh-files/:id/result')
  @Need('sale.deal')
  async noxhResult(@Param('id', ParseUUIDPipe) id: string, @Body(body(SxdDto)) dto: SxdDto, @Req() req: AuthedRequest) {
    const f = await this.noxh(id);
    if (f.status !== 'REVIEW') throw new ConflictException('Chỉ ghi kết quả cho hồ sơ đang chờ xét duyệt.');
    return this.decide(f, dto, req.auth.sub);
  }

  private async decide(f: SaleNoxhFile, dto: SxdDto & { note?: string }, actor: string) {
    const on = dto.on ?? vnDay(new Date());
    if (f.sxdSubmitOn && on < day(f.sxdSubmitOn)!) throw new BadRequestException(`Hồ sơ ${f.code}: ngày có kết quả phải từ ngày nộp Sở Xây dựng trở đi.`);
    const done = await this.prisma.saleNoxhFile.update({ where: { id: f.id }, data: { status: dto.result === 'OK' ? 'APPROVED' : 'RETURNED', sxdResult: dto.result, sxdDocNo: dto.docNo ?? '', sxdResultOn: new Date(on), ...(dto.note !== undefined && { sxdNote: dto.note }) } });
    return { ...done, ...(dto.result === 'OK' ? await this.autoContract(done, actor) : await this.dropContract(done)) };
  }

  /**
   * Their «tự lập HĐ»: a purchase file sent to SXD gets one draft sale contract for its unit and householder, priced from
   * the unit's price build-up, so the signing papers can be prepared while SXD decides. Says why when it cannot.
   */
  private async autoContract(f: SaleNoxhFile, actor: string): Promise<{ contractId?: string; warning?: string }> {
    if (f.kind !== 'BUY') return { warning: 'Hồ sơ thuê: lập hợp đồng thuê ở màn Cho thuê.' };
    const had = await this.prisma.saleContract.findUnique({ where: { noxhFileId: f.id }, select: { id: true } });
    if (had) return { contractId: had.id };
    if (!f.unitId) return { warning: 'Hồ sơ chưa chọn căn nên chưa tự lập hợp đồng.' };
    const unit = await this.prisma.saleUnit.findUniqueOrThrow({ where: { id: f.unitId } });
    // The hold the file follows: picked on the file, else the buyer's own live hold on the unit.
    const hold = f.bookingId ? { id: f.bookingId } : f.customerId ? { unitId: unit.id, customerId: f.customerId, status: { in: ['HELD' as const, 'DEPOSITED' as const] } } : null;
    const b = hold && (await this.prisma.saleBooking.findFirst({ where: hold, include: { contract: { select: { id: true } } } }));
    if (b?.status === 'CANCELLED') return { warning: `Phiếu ${b.code} đã hủy nên không lập hợp đồng.` };
    if (b && f.customerId && b.customerId !== f.customerId) return { warning: `Phiếu ${b.code} là của khách khác nên không lập hợp đồng.` };
    const live = await this.prisma.saleContract.findFirst({ where: { unitId: unit.id, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { id: true, code: true, customerId: true, noxhFileId: true } });
    const own = f.customerId ?? b?.customerId;
    // BR-KD-44: the buyer's own contract on the unit takes the file; another buyer's is only reported.
    if (live && own && live.customerId === own && !live.noxhFileId) {
      await this.prisma.saleContract.update({ where: { id: live.id }, data: { noxhFileId: f.id } });
      return { contractId: live.id };
    }
    if (live) return { warning: `Căn ${unit.code} đã có hợp đồng ${live.code} nên không lập thêm.` };
    const fromHold = b && !b.contract && (b.status === 'HELD' || b.status === 'DEPOSITED') ? b : null;
    const total = fromHold ? (fromHold.total !== null ? big(fromHold.total) : withVat(big(fromHold.netPrice), Number(fromHold.vatRate))) : big(unit.priceNet ?? unit.listPrice);
    if (!total) return { warning: `Căn ${unit.code} chưa có giá bán nên chưa tự lập hợp đồng.` };
    const tax = fromHold ? total - big(fromHold.netPrice) : big(unit.taxAmount);
    const customerId = own ?? (await this.householder(f, actor));
    if (!customerId) return { warning: 'Hồ sơ chưa có chủ hộ nên chưa tự lập hợp đồng.' };
    if (!f.customerId && own) await this.prisma.saleNoxhFile.update({ where: { id: f.id }, data: { customerId } });
    const t = (await templates(this.prisma)).find((x) => x.kind === 'SPA' && x.active);
    const s = await settingOf(this.prisma, f.projectCode);
    const code = await nextCode(this.prisma.saleContract, 'HDMB');
    const c = await this.prisma.$transaction(async (tx) => {
      const k = await tx.saleContract.create({
        data: {
          code, noxhFileId: f.id, projectCode: f.projectCode, unitId: unit.id, customerId, salesUserId: fromHold?.salesUserId ?? actor, templateId: t?.id ?? null, templateVersion: t?.version ?? null,
          price: fromHold ? fromHold.basePrice : (total - tax).toString(), vatAmount: tax.toString(), total: total.toString(), lateRatePerDay: s.lateRatePerDay, graceDays: s.graceDays, createdById: actor,
          ...(fromHold && { bookingId: fromHold.id, agentId: fromHold.agentId, discount: (big(fromHold.policyDiscount) + big(fromHold.extraDiscount)).toString(), ...(big(fromHold.maintFee) > 0n && { terms: { maintFee: Number(fromHold.maintFee) } }) }),
        },
      });
      // AC-KD-14: the hold reads «Đã chuyển hợp đồng» once its contract is drafted.
      if (fromHold) await tx.saleBooking.update({ where: { id: fromHold.id }, data: { status: 'CONVERTED' } });
      return k;
    });
    // AC-KD-14: a finishing value on the hold or the unit drafts the finishing contract beside it.
    const finish = big(fromHold?.finishValue ?? unit.finishValue ?? 0);
    if (finish > 0n) await this.prisma.saleFinishContract.create({ data: { code: await nextCode(this.prisma.saleFinishContract, 'HDHT'), contractId: c.id, value: finish.toString(), createdById: actor } });
    if (!t) return { contractId: c.id, warning: 'Pháp chế chưa ban hành mẫu hợp đồng mua bán: hợp đồng đã lập nhưng chưa có nội dung.' };
    await this.prisma.saleContract.update({ where: { id: c.id }, data: { body: await drawContract(this.prisma, c.id) } });
    return { contractId: c.id };
  }

  /** SXD refused: the draft drawn up from the file goes, unless work has started on it; its hold is live again. */
  private async dropContract(f: SaleNoxhFile): Promise<{ warning?: string }> {
    const c = await this.prisma.saleContract.findUnique({ where: { noxhFileId: f.id }, include: { _count: { select: { installments: true, receipts: true } }, booking: { select: { id: true, depositOn: true } } } });
    if (!c) return {};
    if (c.status !== 'DRAFT' || c._count.installments || c._count.receipts) return { warning: `Hợp đồng ${c.code} đã phát sinh nên giữ lại; xử lý bằng hủy hoặc thanh lý hợp đồng.` };
    await this.prisma.$transaction([
      this.prisma.saleFinishContract.deleteMany({ where: { contractId: c.id, status: 'DRAFT' } }),
      this.prisma.saleContract.delete({ where: { id: c.id } }),
      ...(c.booking ? [this.prisma.saleBooking.update({ where: { id: c.booking.id }, data: { status: c.booking.depositOn ? 'DEPOSITED' : 'HELD' } })] : []),
    ]);
    return {};
  }

  /** The householder as a customer: the one with the same CCCD if we know them, else a new customer from the file. */
  private async householder(f: SaleNoxhFile, actor: string) {
    const head = (f.household as Person[])[0];
    if (!head?.name) return null;
    const known = head.idNo ? await this.prisma.saleCustomer.findFirst({ where: { idNo: head.idNo }, select: { id: true } }) : null;
    const code = known ? '' : await nextCode(this.prisma.saleCustomer, 'KH');
    const id = known?.id ?? (await this.prisma.saleCustomer.create({ data: { code, name: head.name, phone: head.phone ?? '', idNo: head.idNo ?? '', noxhGroup: f.target, createdById: actor, search: searchText(code, head.name, head.phone, head.idNo) } })).id;
    await this.prisma.saleNoxhFile.update({ where: { id: f.id }, data: { customerId: id } });
    return id;
  }

  private async noxhWhere(q: ListQuery): Promise<Prisma.SaleNoxhFileWhereInput> {
    const text = q.q?.trim();
    const kept = await placeUnits(this.prisma, q);
    return {
      ...(q.project && { projectCode: q.project }), ...(kept && { unitId: { in: kept.map((u) => u.id) } }), ...((q.kind === 'BUY' || q.kind === 'RENT') && { kind: q.kind }),
      ...((q.from || q.to) && { receivedOn: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lte: new Date(q.to) }) } }),
      ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { target: { contains: text, mode: 'insensitive' } }, { signPlace: { contains: text, mode: 'insensitive' } }] }),
    };
  }

  /** «Xuất Excel Mẫu 4»: the Sở Xây dựng layout, two header rows, one row per person, the household's cells merged. */
  @Get('noxh-files/mau4.xlsx')
  @Need('sale.view')
  async noxhMau4(@Query() q: ListQuery, @Req() req: AuthedRequest, @Res() res: Response) {
    const where = { ...(await this.noxhWhere(q)), ...(q.status && (NOXH_STATUS as readonly string[]).includes(q.status) && { status: q.status }) };
    const files = await this.prisma.saleNoxhFile.findMany({ where, orderBy: [{ receivedOn: 'asc' }, { code: 'asc' }] });
    const [units, projects] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { id: { in: files.flatMap((f) => (f.unitId ? [f.unitId] : [])) } }, select: { id: true, code: true, floorArea: true } }),
      this.prisma.project.findMany({ where: { code: { in: [...new Set(files.map((f) => f.projectCode))] } }, select: { code: true, name: true, displayName: true } }),
    ]);
    const pii = seesPii(req);
    const name = (code: string) => { const p = projects.find((x) => x.code === code); return p?.displayName ?? p?.name ?? code; };
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Mau 4');
    const rent = q.kind === 'RENT';
    ws.addRow([q.project ? `DỰ ÁN: ${name(q.project).toUpperCase()}` : `DANH SÁCH ĐỐI TƯỢNG ĐĂNG KÝ ${rent ? 'THUÊ' : 'MUA'} NHÀ Ở XÃ HỘI`]);
    ws.addRow(['TT', 'Ngày nộp hồ sơ', 'Tên dự án', 'Họ và Tên', 'Số điện thoại', 'Ngày sinh', 'Tháng sinh', 'Năm sinh', 'Thông tin cư dân', '', 'Nghề nghiệp', 'Đối tượng chính sách được hưởng nhà ở xã hội',
      'Cơ quan xác nhận về đối tượng', 'Điều kiện nhà ở\n(Mô tả đúng hiện trạng nhà ở được VPĐKĐĐ xác nhận)', 'Nơi ở hiện tại (thường xuyên sinh sống)', '', '', 'Điều kiện thu nhập (mô tả theo đúng nội dung Giấy xác nhận)', 'Quan hệ với chủ hộ',
      rent ? 'Thông tin căn hộ dự kiến thuê' : 'Thông tin căn hộ dự kiến mua/thuê mua', '']);
    ws.addRow(['', '', '', '', '', '', '', '', 'Số CMND', 'Số CCCD', '', '', '', '', 'Tỉnh', 'Huyện/ Thành phố', 'Thị trấn/xã', '', '', 'Số căn hộ', 'Diện tích căn hộ (M2)']);
    ws.mergeCells('A1:U1');
    for (const r of ['I2:J2', 'O2:Q2', 'T2:U2']) ws.mergeCells(r);
    for (const c of 'ABCDEFGHKLMNRS') ws.mergeCells(`${c}2:${c}3`);
    const id = (v?: string) => (v ? (pii ? v : maskId(v)) : '');
    files.forEach((f, i) => {
      const u = units.find((x) => x.id === f.unitId);
      const people = [headOf(f), ...(f.household as (Person & { birthDate?: string; oldIdNo?: string; job?: string })[]).slice(1)];
      const first = ws.rowCount + 1;
      people.forEach((p, j) => {
        const [y, m, d] = (p as { birthDate?: string }).birthDate?.split('-') ?? [];
        const x = p as Person & { oldIdNo?: string; job?: string };
        ws.addRow([j ? '' : i + 1, j ? '' : day(f.receivedOn)?.split('-').reverse().join('/'), j ? '' : name(f.projectCode), p.name, p.phone ?? '', d ? Number(d) : '', m ? Number(m) : '', y ? Number(y) : '', id(x.oldIdNo), id(p.idNo), x.job ?? '',
          p.policy ?? '', p.certifier ?? '', p.housing ?? '', p.province ?? '', p.district ?? '', p.ward ?? '', p.income ?? '', p.relation || (j ? '' : 'Chủ hộ'), j ? '' : u?.code ?? f.unitText, j ? '' : u?.floorArea ? Number(u.floorArea) : '']);
      });
      // The household's own cells span its people, as on the file sent to the Sở.
      if (people.length > 1) for (const c of 'ABCTU') ws.mergeCells(`${c}${first}:${c}${first + people.length - 1}`);
    });
    [5, 13, 20, 26, 16, 8, 8, 9, 13, 15, 24, 42, 24, 22, 12, 14, 14, 28, 13, 14, 11].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.eachRow((row, n) => row.eachCell({ includeEmpty: true }, (c) => {
      c.alignment = { vertical: 'middle', horizontal: n <= 3 ? 'center' : undefined, wrapText: true };
      if (n <= 3) c.font = { bold: true };
      if (n > 1) c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    }));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="mau-4-noxh-${vnDay(new Date())}.xlsx"`);
    res.end(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** «Nhập file Mẫu 4»: one draft file per row of the sheet; the head's name is required, the unit is matched by code. */
  @Post('noxh-files/import')
  @HttpCode(200)
  @Need('sale.deal')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async noxhImport(@UploadedFile() upload: Express.Multer.File | undefined, @Query('project') project: string | undefined, @Query('kind') kind: string | undefined, @Req() req: AuthedRequest) {
    if (!project) throw new BadRequestException('Chọn dự án trước khi nhập.');
    if (!upload?.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp Mẫu 4 .xlsx.');
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(upload.buffer as unknown as ArrayBuffer); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    const ws = wb.worksheets[0];
    if (!ws) throw new BadRequestException('Tệp không có trang tính.');
    const text = (v: ExcelJS.CellValue) => (v === null || v === undefined ? '' : typeof v === 'object' && 'text' in v ? String(v.text) : typeof v === 'object' && 'result' in v ? String(v.result ?? '') : String(v)).trim();
    // The header row is the first one naming the householder; its columns are found by their words, not their place.
    let head = 0;
    const cols: Record<string, number> = {};
    ws.eachRow((row, i) => {
      if (head) return;
      row.eachCell((c, j) => {
        const t = text(c.value).toLowerCase();
        if (/họ (và )?tên/.test(t)) cols.name ??= j;
        else if (/cccd|căn cước|cmnd/.test(t)) cols.idNo ??= j;
        else if (/điện thoại|sđt/.test(t)) cols.phone ??= j;
        else if (/mã căn/.test(t)) cols.unit ??= j;
        else if (/đối tượng/.test(t)) cols.target ??= j;
      });
      if (cols.name) head = i;
    });
    if (!head) throw new BadRequestException('Không thấy cột «Họ và tên» của Mẫu 4.');
    const units = await this.prisma.saleUnit.findMany({ where: { projectCode: project }, select: { id: true, code: true } });
    const rows: { name: string; idNo: string; phone: string; unit: string; target: string }[] = [];
    ws.eachRow((row, i) => {
      if (i <= head) return;
      const get = (k: string) => (cols[k] ? text(row.getCell(cols[k]!).value) : '');
      if (get('name')) rows.push({ name: get('name'), idNo: get('idNo'), phone: get('phone'), unit: get('unit'), target: get('target') });
    });
    if (!rows.length) throw new BadRequestException('Tệp không có dòng hồ sơ nào.');
    const today = new Date(vnDay(new Date()));
    for (const r of rows) {
      const code = await nextCode(this.prisma.saleNoxhFile, 'NOXH');
      await this.prisma.saleNoxhFile.create({ data: {
        code, projectCode: project, kind: kind === 'RENT' ? 'RENT' : 'BUY', receivedOn: today, unitId: units.find((u) => u.code.toLowerCase() === r.unit.toLowerCase())?.id ?? null,
        household: [{ name: r.name, idNo: r.idNo, phone: r.phone, relation: 'Chủ hộ' }], target: r.target, createdById: req.auth.sub,
      } });
    }
    return { created: rows.length };
  }

  /**
   * «Lịch ký hợp đồng»: every contract still to sign, by its planned signing day (the contract's own, else the day the Ban's
   * deposit rule gives), the NOXH files not yet on a contract, and the contracts signed. Without dates: the whole time.
   */
  @Get('signing')
  @Need('sale.view')
  async signing(@Query('from') from?: string, @Query('to') to?: string, @Query('project') project?: string, @Query('block') block?: string, @Query('unit') unit?: string, @Query('source') source?: string) {
    const scope = source ? await khoiScope(this.prisma, project || undefined, asSource(source)) : null;
    const byScope = scope ? contractIn(scope) : {};
    const today = vnDay(new Date());
    const a = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
    const b = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null;
    const inside = (d: string | null) => (!a && !b) || (!!d && (!a || d >= a) && (!b || d <= b));
    const p = project || undefined;
    const pick = { id: true, code: true, contractNo: true, projectCode: true, status: true, kind: true, terms: true, signedOn: true, noxhFileId: true, salesUserId: true, unit: { select: { code: true, kind: true } }, customer: { select: { name: true, phone: true } }, booking: { select: { depositOn: true } } } as const;
    const [files, open, signed] = await Promise.all([
      scope?.legacy ? [] : this.prisma.saleNoxhFile.findMany({ where: { planSignOn: { not: null }, ...(p && { projectCode: p }), ...(scope && { projectCode: scope.projectCode }) } }),
      this.prisma.saleContract.findMany({ where: { status: { in: ['DRAFT', 'LEGAL_REVIEW', 'READY'] }, ...(p && { projectCode: p }), ...byScope }, select: pick }),
      this.prisma.saleContract.findMany({ where: { signedOn: { not: null, ...(a && { gte: new Date(a) }), ...(b && { lte: new Date(b) }) }, status: { notIn: ['CANCELLED'] }, ...(p && { projectCode: p }), ...byScope }, select: pick }),
    ]);
    const onContract = new Set(open.flatMap((k) => (k.noxhFileId ? [k.noxhFileId] : [])));
    const [units, users, projects] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { id: { in: files.flatMap((f) => (f.unitId ? [f.unitId] : [])) } }, select: { id: true, code: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set([...open, ...signed].map((k) => k.salesUserId))] } }, select: { id: true, fullName: true } }),
      this.prisma.project.findMany({ select: { code: true, name: true, displayName: true } }),
    ]);
    const projectName = (code: string) => { const x = projects.find((y) => y.code === code); return x?.displayName ?? x?.name ?? code; };
    const owner = (id: string) => users.find((u) => u.id === id)?.fullName ?? '';
    const kindOf = (k: { unit: { kind: string } }) => (rowHouse(k.unit.kind) ? 'Hợp đồng nhà liền kề' : 'Hợp đồng căn hộ chung cư');
    type Terms = { planSignOn?: string; signPlace?: string; signStatus?: string };
    const rows = [
      ...files.filter((f) => !onContract.has(f.id) && inside(day(f.planSignOn))).map((f) => ({
        id: f.id, source: 'NOXH' as const, on: day(f.planSignOn)!, plannedOn: day(f.planSignOn), signedOn: null as string | null, project: f.projectCode, projectName: projectName(f.projectCode), unit: units.find((u) => u.id === f.unitId)?.code ?? f.unitText,
        customer: (f.household as { name: string }[])[0]?.name ?? '', phone: (f.household as { phone?: string }[])[0]?.phone ?? '', place: f.signPlace, ref: f.code, number: '', kind: `Hồ sơ NOXH ${f.code}`, owner: '',
        state: f.signStatus === 'NOT_REACHED' ? 'NOT_REACHED' : day(f.planSignOn)! < today ? 'LATE' : 'PLANNED',
      })),
      ...open.flatMap((k) => {
        const t = k.terms as Terms;
        const planned = t.planSignOn ?? (k.booking?.depositOn ? addDays(day(k.booking.depositOn)!, CONTRACT_DAYS) : null);
        if (!inside(planned)) return [];
        return [{ id: k.id, source: 'CONTRACT' as const, on: planned ?? '', plannedOn: planned, signedOn: null as string | null, project: k.projectCode, projectName: projectName(k.projectCode), unit: k.unit.code, customer: k.customer.name, phone: k.customer.phone, place: t.signPlace ?? '', ref: k.code,
          number: k.contractNo ?? k.code, kind: kindOf(k), owner: owner(k.salesUserId), state: !t.signStatus || t.signStatus === 'NOT_CONTACTED' ? 'NOT_REACHED' : planned && planned < today ? 'LATE' : 'PLANNED' }];
      }),
      ...signed.map((k) => ({ id: k.id, source: 'CONTRACT' as const, on: day(k.signedOn)!, plannedOn: (k.terms as Terms).planSignOn ?? null, signedOn: day(k.signedOn), project: k.projectCode, projectName: projectName(k.projectCode), unit: k.unit.code, customer: k.customer.name, phone: k.customer.phone,
        place: (k.terms as Terms).signPlace ?? '', ref: k.contractNo ?? k.code, number: k.contractNo ?? k.code, kind: kindOf(k), owner: owner(k.salesUserId), state: 'SIGNED' })),
    ].sort((x, y) => (x.on || '9999').localeCompare(y.on || '9999'));
    const kept = await placeUnits(this.prisma, { project, block, unit } as ListQuery);
    const codes = kept && new Set(kept.map((u) => u.code));
    return { from: a, to: b, today, rows: codes ? rows.filter((r) => codes.has(r.unit)) : rows };
  }

  /** HD-05 «Theo dõi hợp đồng 3 bên»: every live contract with whether the buyer borrows and the tri-party papers. */
  @Get('loans')
  @Need('sale.view')
  async loans(@Query('project') project?: string, @Query('block') block?: string, @Query('unit') unit?: string, @Query('source') source?: string) {
    const place = unitPlace({ project, block, unit } as ListQuery);
    const scope = source ? await khoiScope(this.prisma, project || undefined, asSource(source)) : null;
    const ks = await this.prisma.saleContract.findMany({
      where: { status: { in: [...LIVE] }, ...(place && { unit: place }), ...(scope && contractIn(scope)) },
      select: { id: true, code: true, contractNo: true, projectCode: true, signedOn: true, total: true, loanStatus: true, loanBank: true, loanDoc3: true, unit: { select: { code: true, kind: true } }, customer: { select: { name: true, phone: true } } }, orderBy: [{ projectCode: 'asc' }, { signedOn: 'asc' }],
    });
    return ks.map((k) => ({
      id: k.id, project: k.projectCode, number: k.contractNo ?? k.code, signedOn: day(k.signedOn), unit: k.unit.code, group: rowHouse(k.unit.kind) ? 'lien-ke' : 'can-ho',
      customer: k.customer.name, phone: k.customer.phone, total: k.total.toString(), loanStatus: k.loanStatus, loanBank: k.loanBank, loanDoc3: k.loanDoc3,
    }));
  }

  @Put('contracts/:id/loan')
  @Need('sale.deal')
  async loan(@Param('id', ParseUUIDPipe) id: string, @Body(body(LoanDto)) dto: LoanDto) {
    const k = await this.prisma.saleContract.findUnique({ where: { id }, select: { status: true } });
    if (!k || !(LIVE as readonly string[]).includes(k.status)) throw new NotFoundException('Không tìm thấy hợp đồng đã ký.');
    const yes = dto.status === 'YES';
    await this.prisma.saleContract.update({ where: { id }, data: { loanStatus: dto.status ?? null, loanBank: yes ? dto.bank ?? '' : '', loanDoc3: yes ? !!dto.doc3 : false } });
    return { ok: true };
  }

  /** Their «Ký phụ lục – cho hiệu lực»: the signing date of an appendix drawn unsigned. */
  @Post('appendices/:id/sign')
  @HttpCode(200)
  @Need('sale.deal')
  async appendixSign(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignAppendixDto)) dto: SignAppendixDto) {
    const a = await this.prisma.saleAppendix.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy phụ lục.');
    if (a.signedOn) throw new ConflictException('Phụ lục đã ký.');
    if (a.status !== 'APPROVED') throw new ConflictException('Phụ lục cần được duyệt trước khi ký.');
    if (dto.signedOn > vnDay(new Date())) throw new BadRequestException('Ngày ký không được sau hôm nay.');
    if (!(await filesOn(this.prisma, 'saleappendix', id))) throw new BadRequestException('Đính kèm bản phụ lục đã ký trước khi cho hiệu lực.');
    return this.prisma.saleAppendix.update({ where: { id }, data: { signedOn: new Date(dto.signedOn), status: 'SIGNED' } });
  }

  /** HD-02 «Điều chỉnh – phụ lục hợp đồng»: every appendix, newest first; each is made on its contract. */
  @Get('appendices')
  @Need('sale.view')
  async appendices(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await appendixCatchUp(this.prisma);
    const text = q.q?.trim();
    const place = unitPlace(q);
    const base: Prisma.SaleAppendixWhereInput = place ? { contract: { unit: place } } : {};
    const where: Prisma.SaleAppendixWhereInput = {
      ...base, ...(q.state === 'SIGNED' ? { signedOn: { not: null } } : q.state === 'UNSIGNED' ? { signedOn: null } : {}),
      ...(q.status && ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SIGNED'].includes(q.status) && { status: q.status }),
      ...(text && { OR: [{ title: { contains: text, mode: 'insensitive' } }, { requestNo: { contains: text, mode: 'insensitive' } }, { contract: { contractNo: { contains: text, mode: 'insensitive' } } }, { contract: { unit: { code: { contains: text, mode: 'insensitive' } } } }, { contract: { customer: { name: { contains: text, mode: 'insensitive' } } } }] }),
    };
    const page = await paged(
      this.prisma.saleAppendix.findMany({ where, include: { contract: { select: { id: true, code: true, contractNo: true, projectCode: true, unit: { select: { code: true } }, customer: { select: { name: true } } } } }, ...pageArgs(q, ['createdAt', 'signedOn?'], 'createdAt:desc') }),
      this.prisma.saleAppendix.count({ where }),
    );
    const [signed, all, byStatus] = await Promise.all([this.prisma.saleAppendix.count({ where: { ...base, signedOn: { not: null } } }), this.prisma.saleAppendix.count({ where: base }), this.prisma.saleAppendix.groupBy({ by: ['status'], where: base, _count: true })]);
    return { ...page, counts: { SIGNED: signed, UNSIGNED: all - signed }, statuses: Object.fromEntries(byStatus.map((x) => [x.status, x._count])), canSign: can(req.auth, 'sale.deal'), items: page.items.map((x) => ({
      id: x.id, no: x.no, title: x.title, signedOn: day(x.signedOn), createdAt: x.createdAt, requestNo: x.requestNo, valueBefore: x.valueBefore == null ? null : Number(x.valueBefore), valueAfter: x.valueAfter == null ? null : Number(x.valueAfter),
      newSchedule: x.newSchedule, reason: x.reason, status: x.status, approvalRequestId: x.approvalRequestId, approvalLevel: x.approvalLevel, approvalLevelLabel: APPENDIX_LEVEL[x.approvalLevel] ?? '', contractId: x.contract.id, contract: x.contract.contractNo ?? x.contract.code, project: x.contract.projectCode, unit: x.contract.unit.code, customer: x.contract.customer.name,
    })) };
  }

  /** «Quy trình bàn giao»: each live contract at its step, the steps of the Khối's six-step screen. */
  @Get('handover-flow')
  @Need('sale.view')
  async flow(@Query('project') project?: string, @Query('block') block?: string, @Query('unit') unit?: string, @Query('source') source?: string) {
    const place = unitPlace({ project, block, unit } as ListQuery);
    const scope = source ? await khoiScope(this.prisma, project || undefined, asSource(source)) : null;
    const ks = await this.prisma.saleContract.findMany({
      where: { status: { in: [...LIVE] }, ...(place && { unit: place }), ...(scope && contractIn(scope)) },
      select: { id: true, code: true, contractNo: true, projectCode: true, handover: { select: { noticeOn: true, debtAt: true, plannedOn: true, plannedTime: true, readyAt: true, ticks: true, handedOn: true, recordNo: true, keys: true } }, unit: { select: { code: true, block: true } }, customer: { select: { name: true, phone: true } } }, orderBy: [{ projectCode: 'asc' }, { code: 'asc' }],
    });
    // Ban projects keep QT-07; Khối projects follow their five steps (27/11/2026): minutes printed, notice sent, booked, ready after the debt check, handed over.
    const ban = new Set((await this.prisma.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode));
    const stepOf = (k: (typeof ks)[number]) => {
      const h = k.handover;
      if (ban.has(k.projectCode)) return !h?.noticeOn ? 'B1' : !h.debtAt ? 'B2' : !h.plannedOn ? 'B3' : !h.handedOn ? 'B4' : !h.recordNo || h.keys === null ? 'B5' : 'B6';
      return h?.handedOn && h.keys !== null ? 'DONE' : !h?.ticks.includes('PRINTED') && !h?.handedOn ? 'K1' : !h?.noticeOn && !h?.handedOn ? 'K2' : !h?.plannedOn && !h?.handedOn ? 'K3' : !h?.readyAt && !h?.handedOn ? 'K4' : 'K5';
    };
    // Their «Công nợ đến hết ngày (phải thu để bàn giao)»: what fell due up to today, paid, still owed.
    const today = new Date(vnDay(new Date()));
    const sums = ks.length ? await this.prisma.saleInstallment.groupBy({ by: ['contractId'], where: { contractId: { in: ks.map((k) => k.id) }, dueOn: { lte: today } }, _sum: { amount: true, paidAmount: true } }) : [];
    const debt = new Map(sums.map((x) => [x.contractId, { due: Number(x._sum.amount ?? 0), paid: Number(x._sum.paidAmount ?? 0) }]));
    const rows = ks.length ? await this.prisma.saleInstallment.findMany({ where: { contractId: { in: ks.map((k) => k.id) } }, select: { contractId: true, title: true, amount: true, paidAmount: true, waived: true } }) : [];
    const byContract = new Map<string, typeof rows>();
    for (const r of rows) byContract.set(r.contractId, [...(byContract.get(r.contractId) ?? []), r]);
    return ks.map((k) => {
      const all = byContract.get(k.id) ?? [];
      const total = all.reduce((t, r) => t + big(r.amount), 0n), paidAll = all.reduce((t, r) => t + big(r.paidAmount) + big(r.waived), 0n);
      return {
        due: debt.get(k.id)?.due ?? 0, paid: debt.get(k.id)?.paid ?? 0, ban: ban.has(k.projectCode), eligible: payReached(total, paidAll), paidPct: total > 0n ? Number((paidAll * 10000n) / total) / 100 : 0, recon: recon(all),
        contractId: k.id, code: k.contractNo ?? k.code, project: k.projectCode, block: k.unit.block, unit: k.unit.code, customer: k.customer.name, phone: k.customer.phone,
        noticeOn: day(k.handover?.noticeOn ?? null), debtAt: k.handover?.debtAt ?? null, plannedOn: day(k.handover?.plannedOn ?? null), plannedTime: k.handover?.plannedTime ?? '', readyAt: k.handover?.readyAt ?? null,
        handedOn: day(k.handover?.handedOn ?? null), recordNo: k.handover?.recordNo ?? '', step: stepOf(k),
      };
    });
  }

  /** «Kế hoạch bàn giao»: per building and month, units booked for handover against those handed over. */
  @Get('handover-plan')
  @Need('sale.view')
  async plan(@Query('project') project?: string, @Query('block') block?: string, @Query('unit') unit?: string, @Query('source') source?: string) {
    const place = unitPlace({ project, block, unit } as ListQuery);
    const scope = source ? await khoiScope(this.prisma, project || undefined, asSource(source)) : null;
    const ks = await this.prisma.saleContract.findMany({ where: { status: { in: [...LIVE] }, ...(place && { unit: place }), ...(scope && contractIn(scope)) }, select: { projectCode: true, handover: { select: { plannedOn: true, handedOn: true } }, unit: { select: { block: true } } } });
    const map = new Map<string, { project: string; block: string; month: string; planned: number; handed: number }>();
    let unplanned = 0;
    for (const k of ks) {
      const h = k.handover;
      const m = day(h?.plannedOn ?? h?.handedOn ?? null)?.slice(0, 7);
      if (!m) { unplanned++; continue; }
      const key = `${k.projectCode}|${k.unit.block}|${m}`;
      const r = map.get(key) ?? { project: k.projectCode, block: k.unit.block, month: m, planned: 0, handed: 0 };
      r.planned++;
      if (h?.handedOn) r.handed++;
      map.set(key, r);
    }
    return { rows: [...map.values()].sort((a, b) => a.month.localeCompare(b.month) || a.project.localeCompare(b.project) || a.block.localeCompare(b.block)), unplanned, contracts: ks.length };
  }

  /** «Giỏ hàng phân phối»: the projects and unit groups each agent may sell, with what is still free there. */
  @Get('agent-allocations')
  @Need('sale.view')
  async allocations() {
    const [agents, free] = await Promise.all([
      this.prisma.saleAgent.findMany({ orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, owner: true, active: true, projects: true, groups: true, commissionRate: true } }),
      this.prisma.saleUnit.groupBy({ by: ['projectCode', 'group'], where: { status: 'AVAILABLE' }, _count: true }),
    ]);
    const all = [...new Set(free.map((f) => f.projectCode))];
    return agents.map((a) => {
      // A Khối agent sells every project; a Ban agent only what it was opened to.
      const projects = a.owner === 'BAN' ? a.projects : all;
      const units = free.filter((f) => projects.includes(f.projectCode) && (!a.groups.length || (f.group && a.groups.includes(f.group)))).reduce((t, f) => t + f._count, 0);
      return { ...a, commissionRate: Number(a.commissionRate), projects, units };
    });
  }

  /** «Chính sách hoa hồng»: the agents' rates and each Ban project's commission rules, as stored on the rules tab. */
  @Get('commission-policies')
  @Need('sale.view')
  async policies() {
    const [agents, settings, names] = await Promise.all([
      this.prisma.saleAgent.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true, owner: true, commissionRate: true } }),
      this.prisma.saleSetting.findMany({ select: { projectCode: true, owner: true, moneyRules: true } }),
      this.prisma.project.findMany({ select: { code: true, name: true, displayName: true } }),
    ]);
    return {
      agents: agents.map((a) => ({ ...a, commissionRate: Number(a.commissionRate) })),
      projects: settings.filter((s) => s.owner === 'BAN').map((s) => {
        const r = rulesOf(s.moneyRules, MONEY_RULES);
        const n = names.find((x) => x.code === s.projectCode);
        return { project: s.projectCode, name: n?.displayName ?? n?.name ?? s.projectCode, consultant: r.consultant, support: r.support, head: r.head, agentFeeMin: r.agentFeeMin, agentFeeMax: r.agentFeeMax, firstShare: r.firstShare };
      }),
    };
  }

  /** «2. Công nợ cho thuê đến hạn» of the due-debt report: rent periods due by `to` (default today) and not paid in full. */
  @Get('rent-due')
  @Need('sale.view')
  async rentDue(@Query('project') project?: string, @Query('to') to?: string) {
    const today = vnDay(new Date());
    const until = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
    const ps = await this.prisma.saleLeasePeriod.findMany({
      where: { dueOn: { lte: new Date(until) }, lease: { status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] }, ...(project && { projectCode: project }) } },
      include: { lease: { select: { id: true, code: true, projectCode: true, tenantName: true, lines: { where: { endedOn: null }, select: { unit: { select: { code: true } } } } } } }, orderBy: { dueOn: 'asc' },
    });
    return ps.filter((x) => x.amount.gt(x.paidAmount)).map((x) => {
      const due = day(x.dueOn)!;
      return {
        id: x.id, leaseId: x.lease.id, lease: x.lease.code, project: x.lease.projectCode, tenant: x.lease.tenantName, units: x.lease.lines.map((l) => l.unit.code).join(', '), no: x.no,
        fromOn: day(x.fromOn), toOn: day(x.toOn), dueOn: due, amount: x.amount.toString(), paid: x.paidAmount.toString(), owed: x.amount.minus(x.paidAmount).toString(),
        late: due < today ? Math.round((Date.parse(today) - Date.parse(due)) / 864e5) : 0,
      };
    });
  }

  /** KH-02 «Nhật ký tư vấn – liên hệ»: every logged contact, newest first, with the lead or customer it was with. */
  @Get('interactions')
  @Need('sale.view')
  async interactions(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const text = q.q?.trim();
    const where: Prisma.SaleInteractionWhereInput = {
      ...(q.project && { lead: { projectCode: q.project } }),
      ...((q.mine === 'true' || ownOnly(req)) && { userId: req.auth.sub }),
      ...(text && { OR: [{ content: { contains: text, mode: 'insensitive' } }, { outcome: { contains: text, mode: 'insensitive' } }, { commitment: { contains: text, mode: 'insensitive' } }, { lead: { name: { contains: text, mode: 'insensitive' } } }, { customer: { name: { contains: text, mode: 'insensitive' } } }, { lead: { phone: { contains: text } } }, { customer: { phone: { contains: text } } }] }),
    };
    const page = await paged(
      this.prisma.saleInteraction.findMany({ where, include: { lead: { select: { id: true, code: true, name: true, phone: true, projectCode: true } }, customer: { select: { id: true, code: true, name: true, phone: true } } }, ...pageArgs(q, ['at'], 'at:desc') }),
      this.prisma.saleInteraction.count({ where }),
    );
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(page.items.map((i) => i.userId))] } }, select: { id: true, fullName: true } });
    // Their «Căn hộ» column: the units the customer holds a contract or a live hold on.
    const ids = [...new Set(page.items.flatMap((i) => (i.customerId ? [i.customerId] : [])))];
    const [ks, bs] = await Promise.all([
      this.prisma.saleContract.findMany({ where: { customerId: { in: ids }, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { customerId: true, unit: { select: { code: true } } } }),
      this.prisma.saleBooking.findMany({ where: { customerId: { in: ids }, status: { in: ['PENDING_APPROVAL', 'HELD', 'DEPOSITED'] } }, select: { customerId: true, unit: { select: { code: true } } } }),
    ]);
    const picked = new Map((await this.prisma.saleUnit.findMany({ where: { id: { in: page.items.flatMap((i) => (i.unitId ? [i.unitId] : [])) } }, select: { id: true, code: true } })).map((u) => [u.id, u.code]));
    const unitsOf = (id: string | null) => (id ? [...new Set([...ks, ...bs].filter((x) => x.customerId === id).map((x) => x.unit.code))].join(', ') : '');
    return {
      ...page,
      items: page.items.map((i) => ({ units: unitsOf(i.customerId), customerPhone: i.customer?.phone ?? '',
        unit: i.unitId ? picked.get(i.unitId) ?? '' : '', commitment: i.commitment,
        id: i.id, at: i.at, kind: i.kind, content: i.content, outcome: i.outcome, nextAt: i.nextAt, by: users.find((u) => u.id === i.userId)?.fullName ?? '',
        leadId: i.lead?.id ?? null, who: i.customer ? `${i.customer.code} · ${i.customer.name}` : i.lead ? `${i.lead.code} · ${i.lead.name}` : '', phone: i.lead?.phone ?? i.customer?.phone ?? '', project: i.lead?.projectCode ?? '',
      })),
    };
  }

  /** CN-09 «Phiếu thu – Phiếu chi»: receipts and the refunds paid on cancellations and liquidations, in a date window. */
  @Get('vouchers')
  @Need('sale.view')
  async vouchers(@Query('from') from?: string, @Query('to') to?: string, @Query('project') project?: string, @Query('block') block?: string, @Query('unit') unit?: string) {
    const today = vnDay(new Date());
    // Their register opens on every voucher; «Từ ngày» / «Đến ngày» narrow it only when picked.
    const a = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
    const b = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null;
    const within = { ...(a && { gte: new Date(a) }), ...(b && { lte: new Date(b) }) };
    const [receipts, refunds, payments, voided, parked] = await Promise.all([
      this.prisma.saleReceipt.findMany({
        where: { paidOn: within },
        include: { contract: { select: { code: true, contractNo: true, projectCode: true, customer: { select: { name: true } }, unit: { select: { code: true } } } }, installment: { select: { no: true, title: true } } }, orderBy: [{ paidOn: 'desc' }, { code: 'desc' }],
      }),
      this.prisma.saleTermination.findMany({ where: { refundOn: { not: null, ...within }, refund: { gt: 0 }, ...(project && { projectCode: project }) }, orderBy: { refundOn: 'desc' } }),
      this.prisma.salePayment.findMany({ where: { paidOn: within, ...(project && { projectCode: project }) }, orderBy: { paidOn: 'desc' } }),
      this.prisma.saleReceiptVoid.findMany({ where: { paidOn: within }, orderBy: { paidOn: 'desc' } }),
      this.prisma.saleReceiptOff.findMany({ where: { paidOn: within }, orderBy: { paidOn: 'desc' } }),
    ]);
    const voidOf = await this.prisma.saleContract.findMany({ where: { id: { in: [...voided, ...parked].flatMap((v) => (v.contractId ? [v.contractId] : [])) } }, select: { id: true, code: true, contractNo: true, projectCode: true, customer: { select: { name: true } }, unit: { select: { code: true } } } });
    const paidOut = await this.prisma.saleContract.findMany({ where: { id: { in: payments.flatMap((x) => (x.contractId ? [x.contractId] : [])) } }, select: { id: true, code: true, contractNo: true, customer: { select: { name: true } }, unit: { select: { code: true } } } });
    const bookings = await this.prisma.saleBooking.findMany({ where: { id: { in: receipts.flatMap((r) => (r.bookingId ? [r.bookingId] : [])) } }, select: { id: true, unit: { select: { code: true, projectCode: true } }, customer: { select: { name: true } } } });
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: refunds.map((t) => t.unitId) } }, select: { id: true, code: true } });
    const rows = [
      ...receipts.map((r) => {
        const bk = bookings.find((x) => x.id === r.bookingId);
        return { id: r.id, contractId: r.contractId, type: 'IN' as const, code: r.code, on: day(r.paidOn)!, project: r.contract?.projectCode ?? bk?.unit.projectCode ?? '', unit: r.contract?.unit.code ?? bk?.unit.code ?? '', customer: r.contract?.customer.name ?? bk?.customer.name ?? '', content: r.note || (r.kind === 'DEPOSIT' ? 'Tiền cọc' : r.kind === 'PENALTY' ? 'Lãi chậm trả' : r.installment ? `Thu đợt ${r.installment.no}` : 'Thu tiền'), method: r.method, amount: Number(r.amount), kind: r.kind, contract: r.contract ? r.contract.contractNo ?? r.contract.code : '', installment: r.installment ? r.installment.title || `Đợt ${r.installment.no}` : '', bankRef: r.bankRef, source: sourceOf(r) };
      }).filter((r) => !project || r.project === project),
      ...refunds.map((t) => ({ id: t.id, type: 'OUT' as const, code: t.code, on: day(t.refundOn)!, project: t.projectCode, unit: units.find((u) => u.id === t.unitId)?.code ?? '', customer: '', content: 'Hoàn tiền hủy giao dịch / thanh lý', method: 'BANK', amount: Number(t.refund), kind: 'REFUND', contract: '', installment: '', bankRef: '', source: 'Hủy giao dịch / thanh lý' })),
      ...payments.map((x) => {
        const k = paidOut.find((c) => c.id === x.contractId);
        return { id: x.id, contractId: x.contractId, payee: x.payee, type: 'OUT' as const, code: x.code, on: day(x.paidOn)!, project: x.projectCode, unit: k?.unit.code ?? '', customer: k?.customer.name ?? x.payee, content: x.note, method: x.method, amount: Number(x.amount), kind: x.group, contract: k ? k.contractNo ?? k.code : '', installment: '', bankRef: '', payment: true, cancelled: x.status === 'CANCELLED', cancelReason: x.cancelReason, source: 'Phòng KD nhập' };
      }),
      ...voided.map((v) => {
        const k = voidOf.find((c) => c.id === v.contractId);
        return { id: v.id, contractId: v.contractId, type: 'IN' as const, code: v.code, on: day(v.paidOn)!, project: k?.projectCode ?? '', unit: k?.unit.code ?? '', customer: k?.customer.name ?? '', content: v.note, method: v.method, amount: Number(v.amount), kind: v.kind, contract: k ? k.contractNo ?? k.code : '', installment: '', bankRef: v.bankRef, cancelled: true, cancelReason: v.reason, source: sourceOf(v) };
      }).filter((r) => !project || r.project === project),
      // Their «Không tính (nguồn khác)»: kept, listed, never summed.
      ...parked.map((v) => {
        const k = voidOf.find((c) => c.id === v.contractId);
        return { id: v.id, contractId: v.contractId, type: 'IN' as const, code: v.code, on: day(v.paidOn)!, project: k?.projectCode ?? '', unit: k?.unit.code ?? '', customer: k?.customer.name ?? '', content: v.note || 'Thu tiền', method: v.method, amount: Number(v.amount), kind: 'INSTALLMENT', contract: k ? k.contractNo ?? k.code : '', installment: '', bankRef: v.bankRef, off: true, source: sourceOf({ createdById: v.createdById, source: v.source }) };
      }).filter((r) => !project || r.project === project),
    ].sort((x, y) => y.on.localeCompare(x.on));
    // «Tòa» and «Căn» of the toolbar narrow the rows by the unit each voucher is for.
    const kept = await placeUnits(this.prisma, { project, block, unit } as ListQuery);
    const codes = kept && new Set(kept.map((u) => u.code));
    if (codes) rows.splice(0, rows.length, ...rows.filter((r) => codes.has(r.unit)));
    const live = (r: (typeof rows)[number]) => !('cancelled' in r && r.cancelled) && !('off' in r && r.off);
    const sum = (k: 'IN' | 'OUT') => rows.filter((r) => r.type === k && live(r)).reduce((t, r) => t + r.amount, 0);
    return { from: a, to: b, rows, totals: { in: sum('IN'), out: sum('OUT'), inCount: rows.filter((r) => r.type === 'IN' && live(r)).length, outCount: rows.filter((r) => r.type === 'OUT' && live(r)).length } };
  }

  private batch(projectCode: string, block: string): Prisma.SaleContractWhereInput {
    return { projectCode, status: { in: [...LIVE] }, ...(block && { unit: { block } }) };
  }

  private async noxh(id: string) {
    const f = await this.prisma.saleNoxhFile.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy hồ sơ.');
    return f;
  }

  private data(dto: NoxhDto) {
    // The householder's Mẫu 4 row is the source of the file's own columns; older clients still send those directly.
    const head: PersonDto | undefined = dto.household[0];
    return {
      projectCode: dto.projectCode, unitId: dto.unitId ?? null, customerId: dto.customerId ?? null, kind: dto.kind, receivedOn: new Date(dto.receivedOn), planSignOn: date(dto.planSignOn), signPlace: dto.signPlace ?? '', signStatus: dto.signStatus ?? 'NOT_REACHED',
      household: dto.household as unknown as Prisma.InputJsonValue, target: dto.target ?? '', items: dto.items as unknown as Prisma.InputJsonValue,
      supplementNote: dto.supplementNote ?? '', supplementDue: date(dto.supplementDue), note: dto.note ?? '',
      certifier: head?.certifier || dto.certifier || '', province: head?.province || dto.province || '', district: head?.district || dto.district || '', ward: head?.ward || dto.ward || '',
      bookingId: dto.bookingId ?? null, unitText: dto.unitText ?? '', salePlan: dto.salePlan ?? 'RENT', bankAccount: dto.bankAccount ?? '',
    };
  }

  /** A file loaded from a Mẫu 4 workbook may carry its own wording; it stays until someone picks a group. */
  private checkTarget(target: string | undefined, stored: string) {
    if (target && target !== stored && !NOXH_TARGETS.includes(target)) throw new BadRequestException('Chọn đối tượng chính sách trong danh sách.');
  }

  private view(f: SaleNoxhFile, unit: { code: string; floorArea: Prisma.Decimal | null } | null, customer: { id: string; name: string; code: string } | null, pii: boolean, more: { booking: string | null; receiver: string; project: string }) {
    const items = f.items as Paper[];
    const people = [headOf(f), ...(f.household as Person[]).slice(1)].slice(0, (f.household as Person[]).length);
    const hide = (p: Person & { oldIdNo?: string }) => ({ ...p, idNo: p.idNo ? maskId(p.idNo) : '', oldIdNo: p.oldIdNo ? maskId(p.oldIdNo) : '' });
    return {
      ...f, ...more, unitArea: unit?.floorArea ? Number(unit.floorArea) : null, m4Missing: m4Missing(f), bankAccount: pii ? f.bankAccount : f.bankAccount ? maskId(f.bankAccount) : '',
      household: pii ? people : people.map(hide), receivedOn: day(f.receivedOn), planSignOn: day(f.planSignOn), supplementDue: day(f.supplementDue), sxdSubmitOn: day(f.sxdSubmitOn), sxdResultOn: day(f.sxdResultOn),
      unit: unit?.code ?? (f.unitText || null), customer, result: check(items), papers: `${items.filter((i) => i.ok).length}/${items.length}`,
    };
  }
}
