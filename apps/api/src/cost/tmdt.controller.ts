import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines as multiline, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import { approveInto, assertEditable, catchUp, sendRecord, withdrawRecord } from '../common/record-flow';
import type { CostPart, Prisma, TmdtKind } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { controlVersion } from './control';

export const TMDT_RULE = 'TMDT_VERSION';
const KINDS: TmdtKind[] = ['PRELIMINARY', 'FIRST_APPROVAL', 'ADJUSTMENT', 'REVIEW_UPDATE'];
const PARTS: CostPart[] = ['NOXH', 'KDTM', 'COMMON'];
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

class LineDto {
  @IsString() @Length(1, 20) costCode!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) item?: string;
  @IsOptional() @IsIn(PARTS) part?: CostPart | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) beforeTax?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) tax?: string | null;
  @IsNumberString({ no_symbols: true }) afterTax!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) description?: string;
}

class VersionFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @IsIn(KINDS) kind?: TmdtKind;
  @IsOptional() @IsUUID() previousId?: string | null;
  @IsOptional() @IsDateString({ strict: true }) referenceOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) priceBasis?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) preparationBasis?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) reviewer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) reviewRef?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) decisionRef?: string;
  @IsOptional() @IsDateString({ strict: true }) decidedOn?: string | null;
  @IsOptional() @IsBoolean() splitByPart?: boolean;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(400) @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
}
class CreateVersion extends VersionFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/** MN-07 «Tổng mức đầu tư» (SCR-T3-01): versions by cost code × hạng mục × part, through the T3_TMDT flow. */
@Controller('tmdt')
export class TmdtController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approveInto(approvals, TMDT_RULE, 'tmdtVersionId', () => this.prisma.tmdtVersion as never);
  }

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    const where: Prisma.TmdtVersionWhereInput = { projectCode: q.project ?? '' };
    await catchUp(this.prisma, this.prisma.tmdtVersion as never, await this.prisma.tmdtVersion.findMany({ where: { ...where, status: 'PENDING' } }));
    const [page, control, pending] = await Promise.all([
      paged(this.prisma.tmdtVersion.findMany({ where, include: { lines: true }, ...pageArgs(q, ['code', 'decidedOn?', 'referenceOn?'], 'decidedOn?:desc', 'code') }), this.prisma.tmdtVersion.count({ where })),
      controlVersion(this.prisma, q.project ?? ''),
      this.prisma.tmdtVersion.count({ where: { ...where, status: 'PENDING' } }),
    ]);
    const codes = await this.prisma.costCode.findMany({ select: { code: true, parentCode: true } });
    const parent = new Map(codes.map((c) => [c.code, c.parentCode]));
    const contingency = (control?.lines ?? []).filter((l) => (parent.get(l.costCode) ?? l.costCode) === 'CP7').reduce((s, l) => s + big(l.afterTax), 0n);
    const prev = new Map((await this.prisma.tmdtVersion.findMany({ where: { id: { in: page.items.map((v) => v.previousId).filter((x): x is string => !!x) } }, select: { id: true, code: true } })).map((v) => [v.id, v.code]));
    return {
      ...page,
      items: page.items.map((v) => ({ ...this.view(v), previous: v.previousId ? prev.get(v.previousId) ?? null : null, control: v.id === control?.id })),
      cards: {
        control: control ? control.lines.reduce((s, l) => s + big(l.afterTax), 0n).toString() : null, controlCode: control?.code ?? null, controlDecision: control?.decisionRef ?? null,
        contingency: contingency.toString(), pending,
      },
    };
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const v = await this.prisma.tmdtVersion.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    if (!v) throw new NotFoundException('Không tìm thấy phiên bản TMĐT.');
    const [row] = await catchUp(this.prisma, this.prisma.tmdtVersion as never, [v]);
    const codes = await this.prisma.costCode.findMany({ orderBy: { sortOrder: 'asc' } });
    return {
      ...this.view({ ...v, status: row!.status }),
      lines: v.lines.map((l) => ({ id: l.id, costCode: l.costCode, costName: codes.find((c) => c.code === l.costCode)?.name ?? l.costCode, item: l.item, part: l.part, beforeTax: l.beforeTax?.toFixed(0) ?? null, tax: l.tax?.toFixed(0) ?? null, afterTax: l.afterTax.toFixed(0), description: l.description })),
      // The tree: each group CP1…CP7 with its total, then its lines.
      groups: codes.filter((c) => c.level === 1).map((g) => {
        const mine = v.lines.filter((l) => l.costCode === g.code || codes.find((c) => c.code === l.costCode)?.parentCode === g.code);
        const sum = (k: 'beforeTax' | 'tax' | 'afterTax', part?: CostPart) => mine.filter((l) => !part || (l.part ?? 'COMMON') === part).reduce((s, l) => s + big(l[k]), 0n).toString();
        return { code: g.code, name: g.name, afterTax: sum('afterTax'), beforeTax: sum('beforeTax'), tax: sum('tax'), noxh: sum('afterTax', 'NOXH'), kdtm: sum('afterTax', 'KDTM'), common: sum('afterTax', 'COMMON') };
      }).filter((g) => g.afterTax !== '0'),
    };
  }

  @Post()
  @Need('pm.payments')
  async create(@Body(body(CreateVersion)) dto: CreateVersion, @Req() req: AuthedRequest) {
    if (!dto.code || !dto.name || !dto.kind) throw new BadRequestException('Cần mã, tên và loại phiên bản.');
    await this.check(dto);
    return this.prisma.tmdtVersion.create({ data: { ...this.data(dto), projectCode: dto.projectCode, code: dto.code, name: dto.name, kind: dto.kind, createdById: req.auth.sub, lines: { create: this.lines(dto.lines ?? []) } } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã phiên bản đã có trong dự án.' }));
  }

  /** PUT-like: the lines sent replace the version's lines. */
  @Patch(':id')
  @Need('pm.payments')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(VersionFields)) dto: VersionFields) {
    const cur = await this.find(id);
    assertEditable(cur);
    await this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.lines) await tx.tmdtLine.deleteMany({ where: { versionId: id } });
      return tx.tmdtVersion.update({ where: { id }, data: { ...this.data(dto), ...(dto.code && { code: dto.code }), ...(dto.name && { name: dto.name }), ...(dto.kind && { kind: dto.kind }), ...(dto.lines && { lines: { create: this.lines(dto.lines) } }) } });
    }).catch((e) => friendlyWriteError(e, { unique: 'Mã phiên bản đã có trong dự án.' }));
  }

  @Delete(':id')
  @Need('pm.payments')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    assertEditable(await this.find(id));
    await this.prisma.tmdtVersion.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.payments')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const v = await this.find(id);
    if (!v.lines.length) throw new BadRequestException('Phiên bản chưa có dòng chi phí.');
    const total = v.lines.reduce((s, l) => s + Number(l.afterTax), 0);
    return sendRecord(this.approvals, this.prisma.tmdtVersion as never, v, {
      ruleCode: TMDT_RULE, docRef: `TMDT-${v.projectCode}-${v.code}`, title: `Tổng mức đầu tư ${v.code} · ${v.name}`, amount: total, link: `/tong-muc-dau-tu?project=${v.projectCode}&id=${v.id}`,
      projectCode: v.projectCode, createdById: req.auth.sub, payload: { tmdtVersionId: v.id },
    });
  }

  @Post(':id/withdraw')
  @Need('pm.payments')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return withdrawRecord(this.approvals, this.prisma.tmdtVersion as never, await this.find(id), req.auth.sub);
  }

  private async find(id: string) {
    const v = await this.prisma.tmdtVersion.findUnique({ where: { id }, include: { lines: true } });
    if (!v) throw new NotFoundException('Không tìm thấy phiên bản TMĐT.');
    const [row] = await catchUp(this.prisma, this.prisma.tmdtVersion as never, [v]);
    return { ...v, status: row!.status };
  }

  private async check(dto: VersionFields) {
    if (dto.lines) {
      const codes = new Set((await this.prisma.costCode.findMany({ select: { code: true } })).map((c) => c.code));
      const bad = dto.lines.filter((l) => !codes.has(l.costCode)).map((l) => l.costCode);
      if (bad.length) throw new BadRequestException(`Không có mã chi phí ${[...new Set(bad)].join(', ')}.`);
      const off = dto.lines.filter((l) => l.beforeTax && l.tax && BigInt(l.beforeTax) + BigInt(l.tax) !== BigInt(l.afterTax));
      if (off.length) throw new BadRequestException(`Trước thuế cộng thuế phải bằng sau thuế (${off.map((l) => l.costCode).join(', ')}).`);
    }
  }

  private data(d: VersionFields) {
    return {
      ...(d.previousId !== undefined && { previousId: d.previousId }), referenceOn: date(d.referenceOn), decidedOn: date(d.decidedOn),
      ...(d.priceBasis !== undefined && { priceBasis: d.priceBasis }), ...(d.preparationBasis !== undefined && { preparationBasis: d.preparationBasis }),
      ...(d.reviewer !== undefined && { reviewer: d.reviewer }), ...(d.reviewRef !== undefined && { reviewRef: d.reviewRef }), ...(d.decisionRef !== undefined && { decisionRef: d.decisionRef }),
      ...(d.splitByPart !== undefined && { splitByPart: d.splitByPart }), ...(d.note !== undefined && { note: d.note }),
    };
  }

  private lines = (l: LineDto[]) => l.map((x, sortOrder) => ({ sortOrder, costCode: x.costCode, item: x.item ?? '', part: x.part ?? null, beforeTax: x.beforeTax || null, tax: x.tax || null, afterTax: x.afterTax, description: x.description ?? '' }));

  private view(v: Prisma.TmdtVersionGetPayload<{ include: { lines: true } }>) {
    return {
      id: v.id, code: v.code, name: v.name, kind: v.kind, previousId: v.previousId, referenceOn: day(v.referenceOn), priceBasis: v.priceBasis, preparationBasis: v.preparationBasis, reviewer: v.reviewer,
      reviewRef: v.reviewRef, decisionRef: v.decisionRef, decidedOn: day(v.decidedOn), splitByPart: v.splitByPart, note: v.note, status: v.status, requestId: v.requestId, loaded: !!v.sourceKey,
      total: v.lines.reduce((s, l) => s + big(l.afterTax), 0n).toString(),
    };
  }
}
