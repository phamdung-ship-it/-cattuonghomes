import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Asset, AssetEventKind, AssetKind, AssetState, Prisma, VehicleTrip } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

const KEEPER = 'ops.assets' as const;
const READER = 'ops.assets.view' as const;
/** Quy chế tài chính Chương II, «Mua sắm, thanh lý TSCĐ, CCDC»: the existing matrix line picks the level by value. */
export const DISPOSE_RULE = 'ASSET';
export const COUNT_RULE = 'ASSET_COUNT';
const KINDS: AssetKind[] = ['FIXED', 'TOOL', 'IT', 'VEHICLE', 'SOFTWARE'];
export const CODE: Record<AssetKind, string> = { FIXED: 'TSCĐ', TOOL: 'CCDC', IT: 'IT', VEHICLE: 'XE', SOFTWARE: 'PM' };
/** Fuel more than this share over the norm (ĐM-01) is flagged on the trip. */
const FUEL_SLACK = 1.1;

class AssetDto {
  @IsIn(KINDS) kind!: AssetKind;
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) spec?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) serial?: string;
  @IsOptional() @IsDateString({ strict: true }) purchasedOn?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) cost?: number | null;
  @IsOptional() @IsUUID() purchaseId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) misaCode?: string;
  @IsOptional() @IsString() @Length(1, 20) departmentCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) location?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) plate?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) fuelNorm?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(3650) serviceEveryDays?: number | null;
  @IsOptional() @IsDateString({ strict: true }) nextServiceOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class HandoverDto {
  @IsUUID() toUserId!: string;
  @IsDateString({ strict: true }) on!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class ReturnDto {
  @IsDateString({ strict: true }) on!: string;
  @IsBoolean() broken!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class ServiceDto {
  @IsIn(['SERVICE', 'REPAIR', 'LOST']) kind!: 'SERVICE' | 'REPAIR' | 'LOST';
  @IsDateString({ strict: true }) on!: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) cost?: number | null;
  @IsOptional() @IsDateString({ strict: true }) nextServiceOn?: string | null;
  @Transform(lines) @IsString() @Length(2, 1000) note!: string;
}

class DisposeDto {
  @IsInt() @Min(0) @Max(100_000_000_000) value!: number;
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}

class TripDto {
  @Transform(trim) @IsString() @Length(2, 500) purpose!: string;
  @Transform(trim) @IsString() @Length(2, 300) destination!: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsBoolean() stateBody!: boolean;
  @IsDateString({ strict: false }) startsAt!: string;
  @IsDateString({ strict: false }) endsAt!: string;
  @IsInt() @Min(1) @Max(50) passengers!: number;
}

class DispatchDto {
  @IsUUID() assetId!: string;
  @Transform(trim) @IsString() @Length(2, 100) driver!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class RejectDto {
  @Transform(trim) @IsString() @Length(2, 500) note!: string;
}

class LogDto {
  @IsInt() @Min(0) @Max(10_000_000) startKm!: number;
  @IsInt() @Min(0) @Max(10_000_000) endKm!: number;
  @IsNumber() @Min(0) @Max(10_000) fuelLiters!: number;
  @IsInt() @Min(0) @Max(1_000_000_000) fuelCost!: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) otherCost?: number;
}

class CountLineDto {
  @IsBoolean() found!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) condition?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

const num = (d: { toString(): string } | null | undefined) => (d === null || d === undefined ? null : Number(d));
/** Litres per 100 km driven, when the log has both. */
export const per100 = (t: Pick<VehicleTrip, 'startKm' | 'endKm' | 'fuelLiters'>) => (t.startKm !== null && t.endKm !== null && t.endKm > t.startKm && t.fuelLiters !== null ? (Number(t.fuelLiters) * 100) / (t.endKm - t.startKm) : null);

/**
 * OP-05 / QT-HC-03, QC-12: the asset book. Each asset has a code and one holder who confirms the hand-over;
 * services are planned and logged; vehicles go out on a vehicle order with a trip log against the fuel norm;
 * a year-end count is approved by BOD-01; disposal goes through the matrix line for assets with the council's minutes.
 */
@Controller('assets')
@UseGuards(AccessTokenGuard)
export class AssetsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(DISPOSE_RULE, async (r) => {
      const id = (r.payload as { assetId?: string }).assetId;
      if (!id) return;
      await this.prisma.$transaction([
        this.prisma.asset.update({ where: { id }, data: { state: 'DISPOSED', holderId: null } }),
        this.prisma.assetEvent.create({ data: { assetId: id, kind: 'DISPOSE', on: new Date(vnDay(new Date())), note: r.title, byId: r.createdById } }),
      ]);
    });
    approvals.onApproved(COUNT_RULE, async (r) => {
      const year = (r.payload as { year: number }).year;
      const count = await this.prisma.assetCount.update({ where: { year }, data: { state: 'APPROVED' }, include: { lines: { where: { found: false } } } });
      // What the count did not find is lost from the day it is approved.
      for (const l of count.lines) {
        await this.prisma.asset.update({ where: { id: l.assetId }, data: { state: 'LOST', holderId: null } });
        await this.prisma.assetEvent.create({ data: { assetId: l.assetId, kind: 'LOST', on: new Date(vnDay(new Date())), note: `Kiểm kê ${year}: không tìm thấy${l.note ? ` · ${l.note}` : ''}`, byId: r.createdById } });
      }
    });
  }

  @Get()
  async list(@Query('q') q: string | undefined, @Req() req: AuthedRequest) {
    await this.catchUp();
    const all = can(req.auth, KEEPER, READER);
    const words = fold(q ?? '').split(/\s+/).filter(Boolean);
    const rows = await this.prisma.asset.findMany({ where: { AND: [all ? {} : { holderId: req.auth.sub }, ...words.map((w) => ({ search: { contains: w } }))] }, orderBy: { code: 'asc' }, take: 2000 });
    const [names, unconfirmed, leavers] = await Promise.all([
      this.names(rows.map((r) => r.holderId)),
      this.prisma.assetEvent.findMany({ where: { kind: 'HANDOVER', confirmedAt: null, assetId: { in: rows.map((r) => r.id) } }, select: { id: true, assetId: true, toUserId: true } }),
      this.prisma.employeeRecord.findMany({ where: { userId: { in: rows.map((r) => r.holderId).filter((x): x is string => !!x) }, leftOn: { not: null } }, select: { userId: true, leftOn: true } }),
    ]);
    const open = new Map(unconfirmed.map((e) => [e.assetId, e]));
    const left = new Map(leavers.map((l) => [l.userId, day(l.leftOn)!]));
    const today = vnDay(new Date());
    return {
      canEdit: can(req.auth, KEEPER),
      all,
      rows: rows.map((r) => ({
        ...this.view(r), holder: r.holderId ? names.get(r.holderId) ?? '—' : null, holderLeft: r.holderId ? left.get(r.holderId) ?? null : null,
        toConfirm: open.get(r.id)?.toUserId === req.auth.sub ? open.get(r.id)!.id : null, unconfirmed: open.has(r.id), serviceDue: !!r.nextServiceOn && day(r.nextServiceOn)! <= addDays(today, 7) && !['DISPOSED', 'LOST'].includes(r.state),
      })),
    };
  }

  /** Operating costs by asset for a year: services and repairs, and for vehicles the trips' kilometres and fuel against the norm. */
  @Get('costs')
  async costs(@Query('year', new ParseIntPipe({ optional: true })) year: number | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, KEEPER, READER)) throw new ForbiddenException('Chỉ hành chính, kế toán xem chi phí tài sản.');
    const y = year ?? Number(vnDay(new Date()).slice(0, 4));
    const from = new Date(`${y}-01-01`), to = new Date(`${y}-12-31T23:59:59Z`);
    const [events, trips] = await Promise.all([
      this.prisma.assetEvent.findMany({ where: { on: { gte: from, lte: to }, cost: { not: null } }, select: { assetId: true, kind: true, cost: true } }),
      this.prisma.vehicleTrip.findMany({ where: { state: 'DONE', startsAt: { gte: from, lte: to } } }),
    ]);
    const ids = [...new Set([...events.map((e) => e.assetId), ...trips.map((t) => t.assetId).filter((x): x is string => !!x)])];
    const assets = await this.prisma.asset.findMany({ where: { id: { in: ids } } });
    return assets.map((a) => {
      const ev = events.filter((e) => e.assetId === a.id);
      const tr = trips.filter((t) => t.assetId === a.id);
      const km = tr.reduce((s, t) => s + Math.max(0, (t.endKm ?? 0) - (t.startKm ?? 0)), 0);
      const litres = tr.reduce((s, t) => s + Number(t.fuelLiters ?? 0), 0);
      return {
        id: a.id, code: a.code, name: a.name, kind: a.kind, plate: a.plate,
        service: ev.filter((e) => e.kind === 'SERVICE').reduce((s, e) => s + Number(e.cost), 0), repair: ev.filter((e) => e.kind === 'REPAIR').reduce((s, e) => s + Number(e.cost), 0),
        trips: tr.length, km, litres, fuel: tr.reduce((s, t) => s + Number(t.fuelCost ?? 0), 0), other: tr.reduce((s, t) => s + Number(t.otherCost ?? 0), 0),
        per100: km ? Math.round((litres * 1000) / km) / 10 : null, norm: num(a.fuelNorm),
      };
    }).sort((x, y2) => x.code.localeCompare(y2.code));
  }

  @Get('trips')
  async trips(@Req() req: AuthedRequest) {
    const all = can(req.auth, KEEPER);
    const rows = await this.prisma.vehicleTrip.findMany({ where: all ? {} : { requesterId: req.auth.sub }, orderBy: { startsAt: 'desc' }, take: 1000, include: { asset: { select: { code: true, name: true, plate: true, fuelNorm: true } } } });
    const names = await this.names(rows.map((r) => r.requesterId));
    const vehicles = all ? await this.prisma.asset.findMany({ where: { kind: 'VEHICLE', state: { in: ['IN_STOCK', 'IN_USE'] } }, select: { id: true, code: true, name: true, plate: true }, orderBy: { code: 'asc' } }) : [];
    return {
      canDispatch: all,
      vehicles: vehicles.map((v) => ({ value: v.id, label: `${v.plate || v.code} · ${v.name}` })),
      rows: rows.map((t) => {
        const rate = per100(t);
        return {
          ...this.trip(t), requester: names.get(t.requesterId) ?? '—', mine: t.requesterId === req.auth.sub,
          vehicle: t.asset ? `${t.asset.plate || t.asset.code} · ${t.asset.name}` : null, per100: rate === null ? null : Math.round(rate * 10) / 10,
          overNorm: rate !== null && t.asset?.fuelNorm !== null && t.asset?.fuelNorm !== undefined && rate > Number(t.asset.fuelNorm) * FUEL_SLACK,
          // QC-12 Điều 3: site and state-body trips first.
          priority: t.stateBody || !!t.projectCode,
        };
      }),
    };
  }

  @Get('counts/:year')
  async count(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    if (!can(req.auth, KEEPER, READER)) throw new ForbiddenException('Chỉ hành chính, kế toán kiểm kê tài sản.');
    await this.catchUp();
    const c = await this.prisma.assetCount.findUnique({ where: { year }, include: { lines: true } });
    if (!c) return { year, state: null, canEdit: can(req.auth, KEEPER), lines: [] };
    const assets = new Map((await this.prisma.asset.findMany({ where: { id: { in: c.lines.map((l) => l.assetId) } } })).map((a) => [a.id, a]));
    const names = await this.names([...assets.values()].map((a) => a.holderId));
    return {
      year, state: c.state, requestId: c.requestId, canEdit: can(req.auth, KEEPER, READER) && c.state === 'OPEN', canSubmit: can(req.auth, KEEPER) && c.state === 'OPEN',
      lines: c.lines.map((l) => {
        const a = assets.get(l.assetId)!;
        return { assetId: l.assetId, code: a.code, name: a.name, kind: a.kind, holder: a.holderId ? names.get(a.holderId) ?? '—' : null, location: a.location, found: l.found, condition: l.condition, note: l.note };
      }).sort((x, y2) => x.code.localeCompare(y2.code)),
    };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const a = await this.find(id);
    const all = can(req.auth, KEEPER, READER);
    if (!all && a.holderId !== req.auth.sub) throw new NotFoundException('Không tìm thấy tài sản.');
    const [events, trips] = await Promise.all([
      this.prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: [{ on: 'desc' }, { createdAt: 'desc' }] }),
      a.kind === 'VEHICLE' ? this.prisma.vehicleTrip.findMany({ where: { assetId: id }, orderBy: { startsAt: 'desc' }, take: 50 }) : [],
    ]);
    const names = await this.names([a.holderId, ...events.flatMap((e) => [e.toUserId, e.byId]), ...trips.map((t) => t.requesterId)]);
    const keeper = can(req.auth, KEEPER);
    const live = !['DISPOSED', 'DISPOSING', 'LOST'].includes(a.state);
    return {
      ...this.view(a),
      holder: a.holderId ? { id: a.holderId, name: names.get(a.holderId) ?? '—' } : null,
      events: events.map((e) => ({ id: e.id, kind: e.kind, on: day(e.on), to: e.toUserId ? names.get(e.toUserId) ?? '—' : null, cost: num(e.cost), note: e.note, by: names.get(e.byId) ?? '—', confirmedAt: e.confirmedAt, mine: e.toUserId === req.auth.sub && !e.confirmedAt && e.kind === 'HANDOVER' })),
      trips: trips.map((t) => ({ ...this.trip(t), requester: names.get(t.requesterId) ?? '—' })),
      can: { edit: keeper && a.state !== 'DISPOSED', handover: keeper && live, return: keeper && live && !!a.holderId, service: keeper && live, dispose: keeper && live, attach: keeper },
    };
  }

  /** Step 1: recorded and coded within two days; a purchase it came from is linked. */
  @Post()
  @Need(KEEPER)
  async create(@Body(body(AssetDto)) dto: AssetDto, @Req() req: AuthedRequest) {
    const a = await this.prisma.$transaction(async (tx) => {
      const prefix = `TS-${CODE[dto.kind]}-`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
      const n = await tx.asset.count({ where: { code: { startsWith: prefix } } });
      const code = `${prefix}${String(n + 1).padStart(4, '0')}`;
      const created = await tx.asset.create({ data: { ...this.data(dto, code), code, createdById: req.auth.sub } });
      await tx.assetEvent.create({ data: { assetId: created.id, kind: 'RECORD', on: new Date(dto.purchasedOn || vnDay(new Date())), cost: dto.cost ?? null, note: 'Ghi sổ tài sản', byId: req.auth.sub } });
      return created;
    });
    return { id: a.id, code: a.code };
  }

  @Put(':id')
  @Need(KEEPER)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssetDto)) dto: AssetDto) {
    const a = await this.find(id);
    if (a.state === 'DISPOSED') throw new ConflictException('Tài sản đã thanh lý.');
    if (dto.kind !== a.kind) throw new BadRequestException('Không đổi loại tài sản; mã tài sản theo loại.');
    await this.prisma.asset.update({ where: { id }, data: this.data(dto, a.code) });
    return { ok: true };
  }

  /** QC-12 Điều 2: handed over with a record the receiver confirms; the receiver answers for it from then. */
  @Post(':id/handover')
  @HttpCode(200)
  @Need(KEEPER)
  async handover(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandoverDto)) dto: HandoverDto, @Req() req: AuthedRequest) {
    const a = await this.live(id);
    const to = await this.prisma.user.findFirst({ where: { id: dto.toUserId, status: 'ACTIVE' }, select: { id: true } });
    if (!to) throw new BadRequestException('Người nhận không còn làm việc.');
    await this.prisma.$transaction([
      this.prisma.asset.update({ where: { id }, data: { holderId: dto.toUserId, state: 'IN_USE' } }),
      this.prisma.assetEvent.create({ data: { assetId: id, kind: 'HANDOVER', on: new Date(dto.on), toUserId: dto.toUserId, note: dto.note ?? '', byId: req.auth.sub } }),
    ]);
    await this.notifications.notify([dto.toUserId], { title: `Xác nhận nhận tài sản ${a.code}: ${a.name}`, body: 'Bấm xác nhận biên bản giao nhận', link: `/tai-san/${id}` });
    return { ok: true };
  }

  @Post('events/:eventId/confirm')
  @HttpCode(200)
  async confirm(@Param('eventId', ParseUUIDPipe) eventId: string, @Req() req: AuthedRequest) {
    const e = await this.prisma.assetEvent.findUnique({ where: { id: eventId } });
    if (!e || e.kind !== 'HANDOVER') throw new NotFoundException('Không tìm thấy biên bản giao nhận.');
    if (e.toUserId !== req.auth.sub) throw new ForbiddenException('Chỉ người nhận xác nhận biên bản.');
    if (e.confirmedAt) throw new ConflictException('Đã xác nhận.');
    await this.prisma.assetEvent.update({ where: { id: eventId }, data: { confirmedAt: new Date() } });
    return { ok: true };
  }

  /** Step 3: taken back on a change of person or a leaving (QT-NS-05). */
  @Post(':id/return')
  @HttpCode(200)
  @Need(KEEPER)
  async takeBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto, @Req() req: AuthedRequest) {
    const a = await this.live(id);
    if (!a.holderId) throw new ConflictException('Tài sản đang ở kho.');
    await this.prisma.$transaction([
      this.prisma.asset.update({ where: { id }, data: { holderId: null, state: dto.broken ? 'REPAIR' : 'IN_STOCK' } }),
      this.prisma.assetEvent.create({ data: { assetId: id, kind: 'RETURN', on: new Date(dto.on), toUserId: a.holderId, note: [dto.broken ? 'Hỏng' : '', dto.note].filter(Boolean).join(' · '), byId: req.auth.sub } }),
    ]);
    return { ok: true };
  }

  /** Step 2: a service, a repair or a loss, with its cost; the next service follows the asset's interval. */
  @Post(':id/service')
  @HttpCode(200)
  @Need(KEEPER)
  async service(@Param('id', ParseUUIDPipe) id: string, @Body(body(ServiceDto)) dto: ServiceDto, @Req() req: AuthedRequest) {
    const a = await this.live(id);
    const next = dto.kind === 'SERVICE' ? dto.nextServiceOn ?? (a.serviceEveryDays ? addDays(dto.on, a.serviceEveryDays) : null) : undefined;
    const state: AssetState | undefined = dto.kind === 'LOST' ? 'LOST' : dto.kind === 'REPAIR' ? (a.holderId ? 'IN_USE' : 'IN_STOCK') : undefined;
    await this.prisma.$transaction([
      this.prisma.assetEvent.create({ data: { assetId: id, kind: dto.kind as AssetEventKind, on: new Date(dto.on), cost: dto.cost ?? null, note: dto.note, byId: req.auth.sub } }),
      this.prisma.asset.update({ where: { id }, data: { ...(next !== undefined && { nextServiceOn: next ? new Date(next) : null }), ...(state && { state }), ...(dto.kind === 'LOST' && { holderId: null }) } }),
    ]);
    return { ok: true };
  }

  /** Step 5 / QC-12 Điều 4: the council's minutes attached, approved by the matrix line for assets on the value it sets. */
  @Post(':id/dispose')
  @HttpCode(200)
  @Need(KEEPER)
  async dispose(@Param('id', ParseUUIDPipe) id: string, @Body(body(DisposeDto)) dto: DisposeDto, @Req() req: AuthedRequest) {
    const a = await this.live(id);
    if (!(await this.prisma.storedFile.count({ where: { ownerType: 'asset', ownerId: id, deletedAt: null } }))) throw new BadRequestException('Đính kèm biên bản đánh giá của hội đồng thanh lý trước.');
    const approval = await this.approvals.submit({ ruleCode: DISPOSE_RULE, docRef: a.code, title: `Thanh lý ${a.code}: ${a.name} · ${dto.reason}`.slice(0, 300), amount: dto.value, link: `/tai-san/${id}`, createdById: req.auth.sub, payload: { assetId: id } });
    await this.prisma.asset.update({ where: { id }, data: { state: 'DISPOSING', disposeRequestId: approval.id } });
    return { ok: true };
  }

  /** QC-12 Điều 3: anyone in a seat asks for a car; the office dispatches one, site and state-body trips first. */
  @Post('trips')
  async askTrip(@Body(body(TripDto)) dto: TripDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.length) throw new ForbiddenException('Chỉ người giữ vị trí trong Khối đặt xe.');
    if (!(Date.parse(dto.endsAt) > Date.parse(dto.startsAt))) throw new BadRequestException('Giờ về phải sau giờ đi.');
    const year = vnDay(new Date()).slice(0, 4);
    const t = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trip:${year}`}))`;
      const n = await tx.vehicleTrip.count({ where: { code: { startsWith: `LDX-${year}-` } } });
      return tx.vehicleTrip.create({ data: { code: `LDX-${year}-${String(n + 1).padStart(3, '0')}`, requesterId: req.auth.sub, purpose: dto.purpose, destination: dto.destination, projectCode: dto.projectCode || null, stateBody: dto.stateBody, startsAt: new Date(dto.startsAt), endsAt: new Date(dto.endsAt), passengers: dto.passengers } });
    });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-ADM-03'), { title: `Đặt xe ${t.code}: ${dto.destination}`, body: dto.purpose, link: '/tai-san?tab=trips' });
    return { id: t.id, code: t.code };
  }

  @Post('trips/:id/dispatch')
  @HttpCode(200)
  @Need(KEEPER)
  async dispatch(@Param('id', ParseUUIDPipe) id: string, @Body(body(DispatchDto)) dto: DispatchDto) {
    const t = await this.tripOf(id);
    if (t.state !== 'REQUESTED' && t.state !== 'ASSIGNED') throw new ConflictException('Lệnh điều xe đã xong hoặc đã huỷ.');
    const v = await this.prisma.asset.findUnique({ where: { id: dto.assetId } });
    if (!v || v.kind !== 'VEHICLE' || !['IN_STOCK', 'IN_USE'].includes(v.state)) throw new BadRequestException('Xe không sẵn sàng.');
    const clash = await this.prisma.vehicleTrip.findFirst({ where: { id: { not: id }, assetId: dto.assetId, state: 'ASSIGNED', startsAt: { lt: t.endsAt }, endsAt: { gt: t.startsAt } }, select: { code: true } });
    if (clash) throw new ConflictException(`Xe đã được điều cho ${clash.code} trùng giờ.`);
    await this.prisma.vehicleTrip.update({ where: { id }, data: { state: 'ASSIGNED', assetId: dto.assetId, driver: dto.driver, dispatchNote: dto.note ?? '' } });
    await this.notifications.notify([t.requesterId], { title: `Đã điều xe ${v.plate || v.code} cho ${t.code}`, body: `Lái xe ${dto.driver}`, link: '/tai-san?tab=trips' });
    return { ok: true };
  }

  @Post('trips/:id/reject')
  @HttpCode(200)
  @Need(KEEPER)
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body(body(RejectDto)) dto: RejectDto) {
    const t = await this.tripOf(id);
    if (t.state !== 'REQUESTED') throw new ConflictException('Lệnh điều xe không còn chờ điều.');
    await this.prisma.vehicleTrip.update({ where: { id }, data: { state: 'REJECTED', dispatchNote: dto.note } });
    await this.notifications.notify([t.requesterId], { title: `Không có xe cho ${t.code}`, body: dto.note, link: '/tai-san?tab=trips' });
    return { ok: true };
  }

  @Post('trips/:id/cancel')
  @HttpCode(200)
  async cancelTrip(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.tripOf(id);
    if (t.requesterId !== req.auth.sub) throw new ForbiddenException('Chỉ người đặt xe huỷ được.');
    if (t.state !== 'REQUESTED' && t.state !== 'ASSIGNED') throw new ConflictException('Lệnh điều xe đã xong hoặc đã huỷ.');
    await this.prisma.vehicleTrip.update({ where: { id }, data: { state: 'CANCELLED' } });
    return { ok: true };
  }

  /** The trip log: kilometres, fuel and tolls; fuel past the norm by more than 10 % is flagged. */
  @Post('trips/:id/log')
  @HttpCode(200)
  async log(@Param('id', ParseUUIDPipe) id: string, @Body(body(LogDto)) dto: LogDto, @Req() req: AuthedRequest) {
    const t = await this.tripOf(id);
    if (t.requesterId !== req.auth.sub && !can(req.auth, KEEPER)) throw new ForbiddenException('Người đặt xe hoặc hành chính ghi nhật ký hành trình.');
    if (t.state !== 'ASSIGNED') throw new ConflictException('Lệnh điều xe chưa được điều xe hoặc đã ghi nhật ký.');
    if (dto.endKm <= dto.startKm) throw new BadRequestException('Số km lúc về phải lớn hơn lúc đi.');
    const r = await this.prisma.vehicleTrip.update({ where: { id }, data: { state: 'DONE', startKm: dto.startKm, endKm: dto.endKm, fuelLiters: dto.fuelLiters, fuelCost: dto.fuelCost, otherCost: dto.otherCost ?? 0 }, include: { asset: { select: { fuelNorm: true } } } });
    const rate = per100(r);
    return { per100: rate, overNorm: rate !== null && r.asset?.fuelNorm != null && rate > Number(r.asset.fuelNorm) * FUEL_SLACK };
  }

  /** Step 4: the year's count lists every asset not yet disposed of. */
  @Post('counts/:year')
  @Need(KEEPER)
  async openCount(@Param('year', ParseIntPipe) year: number) {
    if (await this.prisma.assetCount.findUnique({ where: { year } })) throw new ConflictException(`Đã mở kiểm kê năm ${year}.`);
    const assets = await this.prisma.asset.findMany({ where: { state: { notIn: ['DISPOSED', 'LOST'] } }, select: { id: true } });
    await this.prisma.assetCount.create({ data: { year, lines: { create: assets.map((a) => ({ assetId: a.id })) } } });
    return { lines: assets.length };
  }

  @Put('counts/:year/:assetId')
  async countLine(@Param('year', ParseIntPipe) year: number, @Param('assetId', ParseUUIDPipe) assetId: string, @Body(body(CountLineDto)) dto: CountLineDto, @Req() req: AuthedRequest) {
    if (!can(req.auth, KEEPER, READER)) throw new ForbiddenException('Chỉ hành chính, kế toán kiểm kê tài sản.');
    const c = await this.prisma.assetCount.findUnique({ where: { year } });
    if (!c || c.state !== 'OPEN') throw new ConflictException('Kiểm kê không còn mở.');
    const moved = await this.prisma.assetCountLine.updateMany({ where: { countId: c.id, assetId }, data: { found: dto.found, condition: dto.condition ?? '', note: dto.note ?? '' } });
    if (!moved.count) throw new NotFoundException('Tài sản không có trong đợt kiểm kê.');
    return { ok: true };
  }

  /** Step 4: ADM-01 checks and BOD-01 approves the count; what was not found is then written off as lost. */
  @Post('counts/:year/submit')
  @HttpCode(200)
  @Need(KEEPER)
  async submitCount(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const c = await this.prisma.assetCount.findUnique({ where: { year }, include: { lines: true } });
    if (!c || c.state !== 'OPEN') throw new ConflictException('Kiểm kê không còn mở.');
    const left = c.lines.filter((l) => l.found === null).length;
    if (left) throw new BadRequestException(`Còn ${left} tài sản chưa kiểm.`);
    const missing = c.lines.filter((l) => !l.found).length;
    const approval = await this.approvals.submit({ ruleCode: COUNT_RULE, docRef: `KK-TS-${year}`, title: `Kiểm kê tài sản năm ${year}: ${c.lines.length} tài sản${missing ? `, ${missing} không tìm thấy` : ''}`, amount: 0, link: `/tai-san?tab=count&year=${year}`, createdById: req.auth.sub, payload: { year } });
    await this.prisma.assetCount.update({ where: { year }, data: { state: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  /** A disposal or a count rejected or withdrawn goes back. */
  private async catchUp() {
    const [disposing, counts] = await Promise.all([
      this.prisma.asset.findMany({ where: { state: 'DISPOSING', disposeRequestId: { not: null } }, select: { id: true, disposeRequestId: true, holderId: true } }),
      this.prisma.assetCount.findMany({ where: { state: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } }),
    ]);
    const moved = await lapsed(this.prisma, [...disposing.map((a) => a.disposeRequestId), ...counts.map((c) => c.requestId)]);
    for (const a of disposing.filter((x) => moved.has(x.disposeRequestId!))) await this.prisma.asset.update({ where: { id: a.id }, data: { state: a.holderId ? 'IN_USE' : 'IN_STOCK', disposeRequestId: null } });
    const back = counts.filter((c) => moved.has(c.requestId!)).map((c) => c.id);
    if (back.length) await this.prisma.assetCount.updateMany({ where: { id: { in: back } }, data: { state: 'OPEN' } });
  }

  private async live(id: string) {
    const a = await this.find(id);
    if (['DISPOSED', 'DISPOSING', 'LOST'].includes(a.state)) throw new ConflictException('Tài sản đã thanh lý, đang trình thanh lý hoặc đã mất.');
    return a;
  }

  private async find(id: string) {
    const a = await this.prisma.asset.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy tài sản.');
    return a;
  }

  private async tripOf(id: string) {
    const t = await this.prisma.vehicleTrip.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy lệnh điều xe.');
    return t;
  }

  private data(dto: AssetDto, code: string): Omit<Prisma.AssetUncheckedCreateInput, 'code' | 'createdById'> {
    return {
      kind: dto.kind, name: dto.name, spec: dto.spec ?? '', serial: dto.serial ?? '', purchasedOn: dto.purchasedOn ? new Date(dto.purchasedOn) : null, cost: dto.cost ?? null, purchaseId: dto.purchaseId || null,
      misaCode: dto.misaCode ?? '', departmentCode: dto.departmentCode || null, location: dto.location ?? '', plate: dto.plate ?? '', fuelNorm: dto.fuelNorm ?? null, serviceEveryDays: dto.serviceEveryDays ?? null,
      nextServiceOn: dto.nextServiceOn ? new Date(dto.nextServiceOn) : null, note: dto.note ?? '', search: searchText(code, dto.name, dto.serial, dto.plate, dto.misaCode, dto.location),
    };
  }

  private view(a: Asset) {
    return {
      id: a.id, code: a.code, kind: a.kind, name: a.name, spec: a.spec, serial: a.serial, purchasedOn: day(a.purchasedOn), cost: num(a.cost), purchaseId: a.purchaseId, misaCode: a.misaCode,
      departmentCode: a.departmentCode, holderId: a.holderId, location: a.location, state: a.state, plate: a.plate, fuelNorm: num(a.fuelNorm), serviceEveryDays: a.serviceEveryDays,
      nextServiceOn: day(a.nextServiceOn), disposeRequestId: a.disposeRequestId, note: a.note,
    };
  }

  private trip(t: VehicleTrip) {
    return {
      id: t.id, code: t.code, requesterId: t.requesterId, purpose: t.purpose, destination: t.destination, projectCode: t.projectCode, stateBody: t.stateBody, startsAt: t.startsAt, endsAt: t.endsAt,
      passengers: t.passengers, state: t.state, assetId: t.assetId, driver: t.driver, dispatchNote: t.dispatchNote, startKm: t.startKm, endKm: t.endKm, fuelLiters: num(t.fuelLiters), fuelCost: num(t.fuelCost), otherCost: num(t.otherCost),
    };
  }

  private async names(ids: (string | null)[]) {
    const set = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: set } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
