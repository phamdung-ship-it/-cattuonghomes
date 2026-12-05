import { BadRequestException, Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { Need } from '../access/need';
import { approvalDue } from '../approvals/due';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { positionsOf } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, weekOf } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { legalSetting, today } from './common';
import { STAGE_LABEL } from './cases.controller';
import { REVIEW_LABEL } from './reviews.controller';
import { legalMatrix, legalRolesOf } from './roles';

/** Phụ lục F: contracts reviewed within 3/7 days over all, below 90 % yellow. */
export const ON_TIME_YELLOW = 90;

interface Round { concludedAt: string | null; dueOn: string }

const monthEnd = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
const range = (from: string, to: string) => ({ gte: new Date(from), lt: new Date(addDays(to, 1)) });
const sum = (rows: { amount: { toFixed(n: number): string } }[]) => rows.reduce((a, r) => a + BigInt(r.amount.toFixed(0)), 0n).toString();

/** The figures of BC-W-05 / BC-M-05 for one period; `at` is the day the «now» figures are read on. */
export async function legalFigures(db: PrismaService, from: string, to: string, at: string) {
  const s = await legalSetting(db);
  const [reviews, saleSigned, signed, saleReview, cases, costs, costsAll, duties, laws] = await Promise.all([
    db.legalReview.findMany({ select: { status: true, createdAt: true, concludedAt: true, dueOn: true, history: true, clearedAt: true, contractId: true } }),
    db.saleContract.count({ where: { signedOn: range(from, to) } }),
    db.contract.count({ where: { signedOn: range(from, to) } }),
    db.saleContract.count({ where: { status: 'LEGAL_REVIEW' } }),
    db.legalCase.findMany({ select: { stage: true, receivedOn: true, closedOn: true, material: true, value: true } }),
    db.legalCaseCost.findMany({ where: { on: range(from, to) }, select: { amount: true } }),
    db.legalCaseCost.findMany({ where: { on: { gte: new Date(`${to.slice(0, 4)}-01-01`), lt: new Date(addDays(to, 1)) } }, select: { amount: true } }),
    db.complianceTask.findMany({ select: { dueOn: true, done: true, closedAt: true } }),
    db.lawChange.findMany({ where: { createdAt: range(from, to) }, select: { status: true } }),
  ]);
  const clearedIds = reviews.flatMap((r) => (r.status === 'CLEARED' && r.contractId ? [r.contractId] : []));
  const clearedUnsigned = clearedIds.length ? await db.contract.count({ where: { id: { in: clearedIds }, signedOn: null } }) : 0;
  const rounds: Round[] = [];
  for (const r of reviews) {
    for (const h of r.history as unknown as Round[]) rounds.push(h);
    if (r.concludedAt) rounds.push({ concludedAt: r.concludedAt.toISOString(), dueOn: day(r.dueOn)! });
  }
  const concluded = rounds.filter((x) => x.concludedAt && x.concludedAt.slice(0, 10) >= from && x.concludedAt.slice(0, 10) <= to);
  const onTime = concluded.filter((x) => x.concludedAt!.slice(0, 10) <= x.dueOn).length;
  const inPeriod = (d: Date | null) => !!d && day(d)! >= from && day(d)! <= to;
  const dueInPeriod = duties.flatMap((d) => (d.done as unknown as { dueOn: string; doneOn: string }[]).filter((x) => x.dueOn >= from && x.dueOn <= to));
  return {
    reviews: {
      requested: reviews.filter((r) => inPeriod(r.createdAt)).length,
      concluded: concluded.length, onTime, onTimeRate: concluded.length ? Math.round((onTime / concluded.length) * 1000) / 10 : null,
      cleared: reviews.filter((r) => inPeriod(r.clearedAt)).length,
      open: reviews.filter((r) => r.status === 'OPEN').length,
      late: reviews.filter((r) => r.status === 'OPEN' && day(r.dueOn)! < at).length,
      waiting: reviews.filter((r) => r.status === 'IN_APPROVAL').length,
      returned: reviews.filter((r) => r.status === 'RETURNED').length,
      clearedUnsigned,
      saleReview,
    },
    signed: { construction: signed, sale: saleSigned },
    cases: {
      open: cases.filter((c) => c.stage !== 'CLOSED').length, material: cases.filter((c) => c.stage !== 'CLOSED' && c.material).length,
      opened: cases.filter((c) => inPeriod(c.receivedOn)).length, closed: cases.filter((c) => c.stage === 'CLOSED' && inPeriod(c.closedOn)).length,
      cost: sum(costs), costYear: sum(costsAll),
      value: cases.filter((c) => c.stage !== 'CLOSED').reduce((a, c) => a + BigInt(c.value?.toFixed(0) ?? '0'), 0n).toString(),
    },
    duties: {
      done: dueInPeriod.length, onTime: dueInPeriod.filter((x) => x.doneOn <= x.dueOn).length,
      overdue: duties.filter((d) => !d.closedAt && day(d.dueOn)! < at).length,
      soon: duties.filter((d) => !d.closedAt && day(d.dueOn)! >= at && day(d.dueOn)! <= addDays(at, s.noticeDays)).length,
    },
    laws: { added: laws.length, noImpact: laws.filter((l) => l.status === 'NO_IMPACT').length },
  };
}

