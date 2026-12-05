import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { LabourContractKind, PrismaClient, SeparationKind } from '../generated/prisma/client';
import { leaveBalance } from './leave';
import { daysOf, dayWeight, leaveEntitlement, standardDays } from './payroll-engine';
import { noticeDays, settlementTotal, trainingRefund, type Settlement } from './separation';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, daysBetween as daysBetweenDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';

const EDIT = 'ops.staff' as const;
const VIEW = ['ops.staff', 'ops.payroll.view'] as const;
const GRADES = ['N1', 'N2', 'N3', 'N4', 'N5'] as const;
/** QT-NS-04 step 3: a course of 10 million or more is tied to a training contract and a work commitment. */
export const COMMITMENT_COST = 10_000_000;
export const TRAINING_CONTRACT_RULE = 'TRAINING_CONTRACT';
export const LEAVING_RULE = 'LEAVING';
export const SETTLEMENT_RULE = 'SETTLEMENT';
/** QT-NS-05: settled within 14 days of the last day; the exit interview within 7. */
export const SETTLEMENT_DAYS = 14;
export const EXIT_DAYS = 7;
const SEPARATION_KIND: Record<SeparationKind, string> = { RESIGN: 'Xin nghỉ việc', DISMISS: 'Công ty chấm dứt hợp đồng', END_CONTRACT: 'Hết hạn hợp đồng', TRANSFER: 'Điều chuyển' };
export const CONTRACT_NOTICE_DAYS = 30;

export type ContractState = 'UPCOMING' | 'ACTIVE' | 'REPLACED' | 'LAPSED' | 'ENDED';
type Span = { startsOn: string; endsOn: string | null };

/**
 * Where one labour contract stands today among all of the person's contracts: a later one already in force replaces it,
 * a leaver's last one is ended, not lapsed. `daysLeft` and `ending` only for a contract in force with an end date.
 */
export function contractState(c: Span, all: Span[], leftOn: string | null, today: string): { state: ContractState; daysLeft: number | null; ending: boolean } {
  const none = { daysLeft: null, ending: false };
  if (c.startsOn > today) return { state: 'UPCOMING', ...none };
  if (all.some((o) => o.startsOn > c.startsOn && o.startsOn <= today)) return { state: 'REPLACED', ...none };
  if (leftOn && leftOn <= today) return { state: 'ENDED', ...none };
  if (c.endsOn && c.endsOn < today) return { state: 'LAPSED', ...none };
  const daysLeft = c.endsOn ? daysBetweenDays(today, c.endsOn) : null;
  return { state: 'ACTIVE', daysLeft, ending: daysLeft !== null && daysLeft <= CONTRACT_NOTICE_DAYS };
}
export const CERTIFICATE_NOTICE_DAYS = 30;
/** QT-NS-01 step 6: the probation review is done five days before probation ends. */
export const PROBATION_NOTICE_DAYS = 5;
export const HANDOVER = ['work', 'records', 'assets', 'access'] as const;
export const CONTRACT_KIND: Record<LabourContractKind, string> = { PROBATION: 'Thử việc', FIXED: 'Xác định thời hạn', INDEFINITE: 'Không xác định thời hạn', SERVICE: 'Dịch vụ, cộng tác' };

const date = () => IsDateString({ strict: true });
const opt = (d?: string | null) => (d ? new Date(d) : null);

class RecordDto {
  @IsOptional() @date() birthDate?: string | null;
  @IsOptional() @IsIn(['', 'Nam', 'Nữ']) gender?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) idNumber?: string;
  @IsOptional() @date() idIssuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) idIssuedBy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) address?: string;
  @IsOptional() @ValidateIf((d: RecordDto) => !!d.personalEmail) @IsEmail() personalEmail?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) emergencyContact?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) education?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) socialInsuranceNo?: string;
  @IsOptional() @date() joinedOn?: string | null;
  @IsOptional() @date() probationUntil?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) reason?: string;
}

/** The fields of a staff file as people name them; a change to any is kept with its reason. */
export const RECORD_FIELDS = {
  birthDate: 'Ngày sinh', gender: 'Giới tính', idNumber: 'Số CCCD', idIssuedOn: 'Ngày cấp CCCD', idIssuedBy: 'Nơi cấp CCCD', address: 'Địa chỉ',
  personalEmail: 'Email cá nhân', emergencyContact: 'Liên hệ khẩn cấp', education: 'Trình độ', socialInsuranceNo: 'Số sổ BHXH',
  joinedOn: 'Ngày vào làm', probationUntil: 'Thử việc đến', note: 'Ghi chú',
} as const;
type RecordField = keyof typeof RECORD_FIELDS;
export type RecordValues = Record<RecordField, string | null>;

/** Only the changed fields, as text, so the history reads «Số CCCD: 0123… → 0456…». */
export function changesOf(before: Partial<RecordValues> | null, after: RecordValues) {
  return (Object.keys(RECORD_FIELDS) as RecordField[])
    .filter((f) => (before?.[f] ?? '') !== (after[f] ?? ''))
    .map((f) => ({ field: f, label: RECORD_FIELDS[f], from: before?.[f] ?? '', to: after[f] ?? '' }));
}

export function recordValues(r: Record<RecordField, string | Date | null> | null): RecordValues | null {
  if (!r) return null;
  return Object.fromEntries((Object.keys(RECORD_FIELDS) as RecordField[]).map((f) => [f, r[f] instanceof Date ? day(r[f] as Date) : (r[f] as string | null)])) as RecordValues;
}

/** Labour Code 2019 art. 20: a fixed-term contract may be renewed once; the third must be open-ended. */
export const MAX_FIXED_CONTRACTS = 2;
/** Shown to someone reading another person's file without the right to edit it: the last three digits only. */
export const mask = (v: string) => (v.length > 3 ? `${'•'.repeat(v.length - 3)}${v.slice(-3)}` : v);

