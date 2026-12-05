import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, searchText, trim, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, ValidateIf, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Letter, LetterStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { nextSeq } from '../ops/office.controller';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

class ActionDto {
  @Transform(trim) @IsString() @Length(2, 1000) content!: string;
  @IsUUID() ownerId!: string;
  @IsDateString({ strict: true }) dueOn!: string;
}

class MeetingDto {
  @IsDateString({ strict: true }) heldOn!: string;
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) attendees?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 20_000) notes?: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ActionDto) actions!: ActionDto[];
}

class NoteDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class ActionEditDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
}

const WRITE = ['pm.site', 'pm.report.approve'] as const;
const vn = (d: string) => d.split('-').reverse().join('/');
const meetingLink = (project: string, id: string) => `/giao-ban?project=${project}&id=${id}`;

/** People who hold a seat today: whom a meeting action or a letter can be given to. */
async function staff(prisma: PrismaService, q: string) {
  const today = new Date(vnDay(new Date()));
  const holders = await prisma.positionHolder.findMany({
    where: { startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }], user: { status: 'ACTIVE', ...(q && { search: { contains: fold(q) } }) } },
    select: { user: { select: { id: true, fullName: true } }, position: { select: { title: true } } },
    take: 200,
  });
  const byUser = new Map<string, { value: string; label: string }>();
  for (const h of holders) {
    const cur = byUser.get(h.user.id);
    byUser.set(h.user.id, { value: h.user.id, label: cur ? `${cur.label}, ${h.position.title}` : `${h.user.fullName} · ${h.position.title}` });
  }
  return [...byUser.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi')).slice(0, 30);
}

