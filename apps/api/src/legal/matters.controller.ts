import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { CASE_KINDS } from './cases.controller';
import { legalSetting, officeCalendar, today } from './common';
import { ASSESSMENT_STATUS, EVENT_KINDS, grantLive, MATTER_KINDS, MATTER_STATUS, nextMilestone, PARTY_ROLES, RELEVANCE } from './matters';

const HEAD = 'HOME-ADM-01';
const date = (v: string | null | undefined) => (v ? new Date(v) : null);

class MatterDto {
  @IsIn(Object.keys(MATTER_KINDS)) matterKind!: string;
  @IsOptional() @IsIn(Object.keys(MATTER_STATUS)) matterStatus?: string;
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) agency?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) lawyer?: string;
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsOptional() @IsDateString({ strict: true }) closedOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 10_000) summary?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 10_000) handlingPlan?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) exposureAmount?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) exposureBasis?: string;
  /** QT-PC-02 extras kept from Home's dispute flow: who is on the other side and on which side the Khối stands. */
  @IsIn(Object.keys(CASE_KINDS)) kind!: string;
  @IsIn(['CLAIMANT', 'RESPONDENT']) side!: string;
  @Transform(trim) @IsString() @Length(2, 300) counterparty!: string;
  @IsOptional() @IsBoolean() material?: boolean;
}

class EventDto {
  @IsIn(Object.keys(EVENT_KINDS)) kind!: string;
  @IsDateString({ strict: true }) eventOn!: string;
  @Transform(lines) @IsString() @Length(2, 5000) description!: string;
  @IsOptional() @IsDateString({ strict: true }) deadlineOn?: string | null;
  @IsOptional() @IsBoolean() legalDeadline?: boolean;
}

class EvidenceDto {
  @Transform(lines) @IsString() @Length(2, 2000) factSupported!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) pageRef?: string;
  @IsIn(Object.keys(RELEVANCE)) relevance!: string;
  @IsOptional() @IsDateString({ strict: true }) deadlineOn?: string | null;
}

class PartyDto {
  @IsIn(Object.keys(PARTY_ROLES)) role!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsOptional() @IsBoolean() individual?: boolean;
}

class DecisionDto {
  @IsDateString({ strict: true }) decidedOn!: string;
  @Transform(lines) @IsString() @Length(2, 5000) decision!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) basis?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) decidedBy?: string;
}

class AccessDto {
  @IsUUID() userId!: string;
  @IsIn(['VIEW', 'EDIT']) level!: string;
  @Transform(trim) @IsString() @Length(5, 500) reason!: string;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
}

class NoteDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

/**
 * CTG One SCR-P05-06/07 «Vụ việc»: inspections, complaints, disputes, lawsuits. The case is confidential — Pháp chế
 * (legal.cases) reads all, anyone else only a grant; without one a reader of legal records sees the summary and the
 * decision log, as One's leaders do. The QT-PC-02 steps of Home's dispute flow stay on the same record (cases.controller).
 */