class ContractDto {
  @IsIn(Object.keys(CONTRACT_KIND)) kind!: LabourContractKind;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) number?: string;
  @date() signedOn!: string;
  @date() startsOn!: string;
  @ValidateIf((d: ContractDto) => d.kind !== 'INDEFINITE') @date() endsOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) position?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsString() @Length(1, 50) legalEntityCode?: string | null;
}

class LeaveFixDto {
  @IsNumber() @Min(0) @Max(60) usedBefore!: number;
  @IsNumber() @Min(-60) @Max(60) adjust!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 500) reason?: string;
}

class CertificateDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @date() issuedOn?: string | null;
  @IsOptional() @date() expiresOn?: string | null;
  @IsOptional() @IsBoolean() required?: boolean;
}

class TrainingDto {
  @Transform(trim) @IsString() @Length(2, 300) course!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) provider?: string;
  @date() fromDay!: string;
  @date() toDay!: string;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000) hours?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000_000) cost?: number | null;
  @IsOptional() @date() committedUntil?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) result?: string;
  @IsOptional() @IsUUID() planItemId?: string | null;
}

class GradeDto {
  @IsIn(GRADES) grade!: string;
  @IsInt() @Min(1) @Max(5) step!: number;
  @date() effectiveOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) decision?: string;
  @Transform(lines) @IsString() @Length(2, 1000) reason!: string;
}

class LeaveDto {
  @IsIn(['RESIGN', 'DISMISS', 'END_CONTRACT', 'TRANSFER']) kind!: SeparationKind;
  @date() noticeOn!: string;
  @date() leftOn!: string;
  @Transform(lines) @IsString() @Length(2, 1000) reason!: string;
  @IsOptional() @IsUUID() receiverId?: string | null;
  @Transform(lines) @IsString() @Length(5, 3000) plan!: string;
}

class SettlementDto {
  @IsNumber() @Min(0) @Max(31) salaryDays!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) salary!: number;
  @IsNumber() @Min(0) @Max(100) leaveDays!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) leave!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) advance!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) trainingRefund!: number;
  @IsInt() @Min(0) @Max(10_000_000_000) other!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsBoolean() insuranceClosed!: boolean;
}

class ExitDto {
  @Transform(lines) @IsString() @Length(2, 2000) reasons!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) feedback?: string;
  @IsBoolean() wouldReturn!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) successor?: string;
}

class HandoverDto {
  @IsBoolean() work!: boolean;
  @IsBoolean() records!: boolean;
  @IsBoolean() assets!: boolean;
  @IsBoolean() access!: boolean;
}

/** QT-NS-05 step 3: the account is closed and every device signed out at the end of the last working day. */
export const CLOSE_HOUR = 18;

