import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { param } from '../cost/control';

/** The canteen is run by the office that keeps the premises. */
const KITCHEN = 'ops.assets' as const;
/** The price of a meal HCNS sets on the canteen screen (25.000 đ on 03/12/2026); a day's own price, once set, wins. */
export const PRICE_PARAM = 'TS-SUAT-AN-DON-GIA';
export const MEAL_PRICE = 25_000;
export const mealPrice = async (prisma: Pick<PrismaService, 'parameter'>) => param(prisma, PRICE_PARAM, MEAL_PRICE);
const MONTH = /^\d{4}-\d{2}$/;

class RegistrationDto {
  @Matches(MONTH) month!: string;
  @IsIn(['STAFF', 'GUEST']) kind!: 'STAFF' | 'GUEST';
  @IsOptional() @IsUUID() userId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) guest?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(31) @IsInt({ each: true }) @Min(1, { each: true }) @Max(31, { each: true }) days?: number[];
  @IsOptional() @IsObject() dayQty?: Record<string, number>;
}

class PriceDto {
  @IsInt() @Min(1_000) @Max(1_000_000) price!: number;
}

class DayDto {
  @IsInt() @Min(0) @Max(10_000) served!: number;
  @IsInt() @Min(0) unitPrice!: number;
}

/** Meals and charge of one registration: a staff member pays each registered day at that day's price; a guest party is not charged. */
export function mealCharge(r: { kind: string; days: number[]; dayQty: Record<string, number> }, month: string, prices: Map<string, number>, base = MEAL_PRICE) {
  if (r.kind === 'GUEST') return { meals: Object.values(r.dayQty).reduce((s, n) => s + Math.max(0, Math.floor(n)), 0), amount: 0 };
  const days = [...new Set(r.days)];
  return { meals: days.length, amount: days.reduce((s, d) => s + (prices.get(`${month}-${String(d).padStart(2, '0')}`) ?? base), 0) };
}

