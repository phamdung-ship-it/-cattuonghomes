import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import type { AuthedRequest } from '../auth/auth.guard';
import { NotificationsService } from '../notifications/notifications.service';
import { addDays } from '../schedule/plan';
import { Need } from '../access/need';
import { isHigh } from '../control/common';
import { asOf } from '../legal-entities/record';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { ALERT_LEVEL, ALERT_RULES, alerts, QUALITY_CHECKS, quality, type WatchInput } from './watch';

class CleanupDto {
  @IsString() @Length(3, 200) key!: string;
  @IsString() @Length(1, 40) seat!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

/** Spec v3 SCR-P06-02 «Cảnh báo liên thông» and SCR-P06-04 «Chất lượng dữ liệu», read from the legal registers. */
@Controller('legal')
@Need('legal.view')
export class LegalWatchController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('alerts')
  async alerts() {
    const items = alerts(await this.input(), today(), new Date());
    return { rules: ALERT_RULES, levels: ALERT_LEVEL, items: items.map((a) => ({ ...a, ruleLabel: ALERT_RULES[a.rule]!.label, source: ALERT_RULES[a.rule]!.source })) };
  }

  /** Also keeps today's counts for the trend, and closes the cleanup requests whose row the checks no longer find. */
  @Get('data-quality')
  async quality(@Req() req: AuthedRequest) {
    const t = today();
    const rows = quality(await this.input(), t);
    const counts = Object.fromEntries(Object.keys(QUALITY_CHECKS).map((k) => [k, rows.filter((r) => r.check === k).length]));
    await this.prisma.legalQualitySnapshot.upsert({ where: { day: new Date(t) }, create: { day: new Date(t), counts }, update: { counts } });
    const keys = rows.map((r) => r.key);
    await this.prisma.legalCleanupRequest.updateMany({ where: { resolvedAt: null, key: { notIn: keys } }, data: { resolvedAt: new Date() } });
    const [open, trend] = await Promise.all([
      this.prisma.legalCleanupRequest.findMany({ where: { resolvedAt: null }, orderBy: { requestedAt: 'desc' } }),
      this.prisma.legalQualitySnapshot.findMany({ where: { day: { gte: new Date(addDays(t, -89)) } }, orderBy: { day: 'asc' } }),
    ]);
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    return {
      checks: QUALITY_CHECKS, counts, canRequest: can(req.auth, 'legal.records'),
      trend: trend.map((s) => ({ day: day(s.day)!, total: Object.values(s.counts as Record<string, number>).reduce((a, b) => a + b, 0), ...(s.counts as Record<string, number>) })),
      items: rows.map((r) => {
        const asked = open.find((o) => o.key === r.key);
        return { ...r, checkLabel: QUALITY_CHECKS[r.check]!.label, source: QUALITY_CHECKS[r.check]!.source, cleanup: asked ? { at: asked.requestedAt, seat: seats.get(asked.assigneeSeat) ?? asked.assigneeSeat, note: asked.note } : null };
      }),
    };
  }