export async function closeLeavers(prisma: PrismaClient, at = new Date()): Promise<number> {
  const lastClosed = vnDay(new Date(at.getTime() - CLOSE_HOUR * 3_600_000));
  const due = await prisma.employeeRecord.findMany({ where: { leftOn: { lte: new Date(lastClosed) } }, select: { userId: true } });
  const ids = (await prisma.user.findMany({ where: { id: { in: due.map((d) => d.userId) }, status: 'ACTIVE' }, select: { id: true } })).map((u) => u.id);
  if (!ids.length) return 0;
  await prisma.$transaction([
    prisma.user.updateMany({ where: { id: { in: ids } }, data: { status: 'DISABLED' } }),
    prisma.session.updateMany({ where: { userId: { in: ids }, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.delegation.updateMany({ where: { OR: [{ toUserId: { in: ids } }], revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  return ids.length;
}

/** Phụ lục B §3.2: a change of grade or step takes effect on its date; the pay profile follows the latest one in force. */
export async function applyGrades(prisma: PrismaService, today = vnDay(new Date()), userId?: string): Promise<void> {
  const changes = await prisma.gradeChange.findMany({ where: { effectiveOn: { lte: new Date(today) }, ...(userId && { userId }) }, orderBy: [{ effectiveOn: 'desc' }, { createdAt: 'desc' }] });
  const latest = new Map<string, (typeof changes)[number]>();
  for (const c of changes) if (!latest.has(c.userId)) latest.set(c.userId, c);
  for (const c of latest.values()) await prisma.payProfile.updateMany({ where: { userId: c.userId, NOT: { grade: c.grade, step: c.step } }, data: { grade: c.grade, step: c.step } });
}

/** OP-01: the staff file of each person (QT-NS-01, 04, 05): details, labour contracts, certificates, training, grade history and leaving. */
@Controller('staff')
@UseGuards(AccessTokenGuard)
export class StaffController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(TRAINING_CONTRACT_RULE, async (r) => {
      await this.prisma.training.update({ where: { id: (r.payload as { id: string }).id }, data: { approved: true } });
    });
    approvals.onApproved(LEAVING_RULE, async (r) => {
      await this.prisma.separation.update({ where: { userId: (r.payload as { userId: string }).userId }, data: { approved: true } });
    });
    approvals.onApproved(SETTLEMENT_RULE, async (r) => {
      const userId = (r.payload as { userId: string }).userId;
      await this.prisma.separation.update({ where: { userId }, data: { settlementApproved: true } });
      await this.notifications.notify(await this.notifications.holdersOf('HOME-FIN-02'), { title: 'Chi quyết toán nghỉ việc đã duyệt', body: '', link: `/ho-so-nhan-su/${userId}` });
    });
  }

  @Get()
  async list(@Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bạn không xem được hồ sơ nhân sự.');
    const today = vnDay(new Date());
    const [users, records, contracts, certificates] = await Promise.all([
      this.prisma.user.findMany({
        where: { OR: [{ holdings: { some: {} } }, { id: { in: (await this.prisma.employeeRecord.findMany({ select: { userId: true } })).map((r) => r.userId) } }] },
        select: { id: true, fullName: true, employeeCode: true, status: true, phone: true, holdings: { include: { position: { select: { title: true, department: true, sortOrder: true, unit: { select: { name: true } } } } }, orderBy: { startsOn: 'desc' } } },
      }),
      this.prisma.employeeRecord.findMany(),
      this.prisma.labourContract.findMany({ orderBy: { startsOn: 'desc' } }),
      this.prisma.certificate.findMany({ where: { expiresOn: { not: null } }, select: { userId: true, expiresOn: true } }),
    ]);
    const rec = new Map(records.map((r) => [r.userId, r]));
    const soon = (d: Date | null, n: number) => !!d && day(d)! <= addDays(today, n);
    return users.map((u) => {
      const r = rec.get(u.id);
      const current = u.holdings.find((h) => day(h.startsOn)! <= today && (!h.endsOn || day(h.endsOn)! >= today)) ?? u.holdings[0];
      const contract = contracts.find((c) => c.userId === u.id);
      const leftOn = day(r?.leftOn ?? null);
      const missing = [
        !u.phone && 'số điện thoại', !r?.birthDate && 'ngày sinh', !r?.idNumber && 'CCCD', !r?.address && 'địa chỉ',
        !r?.joinedOn && 'ngày vào làm', !contract && 'hợp đồng', !r?.socialInsuranceNo && 'số sổ BHXH',
      ].filter((x): x is string => !!x);
      return {
        userId: u.id, name: u.fullName, code: u.employeeCode ?? '', position: current?.position.title ?? '', department: current?.position.unit.name ?? '', sortOrder: current?.position.sortOrder ?? 999,
        joinedOn: day(r?.joinedOn ?? null), probationUntil: day(r?.probationUntil ?? null), leftOn, birthMonth: r?.birthDate ? r.birthDate.getUTCMonth() + 1 : null,
        state: leftOn && leftOn < today ? 'LEFT' : leftOn ? 'LEAVING' : r?.probationUntil && day(r.probationUntil)! >= today ? 'PROBATION' : 'ACTIVE',
        contract: contract ? { kind: contract.kind, endsOn: day(contract.endsOn) } : null,
        contractEnding: !leftOn && !!contract?.endsOn && soon(contract.endsOn, CONTRACT_NOTICE_DAYS),
        certificatesExpiring: certificates.filter((c) => c.userId === u.id && soon(c.expiresOn, CERTIFICATE_NOTICE_DAYS)).length,
        missing,
      };
    }).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
  }

  /** HD01–04 of the Khối's HCNS app: every labour contract across the staff, with the days left before it ends. */
  @Get('contracts')
  async contracts(@Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bạn không xem được hồ sơ nhân sự.');
    const today = vnDay(new Date());
    const rows = await this.prisma.labourContract.findMany({ orderBy: { startsOn: 'desc' } });
    const ids = [...new Set(rows.map((c) => c.userId))];
    const [users, records, entities] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, employeeCode: true } }),
      this.prisma.employeeRecord.findMany({ where: { userId: { in: ids } }, select: { userId: true, leftOn: true } }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
    ]);
    const entity = new Map(entities.map((e) => [e.code, e.name]));
    const person = new Map(users.map((u) => [u.id, u]));
    const left = new Map(records.map((r) => [r.userId, day(r.leftOn)]));
    return rows.map((c) => {
      const mine = rows.filter((o) => o.userId === c.userId).map((o) => ({ startsOn: day(o.startsOn)!, endsOn: day(o.endsOn) }));
      const s = contractState({ startsOn: day(c.startsOn)!, endsOn: day(c.endsOn) }, mine, left.get(c.userId) ?? null, today);
      return {
        id: c.id, userId: c.userId, name: person.get(c.userId)?.fullName ?? '', code: person.get(c.userId)?.employeeCode ?? '',
        kind: c.kind, number: c.number, signedOn: day(c.signedOn), startsOn: day(c.startsOn), endsOn: day(c.endsOn), position: c.position,
        legalEntityCode: c.legalEntityCode, legalEntity: c.legalEntityCode ? entity.get(c.legalEntityCode) ?? c.legalEntityCode : '', ...s,
      };
    });
  }

  /** CC05 «Phép năm»: each person's annual leave for a year, from the same count the person sees when filing. */
  @Get('leave-balances')
  async leaveBalances(@Query('year') year: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...VIEW)) throw new ForbiddenException('Bạn không xem được hồ sơ nhân sự.');
    const today = vnDay(new Date());
    const y = /^\d{4}$/.test(year ?? '') ? Number(year) : Number(today.slice(0, 4));
    const people = await this.prisma.user.findMany({
      where: { status: 'ACTIVE', OR: [{ holdings: { some: {} } }, { id: { in: (await this.prisma.employeeRecord.findMany({ select: { userId: true } })).map((r) => r.userId) } }] },
      select: { id: true, fullName: true, employeeCode: true }, orderBy: { fullName: 'asc' },
    });
    const rows = await Promise.all(people.map(async (u) => ({ userId: u.id, name: u.fullName, code: u.employeeCode ?? '', year: y, ...(await leaveBalance(this.prisma, u.id, y, today)) })));
    return { year: y, rows };
  }

  /** One file; `me` is the signed-in person, who reads their own file. */
  @Get(':user')
  async one(@Param('user') user: string, @Req() req: AuthedRequest) {
    const id = await this.readable(user, req);
    const u = await this.prisma.user.findUnique({
      where: { id }, select: { id: true, fullName: true, employeeCode: true, email: true, phone: true, status: true, holdings: { include: { position: { select: { title: true, reportsTo: true } } }, orderBy: { startsOn: 'desc' } } },
    });
    if (!u) throw new NotFoundException('Không tìm thấy người.');
    const [record, contracts, certificates, trainings, grades, revisions, separation] = await Promise.all([
      this.prisma.employeeRecord.findUnique({ where: { userId: id } }),
      this.prisma.labourContract.findMany({ where: { userId: id }, orderBy: { startsOn: 'desc' } }),
      this.prisma.certificate.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' } }),
      this.prisma.training.findMany({ where: { userId: id }, orderBy: { fromDay: 'desc' } }),
      this.prisma.gradeChange.findMany({ where: { userId: id }, orderBy: { effectiveOn: 'desc' } }),
      this.prisma.employeeRevision.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.separation.findUnique({ where: { userId: id } }),
    ]);
    const today = vnDay(new Date());
    const refused = await lapsed(this.prisma, trainings.map((t) => t.requestId));
    const canEdit = can(req.auth, EDIT);
    const open = canEdit || id === req.auth.sub;
    const hide = (v: string) => (open ? v : mask(v));
    const by = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(revisions.map((v) => v.byId))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    return {
      userId: u.id, name: u.fullName, code: u.employeeCode ?? '', email: u.email ?? '', phone: u.phone ?? '', active: u.status === 'ACTIVE',
      canEdit, canGrade: can(req.auth, 'ops.payroll'), mine: id === req.auth.sub,
      seats: u.holdings.map((h) => ({ title: h.position.title, startsOn: day(h.startsOn), endsOn: day(h.endsOn), current: day(h.startsOn)! <= today && (!h.endsOn || day(h.endsOn)! >= today) })),
      record: {
        birthDate: day(record?.birthDate ?? null), gender: record?.gender ?? '', idNumber: hide(record?.idNumber ?? ''), idIssuedOn: day(record?.idIssuedOn ?? null), idIssuedBy: record?.idIssuedBy ?? '',
        address: record?.address ?? '', personalEmail: record?.personalEmail ?? '', emergencyContact: record?.emergencyContact ?? '', education: record?.education ?? '',
        socialInsuranceNo: hide(record?.socialInsuranceNo ?? ''), joinedOn: day(record?.joinedOn ?? null), probationUntil: day(record?.probationUntil ?? null), note: record?.note ?? '',
        leftOn: day(record?.leftOn ?? null), leaveReason: record?.leaveReason ?? '', handover: { work: false, records: false, assets: false, access: false, ...(record?.handover as object) },
      },
      contracts: contracts.map((c) => ({ id: c.id, kind: c.kind, kindLabel: CONTRACT_KIND[c.kind], number: c.number, signedOn: day(c.signedOn), startsOn: day(c.startsOn), endsOn: day(c.endsOn), position: c.position, note: c.note, legalEntityCode: c.legalEntityCode, current: day(c.startsOn)! <= today && (!c.endsOn || day(c.endsOn)! >= today) })),
      certificates: certificates.map((c) => ({ id: c.id, name: c.name, number: c.number, issuer: c.issuer, issuedOn: day(c.issuedOn), expiresOn: day(c.expiresOn), required: c.required, expired: !!c.expiresOn && day(c.expiresOn)! < today, expiring: !!c.expiresOn && day(c.expiresOn)! >= today && day(c.expiresOn)! <= addDays(today, CERTIFICATE_NOTICE_DAYS) })),
      trainings: trainings.map((t) => ({
        id: t.id, course: t.course, provider: t.provider, fromDay: day(t.fromDay), toDay: day(t.toDay), hours: t.hours === null ? null : Number(t.hours), cost: t.cost === null ? null : Number(t.cost),
        committedUntil: day(t.committedUntil), result: t.result, planItemId: t.planItemId, evaluation: t.evaluation, evaluatedOn: day(t.evaluatedOn),
        contract: t.approved ? (t.requestId ? 'APPROVED' : null) : t.requestId && !refused.get(t.requestId) ? 'PENDING' : 'REFUSED',
      })),
      // Grade and step are rules everyone knows; the amounts behind them stay on the pay profile.
      grades: grades.map((g) => ({ id: g.id, grade: g.grade, step: g.step, effectiveOn: day(g.effectiveOn), decision: g.decision, reason: g.reason })),
      leaving: separation && open ? await this.leavingView(separation, record?.leftOn ?? null, req) : null,
      canConfirmHandover: !!separation && !separation.handoverConfirmedAt && (await this.isHeadOf(id, req)),
      revisions: open ? revisions.map((v) => ({ id: v.id, at: v.createdAt, by: by.get(v.byId) ?? '', reason: v.reason, changes: v.changes })) : [],
    };
  }

  @Put(':user')
  @Need(EDIT)
  async save(@Param('user') user: string, @Body(body(RecordDto)) dto: RecordDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    const current = await this.prisma.employeeRecord.findUnique({ where: { userId: id } });
    const data = {
      birthDate: opt(dto.birthDate), gender: dto.gender ?? '', idNumber: dto.idNumber ?? '', idIssuedOn: opt(dto.idIssuedOn), idIssuedBy: dto.idIssuedBy ?? '', address: dto.address ?? '',
      personalEmail: dto.personalEmail ?? '', emergencyContact: dto.emergencyContact ?? '', education: dto.education ?? '', socialInsuranceNo: dto.socialInsuranceNo ?? '',
      joinedOn: opt(dto.joinedOn), probationUntil: opt(dto.probationUntil), note: dto.note ?? '',
    };
    const changes = changesOf(recordValues(current), recordValues(data)!);
    if (!changes.length) return { ok: true };
    if (current && !dto.reason) throw new BadRequestException('Ghi lý do sửa hồ sơ.');
    await this.prisma.$transaction([
      this.prisma.employeeRecord.upsert({ where: { userId: id }, create: { userId: id, ...data }, update: data }),
      this.prisma.employeeRevision.create({ data: { userId: id, byId: req.auth.sub, reason: dto.reason || 'Lập hồ sơ', changes } }),
    ]);
    return { ok: true };
  }

  /** «Chỉnh phép»: HR records leave taken before the app and other corrections; a correction needs its reason. */
  @Put(':user/leave-adjustments/:year')
  @Need(EDIT)
  async fixLeave(@Param('user') user: string, @Param('year', ParseIntPipe) year: number, @Body(body(LeaveFixDto)) dto: LeaveFixDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    if (dto.adjust !== 0 && !dto.reason?.trim()) throw new BadRequestException('Ghi lý do điều chỉnh.');
    const data = { usedBefore: dto.usedBefore, adjust: dto.adjust, reason: dto.reason ?? '' };
    await this.prisma.leaveAdjustment.upsert({ where: { userId_year: { userId: id, year } }, create: { userId: id, year, ...data }, update: data });
    return leaveBalance(this.prisma, id, year);
  }

  @Post(':user/contracts')
  @Need(EDIT)
  async addContract(@Param('user') user: string, @Body(body(ContractDto)) dto: ContractDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    await this.renewalLimit(id, dto);
    await this.knownEntity(dto.legalEntityCode);
    return this.prisma.labourContract.create({ data: { userId: id, ...this.contract(dto) } });
  }

  @Put(':user/contracts/:id')
  @Need(EDIT)
  async editContract(@Param('user') user: string, @Param('id') rowId: string, @Body(body(ContractDto)) dto: ContractDto, @Req() req: AuthedRequest) {
    const id = this.who(user, req, true);
    await this.owned('labourContract', rowId, id);
    await this.renewalLimit(id, dto, rowId);
    await this.knownEntity(dto.legalEntityCode);
    await this.prisma.labourContract.update({ where: { id: rowId }, data: this.contract(dto) });
    return { ok: true };
  }

  @Delete(':user/contracts/:id')
  @Need(EDIT)
  async removeContract(@Param('user') user: string, @Param('id') rowId: string, @Req() req: AuthedRequest) {
    await this.owned('labourContract', rowId, this.who(user, req, true));
    await this.prisma.labourContract.delete({ where: { id: rowId } });
    return { ok: true };
  }

  @Post(':user/certificates')
  @Need(EDIT)
  async addCertificate(@Param('user') user: string, @Body(body(CertificateDto)) dto: CertificateDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    return this.prisma.certificate.create({ data: { userId: id, ...this.certificate(dto) } });
  }

  @Put(':user/certificates/:id')
  @Need(EDIT)
  async editCertificate(@Param('user') user: string, @Param('id') rowId: string, @Body(body(CertificateDto)) dto: CertificateDto, @Req() req: AuthedRequest) {
    await this.owned('certificate', rowId, this.who(user, req, true));
    await this.prisma.certificate.update({ where: { id: rowId }, data: this.certificate(dto) });
    return { ok: true };
  }

  @Delete(':user/certificates/:id')
  @Need(EDIT)
  async removeCertificate(@Param('user') user: string, @Param('id') rowId: string, @Req() req: AuthedRequest) {
    await this.owned('certificate', rowId, this.who(user, req, true));
    await this.prisma.certificate.delete({ where: { id: rowId } });
    return { ok: true };
  }

  @Post(':user/trainings')
  @Need(EDIT)
  async addTraining(@Param('user') user: string, @Body(body(TrainingDto)) dto: TrainingDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    const row = await this.prisma.training.create({ data: { userId: id, ...this.training(dto) } });
    await this.contractFor(row.id, req);
    return row;
  }

  @Put(':user/trainings/:id')
  @Need(EDIT)
  async editTraining(@Param('user') user: string, @Param('id') rowId: string, @Body(body(TrainingDto)) dto: TrainingDto, @Req() req: AuthedRequest) {
    await this.owned('training', rowId, this.who(user, req, true));
    await this.prisma.training.update({ where: { id: rowId }, data: this.training(dto) });
    await this.contractFor(rowId, req);
    return { ok: true };
  }

  @Delete(':user/trainings/:id')
  @Need(EDIT)
  async removeTraining(@Param('user') user: string, @Param('id') rowId: string, @Req() req: AuthedRequest) {
    await this.owned('training', rowId, this.who(user, req, true));
    await this.prisma.training.delete({ where: { id: rowId } });
    return { ok: true };
  }

  /** A raise in grade or step is a pay decision: whoever runs payroll records it (Phụ lục B §8.1). */
  @Post(':user/grades')
  @Need('ops.payroll')
  async addGrade(@Param('user') user: string, @Body(body(GradeDto)) dto: GradeDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    const row = await this.prisma.gradeChange.create({ data: { userId: id, grade: dto.grade, step: dto.step, effectiveOn: new Date(dto.effectiveOn), decision: dto.decision ?? '', reason: dto.reason } });
    await applyGrades(this.prisma, vnDay(new Date()), id);
    return row;
  }

  @Delete(':user/grades/:id')
  @Need('ops.payroll')
  async removeGrade(@Param('user') user: string, @Param('id') rowId: string, @Req() req: AuthedRequest) {
    const id = this.who(user, req, true);
    await this.owned('gradeChange', rowId, id);
    await this.prisma.gradeChange.delete({ where: { id: rowId } });
    await applyGrades(this.prisma, vnDay(new Date()), id);
    return { ok: true };
  }

  /** QT-NS-05 step 1: the last working day; the seats end on it, the head and IT hear of it, the account closes that evening. */
  @Post(':user/leave')
  @HttpCode(200)
  @Need(EDIT)
  async leave(@Param('user') user: string, @Body(body(LeaveDto)) dto: LeaveDto, @Req() req: AuthedRequest) {
    const id = await this.exists(this.who(user, req, true));
    if (id === req.auth.sub) throw new ForbiddenException('Không tự ghi nghỉ việc cho mình.');
    if (dto.leftOn < dto.noticeOn) throw new BadRequestException('Ngày làm việc cuối trước ngày nhận đơn.');
    if (dto.receiverId === id) throw new BadRequestException('Người nhận bàn giao phải là người khác.');
    const leftOn = new Date(dto.leftOn);
    const holdings = await this.prisma.positionHolder.findMany({ where: { userId: id, OR: [{ endsOn: null }, { endsOn: { gt: leftOn } }] }, include: { position: { select: { reportsTo: true } } } });
    if (holdings.some((h) => h.startsOn > leftOn)) throw new BadRequestException('Có vị trí bắt đầu sau ngày nghỉ; bỏ vị trí đó trước.');
    await this.prisma.$transaction([
      this.prisma.employeeRecord.upsert({ where: { userId: id }, create: { userId: id, leftOn, leaveReason: dto.reason }, update: { leftOn, leaveReason: dto.reason } }),
      this.prisma.positionHolder.updateMany({ where: { id: { in: holdings.map((h) => h.id) } }, data: { endsOn: leftOn } }),
      this.prisma.separation.upsert({
        where: { userId: id }, create: { userId: id, kind: dto.kind, noticeOn: new Date(dto.noticeOn), receiverId: dto.receiverId ?? null, plan: dto.plan },
        update: { kind: dto.kind, noticeOn: new Date(dto.noticeOn), receiverId: dto.receiverId ?? null, plan: dto.plan, approved: false, handoverConfirmedAt: null, handoverConfirmedById: null },
      }),
    ]);
    // Step 1: the decision and the handover plan go to BOD-01 (2 days).
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: LEAVING_RULE, docRef: `NGHIVIEC-${id.slice(0, 8)}`, title: `${SEPARATION_KIND[dto.kind]}: ${(await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { fullName: true } })).fullName}, làm việc đến ${dto.leftOn.split('-').reverse().join('/')}`,
      amount: 0, link: `/ho-so-nhan-su/${id}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { userId: id },
    });
    await this.prisma.separation.update({ where: { userId: id }, data: { requestId: approval.id } });
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { fullName: true } });
    const heads = [...new Set(holdings.map((h) => h.position.reportsTo).filter((x): x is string => !!x)), 'HOME-ADM-04'];
    const people = [...new Set((await Promise.all(heads.map((h) => this.notifications.holdersOf(h)))).flat())];
    await this.notifications.notify(people, { title: `${u.fullName} nghỉ việc từ ${day(leftOn)!.split('-').reverse().join('/')}`, body: 'Bàn giao công việc, hồ sơ, tài sản; thu hồi tài khoản, thiết bị', link: `/ho-so-nhan-su/${id}` });
    await closeLeavers(this.prisma);
    return { ok: true };
  }

  /** Taken back before the account has closed: the seats ended for the leaving are reopened. */
  @Post(':user/leave/cancel')
  @HttpCode(200)
  @Need(EDIT)
  async cancelLeave(@Param('user') user: string, @Req() req: AuthedRequest) {
    const id = this.who(user, req, true);
    const r = await this.prisma.employeeRecord.findUnique({ where: { userId: id } });
    if (!r?.leftOn) throw new ConflictException('Người này chưa ghi nghỉ việc.');
    if ((await this.prisma.user.findUnique({ where: { id }, select: { status: true } }))?.status === 'DISABLED') throw new ConflictException('Tài khoản đã đóng; mở lại tài khoản và giao vị trí ở Quản trị hệ thống.');
    await this.prisma.$transaction([
      this.prisma.positionHolder.updateMany({ where: { userId: id, endsOn: r.leftOn }, data: { endsOn: null } }),
      this.prisma.employeeRecord.update({ where: { userId: id }, data: { leftOn: null, leaveReason: '', handover: {} } }),
      this.prisma.separation.deleteMany({ where: { userId: id } }),
    ]);
    const sep = await this.prisma.approvalRequest.findMany({ where: { ruleCode: { in: [LEAVING_RULE, SETTLEMENT_RULE] }, status: 'PENDING', payload: { path: ['userId'], equals: id } }, select: { id: true } });
    for (const a of sep) await this.approvals.cancel(a.id, req.auth.sub).catch(() => undefined);
    return { ok: true };
  }

  @Put(':user/handover')
  @Need(EDIT)
  async handover(@Param('user') user: string, @Body(body(HandoverDto)) dto: HandoverDto, @Req() req: AuthedRequest) {
    const id = this.who(user, req, true);
    const r = await this.prisma.employeeRecord.findUnique({ where: { userId: id } });
    if (!r?.leftOn) throw new ConflictException('Người này chưa ghi nghỉ việc.');
    await this.prisma.employeeRecord.update({ where: { userId: id }, data: { handover: { ...dto } } });
    return { ok: true };
  }

  /** Step 2: the head checks the handover record with the receiver. */
  @Post(':user/handover/confirm')
  @HttpCode(200)
  async confirmHandover(@Param('user') user: string, @Req() req: AuthedRequest) {
    const id = this.uuid(user);
    if (!(await this.isHeadOf(id, req))) throw new ForbiddenException('Trưởng bộ phận của người nghỉ xác nhận bàn giao.');
    const s = await this.prisma.separation.findUnique({ where: { userId: id } });
    if (!s) throw new ConflictException('Người này chưa ghi nghỉ việc.');
    await this.prisma.separation.update({ where: { userId: id }, data: { handoverConfirmedAt: new Date(), handoverConfirmedById: req.auth.sub } });
    return { ok: true };
  }

  /** Step 4: the settlement, sent to FIN-01 to check and BOD-01 to approve; a change after a refusal sends it again. */
  @Put(':user/settlement')
  @Need(EDIT)
  async settle(@Param('user') user: string, @Body(body(SettlementDto)) dto: SettlementDto, @Req() req: AuthedRequest) {
    const id = this.uuid(user);
    const s = await this.prisma.separation.findUnique({ where: { userId: id } });
    if (!s) throw new ConflictException('Người này chưa ghi nghỉ việc.');
    if (s.settlementApproved) throw new ConflictException('Quyết toán đã được duyệt.');
    if (s.settlementRequestId && !(await lapsed(this.prisma, [s.settlementRequestId])).get(s.settlementRequestId)) throw new ConflictException('Quyết toán đang chờ duyệt.');
    const settlement: Settlement = { ...dto, note: dto.note ?? '' };
    const total = settlementTotal(settlement);
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { fullName: true } });
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: SETTLEMENT_RULE, docRef: `QUYETTOAN-${id.slice(0, 8)}`, title: `Quyết toán nghỉ việc ${u.fullName}: ${total < 0 ? 'thu lại' : 'chi'} ${Math.abs(total).toLocaleString('vi-VN')} đ`,
      amount: Math.abs(total), link: `/ho-so-nhan-su/${id}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { userId: id },
    });
    await this.prisma.separation.update({ where: { userId: id }, data: { settlement: { ...settlement }, settlementTotal: total, settlementRequestId: approval.id } });
    return { ok: true, total };
  }

  @Post(':user/settlement/paid')
  @HttpCode(200)
  async settlementPaid(@Param('user') user: string, @Req() req: AuthedRequest) {
    if (!can(req.auth, 'fin.pay', 'ops.payroll')) throw new ForbiddenException('Bạn không ghi nhận chi được.');
    const id = this.uuid(user);
    const s = await this.prisma.separation.findUnique({ where: { userId: id } });
    if (!s?.settlementApproved) throw new ConflictException('Quyết toán chưa được duyệt.');
    await this.prisma.separation.update({ where: { userId: id }, data: { paidAt: new Date() } });
    return { ok: true };
  }

  /** Step 5: the exit interview; the successor and the replacement follow from it. */
  @Put(':user/exit')
  @Need(EDIT)
  async exitInterview(@Param('user') user: string, @Body(body(ExitDto)) dto: ExitDto) {
    const id = this.uuid(user);
    if (!(await this.prisma.separation.findUnique({ where: { userId: id } }))) throw new ConflictException('Người này chưa ghi nghỉ việc.');
    await this.prisma.separation.update({ where: { userId: id }, data: { exit: { ...dto, feedback: dto.feedback ?? '', successor: dto.successor ?? '' }, exitOn: new Date(vnDay(new Date())) } });
    return { ok: true };
  }

  /** What the leaving tab shows: notice asked and given, the approvals, and the settlement as drafted or proposed. */
  private async leavingView(s: NonNullable<Awaited<ReturnType<PrismaService['separation']['findUnique']>>>, leftOnDate: Date | null, req: AuthedRequest) {
    const leftOn = day(leftOnDate)!;
    const contract = await this.prisma.labourContract.findFirst({ where: { userId: s.userId, startsOn: { lte: leftOnDate ?? new Date() } }, orderBy: { startsOn: 'desc' } });
    const required = noticeDays(s.kind, contract && { kind: contract.kind, startsOn: day(contract.startsOn)!, endsOn: day(contract.endsOn) });
    const refused = await lapsed(this.prisma, [s.requestId, s.settlementRequestId]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [s.receiverId, s.handoverConfirmedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return {
      kind: s.kind, kindLabel: SEPARATION_KIND[s.kind], noticeOn: day(s.noticeOn), notice: { required, given: daysBetweenDays(day(s.noticeOn)!, leftOn) },
      receiverId: s.receiverId, receiver: s.receiverId ? names.get(s.receiverId) ?? '' : '', plan: s.plan,
      decision: s.approved ? 'APPROVED' : s.requestId && !refused.get(s.requestId) ? 'PENDING' : 'REFUSED',
      handoverConfirmedAt: s.handoverConfirmedAt, handoverConfirmedBy: s.handoverConfirmedById ? names.get(s.handoverConfirmedById) ?? '' : '',
      settlement: (s.settlement as Settlement | null) ?? (can(req.auth, EDIT) ? await this.draftSettlement(s.userId, s.kind, leftOn) : null),
      settlementTotal: s.settlementTotal === null ? null : Number(s.settlementTotal),
      settlementState: s.paidAt ? 'PAID' : s.settlementApproved ? 'APPROVED' : s.settlementRequestId && !refused.get(s.settlementRequestId) ? 'PENDING' : s.settlementRequestId ? 'REFUSED' : 'DRAFT',
      settleBy: addDays(leftOn, SETTLEMENT_DAYS), exit: s.exit, exitOn: day(s.exitOn), exitBy: addDays(leftOn, EXIT_DAYS),
    };
  }

  /** A first draft from the data the app holds; HR corrects it before sending. */
  private async draftSettlement(userId: string, kind: SeparationKind, leftOn: string): Promise<Settlement> {
    const month = leftOn.slice(0, 7), year = Number(leftOn.slice(0, 4));
    const [profile, record, holidays, leave, period, trainings, advances] = await Promise.all([
      this.prisma.payProfile.findUnique({ where: { userId } }),
      this.prisma.employeeRecord.findUnique({ where: { userId } }),
      this.prisma.holiday.findMany({ where: { day: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, select: { day: true } }).then((h) => new Set(h.map((x) => day(x.day)!))),
      this.prisma.attendanceRequest.findMany({ where: { userId, kind: 'ANNUAL_LEAVE', status: 'APPROVED', fromDay: { lte: new Date(`${year}-12-31`) }, toDay: { gte: new Date(`${year}-01-01`) } } }),
      this.prisma.payPeriod.findUnique({ where: { month }, select: { status: true } }),
      this.prisma.training.findMany({ where: { userId, committedUntil: { gt: new Date(leftOn) } } }),
      this.prisma.spendRequest.findMany({ where: { createdById: userId, kind: 'ADVANCE', status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] } }, select: { id: true, amount: true } }),
    ]);
    const scale = profile ? await this.prisma.salaryScale.findFirst({ where: { grade: profile.grade, step: profile.step } }) : null;
    const daily = scale ? Number(scale.amount) / (standardDays(month, holidays) || 1) : 0;
    const salaryDays = period && ['APPROVED', 'PAID'].includes(period.status) ? 0 : daysOf(month).filter((d) => d <= leftOn).reduce((n, d) => n + dayWeight(d, holidays), 0);
    const used = leave.reduce((n, r) => n + rangeDays(day(r.fromDay)!, day(r.toDay)!).filter((d) => d.startsWith(String(year))).reduce((m, d) => m + (r.half ? 0.5 : dayWeight(d, holidays)), 0), 0);
    // Labour Code art. 113: leave earned this year pro rata to the months worked, plus what was carried, less what was taken.
    const earned = (leaveEntitlement(profile?.grade ?? 'N3', day(record?.joinedOn ?? null), year) * Number(leftOn.slice(5, 7))) / 12;
    const { carried } = await leaveBalance(this.prisma, userId, year, leftOn);
    const leaveDays = Math.max(0, Math.round((earned + carried - used) * 2) / 2);
    const settled = new Set((await this.prisma.spendRequest.findMany({ where: { advanceId: { in: advances.map((a) => a.id) }, kind: 'SETTLEMENT', status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] } }, select: { advanceId: true } })).map((x) => x.advanceId));
    return {
      salaryDays, salary: Math.round(daily * salaryDays), leaveDays, leave: Math.round(daily * leaveDays),
      advance: advances.filter((a) => !settled.has(a.id)).reduce((n, a) => n + Number(a.amount), 0),
      trainingRefund: kind === 'RESIGN' ? trainings.reduce((n, t) => n + trainingRefund({ cost: Number(t.cost ?? 0), toDay: day(t.toDay)!, committedUntil: day(t.committedUntil) }, leftOn), 0) : 0,
      other: 0, note: '', insuranceClosed: false,
    };
  }

  /** The head of the seat the person holds, or held until leaving; with no head in place, HR. */
  private async isHeadOf(userId: string, req: AuthedRequest) {
    const seat = await this.prisma.positionHolder.findFirst({ where: { userId }, orderBy: [{ endsOn: { sort: 'desc', nulls: 'first' } }], select: { position: { select: { reportsTo: true } } } });
    const head = seat?.position.reportsTo;
    if (head && (await this.notifications.holdersOf(head)).length) return (await this.auth.positionsOf(req.auth.sub)).includes(head) && userId !== req.auth.sub;
    return can(req.auth, EDIT) && userId !== req.auth.sub;
  }

  /** Read: oneself, staff-file readers, and the person's head (QT-NS-01, 05 need the head). */
  private async readable(user: string, req: AuthedRequest) {
    const id = user === 'me' ? req.auth.sub : this.uuid(user);
    if (id === req.auth.sub || can(req.auth, ...VIEW) || (await this.isHeadOf(id, req))) return id;
    throw new ForbiddenException('Bạn chỉ xem được hồ sơ của mình.');
  }

  private uuid(user: string) {
    if (!/^[0-9a-f-]{36}$/i.test(user)) throw new NotFoundException('Không tìm thấy người.');
    return user;
  }

  private async knownEntity(code: string | null | undefined) {
    if (code && !(await this.prisma.legalEntity.findUnique({ where: { code }, select: { code: true } }))) throw new BadRequestException('Không có pháp nhân này.');
  }

  private contract(dto: ContractDto) {
    if (dto.endsOn && dto.endsOn < dto.startsOn) throw new BadRequestException('Ngày hết hạn trước ngày bắt đầu.');
    return { kind: dto.kind, number: dto.number ?? '', signedOn: new Date(dto.signedOn), startsOn: new Date(dto.startsOn), endsOn: dto.kind === 'INDEFINITE' ? null : opt(dto.endsOn), position: dto.position ?? '', note: dto.note ?? '', legalEntityCode: dto.legalEntityCode ?? null };
  }

  private async renewalLimit(userId: string, dto: ContractDto, except?: string) {
    if (dto.kind !== 'FIXED') return;
    const fixed = await this.prisma.labourContract.count({ where: { userId, kind: 'FIXED', ...(except && { id: { not: except } }) } });
    if (fixed >= MAX_FIXED_CONTRACTS) throw new BadRequestException('Đã ký 2 hợp đồng xác định thời hạn; hợp đồng tiếp theo phải là không xác định thời hạn (Bộ luật Lao động, Điều 20).');
  }

  private certificate(dto: CertificateDto) {
    return { name: dto.name, number: dto.number ?? '', issuer: dto.issuer ?? '', issuedOn: opt(dto.issuedOn), expiresOn: opt(dto.expiresOn), required: dto.required ?? false };
  }

  /** QT-NS-04 step 3: from 10 million the course waits for BOD-01; a refused or withdrawn request is sent again on the next save. */
  private async contractFor(id: string, req: AuthedRequest) {
    const t = await this.prisma.training.findUniqueOrThrow({ where: { id } });
    const big = Number(t.cost ?? 0) >= COMMITMENT_COST;
    if (!big) { if (!t.approved) await this.prisma.training.update({ where: { id }, data: { approved: true, requestId: null } }); return; }
    if (t.approved && t.requestId) return;
    if (t.requestId && !(await lapsed(this.prisma, [t.requestId])).get(t.requestId)) return;
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: t.userId }, select: { fullName: true } });
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: TRAINING_CONTRACT_RULE, docRef: `DAOTAO-${u.fullName}`, title: `Hợp đồng đào tạo ${u.fullName}: ${t.course}, cam kết đến ${day(t.committedUntil)!.split('-').reverse().join('/')}`, amount: Number(t.cost),
      link: `/ho-so-nhan-su/${t.userId}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { id },
    });
    await this.prisma.training.update({ where: { id }, data: { approved: false, requestId: approval.id } });
  }

  private training(dto: TrainingDto) {
    if (dto.toDay < dto.fromDay) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu.');
    if ((dto.cost ?? 0) >= COMMITMENT_COST && !dto.committedUntil) throw new BadRequestException('Khoá từ 10 triệu cần hợp đồng đào tạo: ghi hạn cam kết làm việc.');
    return { course: dto.course, provider: dto.provider ?? '', fromDay: new Date(dto.fromDay), toDay: new Date(dto.toDay), hours: dto.hours ?? null, cost: dto.cost ?? null, committedUntil: opt(dto.committedUntil), result: dto.result ?? '', planItemId: dto.planItemId ?? null };
  }

  private who(user: string, req: AuthedRequest, edit: boolean) {
    const id = user === 'me' ? req.auth.sub : user;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException('Không tìm thấy người.');
    if (!edit && id !== req.auth.sub && !can(req.auth, ...VIEW)) throw new ForbiddenException('Bạn chỉ xem được hồ sơ của mình.');
    return id;
  }

  private async exists(id: string) {
    if (!(await this.prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy người.');
    return id;
  }

  private async owned(model: 'labourContract' | 'certificate' | 'training' | 'gradeChange', id: string, userId: string) {
    const row = /^[0-9a-f-]{36}$/i.test(id) ? await (this.prisma[model] as unknown as { findUnique: (a: object) => Promise<{ userId: string } | null> }).findUnique({ where: { id } }) : null;
    if (!row || row.userId !== userId) throw new NotFoundException('Không tìm thấy dòng này.');
  }
}

function rangeDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
