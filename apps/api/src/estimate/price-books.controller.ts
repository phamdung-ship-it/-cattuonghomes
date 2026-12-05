import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { createHash } from 'node:crypto';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma, PriceBookStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { importPrices } from './csv';
import { IN_MATRIX, lastSigner, PRICE_BOOK_RULE, settle } from './matrix';

export const BOOK_KINDS = ['VL', 'NC', 'M', 'DM', 'HS', 'GOP'] as const;
const STATUSES: PriceBookStatus[] = ['DRAFT', 'PENDING', 'EFFECTIVE', 'EXPIRED'];
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);

class BookFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsString() @Length(0, 20) region?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) period?: string;
  // free text: a code of the work_type catalogue, which the loader keeps in step with the Khối.
  @IsOptional() @IsString() @Length(0, 40) workType?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNumber?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) docTitle?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) issuer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) sourceUrl?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) sourceNote?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) caveat?: string;
  @IsOptional() @IsBoolean() needsReview?: boolean;
  @IsOptional() @IsBoolean() oldFramework?: boolean;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @IsUUID() previousId?: string | null;
}
class NewBook extends BookFields {
  @IsIn(BOOK_KINDS) kind!: (typeof BOOK_KINDS)[number];
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
}
class ImportDto {
  @IsIn(['VL', 'NC', 'M']) format!: 'VL' | 'NC' | 'M';
  @IsString() @Length(1, 2_000_000) csv!: string;
  @IsOptional() @IsIn(['II', 'III', 'IV']) region?: string;
  @IsOptional() @IsBoolean() apply?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) fileName?: string;
}
class PriceDto {
  @Transform(trim) @IsString() @Length(1, 40) code!: string;
  @IsIn(['VL', 'NC', 'M']) type!: string;
  @Transform(trim) @IsString() @Length(1, 500) name!: string;
  // free text: G8 units are many (m3, 100m2, tấn, công…) and come from the norm books.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) unit?: string;
  @IsNumber() @Min(0) basePrice!: number;
  @IsOptional() @IsNumber() @Min(0) freight?: number;
}

