import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumberString, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { Prisma } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { legalSetting, today } from './common';
import { CYCLES, periodsToOpen, plusDays, scheduleError, type Schedule } from './calendar';
import { ensurePeriods, periodKey } from './compliance';
import { ACTIVATION_OPS, AREAS, BASIS_KINDS, CHANNELS, EVIDENCE_KINDS, SEVERITY } from './duties';
import { EVENT_KINDS, OBJECT_KINDS } from './events';

export const RECORD_KINDS: Record<string, string> = { LICENSE: 'Giấy phép', CERTIFICATE: 'Chứng chỉ năng lực', REGISTRATION: 'Đăng ký doanh nghiệp', RULE: 'Nội quy, quy chế đã đăng ký', SEAL: 'Con dấu', OTHER: 'Khác' };
export const DUTY_KINDS: Record<string, string> = { REPORT: 'Báo cáo', RENEWAL: 'Gia hạn', DISCLOSURE: 'Công bố thông tin', OTHER: 'Nghĩa vụ khác' };
export const RECURRENCE: Record<string, string> = CYCLES;
const LAW_STATUS: Record<string, string> = { NEW: 'Mới ghi nhận', ASSESSING: 'Đang rà soát ảnh hưởng', DONE: 'Đã xử lý', NO_IMPACT: 'Không ảnh hưởng' };

class RecordDto {
  @IsIn(Object.keys(RECORD_KINDS)) kind!: string;
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsOptional() @IsString() entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) expiresOn?: string | null;
  @IsOptional() @IsString() @Length(1, 40) ownerSeat?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) keeper?: string;
  @IsOptional() @IsBoolean() revoked?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class ScheduleDto {
  @IsOptional() @IsString() @Length(0, 20) code?: string;
  @IsIn(Object.keys(CYCLES)) cycle!: Schedule['cycle'];
  @IsOptional() @IsDateString({ strict: true }) fixedDate?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(31) dueDay?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(24) monthsAfter?: number | null;
  @IsOptional() @IsInt() @Min(-60) @Max(366) daysAfter?: number | null;
  @IsOptional() @IsDateString({ strict: true }) from?: string | null;
  @IsOptional() @IsDateString({ strict: true }) to?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsInt({ each: true }) @Min(1, { each: true }) @Max(365, { each: true }) remindBefore?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(90) internalLeadDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsInt({ each: true }) @Min(1, { each: true }) @Max(12, { each: true }) onlyPeriods?: number[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) formName?: string;
}

class ChecklistDto {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsIn(Object.keys(EVIDENCE_KINDS)) evidenceKind!: string;
  @IsBoolean() required!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) checkRule?: string;
}

class BasisRefDto {
  @IsUUID() lawId!: string;
  @IsOptional() @IsUUID() provisionId?: string | null;
}

class ActivationDto {
  @IsString() @Length(1, 60) field!: string;
  @IsIn(Object.keys(ACTIVATION_OPS)) op!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) value?: string;
}

class DutyDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsIn(Object.keys(DUTY_KINDS)) kind!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) authority?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsIn(Object.keys(RECURRENCE)) recurrence!: string;
  /** Required without schedules; with schedules the first due date is computed. */
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
  @IsOptional() @IsString() @Length(1, 40) ownerSeat?: string;
  @IsOptional() @IsUUID() recordId?: string | null;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsOptional() @IsIn(Object.keys(BASIS_KINDS)) basisKind?: string;
  @IsOptional() @IsIn(Object.keys(AREAS)) area?: string;
  @IsOptional() @IsIn(Object.keys(SEVERITY)) severity?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) internalLeadDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsInt({ each: true }) @Min(1, { each: true }) @Max(365, { each: true }) remindBefore?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(20) maxReminders?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) receiver?: string;
  @IsOptional() @IsIn(['', ...Object.keys(CHANNELS)]) channel?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) formName?: string;
  @IsOptional() @IsBoolean() receiptRequired?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ScheduleDto) schedules?: ScheduleDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => ChecklistDto) checklist?: ChecklistDto[];
  @IsOptional() @IsIn([null, ...Object.keys(OBJECT_KINDS)]) objectKind?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsIn(Object.keys(EVENT_KINDS), { each: true }) triggerEvents?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @Length(1, 40, { each: true }) entityCodes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) objectIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ActivationDto) activation?: ActivationDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BasisRefDto) basisRefs?: BasisRefDto[];
  @IsOptional() @IsString() @Length(0, 40) escalationSeat?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) reminderSubject?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) reminderBody?: string;
}