  /** «Yêu cầu làm sạch»: hands the row to a seat with a bell; it resolves itself once the check stops finding it. */
  @Post('data-quality/cleanup')
  @HttpCode(200)
  @Need('legal.records')
  async cleanup(@Body(body(CleanupDto)) dto: CleanupDto, @Req() req: AuthedRequest) {
    const row = quality(await this.input(), today()).find((r) => r.key === dto.key);
    if (!row) throw new NotFoundException('Dòng này đã được làm sạch.');
    if (!(await this.prisma.position.findUnique({ where: { code: dto.seat } }))) throw new BadRequestException('Không tìm thấy vị trí nhận yêu cầu.');
    await this.prisma.legalCleanupRequest.create({ data: { key: row.key, check: row.check, title: row.title, link: row.link, assigneeSeat: dto.seat, note: dto.note ?? '', requestedById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersOf(dto.seat), { title: `Yêu cầu làm sạch dữ liệu: ${QUALITY_CHECKS[row.check]!.label}`.slice(0, 200), body: [row.title, dto.note].filter(Boolean).join(' — '), link: row.link });
    return { ok: true };
  }

  private async input(): Promise<WatchInput> {
    const db = this.prisma;
    const t = today();
    const [periods, records, authorities, cases, deadlines, reviews, lawChanges, lawTasks, library, duties, entities, officers, activities, incidents, risks, files] = await Promise.all([
      db.compliancePeriod.findMany({ select: { id: true, periodKey: true, dueOn: true, status: true, submittedOn: true, task: { select: { title: true } } } }),
      db.legalRecord.findMany({ select: { id: true, name: true, kind: true, number: true, issuedOn: true, expiresOn: true, revoked: true } }),
      db.signingAuthority.findMany({ where: { revokedOn: null }, select: { id: true, number: true, granteeName: true, granteeId: true, validFrom: true, validTo: true, revokedOn: true } }),
      db.legalCase.findMany({ where: { stage: { in: ['RECEIVED', 'ASSESSED'] } }, select: { id: true, code: true, title: true, stage: true, assessDue: true, planDue: true } }),
      db.legalCaseEvent.findMany({ where: { doneAt: null, deadlineOn: { not: null } }, select: { id: true, description: true, deadlineOn: true, case: { select: { id: true, code: true } } } }),
      db.legalReview.findMany({ where: { status: 'OPEN' }, select: { id: true, code: true, subject: true, status: true, dueOn: true } }),
      db.lawChange.findMany({ where: { status: 'NEW' }, select: { id: true, title: true, number: true, status: true, createdAt: true } }),
      db.lawChangeTask.findMany({ where: { doneAt: null }, select: { id: true, content: true, dueOn: true, lawChange: { select: { title: true } } } }),
      db.lawDocument.findMany({ select: { id: true, number: true, title: true, verifiedAt: true, createdAt: true, sourceUrl: true, validTo: true, reliability: true, _count: { select: { provisions: true } }, affected: { select: { kind: true } } } }),
      db.complianceTask.findMany({ where: { closedAt: null }, select: { id: true, title: true, basis: true, approvedAt: true, _count: { select: { checklist: true } } } }),
      db.legalEntity.findMany({ where: { active: true }, select: { code: true, name: true } }),
      db.legalEntityVersion.findMany({ where: { kind: 'OFFICER' } }),
      db.dataActivity.findMany({ include: { _count: { select: { assessments: true } } } }),
      db.dataIncident.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, code: true, description: true, status: true, detectedAt: true, agencyNotifiedAt: true } }),
      db.risk.findMany({ where: { category: 'LEGAL', projectCode: null, status: 'OPEN' } }),
      db.storedFile.groupBy({ by: ['ownerType', 'ownerId'], where: { ownerType: { in: ['legalrecord', 'complianceperiod'] }, latest: true }, _count: { _all: true } }),
    ]);
    const fileCount = new Map(files.map((f) => [`${f.ownerType}:${f.ownerId}`, f._count._all]));
    const reps = asOf(officers.map((v) => ({ ...v, data: v.data as Record<string, unknown>, validFrom: day(v.validFrom)! })), t).filter((v) => v.data.role === 'LEGAL_REP');
    const userIds = [...new Set([...authorities.flatMap((a) => (a.granteeId ? [a.granteeId] : [])), ...reps.flatMap((r) => (typeof r.data.userId === 'string' ? [r.data.userId] : []))])];
    const left = new Set((await db.user.findMany({ where: { id: { in: userIds }, status: 'DISABLED' }, select: { id: true } })).map((u) => u.id));
    return {
      periods: periods.map((p) => ({ id: p.id, title: p.task.title, periodKey: p.periodKey, dueOn: day(p.dueOn)!, status: p.status, submittedOn: day(p.submittedOn), files: fileCount.get(`complianceperiod:${p.id}`) ?? 0 })),
      records: records.map((r) => ({ ...r, issuedOn: day(r.issuedOn), expiresOn: day(r.expiresOn), files: fileCount.get(`legalrecord:${r.id}`) ?? 0 })),
      authorities: authorities.map((a) => ({ id: a.id, number: a.number, granteeName: a.granteeName, validFrom: day(a.validFrom)!, validTo: day(a.validTo), revokedOn: day(a.revokedOn), granteeLeft: !!a.granteeId && left.has(a.granteeId) })),
      cases: cases.map((c) => ({ ...c, assessDue: day(c.assessDue)!, planDue: day(c.planDue)! })),
      deadlines: deadlines.map((d) => ({ id: d.id, caseId: d.case.id, caseCode: d.case.code, title: d.description.slice(0, 200), dueOn: day(d.deadlineOn)!, done: false })),
      reviews: reviews.map((r) => ({ ...r, dueOn: day(r.dueOn)! })),
      lawChanges: lawChanges.map((l) => ({ id: l.id, title: l.title, number: l.number, status: l.status, createdOn: day(l.createdAt)! })),
      lawTasks: lawTasks.map((k) => ({ id: k.id, content: k.content, lawTitle: k.lawChange.title, dueOn: day(k.dueOn)!, done: false })),
      library: library.map((d) => ({
        id: d.id, number: d.number, title: d.title, verified: !!d.verifiedAt, createdOn: day(d.createdAt)!, sourceUrl: d.sourceUrl, articles: d._count.provisions, validTo: day(d.validTo), reliability: d.reliability,
        replaced: d.affected.some((r) => ['REPLACES', 'REPEALS', 'CONSOLIDATES'].includes(r.kind)),
      })),
      duties: duties.map((d) => ({ id: d.id, title: d.title, basis: d.basis, approved: !!d.approvedAt, closed: false, checklist: d._count.checklist })),
      entities: entities.map((e) => {
        const mine = reps.filter((r) => r.entityCode === e.code);
        return { code: e.code, name: e.name, hasRep: mine.length > 0, repsLeft: mine.filter((r) => typeof r.data.userId === 'string' && left.has(r.data.userId)).map((r) => String(r.data.name ?? '')) };
      }),
      activities: activities.map((a) => ({ id: a.id, code: a.code, title: a.title, kind: a.kind, legalBasis: a.legalBasis, sensitive: a.sensitive, verified: !!a.verifiedAt, licenceUntil: day(a.licenceUntil), retired: !!a.retiredAt, assessments: a._count.assessments })),
      incidents: incidents.map((x) => ({ ...x, detectedAt: x.detectedAt.toISOString(), agencyNotifiedAt: x.agencyNotifiedAt?.toISOString() ?? null })),
      risks: risks.map((r) => ({ id: r.id, title: r.title, high: isHigh(r), measure: r.measure, open: true })),
    };
  }
}