/** SCR-T3-15/16 «Quản trị đơn giá»: price, norm and rate books for the whole Khối, imported, reviewed and approved. */
@Controller('price-books')
export class PriceBooksController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(PRICE_BOOK_RULE, async (r) => {
      const b = await this.prisma.priceBook.findFirst({ where: { requestId: r.id, status: 'PENDING' } });
      if (b) await this.makeEffective(b, await lastSigner(this.prisma, r.id));
    });
  }

  private async makeEffective(b: { id: string; previousId: string | null; validFrom: Date | null }, by: string | null) {
    const ops: Prisma.PrismaPromise<unknown>[] = [this.prisma.priceBook.update({ where: { id: b.id }, data: { status: 'EFFECTIVE', decidedById: by, decidedAt: new Date() } })];
    if (b.previousId && b.validFrom) ops.push(this.prisma.priceBook.updateMany({ where: { id: b.previousId, status: 'EFFECTIVE' }, data: { status: 'EXPIRED', validTo: new Date(+b.validFrom - 86_400_000) } }));
    await this.prisma.$transaction(ops);
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'priceBook', { rejected: 'DRAFT', cancelled: 'DRAFT' });
    const where: Prisma.PriceBookWhereInput = {
      ...(q.q?.trim() ? { OR: [{ name: { contains: q.q.trim(), mode: 'insensitive' } }, { code: { contains: q.q.trim(), mode: 'insensitive' } }, { docNumber: { contains: q.q.trim(), mode: 'insensitive' } }] } : {}),
      ...(q.kind ? { kind: { in: q.kind.split(',') } } : {}),
      ...(listParam(q.status, STATUSES) ? { status: { in: listParam(q.status, STATUSES) } } : {}),
      ...(q.region ? { region: { in: q.region.split(',') } } : {}),
    };
    const page = await paged(this.prisma.priceBook.findMany({ where, include: { _count: { select: { prices: true, norms: true, rates: true } } }, ...pageArgs(q, ['code', 'period', 'validFrom?', 'createdAt'], 'code:asc') }), this.prisma.priceBook.count({ where }));
    const [regions, workTypes] = await Promise.all([this.prisma.priceRegion.findMany({ orderBy: { code: 'asc' } }), this.prisma.workType.findMany({ orderBy: { sortOrder: 'asc' } })]);
    return { ...page, items: page.items.map((b) => ({ ...b, issuedOn: day(b.issuedOn), validFrom: day(b.validFrom), validTo: day(b.validTo), lines: b._count.prices + b._count.norms + b._count.rates })), regions, workTypes, canEdit: can(req.auth, 'pm.estimate'), canApprove: can(req.auth, 'pm.estimate.approve') };
  }

  /** «So hai kỳ»: the same codes in two books, their prices and the change. */
  @Get('compare')
  @UseGuards(AccessTokenGuard)
  async compareBooks(@Query('a', ParseUUIDPipe) a: string, @Query('b', ParseUUIDPipe) b: string) {
    const [A, B] = await Promise.all([a, b].map((id) => this.prisma.priceBook.findUnique({ where: { id }, include: { prices: true } })));
    if (!A || !B) throw new NotFoundException('Không tìm thấy bộ giá.');
    const pa = new Map(A.prices.map((p) => [p.code, p]));
    const pb = new Map(B.prices.map((p) => [p.code, p]));
    const codes = [...new Set([...pa.keys(), ...pb.keys()])].sort();
    const rows = codes.map((code) => {
      const x = pa.get(code); const y = pb.get(code);
      const va = x ? Number(x.basePrice) : null; const vb = y ? Number(y.basePrice) : null;
      return { code, name: (y ?? x)!.name, unit: (y ?? x)!.unit, type: (y ?? x)!.type, a: va, b: vb, diff: va !== null && vb !== null ? vb - va : null, pct: va && vb !== null ? Math.round(((vb - va) / va) * 10000) / 100 : null, change: !x ? 'NEW' : !y ? 'GONE' : va === vb ? 'SAME' : 'CHANGED' };
    });
    const sum = (t: string) => { const L = rows.filter((r) => r.type === t && r.pct !== null); return L.length ? Math.round((L.reduce((s, r) => s + r.pct!, 0) / L.length) * 100) / 100 : null; };
    return { a: { id: A.id, name: A.name, period: A.period }, b: { id: B.id, name: B.name, period: B.period }, rows, summary: { VL: sum('VL'), NC: sum('NC'), M: sum('M') } };
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await settle(this.prisma, 'priceBook', { rejected: 'DRAFT', cancelled: 'DRAFT' });
    const b = await this.prisma.priceBook.findUnique({ where: { id }, include: { prices: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }, norms: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], include: { consumption: { orderBy: { sortOrder: 'asc' } } } }, rates: { orderBy: { sortOrder: 'asc' } } } });
    if (!b) throw new NotFoundException('Không tìm thấy bộ giá.');
    const used = await this.prisma.normConsumption.groupBy({ by: ['resourceCode'], where: { norm: { bookId: { not: id }, book: { status: { not: 'EXPIRED' } } }, resourceType: { in: b.kind === 'GOP' ? ['VL', 'NC', 'M'] : [b.kind] } }, _count: { _all: true } });
    const priced = new Set(b.prices.map((p) => p.code));
    const normUse = new Map(used.map((u) => [u.resourceCode, u._count._all]));
    const mine = b.kind === 'GOP' ? new Map(b.norms.flatMap((n) => n.consumption).reduce((m, c) => m.set(c.resourceCode, (m.get(c.resourceCode) ?? 0) + 1), new Map<string, number>())) : normUse;
    const previous = b.previousId ? await this.prisma.priceBook.findUnique({ where: { id: b.previousId }, select: { id: true, name: true, period: true } }) : null;
    const mineEdit = b.status === 'DRAFT' && can(req.auth, 'pm.estimate');
    return {
      ...b, issuedOn: day(b.issuedOn), validFrom: day(b.validFrom), validTo: day(b.validTo), previous,
      prices: b.prices.map((p) => ({ ...p, basePrice: Number(p.basePrice), freight: Number(p.freight), factor: Number(p.factor), sitePrice: Math.round((Math.round(Number(p.basePrice) * 10) / 10 + Number(p.freight)) * 10) / 10, norms: mine.get(p.code) ?? 0 })),
      norms: b.norms.map((n) => ({ id: n.id, code: n.code, name: n.name, unit: n.unit, chapter: n.chapter, otherMaterialPct: n.otherMaterialPct === null ? null : Number(n.otherMaterialPct), otherMachinePct: n.otherMachinePct === null ? null : Number(n.otherMachinePct), consumption: n.consumption.map((c) => ({ code: c.resourceCode, type: c.resourceType, name: c.name, unit: c.unit, quantity: Number(c.quantity) })) })),
      rates: b.rates.map((r) => ({ ...r, rangeFrom: r.rangeFrom === null ? null : Number(r.rangeFrom), rangeTo: r.rangeTo === null ? null : Number(r.rangeTo), value: Number(r.value) })),
      missing: [...mine.entries()].filter(([code]) => !priced.has(code)).map(([code, n]) => ({ code, norms: n })).sort((x, y) => y.norms - x.norms),
      canEdit: mineEdit, canSubmit: mineEdit, canApprove: b.status === 'PENDING' && !b.requestId && can(req.auth, 'pm.estimate.approve') && b.createdById !== req.auth.sub, canExpire: b.status === 'EFFECTIVE' && can(req.auth, 'pm.estimate.approve'),
    };
  }

  @Post()
  @Need('pm.estimate')
  async create(@Body(body(NewBook)) dto: NewBook, @Req() req: AuthedRequest) {
    const n = await this.prisma.priceBook.count({ where: { kind: dto.kind } });
    const code = `BG-${dto.kind}-${(dto.region || 'KHOI').toUpperCase()}-${(dto.period || 'NA').replace(/[^0-9A-Z-]/gi, '')}-${String(n + 1).padStart(2, '0')}`;
    const b = await this.prisma.priceBook.create({ data: { ...this.data(dto), code, kind: dto.kind, name: dto.name, createdById: req.auth.sub } as never });
    return { id: b.id, code };
  }

  @Patch(':id')
  @Need('pm.estimate')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(BookFields)) dto: BookFields) {
    await this.draft(id);
    await this.prisma.priceBook.update({ where: { id }, data: this.data(dto) as never });
    return { ok: true };
  }

  @Delete(':id')
  @Need('pm.estimate')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.draft(id);
    const used = await this.prisma.estimate.count({ where: { OR: ['norm', 'vl', 'nc', 'm', 'rate', 'fallback'].map((k) => ({ books: { path: [k], equals: id } })) } });
    if (used) throw new ConflictException('Bộ đã dùng cho dự toán, không xoá được.');
    await this.prisma.priceBook.delete({ where: { id } });
    return { ok: true };
  }

  /** CSV in the Bắc Ninh format: a dry run lists the rows and the errors by line; `apply` replaces the book's prices. */
  @Post(':id/import')
  @Need('pm.estimate')
  async importCsv(@Param('id', ParseUUIDPipe) id: string, @Body(body(ImportDto)) dto: ImportDto) {
    const b = await this.draft(id);
    if (b.kind !== 'GOP' && b.kind !== dto.format) throw new BadRequestException('Định dạng tệp không khớp loại bộ.');
    const out = importPrices(dto.csv, dto.format, { region: dto.region, period: b.period });
    if (!dto.apply) return { ...out, applied: false };
    if (out.errors.length) throw new BadRequestException(`Tệp còn ${out.errors.length} dòng lỗi, sửa rồi nạp lại.`);
    await this.prisma.$transaction([
      this.prisma.resourcePrice.deleteMany({ where: { bookId: id, type: dto.format } }),
      this.prisma.resourcePrice.createMany({ data: out.rows.map((r, i) => ({ bookId: id, code: r.code, type: r.type, name: r.name, unit: r.unit, basePrice: r.basePrice, sourceRef: r.sourceRef, reviewNote: r.reviewNote, sortOrder: i })) }),
      this.prisma.priceBook.update({ where: { id }, data: { sourceFile: dto.fileName ?? b.sourceFile } }),
    ]);
    return { ...out, applied: true };
  }

  @Post(':id/prices')
  @Need('pm.estimate')
  async addPrice(@Param('id', ParseUUIDPipe) id: string, @Body(body(PriceDto)) dto: PriceDto) {
    await this.draft(id);
    const p = await this.prisma.resourcePrice.create({ data: { bookId: id, code: dto.code, type: dto.type, name: dto.name, unit: dto.unit ?? '', basePrice: dto.basePrice, freight: dto.freight ?? 0 } }).catch(() => { throw new ConflictException('Mã này đã có trong bộ.'); });
    return { id: p.id };
  }

  @Delete('prices/:priceId')
  @Need('pm.estimate')
  async removePrice(@Param('priceId', ParseUUIDPipe) priceId: string) {
    const p = await this.prisma.resourcePrice.findUnique({ where: { id: priceId } });
    if (!p) throw new NotFoundException('Không tìm thấy dòng giá.');
    await this.draft(p.bookId);
    await this.prisma.resourcePrice.delete({ where: { id: priceId } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.estimate')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const b = await this.draft(id);
    const lines = await this.prisma.resourcePrice.count({ where: { bookId: id } }) + await this.prisma.normItem.count({ where: { bookId: id } }) + await this.prisma.costRate.count({ where: { bookId: id } });
    if (!lines) throw new BadRequestException('Bộ chưa có dòng dữ liệu.');
    if (!b.validFrom) throw new BadRequestException('Ghi ngày hiệu lực của bộ.');
    const r = await this.approvals.submit({ ruleCode: PRICE_BOOK_RULE, docRef: b.code, title: `Bộ giá ${b.code} · ${b.name}`, amount: 0, link: `/du-toan/dinh-muc-don-gia?id=${b.id}`, createdById: req.auth.sub });
    await this.prisma.priceBook.update({ where: { id }, data: { status: 'PENDING', contentSha: await this.hash(id), requestId: r.id } });
    return { status: 'PENDING', requestId: r.id };
  }

  /** Approving makes it effective and ends the book it replaces the day before. */
  @Post(':id/approve')
  @Need('pm.estimate.approve')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const b = await this.prisma.priceBook.findUnique({ where: { id } });
    if (!b || b.status !== 'PENDING') throw new ConflictException('Bộ không chờ duyệt.');
    if (b.requestId) throw new ConflictException(IN_MATRIX);
    if (b.createdById === req.auth.sub) throw new ForbiddenException('Người lập không tự duyệt bộ giá.');
    await this.makeEffective(b, req.auth.sub);
    return { status: 'EFFECTIVE' };
  }

  @Post(':id/return')
  @Need('pm.estimate.approve')
  async giveBack(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.prisma.priceBook.findUnique({ where: { id } });
    if (!b || b.status !== 'PENDING') throw new ConflictException('Bộ không chờ duyệt.');
    if (b.requestId) throw new ConflictException(IN_MATRIX);
    await this.prisma.priceBook.update({ where: { id }, data: { status: 'DRAFT' } });
    return { status: 'DRAFT' };
  }

  @Post(':id/expire')
  @Need('pm.estimate.approve')
  async expire(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.priceBook.updateMany({ where: { id, status: 'EFFECTIVE' }, data: { status: 'EXPIRED', validTo: new Date() } });
    return { status: 'EXPIRED' };
  }

  private data(d: BookFields) {
    const { issuedOn, validFrom, ...rest } = d;
    return { ...rest, issuedOn: date(issuedOn), validFrom: date(validFrom) };
  }
  private async draft(id: string) {
    const b = await this.prisma.priceBook.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy bộ giá.');
    if (b.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được bộ còn nháp; bộ đã duyệt thì lập bộ thay thế.');
    return b;
  }
  /** The content hash an estimate stores, so a later change to the book shows. */
  private async hash(id: string) {
    const [p, n, r] = await Promise.all([this.prisma.resourcePrice.findMany({ where: { bookId: id }, orderBy: { code: 'asc' } }), this.prisma.normItem.findMany({ where: { bookId: id }, orderBy: { code: 'asc' }, include: { consumption: true } }), this.prisma.costRate.findMany({ where: { bookId: id }, orderBy: { sortOrder: 'asc' } })]);
    return createHash('sha256').update(JSON.stringify([p.map((x) => [x.code, String(x.basePrice), String(x.freight), String(x.factor)]), n.map((x) => [x.code, x.consumption.map((c) => [c.resourceCode, String(c.quantity)])]), r.map((x) => [x.rateType, String(x.value)])])).digest('hex');
  }
}