class DoneDto {
  @IsDateString({ strict: true }) doneOn!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  /** A renewal sets the licence's new expiry. */
  @IsOptional() @IsDateString({ strict: true }) newExpiry?: string;
}

class LawDto {
  @Transform(trim) @IsString() @Length(3, 400) title!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 20_000) summary?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) impact?: string;
  @IsOptional() @IsIn(Object.keys(LAW_STATUS)) status?: string;
}

class LawAiDto {
  @IsString() @Length(50, 200_000) text!: string;
}

class LawTaskDto {
  @IsString() @Length(1, 40) ownerSeat!: string;
  @Transform(lines) @IsString() @Length(3, 2000) content!: string;
  @IsDateString({ strict: true }) dueOn!: string;
}

class TaskDoneDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class SettingDto {
  @IsOptional() @IsNumberString({ no_symbols: true }) reviewFrom?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) reviewDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) complexDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) assessDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(90) planDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(180) lessonsDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(180) noticeDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsInt({ each: true }) @Min(-30, { each: true }) @Max(180, { each: true }) reminderDays?: number[];
  @IsOptional() @Transform(trim) @IsString() @Length(5, 200) reminderSubject?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(10, 4000) reminderBody?: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/** Next due date of a recurring duty, same day of the month. */
export function rollDue(due: string, recurrence: string): string | null {
  if (recurrence === 'WEEKLY') return plusDays(due, 7);
  const months = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 }[recurrence];
  if (!months) return null;
  const [y, m, d] = due.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export const eventOnly = (s: Schedule[]) => s.length > 0 && s.every((x) => x.cycle === 'IRREGULAR');

export const expiryState = (expiresOn: string | null, t: string, notice: number) => (!expiresOn ? 'none' : expiresOn < t ? 'expired' : expiresOn <= addDays(t, notice) ? 'soon' : 'ok');

/**
 * LG-03: the Khối's licences, certificates, registrations, internal rules and seals; the compliance calendar of reports,
 * renewals and disclosures; and new legal texts whose impact Pháp chế assesses and hands out as review tasks.
 */
