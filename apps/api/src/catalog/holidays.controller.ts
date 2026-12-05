import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { ScheduleService } from '../schedule/schedule.service';

class CreateHoliday {
  @IsDateString({ strict: true }) day!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
}

class UpdateHoliday {
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Days off on every site. Every plan counts working days without them, so each change reschedules the plans. */
@Controller('holidays')
export class HolidaysController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  list(@Query() q: ListQuery) {
    const year = /^\d{4}$/.test(q.year ?? '') ? Number(q.year) : null;
    const where = {
      ...(year && { day: { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) } }),
      ...(q.q?.trim() && { name: { contains: q.q.trim(), mode: 'insensitive' as const } }),
    };
    return paged(this.prisma.holiday.findMany({ where, ...pageArgs(q, ['day', 'name'], 'day:asc', 'day') }), this.prisma.holiday.count({ where }));
  }

  @Post()
  @Need('catalog.holidays')
  async create(@Body(body(CreateHoliday)) dto: CreateHoliday) {
    const made = await this.prisma.holiday.create({ data: { day: new Date(dto.day.slice(0, 10)), name: dto.name } }).catch((e) => friendlyWriteError(e, { unique: 'Ngày này đã có trong danh sách.' }));
    await this.reschedule();
    return made;
  }

  @Patch(':day')
  @Need('catalog.holidays')
  update(@Param('day') day: string, @Body(body(UpdateHoliday)) dto: UpdateHoliday) {
    if (!DAY.test(day)) throw new BadRequestException('Ngày không hợp lệ.');
    return this.prisma.holiday.update({ where: { day: new Date(day) }, data: { name: dto.name } }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':day')
  @Need('catalog.holidays')
  async remove(@Param('day') day: string) {
    if (!DAY.test(day)) throw new BadRequestException('Ngày không hợp lệ.');
    await this.prisma.holiday.delete({ where: { day: new Date(day) } }).catch((e) => friendlyWriteError(e));
    await this.reschedule();
    return { ok: true };
  }

  // shortcut: reschedules every plan in turn, fine for a handful of projects; queue it if there are hundreds.
  private async reschedule() {
    const projects = await this.prisma.scheduleTask.findMany({ distinct: ['projectCode'], select: { projectCode: true } });
    for (const p of projects) await this.plans.recalc(p.projectCode);
  }
}
