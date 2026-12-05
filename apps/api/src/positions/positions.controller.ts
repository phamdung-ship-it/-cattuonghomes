import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { body, code, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { IMPLIES_VIEW, PERMISSIONS, SUBSYSTEMS, type Permission } from '../access/permissions';
import { ApprovalsService } from '../approvals/approvals.service';
import { GROUP_BOARD, GROUP_CEO, MANAGER } from '../approvals/matrix';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { ApprovalRole } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { assertNoOverlap, vnDay, assertNotSelf } from './positions';

const ROLES = ['APPROVE', 'CHECK_ONLY', 'NEVER'] as const;
// These words already mean something in an approval step, so no seat may be called that.
const RESERVED = [GROUP_CEO, GROUP_BOARD, MANAGER];
const PERMISSION_KEYS = Object.keys(PERMISSIONS);

class UpdatePosition {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) title?: string;
  @IsOptional() @Transform(code) @IsString() @Length(1, 20) department?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 10) level?: string;
  @IsOptional() @Transform(code) @IsString() @Length(0, 30) reportsTo?: string | null;
  @IsOptional() @IsArray() @ArrayUnique() @IsIn(PERMISSION_KEYS, { each: true, message: 'Có quyền không tồn tại.' }) permissions?: string[];
  @IsOptional() @IsIn(ROLES) approvalRole?: (typeof ROLES)[number];
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreatePosition {
  @Transform(code) @Matches(/^[A-Z0-9_-]{2,30}$/, { message: 'Mã vị trí 2–30 ký tự: chữ in hoa, số, gạch.' }) code!: string;
  @Transform(trim) @IsString() @Length(1, 200) title!: string;
  @Transform(code) @IsString() @Length(1, 20) department!: string;
  @Transform(trim) @IsString() @Length(1, 10) level!: string;
  @IsOptional() @Transform(code) @IsString() @Length(0, 30) reportsTo?: string | null;
  @IsOptional() @IsArray() @ArrayUnique() @IsIn(PERMISSION_KEYS, { each: true, message: 'Có quyền không tồn tại.' }) permissions?: string[];
  @IsOptional() @IsIn(ROLES) approvalRole?: (typeof ROLES)[number];
  @IsOptional() @IsBoolean() active?: boolean;
}

class CreateHolder {
  @IsUUID() userId!: string;
  @IsDateString({ strict: true }) startsOn!: string;
  @IsOptional() @IsDateString({ strict: true }) endsOn?: string | null;
  /** DA-05: empty for every project. */
  @IsOptional() @IsString() projectCode?: string | null;
  @IsOptional() @IsString() lotCode?: string | null;
}

class UpdateHolder {
  @IsOptional() @IsDateString({ strict: true }) startsOn?: string;
  /** null: still in the seat. */
  @IsOptional() @IsDateString({ strict: true }) endsOn?: string | null;
}

const day = (v: string) => new Date(v.slice(0, 10));
const HOLDER = { id: true, positionCode: true, startsOn: true, endsOn: true, projectCode: true, lotCode: true, user: { select: { id: true, fullName: true, employeeCode: true, status: true } } } as const;

function checkPeriod(startsOn: Date, endsOn: Date | null) {
  if (endsOn && endsOn < startsOn) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu.');
}

/** IC-04: a change to a seat's rights waits for the Khối director. */
export const ACCESS_RULE = 'ACCESS_CHANGE';
const DIRECTOR = 'HOME-BOD-01';
export const APPROVAL_SWITCH = 'TS-QUYEN-CAN-DUYET';
type Rights = { permissions?: string[]; approvalRole?: ApprovalRole };

/** What the requester added and removed, applied to the seat as it is when approved. Writing back the whole list
 *  taken at request time dropped every right granted in between (another change, a new feature's seed). */
export function applyChange(now: { permissions: string[]; approvalRole: ApprovalRole | null }, before: Rights, after: Rights): Rights {
  const was = new Set(before.permissions ?? []), will = new Set(after.permissions ?? []);
  const added = [...will].filter((p) => !was.has(p)), removed = new Set([...was].filter((p) => !will.has(p)));
  return {
    permissions: [...new Set([...now.permissions.filter((p) => !removed.has(p)), ...added])],
    ...(after.approvalRole !== before.approvalRole && { approvalRole: after.approvalRole }),
  };
}
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

