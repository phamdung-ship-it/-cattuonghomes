import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { PrismaClient, SigningAuthority } from '../generated/prisma/client';
import { today } from '../legal/common';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { vnDate } from '../sale/deal';
import { day } from '../schedule/schedule.service';
import { asOf, authorityState } from './record';

export const AUTHORITY_KINDS: Record<string, string> = { POA: 'Ủy quyền', DELEGATION: 'Phân quyền', LIMIT: 'Phân cấp hạn mức' };
/** CTG One LOAI_VBNB, the kinds of document a grant may cover, plus contracts, which most of the Khối's grants are for. */
export const SIGN_DOC_KINDS: Record<string, string> = {
  HOP_DONG: 'Hợp đồng', DIEU_LE: 'Điều lệ', QUY_CHE: 'Quy chế', QUY_DINH: 'Quy định', QUY_TRINH: 'Quy trình', HUONG_DAN: 'Hướng dẫn', QUYET_DINH: 'Quyết định',
  UY_QUYEN: 'Ủy quyền', CHINH_SACH: 'Chính sách', CONG_VAN: 'Công văn', TO_TRINH: 'Tờ trình', THONG_BAO: 'Thông báo', KHAC: 'Khác',
};
const HEAD = 'HOME-ADM-01';

class AuthorityDto {
  @IsOptional() @IsIn(Object.keys(AUTHORITY_KINDS)) kind?: string;
  @IsOptional() @IsString() @Length(1, 40) granteeSeat?: string | null;
  @IsOptional() @IsBoolean() maySubdelegate?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(Object.keys(SIGN_DOC_KINDS), { each: true }) docKinds?: string[];
  @Transform(trim) @IsString() @Length(1, 100) number!: string;
  @IsString() @Length(1, 20) entityCode!: string;
  @Transform(trim) @IsString() @Length(2, 300) grantor!: string;
  @IsOptional() @IsUUID() granteeId?: string | null;
  @Transform(trim) @IsString() @Length(2, 200) granteeName!: string;
  @Transform(lines) @IsString() @Length(3, 4000) scope!: string;
  @IsOptional() @Matches(/^\d{0,18}$/, { message: 'Hạn mức phải là số.' }) amountLimit?: string | null;
  @IsDateString({ strict: true }) validFrom!: string;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
}

class RevokeDto {
  @IsDateString({ strict: true }) revokedOn!: string;
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
}

class CheckQuery {
  @IsUUID() userId!: string;
  @IsString() @Length(1, 20) entityCode!: string;
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @Matches(/^\d{1,18}$/) amount?: string;
  @IsOptional() @IsIn(Object.keys(SIGN_DOC_KINDS)) docKind?: string;
}

export interface SignerCheck { ok: boolean; basis: string; message: string; authorityId: string | null }

/**
 * Spec v3 §5.5 PN-04: may this person sign for this entity on this day? The legal representative on the record that day
 * may; anyone else needs a power of attorney in force and within its limit. An expired or revoked one gives the warning
 * a signer picker shows; the caller decides whether to block.
 */
