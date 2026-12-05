import { Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { LegalCase, LegalCaseStage, Prisma } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { money } from '../sale/deal';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { legalSetting, officeCalendar, today } from './common';

export const PLAN_RULE = 'DISPUTE_PLAN';
export const PLAN_MATERIAL_RULE = 'DISPUTE_PLAN_MATERIAL';
export const CLOSE_RULE = 'DISPUTE_CLOSE';
export const CASE_KINDS: Record<string, string> = { CUSTOMER: 'Khách hàng', CONTRACTOR: 'Nhà thầu', PARTNER: 'Đối tác', AUTHORITY: 'Cơ quan nhà nước', EMPLOYEE: 'Người lao động' };
export const PLANS: Record<string, string> = { NEGOTIATE: 'Thương lượng', MEDIATE: 'Hòa giải', ARBITRATE: 'Trọng tài', LITIGATE: 'Tố tụng tại tòa' };
export const STAGE_LABEL: Record<LegalCaseStage, string> = { RECEIVED: 'Mới tiếp nhận', ASSESSED: 'Đã đánh giá ban đầu', PLAN_APPROVAL: 'Chờ duyệt phương án', EXECUTING: 'Đang xử lý', CLOSING: 'Chờ duyệt kết thúc', CLOSED: 'Đã kết thúc' };
const BOD = 'HOME-BOD-01';
const LEGAL_SEAT = 'HOME-ADM-02';

class CaseDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsIn(Object.keys(CASE_KINDS)) kind!: string;
  @IsIn(['CLAIMANT', 'RESPONDENT']) side!: string;
  @Transform(trim) @IsString() @Length(2, 300) counterparty!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) parties?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) value?: string | null;
  @IsOptional() @IsString() projectCode?: string | null;
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsOptional() @IsUUID() saleContractId?: string | null;
  @IsOptional() @IsUUID() customerId?: string | null;
  @IsDateString({ strict: true }) receivedOn!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 10_000) summary?: string;
  @IsOptional() @IsBoolean() material?: boolean;
}

class AssessDto {
  @Transform(lines) @IsString() @Length(10, 20_000) assessment!: string;
  @IsOptional() @IsBoolean() material?: boolean;
}

class PlanDto {
  @IsIn(Object.keys(PLANS)) plan!: string;
  @Transform(lines) @IsString() @Length(10, 20_000) planNote!: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) budget?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) lawyer?: string;
}

class NoteDto {
  @Transform(lines) @IsString() @Length(2, 5000) text!: string;
}

