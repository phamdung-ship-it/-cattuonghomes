import { can } from '@home/auth';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, fold, trim, lines } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsISO8601, IsInt, IsNumber, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { day } from '../schedule/schedule.service';

const RATING = ['GOOD', 'FAIR', 'POOR'] as const;

class EquipmentRow {
  @IsOptional() @IsString() @Length(1, 10) machineCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) name?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000) quantity!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) unit?: string;
}

class Ratings {
  @IsOptional() @IsIn(RATING) method?: string;
  @IsOptional() @IsIn(RATING) materials?: string;
  @IsOptional() @IsIn(RATING) quality?: string;
  @IsOptional() @IsIn(RATING) progress?: string;
  @IsOptional() @IsIn(RATING) environment?: string;
  @IsOptional() @IsIn(RATING) safety?: string;
}

class CreateLog {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) lotCode!: string;
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) weather?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) location?: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) activity?: string;
  @IsOptional() @IsNumberString() quantity?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) unit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) labour?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(10000) engineers?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) workers?: number | null;
  /** Written before the form had a table; still accepted from logs queued offline on an older screen. */
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) machines?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => EquipmentRow) equipment?: EquipmentRow[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) progress?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) acceptedWork?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) samples?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) materialsAccepted?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) stageAccepted?: string;
  @IsOptional() @ValidateNested() @Type(() => Ratings) ratings?: Ratings;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  /** NK-03: when it was written on a phone with no signal, sent later. */
  @IsOptional() @IsISO8601({ strict: true }) recordedAt?: string;
}

class ConfirmLog {
  @IsOptional() @IsNumberString() confirmedQuantity?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) supervisorNote?: string;
}


/** The seat that confirms logs and signs acceptance; the head of PMO holds the right too, for a site run by one person. */
export const SIGNER = 'HOME-PMO-05';