export async function checkSigner(db: PrismaClient, userId: string, entityCode: string, on: string, amount?: bigint, docKind?: string): Promise<SignerCheck> {
  const officers = (await db.legalEntityVersion.findMany({ where: { entityCode, kind: 'OFFICER' } })).map((v) => ({ ...v, data: v.data as Record<string, unknown>, validFrom: day(v.validFrom)! }));
  const rep = asOf(officers, on).find((v) => v.data.role === 'LEGAL_REP' && v.data.userId === userId && (!v.data.termTo || (v.data.termTo as string) >= on));
  if (rep) return { ok: true, basis: 'Người đại diện theo pháp luật', message: 'Được ký với tư cách người đại diện theo pháp luật.', authorityId: null };
  const bySeat = await db.signingAuthority.findMany({ where: { entityCode, granteeSeat: { not: null } }, select: { granteeSeat: true } });
  const seats: string[] = [];
  for (const s of new Set(bySeat.map((a) => a.granteeSeat!))) if ((await holdersOf(db, s)).includes(userId)) seats.push(s);
  // An unverified grant is not a basis to sign (CTG One): it is left out as if it did not exist yet.
  const mine = (await db.signingAuthority.findMany({ where: { entityCode, verifiedAt: { not: null }, OR: [{ granteeId: userId }, { granteeSeat: { in: seats } }] }, orderBy: { validFrom: 'desc' } }))
    .map((a) => ({ a, state: authorityState({ validFrom: day(a.validFrom)!, validTo: day(a.validTo), revokedOn: day(a.revokedOn) }, on) }));
  const live = mine.filter((x) => x.state === 'active' || x.state === 'soon');
  // CTG One fn_check_signing: a grant listing kinds of document covers only those; one listing none covers every kind.
  const covers = (a: SigningAuthority) => !docKind || !a.docKinds.length || a.docKinds.includes(docKind);
  const inScope = live.filter((x) => covers(x.a));
  const fits = inScope.find((x) => amount === undefined || x.a.amountLimit === null || amount <= x.a.amountLimit);
  if (fits) return { ok: true, basis: `Ủy quyền số ${fits.a.number}`, message: `Được ký theo ủy quyền số ${fits.a.number}${fits.a.validTo ? `, hiệu lực đến ${vnDate(day(fits.a.validTo)!)}` : ''}.`, authorityId: fits.a.id };
  if (inScope[0]) return { ok: false, basis: `Ủy quyền số ${inScope[0].a.number}`, message: `Số tiền vượt hạn mức ${inScope[0].a.amountLimit!.toLocaleString('vi-VN')} đồng của ủy quyền số ${inScope[0].a.number}.`, authorityId: inScope[0].a.id };
  if (live[0]) return { ok: false, basis: `Ủy quyền số ${live[0].a.number}`, message: `Ủy quyền số ${live[0].a.number} không gồm loại văn bản ${SIGN_DOC_KINDS[docKind!] ?? docKind} (chỉ ${live[0].a.docKinds.map((k) => SIGN_DOC_KINDS[k] ?? k).join(', ')}).`, authorityId: live[0].a.id };
  const last = mine[0];
  if (!last) return { ok: false, basis: '', message: 'Người này không phải người đại diện theo pháp luật và không có ủy quyền ký cho pháp nhân này.', authorityId: null };
  const why = last.state === 'revoked' ? `đã bị thu hồi từ ${vnDate(day(last.a.revokedOn)!)}` : last.state === 'expired' ? `đã hết hạn ngày ${vnDate(day(last.a.validTo)!)}` : `chưa có hiệu lực (từ ${vnDate(day(last.a.validFrom)!)})`;
  return { ok: false, basis: `Ủy quyền số ${last.a.number}`, message: `Ủy quyền số ${last.a.number} ${why}.`, authorityId: last.a.id };
}

