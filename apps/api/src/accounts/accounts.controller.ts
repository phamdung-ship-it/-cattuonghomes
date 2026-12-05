import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { body, code, searchText, trim } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import { PASSWORD_RULE } from '../auth/auth.controller';
import { forgetActive, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { assertNoOverlap, assertNotSelf, vnDay } from '../positions/positions';

const STATUSES = ['ACTIVE', 'DISABLED'] as const;

/** Staff get NV0001, NV0002…; the lock keeps two accounts created at once from drawing the same number. */
export async function nextEmployeeCode(tx: Prisma.TransactionClient): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('employee_code'))`;
  const [{ n }] = await tx.$queryRaw<{ n: number | null }[]>`SELECT max(substring(employee_code from 3)::int) AS n FROM "user" WHERE employee_code ~ '^NV[0-9]+$'`;
  return `NV${String((n ?? 0) + 1).padStart(4, '0')}`;
}
const PASSWORD_MESSAGE = 'Mật khẩu từ 8 ký tự, có cả chữ và số.';
const USERNAME = /^[a-z0-9._-]{3,50}$/;
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const SELECT = {
  id: true, username: true, employeeCode: true, fullName: true, email: true, phone: true, contractor: true,
  status: true, systemAdmin: true, mustChangePassword: true, lastLoginAt: true, createdAt: true, totpEnabledAt: true,
} as const;

class CreateAccount {
  @Transform(lower) @Matches(USERNAME, { message: 'Tên đăng nhập 3–50 ký tự: chữ thường, số, dấu chấm, gạch.' }) username!: string;
  @Transform(trim) @IsString() @Length(1, 200) fullName!: string;
  @IsOptional() @Transform(code) @IsString() @Length(1, 30) employeeCode?: string;
  @IsOptional() @Transform(trim) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) contractor?: string;
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password!: string;
  @IsOptional() @IsBoolean() systemAdmin?: boolean;
  /** Seats held from today. Required unless the account only administers the system. */
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(10) @IsString({ each: true }) positions?: string[];
}

class SetPositions {
  @IsArray() @ArrayUnique() @ArrayMaxSize(10) @IsString({ each: true }) positions!: string[];
}

/** Username stays fixed: people sign in with it and the audit log refers to the account. */
class UpdateAccount {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) fullName?: string;
  @IsOptional() @Transform(code) @IsString() @Length(0, 30) employeeCode?: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: UpdateAccount) => !!o.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) contractor?: string;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
  @IsOptional() @IsBoolean() systemAdmin?: boolean;
}

class ResetPassword {
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password!: string;
}

const DAY = 86_400_000;
const held = (today: Date) => ({ startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] });

const blankToNull = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);

/** System admin holds every right, so only a system admin may hand it out; «Tài khoản» alone must not reach it. */
function guardAdminFlag(req: AuthedRequest, wanted: boolean | undefined, current: boolean) {
  if (wanted !== undefined && wanted !== current && !req.auth.admin) throw new ForbiddenException('Chỉ quản trị hệ thống mới cấp hoặc bỏ quyền quản trị hệ thống.');
}

@Controller('accounts')
// People pickers on the position, delegation and filing-assignment screens search accounts too.
@Need('system.accounts', 'system.positions', 'system.delegations', 'pm.dossier.assign', 'system.accounts.view', 'system.positions.view', 'system.delegations.view')
export class AccountsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Resetting a system admin's password or seats would hand over every right; only another system admin may. */
  private async guardTarget(req: AuthedRequest, id: string) {
    if (req.auth.admin) return;
    const t = await this.prisma.user.findUnique({ where: { id }, select: { systemAdmin: true } });
    if (t?.systemAdmin) throw new ForbiddenException('Chỉ quản trị hệ thống mới sửa được tài khoản quản trị hệ thống.');
  }

  @Get()
  async list(@Query() q: ListQuery) {
    const today = new Date(vnDay(new Date()));
    const status = listParam(q.status, STATUSES);
    const where = {
      ...searchWhere(q.q),
      ...(status && { status: { in: status } }),
      AND: [
        ...(q.position ? [{ holdings: { some: { ...held(today), positionCode: { in: q.position.split(',') } } } }] : []),
        ...(q.department ? [{ holdings: { some: { ...held(today), position: { department: { in: q.department.split(',') } } } } }] : []),
      ],
    };
    const units = new Map((await this.prisma.department.findMany({ select: { code: true, name: true } })).map((d) => [d.code, d.name]));
    return paged(
      this.prisma.user.findMany({
        where,
        select: {
          ...SELECT,
          holdings: { where: held(today), select: { positionCode: true, position: { select: { title: true, department: true } } }, orderBy: { startsOn: 'asc' } },
        },
        ...pageArgs(q, ['username', 'fullName', 'employeeCode', 'lastLoginAt', 'createdAt'], 'fullName:asc'),
      }).then((rows) => rows.map(({ holdings, ...u }) => ({
        ...u, positions: holdings.map((h) => h.positionCode),
        // «Chức danh» and «Đơn vị» are those of the first seat held, as on the customer's user list.
        title: holdings[0]?.position.title ?? null, department: holdings[0] ? units.get(holdings[0].position.department) ?? holdings[0].position.department : null,
      }))),
      this.prisma.user.count({ where }),
    );
  }

  @Post()
  @Need('system.accounts')
  async create(@Body(body(CreateAccount)) dto: CreateAccount, @Req() req: AuthedRequest) {
    guardAdminFlag(req, dto.systemAdmin, false);
    const { password, positions = [], ...data } = dto;
    if (!positions.length && !data.systemAdmin && !data.contractor) throw new BadRequestException('Hãy chọn vị trí cho tài khoản, hoặc ghi tên nhà thầu nếu là tài khoản nhà thầu.');
    await this.checkSeats(positions);
    const startsOn = new Date(vnDay(new Date()));
    const passwordHash = await bcrypt.hash(password, 10);
    return this.prisma
      .$transaction(async (tx) => {
        const employeeCode = data.employeeCode ?? (positions.length ? await nextEmployeeCode(tx) : undefined);
        return tx.user.create({
          data: {
            ...data, employeeCode, passwordHash, mustChangePassword: true, search: searchText(data.username, data.fullName, employeeCode),
            holdings: { create: positions.map((positionCode) => ({ positionCode, startsOn })) },
          },
          select: SELECT,
        });
      })
      .catch((e) => friendlyWriteError(e, { unique: 'Tên đăng nhập hoặc mã nhân viên đã có.' }));
  }

  /**
   * Sets the seats held from today. A seat dropped ends yesterday so its rights stop now and its
   * history stays; one added by mistake today is simply removed.
   */
  @Put(':id/positions')
  @Need('system.accounts')
  async setPositions(@Param('id', ParseUUIDPipe) id: string, @Body(body(SetPositions)) dto: SetPositions, @Req() req: AuthedRequest) {
    await this.guardTarget(req, id);
    assertNotSelf(req.auth, id);
    await this.checkSeats(dto.positions);
    const today = new Date(vnDay(new Date()));
    const current = await this.prisma.positionHolder.findMany({ where: { userId: id, ...held(today) } });
    const dropped = current.filter((h) => !dto.positions.includes(h.positionCode));
    const added = dto.positions.filter((code) => !current.some((h) => h.positionCode === code));
    // A seat already booked to start later would overlap one starting today.
    for (const positionCode of added) await assertNoOverlap(this.prisma, { userId: id, positionCode, startsOn: today, endsOn: null });
    await this.prisma.$transaction([
      ...dropped.map((h) => (h.startsOn >= today
        ? this.prisma.positionHolder.delete({ where: { id: h.id } })
        : this.prisma.positionHolder.update({ where: { id: h.id }, data: { endsOn: new Date(today.getTime() - DAY) } }))),
      ...added.map((positionCode) => this.prisma.positionHolder.create({ data: { userId: id, positionCode, startsOn: today } })),
    ]).catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy tài khoản.' }));
    return { ok: true };
  }

  private async checkSeats(codes: string[]) {
    const found = await this.prisma.position.count({ where: { code: { in: codes }, active: true } });
    if (found !== codes.length) throw new BadRequestException('Có vị trí không tồn tại hoặc đã ngưng dùng.');
  }

  @Patch(':id')
  @Need('system.accounts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateAccount)) dto: UpdateAccount, @Req() req: AuthedRequest) {
    const cur = await this.prisma.user.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy tài khoản.');
    guardAdminFlag(req, dto.systemAdmin, cur.systemAdmin);
    if (cur.systemAdmin && !req.auth.admin) throw new ForbiddenException('Chỉ quản trị hệ thống mới sửa được tài khoản quản trị hệ thống.');
    if (id === req.auth.sub && (dto.status === 'DISABLED' || dto.systemAdmin === false)) {
      throw new BadRequestException('Không tự khoá hoặc tự bỏ quyền quản trị của chính mình.');
    }
    const employeeCode = blankToNull(dto.employeeCode);
    const data = {
      ...dto,
      employeeCode,
      email: blankToNull(dto.email),
      phone: blankToNull(dto.phone),
      contractor: blankToNull(dto.contractor),
      search: searchText(cur.username, dto.fullName ?? cur.fullName, employeeCode === undefined ? cur.employeeCode : employeeCode),
    };
    const [row] = await this.prisma
      .$transaction([
        this.prisma.user.update({ where: { id }, data, select: SELECT }),
        // A disabled account loses its devices now, not when the refresh token runs out.
        ...(dto.status === 'DISABLED' ? [this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })] : []),
      ])
      .catch((e) => friendlyWriteError(e, { unique: 'Mã nhân viên đã có.' }));
    if (dto.status === 'DISABLED') forgetActive(id);
    return row;
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @Need('system.accounts')
  async resetPassword(@Param('id', ParseUUIDPipe) id: string, @Body(body(ResetPassword)) dto: ResetPassword, @Req() req: AuthedRequest) {
    await this.guardTarget(req, id);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(dto.password, 10), mustChangePassword: true, failedAttempts: 0, lockedUntil: null } }),
      this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** For a lost phone: the person signs in with the password alone and enrols again. */
  @Post(':id/reset-2fa')
  @HttpCode(200)
  @Need('system.accounts')
  async resetTwoFactor(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.guardTarget(req, id);
    await this.prisma.user.update({ where: { id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Only an account nobody has used: once signed in, the audit log points at it, so lock it instead. */
  @Delete(':id')
  @Need('system.accounts')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (id === req.auth.sub) throw new BadRequestException('Không tự xoá tài khoản của chính mình.');
    await this.guardTarget(req, id);
    const cur = await this.prisma.user.findUnique({ where: { id }, select: { lastLoginAt: true } });
    if (!cur) throw new NotFoundException('Không tìm thấy tài khoản.');
    if (cur.lastLoginAt) throw new ConflictException('Tài khoản đã từng đăng nhập nên không xoá được. Hãy khoá tài khoản.');
    const { holdings: positionHolders, ...user } = await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { holdings: true } });
    await this.prisma.$transaction([
      this.prisma.deletedAccount.create({ data: { id, username: user.username, fullName: user.fullName, snapshot: JSON.parse(JSON.stringify({ user, positionHolders })), deletedById: req.auth.sub } }),
      this.prisma.user.delete({ where: { id } }),
    ]).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Get('deleted/list')
  @Need('system.accounts', 'system.accounts.view')
  deleted() {
    return this.prisma.deletedAccount.findMany({ orderBy: { deletedAt: 'desc' }, select: { id: true, username: true, fullName: true, deletedAt: true } });
  }

  @Post('deleted/:id/restore')
  @Need('system.accounts')
  async restore(@Param('id', ParseUUIDPipe) id: string) {
    const row = await this.prisma.deletedAccount.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy tài khoản đã xoá.');
    const { user, positionHolders } = row.snapshot as unknown as { user: Prisma.UserCreateManyInput; positionHolders: Prisma.PositionHolderCreateManyInput[] };
    if (await this.prisma.user.findFirst({ where: { username: user.username }, select: { id: true } })) throw new ConflictException(`Tên đăng nhập ${user.username} đã có người dùng, không khôi phục được.`);
    await this.prisma.$transaction([
      this.prisma.user.createMany({ data: [user] }),
      this.prisma.positionHolder.createMany({ data: positionHolders }),
      this.prisma.deletedAccount.delete({ where: { id } }),
    ]).catch((e) => friendlyWriteError(e, { unique: 'Mã nhân viên hoặc email đã có người dùng, không khôi phục được.' }));
    return { ok: true };
  }
}
