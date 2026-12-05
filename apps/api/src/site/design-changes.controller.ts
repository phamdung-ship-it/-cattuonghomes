import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { friendlyWriteError } from '../common/list';
import type { DesignChange } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';

export const CHANGE_RULE = 'DESIGN_CHANGE';
export const BEYOND_RULE = 'DESIGN_CHANGE_BEYOND';
const SIGNED_MONEY = /^-?\d{1,16}$/;

class ChangeFields {
  @IsOptional() @IsString() @Length(0, 20) lotCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) title?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) reason?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) drawingIds?: string[];
  @IsOptional() @Matches(SIGNED_MONEY) costImpact?: string;
  @IsOptional() @IsInt() @Min(-3650) @Max(3650) scheduleDays?: number;
  @IsOptional() @IsBoolean() beyondAppraised?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) beyondNote?: string;
}

class CreateChange extends ChangeFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(trim) @IsString() @Length(1, 300) declare title: string;
}

const view = (c: DesignChange) => ({ ...c, costImpact: c.costImpact.toFixed(0) });
const link = (c: Pick<DesignChange, 'id' | 'projectCode'>) => `/thay-doi-thiet-ke?project=${c.projectCode}&change=${c.id}`;

/** TK-04: design changes with their cost and schedule impact, decided through the approval matrix. */
@Controller('design-changes')
export class DesignChangesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    const approved = async (r: { payload: unknown }) => {
      const id = (r.payload as { changeId: string }).changeId;
      const cur = await this.prisma.designChange.findUnique({ where: { id } });
      if (cur?.status !== 'PENDING') throw new ConflictException('Thay đổi thiết kế này không còn chờ duyệt.');
      const saved = await this.prisma.designChange.update({ where: { id }, data: { status: 'APPROVED' } });
      // A change that moves money needs a contract appendix next (HD-06).
      if (!saved.costImpact.isZero()) {
        await this.notifications.notify(await this.notifications.holdersWith('pm.contracts'), { title: `Thay đổi thiết kế số ${saved.number} đã duyệt: lập phụ lục hợp đồng`, body: saved.title, link: link(saved) });
      }
    };
    approvals.onApproved(CHANGE_RULE, approved);
    approvals.onApproved(BEYOND_RULE, approved);
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const rows = await this.catchUp(await this.prisma.designChange.findMany({ where: { projectCode: project ?? '' }, orderBy: { number: 'desc' } }));
    const [drawings, appendices, people] = await Promise.all([
      this.prisma.drawing.findMany({ where: { id: { in: rows.flatMap((r) => r.drawingIds) } }, select: { id: true, code: true, revision: true } }),
      this.prisma.contractAppendix.findMany({ where: { designChangeId: { in: rows.map((r) => r.id) } }, select: { id: true, designChangeId: true, number: true, status: true, contractId: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } }),
    ]);
    const byId = new Map(drawings.map((d) => [d.id, d]));
    const names = new Map(people.map((u) => [u.id, u.fullName]));
    return rows.map((r) => ({
      ...view(r),
      drawings: r.drawingIds.map((id) => byId.get(id)).filter((d) => !!d),
      appendix: appendices.find((a) => a.designChangeId === r.id) ?? null,
      createdBy: names.get(r.createdById) ?? '',
    }));
  }

  @Post()
  @Need('pm.design')
  async create(@Body(body(CreateChange)) dto: CreateChange, @Req() req: AuthedRequest) {
    await this.check(dto.projectCode, dto);
    const last = await this.prisma.designChange.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const created = await this.prisma.designChange.create({
      data: { ...dto, lotCode: dto.lotCode || null, number: (last._max.number ?? 0) + 1, createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có thay đổi khác cùng số; lưu lại.', inUse: 'Không tìm thấy dự án.' }));
    return view(created);
  }

  /** Its maker fixes a draft, or one sent back, before sending it again. */
  @Patch(':id')
  @Need('pm.design')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ChangeFields)) dto: ChangeFields, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ sửa được thay đổi nháp hoặc bị trả lại; đang chờ duyệt thì rút về trước.');
    await this.check(cur.projectCode, dto);
    return view(await this.prisma.designChange.update({ where: { id }, data: { ...dto, ...(dto.lotCode !== undefined && { lotCode: dto.lotCode || null }) } }));
  }

  @Delete(':id')
  @Need('pm.design')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ xoá được thay đổi nháp hoặc bị trả lại.');
    await this.prisma.designChange.delete({ where: { id } });
    return { ok: true };
  }

  /** Beyond the appraised design it goes to HOME-BOD-01 whatever the amount; otherwise the amount picks the tier. */
  @Post(':id/submit')
  @Need('pm.design')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Thay đổi này đã trình duyệt.');
    if (cur.beyondAppraised && !cur.beyondNote.trim()) throw new BadRequestException('Ghi rõ phần vượt nội dung đã thẩm định trước khi trình.');
    const request = await this.approvals.submit({
      ruleCode: cur.beyondAppraised ? BEYOND_RULE : CHANGE_RULE,
      docRef: `TDTK-${cur.projectCode}-${cur.number}`,
      title: `Thay đổi thiết kế số ${cur.number} · ${cur.title}`,
      amount: Math.abs(Number(cur.costImpact)),
      link: link(cur),
      projectCode: cur.projectCode,
      createdById: req.auth.sub,
      payload: { changeId: id },
    });
    return view(await this.prisma.designChange.update({ where: { id }, data: { status: 'PENDING', requestId: request.id } }));
  }

  @Post(':id/withdraw')
  @Need('pm.design')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'PENDING' || !cur.requestId) throw new ConflictException('Thay đổi này không ở bước chờ duyệt.');
    await this.approvals.cancel(cur.requestId, req.auth.sub);
    return view(await this.prisma.designChange.update({ where: { id }, data: { status: 'DRAFT', requestId: null } }));
  }

  private async catchUp(rows: DesignChange[]): Promise<DesignChange[]> {
    const moved = await lapsed(this.prisma, rows.filter((r) => r.status === 'PENDING').map((r) => r.requestId));
    return Promise.all(rows.map((r) => {
      const status = r.requestId && r.status === 'PENDING' ? moved.get(r.requestId) : undefined;
      return status ? this.prisma.designChange.update({ where: { id: r.id }, data: { status, ...(status === 'DRAFT' && { requestId: null }) } }) : r;
    }));
  }

  private async mine(id: string, req: AuthedRequest) {
    const found = await this.prisma.designChange.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không tìm thấy thay đổi thiết kế.');
    if (found.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập xử lý được thay đổi này.');
    return (await this.catchUp([found]))[0]!;
  }

  private async check(project: string, dto: ChangeFields) {
    if (dto.lotCode && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    if (dto.drawingIds?.length && (await this.prisma.drawing.count({ where: { id: { in: dto.drawingIds }, projectCode: project } })) !== new Set(dto.drawingIds).size) throw new BadRequestException('Có bản vẽ không thuộc dự án.');
  }
}
