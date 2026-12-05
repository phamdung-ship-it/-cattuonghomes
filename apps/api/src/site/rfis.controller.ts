import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, searchText, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { Rfi } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day, ScheduleService } from '../schedule/schedule.service';

/** TK-03: the consultant answers within five working days of the project's calendar. */
export const RFI_DAYS = 5;
/** Who answers and closes: the design and technical seat. */
export const RFI_SEAT = 'HOME-PMO-03';

class RfiFields {
  @IsOptional() @IsString() @Length(0, 20) lotCode?: string | null;
  @IsOptional() @IsUUID() drawingId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(1, 4000) question?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) askedBy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) answerer?: string;
}

class CreateRfi extends RfiFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @Transform(lines) @IsString() @Length(1, 4000) declare question: string;
  @Transform(trim) @IsString() @Length(1, 200) declare answerer: string;
}

class NoteDto {
  @Transform(lines) @IsString() @Length(1, 4000) note!: string;
}

// Syllables too common in Vietnamese questions to say two of them are alike.
const STOP = new Set(['cua', 'cho', 'va', 'la', 'co', 'khong', 'the', 'nao', 'theo', 'tai', 'trong', 'duoc', 'can', 'lam', 'ro', 'hay', 'voi', 'nay', 'do', 'de', 'o', 'mot', 'cac', 'nhung']);
const words = (s: string) => new Set(fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w)));

