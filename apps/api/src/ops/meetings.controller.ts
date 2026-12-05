import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, trim, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { MeetingCadence, MeetingKind } from '../generated/prisma/client';
import { partsOf, type Part } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { weekOf } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

const KINDS = ['EXECUTIVE', 'PROJECT', 'BSC', 'OTHER'] as const;
const CADENCES = ['WEEKLY', 'MONTHLY', 'QUARTERLY'] as const;
const WRITE = 'ops.meetings' as const;
/** QC-02 Điều 3: the head confirms the minutes within two hours of the meeting. */
export const CONFIRM_HOURS = 2;

class ActionDto {
  @IsOptional() @IsUUID() id?: string;
  @Transform(trim) @IsString() @Length(2, 1000) content!: string;
  @IsOptional() @IsBoolean() decision?: boolean;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsString() @Length(1, 20) unit?: string | null;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
}

class MeetingDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsOptional() @IsUUID() seriesId?: string | null;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsDateString({ strict: true }) heldOn!: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startsAt?: string;
  @IsOptional() @IsInt() @Min(0) @Max(600) durationMin?: number;
  @IsOptional() @IsUUID() chairId?: string | null;
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) attendees?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) agenda?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 20_000) notes?: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ActionDto) actions!: ActionDto[];
}

class AiMinutesDto {
  @IsOptional() @IsString() @Length(0, 20_000) text?: string;
  @IsOptional() @IsString() @Length(0, 300) title?: string;
  @IsOptional() @IsString() @Length(0, 5000) agenda?: string;
  @IsOptional() @IsDateString({ strict: true }) heldOn?: string;
}

class SeriesDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @Transform(trim) @IsString() @Length(2, 200) title!: string;
  @IsIn(CADENCES) cadence!: MeetingCadence;
  @IsInt() @Min(1) @Max(7) weekday!: number;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startsAt!: string;
  @IsInt() @Min(5) @Max(600) durationMin!: number;
  @IsOptional() @IsString() @Length(1, 40) chairSeat?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) attendees?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) agenda?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const vn = (d: string) => d.split('-').reverse().join('/');
export const meetingLink = (id: string) => `/lich-hop/bien-ban?id=${id}`;
export const execLink = (week: string) => `/bao-cao-dieu-hanh?week=${week}`;

/** The dates a series falls on inside one month: every such weekday, or the first one of the month (of the quarter's first month). */
export function datesOf(s: { cadence: MeetingCadence; weekday: number }, month: string): string[] {
  const m = Number(month.slice(5, 7));
  if (s.cadence === 'QUARTERLY' && (m - 1) % 3) return [];
  const out: string[] = [];
  for (let d = new Date(`${month}-01T00:00:00Z`); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) {
    if ((d.getUTCDay() || 7) === s.weekday) out.push(iso(d));
  }
  return s.cadence === 'WEEKLY' ? out : out.slice(0, 1);
}

/** When the minutes of a meeting are due: two hours after it ends, Vietnam time. */
export function confirmBy(m: { heldOn: Date; startsAt: string; durationMin: number; createdAt: Date }): Date {
  if (!m.startsAt) return new Date(m.createdAt.getTime() + CONFIRM_HOURS * 3_600_000);
  const start = new Date(`${day(m.heldOn)}T${m.startsAt}:00+07:00`);
  return new Date(start.getTime() + (m.durationMin + CONFIRM_HOURS * 60) * 60_000);
}

