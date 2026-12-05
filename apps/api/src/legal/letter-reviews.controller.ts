import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Letter } from '../generated/prisma/client';
import { KINDS } from '../ops/office.controller';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { LEGAL_SEAT, REVIEW_LABEL, reviewState, type ReviewState } from './bulletin';

class DecideDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class ReturnDto {
  @Transform(lines) @IsString() @Length(3, 2000) note!: string;
}

type LetterState = 'DRAFT' | 'IN_REVIEW' | 'RETURNED' | 'TO_SIGN' | 'SIGNED' | 'ISSUED' | 'CANCELLED';
const LETTER_STATES: Record<LetterState, string> = {
  DRAFT: 'Bản nháp', IN_REVIEW: 'Chờ Pháp chế duyệt', RETURNED: 'Pháp chế trả lại', TO_SIGN: 'Đã duyệt – chờ ký', SIGNED: 'Đã ký – chờ xác nhận', ISSUED: 'Đã phát hành', CANCELLED: 'Đã huỷ',
};

/** A letter out's state in the Khối's words, from the letter and the approval it went through. */
function letterState(l: Pick<Letter, 'status'>, request: { status: string } | undefined, review: { state: ReviewState } | null): LetterState {
  if (l.status === 'CLOSED') return 'ISSUED';
  if (l.status === 'SIGNED') return 'SIGNED';
  if (l.status === 'PENDING') return review && review.state !== 'CHECKED' ? 'IN_REVIEW' : 'TO_SIGN';
  return request?.status === 'REJECTED' ? 'RETURNED' : request?.status === 'CANCELLED' ? 'CANCELLED' : 'DRAFT';
}

