import { randomBytes } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { nextEmployeeCode } from '../accounts/accounts.controller';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { openFile } from '../files/storage';
import type { Candidate, CandidateStage, HiringRequest, ProbationResult } from '../generated/prisma/client';
import { partsOf } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { meetsBar, type Group } from './competency';
import { applyGrades } from './staff.controller';

const HR = 'ops.staff' as const;
export const HIRING_RULE = 'HIRING';
export const OFFER_RULE = 'OFFER';
export const PROBATION_RULE = 'PROBATION';
/** QT-NS-01: from approval to the first day in 45 days. */
export const HIRING_DAYS = 45;
/** Labour Code 2019 art. 25: up to 180 days for a manager, 60 for a job needing a college degree or more. */
export const probationDays = (grade: string) => (grade === 'N1' || grade === 'N2' ? 180 : 60);
const GRADES = ['N1', 'N2', 'N3', 'N4', 'N5'] as const;
const STAGES: CandidateStage[] = ['NEW', 'SHORTLIST', 'INTERVIEW', 'REJECTED'];
const RESULTS: ProbationResult[] = ['PASS', 'EXTEND', 'FAIL'];
export const ONBOARDING = ['rules', 'erp', 'ai', 'safety', 'account', 'device'] as const;
const date = () => IsDateString({ strict: true });