/** OP-07: the Khối's meeting calendar of QC-02, minutes whose conclusions are tasks from the moment they are saved, the follow-up list and the decision register. */
@Controller('ops-meetings')
@UseGuards(AccessTokenGuard)
export class OpsMeetingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get()
  async calendar(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    const from = new Date(`${m}-01`);
    const until = new Date(from);
    until.setUTCMonth(until.getUTCMonth() + 1);
    const [series, meetings, seats] = await Promise.all([
      this.prisma.meetingSeries.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.meeting.findMany({ where: { kind: { not: 'SITE' }, heldOn: { gte: from, lt: until } }, orderBy: [{ heldOn: 'asc' }, { startsAt: 'asc' }], include: { actions: { select: { decision: true, doneAt: true } } } }),
      this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const held = new Set(meetings.filter((x) => x.seriesId).map((x) => `${x.seriesId}:${day(x.heldOn)}`));
    return {
      month: m,
      canWrite: can(req.auth, WRITE),
      seats: seats.map((s) => ({ value: s.code, label: s.title })),
      series: series.map((s) => ({ ...s, chair: seats.find((p) => p.code === s.chairSeat)?.title ?? null })),
      // A standing date with no minutes yet is offered for the secretary to write them.
      planned: series.filter((s) => s.active).flatMap((s) => datesOf(s, m).filter((d) => !held.has(`${s.id}:${d}`)).map((d) => ({ seriesId: s.id, date: d, kind: s.kind, title: s.title, startsAt: s.startsAt, durationMin: s.durationMin }))),
      meetings: meetings.map((x) => ({
        id: x.id, kind: x.kind, number: x.number, heldOn: day(x.heldOn)!, startsAt: x.startsAt, title: x.title, status: x.status, seriesId: x.seriesId,
        tasks: x.actions.filter((a) => !a.decision).length, done: x.actions.filter((a) => !a.decision && a.doneAt).length, decisions: x.actions.filter((a) => a.decision).length,
        late: x.status === 'DRAFT' && confirmBy(x) < new Date(),
      })),
    };
  }

  /** The follow-up list and the decision register across every meeting of the Khối. */
  @Get('register')
  async register(@Req() req: AuthedRequest) {
    // shortcut: whole register in one read, a few hundred rows a year; page it if it passes a few thousand.
    const actions = await this.prisma.meetingAction.findMany({
      where: { meeting: { kind: { not: 'SITE' } } },
      include: { meeting: { select: { id: true, kind: true, number: true, title: true, heldOn: true, status: true } } },
      orderBy: [{ meeting: { heldOn: 'desc' } }, { sortOrder: 'asc' }],
    });
    const names = await this.names(actions.map((a) => a.ownerId));
    const units = new Map((await this.prisma.department.findMany({ select: { code: true, name: true } })).map((d) => [d.code, d.name]));
    const today = vnDay(new Date());
    const row = (a: (typeof actions)[number]) => ({
      id: a.id, content: a.content, meetingId: a.meeting.id, meeting: `${a.meeting.title} · ${vn(day(a.meeting.heldOn)!)}`, kind: a.meeting.kind, heldOn: day(a.meeting.heldOn)!,
      ownerId: a.ownerId, owner: a.ownerId ? names.get(a.ownerId) ?? '—' : '', unit: a.unit ? units.get(a.unit) ?? a.unit : null, dueOn: day(a.dueOn), doneAt: a.doneAt, doneNote: a.doneNote,
      overdue: !a.doneAt && !!a.dueOn && day(a.dueOn)! < today, mine: a.ownerId === req.auth.sub,
    });
    return {
      canWrite: can(req.auth, WRITE),
      tasks: actions.filter((a) => !a.decision).map(row).sort((a, b) => Number(!!a.doneAt) - Number(!!b.doneAt) || (a.dueOn ?? '').localeCompare(b.dueOn ?? '')),
      decisions: actions.filter((a) => a.decision).map(row),
    };
  }

  @Get('units')
  async units() {
    return (await this.prisma.department.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } })).map((d) => ({ value: d.code, label: d.name }));
  }

  /** What a new minutes form starts from: the series' title, time, chair and agenda, and what earlier meetings of the same kind left open. */
  @Get('draft')
  async draft(@Query('series') seriesId: string | undefined, @Query('kind') kind: string | undefined, @Query('date') date: string | undefined) {
    const series = seriesId ? await this.prisma.meetingSeries.findUnique({ where: { id: seriesId } }) : null;
    const k = (series?.kind ?? (KINDS.includes(kind as never) ? kind : 'OTHER')) as MeetingKind;
    const chairId = series?.chairSeat ? (await this.notifications.holdersOf(series.chairSeat))[0] ?? null : null;
    const open = await this.prisma.meetingAction.findMany({
      where: { decision: false, doneAt: null, meeting: { kind: k } },
      select: { content: true, ownerId: true, dueOn: true },
      orderBy: { dueOn: 'asc' },
    });
    const names = await this.names([...open.map((a) => a.ownerId), chairId]);
    // QC-02 Điều 2: the weekly executive meeting works from BC-W-01, so its agenda points at that week's report.
    const report = k === 'EXECUTIVE' ? `Báo cáo điều hành tuần: ${execLink(weekOf(/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date! : vnDay(new Date())))}` : '';
    const agenda = [series?.agenda ?? '', report].filter(Boolean).join('\n');
    return {
      kind: k, seriesId: series?.id ?? null, title: series?.title ?? '', startsAt: series?.startsAt ?? '', durationMin: series?.durationMin ?? 60,
      chairId, chair: chairId ? names.get(chairId) ?? '' : '', attendees: series?.attendees ?? '', agenda, aiReady: this.reader.configured(),
      carried: open.map((a) => `- ${a.content} (${a.ownerId ? names.get(a.ownerId) ?? '' : ''}${a.dueOn ? `, hạn ${vn(day(a.dueOn)!)}` : ''})`).join('\n'),
    };
  }

  /** AI-06: rough notes or a transcript turned into a draft that only fills the form; nothing is saved here. */
  @Post('ai-draft')
  @HttpCode(200)
  @Need(WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async aiDraft(@Body(body(AiMinutesDto)) dto: AiMinutesDto, @UploadedFile() upload: Express.Multer.File | undefined) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI soạn biên bản.');
    const text = dto.text?.trim() ?? '';
    if (!text && !upload) throw new BadRequestException('Dán ghi chép cuộc họp hoặc đính kèm tệp ghi chép.');
    const file = upload ? await partsOf(upload.originalname, upload.buffer) : { parts: [] as Part[], note: '' };
    const seats = await this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } });
    const a = await this.reader.minutes({
      fileName: upload?.originalname ?? '', note: file.note, parts: [...(text ? [{ kind: 'text' as const, text }] : []), ...file.parts],
      title: dto.title ?? '', agenda: dto.agenda ?? '', heldOn: dto.heldOn ?? vnDay(new Date()), seats,
    });
    const owners = new Map<string, string | null>();
    for (const seat of new Set(a.conclusions.map((c) => c.ownerSeat).filter(Boolean))) owners.set(seat, (await this.notifications.holdersOf(seat))[0] ?? null);
    const names = await this.names([...owners.values()]);
    return {
      notes: a.summary,
      actions: [
        ...a.decisions.map((content) => ({ content, decision: true, ownerId: null, owner: '', unit: null, dueOn: null })),
        ...a.conclusions.map((c) => {
          const ownerId = owners.get(c.ownerSeat) ?? null;
          return { content: c.content, decision: false, ownerId, owner: ownerId ? names.get(ownerId) ?? '' : '', unit: null, dueOn: c.dueOn || null };
        }),
      ],
    };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.prisma.meeting.findUnique({ where: { id }, include: { actions: { orderBy: { sortOrder: 'asc' } }, series: { select: { title: true } } } });
    if (!m || m.kind === 'SITE') throw new NotFoundException('Không tìm thấy biên bản.');
    const names = await this.names([m.createdById, m.chairId, ...m.actions.map((a) => a.ownerId)]);
    const units = new Map((await this.prisma.department.findMany({ select: { code: true, name: true } })).map((d) => [d.code, d.name]));
    const canWrite = can(req.auth, WRITE);
    const chair = m.chairId === req.auth.sub;
    return {
      id: m.id, kind: m.kind, number: m.number, seriesId: m.seriesId, projectCode: m.projectCode, heldOn: day(m.heldOn)!, startsAt: m.startsAt, durationMin: m.durationMin,
      chairId: m.chairId, chair: m.chairId ? names.get(m.chairId) ?? '—' : '', title: m.title, attendees: m.attendees, agenda: m.agenda, notes: m.notes,
      status: m.status, issuedAt: m.issuedAt, confirmBy: confirmBy(m), createdBy: names.get(m.createdById) ?? '—', aiReady: this.reader.configured(),
      canEdit: m.status === 'DRAFT' && (canWrite || chair), canConfirm: m.status === 'DRAFT' && (chair || (!m.chairId && canWrite)), canReopen: m.status === 'ISSUED' && (chair || canWrite),
      actions: m.actions.map((a) => ({
        id: a.id, content: a.content, decision: a.decision, ownerId: a.ownerId, owner: a.ownerId ? names.get(a.ownerId) ?? '—' : '', unit: a.unit, unitName: a.unit ? units.get(a.unit) ?? a.unit : null,
        dueOn: day(a.dueOn), doneAt: a.doneAt, doneNote: a.doneNote, mine: a.ownerId === req.auth.sub,
      })),
    };
  }

  @Post()
  @Need(WRITE)
  async create(@Body(body(MeetingDto)) dto: MeetingDto, @Req() req: AuthedRequest) {
    const actions = await this.resolve(dto.actions, []);
    const last = await this.prisma.meeting.aggregate({ where: { kind: dto.kind }, _max: { number: true } });
    const m = await this.prisma.meeting.create({
      data: { ...this.fields(dto), kind: dto.kind, number: (last._max.number ?? 0) + 1, createdById: req.auth.sub, actions: { create: actions.map(({ id: _, ...a }) => a) } },
      include: { actions: true },
    });
    await this.tell(m, m.actions, []);
    if (m.chairId && m.chairId !== req.auth.sub) {
      await this.notifications.notify([m.chairId], { title: `Biên bản chờ xác nhận: ${m.title} ${vn(day(m.heldOn)!)}`, body: `Xác nhận trong ${CONFIRM_HOURS} giờ sau cuộc họp`, link: meetingLink(m.id) });
    }
    return { id: m.id };
  }

  /** Edits keep each conclusion's identity, so what an owner already reported done survives a correction. */
  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(MeetingDto)) dto: MeetingDto, @Req() req: AuthedRequest) {
    const m = await this.editable(id, req);
    const before = m.actions;
    const kept = new Set(dto.actions.map((a) => a.id).filter(Boolean));
    const dropped = before.filter((a) => !kept.has(a.id));
    if (dropped.some((a) => a.doneAt)) throw new ConflictException('Không bỏ được việc đã báo xong.');
    const actions = await this.resolve(dto.actions, before);
    await this.prisma.$transaction([
      this.prisma.meetingAction.deleteMany({ where: { id: { in: dropped.map((a) => a.id) } } }),
      this.prisma.meeting.update({ where: { id }, data: this.fields(dto) }),
      ...actions.map(({ id: actionId, ...a }) => (actionId
        ? this.prisma.meetingAction.update({ where: { id: actionId }, data: a })
        : this.prisma.meetingAction.create({ data: { ...a, meetingId: id } }))),
    ]);
    const after = await this.prisma.meeting.findUniqueOrThrow({ where: { id }, include: { actions: true } });
    await this.tell(after, after.actions, before);
    return { ok: true };
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.editable(id, req);
    if (m.actions.some((a) => a.doneAt)) throw new ConflictException('Đã có việc báo xong, không xoá được biên bản.');
    await this.prisma.meeting.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.org(id);
    if (m.status !== 'DRAFT') throw new ConflictException('Biên bản đã xác nhận.');
    if (m.chairId ? m.chairId !== req.auth.sub : !can(req.auth, WRITE)) throw new ForbiddenException('Chỉ người chủ trì xác nhận biên bản.');
    await this.prisma.meeting.update({ where: { id }, data: { status: 'ISSUED', issuedAt: new Date() } });
    if (m.createdById !== req.auth.sub) await this.notifications.notify([m.createdById], { title: `Biên bản đã được xác nhận: ${m.title} ${vn(day(m.heldOn)!)}`, body: '', link: meetingLink(id) });
    return { ok: true };
  }

  @Post(':id/reopen')
  @HttpCode(200)
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const m = await this.org(id);
    if (m.status !== 'ISSUED') throw new ConflictException('Biên bản chưa xác nhận.');
    if (m.chairId !== req.auth.sub && !can(req.auth, WRITE)) throw new ForbiddenException('Bạn không mở lại được biên bản này.');
    await this.prisma.meeting.update({ where: { id }, data: { status: 'DRAFT', issuedAt: null } });
    return { ok: true };
  }

  @Post('series')
  @Need(WRITE)
  async addSeries(@Body(body(SeriesDto)) dto: SeriesDto) {
    const last = await this.prisma.meetingSeries.aggregate({ _max: { sortOrder: true } });
    return this.prisma.meetingSeries.create({ data: { ...dto, attendees: dto.attendees ?? '', agenda: dto.agenda ?? '', sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  }

  @Patch('series/:id')
  @Need(WRITE)
  async editSeries(@Param('id', ParseUUIDPipe) id: string, @Body(body(SeriesDto)) dto: SeriesDto) {
    if (!(await this.prisma.meetingSeries.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy lịch họp.');
    await this.prisma.meetingSeries.update({ where: { id }, data: { ...dto, attendees: dto.attendees ?? '', agenda: dto.agenda ?? '' } });
    return { ok: true };
  }

  private fields(dto: MeetingDto) {
    return {
      seriesId: dto.seriesId ?? null, projectCode: dto.projectCode ?? null, heldOn: new Date(dto.heldOn), startsAt: dto.startsAt ?? '', durationMin: dto.durationMin ?? 0,
      chairId: dto.chairId ?? null, title: dto.title, attendees: dto.attendees ?? '', agenda: dto.agenda ?? '', notes: dto.notes ?? '',
    };
  }

  /** A conclusion given to a unit goes to its head (QC-02: no task without a person and a date); a decision carries neither. */
  private async resolve(input: ActionDto[], before: { id: string; ownerId: string | null; unit: string | null }[]) {
    const heads = new Map<string, string | null>();
    const out = [];
    for (const [i, a] of input.entries()) {
      if (a.id && !before.some((b) => b.id === a.id)) throw new BadRequestException('Việc không thuộc biên bản này.');
      if (a.decision) {
        out.push({ id: a.id, content: a.content, decision: true, ownerId: null, unit: null, dueOn: null, sortOrder: i });
        continue;
      }
      if (!a.dueOn) throw new BadRequestException(`Việc «${a.content}» chưa có hạn.`);
      let ownerId = a.ownerId ?? null;
      const unit = ownerId ? null : a.unit ?? null;
      if (!ownerId && !unit) throw new BadRequestException(`Việc «${a.content}» chưa có người nhận.`);
      if (unit) {
        const prior = before.find((b) => b.id === a.id && b.unit === unit);
        if (!heads.has(unit)) heads.set(unit, await this.headOf(unit));
        ownerId = prior?.ownerId ?? heads.get(unit) ?? null;
        if (!ownerId) throw new BadRequestException('Phòng được giao chưa có trưởng phòng; chọn người nhận.');
      }
      out.push({ id: a.id, content: a.content, decision: false, ownerId, unit, dueOn: new Date(a.dueOn), sortOrder: i });
    }
    return out;
  }

  private async headOf(unit: string): Promise<string | null> {
    const seat = await this.prisma.position.findFirst({ where: { department: unit, active: true, level: { in: ['L1', 'L2'] } }, orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }], select: { code: true } });
    return seat ? (await this.notifications.holdersOf(seat.code))[0] ?? null : null;
  }

  /** The task exists once the minutes are saved: each owner hears of a new task or one whose content, owner or date changed. */
  private async tell(m: { id: string; title: string; heldOn: Date }, after: { id: string; content: string; decision: boolean; ownerId: string | null; dueOn: Date | null; doneAt: Date | null }[], before: { id: string; content: string; ownerId: string | null; dueOn: Date | null }[]) {
    for (const a of after) {
      if (a.decision || !a.ownerId || a.doneAt) continue;
      const was = before.find((b) => b.id === a.id);
      if (was && was.ownerId === a.ownerId && was.content === a.content && day(was.dueOn) === day(a.dueOn)) continue;
      await this.notifications.notify([a.ownerId], { title: `Việc từ ${m.title} ${vn(day(m.heldOn)!)}: ${a.content}`, body: `Hạn ${vn(day(a.dueOn)!)}`, link: meetingLink(m.id) });
    }
  }

  private async org(id: string) {
    const m = await this.prisma.meeting.findUnique({ where: { id }, include: { actions: true } });
    if (!m || m.kind === 'SITE') throw new NotFoundException('Không tìm thấy biên bản.');
    return m;
  }

  private async editable(id: string, req: AuthedRequest) {
    const m = await this.org(id);
    if (m.status !== 'DRAFT') throw new ConflictException('Biên bản đã xác nhận; mở lại để sửa.');
    if (!can(req.auth, WRITE) && m.chairId !== req.auth.sub) throw new ForbiddenException('Bạn không sửa được biên bản này.');
    return m;
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
