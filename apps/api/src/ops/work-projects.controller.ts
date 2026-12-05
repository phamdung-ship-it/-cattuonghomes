import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';

class WorkProjectDto {
  @Transform(trim) @IsString() @Length(3, 200) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) department?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** L54 «Dự án công việc»: declared by whoever runs the work, picked in «Giao việc» next to the construction projects. */
@Controller('work-projects')
@UseGuards(AccessTokenGuard)
export class WorkProjectsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query('all') all: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.workProject.findMany({ where: all ? {} : { active: true }, orderBy: [{ active: 'desc' }, { code: 'desc' }] });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const used = new Map((await this.prisma.workItem.groupBy({ by: ['projectCode'], where: { projectCode: { in: rows.map((r) => r.code) } }, _count: true })).map((g) => [g.projectCode, g._count]));
    return rows.map((r) => ({ ...r, createdBy: people.get(r.createdById) ?? '—', items: used.get(r.code) ?? 0, canEdit: r.createdById === req.auth.sub || req.auth.admin }));
  }

  @Post()
  async create(@Body(body(WorkProjectDto)) dto: WorkProjectDto, @Req() req: AuthedRequest) {
    if (await this.prisma.workProject.findFirst({ where: { name: { equals: dto.name, mode: 'insensitive' }, active: true } })) throw new BadRequestException('Đã có dự án công việc cùng tên.');
    // shortcut: two people declaring in the same second can collide on the code; the second gets a 500 and retries.
    const code = `DACV-${String((await this.prisma.workProject.count()) + 1).padStart(3, '0')}`;
    return this.prisma.workProject.create({ data: { code, name: dto.name, department: dto.department ?? '', description: dto.description ?? '', createdById: req.auth.sub } });
  }

  @Patch(':code')
  async update(@Param('code') code: string, @Body(body(WorkProjectDto)) dto: WorkProjectDto, @Req() req: AuthedRequest) {
    const p = await this.prisma.workProject.findUnique({ where: { code } });
    if (!p) throw new NotFoundException('Không có dự án công việc này.');
    if (p.createdById !== req.auth.sub && !req.auth.admin) throw new ForbiddenException('Chỉ người khai báo dự án được sửa.');
    return this.prisma.workProject.update({ where: { code }, data: { name: dto.name, department: dto.department ?? p.department, description: dto.description ?? p.description, active: dto.active ?? p.active } });
  }
}