class HiringDto {
  @IsString() @Length(3, 30) positionCode!: string;
  @IsInt() @Min(1) @Max(20) headcount!: number;
  @Transform(lines) @IsString() @Length(5, 2000) reason!: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000_000) budget?: number | null;
  @date() neededBy!: string;
}
class CandidateDto {
  @Transform(trim) @IsString() @Length(2, 200) fullName!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @Transform(trim) @ValidateIf((d: CandidateDto) => !!d.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) source?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsIn(STAGES) stage?: CandidateStage;
}
class LevelRow {
  @IsUUID() competencyId!: string;
  @IsInt() @Min(1) @Max(5) level!: number;
}
class InterviewDto {
  @date() on!: string;
  @Transform(trim) @IsString() @Length(2, 500) panel!: string;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => LevelRow) levels!: LevelRow[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class OfferDto {
  @IsIn(GRADES) grade!: string;
  @IsInt() @Min(1) @Max(5) step!: number;
  @date() startOn!: string;
  @IsBoolean() backgroundChecked!: boolean;
  @IsBoolean() conflictChecked!: boolean;
}
class ProbationDto {
  @IsIn(RESULTS) result!: ProbationResult;
  @Transform(lines) @IsString() @Length(5, 2000) note!: string;
  @ValidateIf((d: ProbationDto) => d.result === 'PASS') @IsIn(GRADES) grade?: string;
  @ValidateIf((d: ProbationDto) => d.result === 'PASS') @IsInt() @Min(1) @Max(5) step?: number;
}
class OnboardingDto {
  @IsBoolean() rules!: boolean;
  @IsBoolean() erp!: boolean;
  @IsBoolean() ai!: boolean;
  @IsBoolean() safety!: boolean;
  @IsBoolean() account!: boolean;
  @IsBoolean() device!: boolean;
}

async function bytes(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of await openFile(key)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/**
 * QT-NS-01 Tuyển dụng và hội nhập: the head's request, applicants screened against the seat's competencies,
 * the interview, the offer, the first day with account and probation contract, onboarding and the probation review.
 */
@Controller('hiring')
@UseGuards(AccessTokenGuard)
export class HiringController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    approvals.onApproved(HIRING_RULE, async (r) => {
      const h = await this.prisma.hiringRequest.update({ where: { id: (r.payload as { id: string }).id }, data: { state: 'APPROVED', approvedAt: new Date() } });
      await this.notifications.notify([...(await this.notifications.holdersOf('HOME-ADM-03')), h.createdById], { title: `Đã duyệt tuyển ${h.code}`, body: 'Đăng tin và sàng lọc hồ sơ', link: `/tuyen-dung/${h.id}` });
    });
    approvals.onApproved(OFFER_RULE, async (r) => {
      await this.prisma.candidate.update({ where: { id: (r.payload as { id: string }).id }, data: { offerApproved: true } });
    });
    approvals.onApproved(PROBATION_RULE, async (r) => this.probationApproved((r.payload as { id: string }).id));
  }

  /** HR sees every request; a head sees the ones they raised. */
  @Get()
  async list(@Req() req: AuthedRequest) {
    const hr = can(req.auth, HR);
    const rows = await this.prisma.hiringRequest.findMany({ where: hr ? {} : { createdById: req.auth.sub }, include: { candidates: { select: { stage: true } } }, orderBy: { createdAt: 'desc' } });
    await this.catchUp(rows);
    const titles = await this.titles();
    const today = vnDay(new Date());
    const waiting = await Promise.all(rows.map((h) => (h.state === 'PENDING' ? this.approvals.waitingOn(h.requestId, req.auth.sub, req.auth.positions) : null)));
    return {
      canHr: hr, canAsk: hr || (await this.headSeats(req)).length > 0,
      rows: rows.map((h, i) => ({
        id: h.id, code: h.code, waiting: waiting[i], seat: titles.get(h.positionCode) ?? h.positionCode, headcount: h.headcount, neededBy: day(h.neededBy), state: h.state,
        candidates: h.candidates.length, hired: h.candidates.filter((c) => c.stage === 'HIRED').length,
        late: h.state === 'APPROVED' && !!h.approvedAt && addDays(vnDay(h.approvedAt), HIRING_DAYS) < today,
      })),
      probation: await this.onProbation(req),
    };
  }

  /** The seats this person may ask people for: those reporting to a seat they hold; HR may ask for any. */
  @Get('seats')
  async seats(@Req() req: AuthedRequest) {
    const all = await this.prisma.position.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { code: true, title: true, reportsTo: true } });
    const mine = await this.auth.positionsOf(req.auth.sub);
    const scale = await this.prisma.salaryScale.findMany();
    return {
      seats: all.filter((p) => can(req.auth, HR) || (p.reportsTo && mine.includes(p.reportsTo))).map((p) => ({ code: p.code, title: p.title })),
      scale: scale.map((s) => ({ grade: s.grade, step: s.step, amount: Number(s.amount) })),
    };
  }

  /** Step 1: sent at once to ADM-01 to check and BOD-01 to approve. */
  @Post()
  async ask(@Body(body(HiringDto)) dto: HiringDto, @Req() req: AuthedRequest) {
    const seat = await this.prisma.position.findUnique({ where: { code: dto.positionCode }, select: { title: true, reportsTo: true } });
    if (!seat) throw new NotFoundException('Không tìm thấy vị trí.');
    const mine = await this.auth.positionsOf(req.auth.sub);
    if (!can(req.auth, HR) && !(seat.reportsTo && mine.includes(seat.reportsTo))) throw new ForbiddenException('Chỉ trưởng bộ phận của vị trí này đề nghị tuyển.');
    const year = vnDay(new Date()).slice(0, 4);
    const n = await this.prisma.hiringRequest.count({ where: { code: { startsWith: `YCTD-${year}-` } } });
    const code = `YCTD-${year}-${String(n + 1).padStart(3, '0')}`;
    const h = await this.prisma.hiringRequest.create({ data: { code, positionCode: dto.positionCode, headcount: dto.headcount, reason: dto.reason, budget: dto.budget ?? null, neededBy: new Date(dto.neededBy), createdById: req.auth.sub } });
    const approval = await this.approvals.submit({
      ruleCode: HIRING_RULE, docRef: code, title: `Đề nghị tuyển ${dto.headcount} ${seat.title}`, amount: (dto.budget ?? 0) * dto.headcount,
      link: `/tuyen-dung/${h.id}`, createdById: req.auth.sub, preparerPosition: mine.find((m) => m === seat.reportsTo) ?? mine[0], payload: { id: h.id },
    });
    await this.prisma.hiringRequest.update({ where: { id: h.id }, data: { requestId: approval.id } });
    return { id: h.id, code };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const h = await this.request(id, req);
    await this.catchUp([h]);
    const fresh = await this.prisma.hiringRequest.findUniqueOrThrow({ where: { id }, include: { candidates: { orderBy: { createdAt: 'asc' } } } });
    const titles = await this.titles();
    const competencies = await this.competencies(fresh.positionCode);
    return {
      id: fresh.id, code: fresh.code, positionCode: fresh.positionCode, seat: titles.get(fresh.positionCode) ?? fresh.positionCode, headcount: fresh.headcount, reason: fresh.reason,
      budget: fresh.budget === null ? null : Number(fresh.budget), neededBy: day(fresh.neededBy), state: fresh.state, requestId: fresh.requestId,
      waiting: fresh.state === 'PENDING' ? await this.approvals.waitingOn(fresh.requestId, req.auth.sub, req.auth.positions) : null,
      approvedAt: fresh.approvedAt, due: fresh.approvedAt ? addDays(vnDay(fresh.approvedAt), HIRING_DAYS) : null, canHr: can(req.auth, HR),
      competencies, aiReady: this.reader.configured(),
      candidates: fresh.candidates.map((c) => this.candidate(c)),
    };
  }

  @Post(':id/close')
  @HttpCode(200)
  async close(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const h = await this.request(id, req);
    if (h.state === 'CLOSED' || h.state === 'CANCELLED') throw new ConflictException('Đề nghị đã đóng.');
    if (h.state === 'PENDING' && h.requestId) await this.approvals.cancel(h.requestId, req.auth.sub).catch(() => undefined);
    await this.prisma.hiringRequest.update({ where: { id }, data: { state: h.state === 'PENDING' ? 'CANCELLED' : 'CLOSED', closedAt: new Date() } });
    return { ok: true };
  }

  @Post(':id/candidates')
  async addCandidate(@Param('id', ParseUUIDPipe) id: string, @Body(body(CandidateDto)) dto: CandidateDto, @Req() req: AuthedRequest) {
    this.hr(req);
    const h = await this.request(id, req);
    if (h.state !== 'APPROVED') throw new ConflictException('Đề nghị tuyển chưa được duyệt hoặc đã đóng.');
    const c = await this.prisma.candidate.create({ data: { hiringId: id, fullName: dto.fullName, phone: dto.phone ?? '', email: dto.email ?? '', source: dto.source ?? '', note: dto.note ?? '' } });
    return { id: c.id };
  }

  @Get('candidates/:id')
  async getCandidate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c0 = await this.candidateOf(id);
    const h = await this.request(c0.hiringId, req);
    await this.catchUp([h]);
    const c = await this.candidateOf(id);
    const scale = await this.prisma.salaryScale.findMany();
    return {
      ...this.candidate(c), hiringId: h.id, hiringCode: h.code, seat: (await this.titles()).get(h.positionCode) ?? h.positionCode, canHr: can(req.auth, HR), aiReady: this.reader.configured(),
      competencies: await this.competencies(h.positionCode), scale: scale.map((s) => ({ grade: s.grade, step: s.step, amount: Number(s.amount) })),
    };
  }

  @Put('candidates/:id')
  async editCandidate(@Param('id', ParseUUIDPipe) id: string, @Body(body(CandidateDto)) dto: CandidateDto, @Req() req: AuthedRequest) {
    this.hr(req);
    const c = await this.candidateOf(id);
    if (c.stage === 'HIRED') throw new ConflictException('Ứng viên đã nhận việc.');
    if (dto.stage && c.stage === 'OFFER' && dto.stage !== 'REJECTED') throw new ConflictException('Đã trình thư mời; chỉ còn từ chối được.');
    await this.prisma.candidate.update({ where: { id }, data: { fullName: dto.fullName, phone: dto.phone ?? '', email: dto.email ?? '', source: dto.source ?? '', note: dto.note ?? '', ...(dto.stage && { stage: dto.stage }) } });
    return { ok: true };
  }

  /** Step 2: the AI reads the CV attached to the applicant against the seat's competencies; a person decides. */
  @Post('candidates/:id/screen')
  @HttpCode(200)
  async screen(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.hr(req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI đọc hồ sơ.');
    const c = await this.candidateOf(id);
    const h = await this.prisma.hiringRequest.findUniqueOrThrow({ where: { id: c.hiringId } });
    const file = await this.prisma.storedFile.findFirst({ where: { ownerType: 'candidate', ownerId: id, deletedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!file) throw new BadRequestException('Đính kèm CV của ứng viên trước.');
    const { parts, note } = await partsOf(file.name, await bytes(file.storageKey));
    const competencies = await this.competencies(h.positionCode);
    const a = await this.reader.screen({ fileName: file.name, note, parts, seat: (await this.titles()).get(h.positionCode) ?? h.positionCode, competencies: competencies.map((x) => ({ id: x.id, name: x.name, required: x.required, evidence: x.evidence })) });
    await this.prisma.candidate.update({ where: { id }, data: { screening: { ...a }, ...(c.stage === 'NEW' && a.fit >= 0.6 && { stage: 'SHORTLIST' }) } });
    return a;
  }

  /** Step 3: levels the panel observed, read against Phụ lục A §7.1. */
  @Put('candidates/:id/interview')
  async interview(@Param('id', ParseUUIDPipe) id: string, @Body(body(InterviewDto)) dto: InterviewDto, @Req() req: AuthedRequest) {
    this.hr(req);
    const c = await this.candidateOf(id);
    if (['OFFER', 'HIRED'].includes(c.stage)) throw new ConflictException('Đã qua bước phỏng vấn.');
    const h = await this.prisma.hiringRequest.findUniqueOrThrow({ where: { id: c.hiringId } });
    const competencies = await this.competencies(h.positionCode);
    const levels = Object.fromEntries(dto.levels.map((l) => [l.competencyId, l.level]));
    if (competencies.some((x) => !levels[x.id])) throw new BadRequestException('Chấm đủ mọi năng lực của vị trí.');
    const passed = meetsBar(competencies.map((x) => ({ group: x.group, required: x.required, level: levels[x.id]! })));
    await this.prisma.candidate.update({ where: { id }, data: { interview: { on: dto.on, panel: dto.panel, note: dto.note ?? '', levels }, passed, stage: 'INTERVIEW' } });
    return { passed };
  }

  /** Step 4: pay from the scale, background and conflict-of-interest checked, approved by BOD-01. */
  @Post('candidates/:id/offer')
  @HttpCode(200)
  async offer(@Param('id', ParseUUIDPipe) id: string, @Body(body(OfferDto)) dto: OfferDto, @Req() req: AuthedRequest) {
    this.hr(req);
    const c = await this.candidateOf(id);
    if (c.stage !== 'INTERVIEW' || !c.passed) throw new ConflictException('Chỉ trình thư mời cho ứng viên đạt phỏng vấn.');
    if (!dto.backgroundChecked || !dto.conflictChecked) throw new BadRequestException('Kiểm tra lý lịch và xung đột lợi ích trước khi trình thư mời.');
    const pay = await this.prisma.salaryScale.findFirst({ where: { grade: dto.grade, step: dto.step } });
    const h = await this.prisma.hiringRequest.findUniqueOrThrow({ where: { id: c.hiringId } });
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: OFFER_RULE, docRef: `${h.code}-${c.fullName}`, title: `Thư mời ${c.fullName} · ${(await this.titles()).get(h.positionCode)} · ${dto.grade} bậc ${dto.step}`, amount: Number(pay?.amount ?? 0),
      link: `/tuyen-dung/ung-vien/${id}`, createdById: req.auth.sub, preparerPosition: seats[0], payload: { id },
    });
    await this.prisma.candidate.update({ where: { id }, data: { stage: 'OFFER', grade: dto.grade, step: dto.step, startOn: new Date(dto.startOn), backgroundChecked: true, conflictChecked: true, offerRequestId: approval.id, offerApproved: false } });
    return { ok: true };
  }

  /**
   * Step 5, the first day: an account with an employee code, the seat, the staff file with its probation and a
   * probation contract; IT hands over the account and device, the head runs the two weeks of onboarding.
   */
  @Post('candidates/:id/hire')
  @HttpCode(200)
  async hire(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    this.hr(req);
    const c = await this.candidateOf(id);
    if (c.stage !== 'OFFER' || !c.offerApproved) throw new ConflictException('Thư mời chưa được duyệt.');
    const h = await this.prisma.hiringRequest.findUniqueOrThrow({ where: { id: c.hiringId } });
    const startOn = day(c.startOn)!;
    const probationUntil = addDays(startOn, probationDays(c.grade!) - 1);
    // An e-mail gives the username; otherwise «Nguyễn Văn An» signs in as an.nv.
    const words = fold(c.fullName).toLowerCase().split(/\s+/).filter(Boolean);
    const base = (c.email ? c.email.split('@')[0]!.toLowerCase() : `${words.at(-1)}.${words.slice(0, -1).map((w) => w[0]).join('')}`).replace(/[^a-z0-9._-]/g, '');
    let username = base.length >= 3 ? base : `nv.${base}`;
    for (let i = 2; await this.prisma.user.findUnique({ where: { username } }); i++) username = `${base}${i}`;
    const user = await this.prisma.$transaction(async (tx) => {
      const employeeCode = await nextEmployeeCode(tx);
      const u = await tx.user.create({
        data: {
          username, fullName: c.fullName, email: c.email || null, phone: c.phone || null, employeeCode, mustChangePassword: true, search: searchText(username, c.fullName, employeeCode),
          passwordHash: await bcrypt.hash(randomBytes(24).toString('base64url'), 10), holdings: { create: { positionCode: h.positionCode, startsOn: new Date(startOn) } },
        },
      });
      await tx.employeeRecord.create({ data: { userId: u.id, joinedOn: new Date(startOn), probationUntil: new Date(probationUntil) } });
      await tx.labourContract.create({ data: { userId: u.id, kind: 'PROBATION', signedOn: new Date(startOn), startsOn: new Date(startOn), endsOn: new Date(probationUntil), position: (await this.titles()).get(h.positionCode) ?? '' } });
      await tx.gradeChange.create({ data: { userId: u.id, grade: c.grade!, step: c.step!, effectiveOn: new Date(startOn), reason: `Thư mời ${h.code}` } });
      await tx.candidate.update({ where: { id }, data: { stage: 'HIRED', userId: u.id } });
      const hired = await tx.candidate.count({ where: { hiringId: h.id, stage: 'HIRED' } });
      if (hired >= h.headcount) await tx.hiringRequest.update({ where: { id: h.id }, data: { state: 'CLOSED', closedAt: new Date() } });
      return u;
    });
    const head = (await this.prisma.position.findUnique({ where: { code: h.positionCode }, select: { reportsTo: true } }))?.reportsTo;
    const people = [...(await this.notifications.holdersOf('HOME-ADM-04')), ...(head ? await this.notifications.holdersOf(head) : []), h.createdById];
    await this.notifications.notify([...new Set(people)], { title: `${c.fullName} nhận việc ngày ${startOn.split('-').reverse().join('/')}`, body: `Tài khoản ${username}: đặt mật khẩu, cấp thiết bị; hội nhập 2 tuần`, link: `/ho-so-nhan-su/${user.id}` });
    return { userId: user.id, username, employeeCode: user.employeeCode };
  }

  /** Step 5: the onboarding checklist, ticked by HR or the head. */
  @Put('onboarding/:user')
  async onboarding(@Param('user', ParseUUIDPipe) user: string, @Body(body(OnboardingDto)) dto: OnboardingDto, @Req() req: AuthedRequest) {
    if (!can(req.auth, HR) && !(await this.isHead(user, req))) throw new ForbiddenException('Chỉ Hành chính hoặc trưởng bộ phận ghi hội nhập.');
    await this.prisma.employeeRecord.update({ where: { userId: user }, data: { onboarding: { ...dto } } }).catch(() => { throw new NotFoundException('Người này chưa có hồ sơ.'); });
    return { ok: true };
  }

  /** Step 6: the head's verdict, five days before probation ends; BOD-01 approves it. */
  @Post('probation/:user')
  async probation(@Param('user', ParseUUIDPipe) user: string, @Body(body(ProbationDto)) dto: ProbationDto, @Req() req: AuthedRequest) {
    if (!(await this.isHead(user, req)) && !can(req.auth, HR)) throw new ForbiddenException('Chỉ trưởng bộ phận đánh giá thử việc.');
    if (user === req.auth.sub) throw new ForbiddenException('Không tự đánh giá thử việc của mình.');
    const r = await this.prisma.employeeRecord.findUnique({ where: { userId: user } });
    if (!r?.probationUntil) throw new ConflictException('Người này không trong thời gian thử việc.');
    const open = await this.prisma.probationReview.findFirst({ where: { userId: user, approved: false, requestId: { not: null } } });
    if (open && !(await lapsed(this.prisma, [open.requestId])).get(open.requestId!)) throw new ConflictException('Đã có phiếu đánh giá thử việc chờ duyệt.');
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user }, select: { fullName: true } });
    const row = await this.prisma.probationReview.create({ data: { userId: user, result: dto.result, note: dto.note, grade: dto.grade ?? null, step: dto.step ?? null, createdById: req.auth.sub } });
    const verdict = { PASS: 'Đạt, ký hợp đồng chính thức', EXTEND: 'Kéo dài thử việc', FAIL: 'Không đạt' }[dto.result];
    const seats = await this.auth.positionsOf(req.auth.sub);
    const approval = await this.approvals.submit({
      ruleCode: PROBATION_RULE, docRef: `THUVIEC-${u.fullName}`, title: `Thử việc ${u.fullName}: ${verdict}${dto.grade ? ` · ${dto.grade} bậc ${dto.step}` : ''}`, amount: 0,
      link: '/tuyen-dung?tab=probation', createdById: req.auth.sub, preparerPosition: seats[0], payload: { id: row.id },
    });
    await this.prisma.probationReview.update({ where: { id: row.id }, data: { requestId: approval.id } });
    return { id: row.id };
  }

  private async probationApproved(id: string) {
    const p = await this.prisma.probationReview.update({ where: { id }, data: { approved: true } });
    const r = await this.prisma.employeeRecord.findUniqueOrThrow({ where: { userId: p.userId } });
    const after = addDays(day(r.probationUntil)!, 1);
    if (p.result === 'PASS') {
      await this.prisma.gradeChange.create({ data: { userId: p.userId, grade: p.grade!, step: p.step!, effectiveOn: new Date(after), reason: 'Hết thử việc, xếp bậc chính thức' } });
      await applyGrades(this.prisma, vnDay(new Date()), p.userId);
    }
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { fullName: true } });
    const next = { PASS: `Ký hợp đồng chính thức từ ${after.split('-').reverse().join('/')}`, EXTEND: 'Ghi ngày hết thử việc mới trong hồ sơ', FAIL: 'Ghi nghỉ việc và bàn giao' }[p.result];
    await this.notifications.notify(await this.notifications.holdersOf('HOME-ADM-03'), { title: `Đã duyệt đánh giá thử việc ${u.fullName}`, body: next, link: `/ho-so-nhan-su/${p.userId}` });
  }

  /** People on probation now: HR sees all, a head sees their own people, with the latest review of each. */
  private async onProbation(req: AuthedRequest) {
    const today = vnDay(new Date());
    const records = await this.prisma.employeeRecord.findMany({ where: { leftOn: null, probationUntil: { gte: new Date(addDays(today, -30)) } } });
    const hr = can(req.auth, HR);
    const out = [];
    const reviews = await this.prisma.probationReview.findMany({ where: { userId: { in: records.map((r) => r.userId) } }, orderBy: { createdAt: 'desc' } });
    const moved = await lapsed(this.prisma, reviews.map((v) => v.requestId));
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: records.map((r) => r.userId) } }, select: { id: true, fullName: true, holdings: { where: { endsOn: null }, select: { position: { select: { title: true } } }, take: 1 } } })).map((u) => [u.id, u]));
    for (const r of records) {
      const head = await this.isHead(r.userId, req);
      if (!hr && !head) continue;
      const last = reviews.find((v) => v.userId === r.userId && !(v.requestId && moved.get(v.requestId)));
      out.push({
        userId: r.userId, name: names.get(r.userId)?.fullName ?? '', seat: names.get(r.userId)?.holdings[0]?.position.title ?? '', joinedOn: day(r.joinedOn), probationUntil: day(r.probationUntil),
        onboarding: { ...Object.fromEntries(ONBOARDING.map((k) => [k, false])), ...(r.onboarding as object) }, canReview: head || hr,
        review: last ? { result: last.result, note: last.note, grade: last.grade, step: last.step, approved: last.approved } : null,
      });
    }
    return out;
  }

  private candidate(c: Candidate) {
    return {
      id: c.id, fullName: c.fullName, phone: c.phone, email: c.email, source: c.source, note: c.note, stage: c.stage, screening: c.screening, interview: c.interview, passed: c.passed,
      grade: c.grade, step: c.step, startOn: day(c.startOn), backgroundChecked: c.backgroundChecked, conflictChecked: c.conflictChecked, offerApproved: c.offerApproved, offerRequestId: c.offerRequestId, userId: c.userId,
    };
  }

  private async competencies(positionCode: string) {
    const req = await this.prisma.competencyRequirement.findMany({ where: { positionCode, level: { gt: 0 } }, include: { competency: true } });
    const order: Group[] = ['PRO', 'CORE', 'LEAD'];
    return req.map((r) => ({ id: r.competencyId, code: r.competency.positionCode ? '' : r.competency.code, name: r.competency.name, group: r.competency.group as Group, required: r.level, evidence: r.competency.evidence || r.competency.definition }))
      .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.code.localeCompare(b.code));
  }

  /** The holder of the seat the person's seat reports to. */
  private async isHead(user: string, req: AuthedRequest) {
    const seat = await this.prisma.positionHolder.findFirst({ where: { userId: user, endsOn: null }, select: { position: { select: { reportsTo: true } } } });
    return !!seat?.position.reportsTo && (await this.auth.positionsOf(req.auth.sub)).includes(seat.position.reportsTo);
  }

  private async headSeats(req: AuthedRequest) {
    const mine = await this.auth.positionsOf(req.auth.sub);
    return this.prisma.position.findMany({ where: { reportsTo: { in: mine } }, select: { code: true } });
  }

  /** A request rejected or withdrawn in the approval centre is cancelled here. */
  private async catchUp(rows: HiringRequest[]) {
    const moved = await lapsed(this.prisma, rows.filter((h) => h.state === 'PENDING').map((h) => h.requestId));
    for (const h of rows) if (h.requestId && moved.get(h.requestId)) { await this.prisma.hiringRequest.update({ where: { id: h.id }, data: { state: 'CANCELLED', closedAt: new Date() } }); h.state = 'CANCELLED'; }
    const offers = await this.prisma.candidate.findMany({ where: { hiringId: { in: rows.map((h) => h.id) }, stage: 'OFFER', offerApproved: false } });
    const back = await lapsed(this.prisma, offers.map((c) => c.offerRequestId));
    for (const c of offers) if (c.offerRequestId && back.get(c.offerRequestId)) await this.prisma.candidate.update({ where: { id: c.id }, data: { stage: 'INTERVIEW', offerRequestId: null } });
  }

  private async request(id: string, req: AuthedRequest) {
    const h = await this.prisma.hiringRequest.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không tìm thấy đề nghị tuyển dụng.');
    if (!can(req.auth, HR) && h.createdById !== req.auth.sub) throw new ForbiddenException('Bạn không xem được đề nghị này.');
    return h;
  }

  private async candidateOf(id: string) {
    const c = await this.prisma.candidate.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy ứng viên.');
    return c;
  }

  private hr(req: AuthedRequest) {
    if (!can(req.auth, HR)) throw new ForbiddenException('Chỉ Hành chính – Nhân sự làm bước này.');
  }

  private async titles() {
    return new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
  }
}
