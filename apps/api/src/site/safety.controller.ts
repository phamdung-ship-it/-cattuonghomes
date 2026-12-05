import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { IncidentSeverity, SafetyIncident } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { SIGNER } from './site-logs.controller';

/** Stand-in for the Khối's weekly safety and environment checklist until it is handed over; replace these rows with it. */
export const SAFETY_CHECKLIST = [
  { code: 'RAO', name: 'Lan can, rào chắn, biển báo' },
  { code: 'GIAN', name: 'Giàn giáo, sàn công tác' },
  { code: 'DIEN', name: 'Điện thi công' },
  { code: 'PCCC', name: 'Phòng cháy chữa cháy' },
  { code: 'BHLD', name: 'Bảo hộ cá nhân' },
  { code: 'VS', name: 'Vệ sinh, môi trường' },
  { code: 'RAC', name: 'Rác thải, phế liệu' },
  { code: 'ON', name: 'Tiếng ồn, bụi' },
  { code: 'MAY', name: 'Máy móc có kiểm định' },
  { code: 'CAO', name: 'Làm việc trên cao' },
] as const;
const ITEMS = SAFETY_CHECKLIST.map((i) => i.code);
const SEVERITIES = ['MINOR', 'MODERATE', 'SEVERE'] as const;
/** Weeks back the schedule looks for a missed check. */
const WEEKS = 8;

/** Monday of the week a day falls in. */
export const weekOf = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

class CheckFields {
  @IsOptional() @IsArray() @ArrayMaxSize(ITEMS.length) @IsIn(ITEMS, { each: true }) failed?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class CreateCheck extends CheckFields {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) lotCode!: string;
  @IsOptional() @IsDateString() checkedOn?: string;
}

class CreateIncident {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) lotCode!: string;
  @IsDateString() occurredOn!: string;
  @IsIn(SEVERITIES) severity!: IncidentSeverity;
  @Transform(lines) @IsString() @Length(1, 4000) description!: string;
}

class StopDto {
  @IsIn(['issue', 'discard', 'lift']) action!: 'issue' | 'discard' | 'lift';
}

const link = (project: string) => `/an-toan?project=${project}`;