/** The entity a letter prints under, as «Tải Word» picks it: the project's investor, else the first entity with a letterhead. */
export async function letterEntities(prisma: PrismaService, letters: Pick<Letter, 'projectCode'>[]) {
  const projects = await prisma.project.findMany({ where: { code: { in: [...new Set(letters.flatMap((l) => (l.projectCode ? [l.projectCode] : [])))] } }, select: { code: true, investorCode: true } });
  const fallback = (await prisma.entityLetterhead.findFirst({ orderBy: { entityCode: 'asc' }, select: { entityCode: true } }))?.entityCode ?? null;
  const codes = [...new Set([fallback, ...projects.map((p) => p.investorCode)].filter((x): x is string => !!x))];
  const entities = new Map((await prisma.legalEntity.findMany({ where: { code: { in: codes } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
  return (project: string | null) => { const c = projects.find((p) => p.code === project)?.investorCode ?? fallback; return c ? entities.get(c) ?? c : null; };
}

/** Signed but not yet sent after this many days counts as slow in the statistics (their «chờ ký quá 5 ngày»). */
const SLOW_DAYS = 5;

/**
 * Legal spec v3 §2 «Kiểm duyệt văn bản» and «Thống kê văn bản». A letter out ticked for legal review goes through
 * `LETTER_OUT_LEGAL`, whose HOME-ADM-02 check step is Pháp chế's «ký nháy». This is the queue of those steps, with the letter's
 * text beside it, so the specialist does not need the Văn thư register (which Pháp chế cannot read) to do it. Decisions go
 * through the approval engine, which keeps its own rules on who may decide.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalLetterReviewsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  @Get('letter-reviews')
  @Need('legal.view')
  async list(@Req() req: AuthedRequest) {
    const rows = await this.queue();
    const t = today();
    const units = await this.units(rows.map((r) => r.letter.createdById));
    const entityOf = await letterEntities(this.prisma, rows.map((r) => r.letter));
    const counts = Object.fromEntries(Object.keys(REVIEW_LABEL).map((k) => [k, 0])) as Record<ReviewState, number>;
    const items = rows.map(({ letter: l, review }) => {
      counts[review.state] += 1;
      return {
        ...this.view(l), state: review.state, stateLabel: REVIEW_LABEL[review.state], due: review.due, late: !!review.due && review.due < t,
        createdBy: units.get(l.createdById)?.name ?? '—', unit: units.get(l.createdById)?.unit ?? '', decidedAt: review.decidedAt, decidedBy: review.decidedBy, note: review.note,
        stage: letterState(l, { status: review.state === 'WITHDRAWN' ? 'CANCELLED' : review.state === 'RETURNED' ? 'REJECTED' : 'PENDING' }, review), entity: entityOf(l.projectCode),
      };
    });
    return { canDecide: can(req.auth, 'legal.review'), states: REVIEW_LABEL, stages: LETTER_STATES, counts, items };
  }

  /**
   * SCR-P02-10 «Soạn văn bản» as the Khối's app lists it: the letters out I wrote, each in one of their seven states, read
   * from the letter and its approval (a draft whose request Pháp chế returned is «Pháp chế trả lại», a withdrawn one «Đã huỷ»).
   */
  @Get('my-letters')
  async mine(@Req() req: AuthedRequest) {
    const letters = await this.prisma.letter.findMany({ where: { direction: 'OUT', createdById: req.auth.sub }, orderBy: { updatedAt: 'desc' }, take: 1000 });
    const requests = await this.prisma.approvalRequest.findMany({ where: { id: { in: letters.flatMap((l) => (l.requestId ? [l.requestId] : [])) } }, include: { steps: { orderBy: { order: 'asc' } } } });
    const byId = new Map(requests.map((r) => [r.id, r]));
    const me = (await this.units([req.auth.sub])).get(req.auth.sub);
    const entityOf = await letterEntities(this.prisma, letters);
    const items = letters.map((l) => {
      const r = l.requestId ? byId.get(l.requestId) : undefined;
      const review = r ? reviewState(r, r.steps) : null;
      const state = letterState(l, r, review);
      return { ...this.view(l), state, due: state === 'IN_REVIEW' ? review?.due ?? null : null, createdBy: me?.name ?? '', unit: me?.unit ?? '', entity: entityOf(l.projectCode) };
    });
    return { states: LETTER_STATES, items };
  }

  @Get('letter-reviews/:id')
  @Need('legal.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.prisma.letter.findUnique({ where: { id } });
    if (!l || !l.legalReview || !l.requestId) throw new NotFoundException('Văn bản này không qua Pháp chế kiểm duyệt.');
    const request = await this.prisma.approvalRequest.findUnique({ where: { id: l.requestId }, include: { steps: { orderBy: { order: 'asc' } } } });
    if (!request) throw new NotFoundException('Không tìm thấy hồ sơ duyệt.');
    const review = reviewState(request, request.steps);
    const [units, replaces] = await Promise.all([
      this.units([l.createdById, ...request.steps.map((s) => s.decidedById)]),
      l.replacesId ? this.prisma.letter.findUnique({ where: { id: l.replacesId }, select: { id: true, number: true, subject: true } }) : null,
    ]);
    const current = request.status === 'PENDING' ? request.steps[request.currentStep] : undefined;
    return {
      ...this.view(l), body: l.body, summary: l.summary, effectiveOn: day(l.effectiveOn), replaceMode: l.replaceMode, replaces,
      state: review?.state ?? 'WITHDRAWN', stateLabel: REVIEW_LABEL[review?.state ?? 'WITHDRAWN'], due: review?.due ?? null,
      createdBy: units.get(l.createdById)?.name ?? '—', unit: units.get(l.createdById)?.unit ?? '',
      steps: request.steps.map((s) => ({ label: s.label, status: s.status, decidedAt: s.decidedAt, by: s.decidedById ? units.get(s.decidedById)?.name ?? '—' : null, note: s.note ?? '', legal: s.positionCode === LEGAL_SEAT })),
      canDecide: can(req.auth, 'legal.review') && current?.positionCode === LEGAL_SEAT && request.createdById !== req.auth.sub,
    };
  }

  @Post('letter-reviews/:id/approve')
  @HttpCode(200)
  @Need('legal.review')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const l = await this.waiting(id);
    await this.approvals.decide(l.requestId!, req.auth.sub, true, dto.note);
    return { ok: true };
  }

  /** Returning sends the letter back to its writer as a draft at once, as the Văn thư register would on its next read. */
  @Post('letter-reviews/:id/return')
  @HttpCode(200)
  @Need('legal.review')
  async giveBack(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto, @Req() req: AuthedRequest) {
    const l = await this.waiting(id);
    await this.approvals.decide(l.requestId!, req.auth.sub, false, dto.note);
    await this.prisma.letter.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'DRAFT' } });
    return { ok: true };
  }

  @Get('letter-stats')
  @Need('legal.view', 'ops.letters', 'ops.letters.view')
  async stats(@Query('year', new ParseIntPipe({ optional: true })) yearQ?: number) {
    const year = yearQ ?? Number(today().slice(0, 4));
    const from = new Date(`${year}-01-01`);
    const to = new Date(`${year + 1}-01-01`);
    const [letters, voids, queue, bulletins, users, firstYear] = await Promise.all([
      this.prisma.letter.findMany({ where: { OR: [{ issuedOn: { gte: from, lt: to } }, { createdAt: { gte: from, lt: to } }] }, select: { id: true, direction: true, kind: true, status: true, seq: true, number: true, issuedOn: true, receivedOn: true, signedAt: true, createdById: true, year: true, projectCode: true } }),
      this.prisma.letterVoidNumber.findMany({ where: { year, direction: 'OUT' }, select: { letterId: true } }),
      this.queue(),
      this.prisma.lawBulletin.findMany({ where: { status: { in: ['PUBLISHED', 'SUPERSEDED'] }, publishedAt: { gte: from, lt: to } }, select: { _count: { select: { reads: true } } } }),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.letter.findFirst({ orderBy: { issuedOn: 'asc' }, select: { issuedOn: true } }),
    ]);
    const t = today();
    const out = letters.filter((l) => l.direction === 'OUT');
    const issued = out.filter((l) => l.status === 'CLOSED' && l.issuedOn >= from && l.issuedOn < to);
    const waiting = queue.filter((q) => q.review.state === 'WAITING');
    const checkedThisYear = queue.filter((q) => q.review.state === 'CHECKED' && q.review.decidedAt && q.review.decidedAt >= from && q.review.decidedAt < to && q.review.startedAt);
    const avg = checkedThisYear.length ? checkedThisYear.reduce((a, q) => a + (q.review.decidedAt!.getTime() - q.review.startedAt!.getTime()), 0) / checkedThisYear.length / 86_400_000 : null;
    const slowSince = new Date(Date.now() - SLOW_DAYS * 86_400_000);
    const units = await this.units(out.map((l) => l.createdById));
    const entityOf = await this.entities(out);
    const byUnit = new Map<string, { entity: string; unit: string; kind: string; kindLabel: string; written: number; issued: number }>();
    for (const l of out) {
      const unit = units.get(l.createdById)?.unit || '—';
      const entity = entityOf(l);
      const key = `${entity}|${unit}|${l.kind}`;
      const row = byUnit.get(key) ?? { entity, unit, kind: l.kind, kindLabel: KINDS[l.kind].label, written: 0, issued: 0 };
      row.written += 1;
      if (l.status === 'CLOSED') row.issued += 1;
      byUnit.set(key, row);
    }
    const outById = new Map(out.map((l) => [l.id, l]));
    const entityNames = [...new Set(out.map(entityOf))].sort((a, b) => a.localeCompare(b, 'vi'));
    const numbers = entityNames.flatMap((entity) => Object.entries(KINDS).map(([kind, k]) => {
      const mine = out.filter((l) => l.kind === kind && l.number && l.year === year && entityOf(l) === entity).sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
      const voided = voids.filter((v) => { const l = outById.get(v.letterId); return l?.kind === kind && entityOf(l) === entity; }).length;
      return { entity, kind, kindLabel: k.label, code: k.code, numbered: mine.length, last: mine[0]?.number ?? '', voided };
    }))
      .filter((r) => r.numbered || r.voided);
    const status = new Map<string, number>();
    for (const l of letters) status.set(`${l.direction}|${l.status}`, (status.get(`${l.direction}|${l.status}`) ?? 0) + 1);
    const reads = bulletins.reduce((a, b) => a + b._count.reads, 0);
    return {
      year, years: Array.from({ length: Number(t.slice(0, 4)) - (firstYear ? firstYear.issuedOn.getUTCFullYear() : Number(t.slice(0, 4))) + 1 }, (_, i) => Number(t.slice(0, 4)) - i),
      cards: {
        waiting: waiting.length, late: waiting.filter((q) => q.review.due && q.review.due < t).length,
        slowSigning: queue.filter((q) => q.review.state === 'CHECKED' && q.letter.status === 'PENDING' && q.review.decidedAt && q.review.decidedAt < slowSince).length,
        toIssue: out.filter((l) => l.status === 'SIGNED').length,
        issued: issued.length, reviewDays: avg === null ? null : Math.round(avg * 10) / 10,
        bulletins: bulletins.length, seenRate: bulletins.length && users ? Math.round((100 * reads) / (bulletins.length * users)) : null,
      },
      byMonth: Array.from({ length: 12 }, (_, m) => ({
        month: `T${m + 1}`,
        out: issued.filter((l) => l.issuedOn.getUTCMonth() === m).length,
        in: letters.filter((l) => l.direction === 'IN' && (l.receivedOn ?? l.issuedOn) >= from && (l.receivedOn ?? l.issuedOn) < to && (l.receivedOn ?? l.issuedOn).getUTCMonth() === m).length,
      })),
      byUnit: [...byUnit.values()].sort((a, b) => a.entity.localeCompare(b.entity, 'vi') || a.unit.localeCompare(b.unit, 'vi') || b.written - a.written),
      numbers,
      byStatus: [...status].map(([k, n]) => ({ direction: k.split('|')[0], status: k.split('|')[1], count: n })),
    };
  }

  private async waiting(id: string) {
    const l = await this.prisma.letter.findUnique({ where: { id } });
    if (!l || !l.legalReview || !l.requestId || l.status !== 'PENDING') throw new ConflictException('Văn bản không còn chờ Pháp chế duyệt.');
    const request = await this.prisma.approvalRequest.findUnique({ where: { id: l.requestId }, include: { steps: { orderBy: { order: 'asc' } } } });
    const current = request?.status === 'PENDING' ? request.steps[request.currentStep] : undefined;
    if (current?.positionCode !== LEGAL_SEAT) throw new ConflictException('Chưa đến lượt Pháp chế, hoặc Pháp chế đã duyệt văn bản này.');
    return l;
  }

  /** Every letter out sent for legal review, newest first, with where its legal step stands. */
  private async queue() {
    const letters = await this.prisma.letter.findMany({ where: { direction: 'OUT', legalReview: true, requestId: { not: null } }, orderBy: { updatedAt: 'desc' }, take: 1000 });
    const requests = await this.prisma.approvalRequest.findMany({ where: { id: { in: letters.map((l) => l.requestId!) } }, include: { steps: { orderBy: { order: 'asc' } } } });
    const byId = new Map(requests.map((r) => [r.id, r]));
    const names = await this.units(requests.flatMap((r) => r.steps.filter((s) => s.positionCode === LEGAL_SEAT).map((s) => s.decidedById)));
    return letters.flatMap((letter) => {
      const r = byId.get(letter.requestId!);
      const state = r && reviewState(r, r.steps);
      if (!r || !state) return [];
      const legal = r.steps.find((s) => s.positionCode === LEGAL_SEAT)!;
      return [{ letter, review: { ...state, decidedAt: legal.decidedAt, decidedBy: legal.decidedById ? names.get(legal.decidedById)?.name ?? '—' : null, note: legal.note ?? '' } }];
    });
  }

  private view(l: Letter) {
    return {
      id: l.id, kind: l.kind, kindLabel: KINDS[l.kind].label, number: l.number, subject: l.subject, counterpart: l.counterpart, status: l.status,
      urgent: l.urgent, confidential: l.confidential, projectCode: l.projectCode, issuedOn: day(l.issuedOn), updatedAt: l.updatedAt,
    };
  }

  /** A person's name and the department of the seat they hold today. */
  /** A letter prints under its project's investor, else the first entity with a saved letterhead, as «Tải Word» does. */
  private async entities(letters: { projectCode: string | null }[]) {
    const codes = [...new Set(letters.flatMap((l) => (l.projectCode ? [l.projectCode] : [])))];
    const [projects, fallback] = await Promise.all([
      this.prisma.project.findMany({ where: { code: { in: codes } }, select: { code: true, investorCode: true } }),
      this.prisma.entityLetterhead.findFirst({ orderBy: { entityCode: 'asc' }, select: { entityCode: true } }),
    ]);
    const investor = new Map(projects.map((p) => [p.code, p.investorCode]));
    const names = new Map((await this.prisma.legalEntity.findMany({ where: { code: { in: [...projects.flatMap((p) => (p.investorCode ? [p.investorCode] : [])), ...(fallback ? [fallback.entityCode] : [])] } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return (l: { projectCode: string | null }) => names.get((l.projectCode && investor.get(l.projectCode)) || fallback?.entityCode || '') ?? '—';
  }

  private async units(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const on = new Date(today());
    const users = await this.prisma.user.findMany({
      where: { id: { in: list } },
      select: { id: true, fullName: true, holdings: { where: { startsOn: { lte: on }, OR: [{ endsOn: null }, { endsOn: { gte: on } }] }, select: { position: { select: { unit: { select: { name: true } } } } }, take: 1 } },
    });
    return new Map(users.map((u) => [u.id, { name: u.fullName, unit: u.holdings[0]?.position.unit.name ?? '' }]));
  }
}
