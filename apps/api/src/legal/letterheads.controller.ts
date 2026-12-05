import { Body, Controller, Get, Inject, NotFoundException, Param, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { readBytes } from '../files/storage';
import { PrismaService } from '../prisma.service';

class LetterheadDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @IsString() @Matches(/^[A-ZĐ0-9-]{2,20}$/, { message: 'Mã ký hiệu chỉ gồm chữ in hoa, số và gạch nối (2–20 ký tự).' }) docCode!: string;
  @Transform(trim) @IsString() @Length(3, 300) fullName!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) address?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) taxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) slogan?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) place?: string;
}

export interface Letterhead { docCode: string; fullName: string; address: string; taxCode: string; phone: string; email: string; slogan: string; place: string }

/** Initials of the entity name after its legal form, without accents («Công ty CP Cát Tường» → «CT»); Pháp chế confirms it. */
export function suggestCode(code: string, name: string): string {
  const words = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'D').toUpperCase().replace(/^CONG TY (CO PHAN|CP|TNHH( MTV| MOT THANH VIEN| HAI THANH VIEN TRO LEN)?)\s*/, '').split(/\s+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join('').replace(/[^A-Z0-9]/g, '');
  return (initials.length >= 2 ? initials : code.toUpperCase()).slice(0, 10);
}

/** The letterhead an entity prints: the saved one, or one suggested from its record until Pháp chế confirms it. */
export async function letterheadOf(db: PrismaService, entityCode: string | null | undefined): Promise<(Letterhead & { confirmed: boolean }) | null> {
  if (!entityCode) return null;
  const saved = await db.entityLetterhead.findUnique({ where: { entityCode } });
  if (saved) return { ...saved, confirmed: true };
  const e = await db.legalEntity.findUnique({ where: { code: entityCode }, select: { code: true, name: true, taxCode: true } });
  if (!e) return null;
  const profile = await db.legalEntityVersion.findFirst({ where: { entityCode, kind: 'PROFILE' }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }], select: { data: true } });
  const data = (profile?.data ?? {}) as Record<string, unknown>;
  return { docCode: suggestCode(e.code, e.name), fullName: e.name.toUpperCase(), address: typeof data.address === 'string' ? data.address : '', taxCode: e.taxCode ?? '', phone: '', email: '', slogan: '', place: 'Hà Nội', confirmed: false };
}

/** The entity's uploaded logo («Nhận diện & sổ số»), or null so the document keeps an empty slot. */
export async function logoOf(db: PrismaService, entityCode: string | null | undefined): Promise<{ data: Buffer; ext: 'png' | 'jpeg' } | null> {
  if (!entityCode) return null;
  const f = await db.storedFile.findFirst({ where: { ownerType: 'entitylogo', ownerId: entityCode, latest: true, deletedAt: null, mime: { in: ['image/png', 'image/jpeg'] } }, orderBy: { createdAt: 'desc' } });
  if (!f) return null;
  try {
    return { data: await readBytes(f.storageKey), ext: f.mime === 'image/png' ? 'png' : 'jpeg' };
  } catch {
    return null;
  }
}

/** Header lines for a Word file. */
export const headLines = (h: Letterhead) => [h.fullName, [h.address && `Địa chỉ: ${h.address}`, h.taxCode && `MST: ${h.taxCode}`].filter(Boolean).join(' · '), [h.phone && `ĐT: ${h.phone}`, h.email && `Email: ${h.email}`].filter(Boolean).join(' · ')].filter(Boolean);

/**
 * SCR-P02-13 «Nhận diện & sổ số»: per legal entity, the name, address and codes printed at the head of every internal document
 * and the code used inside its letter numbers. A suggestion from the entity record is shown until the head of Pháp chế saves it;
 * a changed code applies to numbers given from then on, numbers already given stay as they are.
 */
@Controller('legal/letterheads')
@UseGuards(AccessTokenGuard)
export class LegalLetterheadsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('legal.view')
  async list(@Req() req: AuthedRequest) {
    const entities = await this.prisma.legalEntity.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } });
    const logos = new Set((await this.prisma.storedFile.findMany({ where: { ownerType: 'entitylogo', latest: true, deletedAt: null }, select: { ownerId: true } })).map((f) => f.ownerId));
    const items = await Promise.all(entities.map(async (e) => ({ code: e.code, name: e.name, hasLogo: logos.has(e.code), ...(await letterheadOf(this.prisma, e.code))! })));
    return { canEdit: can(req.auth, 'legal.templates'), items };
  }

  @Put(':code')
  @Need('legal.templates')
  async save(@Param('code') code: string, @Body(body(LetterheadDto)) dto: LetterheadDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.legalEntity.findUnique({ where: { code }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy pháp nhân.');
    const data = { docCode: dto.docCode, fullName: dto.fullName, address: dto.address ?? '', taxCode: dto.taxCode ?? '', phone: dto.phone ?? '', email: dto.email ?? '', slogan: dto.slogan ?? '', place: dto.place ?? '', updatedById: req.auth.sub };
    await this.prisma.entityLetterhead.upsert({ where: { entityCode: code }, create: { entityCode: code, ...data }, update: data });
    return { ok: true };
  }
}