/** CL-07: weekly safety checks of every started lot, incidents, and the stop-work orders severe ones raise. */
@Controller('safety')
export class SafetyController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('checklist')
  @UseGuards(AccessTokenGuard)
  checklist() {
    return SAFETY_CHECKLIST;
  }

  /** Each started lot owes one check a week; a week past without one is missed. */
  @Get()
  @UseGuards(AccessTokenGuard)
  async overview(@Query('project') project: string) {
    const today = vnDay(new Date());
    const thisWeek = weekOf(today);
    const [lots, checks, incidents] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: project ?? '', startOrderedOn: { not: null } }, select: { code: true, name: true, startOrderedOn: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.safetyCheck.findMany({ where: { projectCode: project ?? '' }, orderBy: { weekOf: 'desc' } }),
      this.prisma.safetyIncident.findMany({ where: { projectCode: project ?? '' }, orderBy: { number: 'desc' } }),
    ]);
    const ids = [...new Set([...checks, ...incidents].map((r) => r.createdById))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const done = new Set(checks.map((c) => `${c.lotCode}/${day(c.weekOf)}`));
    const schedule = lots.map((l) => {
      const first = [weekOf(day(l.startOrderedOn)!), addDays(thisWeek, -7 * (WEEKS - 1))].sort()[1]!;
      const missed: string[] = [];
      for (let w = first; w < thisWeek; w = addDays(w, 7)) if (!done.has(`${l.code}/${w}`)) missed.push(w);
      return { code: l.code, name: l.name, checked: done.has(`${l.code}/${thisWeek}`), missed };
    });
    return {
      today, weekOf: thisWeek, weekEnd: addDays(thisWeek, 6), schedule,
      checks: checks.map((c) => ({ ...c, weekOf: day(c.weekOf)!, checkedOn: day(c.checkedOn)!, createdBy: people.get(c.createdById) ?? '' })),
      incidents: incidents.map((i) => ({ ...i, occurredOn: day(i.occurredOn)!, createdBy: people.get(i.createdById) ?? '' })),
    };
  }

  @Post('checks')
  @Need('pm.site')
  async createCheck(@Body(body(CreateCheck)) dto: CreateCheck, @Req() req: AuthedRequest) {
    const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.lotCode } } });
    if (!lot) throw new BadRequestException('Gói không có trong dự án.');
    const on = dto.checkedOn ?? vnDay(new Date());
    if (on > vnDay(new Date())) throw new BadRequestException('Ngày kiểm tra chưa tới.');
    return this.prisma.safetyCheck.create({
      data: { projectCode: dto.projectCode, lotCode: dto.lotCode, weekOf: new Date(weekOf(on)), checkedOn: new Date(on), failed: dto.failed ?? [], note: dto.note ?? '', createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Gói đã có kết quả kiểm tra tuần này; mở kết quả đã ghi để sửa.' }));
  }

  @Patch('checks/:id')
  @Need('pm.site')
  async updateCheck(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckFields)) dto: CheckFields) {
    if (!(await this.prisma.safetyCheck.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy kết quả kiểm tra.');
    return this.prisma.safetyCheck.update({ where: { id }, data: dto });
  }

  @Delete('checks/:id')
  @Need('pm.site')
  async removeCheck(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.safetyCheck.delete({ where: { id } }).catch((e) => friendlyWriteError(e, {}));
    return { ok: true };
  }

  /** A severe incident drafts a stop-work order at once; the supervisor seat decides whether it goes out. */
  @Post('incidents')
  @Need('pm.site')
  async createIncident(@Body(body(CreateIncident)) dto: CreateIncident, @Req() req: AuthedRequest) {
    if (!(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    if (dto.occurredOn > vnDay(new Date())) throw new BadRequestException('Ngày xảy ra chưa tới.');
    const last = await this.prisma.safetyIncident.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const severe = dto.severity === 'SEVERE';
    const made = await this.prisma.safetyIncident.create({
      data: { projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, lotCode: dto.lotCode, occurredOn: new Date(dto.occurredOn), severity: dto.severity, description: dto.description, stopStatus: severe ? 'DRAFT' : null, createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có sự cố khác cùng số; gửi lại.', inUse: 'Không tìm thấy dự án.' }));
    if (severe) await this.tell(made, (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== req.auth.sub), 'nghiêm trọng: có dự thảo lệnh dừng thi công chờ phát hành');
    return made;
  }

  @Delete('incidents/:id')
  @Need('pm.site')
  async removeIncident(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.stopStatus === 'ISSUED' || cur.stopStatus === 'LIFTED') throw new ConflictException('Sự cố đã có lệnh dừng thi công phát hành, không xoá được.');
    await this.prisma.safetyIncident.delete({ where: { id } });
    return { ok: true };
  }

  @Post('incidents/:id/stop')
  @Need('pm.site.sign')
  async stop(@Param('id', ParseUUIDPipe) id: string, @Body(body(StopDto)) dto: StopDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    const from = dto.action === 'lift' ? 'ISSUED' : 'DRAFT';
    if (cur.stopStatus !== from) throw new ConflictException(from === 'DRAFT' ? 'Không có dự thảo lệnh dừng thi công.' : 'Không có lệnh dừng thi công đang hiệu lực.');
    const now = new Date();
    const data = dto.action === 'issue' ? { stopStatus: 'ISSUED' as const, stopIssuedAt: now, stopIssuedBy: req.auth.sub }
      : dto.action === 'lift' ? { stopStatus: 'LIFTED' as const, stopLiftedAt: now, stopLiftedBy: req.auth.sub }
      : { stopStatus: 'DISCARDED' as const };
    const saved = await this.prisma.safetyIncident.update({ where: { id }, data });
    if (dto.action !== 'discard') {
      const site = await this.notifications.holdersWith('pm.site');
      await this.tell(saved, site.filter((u) => u !== req.auth.sub), dto.action === 'issue' ? `: đã phát lệnh dừng thi công gói ${saved.lotCode}` : `: đã dỡ lệnh dừng thi công gói ${saved.lotCode}`);
    }
    return saved;
  }

  private async tell(i: SafetyIncident, users: string[], what: string) {
    await this.notifications.notify(users, { title: `Sự cố số ${i.number} · ${i.lotCode} ${what}`, body: i.description.slice(0, 200), link: link(i.projectCode) });
  }

  private async find(id: string) {
    const cur = await this.prisma.safetyIncident.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy sự cố.');
    return cur;
  }
}