@Controller('legal')
export class LegalRecordsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get('settings')
  @Need('legal.view')
  settings() {
    return legalSetting(this.prisma);
  }

  /** ADM-01 runs Pháp chế; the numbers are the documents' proposals until the Khối confirms them. */
  @Put('settings')
  @Need('legal.templates')
  async saveSettings(@Body(body(SettingDto)) dto: SettingDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes('HOME-ADM-01') && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp sửa thông số Pháp chế.');
    await legalSetting(this.prisma);
    return this.prisma.legalSetting.update({ where: { id: 1 }, data: dto });
  }

  @Get('records')
  @Need('legal.view')
  async records(@Req() req: AuthedRequest) {
    const s = await legalSetting(this.prisma);
    const t = today();
    const rows = await this.prisma.legalRecord.findMany({ orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }] });
    const entities = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    const seats = await this.seatTitles();
    return {
      canEdit: can(req.auth, 'legal.records'), kinds: RECORD_KINDS,
      items: rows.map((r) => ({
        ...r, issuedOn: day(r.issuedOn), expiresOn: day(r.expiresOn), kindLabel: RECORD_KINDS[r.kind] ?? r.kind, entity: r.entityCode ? entities.get(r.entityCode) ?? r.entityCode : null,
        owner: seats.get(r.ownerSeat) ?? r.ownerSeat, state: r.revoked ? 'revoked' : expiryState(day(r.expiresOn), t, s.noticeDays),
      })),
    };
  }

  @Post('records')
  @Need('legal.records')
  async createRecord(@Body(body(RecordDto)) dto: RecordDto) {
    await this.checkSeat(dto.ownerSeat);
    return this.prisma.legalRecord.create({ data: { ...dto, entityCode: dto.entityCode || null, issuedOn: date(dto.issuedOn), expiresOn: date(dto.expiresOn) } }).catch((e) => friendlyWriteError(e));
  }

  @Patch('records/:id')
  @Need('legal.records')
  async updateRecord(@Param('id', ParseUUIDPipe) id: string, @Body(body(RecordDto)) dto: RecordDto) {
    await this.checkSeat(dto.ownerSeat);
    return this.prisma.legalRecord.update({ where: { id }, data: { ...dto, entityCode: dto.entityCode || null, issuedOn: date(dto.issuedOn), expiresOn: date(dto.expiresOn) } }).catch((e) => friendlyWriteError(e));
  }

  @Delete('records/:id')
  @Need('legal.records')
  async removeRecord(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.legalRecord.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Open to everyone: a duty's owner outside Pháp chế (Kế toán trưởng's reports) sees and closes their own. */
  @Get('duties')
  @UseGuards(AccessTokenGuard)
  async duties(@Req() req: AuthedRequest) {
    const s = await legalSetting(this.prisma);
    const t = today();
    const rows = await this.prisma.complianceTask.findMany({
      where: can(req.auth, 'legal.view') ? {} : { ownerSeat: { in: req.auth.positions } },
      include: { _count: { select: { checklist: true } } },
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'first' } }, { dueOn: 'asc' }],
    });
    const open = await this.prisma.compliancePeriod.groupBy({ by: ['taskId'], where: { status: { in: ['OPEN', 'NEEDS_INFO'] }, task: { schedules: { array_contains: [{ cycle: 'IRREGULAR' }] } } }, _min: { dueOn: true } });
    const openDue = new Map(open.map((o) => [o.taskId, day(o._min.dueOn)!]));
    const positions = await this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true, department: true, unit: { select: { name: true } } }, orderBy: { sortOrder: 'asc' } });
    // CTG One «Đầu mối»: the unit and the title in it; a seat is exactly one title of one unit.
    const seats = new Map(positions.map((p) => [p.code, `${p.unit.name} · ${p.title}`]));
    const records = new Map((await this.prisma.legalRecord.findMany({ select: { id: true, name: true } })).map((r) => [r.id, r.name]));
    const entities = new Map((await this.prisma.legalEntity.findMany({ select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return {
      canEdit: can(req.auth, 'legal.records'), canApprove: req.auth.positions.includes('HOME-ADM-01') || !!req.auth.admin,
      kinds: DUTY_KINDS, recurrence: RECURRENCE, basisKinds: BASIS_KINDS, areas: AREAS, severity: SEVERITY, evidenceKinds: EVIDENCE_KINDS, channels: CHANNELS, eventKinds: EVENT_KINDS, objectKinds: OBJECT_KINDS, activationOps: ACTIVATION_OPS,
      units: [...new Map(positions.map((p) => [p.department, p.unit.name]))].map(([value, label]) => ({ value, label })),
      positions: positions.map((p) => ({ value: p.code, label: p.title, unit: p.department })),
      items: rows.map(({ _count, ...r }) => {
        const due = day(r.dueOn)!;
        const schedules = (r.schedules as unknown as Schedule[]) ?? [];
        const events = eventOnly(schedules);
        return {
          ...r, dueOn: due, kindLabel: DUTY_KINDS[r.kind] ?? r.kind, owner: seats.get(r.ownerSeat) ?? r.ownerSeat,
          recurrenceLabel: schedules.length ? [...new Set(schedules.map((x) => CYCLES[x.cycle]))].join(', ') : RECURRENCE[r.recurrence] ?? r.recurrence,
          basisLabel: BASIS_KINDS[r.basisKind] ?? r.basisKind, areaLabel: AREAS[r.area] ?? r.area, severityLabel: SEVERITY[r.severity] ?? r.severity,
          entity: r.entityCode ? entities.get(r.entityCode) ?? r.entityCode : null, record: r.recordId ? records.get(r.recordId) ?? null : null, checklistCount: _count.checklist,
          eventOnly: events, state: r.closedAt ? 'closed' : !r.approvedAt ? 'pending' : r.pausedAt ? 'paused' : events ? (openDue.has(r.id) ? expiryState(openDue.get(r.id)!, t, Math.min(s.noticeDays, 30)) : 'ok') : expiryState(due, t, Math.min(s.noticeDays, 30)),
        };
      }),
    };
  }

  @Post('duties')
  @Need('legal.records')
  async createDuty(@Body(body(DutyDto)) dto: DutyDto, @Req() req: AuthedRequest) {
    await this.checkSeat(dto.ownerSeat);
    await this.checkSeat(dto.escalationSeat ?? undefined);
    // Spec v3 §6.2: a duty runs only once the head of Pháp chế approves it; the head's own entries need no second step.
    const head = req.auth.positions.includes('HOME-ADM-01');
    const { checklist, ...rest } = dto;
    const r = await this.prisma.complianceTask
      .create({
        data: {
          ...this.dutyData(rest), basisRefs: (await this.basisRefs(dto.basisRefs)) as never, code: await nextCode(this.prisma.complianceTask as never, 'NV'),
          ...(checklist && { checklist: { create: checklist.map((c, ord) => ({ ...c, ord, checkRule: c.checkRule ?? '' })) } }),
          ...(head ? { approvedAt: new Date(), approvedById: req.auth.sub } : {}),
        },
      })
      .catch((e) => friendlyWriteError(e));
    if (head) await ensurePeriods(this.prisma, new Date(), r.id);
    return r;
  }

  @Patch('duties/:id')
  @Need('legal.records')
  async updateDuty(@Param('id', ParseUUIDPipe) id: string, @Body(body(DutyDto)) dto: DutyDto, @Req() req: AuthedRequest) {
    await this.checkSeat(dto.ownerSeat);
    await this.checkSeat(dto.escalationSeat ?? undefined);
    await this.basisRefs(dto.basisRefs);
    const cur = await this.prisma.complianceTask.findUnique({ where: { id }, include: { checklist: { orderBy: { ord: 'asc' } } } });
    if (!cur) throw new NotFoundException('Không tìm thấy nghĩa vụ.');
    this.dutyData(dto);
    // CTG One versions: an approved duty keeps running as it is; the change waits as the next version for the head.
    if (cur.approvedAt && !req.auth.positions.includes('HOME-ADM-01') && !req.auth.admin) {
      await this.prisma.complianceTask.update({ where: { id }, data: { pendingVersion: { ...dto, by: req.auth.sub, at: new Date().toISOString() } as never } });
      return { id, pending: true };
    }
    return this.applyDuty(id, dto, cur.approvedAt ? req.auth.sub : null);
  }

  /** «Duyệt phiên bản mới»: the head applies the waiting version; the replaced one goes to the history. */
  @Post('duties/:id/version/approve')
  @HttpCode(200)
  @Need('legal.records')
  async approveVersion(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes('HOME-ADM-01') && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp duyệt phiên bản nghĩa vụ.');
    const cur = await this.prisma.complianceTask.findUnique({ where: { id } });
    if (!cur?.pendingVersion) throw new ConflictException('Không có phiên bản mới chờ duyệt.');
    const { by, at: _at, ...dto } = cur.pendingVersion as unknown as DutyDto & { by: string; at: string };
    if (by === req.auth.sub) throw new ForbiddenException('Người soạn phiên bản không tự duyệt.');
    return this.applyDuty(id, (await body(DutyDto).transform(dto, { type: 'body', metatype: DutyDto })) as DutyDto, req.auth.sub);
  }

  @Post('duties/:id/version/discard')
  @HttpCode(200)
  @Need('legal.records')
  async discardVersion(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.complianceTask.update({ where: { id }, data: { pendingVersion: Prisma.DbNull } });
    return { ok: true };
  }

  private async applyDuty(id: string, dto: DutyDto, versionBy: string | null) {
    const { checklist, ...rest } = dto;
    const refs = await this.basisRefs(dto.basisRefs);
    const before = versionBy ? await this.prisma.complianceTask.findUnique({ where: { id }, include: { checklist: { orderBy: { ord: 'asc' } } } }) : null;
    const r = await this.prisma.$transaction(async (tx) => {
      if (checklist) {
        // Components already filed or checked keep their row (by name) so the period history stays attached.
        const old = await tx.complianceChecklistItem.findMany({ where: { taskId: id } });
        const keep = new Set<string>();
        for (const [ord, c] of checklist.entries()) {
          const hit = old.find((o) => o.name === c.name && !keep.has(o.id));
          if (hit) { keep.add(hit.id); await tx.complianceChecklistItem.update({ where: { id: hit.id }, data: { ...c, ord, checkRule: c.checkRule ?? '' } }); }
          else await tx.complianceChecklistItem.create({ data: { ...c, ord, checkRule: c.checkRule ?? '', taskId: id } });
        }
        await tx.complianceChecklistItem.deleteMany({ where: { taskId: id, id: { notIn: [...keep] }, submissions: { none: {} }, checks: { none: {} } } });
      }
      const { history, pendingVersion: _p, periods: _x, ...snapshot } = (before ?? {}) as Record<string, unknown>;
      return tx.complianceTask.update({
        where: { id },
        data: {
          ...this.dutyData(rest), ...(refs && { basisRefs: refs as never }), pendingVersion: Prisma.DbNull,
          ...(before && { versionNo: before.versionNo + 1, history: [...((history as unknown[]) ?? []), { versionNo: before.versionNo, at: new Date().toISOString(), by: versionBy, content: snapshot }] as never }),
        },
      });
    }).catch((e) => friendlyWriteError(e));
    if (r.approvedAt) await ensurePeriods(this.prisma, new Date(), id);
    return r;
  }

  /** The proof goes on the duty's files; a recurring duty moves to its next period, a one-off closes. */
  @Post('duties/:id/done')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async dutyDone(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoneDto)) dto: DoneDto, @Req() req: AuthedRequest) {
    const d = await this.prisma.complianceTask.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Không tìm thấy nghĩa vụ.');
    if (d.closedAt) throw new ConflictException('Nghĩa vụ này đã đóng.');
    // Spec v3 §6.2: the owner files a period with its receipt (Minh chứng & kết quả); only Pháp chế closes one outright.
    if (!can(req.auth, 'legal.records')) throw new ForbiddenException('Nộp biên nhận của kỳ ở màn «Minh chứng & kết quả»; Pháp chế kiểm tra rồi mới đóng kỳ.');
    const due = day(d.dueOn)!;
    const next = rollDue(due, d.recurrence);
    const done = [...(d.done as unknown as object[]), { dueOn: due, doneOn: dto.doneOn, note: dto.note ?? '', by: req.auth.sub }];
    const tx: Prisma.PrismaPromise<unknown>[] = [
      this.prisma.complianceTask.update({ where: { id }, data: { done: done as Prisma.InputJsonValue, ...(next ? { dueOn: new Date(next) } : { closedAt: new Date() }) } }),
    ];
    tx.push(
      this.prisma.compliancePeriod.upsert({
        where: { taskId_periodKey: { taskId: id, periodKey: periodKey(due, d.recurrence) } },
        create: { taskId: id, periodKey: periodKey(due, d.recurrence), dueOn: new Date(due), status: 'ACCEPTED', submittedOn: new Date(dto.doneOn), note: dto.note ?? '', submittedById: req.auth.sub, reviewedById: req.auth.sub, reviewedAt: new Date() },
        update: { status: 'ACCEPTED', submittedOn: new Date(dto.doneOn), reviewedById: req.auth.sub, reviewedAt: new Date() },
      }),
    );
    if (dto.newExpiry && d.recordId) tx.push(this.prisma.legalRecord.update({ where: { id: d.recordId }, data: { expiresOn: new Date(dto.newExpiry) } }));
    await this.prisma.$transaction(tx);
    return { ok: true, next };
  }

  @Get('law-changes')
  @Need('legal.view')
  async laws(@Req() req: AuthedRequest) {
    const t = today();
    const rows = await this.prisma.lawChange.findMany({ include: { tasks: { orderBy: { dueOn: 'asc' } } }, orderBy: [{ createdAt: 'desc' }] });
    const seats = await this.seatTitles();
    return {
      canEdit: can(req.auth, 'legal.records'), status: LAW_STATUS, ai: this.reader.configured(),
      items: rows.map((r) => ({
        ...r, issuedOn: day(r.issuedOn), effectiveOn: day(r.effectiveOn), statusLabel: LAW_STATUS[r.status] ?? r.status,
        tasks: r.tasks.map((k) => ({ ...k, dueOn: day(k.dueOn)!, owner: seats.get(k.ownerSeat) ?? k.ownerSeat, late: !k.doneAt && day(k.dueOn)! < t })),
      })),
    };
  }

  @Post('law-changes')
  @Need('legal.records')
  createLaw(@Body(body(LawDto)) dto: LawDto, @Req() req: AuthedRequest) {
    return this.prisma.lawChange.create({ data: { ...dto, issuedOn: date(dto.issuedOn), effectiveOn: date(dto.effectiveOn), createdById: req.auth.sub } });
  }

  @Patch('law-changes/:id')
  @Need('legal.records')
  updateLaw(@Param('id', ParseUUIDPipe) id: string, @Body(body(LawDto)) dto: LawDto) {
    return this.prisma.lawChange.update({ where: { id }, data: { ...dto, issuedOn: date(dto.issuedOn), effectiveOn: date(dto.effectiveOn) } }).catch((e) => friendlyWriteError(e));
  }

  @Delete('law-changes/:id')
  @Need('legal.records')
  async removeLaw(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.lawChange.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** AI-07 «tóm tắt văn bản mới»: a summary and the likely impact, for Pháp chế to edit; nothing is saved here. */
  @Post('law-changes/ai-summary')
  @HttpCode(200)
  @Need('legal.records')
  async lawAi(@Body(body(LawAiDto)) dto: LawAiDto) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI tóm tắt.');
    const a = await this.reader.brief({
      job: 'Summarise a new Vietnamese legal text for the legal officer of a residential real-estate developer (investor, social housing, sales, construction contracts, land). Plain Vietnamese.',
      facts: dto.text.slice(0, 80_000),
      sections: [
        { key: 'title', ask: 'the text\'s type, number and title in one line.' },
        { key: 'summary', ask: 'what changes, 5–10 lines starting with «- ».' },
        { key: 'impact', ask: 'what the developer must review or change (contracts, sales, licences, reports), lines starting with «- »; «Không thấy ảnh hưởng» if none.' },
        { key: 'effective', ask: 'the effective date as yyyy-mm-dd, or empty.' },
      ],
    });
    return { title: a.title ?? '', summary: a.summary ?? '', impact: a.impact ?? '', effectiveOn: /^\d{4}-\d{2}-\d{2}$/.test(a.effective ?? '') ? a.effective : null };
  }

  @Post('law-changes/:id/tasks')
  @Need('legal.records')
  async addTask(@Param('id', ParseUUIDPipe) id: string, @Body(body(LawTaskDto)) dto: LawTaskDto) {
    const law = await this.prisma.lawChange.findUnique({ where: { id } });
    if (!law) throw new NotFoundException('Không tìm thấy văn bản.');
    await this.checkSeat(dto.ownerSeat);
    const task = await this.prisma.lawChangeTask.create({ data: { lawChangeId: id, ownerSeat: dto.ownerSeat, content: dto.content, dueOn: new Date(dto.dueOn) } });
    if (law.status === 'NEW') await this.prisma.lawChange.update({ where: { id }, data: { status: 'ASSESSING' } });
    await this.notifications.notify(await holdersOf(this.prisma, dto.ownerSeat), { title: `Rà soát theo văn bản mới: ${law.title}`.slice(0, 200), body: dto.content.slice(0, 200), link: '/ho-so-phap-ly?tab=viec' });
    return task;
  }

  @Delete('law-tasks/:id')
  @Need('legal.records')
  async removeTask(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.lawChangeTask.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** The review tasks handed to the caller's seats; open to everyone, since any department may get one. */
  @Get('law-tasks/mine')
  @UseGuards(AccessTokenGuard)
  async myTasks(@Req() req: AuthedRequest) {
    const rows = await this.prisma.lawChangeTask.findMany({ where: { ownerSeat: { in: req.auth.positions } }, include: { lawChange: { select: { title: true, number: true, summary: true, impact: true } } }, orderBy: [{ doneAt: { sort: 'desc', nulls: 'first' } }, { dueOn: 'asc' }] });
    const t = today();
    return rows.map((k) => ({ ...k, dueOn: day(k.dueOn)!, late: !k.doneAt && day(k.dueOn)! < t }));
  }

  @Post('law-tasks/:id/done')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async taskDone(@Param('id', ParseUUIDPipe) id: string, @Body(body(TaskDoneDto)) dto: TaskDoneDto, @Req() req: AuthedRequest) {
    const k = await this.prisma.lawChangeTask.findUnique({ where: { id } });
    if (!k) throw new NotFoundException('Không tìm thấy việc.');
    if (!req.auth.positions.includes(k.ownerSeat) && !can(req.auth, 'legal.records')) throw new ForbiddenException('Việc này giao cho vị trí khác.');
    if (k.doneAt) throw new ConflictException('Việc đã xong.');
    const updated = await this.prisma.lawChangeTask.update({ where: { id }, data: { doneAt: new Date(), doneNote: dto.note ?? '' } });
    if (!(await this.prisma.lawChangeTask.count({ where: { lawChangeId: k.lawChangeId, doneAt: null } }))) await this.prisma.lawChange.update({ where: { id: k.lawChangeId }, data: { status: 'DONE' } });
    return updated;
  }

  private dutyData(dto: Omit<DutyDto, 'checklist'>) {
    const schedules = (dto.schedules ?? []).map((x, i) => ({ ...x, code: (x.code || `L${i + 1}`).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || `L${i + 1}` }));
    for (const [i, x] of schedules.entries()) {
      const err = scheduleError(x, i + 1);
      if (err) throw new BadRequestException(err);
    }
    if (dto.triggerEvents?.length && !schedules.some((x) => x.cycle === 'IRREGULAR')) throw new BadRequestException('Nghĩa vụ theo sự kiện cần một lịch «Bất thường» để tính hạn từ ngày phát sinh.');
    if (!dto.objectKind && (dto.objectIds?.length || dto.activation?.length)) throw new BadRequestException('Chọn dự án / cơ sở hoặc điều kiện kích hoạt chỉ khi nghĩa vụ áp dụng cho từng dự án hoặc từng cơ sở.');
    const first = schedules.flatMap((x) => periodsToOpen(x, today()).map((p) => p.due)).sort()[0];
    // An event-only duty has no period until something happens; today stands in until an event opens one.
    const dueOn = dto.dueOn ?? first ?? (eventOnly(schedules) ? today() : undefined);
    if (!dueOn) throw new BadRequestException(schedules.length ? 'Lịch nộp chưa có kỳ nào tới hạn: kiểm tra ngày bắt đầu, kết thúc.' : 'Chọn hạn kỳ đầu.');
    const { basisRefs: _refs, ...plain } = dto;
    return {
      ...plain, schedules: schedules as never, recordId: dto.recordId || null, entityCode: dto.entityCodes?.length ? null : dto.entityCode || null,
      entityCodes: [...new Set(dto.entityCodes ?? [])], objectIds: [...new Set(dto.objectIds ?? [])], activation: (dto.activation ?? []) as never, dueOn: new Date(dueOn), escalationSeat: dto.escalationSeat || null, objectKind: dto.objectKind || null,
      ...(schedules.length && { recurrence: (schedules.find((x) => x.cycle !== 'IRREGULAR') ?? schedules[0]!).cycle }),
    };
  }

  /** Basis picked from the law library: verified texts only, labelled «Điều 5, 145/2020/NĐ-CP» as they stand now. */
  private async basisRefs(refs: BasisRefDto[] | undefined) {
    if (!refs) return undefined;
    const laws = await this.prisma.lawDocument.findMany({ where: { id: { in: refs.map((r) => r.lawId) } }, select: { id: true, number: true, title: true, verifiedAt: true, provisions: { where: { id: { in: refs.map((r) => r.provisionId).filter((x): x is string => !!x) } }, select: { id: true, label: true } } } });
    return refs.map((r) => {
      const law = laws.find((l) => l.id === r.lawId);
      if (!law?.verifiedAt) throw new BadRequestException('Căn cứ phải là văn bản đã xác minh trong kho tra cứu pháp luật.');
      const prov = r.provisionId ? law.provisions.find((p) => p.id === r.provisionId) : null;
      if (r.provisionId && !prov) throw new BadRequestException(`Điều khoản đã chọn không thuộc văn bản ${law.number}.`);
      return { lawId: law.id, provisionId: prov?.id ?? null, label: [prov?.label, law.number].filter(Boolean).join(', '), title: law.title };
    });
  }

  private async seatTitles() {
    return new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
  }

  private async checkSeat(seat?: string) {
    if (seat && !(await this.prisma.position.findUnique({ where: { code: seat } }))) throw new BadRequestException('Không tìm thấy vị trí phụ trách.');
  }
}

