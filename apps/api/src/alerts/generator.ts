import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { AlertLevel } from '../generated/prisma/client';
import { MilestonesService } from '../milestones/milestones.service';
import { isoWeek } from '../milestones/rules';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { weekOf } from '../schedule/plan';

/** One alert an evaluator wants open today; `key` is what makes it the same alert tomorrow. */
export interface Candidate { key: string; level?: AlertLevel; objectKind: string; objectId: string | null; objectLabel: string; content: string; compareValue?: string; link?: string; dueOn?: string | null; period?: string }
type Evaluator = (project: string, today: string) => Promise<Candidate[]>;

/** Merges what the evaluators found with the alerts already open: new ones raised, the same ones kept, gone ones closed. */
export function reconcile(open: { id: string; ruleCode: string; dedupeKey: string }[], found: Map<string, Candidate[]>) {
  const keys = new Set([...found.entries()].flatMap(([rule, cs]) => cs.map((c) => `${rule}|${c.key}`)));
  const have = new Set(open.map((a) => `${a.ruleCode}|${a.dedupeKey}`));
  const raise = [...found.entries()].flatMap(([rule, cs]) => cs.filter((c) => !have.has(`${rule}|${c.key}`)).map((c) => ({ rule, c })));
  const close = open.filter((a) => found.has(a.ruleCode) && !keys.has(`${a.ruleCode}|${a.dedupeKey}`)).map((a) => a.id);
  return { raise, close, kept: open.length - close.length };
}

export const OPEN = ['NEW', 'ACKNOWLEDGED', 'WORKING'] as const;
/** Who hears of a red alert when the rule names no seat: the seat that owns that kind of work. */
const SEAT_BY_MODULE: Record<string, string> = { T1: 'HOME-PMO-01', T5: 'HOME-PMO-02', CM: 'HOME-PMO-01', T2: 'HOME-PMO-03', T3: 'HOME-PMO-04' };