/** NK-07: site coordination meetings; each conclusion is an action with an owner and a due date, carried to the next meeting until done. */
@Controller('meetings')
@UseGuards(AccessTokenGuard)
export class MeetingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('people')
  people(@Query('q') q: string | undefined) {
    return staff(this.prisma, (q ?? '').trim());
  }

  @Get('project/:project')
  async list(@Param('project') project: string, @Req() req: AuthedRequest) {
    const meetings = await this.prisma.meeting.findMany({ where: { kind: 'SITE', projectCode: project }, orderBy: { number: 'desc' }, include: { actions: { orderBy: { sortOrder: 'asc' } } } });
    const names = await this.names(meetings.flatMap((m) => [m.createdById, ...m.actions.flatMap((a) => (a.ownerId ? [a.ownerId] : []))]));
    const today = vnDay(new Date());
    const action = (a: (typeof meetings)[number]['actions'][number], m: (typeof meetings)[number]) => ({
      id: a.id, meetingId: m.id, meetingNumber: m.number, content: a.content, ownerId: a.ownerId, owner: names.get(a.ownerId ?? '') ?? '—', dueOn: day(a.dueOn)!,
      doneAt: a.doneAt, doneNote: a.doneNote, overdue: !a.doneAt && day(a.dueOn)! < today, mine: a.ownerId === req.auth.sub,
    });
    return {
      canWrite: can(req.auth, ...WRITE),
      meetings: meetings.map((m) => ({
        id: m.id, number: m.number, heldOn: day(m.heldOn)!, title: m.title, attendees: m.attendees, notes: m.notes, status: m.status, issuedAt: m.issuedAt,
        createdBy: names.get(m.createdById) ?? '—', mine: m.createdById === req.auth.sub, actions: m.actions.map((a) => action(a, m)),
      })),
      // «Đưa việc chưa xong vào chương trình kỳ sau»: what issued meetings left open.
      open: meetings.filter((m) => m.status === 'ISSUED').flatMap((m) => m.actions.filter((a) => !a.doneAt).map((a) => action(a, m))).sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
    };
  }

  @Post('project/:project')
  @Need(...WRITE)
  async create(@Param('project') project: string, @Body(body(MeetingDto)) dto: MeetingDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: project }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const last = await this.prisma.meeting.aggregate({ where: { kind: 'SITE', projectCode: project }, _max: { number: true } });
    return this.prisma.meeting.create({
      data: { projectCode: project, number: (last._max.number ?? 0) + 1, heldOn: new Date(dto.heldOn), title: dto.title, attendees: dto.attendees ?? '', notes: dto.notes ?? '', createdById: req.auth.sub, actions: { create: this.actions(dto) } },
    });
  }

  @Patch(':id')
  @Need(...WRITE)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(MeetingDto)) dto: MeetingDto) {
    await this.draft(id);
    await this.prisma.$transaction([
      this.prisma.meetingAction.deleteMany({ where: { meetingId: id } }),
      this.prisma.meeting.update({ where: { id }, data: { heldOn: new Date(dto.heldOn), title: dto.title, attendees: dto.attendees ?? '', notes: dto.notes ?? '', actions: { create: this.actions(dto) } } }),
    ]);
    return { ok: true };
  }

  @Delete(':id')
  @Need(...WRITE)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.draft(id);
    await this.prisma.meeting.delete({ where: { id } });
    return { ok: true };
  }

  /** Issuing tells every owner of an action what is theirs and by when. */
  @Post(':id/issue')
  @HttpCode(200)
  @Need(...WRITE)
  async issue(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.draft(id);
    const actions = await this.prisma.meetingAction.findMany({ where: { meetingId: id } });
    await this.prisma.meeting.update({ where: { id }, data: { status: 'ISSUED', issuedAt: new Date() } });
    for (const a of actions) {
      if (!a.ownerId) continue;
      await this.notifications.notify([a.ownerId], { title: `Việc từ giao ban số ${m.number}: ${a.content}`, body: `Hạn ${vn(day(a.dueOn)!)}`, link: meetingLink(m.projectCode!, id) });
    }
    return { ok: true };
  }

  /** Minutes issued with a mistake go back to draft, unless an action is already reported done. */
  @Post(':id/reopen')
  @HttpCode(200)
  @Need(...WRITE)
  async reopen(@Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.meeting.findUnique({ where: { id }, include: { actions: { select: { doneAt: true } } } });
    if (!m) throw new NotFoundException('Không tìm thấy biên bản.');
    if (m.status !== 'ISSUED') throw new ConflictException('Biên bản chưa phát hành.');
    if (m.actions.some((a) => a.doneAt)) throw new ConflictException('Đã có việc báo xong, không mở lại được; ghi bổ sung ở kỳ sau.');
    await this.prisma.meeting.update({ where: { id }, data: { status: 'DRAFT', issuedAt: null } });
    return { ok: true };
  }

  @Post('actions/:id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.action(id, req);
    if (a.doneAt) throw new ConflictException('Việc này đã xong.');
    await this.prisma.meetingAction.update({ where: { id }, data: { doneAt: new Date(), doneNote: dto.note ?? '' } });
    return { ok: true };
  }

  /**
   * Progress on one task between meetings: the person it went to writes where it stands; whoever keeps the minutes may
   * also move its date or hand it to someone else, who is told.
   */
  @Patch('actions/:id')
  async editAction(@Param('id', ParseUUIDPipe) id: string, @Body(body(ActionEditDto)) dto: ActionEditDto, @Req() req: AuthedRequest) {
    const a = await this.action(id, req);
    const keeper = a.meeting.kind === 'SITE' ? can(req.auth, ...WRITE) : can(req.auth, 'ops.meetings');
    if ((dto.ownerId || dto.dueOn) && !keeper) throw new ForbiddenException('Chỉ người lập biên bản đổi hạn hoặc người nhận.');
    await this.prisma.meetingAction.update({ where: { id }, data: { ...(dto.note !== undefined && { doneNote: dto.note }), ...(dto.ownerId && { ownerId: dto.ownerId }), ...(dto.dueOn && { dueOn: new Date(dto.dueOn) }) } });
    if (dto.ownerId && dto.ownerId !== a.ownerId) await this.notifications.notify([dto.ownerId], { title: `Được giao việc sau họp: ${a.content}`.slice(0, 200), body: dto.dueOn ? `Hạn ${vn(dto.dueOn)}` : '', link: '/viec-sau-hop' });
    return { ok: true };
  }

  @Post('actions/:id/undo')
  @HttpCode(200)
  async undo(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.action(id, req);
    if (!a.doneAt) throw new ConflictException('Việc này chưa xong.');
    await this.prisma.meetingAction.update({ where: { id }, data: { doneAt: null, doneNote: '' } });
    return { ok: true };
  }

  private actions(dto: MeetingDto) {
    return dto.actions.map((a, i) => ({ content: a.content, ownerId: a.ownerId, dueOn: new Date(a.dueOn), sortOrder: i }));
  }

  private async draft(id: string) {
    const m = await this.prisma.meeting.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Không tìm thấy biên bản.');
    if (m.status !== 'DRAFT') throw new ConflictException('Biên bản đã phát hành; mở lại để sửa.');
    return m;
  }

  /** Its owner reports an action done; so may whoever keeps the minutes. A Khối meeting's task is live once saved (OP-07), a site one once issued. */
  private async action(id: string, req: AuthedRequest) {
    const a = await this.prisma.meetingAction.findUnique({ where: { id }, include: { meeting: { select: { status: true, kind: true } } } });
    const site = a?.meeting.kind === 'SITE';
    if (!a || a.decision || (site && a.meeting.status !== 'ISSUED')) throw new NotFoundException('Không tìm thấy việc.');
    if (a.ownerId !== req.auth.sub && !(site ? can(req.auth, ...WRITE) : can(req.auth, 'ops.meetings'))) throw new ForbiddenException('Việc này không giao cho bạn.');
    return a;
  }

  private async names(ids: string[]) {
    return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}

