import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNumberString, IsOptional, IsString, Length, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { Contact } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { PHASE_A } from '../schedule/concept';

/** The five groups of the Concept «Liên hệ» sheet (spec 13.1). */
export const CONTACT_GROUPS = ['Cơ quan cấp tỉnh', 'Địa phương', 'Tư vấn', 'Nhân sự dự án', 'Khác'];

class ContactFields {
  @IsOptional() @IsIn(CONTACT_GROUPS) grp?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) organization?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) topic?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(16) @IsIn(PHASE_A.map((b) => b.code), { each: true }) blocks?: string[];
}
class CreateContact extends ContactFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

/** BD-05 / MD-18. Phone and e-mail are personal data: PMO-01, PMO-02 and the seats working a linked block read them. */
@Controller('contacts')
export class ContactsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    if (!project) return { items: [], canEdit: false };
    const [rows, owned] = await Promise.all([
      this.prisma.contact.findMany({ where: { projectCode: project }, orderBy: [{ grp: 'asc' }, { organization: 'asc' }] }),
      this.ownedBlocks(project, req.auth.positions),
    ]);
    const all = can(req.auth, 'pm.contacts', 'pm.contacts.view');
    const open = await this.openSteps(project);
    return {
      canEdit: all,
      items: rows.map((c) => ({ ...this.view(c, all || c.blocks.some((b) => owned.has(b))), open: c.blocks.reduce((n, b) => n + (open.get(b) ?? 0), 0) })),
    };
  }

  @Post()
  @Need('pm.contacts')
  async create(@Body(body(CreateContact)) dto: CreateContact) {
    if (!dto.grp || !dto.organization || !dto.name) throw new BadRequestException('Cần nhóm, cơ quan và người đầu mối.');
    const c = await this.prisma.contact.create({ data: { ...dto, grp: dto.grp, organization: dto.organization, name: dto.name, search: searchText(dto.organization, dto.name, dto.topic ?? '') } }).catch((e) => friendlyWriteError(e));
    return this.view(c, true);
  }

  @Patch(':id')
  @Need('pm.contacts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ContactFields)) dto: ContactFields) {
    const cur = await this.prisma.contact.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy đầu mối.');
    const next = { ...cur, ...dto };
    const c = await this.prisma.contact.update({ where: { id }, data: { ...dto, search: searchText(next.organization, next.name, next.topic) } });
    return this.view(c, true);
  }

  @Delete(':id')
  @Need('pm.contacts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.contact.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private view(c: Contact, full: boolean) {
    const { search: _, ...rest } = c;
    return { ...rest, phone: full ? c.phone : null, email: full ? c.email : null };
  }

  private async ownedBlocks(project: string, seats: string[]) {
    if (!seats.length) return new Set<string>();
    const rows = await this.prisma.scheduleTask.findMany({ where: { projectCode: project, track: 'LEGAL', ownerPosition: { in: seats }, parent: { code: { in: PHASE_A.map((b) => b.code) } } }, select: { parent: { select: { code: true } } }, distinct: ['parentId'] });
    return new Set(rows.map((r) => r.parent!.code!));
  }

  /** Steps not finished yet, per block, for «Thủ tục đang mở». */
  private async openSteps(project: string) {
    const rows = await this.prisma.scheduleTask.findMany({ where: { projectCode: project, track: 'LEGAL', actualFinish: null, progress: { lt: 100 }, parent: { code: { in: PHASE_A.map((b) => b.code) } } }, select: { parent: { select: { code: true } } } });
    const n = new Map<string, number>();
    for (const r of rows) n.set(r.parent!.code!, (n.get(r.parent!.code!) ?? 0) + 1);
    return n;
  }
}

class LandUseFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) symbol?: string;
  @IsOptional() @IsNumberString() landArea?: string;
  @IsOptional() @IsNumberString() floorArea?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) floorNote?: string;
  @IsOptional() @IsString() lotCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) designCheck?: string;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
class CreateLandUse extends LandUseFields {
  @IsString() @Length(1, 20) projectCode!: string;
}

/** BD-07 / MD-19: the land-use table of the approved plan, entered once. */
@Controller('land-use')
export class LandUseController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    if (!project) return { items: [], canEdit: false };
    const rows = await this.prisma.landUse.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' } });
    return { canEdit: can(req.auth, 'pm.landuse'), items: rows.map((r) => ({ ...r, landArea: r.landArea.toString(), floorArea: r.floorArea?.toString() ?? null })) };
  }

  @Post()
  @Need('pm.landuse')
  async create(@Body(body(CreateLandUse)) dto: CreateLandUse) {
    if (!dto.name || !dto.symbol || !dto.landArea) throw new BadRequestException('Cần tên lô, ký hiệu và diện tích đất.');
    await this.lot(dto.projectCode, dto.lotCode);
    await this.prisma.landUse.create({ data: { ...dto, name: dto.name, symbol: dto.symbol, landArea: dto.landArea } }).catch((e) => friendlyWriteError(e, { unique: 'Ký hiệu lô này đã có.' }));
    return { ok: true };
  }

  @Patch(':id')
  @Need('pm.landuse')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LandUseFields)) dto: LandUseFields) {
    const cur = await this.prisma.landUse.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy lô đất.');
    await this.lot(cur.projectCode, dto.lotCode);
    await this.prisma.landUse.update({ where: { id }, data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Ký hiệu lô này đã có.' }));
    return { ok: true };
  }

  @Delete(':id')
  @Need('pm.landuse')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.landUse.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private async lot(project: string, code: string | null | undefined) {
    if (code && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code } } }))) throw new BadRequestException('Gói không có trong dự án.');
  }
}