/** What the BC-W-01 «Pháp chế – tuân thủ» tile adds from the Pháp chế subsystem. */
export async function legalWatch(db: PrismaService, t: string) {
  const [reviewsLate, dutiesLate, recordsExpired, deadlinesLate] = await Promise.all([
    db.legalReview.count({ where: { status: 'OPEN', dueOn: { lt: new Date(t) } } }),
    db.complianceTask.count({ where: { closedAt: null, dueOn: { lt: new Date(t) } } }),
    db.legalRecord.count({ where: { revoked: false, expiresOn: { lt: new Date(t) } } }),
    db.legalCaseDeadline.count({ where: { doneAt: null, dueOn: { lt: new Date(t) } } }),
  ]);
  return { reviewsLate, dutiesLate, recordsExpired, deadlinesLate };
}

/**
 * BC-W-05 «Báo cáo pháp lý – hợp đồng tuần» and BC-M-05 «Báo cáo pháp chế và tuân thủ tháng»: the period's figures beside the
 * one before, plus what stands now — next week's legal milestones, files at the authorities, contracts awaiting review or
 * signing, open disputes, licences and guarantees running out, and the sales launch conditions per project.
 */
@Controller('legal')
export class LegalDashboardController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('dashboard')
  @Need('legal.view')
  async dashboard() {
    const t = today();
    const s = await legalSetting(this.prisma);
    const from = weekOf(t);
    // Six weeks back, oldest first; the last one is this week, the one before it feeds «so với tuần trước».
    const weeks = Array.from({ length: 6 }, (_, i) => addDays(from, 7 * (i - 5)));
    const [now, ...figures] = await Promise.all([
      this.standing(t, s.noticeDays),
      ...weeks.map((w) => { const end = addDays(w, 6); return legalFigures(this.prisma, w, end, end < t ? end : t); }),
    ]);
    const week = figures[5]!, before = figures[4]!;
    const trend = figures.map((f, i) => ({ week: weeks[i]!, requested: f.reviews.requested, concluded: f.reviews.concluded, onTime: f.reviews.onTime, onTimeRate: f.reviews.onTimeRate, cleared: f.reviews.cleared, opened: f.cases.opened, closed: f.cases.closed, cost: f.cases.cost }));
    return { week, before, trend, ...now, onTimeYellow: ON_TIME_YELLOW };
  }

  /**
   * SCR-CM-02 «Việc của tôi» of the legal app: the legal approvals waiting on one of my seats (never my own: the API refuses
   * self-approval), and what I sent that is still waiting or came back, with the reason it came back.
   */
  @Get('my-work')
  @UseGuards(AccessTokenGuard)
  async myWork(@Req() req: AuthedRequest) {
    const me = req.auth.sub;
    const legal = { OR: [{ ruleCode: { startsWith: 'LEGAL_' } }, { ruleCode: { startsWith: 'DISPUTE_' } }] };
    const [holdings, delegations] = await Promise.all([
      this.prisma.positionHolder.findMany({ where: { userId: me, position: { active: true } } }),
      this.prisma.delegation.findMany({ where: { toUserId: me, revokedAt: null, position: { active: true } } }),
    ]);
    const seats = positionsOf(holdings, delegations, new Date());
    const include = { rule: { select: { name: true } }, createdBy: { select: { fullName: true } }, steps: { orderBy: { order: 'asc' as const } } };
    const [waiting, sent, newLaws] = await Promise.all([
      this.prisma.approvalRequest.findMany({ where: { AND: [legal, { status: 'PENDING', createdById: { not: me }, steps: { some: { status: 'PENDING', positionCode: { in: seats } } } }] }, include, orderBy: { createdAt: 'asc' } }),
      this.prisma.approvalRequest.findMany({ where: { AND: [legal, { createdById: me, status: { not: 'CANCELLED' } }] }, include, orderBy: { createdAt: 'desc' }, take: 500 }),
      can(req.auth, 'legal.records') ? this.prisma.lawChange.count({ where: { review: 'PENDING' } }) : Promise.resolve(null),
    ]);
    const row = (r: (typeof waiting)[number]) => {
      const step = r.steps.find((s) => s.status === 'PENDING');
      const back = r.steps.find((s) => s.status === 'REJECTED');
      return {
        id: r.id, code: r.docRef.split('/')[1] ?? r.docRef, kind: r.rule.name, title: r.title, link: r.link ?? `/phe-duyet/${r.id}`, sender: r.createdBy.fullName,
        step: step?.label ?? null, dueOn: r.status === 'PENDING' ? approvalDue(r.ruleCode, r.createdAt, r.payload) : null, status: r.status, returnNote: back?.note ?? null, createdAt: r.createdAt,
      };
    };
    // A document sent again after it came back is listed once, as its latest request.
    const seen = new Set<string>();
    const latest = sent.filter((r) => !seen.has(r.docRef) && !!seen.add(r.docRef) && (r.status === 'PENDING' || r.status === 'REJECTED'));
    return { waiting: waiting.map(row), mine: latest.map(row), newLaws };
  }

  /** SCR-CM-13 «Tài khoản & phân vai»: every active account with the legal roles its seats give it. Read only: seats are granted on «Vị trí». */
  @Get('roles')
  @Need('system.positions', 'legal.advice', 'system.positions.view')
  async roles() {
    const now = new Date();
    const [users, signers] = await Promise.all([
      this.prisma.user.findMany({
        where: { status: 'ACTIVE', contractor: null },
        select: { id: true, fullName: true, username: true, employeeCode: true, status: true, systemAdmin: true, holdings: { select: { positionCode: true, startsOn: true, endsOn: true, position: { select: { permissions: true, department: true, active: true, unit: { select: { name: true } } } } } } },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.signingAuthority.findMany({ where: { granteeId: { not: null }, revokedOn: null, verifiedAt: { not: null }, OR: [{ validTo: null }, { validTo: { gte: now } }] }, select: { granteeId: true } }),
    ]);
    const signing = new Set(signers.map((s) => s.granteeId));
    return users.map((u) => {
      const held = new Set(positionsOf(u.holdings.filter((h) => h.position.active), [], now));
      const seats = u.holdings.filter((h) => held.has(h.positionCode));
      const roles = legalRolesOf({ rights: seats.flatMap((h) => h.position.permissions), departments: seats.map((h) => h.position.department), systemAdmin: u.systemAdmin, signer: signing.has(u.id) });
      return { id: u.id, name: u.fullName, username: u.username, employeeCode: u.employeeCode, unit: [...new Set(seats.map((h) => h.position.unit.name))].join(', '), roles, status: u.status };
    });
  }

  /** SCR-CM-14 «Ma trận quyền». */
  @Get('rights-matrix')
  @Need('system.positions', 'legal.advice', 'system.positions.view')
  matrix() {
    return legalMatrix();
  }

  @Get('report')
  @Need('legal.view')
  async report(@Query('kind') kind = 'WEEK', @Query('period') period?: string) {
    const t = today();
    let from: string, to: string, prevFrom: string, prevTo: string;
    if (kind === 'MONTH') {
      const m = period && /^\d{4}-\d{2}$/.test(period) ? period : t.slice(0, 7);
      from = `${m}-01`; to = monthEnd(m);
      prevFrom = `${addDays(from, -1).slice(0, 7)}-01`; prevTo = addDays(from, -1);
    } else if (kind === 'WEEK') {
      from = weekOf(period && /^\d{4}-\d{2}-\d{2}$/.test(period) ? period : t); to = addDays(from, 6);
      prevFrom = addDays(from, -7); prevTo = addDays(from, -1);
    } else throw new BadRequestException('Chọn báo cáo tuần hoặc tháng.');
    const s = await legalSetting(this.prisma);
    const at = to < t ? to : t;
    const [current, before, standing] = await Promise.all([legalFigures(this.prisma, from, to, at), legalFigures(this.prisma, prevFrom, prevTo, prevTo < t ? prevTo : t), this.standing(at, s.noticeDays)]);
    return { kind, from, to, now: current, before, ...standing, onTimeYellow: ON_TIME_YELLOW };
  }

  private async standing(t: string, notice: number) {
    const nextFrom = addDays(weekOf(t), 7), nextTo = addDays(nextFrom, 6);
    const soon = new Date(addDays(t, notice));
    const [reviews, cases, deadlines, duties, records, filings, legalTasks, guarantees, bonds, launch, projects] = await Promise.all([
      this.prisma.legalReview.findMany({ where: { status: { in: ['OPEN', 'IN_APPROVAL', 'RETURNED'] } }, orderBy: { dueOn: 'asc' }, select: { id: true, code: true, subject: true, status: true, dueOn: true, partner: true } }),
      this.prisma.legalCase.findMany({ where: { stage: { not: 'CLOSED' } }, orderBy: { receivedOn: 'asc' }, select: { id: true, code: true, title: true, counterparty: true, stage: true, value: true, material: true } }),
      this.prisma.legalCaseDeadline.findMany({ where: { doneAt: null, dueOn: { lte: new Date(addDays(t, 14)) } }, orderBy: { dueOn: 'asc' }, select: { id: true, title: true, dueOn: true, case: { select: { id: true, title: true } } } }),
      this.prisma.complianceTask.findMany({ where: { closedAt: null, dueOn: { lte: soon } }, orderBy: { dueOn: 'asc' }, select: { id: true, title: true, dueOn: true, ownerSeat: true } }),
      this.prisma.legalRecord.findMany({ where: { revoked: false, expiresOn: { lte: soon } }, orderBy: { expiresOn: 'asc' }, select: { id: true, name: true, expiresOn: true, ownerSeat: true } }),
      this.prisma.legalFiling.findMany({ where: { status: 'WAITING' }, orderBy: { dueOn: { sort: 'asc', nulls: 'last' } }, select: { id: true, filedOn: true, dueOn: true, receiptNo: true, step: { select: { task: { select: { name: true, projectCode: true } }, procedure: { select: { authority: true } } } } } }),
      this.prisma.scheduleTask.findMany({ where: { track: 'LEGAL', progress: { lt: 100 }, endsOn: { gte: new Date(nextFrom), lte: new Date(nextTo) }, children: { none: {} } }, orderBy: { endsOn: 'asc' }, select: { id: true, name: true, projectCode: true, endsOn: true }, take: 50 }),
      this.prisma.guarantee.findMany({ where: { status: 'ACTIVE', expiresOn: { lte: soon } }, orderBy: { expiresOn: 'asc' }, select: { id: true, number: true, party: true, amount: true, expiresOn: true } }),
      this.prisma.contractBond.findMany({ where: { expiresOn: { gte: new Date(t), lte: soon }, contract: { status: 'ACTIVE' } }, orderBy: { expiresOn: 'asc' }, select: { id: true, number: true, issuer: true, amount: true, expiresOn: true, contract: { select: { id: true, number: true, contractor: true } } } }),
      this.prisma.saleLaunchCheck.groupBy({ by: ['projectCode'], _count: { _all: true, confirmedAt: true } }),
      this.prisma.project.findMany({ select: { code: true, name: true, displayName: true } }),
    ]);
    const names = new Map(projects.map((p) => [p.code, `${p.code} · ${p.displayName ?? p.name}`]));
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    return {
      reviews: reviews.map((r) => ({ ...r, dueOn: day(r.dueOn)!, statusLabel: REVIEW_LABEL[r.status], late: r.status === 'OPEN' && day(r.dueOn)! < t })),
      cases: cases.map((c) => ({ ...c, value: c.value?.toFixed(0) ?? null, stageLabel: STAGE_LABEL[c.stage] })),
      deadlines: deadlines.map((d) => ({ id: d.id, title: d.title, dueOn: day(d.dueOn)!, caseId: d.case.id, caseTitle: d.case.title, late: day(d.dueOn)! < t })),
      duties: duties.map((d) => ({ id: d.id, title: d.title, dueOn: day(d.dueOn)!, owner: seats.get(d.ownerSeat) ?? d.ownerSeat, late: day(d.dueOn)! < t })),
      records: records.map((r) => ({ id: r.id, name: r.name, expiresOn: day(r.expiresOn)!, owner: seats.get(r.ownerSeat) ?? r.ownerSeat, late: day(r.expiresOn)! < t })),
      filings: filings.map((f) => ({ id: f.id, name: f.step.task.name, project: names.get(f.step.task.projectCode) ?? f.step.task.projectCode, authority: f.step.procedure?.authority ?? '', filedOn: day(f.filedOn)!, dueOn: day(f.dueOn), receiptNo: f.receiptNo, late: !!f.dueOn && day(f.dueOn)! < t })),
      nextWeek: legalTasks.map((x) => ({ id: x.id, name: x.name, project: names.get(x.projectCode) ?? x.projectCode, projectCode: x.projectCode, endsOn: day(x.endsOn)! })),
      guarantees: [
        ...guarantees.map((g) => ({ id: g.id, number: g.number, party: g.party, amount: g.amount.toFixed(0), expiresOn: day(g.expiresOn)!, link: '/bao-lanh' })),
        ...bonds.map((b) => ({ id: b.id, number: b.number || b.contract.number || '', party: b.contract.contractor, amount: b.amount?.toFixed(0) ?? null, expiresOn: day(b.expiresOn)!, link: `/so-hop-dong?id=${b.contract.id}` })),
      ].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)),
      launch: launch.map((l) => ({ project: names.get(l.projectCode) ?? l.projectCode, total: l._count._all, confirmed: l._count.confirmedAt })),
    };
  }
}