/** Closed requests whose question shares the most words with this one; two shared words at least. */
export function similar<T extends { question: string }>(question: string, pool: T[], n = 3): T[] {
  const mine = words(question);
  return pool
    .map((r) => ({ r, score: [...words(r.question)].filter((w) => mine.has(w)).length }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => x.r);
}

const link = (r: Pick<Rfi, 'id' | 'projectCode'>) => `/yeu-cau-lam-ro?project=${r.projectCode}&rfi=${r.id}`;

@Controller('rfis')
export class RfisController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const today = vnDay(new Date());
    const rows = await this.prisma.rfi.findMany({ where: { projectCode: project ?? '' }, include: { drawing: { select: { code: true, revision: true } } }, orderBy: { number: 'desc' } });
    const ids = [...new Set(rows.flatMap((r) => [r.createdById, r.answeredById, r.closedById].filter((x): x is string => !!x)))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return rows.map(({ search: _, ...r }) => ({
      ...r, dueOn: day(r.dueOn)!, overdue: r.status === 'OPEN' && day(r.dueOn)! < today,
      createdBy: people.get(r.createdById) ?? '', answeredBy: r.answeredById ? people.get(r.answeredById) ?? '' : null, closedBy: r.closedById ? people.get(r.closedById) ?? '' : null,
    }));
  }

  /** Answers already given to a question like this one, so the same thing is not asked of the consultant twice. */
  @Get(':id/similar')
  @UseGuards(AccessTokenGuard)
  async similarTo(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    // shortcut: scores the latest 500 closed requests in memory; move to full-text search if the register outgrows that.
    const pool = await this.prisma.rfi.findMany({ where: { status: 'CLOSED', id: { not: id } }, orderBy: { closedAt: 'desc' }, take: 500, select: { id: true, projectCode: true, number: true, question: true, answer: true } });
    return similar(cur.question, pool);
  }

  @Post()
  @Need('pm.site', 'pm.design')
  async create(@Body(body(CreateRfi)) dto: CreateRfi, @Req() req: AuthedRequest) {
    await this.check(dto.projectCode, dto);
    const cal = await this.schedule.calendar(dto.projectCode);
    const last = await this.prisma.rfi.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const askedBy = dto.askedBy || req.auth.name;
    const created = await this.prisma.rfi.create({
      data: {
        projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, lotCode: dto.lotCode || null, drawingId: dto.drawingId || null,
        question: dto.question, askedBy, answerer: dto.answerer, dueOn: new Date(cal.add(vnDay(new Date()), RFI_DAYS)),
        createdById: req.auth.sub, search: searchText(dto.question, askedBy, dto.answerer),
      },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có yêu cầu khác cùng số; gửi lại.', inUse: 'Không tìm thấy dự án.' }));
    await this.tell(created, (await this.notifications.holdersOf(RFI_SEAT)).filter((u) => u !== req.auth.sub), 'chờ trả lời');
    return created;
  }

  @Patch(':id')
  @UseGuards(AccessTokenGuard)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(RfiFields)) dto: RfiFields, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'OPEN') throw new ConflictException('Chỉ sửa được yêu cầu chưa trả lời.');
    await this.check(cur.projectCode, dto);
    const next = { ...cur, ...dto };
    return this.prisma.rfi.update({
      where: { id },
      data: { ...dto, ...(dto.lotCode !== undefined && { lotCode: dto.lotCode || null }), ...(dto.drawingId !== undefined && { drawingId: dto.drawingId || null }), search: searchText(next.question, next.askedBy, next.answerer) },
    });
  }

  @Delete(':id')
  @UseGuards(AccessTokenGuard)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status !== 'OPEN' || cur.answer) throw new ConflictException('Yêu cầu đã có trả lời không xoá được; đóng yêu cầu thay vì xoá.');
    await this.prisma.rfi.delete({ where: { id } });
    return { ok: true };
  }

  /** A second answer after a reopen is added below the first, so the exchange stays readable. */
  @Post(':id/answer')
  @Need('pm.design')
  async answer(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'OPEN') throw new ConflictException('Yêu cầu này đã được trả lời.');
    const saved = await this.prisma.rfi.update({ where: { id }, data: { status: 'ANSWERED', answer: cur.answer ? `${cur.answer}\n\n${dto.note}` : dto.note, answeredById: req.auth.sub, answeredAt: new Date() } });
    await this.tell(saved, [cur.createdById].filter((u) => u !== req.auth.sub), 'đã có trả lời');
    return saved;
  }

  @Post(':id/close')
  @Need('pm.design')
  async close(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'ANSWERED') throw new ConflictException('Chỉ đóng được yêu cầu đã có trả lời.');
    const saved = await this.prisma.rfi.update({ where: { id }, data: { status: 'CLOSED', closedById: req.auth.sub, closedAt: new Date() } });
    await this.tell(saved, [cur.createdById].filter((u) => u !== req.auth.sub), 'đã đóng');
    return saved;
  }

  /** The answer did not settle it, or it was closed by mistake: asked again, with a fresh five days. */
  @Post(':id/reopen')
  @UseGuards(AccessTokenGuard)
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const cur = await this.mine(id, req);
    if (cur.status === 'OPEN') throw new ConflictException('Yêu cầu đang mở.');
    const today = vnDay(new Date());
    const cal = await this.schedule.calendar(cur.projectCode);
    const saved = await this.prisma.rfi.update({
      where: { id },
      data: { status: 'OPEN', question: `${cur.question}\n\nHỏi thêm ${today.split('-').reverse().join('/')}: ${dto.note}`, dueOn: new Date(cal.add(today, RFI_DAYS)), closedById: null, closedAt: null },
    });
    await this.tell(saved, (await this.notifications.holdersOf(RFI_SEAT)).filter((u) => u !== req.auth.sub), `mở lại: ${dto.note}`);
    return saved;
  }

  private async tell(r: Rfi, users: string[], what: string) {
    await this.notifications.notify(users, { title: `Yêu cầu làm rõ số ${r.number} ${what}`, body: r.question.slice(0, 200), link: link(r) });
  }

  private async find(id: string) {
    const cur = await this.prisma.rfi.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy yêu cầu làm rõ.');
    return cur;
  }

  /** Its maker or the design seat may fix, withdraw or reopen a request. */
  private async mine(id: string, req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.createdById !== req.auth.sub && !can(req.auth, 'pm.design')) throw new ForbiddenException('Chỉ người lập hoặc bộ phận thiết kế sửa được yêu cầu này.');
    return cur;
  }

  private async check(project: string, dto: RfiFields) {
    if (dto.lotCode && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    if (dto.drawingId && !(await this.prisma.drawing.findFirst({ where: { id: dto.drawingId, projectCode: project } }))) throw new BadRequestException('Bản vẽ không thuộc dự án.');
  }
}