class CostDto {
  @IsDateString({ strict: true }) on!: string;
  @Transform(trim) @IsString() @Length(2, 300) payee!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class DeadlineDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class CloseDto {
  @Transform(lines) @IsString() @Length(5, 20_000) outcome!: string;
  @IsOptional() @Matches(/^-?\d+$/) outcomeAmount?: string | null;
  @IsDateString({ strict: true }) closedOn!: string;
}

class LessonsDto {
  @Transform(lines) @IsString() @Length(10, 20_000) lessons!: string;
}

interface Entry { at: string; by: string; text: string }

/**
 * LG-04 / QT-PC-02: intake and first assessment (3 days, BOD-01 hears), the plan decided by BOD-01 or the group CEO for a
 * material case (10 days), the work with its costs and procedural time limits, the close after FIN-01 checks the money,
 * and the lessons learned 30 days later, which go to KSNB.
 */
@Controller('legal')
export class LegalCasesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    for (const rule of [PLAN_RULE, PLAN_MATERIAL_RULE]) {
      approvals.onApproved(rule, async (r) => {
        const c = await this.prisma.legalCase.findFirst({ where: { approvalId: r.id, stage: 'PLAN_APPROVAL' } });
        if (c) await this.prisma.legalCase.update({ where: { id: c.id }, data: { stage: 'EXECUTING', approvalId: null } });
      });
    }
    approvals.onApproved(CLOSE_RULE, async (r) => {
      const c = await this.prisma.legalCase.findFirst({ where: { approvalId: r.id, stage: 'CLOSING' } });
      if (c) await this.prisma.legalCase.update({ where: { id: c.id }, data: { stage: 'CLOSED', approvalId: null } });
    });
  }

  @Get('cases')
  @Need('legal.view')
  async list(@Req() req: AuthedRequest, @Query('stage') stage?: string, @Query('q') q?: string) {
    await this.catchUp();
    const t = today();
    const rows = await this.prisma.legalCase.findMany({
      where: { ...(stage === 'open' ? { stage: { not: 'CLOSED' } } : stage === 'closed' ? { stage: 'CLOSED' } : {}) },
      include: { costs: { select: { amount: true } }, deadlines: { where: { doneAt: null }, orderBy: { dueOn: 'asc' }, take: 1 } },
      orderBy: [{ stage: 'asc' }, { receivedOn: 'desc' }],
    });
    const term = q?.trim() ? fold(q.trim()) : '';
    const s = await legalSetting(this.prisma);
    return {
      canEdit: can(req.auth, 'legal.cases'), kinds: CASE_KINDS, plans: PLANS, stages: STAGE_LABEL,
      items: rows.filter((r) => !term || fold(`${r.code} ${r.title} ${r.counterparty}`).includes(term)).map((r) => ({
        ...this.row(r, t, s.lessonsDays), cost: r.costs.reduce((a, c) => a + BigInt(c.amount.toFixed(0)), 0n).toString(),
        nextDeadline: r.deadlines[0] ? { title: r.deadlines[0].title, dueOn: day(r.deadlines[0].dueOn)! } : null,
      })),
    };
  }

  @Get('cases/:id')
  @Need('legal.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const c = await this.prisma.legalCase.findUnique({ where: { id }, include: { costs: { orderBy: { on: 'asc' } }, deadlines: { orderBy: { dueOn: 'asc' } } } });
    if (!c) throw new NotFoundException('Không tìm thấy vụ việc.');
    const t = today();
    const s = await legalSetting(this.prisma);
    const [contract, sale, customer] = await Promise.all([
      c.contractId ? this.prisma.contract.findUnique({ where: { id: c.contractId }, select: { id: true, number: true, name: true } }) : null,
      c.saleContractId ? this.prisma.saleContract.findUnique({ where: { id: c.saleContractId }, select: { id: true, code: true } }) : null,
      c.customerId ? this.prisma.saleCustomer.findUnique({ where: { id: c.customerId }, select: { id: true, code: true, name: true } }) : null,
    ]);
    const journal = c.journal as unknown as Entry[];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: journal.map((j) => j.by) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const steps = c.approvalId ? await this.prisma.approvalStep.findMany({ where: { requestId: c.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [];
    return {
      ...this.row(c, t, s.lessonsDays), parties: c.parties, summary: c.summary, assessment: c.assessment, assessedAt: c.assessedAt, planNote: c.planNote, budget: c.budget?.toFixed(0) ?? null, lawyer: c.lawyer,
      outcome: c.outcome, outcomeAmount: c.outcomeAmount?.toFixed(0) ?? null, lessons: c.lessons, lessonsAt: c.lessonsAt, aiSummary: c.aiSummary,
      contract, saleContract: sale, customer, steps, ai: this.reader.configured(),
      journal: journal.map((j) => ({ ...j, by: names.get(j.by) ?? '' })).reverse(),
      costs: c.costs.map((x) => ({ ...x, on: day(x.on)!, amount: x.amount.toFixed(0) })),
      deadlines: c.deadlines.map((x) => ({ ...x, dueOn: day(x.dueOn)!, late: !x.doneAt && day(x.dueOn)! < t })),
      canEdit: can(req.auth, 'legal.cases'),
    };
  }

  @Post('cases')
  @Need('legal.cases')
  async create(@Body(body(CaseDto)) dto: CaseDto, @Req() req: AuthedRequest) {
    const s = await legalSetting(this.prisma);
    const cal = await officeCalendar(this.prisma);
    const c = await this.prisma.legalCase.create({
      data: {
        ...this.fields(dto), code: await nextCode(this.prisma.legalCase, 'VV'), receivedOn: new Date(dto.receivedOn),
        assessDue: new Date(cal.add(dto.receivedOn, s.assessDays)), planDue: new Date(cal.add(dto.receivedOn, s.planDays)), createdById: req.auth.sub,
        journal: [{ at: new Date().toISOString(), by: req.auth.sub, text: 'Tiếp nhận vụ việc' }],
      },
    }).catch((e) => friendlyWriteError(e));
    await this.notifications.notify(await holdersOf(this.prisma, BOD, LEGAL_SEAT), { title: `Vụ việc mới: ${c.title}`.slice(0, 200), body: `${CASE_KINDS[c.kind]} · ${c.counterparty}`, link: `/tranh-chap?id=${c.id}` });
    return c;
  }

  @Patch('cases/:id')
  @Need('legal.cases')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(CaseDto)) dto: CaseDto) {
    const c = await this.case(id);
    if (c.stage === 'CLOSED') throw new ConflictException('Vụ việc đã kết thúc.');
    return this.prisma.legalCase.update({ where: { id }, data: { ...this.fields(dto), receivedOn: new Date(dto.receivedOn) } }).catch((e) => friendlyWriteError(e));
  }

  /** Step 1: the first assessment (grounds, risk, value) goes to BOD-01 to read. */
  @Post('cases/:id/assess')
  @HttpCode(200)
  @Need('legal.cases')
  async assess(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssessDto)) dto: AssessDto, @Req() req: AuthedRequest) {
    const c = await this.case(id);
    if (!['RECEIVED', 'ASSESSED'].includes(c.stage)) throw new ConflictException('Vụ việc đã qua bước đánh giá ban đầu.');
    const updated = await this.prisma.legalCase.update({ where: { id }, data: { assessment: dto.assessment, material: dto.material ?? c.material, stage: 'ASSESSED', assessedAt: c.assessedAt ?? new Date(), journal: this.add(c, req, 'Đánh giá ban đầu') } });
    await this.notifications.notify(await holdersOf(this.prisma, BOD), { title: `Đánh giá ban đầu vụ việc: ${c.title}`.slice(0, 200), body: dto.assessment.slice(0, 200), link: `/tranh-chap?id=${c.id}` });
    return updated;
  }

  /** Step 2: the plan and its budget, decided by BOD-01; the group CEO for a material case. */
  @Post('cases/:id/plan')
  @HttpCode(200)
  @Need('legal.cases')
  async plan(@Param('id', ParseUUIDPipe) id: string, @Body(body(PlanDto)) dto: PlanDto, @Req() req: AuthedRequest) {
    const c = await this.case(id);
    if (c.stage !== 'ASSESSED' && c.stage !== 'EXECUTING') throw new ConflictException('Cần đánh giá ban đầu trước khi trình phương án.');
    const request = await this.approvals.submit({
      ruleCode: c.material ? PLAN_MATERIAL_RULE : PLAN_RULE, docRef: `LEGAL_CASE/${c.code}/PLAN`, title: `${c.code} · ${PLANS[dto.plan]} · ${c.title}`.slice(0, 300), link: `/tranh-chap?id=${c.id}`,
      amount: Number(c.value ?? 0), projectCode: c.projectCode ?? undefined, createdById: req.auth.sub, payload: { caseId: c.id },
    });
    return this.prisma.legalCase.update({ where: { id }, data: { plan: dto.plan, planNote: dto.planNote, budget: dto.budget || null, lawyer: dto.lawyer ?? '', stage: 'PLAN_APPROVAL', approvalId: request.id, journal: this.add(c, req, `Trình phương án: ${PLANS[dto.plan]}`) } });
  }

  @Post('cases/:id/notes')
  @HttpCode(200)
  @Need('legal.cases')
  async note(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const c = await this.case(id);
    return this.prisma.legalCase.update({ where: { id }, data: { journal: this.add(c, req, dto.text) } });
  }

  @Post('cases/:id/costs')
  @Need('legal.cases')
  async addCost(@Param('id', ParseUUIDPipe) id: string, @Body(body(CostDto)) dto: CostDto) {
    await this.case(id);
    return this.prisma.legalCaseCost.create({ data: { caseId: id, on: new Date(dto.on), payee: dto.payee, amount: dto.amount, note: dto.note ?? '' } });
  }

  @Delete('case-costs/:id')
  @Need('legal.cases')
  async removeCost(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.legalCaseCost.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Post('cases/:id/deadlines')
  @Need('legal.cases')
  async addDeadline(@Param('id', ParseUUIDPipe) id: string, @Body(body(DeadlineDto)) dto: DeadlineDto) {
    await this.case(id);
    return this.prisma.legalCaseDeadline.create({ data: { caseId: id, title: dto.title, dueOn: new Date(dto.dueOn), note: dto.note ?? '' } });
  }

  @Post('case-deadlines/:id/done')
  @HttpCode(200)
  @Need('legal.cases')
  doneDeadline(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.legalCaseDeadline.update({ where: { id }, data: { doneAt: new Date() } }).catch((e) => friendlyWriteError(e));
  }

  @Delete('case-deadlines/:id')
  @Need('legal.cases')
  async removeDeadline(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.legalCaseDeadline.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Step 4: the settlement or judgment and what it costs or brings; FIN-01 checks, BOD-01 closes. */
  @Post('cases/:id/close')
  @HttpCode(200)
  @Need('legal.cases')
  async close(@Param('id', ParseUUIDPipe) id: string, @Body(body(CloseDto)) dto: CloseDto, @Req() req: AuthedRequest) {
    const c = await this.case(id);
    if (c.stage !== 'EXECUTING' && c.stage !== 'ASSESSED') throw new ConflictException('Vụ việc chưa ở bước xử lý.');
    const request = await this.approvals.submit({
      ruleCode: CLOSE_RULE, docRef: `LEGAL_CASE/${c.code}/CLOSE`, title: `${c.code} · kết thúc · ${c.title}`.slice(0, 300), link: `/tranh-chap?id=${c.id}`,
      amount: Math.abs(Number(dto.outcomeAmount ?? 0)), projectCode: c.projectCode ?? undefined, createdById: req.auth.sub, payload: { caseId: c.id },
    });
    return this.prisma.legalCase.update({ where: { id }, data: { outcome: dto.outcome, outcomeAmount: dto.outcomeAmount || null, closedOn: new Date(dto.closedOn), stage: 'CLOSING', approvalId: request.id, journal: this.add(c, req, 'Trình kết thúc vụ việc') } });
  }

  /** Step 5: the lessons for templates and processes; KSNB hears of them. */
  @Post('cases/:id/lessons')
  @HttpCode(200)
  @Need('legal.cases')
  async lessons(@Param('id', ParseUUIDPipe) id: string, @Body(body(LessonsDto)) dto: LessonsDto, @Req() req: AuthedRequest) {
    const c = await this.case(id);
    if (c.stage !== 'CLOSED') throw new ConflictException('Bài học ghi sau khi vụ việc kết thúc.');
    const updated = await this.prisma.legalCase.update({ where: { id }, data: { lessons: dto.lessons, lessonsAt: new Date(), journal: this.add(c, req, 'Ghi bài học kinh nghiệm') } });
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-IC-01', BOD), { title: `Bài học sau vụ việc: ${c.title}`.slice(0, 200), body: dto.lessons.slice(0, 200), link: `/tranh-chap?id=${c.id}` });
    return updated;
  }

  /** «AI tóm tắt hồ sơ»: a summary of the file for the director; Pháp chế keeps or discards it. */
  @Post('cases/:id/ai-summary')
  @HttpCode(200)
  @Need('legal.cases')
  async aiSummary(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.legalCase.findUnique({ where: { id }, include: { costs: true, deadlines: true } });
    if (!c) throw new NotFoundException('Không tìm thấy vụ việc.');
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI tóm tắt.');
    const facts = [
      `Vụ việc: ${c.title}`, `Bên kia: ${c.counterparty} (${CASE_KINDS[c.kind]}); Khối là ${c.side === 'CLAIMANT' ? 'bên yêu cầu' : 'bên bị yêu cầu'}`, c.value && `Giá trị tranh chấp: ${money(BigInt(c.value.toFixed(0)))}`,
      c.summary && `Tóm tắt: ${c.summary}`, c.assessment && `Đánh giá ban đầu: ${c.assessment}`, c.plan && `Phương án: ${PLANS[c.plan]} – ${c.planNote}`,
      `Diễn biến:\n${(c.journal as unknown as Entry[]).map((j) => `${j.at.slice(0, 10)}: ${j.text}`).join('\n')}`,
      c.deadlines.length && `Thời hạn tố tụng:\n${c.deadlines.map((d) => `${day(d.dueOn)} ${d.title}${d.doneAt ? ' (xong)' : ''}`).join('\n')}`,
      c.costs.length && `Chi phí: ${money(c.costs.reduce((a, x) => a + BigInt(x.amount.toFixed(0)), 0n))}`,
    ].filter(Boolean).join('\n\n');
    const a = await this.reader.brief({
      job: 'Summarise a dispute file for the director of a Vietnamese real-estate developer: where it stands, the risk, the next deadline and the decision needed. Plain Vietnamese, no invention beyond the facts.',
      facts,
      sections: [{ key: 'summary', ask: '6–10 lines starting with «- ».' }],
    });
    return this.prisma.legalCase.update({ where: { id }, data: { aiSummary: a.summary ?? '' }, select: { aiSummary: true } });
  }

  private fields(dto: CaseDto) {
    return {
      title: dto.title, kind: dto.kind, side: dto.side, counterparty: dto.counterparty, parties: dto.parties ?? '', value: dto.value || null, projectCode: dto.projectCode || null,
      contractId: dto.contractId || null, saleContractId: dto.saleContractId || null, customerId: dto.customerId || null, summary: dto.summary ?? '', material: dto.material ?? false,
    };
  }

  private row(c: LegalCase, t: string, lessonsDays: number) {
    const assessDue = day(c.assessDue)!, planDue = day(c.planDue)!;
    const lessonsDue = c.closedOn ? addDays(day(c.closedOn)!, lessonsDays) : null;
    return {
      id: c.id, code: c.code, title: c.title, kind: c.kind, kindLabel: CASE_KINDS[c.kind] ?? c.kind, side: c.side, counterparty: c.counterparty, value: c.value?.toFixed(0) ?? null,
      projectCode: c.projectCode, contractId: c.contractId, saleContractId: c.saleContractId, customerId: c.customerId,
      receivedOn: day(c.receivedOn)!, assessDue, planDue, stage: c.stage, stageLabel: STAGE_LABEL[c.stage], material: c.material, plan: c.plan, planLabel: c.plan ? PLANS[c.plan] : null, closedOn: day(c.closedOn),
      lessonsDue, late: (c.stage === 'RECEIVED' && assessDue < t) || (c.stage === 'ASSESSED' && planDue < t) || (c.stage === 'CLOSED' && !c.lessonsAt && !!lessonsDue && lessonsDue < t),
    };
  }

  private add(c: LegalCase, req: AuthedRequest, text: string): Prisma.InputJsonValue {
    return [...(c.journal as unknown as Entry[]), { at: new Date().toISOString(), by: req.auth.sub, text }] as unknown as Prisma.InputJsonValue;
  }

  private async case(id: string) {
    const c = await this.prisma.legalCase.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy vụ việc.');
    return c;
  }

  /** A refused or withdrawn plan goes back to «đã đánh giá»; a refused close back to «đang xử lý». */
  private async catchUp() {
    const waiting = await this.prisma.legalCase.findMany({ where: { stage: { in: ['PLAN_APPROVAL', 'CLOSING'] } }, select: { id: true, stage: true, approvalId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) {
      if (w.approvalId && gone.has(w.approvalId)) await this.prisma.legalCase.update({ where: { id: w.id }, data: { stage: w.stage === 'CLOSING' ? 'EXECUTING' : 'ASSESSED', approvalId: null } });
    }
  }
}