/** SA01 and SA04-N of the Khối's HCNS app. */
@Controller('meals')
@UseGuards(AccessTokenGuard)
export class MealsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The kitchen sees every registration of the month; anyone else their own. */
  @Get(':month')
  async month(@Param('month') month: string, @Req() req: AuthedRequest) {
    if (!MONTH.test(month)) throw new BadRequestException('Tháng không hợp lệ.');
    const kitchen = can(req.auth, KITCHEN);
    const rows = await this.prisma.mealRegistration.findMany({ where: { month, ...(kitchen ? {} : { userId: req.auth.sub }) }, orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }] });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true, employeeCode: true } });
    // Stored as the department code at sign-up; people read the department's name.
    const units = new Map((await this.prisma.department.findMany({ select: { code: true, name: true } })).map((d) => [d.code, d.name]));
    const who = new Map(users.map((u) => [u.id, u]));
    const days = kitchen ? await this.prisma.mealDay.findMany({ where: { day: { gte: new Date(`${month}-01`), lt: nextMonth(month) } }, orderBy: { day: 'asc' } }) : [];
    const paid = rows.filter((r) => r.paidAt).reduce((s, r) => s + Number(r.amount), 0);
    // Meals asked for each day, staff and guests, so the kitchen sees the day's count before it records what it served.
    const asked = new Map<number, number>();
    for (const r of rows) {
      if (r.kind === 'GUEST') for (const [d, n] of Object.entries(r.dayQty as Record<string, number>)) asked.set(Number(d), (asked.get(Number(d)) ?? 0) + Number(n));
      else for (const d of r.days) asked.set(d, (asked.get(d) ?? 0) + 1);
    }
    const price = await mealPrice(this.prisma);
    const spent = days.reduce((s, d) => s + d.served * Number(d.unitPrice), 0);
    return {
      month, canRun: kitchen, mealPrice: price,
      asked: kitchen ? Object.fromEntries(asked) : {},
      rows: rows.map((r) => ({ ...r, department: units.get(r.department) ?? r.department, amount: Number(r.amount), name: r.userId ? who.get(r.userId)?.fullName ?? '' : '', code: r.userId ? who.get(r.userId)?.employeeCode ?? '' : '', mine: r.userId === req.auth.sub })),
      days: days.map((d) => ({ day: day(d.day), served: d.served, unitPrice: Number(d.unitPrice), cost: d.served * Number(d.unitPrice) })),
      totals: { registered: rows.reduce((s, r) => s + r.meals, 0), billed: rows.reduce((s, r) => s + Number(r.amount), 0), paid, unpaid: rows.filter((r) => !r.paidAt).reduce((s, r) => s + Number(r.amount), 0), served: days.reduce((s, d) => s + d.served, 0), spent, balance: paid - spent },
    };
  }

  @Post()
  async add(@Body(body(RegistrationDto)) dto: RegistrationDto, @Req() req: AuthedRequest) {
    const data = await this.shape(dto, req);
    return this.prisma.mealRegistration.create({ data: { ...data, month: dto.month, createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e, { unique: 'Người này đã đăng ký suất ăn tháng này: sửa đăng ký đã có.' }));
  }

  @Patch(':id')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(RegistrationDto)) dto: RegistrationDto, @Req() req: AuthedRequest) {
    const r = await this.own(id, req);
    if (r.paidAt) throw new ConflictException('Đã thanh toán, không sửa được.');
    return this.prisma.mealRegistration.update({ where: { id }, data: await this.shape({ ...dto, month: r.month }, req) });
  }

  @Delete(':id')
  @HttpCode(200)
  async drop(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.own(id, req);
    if (r.paidAt) throw new ConflictException('Đã thanh toán, không xoá được.');
    await this.prisma.mealRegistration.delete({ where: { id } });
    return { ok: true };
  }

  /** «Đã thanh toán» / undo: the kitchen records the money received. */
  @Post(':id/paid')
  @Need(KITCHEN)
  @HttpCode(200)
  async paid(@Param('id', ParseUUIDPipe) id: string, @Body() dto: { paid?: boolean }) {
    const r = await this.prisma.mealRegistration.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy đăng ký.');
    if (r.kind === 'GUEST') throw new BadRequestException('Suất ăn của khách không thu tiền.');
    return this.prisma.mealRegistration.update({ where: { id }, data: { paidAt: dto?.paid === false ? null : new Date() } });
  }

  /** «Suất thực phục vụ» and «Đơn giá» of a day; registrations of that month not yet paid take the new price. */
  @Put('days/:day')
  @Need(KITCHEN)
  async setDay(@Param('day') d: string, @Body(body(DayDto)) dto: DayDto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('Ngày không hợp lệ.');
    await this.prisma.mealDay.upsert({ where: { day: new Date(d) }, create: { day: new Date(d), ...dto }, update: dto });
    const month = d.slice(0, 7);
    const prices = await this.prices(month);
    for (const r of await this.prisma.mealRegistration.findMany({ where: { month, paidAt: null, kind: 'STAFF' } })) {
      await this.prisma.mealRegistration.update({ where: { id: r.id }, data: mealCharge({ ...r, dayQty: {} }, month, prices, await mealPrice(this.prisma)) });
    }
    return { ok: true };
  }

  /** «Đơn giá suất ăn»: HCNS changes it when the company changes the allowance; unpaid meals from this month on take it. */
  @Put('price')
  @Need(KITCHEN)
  async setPrice(@Body(body(PriceDto)) dto: PriceDto) {
    await this.prisma.parameter.upsert({
      where: { code: PRICE_PARAM },
      create: { code: PRICE_PARAM, name: 'Đơn giá một suất ăn', module: 'HT', valueType: 'SO_TIEN', value: String(dto.price), unit: 'đồng' },
      update: { value: String(dto.price) },
    });
    const from = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    const open = await this.prisma.mealRegistration.findMany({ where: { month: { gte: from }, paidAt: null, kind: 'STAFF' } });
    const byMonth = new Map<string, Map<string, number>>();
    for (const r of open) {
      if (!byMonth.has(r.month)) byMonth.set(r.month, await this.prices(r.month));
      await this.prisma.mealRegistration.update({ where: { id: r.id }, data: mealCharge({ ...r, dayQty: {} }, r.month, byMonth.get(r.month)!, dto.price) });
    }
    return { price: dto.price, repriced: open.length };
  }

  private async shape(dto: RegistrationDto, req: AuthedRequest) {
    const kitchen = can(req.auth, KITCHEN);
    if (dto.kind === 'GUEST') {
      if (!kitchen) throw new ForbiddenException('Chỉ Hành chính đăng ký suất ăn cho khách.');
      if (!dto.guest?.trim()) throw new BadRequestException('Ghi đoàn khách.');
    }
    const userId = dto.kind === 'GUEST' ? null : kitchen && dto.userId ? dto.userId : req.auth.sub;
    const dayQty = Object.fromEntries(Object.entries(dto.dayQty ?? {}).filter(([k, n]) => /^([1-9]|[12]\d|3[01])$/.test(k) && Number(n) > 0).map(([k, n]) => [k, Math.floor(Number(n))]));
    const charge = mealCharge({ kind: dto.kind, days: dto.days ?? [], dayQty }, dto.month, await this.prices(dto.month), await mealPrice(this.prisma));
    const seat = userId ? await this.prisma.positionHolder.findFirst({ where: { userId, endsOn: null }, select: { position: { select: { department: true } } } }) : null;
    return { kind: dto.kind, userId, guest: dto.kind === 'GUEST' ? dto.guest!.trim() : '', department: seat?.position.department ?? '', days: dto.kind === 'GUEST' ? [] : [...new Set(dto.days ?? [])].sort((a, b) => a - b), dayQty, ...charge };
  }

  private async prices(month: string) {
    const rows = await this.prisma.mealDay.findMany({ where: { day: { gte: new Date(`${month}-01`), lt: nextMonth(month) } } });
    return new Map(rows.map((r) => [day(r.day)!, Number(r.unitPrice)]));
  }

  private async own(id: string, req: AuthedRequest) {
    const r = await this.prisma.mealRegistration.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy đăng ký.');
    if (!can(req.auth, KITCHEN) && r.userId !== req.auth.sub) throw new ForbiddenException('Đăng ký của người khác.');
    return r;
  }
}

const nextMonth = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1));