@Controller('legal/matters')
@Need('legal.view')
export class LegalMattersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const t = today();
    const legal = can(req.auth, 'legal.cases');
    const rows = await this.prisma.legalCase.findMany({
      include: { events: { where: { doneAt: null, deadlineOn: { not: null } }, select: { deadlineOn: true, doneAt: true, legalDeadline: true } }, access: { where: { userId: req.auth.sub } } },
      orderBy: [{ receivedOn: 'desc' }],
    });
    return {
      canEdit: legal, kinds: MATTER_KINDS, statuses: MATTER_STATUS, assessment: ASSESSMENT_STATUS,
      items: rows.map(({ events, access, ...c }) => {
        const full = legal || access.some((a) => grantLive({ validTo: day(a.validTo) }, t));
        return {
          id: c.id, code: c.code, title: c.title, matterKind: c.matterKind, kindLabel: MATTER_KINDS[c.matterKind], entityCode: c.entityCode, agency: c.agency,
          matterStatus: c.matterStatus, statusLabel: MATTER_STATUS[c.matterStatus], assessmentStatus: c.assessmentStatus, assessmentLabel: ASSESSMENT_STATUS[c.assessmentStatus],
          milestone: nextMilestone(events.map((e) => ({ ...e, deadlineOn: day(e.deadlineOn) })), t), exposure: full ? c.exposureAmount?.toFixed(0) ?? null : null,
        };
      }),
    };
  }

  @Get(':id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = today();
    const c = await this.prisma.legalCase.findUnique({
      where: { id },
      include: { events: { orderBy: [{ eventOn: 'desc' }, { createdAt: 'desc' }] }, evidence: { orderBy: { createdAt: 'asc' } }, caseParties: true, decisions: { orderBy: { decidedOn: 'desc' } }, access: true },
    });
    if (!c) throw new NotFoundException('Không tìm thấy vụ việc.');
    const grant = c.access.find((a) => a.userId === req.auth.sub && grantLive({ validTo: day(a.validTo) }, t));
    const legal = can(req.auth, 'legal.cases');
    const full = legal || !!grant;
    const edit = legal || grant?.level === 'EDIT';
    const ids = [c.createdById, c.assessmentById, ...c.evidence.flatMap((e) => [e.verifiedById, e.createdById]), ...c.decisions.map((d) => d.recordedById), ...c.access.flatMap((a) => [a.userId, a.grantedById])];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    const files = full ? await this.prisma.storedFile.findMany({ where: { latest: true, OR: [{ ownerType: 'legalcaseevent', ownerId: { in: c.events.map((e) => e.id) } }, { ownerType: 'legalcaseevidence', ownerId: { in: c.evidence.map((e) => e.id) } }] }, select: { id: true, name: true, ownerId: true } }) : [];
    const cards = full ? await this.prisma.legalRiskCard.findMany({ where: { sourceKind: 'CASE', sourceId: id }, select: { id: true, code: true, title: true, level: true, status: true } }) : [];
    const base = {
      id: c.id, code: c.code, title: c.title, matterKind: c.matterKind, kindLabel: MATTER_KINDS[c.matterKind], matterStatus: c.matterStatus, statusLabel: MATTER_STATUS[c.matterStatus],
      entityCode: c.entityCode, agency: c.agency, receivedOn: day(c.receivedOn), closedOn: day(c.closedOn), summary: c.summary, handlingPlan: c.handlingPlan,
      exposureAmount: c.exposureAmount?.toFixed(0) ?? null, exposureBasis: c.exposureBasis, assessmentStatus: c.assessmentStatus, assessmentLabel: ASSESSMENT_STATUS[c.assessmentStatus],
      assessmentBy: c.assessmentById ? name.get(c.assessmentById) ?? '' : null, assessmentAt: c.assessmentAt,
      decisions: c.decisions.map((d) => ({ ...d, decidedOn: day(d.decidedOn), recordedBy: name.get(d.recordedById) ?? '' })),
      full, labels: { events: EVENT_KINDS, roles: PARTY_ROLES, relevance: RELEVANCE, kinds: MATTER_KINDS, statuses: MATTER_STATUS, partyKinds: CASE_KINDS },
    };
    if (!full) return base;
    const head = req.auth.positions.includes(HEAD) || !!req.auth.admin;
    return {
      ...base, lawyer: c.lawyer, kind: c.kind, side: c.side, counterparty: c.counterparty, material: c.material, stage: c.stage, createdBy: name.get(c.createdById) ?? '',
      events: c.events.map((e) => ({ ...e, eventOn: day(e.eventOn), deadlineOn: day(e.deadlineOn), daysLeft: e.deadlineOn ? Math.round((Date.parse(day(e.deadlineOn)!) - Date.parse(t)) / 864e5) : null, files: files.filter((f) => f.ownerId === e.id) })),
      evidence: c.evidence.map((e) => ({ ...e, deadlineOn: day(e.deadlineOn), verifiedBy: e.verifiedById ? name.get(e.verifiedById) ?? '' : null, files: files.filter((f) => f.ownerId === e.id) })),
      parties: c.caseParties, cards,
      access: c.access.map((a) => ({ ...a, validTo: day(a.validTo), user: name.get(a.userId) ?? '', grantedBy: name.get(a.grantedById) ?? '' })),
      can: {
        edit, submit: edit && (c.assessmentStatus === 'DRAFT' || c.assessmentStatus === 'RETURNED') && !!c.summary.trim(),
        approve: head && c.assessmentStatus === 'PENDING' && c.createdById !== req.auth.sub, grant: legal,
      },
    };
  }

  @Post()
  @Need('legal.cases')
  async create(@Body(body(MatterDto)) dto: MatterDto, @Req() req: AuthedRequest) {
    this.check(dto);
    const s = await legalSetting(this.prisma);
    const cal = await officeCalendar(this.prisma);
    const c = await this.prisma.legalCase.create({
      data: {
        ...this.fields(dto), code: await nextCode(this.prisma.legalCase, 'VV'), receivedOn: new Date(dto.receivedOn),
        assessDue: new Date(cal.add(dto.receivedOn, s.assessDays)), planDue: new Date(cal.add(dto.receivedOn, s.planDays)), createdById: req.auth.sub,
        journal: [{ at: new Date().toISOString(), by: req.auth.sub, text: 'Tiếp nhận vụ việc' }],
        events: { create: [{ kind: 'OTHER', eventOn: new Date(dto.receivedOn), description: 'Tiếp nhận vụ việc', createdById: req.auth.sub }] },
        caseParties: { create: [{ role: dto.kind === 'AUTHORITY' ? 'AGENCY' : dto.side === 'CLAIMANT' ? 'RESPONDENT' : 'CLAIMANT', name: dto.counterparty, individual: dto.kind === 'CUSTOMER' || dto.kind === 'EMPLOYEE' }] },
      },
    }).catch((e) => friendlyWriteError(e));
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-BOD-01', 'HOME-ADM-02'), { title: `Vụ việc mới: ${c.title}`.slice(0, 200), body: MATTER_KINDS[dto.matterKind], link: `/tranh-chap?id=${c.id}` });
    return { id: c.id, code: c.code };
  }

  /** Status, plan and summary change freely; closing needs the closing day, a loss amount needs its basis. */
  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(MatterDto)) dto: MatterDto, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    this.check(dto);
    const cur = await this.prisma.legalCase.findUniqueOrThrow({ where: { id } });
    const changedContent = cur.summary !== (dto.summary ?? '') || cur.handlingPlan !== (dto.handlingPlan ?? '');
    await this.prisma.legalCase.update({
      where: { id },
      data: { ...this.fields(dto), receivedOn: new Date(dto.receivedOn), ...(changedContent && cur.assessmentStatus === 'APPROVED' && { assessmentStatus: 'DRAFT', assessmentById: null, assessmentAt: null }) },
    }).catch((e) => friendlyWriteError(e));
    return { id };
  }

  /** «Chốt nhận định»: the summary and plan go to the head of Pháp chế. */
  @Post(':id/assessment/submit')
  @HttpCode(200)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.editable(id, req);
    if (c.assessmentStatus === 'PENDING' || c.assessmentStatus === 'APPROVED') throw new ConflictException('Nhận định đã gửi duyệt.');
    if (!c.summary.trim()) throw new BadRequestException('Ghi tóm tắt / nhận định trước khi gửi duyệt.');
    await this.prisma.legalCase.update({ where: { id }, data: { assessmentStatus: 'PENDING' } });
    await this.notifications.notify(await holdersOf(this.prisma, HEAD), { title: `Chờ duyệt nhận định: ${c.code} ${c.title}`.slice(0, 200), link: `/tranh-chap?id=${id}` });
    return { ok: true };
  }

  @Post(':id/assessment/approve')
  @HttpCode(200)
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp duyệt nhận định.');
    const c = await this.find(id);
    if (c.assessmentStatus !== 'PENDING') throw new ConflictException('Nhận định chưa gửi duyệt.');
    if (c.createdById === req.auth.sub) throw new ForbiddenException('Người lập vụ việc không tự duyệt nhận định.');
    await this.prisma.legalCase.update({ where: { id }, data: { assessmentStatus: 'APPROVED', assessmentById: req.auth.sub, assessmentAt: new Date(), assessedAt: c.assessedAt ?? new Date() } });
    return { ok: true };
  }

  @Post(':id/assessment/return')
  @HttpCode(200)
  async sendBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp trả lại nhận định.');
    if (!dto.note || dto.note.length < 5) throw new BadRequestException('Ghi rõ lý do trả lại.');
    const c = await this.find(id);
    if (c.assessmentStatus !== 'PENDING') throw new ConflictException('Nhận định chưa gửi duyệt.');
    await this.prisma.$transaction([
      this.prisma.legalCase.update({ where: { id }, data: { assessmentStatus: 'RETURNED' } }),
      this.prisma.legalCaseEvent.create({ data: { caseId: id, eventOn: new Date(today()), description: `Trả lại nhận định: ${dto.note}`, createdById: req.auth.sub } }),
    ]);
    await this.notifications.notify([c.createdById], { title: `Nhận định bị trả lại: ${c.code}`.slice(0, 200), body: dto.note, link: `/tranh-chap?id=${id}` });
    return { ok: true };
  }

  @Post(':id/events')
  async addEvent(@Param('id', ParseUUIDPipe) id: string, @Body(body(EventDto)) dto: EventDto, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    const e = await this.prisma.legalCaseEvent.create({ data: { ...dto, caseId: id, eventOn: new Date(dto.eventOn), deadlineOn: date(dto.deadlineOn), legalDeadline: dto.legalDeadline ?? false, createdById: req.auth.sub } });
    return { id: e.id };
  }

  @Post('events/:eid/done')
  @HttpCode(200)
  async eventDone(@Param('eid', ParseUUIDPipe) eid: string, @Req() req: AuthedRequest) {
    const e = await this.prisma.legalCaseEvent.findUnique({ where: { id: eid } });
    if (!e) throw new NotFoundException('Không tìm thấy mốc.');
    await this.editable(e.caseId, req);
    if (e.doneAt) throw new ConflictException('Mốc đã xong.');
    await this.prisma.legalCaseEvent.update({ where: { id: eid }, data: { doneAt: new Date() } });
    return { ok: true };
  }

  @Post(':id/evidence')
  async addEvidence(@Param('id', ParseUUIDPipe) id: string, @Body(body(EvidenceDto)) dto: EvidenceDto, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    const e = await this.prisma.legalCaseEvidence.create({ data: { ...dto, pageRef: dto.pageRef ?? '', caseId: id, deadlineOn: date(dto.deadlineOn), createdById: req.auth.sub } });
    return { id: e.id };
  }

  /** «Xác nhận» the reading of a piece of evidence — by someone other than the one who entered it (KT13). */
  @Post('evidence/:eid/verify')
  @HttpCode(200)
  async verifyEvidence(@Param('eid', ParseUUIDPipe) eid: string, @Req() req: AuthedRequest) {
    const e = await this.prisma.legalCaseEvidence.findUnique({ where: { id: eid } });
    if (!e) throw new NotFoundException('Không tìm thấy chứng cứ.');
    await this.editable(e.caseId, req);
    if (e.verifiedAt) throw new ConflictException('Chứng cứ đã được xác nhận.');
    if (e.createdById === req.auth.sub) throw new ForbiddenException('Người ghi chứng cứ không tự xác nhận nhận định.');
    await this.prisma.legalCaseEvidence.update({ where: { id: eid }, data: { verifiedById: req.auth.sub, verifiedAt: new Date() } });
    return { ok: true };
  }

  @Post(':id/parties')
  async addParty(@Param('id', ParseUUIDPipe) id: string, @Body(body(PartyDto)) dto: PartyDto, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    const p = await this.prisma.legalCaseParty.create({ data: { ...dto, entityCode: dto.entityCode || null, individual: dto.individual ?? false, caseId: id } });
    return { id: p.id };
  }

  @Delete('parties/:pid')
  async removeParty(@Param('pid', ParseUUIDPipe) pid: string, @Req() req: AuthedRequest) {
    const p = await this.prisma.legalCaseParty.findUnique({ where: { id: pid } });
    if (!p) throw new NotFoundException('Không tìm thấy bên.');
    await this.editable(p.caseId, req);
    await this.prisma.legalCaseParty.delete({ where: { id: pid } });
    return { ok: true };
  }

  @Post(':id/decisions')
  async addDecision(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecisionDto)) dto: DecisionDto, @Req() req: AuthedRequest) {
    await this.editable(id, req);
    const d = await this.prisma.legalCaseDecision.create({ data: { ...dto, basis: dto.basis ?? '', decidedBy: dto.decidedBy ?? '', caseId: id, decidedOn: new Date(dto.decidedOn), recordedById: req.auth.sub } });
    return { id: d.id };
  }

  @Post(':id/access')
  @Need('legal.cases')
  async grant(@Param('id', ParseUUIDPipe) id: string, @Body(body(AccessDto)) dto: AccessDto, @Req() req: AuthedRequest) {
    await this.find(id);
    if (!(await this.prisma.user.count({ where: { id: dto.userId } }))) throw new BadRequestException('Không tìm thấy tài khoản.');
    const data = { level: dto.level, reason: dto.reason, validTo: date(dto.validTo), grantedById: req.auth.sub, grantedAt: new Date() };
    await this.prisma.legalCaseAccess.upsert({ where: { caseId_userId: { caseId: id, userId: dto.userId } }, create: { ...data, caseId: id, userId: dto.userId }, update: data });
    return { ok: true };
  }

  @Delete('access/:aid')
  @Need('legal.cases')
  async revoke(@Param('aid', ParseUUIDPipe) aid: string) {
    await this.prisma.legalCaseAccess.delete({ where: { id: aid } }).catch(() => { throw new NotFoundException('Không tìm thấy quyền xem.'); });
    return { ok: true };
  }

  private check(dto: MatterDto) {
    if (dto.exposureAmount && !dto.exposureBasis?.trim()) throw new BadRequestException('Ghi căn cứ của thiệt hại có thể phát sinh; không có căn cứ thì để trống số tiền.');
    if ((dto.matterStatus === 'CLOSED') !== !!dto.closedOn) throw new BadRequestException(dto.matterStatus === 'CLOSED' ? 'Vụ việc đã kết thúc phải có ngày kết thúc.' : 'Chỉ ghi ngày kết thúc khi vụ việc đã kết thúc.');
  }

  private fields(dto: MatterDto) {
    return {
      matterKind: dto.matterKind, matterStatus: dto.matterStatus ?? 'OPEN', title: dto.title, entityCode: dto.entityCode || null, agency: dto.agency ?? '', lawyer: dto.lawyer ?? '',
      closedOn: date(dto.closedOn), summary: dto.summary ?? '', handlingPlan: dto.handlingPlan ?? '', exposureAmount: dto.exposureAmount || null, exposureBasis: dto.exposureBasis ?? '',
      kind: dto.kind, side: dto.side, counterparty: dto.counterparty, ...(dto.material !== undefined && { material: dto.material }),
    };
  }

  private async find(id: string) {
    const c = await this.prisma.legalCase.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy vụ việc.');
    return c;
  }

  /** Pháp chế, or someone granted «Xem & sửa» on this case. */
  private async editable(id: string, req: AuthedRequest) {
    const c = await this.find(id);
    if (can(req.auth, 'legal.cases')) return c;
    const a = await this.prisma.legalCaseAccess.findUnique({ where: { caseId_userId: { caseId: id, userId: req.auth.sub } } });
    if (a?.level === 'EDIT' && grantLive({ validTo: day(a.validTo) }, today())) return c;
    throw new ForbiddenException('Bạn không có quyền sửa vụ việc này.');
  }
}
