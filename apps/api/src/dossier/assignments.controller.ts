import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { leavesOf, ownerOf } from './assignments';
import { DOSSIER_OWNER, ensureTree } from './dossier.controller';

class AssignmentFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) scope?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) codes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) names?: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) assignee?: string;
  @IsOptional() @IsUUID() userId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) helpers?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
}

class CreateAssignment extends AssignmentFields {
  @Transform(trim) @IsString() @Length(1, 300) declare scope: string;
  @Transform(trim) @IsString() @Length(1, 200) declare assignee: string;
  @IsDateString({ strict: true }) declare dueOn: string;
}

const clean = (v: string[] | undefined) => (v ? [...new Set(v.map((x) => x.trim()).filter(Boolean))] : undefined);

/** Phương án 3 Phần 5 and step 4: who files which part by when, and the folders still empty («hồ sơ còn thiếu»). */
@Controller('dossier/:project/assignments')
export class DossierAssignmentsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('pm.dossier.view', 'pm.dossier')
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const [rows, leaves] = await Promise.all([
      this.prisma.dossierAssignment.findMany({ where: { projectCode: project }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.leaves(project),
    ]);
    const owner = leaves.map((l) => ownerOf(l, rows));
    const items = rows.map((a, i) => {
      const mine = leaves.filter((_, k) => owner[k] === i);
      const filled = mine.filter((l) => l.files > 0).length;
      return {
        ...a, dueOn: day(a.dueOn)!, folders: mine.length, filled, files: mine.reduce((n, l) => n + l.files, 0),
        state: a.doneAt ? 'done' : day(a.dueOn)! < today ? 'late' : 'open',
        canDone: !a.doneAt && (can(req.auth, 'pm.dossier.assign') || a.userId === req.auth.sub),
      };
    });
    const missing = leaves.map((l, k) => ({ ...l, owner: owner[k]! >= 0 ? rows[owner[k]!]!.assignee : null, dueOn: owner[k]! >= 0 ? day(rows[owner[k]!]!.dueOn) : null })).filter((l) => !l.files);
    return { today, canEdit: can(req.auth, 'pm.dossier.assign'), items, missing, unassigned: owner.filter((o) => o < 0).length };
  }

  @Post()
  @Need('pm.dossier.assign')
  async create(@Param('project') project: string, @Body(body(CreateAssignment)) dto: CreateAssignment) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const data = this.data(dto);
    if (!data.codes?.length && !data.names?.length) throw new BadRequestException('Chọn ít nhất một thư mục.');
    const last = await this.prisma.dossierAssignment.aggregate({ where: { projectCode: project }, _max: { sortOrder: true } });
    const made = await this.prisma.dossierAssignment.create({ data: { ...data, projectCode: project, scope: dto.scope, assignee: dto.assignee, dueOn: new Date(dto.dueOn), sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    await this.tell(made, 'Bạn được giao nộp hồ sơ');
    return made;
  }

  @Patch(':id')
  @Need('pm.dossier.assign')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(AssignmentFields)) dto: AssignmentFields) {
    const cur = await this.find(project, id);
    const saved = await this.prisma.dossierAssignment.update({ where: { id }, data: this.data(dto) });
    if (saved.userId && (saved.userId !== cur.userId || +saved.dueOn !== +cur.dueOn)) await this.tell(saved, saved.userId === cur.userId ? 'Hạn nộp hồ sơ đã đổi' : 'Bạn được giao nộp hồ sơ');
    return saved;
  }

  @Delete(':id')
  @Need('pm.dossier.assign')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.find(project, id);
    await this.prisma.dossierAssignment.delete({ where: { id } });
    return { ok: true };
  }

  /** The person named marks it done, or PMO-01 does; empty folders stay listed as missing either way. */
  @Post(':id/done')
  @Need('pm.dossier', 'pm.dossier.view')
  async done(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(project, id);
    if (cur.doneAt) throw new ConflictException('Việc này đã xong.');
    if (!can(req.auth, 'pm.dossier.assign') && cur.userId !== req.auth.sub) throw new ForbiddenException('Chỉ người được giao hoặc Trưởng phòng QLDA đánh dấu xong.');
    const saved = await this.prisma.dossierAssignment.update({ where: { id }, data: { doneAt: new Date(), doneById: req.auth.sub } });
    await this.notifications.notify((await this.notifications.holdersOf('HOME-PMO-01')).filter((u) => u !== req.auth.sub), { title: `Đã nộp xong hồ sơ: ${saved.scope}`, body: `${saved.assignee} · dự án ${project}`, link: `/phan-cong?tab=nop-ho-so&project=${project}` });
    return saved;
  }

  private async tell(a: { userId: string | null; projectCode: string; scope: string; dueOn: Date }, what: string) {
    if (a.userId) await this.notifications.notify([a.userId], { title: `${what}: ${a.scope}`, body: `Dự án ${a.projectCode} · hạn ${day(a.dueOn)!.split('-').reverse().join('/')}`, link: `/phan-cong?tab=nop-ho-so&project=${a.projectCode}` });
  }

  private data(dto: AssignmentFields) {
    const { dueOn, userId, codes, names, ...rest } = dto;
    return { ...rest, codes: clean(codes), names: clean(names), ...(dueOn && { dueOn: new Date(dueOn) }), ...(userId !== undefined && { userId: userId || null }) };
  }

  private async find(project: string, id: string) {
    const cur = await this.prisma.dossierAssignment.findFirst({ where: { id, projectCode: project } });
    if (!cur) throw new NotFoundException('Không tìm thấy việc phân công.');
    return cur;
  }

  private async leaves(project: string) {
    await ensureTree(this.prisma, project);
    const folders = await this.prisma.dossierFolder.findMany({ where: { projectCode: project }, select: { id: true, parentId: true, code: true, name: true, adds: true }, orderBy: { sortOrder: 'asc' } });
    const files = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: DOSSIER_OWNER, latest: true, ownerId: { in: folders.map((f) => f.id) }, deletedAt: null }, _count: true });
    return leavesOf(folders, new Map(files.map((f) => [f.ownerId, f._count])));
  }
}