/** Spec v3 §5.2 PN-04 «Ủy quyền & người ký»: the register of powers of attorney, their end dates and revocations. */
@Controller('signing-authorities')
export class SigningAuthoritiesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Loaded whole with its counts: a few hundred powers of attorney at most. */
  @Get()
  @Need('legal.view')
  async list(@Req() req: AuthedRequest) {
    const t = today();
    const rows = await this.prisma.signingAuthority.findMany({ orderBy: [{ validTo: { sort: 'asc', nulls: 'last' } }, { code: 'asc' }], include: { entity: { select: { name: true } } } });
    return { canEdit: can(req.auth, 'legal.entities'), canVerify: req.auth.positions.includes(HEAD) || !!req.auth.admin, me: req.auth.sub, kinds: AUTHORITY_KINDS, docKinds: SIGN_DOC_KINDS, today: t, items: rows.map((r) => ({ ...this.view(r, t), entity: r.entity.name })) };
  }

  @Get('check')
  @UseGuards(AccessTokenGuard)
  async check(@Query(body(CheckQuery)) q: CheckQuery) {
    return checkSigner(this.prisma, q.userId, q.entityCode, q.on ?? today(), q.amount ? BigInt(q.amount) : undefined, q.docKind);
  }

  @Post()
  @Need('legal.entities')
  async create(@Body(body(AuthorityDto)) dto: AuthorityDto, @Req() req: AuthedRequest) {
    await this.checkDto(dto);
    const code = await nextCode(this.prisma.signingAuthority, 'UQ');
    const head = req.auth.positions.includes(HEAD);
    const r = await this.prisma.signingAuthority.create({ data: { ...this.data(dto), code, createdById: req.auth.sub, ...(head && { verifiedAt: new Date(), verifiedById: req.auth.sub }), search: searchText(code, dto.number, dto.entityCode, dto.granteeName, dto.grantor, dto.scope) } }).catch((e) => friendlyWriteError(e));
    return this.view(r, today());
  }

  @Patch(':id')
  @Need('legal.entities')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(AuthorityDto)) dto: AuthorityDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.revokedOn) throw new ConflictException('Ủy quyền đã bị thu hồi, không sửa được.');
    await this.checkDto(dto);
    // A changed grant is checked again, unless the head of Pháp chế made the change.
    const head = req.auth.positions.includes(HEAD);
    const r = await this.prisma.signingAuthority.update({ where: { id }, data: { ...this.data(dto), ...(head ? { verifiedAt: cur.verifiedAt ?? new Date(), verifiedById: cur.verifiedById ?? req.auth.sub } : { verifiedAt: null, verifiedById: null }), search: searchText(cur.code, dto.number, dto.entityCode, dto.granteeName, dto.grantor, dto.scope) } });
    return this.view(r, today());
  }

  /** One entered by mistake goes before it starts; after that it may have been signed under, so it is revoked instead. */
  @Delete(':id')
  @Need('legal.entities')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (day(cur.validFrom)! <= today()) throw new ConflictException('Ủy quyền đã có hiệu lực nên không xoá được. Hãy chọn «Thu hồi».');
    await this.prisma.signingAuthority.delete({ where: { id } });
    return { ok: true };
  }

  /** «Xác minh»: the head of Pháp chế checks it against the signed paper; whoever entered it cannot. */
  @Post(':id/verify')
  @HttpCode(200)
  @Need('legal.entities')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp xác minh ủy quyền.');
    const cur = await this.find(id);
    if (cur.verifiedAt) throw new ConflictException('Ủy quyền đã được xác minh.');
    if (cur.createdById === req.auth.sub && !req.auth.admin) throw new ForbiddenException('Người nhập ủy quyền không tự xác minh.');
    const r = await this.prisma.signingAuthority.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: req.auth.sub } });
    return this.view(r, today());
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Need('legal.entities')
  async revoke(@Param('id', ParseUUIDPipe) id: string, @Body(body(RevokeDto)) dto: RevokeDto) {
    const cur = await this.find(id);
    if (cur.revokedOn) throw new ConflictException('Ủy quyền đã bị thu hồi.');
    if (dto.revokedOn < day(cur.validFrom)!) throw new BadRequestException('Ngày thu hồi không được trước ngày hiệu lực.');
    const r = await this.prisma.signingAuthority.update({ where: { id }, data: { revokedOn: new Date(dto.revokedOn), revokeReason: dto.reason } });
    return this.view(r, today());
  }

  private data(dto: AuthorityDto) {
    return { ...dto, docKinds: dto.docKinds ?? [], granteeId: dto.granteeId || null, granteeSeat: dto.granteeSeat || null, amountLimit: dto.amountLimit ? BigInt(dto.amountLimit) : null, validFrom: new Date(dto.validFrom), validTo: dto.validTo ? new Date(dto.validTo) : null };
  }

  private async checkDto(dto: AuthorityDto) {
    if (dto.validTo && dto.validTo < dto.validFrom) throw new BadRequestException('Ngày hết hạn không được trước ngày hiệu lực.');
    if (!(await this.prisma.legalEntity.findUnique({ where: { code: dto.entityCode } }))) throw new BadRequestException('Không tìm thấy pháp nhân.');
    if (dto.granteeId && !(await this.prisma.user.findUnique({ where: { id: dto.granteeId } }))) throw new BadRequestException('Không tìm thấy tài khoản người được ủy quyền.');
    if (dto.granteeSeat && !(await this.prisma.position.findUnique({ where: { code: dto.granteeSeat } }))) throw new BadRequestException('Không tìm thấy vị trí được giao.');
  }

  private async find(id: string) {
    const r = await this.prisma.signingAuthority.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy ủy quyền.');
    return r;
  }

  private view(r: SigningAuthority, t: string) {
    const v = { validFrom: day(r.validFrom)!, validTo: day(r.validTo), revokedOn: day(r.revokedOn) };
    return { ...r, ...v, amountLimit: r.amountLimit === null ? null : Number(r.amountLimit), state: authorityState(v, t), kindLabel: AUTHORITY_KINDS[r.kind] ?? r.kind, docKindLabels: r.docKinds.map((k) => SIGN_DOC_KINDS[k] ?? k), verified: !!r.verifiedAt };
  }
}