/** NK-01 / NK-02: the site's daily log, locked once sent, confirmed or corrected by the supervisor. */
@Controller('site-logs')
export class SiteLogsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /** One day of one project: what was logged, and the lots under way that sent nothing (spec 3.3: after 20:00). */
  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string, @Req() req: AuthedRequest, @Query('on') on?: string) {
    const today = vnDay(new Date());
    const date = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : today;
    const own = await this.ownLots(req, project);
    const [logs, lots] = await Promise.all([
      this.prisma.siteLog.findMany({ where: { projectCode: project ?? '', on: new Date(date), ...(own && { lotCode: { in: own } }) }, orderBy: [{ lotCode: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.lot.findMany({ where: { projectCode: project ?? '', ...(own && { code: { in: own } }) }, select: { code: true, name: true, startOrderedOn: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(logs.flatMap((l) => [l.reportedById, l.confirmedById].filter((x): x is string => !!x)))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const running = lots.filter((l) => l.startOrderedOn && day(l.startOrderedOn)! <= date);
    const sent = new Set(logs.map((l) => l.lotCode));
    return {
      on: date, today,
      logs: logs.map((l) => ({ ...l, on: day(l.on), mine: l.reportedById === req.auth.sub, reportedBy: people.get(l.reportedById) ?? '', confirmedBy: l.confirmedById ? people.get(l.confirmedById) ?? '' : null })),
      missing: running.filter((l) => !sent.has(l.code)).map((l) => ({ code: l.code, name: l.name })),
      lots: lots.map((l) => ({ code: l.code, name: l.name, running: !!l.startOrderedOn })),
    };
  }

  /** «Nhật ký đã ghi» of their QLDA app: one row per logged day, newest first, with the day's weather, people, machines, work, issues and photos. */
  @Get('days')
  @UseGuards(AccessTokenGuard)
  async days(@Query('project') project: string, @Req() req: AuthedRequest) {
    const own = await this.ownLots(req, project);
    const logs = await this.prisma.siteLog.findMany({ where: { projectCode: project ?? '', ...(own && { lotCode: { in: own } }) }, orderBy: [{ on: 'desc' }, { createdAt: 'asc' }], take: 2000 });
    const photos = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'sitelog', latest: true, deletedAt: null, ownerId: { in: logs.map((l) => l.id) } }, _count: true });
    const count = new Map(photos.map((p) => [p.ownerId, p._count]));
    const byDay = new Map<string, typeof logs>();
    for (const l of logs) byDay.set(day(l.on)!, [...(byDay.get(day(l.on)!) ?? []), l]);
    const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].join(', ');
    return [...byDay].map(([on, ls]) => ({
      on,
      weather: uniq(ls.map((l) => l.weather)) || null,
      engineers: ls.some((l) => l.engineers !== null) ? ls.reduce((n, l) => n + (l.engineers ?? 0), 0) : null,
      workers: ls.some((l) => (l.workers ?? l.labour) !== null) ? ls.reduce((n, l) => n + (l.workers ?? l.labour ?? 0), 0) : null,
      machines: uniq(ls.map((l) => l.machines)) || null,
      work: uniq(ls.map((l) => `${l.lotCode} ${l.activity}`)),
      issues: uniq(ls.map((l) => l.note)) || null,
      photos: ls.reduce((n, l) => n + (count.get(l.id) ?? 0), 0),
    }));
  }

  /** NK-01: «chọn công tác từ danh sách đang thi công»: the bill lines of the lot's construction contracts. */
  @Get('activities')
  @UseGuards(AccessTokenGuard)
  async activities(@Query('project') project: string, @Query('lot') lot: string, @Req() req: AuthedRequest) {
    const own = await this.ownLots(req, project);
    if (own && !own.includes(lot)) return [];
    const items = await this.prisma.contractItem.findMany({
      where: { contract: { projectCode: project ?? '', lotCode: lot ?? '', kind: 'CONSTRUCTION', status: { in: ['ACTIVE', 'SUSPENDED'] } } },
      select: { id: true, code: true, name: true, unit: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    return items;
  }

  @Post()
  @Need('pm.site', 'pm.site.contractor')
  async create(@Body(body(CreateLog)) dto: CreateLog, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const on = dto.on ?? today;
    if (on > today) throw new BadRequestException('Không ghi nhật ký cho ngày chưa tới.');
    if (!can(req.auth, 'pm.site')) await this.contractorLot(req.auth.sub, dto.projectCode, dto.lotCode);
    // The original time is kept, but never one in the future or more than a week back.
    const recordedAt = dto.recordedAt && Date.parse(dto.recordedAt) <= Date.now() && Date.now() - Date.parse(dto.recordedAt) < 7 * 86_400_000 ? new Date(dto.recordedAt) : null;
    if (!(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    let activity = dto.activity ?? '', unit = dto.unit ?? '';
    if (dto.itemId) {
      const item = await this.prisma.contractItem.findFirst({ where: { id: dto.itemId, contract: { projectCode: dto.projectCode, lotCode: dto.lotCode } } });
      if (!item) throw new BadRequestException('Công tác không thuộc hợp đồng của gói.');
      activity = item.name;
      unit = item.unit;
    }
    if (!activity) throw new BadRequestException('Chọn hoặc ghi công tác.');
    const equipment = await this.equipment(dto.equipment ?? []);
    const workers = dto.workers ?? dto.labour ?? null;
    const log = await this.prisma.siteLog.create({
      data: {
        projectCode: dto.projectCode, lotCode: dto.lotCode, on: new Date(on), weather: dto.weather ?? '', location: dto.location ?? '', itemId: dto.itemId || null, activity, quantity: dto.quantity || null, unit,
        engineers: dto.engineers ?? null, workers, labour: workers,
        equipment: equipment as object[], machines: equipment.length ? equipment.map((e) => `${e.quantity} ${e.name}`).join(', ') : dto.machines ?? '',
        progress: dto.progress ?? '', acceptedWork: dto.acceptedWork ?? '', samples: dto.samples ?? '', materialsAccepted: dto.materialsAccepted ?? '', stageAccepted: dto.stageAccepted ?? '',
        ratings: { ...dto.ratings }, note: dto.note ?? '', reportedById: req.auth.sub, ...(recordedAt && { createdAt: recordedAt }),
      },
    });
    const confirmers = (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== req.auth.sub);
    await this.notifications.notify(confirmers, { title: `Nhật ký ${dto.lotCode} ngày ${on.split('-').reverse().join('/')} chờ xác nhận`, body: `${activity}${dto.quantity ? ` · ${dto.quantity} ${unit}` : ''} · ${req.auth.name}`, link: `/nhat-ky-cong-truong?project=${dto.projectCode}&on=${on}&log=${log.id}` });
    return log;
  }

  /** The places this lot's site has named, for the pickers: the works of the project and every location already used. */
  @Get('places')
  @UseGuards(AccessTokenGuard)
  async places(@Query('project') project: string, @Query('lot') lot: string, @Req() req: AuthedRequest) {
    const own = await this.ownLots(req, project);
    if (own && !own.includes(lot)) return { works: [], used: [] };
    const [works, logs, checks] = await Promise.all([
      this.prisma.work.findMany({ where: { projectCode: project ?? '', active: true }, select: { code: true, name: true }, orderBy: { code: 'asc' } }),
      this.prisma.siteLog.findMany({ where: { projectCode: project ?? '', lotCode: lot ?? '', location: { not: '' } }, select: { location: true }, distinct: ['location'] }),
      this.prisma.inspection.findMany({ where: { projectCode: project ?? '', lotCode: lot ?? '' }, select: { location: true }, distinct: ['location'] }),
    ]);
    return { works, used: [...new Set([...checks, ...logs].map((r) => r.location))].sort() };
  }

  /** NK-02: the supervisor's figure; left out, the site's figure stands. Whoever logged it cannot confirm it. */
  /** A line written by mistake: its writer removes it while nobody has confirmed it. */
  @Delete(':id')
  @Need('pm.site', 'pm.site.sign')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.prisma.siteLog.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy nhật ký.');
    if (cur.status === 'CONFIRMED') throw new ConflictException('Nhật ký đã xác nhận; bỏ xác nhận trước rồi mới xoá.');
    if (cur.reportedById !== req.auth.sub) throw new ForbiddenException('Chỉ người ghi xoá được nhật ký của mình.');
    // NK-01: what a contractor submitted is locked; the site engineer returns it if it is wrong.
    if (!can(req.auth, 'pm.site')) throw new ForbiddenException('Nhật ký đã nộp không xoá được; báo kỹ sư hiện trường nếu cần sửa.');
    await this.prisma.siteLog.delete({ where: { id } });
    return { ok: true };
  }

  /** Confirmed by mistake: back to waiting, so the writer can correct or delete it. */
  @Post(':id/unconfirm')
  @Need('pm.site.sign')
  async unconfirm(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.prisma.siteLog.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy nhật ký.');
    if (cur.status !== 'CONFIRMED') throw new ConflictException('Nhật ký này chưa được xác nhận.');
    return this.prisma.siteLog.update({ where: { id }, data: { status: 'SUBMITTED', confirmedQuantity: null, confirmedById: null, confirmedAt: null } });
  }

  @Post(':id/confirm')
  @Need('pm.site.sign')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmLog)) dto: ConfirmLog, @Req() req: AuthedRequest) {
    const cur = await this.prisma.siteLog.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy nhật ký.');
    if (cur.status === 'CONFIRMED') throw new ConflictException('Nhật ký này đã được xác nhận.');
    if (cur.reportedById === req.auth.sub) throw new ForbiddenException('Người ghi nhật ký không tự xác nhận nhật ký của mình.');
    const confirmedQuantity = dto.confirmedQuantity === undefined || dto.confirmedQuantity === null || dto.confirmedQuantity === '' ? cur.quantity : dto.confirmedQuantity;
    const saved = await this.prisma.siteLog.update({ where: { id }, data: { status: 'CONFIRMED', confirmedQuantity, supervisorNote: dto.supervisorNote ?? '', confirmedById: req.auth.sub, confirmedAt: new Date() } });
    const changed = cur.quantity !== null && confirmedQuantity !== null && Number(confirmedQuantity) !== Number(cur.quantity);
    await this.notifications.notify([cur.reportedById], {
      title: `Nhật ký ${cur.lotCode} ngày ${vnDay(cur.on).split('-').reverse().join('/')} đã xác nhận${changed ? ` · khối lượng sửa thành ${Number(confirmedQuantity).toLocaleString('vi-VN')} ${cur.unit}` : ''}`,
      body: dto.supervisorNote || undefined,
      link: `/nhat-ky-cong-truong?project=${cur.projectCode}&on=${vnDay(cur.on)}&log=${id}`,
    });
    return saved;
  }

  /** Machines come from «Máy thi công», name and unit included; a name is typed only while that list is empty. */
  private async equipment(rows: EquipmentRow[]) {
    if (!rows.length) return [];
    const machines = await this.prisma.siteMachine.findMany({ where: { active: true }, select: { code: true, name: true, unit: true } });
    const byCode = new Map(machines.map((m) => [m.code, m]));
    return rows.map((r) => {
      if (!r.machineCode) {
        if (machines.length) throw new BadRequestException('Chọn máy, thiết bị từ danh mục Máy thi công.');
        if (!r.name) throw new BadRequestException('Ghi tên máy, thiết bị.');
        return { machineCode: null, name: r.name, quantity: r.quantity, unit: r.unit ?? '' };
      }
      const m = byCode.get(r.machineCode);
      if (!m) throw new BadRequestException(`Máy mã ${r.machineCode} không có hoặc đã ngưng dùng trong danh mục.`);
      return { machineCode: m.code, name: m.name, quantity: r.quantity, unit: m.unit };
    });
  }

  /** Staff read every lot; an outside contractor reads only the lots its company holds a construction contract on. */
  private async ownLots(req: AuthedRequest, project: string): Promise<string[] | null> {
    if (can(req.auth, 'pm.site') || can(req.auth, 'pm.site.sign') || !can(req.auth, 'pm.site.contractor')) return null;
    const name = (await this.prisma.user.findUnique({ where: { id: req.auth.sub }, select: { contractor: true } }))?.contractor;
    if (!name) return [];
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: project ?? '', kind: 'CONSTRUCTION', status: { not: 'DRAFT' }, lotCode: { not: null } }, select: { contractor: true, lotCode: true } });
    return [...new Set(contracts.filter((c) => fold(c.contractor) === fold(name)).map((c) => c.lotCode!))];
  }

  /** A contractor logs only lots where its company holds a signed construction contract. */
  private async contractorLot(userId: string, project: string, lot: string) {
    const name = (await this.prisma.user.findUnique({ where: { id: userId }, select: { contractor: true } }))?.contractor;
    const contracts = name ? await this.prisma.contract.findMany({ where: { projectCode: project, lotCode: lot, kind: 'CONSTRUCTION', status: { not: 'DRAFT' } }, select: { contractor: true } }) : [];
    if (!contracts.some((c) => fold(c.contractor) === fold(name!))) throw new ForbiddenException('Tài khoản nhà thầu chỉ ghi được nhật ký gói mình có hợp đồng.');
  }
}