const currentHolders = (today: Date) => ({ startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] });

/** Seats of the org chart: the Khối adds, edits and retires them; rights and approval roles live on the seat. */
@Controller()
export class PositionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(ACCESS_RULE, async (r) => {
      const c = await this.prisma.accessChange.findFirst({ where: { approvalId: r.id, status: 'PENDING' } });
      if (!c) return;
      const seat = await this.prisma.position.findUniqueOrThrow({ where: { code: c.positionCode }, select: { permissions: true, approvalRole: true } });
      await this.prisma.$transaction([
        this.prisma.position.update({ where: { code: c.positionCode }, data: applyChange(seat, c.before as Rights, c.after as Rights) }),
        this.prisma.accessChange.update({ where: { id: c.id }, data: { status: 'APPLIED', appliedAt: new Date() } }),
      ]);
    });
  }

  @Get('positions')
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery) {
    const today = new Date(vnDay(new Date()));
    const where = { ...searchWhere(q.q), active: boolParam(q.active), ...(q.department && { department: { in: q.department.split(',') } }) };
    return paged(
      this.prisma.position.findMany({
        where,
        omit: { search: true },
        include: { unit: { select: { name: true } }, holders: { where: currentHolders(today), select: { user: { select: { id: true, fullName: true, employeeCode: true } } } } },
        ...pageArgs(q, ['sortOrder', 'code', 'title', 'department'], 'sortOrder:asc', 'code'),
      }).then((rows) => rows.map(({ holders, unit, ...p }) => ({ ...p, departmentName: unit.name, holders: holders.map((h) => h.user) }))),
      this.prisma.position.count({ where }),
    );
  }

  /** For pickers: every active seat, in org-chart order. A few dozen at most. */
  @Get('positions/options')
  @UseGuards(AccessTokenGuard)
  options() {
    return this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } });
  }

  @Get('permissions')
  @UseGuards(AccessTokenGuard)
  permissions() {
    return { subsystems: SUBSYSTEMS, items: Object.entries(PERMISSIONS).map(([key, d]) => ({ key, ...d, implies: IMPLIES_VIEW[key as Permission] ?? null })) };
  }

  /** The permission matrix: every active seat with its rights, and whether a change to them waits for the director. */
  @Get('access-matrix')
  @Need('system.positions', 'system.positions.view')
  async matrix(@Req() req: AuthedRequest) {
    const [seats, pending] = await Promise.all([
      this.prisma.position.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, title: true, department: true, permissions: true, unit: { select: { name: true } } } }),
      this.prisma.accessChange.findMany({ where: { status: 'PENDING' }, select: { positionCode: true, after: true } }),
    ]);
    return {
      subsystems: SUBSYSTEMS,
      items: Object.entries(PERMISSIONS).map(([key, d]) => ({ key, ...d, implies: IMPLIES_VIEW[key as Permission] ?? null })),
      positions: seats.map(({ unit, permissions, ...s }) => ({
        ...s, departmentName: unit.name, permissions: permissions.filter((k) => Object.hasOwn(PERMISSIONS, k)),
        pending: (pending.find((c) => c.positionCode === s.code)?.after as { permissions?: string[] } | undefined)?.permissions ?? null,
      })),
      direct: await this.appliesDirectly(req),
    };
  }

  @Post('positions')
  @Need('system.positions')
  async create(@Body(body(CreatePosition)) dto: CreatePosition, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    if (RESERVED.includes(dto.code) || dto.code.startsWith('CHECK:')) throw new BadRequestException('Mã này trùng từ khoá của ma trận phê duyệt.');
    await this.checkReportsTo(dto.code, dto.reportsTo);
    const last = await this.prisma.position.aggregate({ _max: { sortOrder: true } });
    const { permissions, approvalRole, ...seat } = dto;
    // A new seat born with rights would skip the director's approval that the same rights need on an existing seat.
    const direct = await this.appliesDirectly(req);
    const created = await this.prisma.position
      .create({ data: { ...seat, ...(direct && { permissions, approvalRole }), reportsTo: dto.reportsTo || null, sortOrder: (last._max.sortOrder ?? 0) + 1, search: searchText(dto.code, dto.title) }, omit: { search: true } })
      .catch((e) => friendlyWriteError(e, { unique: 'Mã vị trí đã có.', inUse: 'Không tìm thấy phòng ban.' }));
    if (direct || (!permissions?.length && !approvalRole)) return created;
    return this.update(created.code, { permissions, approvalRole }, req, res);
  }

  @Patch('positions/:code')
  @Need('system.positions')
  async update(@Param('code') seat: string, @Body(body(UpdatePosition)) dto: UpdatePosition, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const cur = await this.prisma.position.findUnique({ where: { code: seat } });
    if (!cur) throw new NotFoundException('Không tìm thấy vị trí.');
    if (dto.reportsTo !== undefined) await this.checkReportsTo(seat, dto.reportsTo);
    const { permissions, approvalRole, ...rest } = dto;
    const rights: Rights = {
      ...(permissions !== undefined && !sameSet(permissions, cur.permissions) && { permissions }),
      ...(approvalRole !== undefined && approvalRole !== cur.approvalRole && { approvalRole }),
    };
    const changing = Object.keys(rights).length > 0;
    const direct = !changing || (await this.appliesDirectly(req));
    if (changing && !direct && (await this.prisma.accessChange.count({ where: { positionCode: seat, status: 'PENDING' } }))) {
      throw new ConflictException('Vị trí đang có thay đổi quyền chờ Giám đốc Khối duyệt.');
    }
    const id = randomUUID();
    const before = { permissions: cur.permissions, approvalRole: cur.approvalRole };
    const after = { ...before, ...rights };
    const approval = changing && !direct
      ? await this.approvals.submit({ ruleCode: ACCESS_RULE, docRef: `ACCESS_CHANGE/${id}`, title: `Đổi quyền vị trí ${cur.title}`.slice(0, 300), amount: 0, link: '/nhat-ky-truy-cap?tab=changes', createdById: req.auth.sub, payload: { changeId: id } })
      : null;
    const saved = await this.prisma.position
      .update({
        where: { code: seat },
        data: { ...rest, ...(direct && rights), ...(dto.reportsTo !== undefined && { reportsTo: dto.reportsTo || null }), search: searchText(seat, dto.title ?? cur.title) },
        omit: { search: true },
      })
      .catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy phòng ban.' }));
    if (!changing) return saved;
    const accessChange = await this.prisma.accessChange.create({
      data: { id, positionCode: seat, before, after, requestedById: req.auth.sub, ...(direct ? { status: 'APPLIED', appliedAt: new Date() } : { approvalId: approval!.id }) },
    });
    if (!direct) res.status(202);
    return { ...saved, accessChange };
  }

  /**
   * Rights change at once unless the Khối turned on TS-QUYEN-CAN-DUYET (off while seats are being set up, 03/12/2026);
   * with it on, only the director changes them at once, and anyone while the director's seat is empty.
   */
  private async appliesDirectly(req: AuthedRequest) {
    if ((await this.prisma.parameter.findUnique({ where: { code: APPROVAL_SWITCH }, select: { value: true } }))?.value !== 'true') return true;
    return req.auth.positions.includes(DIRECTOR) || !(await this.notifications.holdersOf(DIRECTOR)).length;
  }

  /** Only a seat nothing points at; one with history is retired with «Ngưng dùng» so old documents still read. */
  @Delete('positions/:code')
  @Need('system.positions')
  async remove(@Param('code') seat: string) {
    const [holders, delegations, steps, reports, tiers] = await Promise.all([
      this.prisma.positionHolder.count({ where: { positionCode: seat } }),
      this.prisma.delegation.count({ where: { positionCode: seat } }),
      this.prisma.approvalStep.count({ where: { positionCode: seat } }),
      this.prisma.position.count({ where: { reportsTo: seat } }),
      this.prisma.approvalTier.count({ where: { steps: { hasSome: [seat, `CHECK:${seat}`] } } }),
    ]);
    if (holders || delegations || steps) throw new ConflictException('Vị trí đã có người giữ, ủy quyền hoặc hồ sơ duyệt nên không xoá được. Hãy chuyển sang «Ngưng dùng».');
    if (reports) throw new ConflictException('Còn vị trí báo cáo cho vị trí này. Hãy đổi «Báo cáo cho» của các vị trí đó trước.');
    if (tiers) throw new ConflictException('Vị trí đang nằm trong ma trận phê duyệt. Hãy bỏ khỏi ma trận trước.');
    await this.prisma.position.delete({ where: { code: seat } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private async checkReportsTo(seat: string, reportsTo: string | null | undefined) {
    if (!reportsTo) return;
    // Walk up the chain: a loop would send «MANAGER» steps round in circles.
    for (let at: string | null = reportsTo, hops = 0; at; hops++) {
      if (at === seat || hops > 50) throw new BadRequestException('«Báo cáo cho» tạo thành vòng lặp.');
      const up: { reportsTo: string | null } | null = await this.prisma.position.findUnique({ where: { code: at }, select: { reportsTo: true } });
      if (!up) throw new BadRequestException(at === reportsTo ? 'Không tìm thấy vị trí «Báo cáo cho».' : 'Chuỗi «Báo cáo cho» bị đứt.');
      at = up.reportsTo;
    }
  }

  /** Past, current and future holders, newest first: a seat has a handful over its life. */
  @Get('positions/:code/holders')
  @Need('system.positions', 'system.positions.view')
  holders(@Param('code') code: string) {
    return this.prisma.positionHolder.findMany({ where: { positionCode: code }, select: HOLDER, orderBy: { startsOn: 'desc' } });
  }

  @Post('positions/:code/holders')
  @Need('system.positions')
  async addHolder(@Param('code') code: string, @Body(body(CreateHolder)) dto: CreateHolder, @Req() req: AuthedRequest) {
    assertNotSelf(req.auth, dto.userId);
    const startsOn = day(dto.startsOn);
    const endsOn = dto.endsOn ? day(dto.endsOn) : null;
    checkPeriod(startsOn, endsOn);
    if (!(await this.prisma.position.findUnique({ where: { code } }))) throw new NotFoundException('Không tìm thấy vị trí.');
    const projectCode = dto.projectCode || null, lotCode = projectCode ? dto.lotCode || null : null;
    if (lotCode && !(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: projectCode!, code: lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    await assertNoOverlap(this.prisma, { userId: dto.userId, positionCode: code, startsOn, endsOn, projectCode, lotCode });
    return this.prisma.positionHolder
      .create({ data: { positionCode: code, userId: dto.userId, startsOn, endsOn, projectCode, lotCode }, select: HOLDER })
      .catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy tài khoản hoặc dự án.' }));
  }

  @Patch('position-holders/:id')
  @Need('system.positions')
  async updateHolder(@Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateHolder)) dto: UpdateHolder, @Req() req: AuthedRequest) {
    const cur = await this.prisma.positionHolder.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy người giữ vị trí.');
    assertNotSelf(req.auth, cur.userId);
    const startsOn = dto.startsOn ? day(dto.startsOn) : cur.startsOn;
    const endsOn = dto.endsOn === undefined ? cur.endsOn : dto.endsOn ? day(dto.endsOn) : null;
    checkPeriod(startsOn, endsOn);
    await assertNoOverlap(this.prisma, { userId: cur.userId, positionCode: cur.positionCode, startsOn, endsOn, projectCode: cur.projectCode, lotCode: cur.lotCode, exceptId: id });
    return this.prisma.positionHolder.update({ where: { id }, data: { startsOn, endsOn }, select: HOLDER });
  }

  /** For a holding entered by mistake. Someone who left gets an end date, so the history stays. */
  @Delete('position-holders/:id')
  @Need('system.positions')
  async removeHolder(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.positionHolder.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }
}
