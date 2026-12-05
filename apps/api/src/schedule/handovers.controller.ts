import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { friendlyWriteError } from '../common/list';
import { AS_BUILT_FOLDER } from '../contracts/settlements.controller';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import type { InfraHandover } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from './schedule.service';

export const HANDOVER_RULE = 'INFRA_HANDOVER';
export const HANDOVER_OWNER = 'infra-handover';
/** The lot sub-folders whose papers go to the authority: as-built drawings and the quality records. */
const HANDOVER_FOLDERS = [AS_BUILT_FOLDER, 'Quản lý chất lượng'];

class HandoverFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) title?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @IsString({ each: true }) lotCodes?: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) recipient?: string;
}

class CreateHandover extends HandoverFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 300) declare title: string;
  @IsArray() @ArrayMinSize(1) @IsString({ each: true }) declare lotCodes: string[];
  @Transform(trim) @IsString() @Length(1, 300) declare recipient: string;
}

class HandedDto {
  @IsDateString({ strict: true }) handedOn!: string;
}

export interface Paper { lotCode: string; folder: string; name: string; documentId: string }
const view = (h: InfraHandover) => ({ ...h, handedOn: day(h.handedOn) });

/** PL-07: roads, power and water handed to the local authority, with the papers drawn from the lots' as-built records. */
@Controller('infra-handovers')
export class HandoversController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(HANDOVER_RULE, async (r) => {
      const moved = await this.prisma.infraHandover.updateMany({ where: { id: (r.payload as { handoverId: string }).handoverId, status: 'PENDING' }, data: { status: 'APPROVED' } });
      if (!moved.count) throw new ConflictException('Hồ sơ bàn giao không còn chờ duyệt.');
    });
  }

  @Get()
  @Need('pm.legal', 'pm.dossier.view', 'pm.legal.view')
  async list(@Query('project') project: string) {
    const rows = await this.prisma.infraHandover.findMany({ where: { projectCode: project ?? '' }, orderBy: { number: 'desc' } });
    return Promise.all(rows.map(async (h) => view(await this.catchUp(h))));
  }

  /** What would go into the file today, lot by lot; a draft shows these, a submitted one its frozen list. */
  @Get('papers')
  @Need('pm.legal', 'pm.dossier.view', 'pm.legal.view')
  async papersOf(@Query('project') project: string, @Query('lots') lots: string) {
    return this.papers(project ?? '', (lots ?? '').split(',').filter(Boolean));
  }

  @Post()
  @Need('pm.legal')
  async create(@Body(body(CreateHandover)) dto: CreateHandover, @Req() req: AuthedRequest) {
    await this.checkLots(dto.projectCode, dto.lotCodes);
    const last = await this.prisma.infraHandover.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    return view(await this.prisma.infraHandover.create({
      data: { projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, title: dto.title, lotCodes: dto.lotCodes, recipient: dto.recipient, createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có hồ sơ khác cùng số; lưu lại.', inUse: 'Không tìm thấy dự án.' })));
  }

  @Patch(':id')
  @Need('pm.legal')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandoverFields)) dto: HandoverFields) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ sửa được hồ sơ nháp hoặc bị trả lại.');
    if (dto.lotCodes) await this.checkLots(cur.projectCode, dto.lotCodes);
    return view(await this.prisma.infraHandover.update({ where: { id }, data: dto }));
  }

  @Delete(':id')
  @Need('pm.legal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ xoá được hồ sơ nháp hoặc bị trả lại.');
    await this.prisma.infraHandover.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.legal')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Hồ sơ này đã trình duyệt.');
    const papers = await this.papers(cur.projectCode, cur.lotCodes);
    const bare = cur.lotCodes.filter((l) => !papers.some((p) => p.lotCode === l && p.folder === AS_BUILT_FOLDER));
    if (bare.length) throw new ConflictException(`Gói ${bare.join(', ')} chưa có bản vẽ hoàn công trong kho tài liệu.`);
    const request = await this.approvals.submit({
      ruleCode: HANDOVER_RULE, docRef: `BGHT-${cur.projectCode}-${cur.number}`, title: `Bàn giao hạ tầng: ${cur.title} · ${cur.recipient}`, amount: 0,
      link: `/ban-giao-ha-tang?project=${cur.projectCode}&id=${id}`, projectCode: cur.projectCode, createdById: req.auth.sub, payload: { handoverId: id },
    });
    return view(await this.prisma.infraHandover.update({ where: { id }, data: { status: 'PENDING', requestId: request.id, papers: papers as never } }));
  }

  @Post(':id/withdraw')
  @Need('pm.legal')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'PENDING' || !cur.requestId) throw new ConflictException('Hồ sơ này không ở bước chờ duyệt.');
    await this.approvals.cancel(cur.requestId, req.auth.sub);
    return view(await this.prisma.infraHandover.update({ where: { id }, data: { status: 'DRAFT', requestId: null, papers: [] } }));
  }

  /** Handed over once the minutes signed with the authority are attached. */
  @Post(':id/handed')
  @Need('pm.legal')
  async handed(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandedDto)) dto: HandedDto) {
    const cur = await this.find(id);
    if (cur.status !== 'APPROVED') throw new ConflictException('Hồ sơ cần được duyệt trước khi ghi đã bàn giao.');
    if (!(await this.prisma.storedFile.count({ where: { ownerType: HANDOVER_OWNER, ownerId: id, deletedAt: null } }))) throw new BadRequestException('Tải biên bản bàn giao đã ký lên trước.');
    return view(await this.prisma.infraHandover.update({ where: { id }, data: { handedOn: new Date(dto.handedOn) } }));
  }

  private async papers(project: string, lots: string[]): Promise<Paper[]> {
    if (!lots.length) return [];
    const folders = await this.prisma.dossierFolder.findMany({
      where: { projectCode: project, name: { in: HANDOVER_FOLDERS }, parent: { OR: lots.flatMap((l) => [{ name: l }, { name: { startsWith: `${l} ` } }]) } },
      select: { id: true, name: true, parent: { select: { name: true } } },
    });
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: DOSSIER_OWNER, ownerId: { in: folders.map((f) => f.id) }, latest: true, deletedAt: null }, orderBy: { name: 'asc' }, select: { ownerId: true, name: true, documentId: true } });
    const byId = new Map(folders.map((f) => [f.id, f]));
    return files.map((f) => {
      const folder = byId.get(f.ownerId)!;
      return { lotCode: lots.find((l) => folder.parent!.name === l || folder.parent!.name.startsWith(`${l} `))!, folder: folder.name, name: f.name, documentId: f.documentId };
    });
  }

  private async checkLots(project: string, lots: string[]) {
    const found = await this.prisma.lot.count({ where: { projectCode: project, code: { in: lots } } });
    if (found !== new Set(lots).size) throw new BadRequestException('Có gói không thuộc dự án.');
  }

  private async catchUp(h: InfraHandover): Promise<InfraHandover> {
    if (h.status !== 'PENDING' || !h.requestId) return h;
    const moved = (await lapsed(this.prisma, [h.requestId])).get(h.requestId);
    return moved ? this.prisma.infraHandover.update({ where: { id: h.id }, data: { status: moved, ...(moved === 'DRAFT' && { requestId: null, papers: [] }) } }) : h;
  }

  private async find(id: string) {
    const h = await this.prisma.infraHandover.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không tìm thấy hồ sơ bàn giao.');
    return this.catchUp(h);
  }
}