/** SCR-CM-06 generator: runs the rules that have an evaluator for every active project, once a day and on demand. */
@Injectable()
export class AlertGenerator implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MilestonesService) private readonly ms: MilestonesService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.daily().catch((e) => console.error('alert generator', e)), 15 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** At the hour the Khối set (TS-CANH-BAO-GIO-CHAY, 06:00), if no scheduled run happened today. */
  async daily(now = new Date()) {
    const today = vnDay(now);
    const hour = (await this.prisma.parameter.findUnique({ where: { code: 'TS-CANH-BAO-GIO-CHAY' } }))?.value ?? '06:00';
    const local = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
    if (local < hour) return;
    if (await this.prisma.alertRun.count({ where: { trigger: 'SCHEDULE', startedAt: { gte: new Date(`${today}T00:00:00+07:00`) } } })) return;
    await this.run('SCHEDULE', null, null);
  }

  readonly evaluators: Record<string, Evaluator> = {
    // Mốc trễ: red and yellow colours of the milestone table.
    'BR-121': async (p, today) => (await this.ms.states(p, today)).filter((m) => m.color === 'RED' || m.color === 'YELLOW').map((m) => ({
      key: `${m.id}:${m.color}`, level: m.color === 'RED' ? 'RED' : 'YELLOW', objectKind: 'milestone', objectId: m.id, objectLabel: m.code,
      content: `${m.code} ${m.name}: ${m.text}`, compareValue: m.slip !== null ? `lệch ${m.slip} ngày / ngưỡng` : '', link: `/moc/${m.id}?project=${p}`, dueOn: m.plannedOn,
    })),
    'BR-122': async (p, today) => (await this.ms.states(p, today)).filter((m) => m.applicable && m.status !== 'DONE' && m.status !== 'NOT_STARTED' && m.staleDays !== null && m.staleDays > 5).map((m) => ({
      key: `${m.id}:${isoWeek(today)}`, period: isoWeek(today), objectKind: 'milestone', objectId: m.id, objectLabel: m.code,
      content: `${m.code}: dự báo chưa cập nhật ${m.staleDays} ngày làm việc`, compareValue: `${m.staleDays} / 5 ngày làm việc`, link: `/moc/${m.id}?project=${p}`,
    })),
    'BR-123': async (p, today) => {
      const L = (await this.ms.states(p, today)).filter((m) => m.applicable && m.due && m.status !== 'DONE' && !m.plannedOn);
      return L.length ? [{ key: isoWeek(today), period: isoWeek(today), objectKind: 'project', objectId: p, objectLabel: p, content: `Mốc đến kỳ thiếu Concept dự án — ${L.length} mốc đến kỳ chưa có ngày theo Concept dự án`, compareValue: `${L.length} mốc`, link: `/moc?project=${p}` }] : [];
    },
    'BR-124': async (p, today) => (await this.ms.states(p, today)).filter((m) => m.applicable && m.status !== 'DONE' && m.plannedOn && [30, 7].includes(Math.round((Date.parse(m.plannedOn) - Date.parse(today)) / 86_400_000))).map((m) => ({
      key: `${m.id}:${m.plannedOn}:${Math.round((Date.parse(m.plannedOn!) - Date.parse(today)) / 86_400_000)}`, objectKind: 'milestone', objectId: m.id, objectLabel: m.code,
      content: `${m.code} ${m.name}: còn ${Math.round((Date.parse(m.plannedOn!) - Date.parse(today)) / 86_400_000)} ngày đến hạn ${m.plannedOn!.split('-').reverse().join('/')}`, link: `/moc/${m.id}?project=${p}`, dueOn: m.plannedOn,
    })),
    'BR-113': async (p, today) => (await this.ms.states(p, today)).filter((m) => m.status === 'DONE' && m.prerequisitesOpen).map((m) => ({
      key: m.id, objectKind: 'milestone', objectId: m.id, objectLabel: m.code, content: `${m.code}: Mốc hoàn thành khi mốc tiền đề chưa xong — ${m.prerequisites.join(', ')}`, link: `/moc/${m.id}?project=${p}`,
    })),
    'BR-131': async (p, today) => (await this.ms.states(p, today)).filter((m) => m.applicable && m.status !== 'DONE' && m.commitmentOn && m.expected && m.expected > m.commitmentOn).map((m) => ({
      key: m.id, objectKind: 'milestone', objectId: m.id, objectLabel: m.code, content: `${m.code}: dự kiến ${m.expected!.split('-').reverse().join('/')} vượt hạn cam kết pháp lý ${m.commitmentOn!.split('-').reverse().join('/')}`, link: `/moc/${m.id}?project=${p}`, dueOn: m.commitmentOn,
    })),
    // Hồ sơ thủ tục quá hạn luật định: a legal plan step filed and past its result date.
    'BR-133': async (p, today) => (await this.prisma.legalPlanStep.findMany({ where: { projectCode: p, status: 'FILED', planEnd: { lt: new Date(today) } } })).map((s) => ({
      key: s.id, objectKind: 'legal-step', objectId: s.id, objectLabel: s.seq ? `Bước ${s.seq}` : s.name, content: `${s.name}: quá hạn cơ quan trả kết quả ${Math.round((Date.parse(today) - +s.planEnd!) / 86_400_000)} ngày`, link: `/phap-ly/ke-hoach?project=${p}&buoc=${s.id}`, dueOn: day(s.planEnd),
    })),
    // Báo cáo tuần chưa phát hành đúng hạn: last week's report not approved by now.
    'BR-135': async (p, today) => {
      const week = weekOf(new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10));
      const r = await this.prisma.weeklyReport.findUnique({ where: { projectCode_weekOf: { projectCode: p, weekOf: new Date(week) } } });
      if (r?.status === 'APPROVED') return [];
      if (!(await this.prisma.scheduleTask.count({ where: { projectCode: p } }))) return [];
      return [{ key: week, period: isoWeek(week), objectKind: 'project', objectId: p, objectLabel: p, content: `Báo cáo tuần ${isoWeek(week)} chưa phát hành${r ? ` (${r.status === 'SUBMITTED' ? 'đang chờ duyệt' : 'nháp'})` : ''}`, link: `/bao-cao-tuan?project=${p}` }];
    },
    'BR-075': async (p) => {
      const ms = await this.prisma.projectMilestone.findMany({ where: { projectCode: p, proofId: { not: null } }, select: { proofId: true, code: true } });
      const files = new Set((await this.prisma.storedFile.findMany({ where: { ownerType: 'register', ownerId: { in: ms.map((m) => m.proofId!) }, latest: true, deletedAt: null }, select: { ownerId: true } })).map((f) => f.ownerId));
      const docs = await this.prisma.projectDocument.findMany({ where: { id: { in: ms.map((m) => m.proofId!).filter((id) => !files.has(id)) } }, select: { id: true, number: true, code: true } });
      return docs.map((d) => ({ key: d.id, objectKind: 'document', objectId: d.id, objectLabel: d.number || d.code, content: `${d.number || d.code}: văn bản chứng minh chưa có tệp`, link: `/van-ban/${d.id}?project=${p}` }));
    },
    'BR-501': async (p) => (await this.prisma.$queryRaw<{ id: string; label: string }[]>`
      SELECT DISTINCT d.id::text AS id, coalesce(nullif(d.number, ''), d.code) AS label FROM project_document d JOIN project_document_basis b ON b.document_id = d.id JOIN law_document l ON l.number = b.law_number
       WHERE d.project_code = ${p} AND d.current AND NOT b.exception AND l.valid_to IS NOT NULL AND l.valid_to <= coalesce(d.issued_on, CURRENT_DATE)`).map((d) => ({
      key: d.id, objectKind: 'document', objectId: d.id, objectLabel: d.label, content: `${d.label}: căn cứ hết hiệu lực tại ngày văn bản`, link: `/van-ban/${d.id}?project=${p}`,
    })),
  };

  /** One run over every active project, or one project; a run already going is refused by the caller. */
  async run(trigger: 'SCHEDULE' | 'MANUAL', byId: string | null, project: string | null) {
    if (this.running) return null;
    this.running = true;
    // A run left «RUNNING» by a crash is closed as failed by the next one.
    await this.prisma.alertRun.updateMany({ where: { status: 'RUNNING' }, data: { status: 'FAILED', finishedAt: new Date(), error: 'Lần chạy trước bị ngắt giữa chừng.' } });
    const run = await this.prisma.alertRun.create({ data: { trigger, byId, projectCode: project } });
    const today = vnDay(new Date());
    try {
      const rules = await this.prisma.alertRule.findMany({ where: { enabled: true } });
      const projects = project ? [project] : (await this.prisma.project.findMany({ where: { active: true }, select: { code: true } })).map((p) => p.code);
      const runnable = rules.filter((r) => this.evaluators[r.code]);
      const notRunnable = rules.filter((r) => !this.evaluators[r.code] && ['HANG_NGAY', 'CA_HAI'].includes(r.schedule)).map((r) => ({ rule: r.code, reason: 'Chưa có bộ đánh giá trên dữ liệu ERP Home' }));
      let created = 0; let closed = 0; let kept = 0; let notified = 0;
      const last = await this.prisma.alert.findFirst({ where: { code: { startsWith: `CB-${today.slice(0, 4)}-` } }, orderBy: { code: 'desc' }, select: { code: true } });
      let seq = Number(last?.code.slice(8)) || 0;
      for (const p of projects) {
        const found = new Map<string, Candidate[]>();
        for (const r of runnable) found.set(r.code, await this.evaluators[r.code]!(p, today));
        const open = await this.prisma.alert.findMany({ where: { projectCode: p, status: { in: [...OPEN] }, ruleCode: { in: runnable.map((r) => r.code) } }, select: { id: true, ruleCode: true, dedupeKey: true } });
        const plan = reconcile(open, found);
        kept += plan.kept;
        if (plan.close.length) {
          const at = new Date();
          for (const id of plan.close) {
            const a = await this.prisma.alert.findUniqueOrThrow({ where: { id }, select: { history: true } });
            await this.prisma.alert.update({ where: { id }, data: { status: 'AUTO_CLOSED', closedAt: at, history: [...(a.history as object[]), { at, status: 'AUTO_CLOSED', note: 'Điều kiện không còn' }] } });
          }
          closed += plan.close.length;
        }
        for (const { rule, c } of plan.raise) {
          const r = rules.find((x) => x.code === rule)!;
          const level = c.level ?? r.level;
          const a = await this.prisma.alert.create({ data: { code: `CB-${today.slice(0, 4)}-${String(++seq).padStart(6, '0')}`, ruleCode: rule, level, projectCode: p, objectKind: c.objectKind, objectId: c.objectId, objectLabel: c.objectLabel, dedupeKey: c.key, periodKey: c.period ?? '', content: c.content, compareValue: c.compareValue ?? '', link: c.link ?? null, dueOn: c.dueOn ? new Date(c.dueOn) : null, history: [{ at: new Date(), status: 'NEW', note: 'Bộ sinh cảnh báo' }] } });
          created++;
          if (level === 'RED') {
            const seats = r.seats.length ? r.seats : [SEAT_BY_MODULE[r.module] ?? 'HOME-PMO-01'];
            const people = (await Promise.all(seats.map((s) => this.notifications.holdersOf(s)))).flat();
            await this.notifications.notify(people, { title: `Cảnh báo Đỏ: ${a.content}`.slice(0, 250), link: `/canh-bao-du-an?project=${p}&id=${a.id}` });
            notified += new Set(people).size;
          }
        }
      }
      return await this.prisma.alertRun.update({ where: { id: run.id }, data: { status: 'DONE', finishedAt: new Date(), rulesRun: runnable.length, created, kept, closed, notified, notRunnable } });
    } catch (e) {
      await this.prisma.alertRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: new Date(), error: String((e as Error).message).slice(0, 2000) } });
      throw e;
    } finally {
      this.running = false;
    }
  }

  get busy() { return this.running; }
}