class LetterDto {
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsIn(['IN', 'OUT']) direction!: 'IN' | 'OUT';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsDateString({ strict: true }) issuedOn!: string;
  @Transform(trim) @IsString() @Length(2, 300) counterpart!: string;
  @Transform(trim) @IsString() @Length(2, 500) subject!: string;
  @IsOptional() @IsString() @Length(1, 20) lotCode?: string | null;
  @IsOptional() @IsBoolean() needsReply?: boolean;
  @ValidateIf((d: LetterDto) => !!d.needsReply) @IsDateString({ strict: true }) replyDue?: string | null;
  @ValidateIf((d: LetterDto) => !!d.needsReply) @IsUUID() assigneeId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class ReplyDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsDateString({ strict: true }) issuedOn!: string;
  @Transform(trim) @IsString() @Length(2, 500) subject!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

const LETTERS = 'pm.dossier' as const;

/** PL-06: the register of letters in and out; a letter in that needs an answer is open, owned and due until a letter out answers it. */
@Controller('letters')
@UseGuards(AccessTokenGuard)
export class LettersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const me = req.auth.sub;
    const office = can(req.auth, 'ops.letters', 'ops.letters.assign');
    // OP-04: drafts not yet signed are the writer's, a confidential letter only its handlers'.
    const hidden = { AND: [{ status: { notIn: ['DRAFT', 'PENDING', 'SIGNED'] as LetterStatus[] } }, ...(office ? [] : [{ OR: [{ confidential: false }, { createdById: me }, { assigneeId: me }, { helperIds: { has: me } }] }])] };
    const rows = await this.prisma.letter.findMany({ where: { AND: [project ? { OR: [{ projectCode: project }, { projectCode: null }] } : {}, hidden] }, orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }], take: 1000 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.assigneeId, r.createdById]).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const today = vnDay(new Date());
    return {
      canWrite: can(req.auth, LETTERS),
      letters: rows.map((r) => ({
        ...this.view(r), assignee: r.assigneeId ? names.get(r.assigneeId) ?? '—' : null, createdBy: names.get(r.createdById) ?? '—', mine: r.createdById === req.auth.sub || r.assigneeId === req.auth.sub,
        overdue: (r.status === 'NEW' || r.status === 'OPEN') && !!r.replyDue && day(r.replyDue)! < today,
        replyTo: r.replyToId ? (byId.get(r.replyToId)?.number || byId.get(r.replyToId)?.subject) ?? null : null,
        answeredBy: rows.filter((x) => x.replyToId === r.id).map((x) => x.number || x.subject),
      })),
    };
  }

  @Post()
  @Need(LETTERS)
  async create(@Body(body(LetterDto)) dto: LetterDto, @Req() req: AuthedRequest) {
    const reply = dto.direction === 'IN' && !!dto.needsReply;
    const year = Number(dto.issuedOn.slice(0, 4));
    const r = await this.prisma.$transaction(async (tx) => tx.letter.create({
      data: { ...this.data(dto), direction: dto.direction, status: reply ? 'OPEN' : 'CLOSED', createdById: req.auth.sub, ...(dto.direction === 'IN' && { year, seq: await nextSeq(tx, 'IN', year), receivedOn: new Date(vnDay(new Date())) }) },
    }));
    if (reply) await this.tellAssignee(r);
    return this.view(r);
  }

  @Patch(':id')
  @Need(LETTERS)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LetterDto)) dto: LetterDto) {
    const cur = await this.office(id);
    if (cur.direction !== dto.direction) throw new BadRequestException('Không đổi được chiều văn bản; xoá rồi vào sổ lại.');
    const reply = dto.direction === 'IN' && !!dto.needsReply;
    const status = cur.status === 'ANSWERED' ? 'ANSWERED' : reply ? (cur.status === 'CLOSED' && cur.replyDue ? 'CLOSED' : 'OPEN') : 'CLOSED';
    const r = await this.prisma.letter.update({ where: { id }, data: { ...this.data(dto), status } });
    if (r.status === 'OPEN' && r.assigneeId && r.assigneeId !== cur.assigneeId) await this.tellAssignee(r);
    return this.view(r);
  }

  @Delete(':id')
  @Need(LETTERS)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.office(id);
    if (await this.prisma.letter.count({ where: { replyToId: id } })) throw new ConflictException('Văn bản đã có văn bản trả lời; xoá văn bản trả lời trước.');
    await this.prisma.$transaction([
      this.prisma.letter.delete({ where: { id } }),
      // Deleting an answer puts the letter it answered back to open.
      ...(cur.replyToId ? [this.prisma.letter.updateMany({ where: { id: cur.replyToId, status: 'ANSWERED' }, data: { status: 'OPEN' } })] : []),
      this.prisma.storedFile.updateMany({ where: { ownerType: 'letter', ownerId: id, deletedAt: null }, data: { deletedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  /** The letter out that answers it: registered and linked in one step, and the letter in is answered. */
  @Post(':id/reply')
  @Need(LETTERS)
  async reply(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReplyDto)) dto: ReplyDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN') throw new BadRequestException('Chỉ trả lời văn bản đến.');
    const [out] = await this.prisma.$transaction([
      this.prisma.letter.create({ data: { projectCode: cur.projectCode, lotCode: cur.lotCode, direction: 'OUT', number: dto.number ?? '', issuedOn: new Date(dto.issuedOn), counterpart: cur.counterpart, subject: dto.subject, note: dto.note ?? '', replyToId: id, status: 'CLOSED', createdById: req.auth.sub, search: searchText(dto.number, cur.counterpart, dto.subject) } }),
      this.prisma.letter.update({ where: { id }, data: { status: 'ANSWERED' } }),
    ]);
    return this.view(out);
  }

  @Post(':id/close')
  @HttpCode(200)
  @Need(LETTERS)
  async close(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    const cur = await this.find(id);
    if (cur.status !== 'OPEN') throw new ConflictException('Văn bản không còn chờ trả lời.');
    await this.prisma.letter.update({ where: { id }, data: { status: 'CLOSED', note: [cur.note, dto.note && `Đóng: ${dto.note}`].filter(Boolean).join(' · ') } });
    return { ok: true };
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @Need(LETTERS)
  async reopen(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.direction !== 'IN' || cur.status === 'OPEN' || !cur.replyDue) throw new ConflictException('Văn bản này không có việc trả lời để mở lại.');
    await this.prisma.letter.update({ where: { id }, data: { status: 'OPEN' } });
    return { ok: true };
  }

  private data(dto: LetterDto) {
    const reply = dto.direction === 'IN' && !!dto.needsReply;
    return {
      projectCode: dto.projectCode || null, number: dto.number ?? '', issuedOn: new Date(dto.issuedOn), counterpart: dto.counterpart, subject: dto.subject, lotCode: dto.lotCode || null,
      replyDue: reply ? new Date(dto.replyDue!) : null, assigneeId: reply ? dto.assigneeId! : null, note: dto.note ?? '', search: searchText(dto.number, dto.counterpart, dto.subject),
    };
  }

  private view(r: Letter) {
    return { id: r.id, projectCode: r.projectCode, direction: r.direction, number: r.number, issuedOn: day(r.issuedOn)!, counterpart: r.counterpart, subject: r.subject, lotCode: r.lotCode, replyDue: day(r.replyDue), assigneeId: r.assigneeId, replyToId: r.replyToId, status: r.status, note: r.note, createdAt: r.createdAt };
  }

  private async find(id: string) {
    const r = await this.prisma.letter.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy văn bản.');
    return r;
  }

  /** OP-04: a letter waiting for its handler or its signature is run from the records office. */
  private async office(id: string) {
    const cur = await this.find(id);
    if (['NEW', 'DRAFT', 'PENDING', 'SIGNED'].includes(cur.status)) throw new ConflictException('Văn bản đang xử lý ở Văn thư; sửa ở màn Văn thư.');
    return cur;
  }

  private async tellAssignee(r: Letter) {
    if (!r.assigneeId) return;
    await this.notifications.notify([r.assigneeId], { title: `Trả lời văn bản đến ${r.number || ''} của ${r.counterpart}`.replace('  ', ' '), body: `${r.subject} · hạn ${vn(day(r.replyDue)!)}`, link: `/cong-van${r.projectCode ? `?project=${r.projectCode}` : ''}` });
  }
}
