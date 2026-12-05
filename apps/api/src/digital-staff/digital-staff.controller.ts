import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DIGITAL_STAFF, type DigitalStaff } from '../catalog/digital-staff';
import { PrismaService } from '../prisma.service';
import { maxLevel, startLevel } from './state';

class StateDto {
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsIn(['L0', 'L1', 'L2']) autonomy?: string;
  @IsOptional() @IsString() @Length(0, 500) @Transform(trim) note?: string;
}

/** Phụ lục I §2.3: the owner seat answers for the staff and may stop it or lower it; only the Giám đốc Khối raises it. */
const canEdit = (auth: AuthedRequest['auth'], s: DigitalStaff) => auth.admin || holdsAny(auth, s.owner, 'HOME-BOD-01');
const canRaise = (auth: AuthedRequest['auth']) => auth.admin || holdsAny(auth, 'HOME-BOD-01');

/** QC-14: the thirteen digital staff, whether each runs and at what level, and the plan lines naming them. */
@Controller('digital-staff')
@UseGuards(AccessTokenGuard)
export class DigitalStaffController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const [lines, total, waiting, seats, states] = await Promise.all([
      this.prisma.scheduleTask.findMany({ where: { aiStaff: { not: null }, project: { active: true } }, select: { aiStaff: true, doer: true, projectCode: true, actualFinish: true, progress: true } }),
      this.prisma.scheduleTask.count({ where: { project: { active: true }, children: { none: {} }, milestone: false } }),
      this.prisma.digitalStaffWork.groupBy({ by: ['staffCode', 'status'], _count: true }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.digitalStaffState.findMany(),
    ]);
    const title = new Map(seats.map((p) => [p.code, p.title]));
    const state = new Map(states.map((s) => [s.code, s]));
    const count = (code: string | null, ...st: string[]) => waiting.filter((w) => (!code || w.staffCode === code) && st.includes(w.status)).reduce((n, w) => n + w._count, 0);
    const rows = DIGITAL_STAFF.map((s) => {
      const mine = lines.filter((l) => l.aiStaff!.split(' ')[0] === s.code);
      const whole = mine.filter((l) => l.doer === 'Nhân sự số').length;
      const st = state.get(s.code);
      return {
        ...s, ownerTitle: title.get(s.owner) ?? s.owner, maxAutonomy: maxLevel(s.autonomy),
        active: st?.active ?? true, level: st?.autonomy ?? startLevel(s.autonomy), pausedBy: st?.pausedBy ?? null, pausedAt: st?.pausedAt ?? null, note: st?.note ?? '',
        canEdit: canEdit(req.auth, s), canRaise: canRaise(req.auth),
        works: count(s.code, 'NEW', 'ACCEPTED', 'RETURNED', 'NOTHING'), toReview: count(s.code, 'NEW'),
        lines: mine.length, whole, drafts: mine.length - whole, open: mine.filter((l) => !l.actualFinish && l.progress < 100).length, projects: [...new Set(mine.map((l) => l.projectCode))].sort(),
      };
    });
    const reviewed = count(null, 'ACCEPTED', 'RETURNED');
    // Of the drafts a person looked at, how many were accepted: the trial's acceptance rate (Phụ lục I §7.3, ≥ 80%).
    return { total, rows, waiting: count(null, 'NEW'), unchangedRate: reviewed ? Math.round((count(null, 'ACCEPTED') / reviewed) * 100) : null };
  }

  @Patch(':code')
  async update(@Param('code') code: string, @Body(body(StateDto)) dto: StateDto, @Req() req: AuthedRequest) {
    const s = DIGITAL_STAFF.find((x) => x.code === code);
    if (!s) throw new NotFoundException('Không có nhân sự số này.');
    if (!canEdit(req.auth, s)) throw new ForbiddenException('Chỉ vị trí phụ trách hoặc Giám đốc Khối được dừng hay đổi mức tự chủ.');
    const now = await this.prisma.digitalStaffState.findUnique({ where: { code } });
    const current = now?.autonomy ?? startLevel(s.autonomy);
    const level = dto.autonomy ?? current;
    if (level > maxLevel(s.autonomy)) throw new BadRequestException(`Mức tự chủ tối đa của ${s.name} là ${maxLevel(s.autonomy)}.`);
    if (level > current && !canRaise(req.auth)) throw new ForbiddenException('Nâng mức tự chủ do Giám đốc Khối duyệt.');
    const active = dto.active ?? now?.active ?? true;
    const paused = active ? { pausedBy: null, pausedAt: null } : now && !now.active ? {} : { pausedBy: req.auth.name, pausedAt: new Date() };
    const data = { active, autonomy: level, ...paused, ...(dto.note !== undefined && { note: dto.note }) };
    return this.prisma.digitalStaffState.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
}
