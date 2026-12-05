import { BadRequestException, Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { figuresOf } from '../contracts/figures';
import { LEGAL_PHASES } from '../legal-plan/rules';
import { MilestonesService } from '../milestones/milestones.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { readiness } from '../schedule/start.controller';
import { day } from '../schedule/schedule.service';
import { projectName } from './codes';
import { masterTables } from './master-data.controller';
import { investorLevel } from './investor-level';

/**
 * Open lines due within WORKLOAD_DAYS (overdue included) one person can carry before the seat is
 * flagged. shortcut: fixed until MD-15 gets a workload threshold the Khối can edit.
 */
const WORKLOAD_LIMIT = 20;
const WORKLOAD_DAYS = 30;

/** A lot is reported as blocked once its planned start is this close: one starting in two years is not held up today. */
export const GATE_HORIZON_DAYS = 90;

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/** The Khối level of the app (spec 15): every project on one line, and the libraries all projects share. */
@Controller('khoi')
@UseGuards(AccessTokenGuard)
export class KhoiController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(MilestonesService) private readonly ms: MilestonesService) {}

  /**
   * SCR-CM-22 «Bảng điều hành», for the Khối: per project the contract value of investor-level contracts (settled
   * value, else value plus appendices; the group register's A–B lines at their signed value), what was approved for
   * payment, and progress by milestones at `asOf`. Contracts handed down (B–B1, B1–B2) are shown apart and never added.
   */
  @Get('board')
  async board(@Query('asOf') asOf: string | undefined, @Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const on = asOf ?? vnDay(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new BadRequestException('Ngày số liệu không hợp lệ.');
    const money = can(req.auth, 'pm.contracts.view', 'fin.view');
    // The catalogue flag only says whether a project is open for new work; a project that holds contracts is still the Khối's money.
    const registered = (await this.prisma.groupContract.findMany({ distinct: ['projectCode'], select: { projectCode: true } })).map((g) => g.projectCode);
    const projects = await this.prisma.project.findMany({ where: { OR: [{ active: true }, { contracts: { some: {} } }, { code: { in: registered } }], ...(project ? { code: { in: project.split(',') } } : {}) }, select: { code: true, name: true, displayName: true, shortName: true, investorName: true, investor: { select: { name: true } } }, orderBy: { code: 'asc' } });
    const codes = projects.map((p) => p.code);
    const [contracts, group, red] = await Promise.all([
      this.prisma.contract.findMany({ where: { projectCode: { in: codes }, status: { not: 'DRAFT' } }, select: { id: true, projectCode: true, value: true, appendixValue: true, settledValue: true } }),
      this.prisma.groupContract.findMany({ where: { projectCode: { in: codes }, status: { not: 'DRAFT' } }, select: { projectCode: true, tier: true, partyA: true, value: true } }),
      this.prisma.alert.groupBy({ by: ['projectCode'], where: { projectCode: { in: codes }, level: 'RED', status: { in: ['NEW', 'ACKNOWLEDGED', 'WORKING'] } }, _count: true }),
    ]);
    const figures = money ? await figuresOf(this.prisma, contracts) : new Map();
    const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
    const rows = await Promise.all(projects.map(async (p) => {
      const g = group.filter((x) => x.projectCode === p.code);
      const { own: investor, named } = investorLevel(g, [p.investorName, p.investor?.name]);
      // A register that names the investor as party A is the project's whole contract book: the project contracts entered for
      // payment are the same ones, so they only count for what was approved on them.
      const booked = contracts.filter((c) => c.projectCode === p.code);
      const mine = named && !booked.some((c) => figures.get(c.id)?.approvedSpend) ? [] : booked;
      const handed = g.filter((x) => (x.tier === 'B_B1' || x.tier === 'B1_B2') && !investor.includes(x));
      const value = (named ? 0n : mine.reduce((s, c) => s + figures.get(c.id)!.effective, 0n)) + investor.reduce((s, x) => s + big(x.value), 0n);
      const paid = mine.reduce((s, c) => s + (figures.get(c.id)!.approvedSpend ?? 0n), 0n);
      const base = mine.reduce((s, c) => s + figures.get(c.id)!.effective, 0n);
      const registerOnly = investor.length;
      const states = (await this.ms.states(p.code, on)).filter((m) => m.applicable);
      const concept = states.some((m) => m.plannedOn);
      const phases = LEGAL_PHASES.filter((ph) => { const P = states.filter((m) => m.phase === ph.code); return P.some((m) => m.status !== 'NOT_STARTED') && P.some((m) => m.status !== 'DONE'); });
      return {
        code: p.code, name: projectName(p), shortCode: p.shortName || p.code,
        phases: phases.map((ph) => ({ code: ph.code, name: ph.name })),
        contracts: (named ? 0 : mine.length) + registerOnly, registerOnly,
        missingValue: investor.filter((x) => x.value === null).length,
        value: money && (mine.length || registerOnly) ? value.toString() : null,
        handedDown: money && handed.length ? handed.reduce((s, x) => s + big(x.value), 0n).toString() : null,
        paid: money && mine.length ? paid.toString() : null,
        paidBase: base.toString(),
        paidPct: money && mine.length && base > 0n ? Number((paid * 10_000n) / base) / 100 : null,
        milestones: states.length,
        plannedDue: concept ? states.filter((m) => m.plannedOn && m.plannedOn <= on).length : null,
        completed: states.filter((m) => m.status === 'DONE' && (!m.actualOn || m.actualOn <= on)).length,
        red: red.find((r) => r.projectCode === p.code)?._count ?? 0,
      };
    }));
    const sum = (k: 'value' | 'paid') => rows.some((r) => r[k] !== null) ? rows.reduce((s, r) => s + BigInt(r[k] ?? '0'), 0n) : null;
    const value = sum('value'), paid = sum('paid');
    const base = rows.filter((r) => r.paid !== null).reduce((s, r) => s + BigInt(r.paidBase), 0n);
    return {
      asOf: on, money,
      rows: rows.map(({ paidBase: _, ...r }) => r),
      total: { projects: rows.length, value: value?.toString() ?? null, paid: paid?.toString() ?? null, paidPct: paid !== null && base > 0n ? Number((paid * 10_000n) / base) / 100 : null, red: rows.reduce((n, r) => n + r.red, 0), registerOnly: rows.reduce((n, r) => n + r.registerOnly, 0), missingValue: rows.reduce((n, r) => n + r.missingValue, 0) },
    };
  }

  @Get('overview')
  async overview(@Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const horizon = addDays(today, GATE_HORIZON_DAYS);
    const [projects, templates] = await Promise.all([
      this.prisma.project.findMany({ where: { active: true }, orderBy: { code: 'asc' } }),
      this.prisma.projectTemplate.findMany({ select: { code: true, name: true, active: true } }),
    ]);
    const templateName = new Map(templates.map((t) => [t.code, t.name]));
    const seeSeats = can(req.auth, 'system.positions', 'system.positions.view');
    const rows = await Promise.all(projects.map(async (p) => {
      const [tables, gate, leaves] = await Promise.all([
        masterTables(this.prisma, p, seeSeats),
        readiness(this.prisma, p.code),
        this.prisma.scheduleTask.findMany({
          where: { projectCode: p.code, children: { none: {} }, actualFinish: null, progress: { lt: 100 } },
          select: { code: true, name: true, milestone: true, lotCode: true, endsOn: true },
          orderBy: { endsOn: 'asc' },
        }),
      ]);
      const blocked = gate.lots
        .filter((l) => !l.order && !l.ready && l.startOn && l.startOn <= horizon)
        .map((l) => ({ lot: l.code, startOn: l.startOn, missing: l.checks.filter((c) => !c.ok).map((c) => c.label) }));
      const milestones = leaves.filter((t) => t.milestone && t.endsOn).map((t) => ({
        code: t.code, name: t.name, on: day(t.endsOn)!,
        state: blocked.some((b) => b.lot === t.lotCode && t.name.startsWith('Khởi công')) ? 'blocked' as const : day(t.endsOn)! < today ? 'late' as const : 'planned' as const,
      }));
      const gaps = tables.filter((t) => t.state === 'warn' || t.state === 'bad');
      return {
        code: p.code, name: projectName(p), fullName: p.name, stage: p.stage, t1On: day(p.t1On), months: p.months,
        template: p.templateCode ? templateName.get(p.templateCode) ?? null : null,
        next: milestones[0] ?? null,
        upcoming: milestones.slice(0, 3),
        blocked,
        overdue: leaves.filter((t) => !t.milestone && t.endsOn && day(t.endsOn)! < today).length,
        gaps: gaps.map((t) => `${t.code} ${t.name}`),
      };
    }));
    return { today, templates: { active: templates.filter((t) => t.active).length, total: templates.length }, projects: rows };
  }

  /** DH-05: open lines per seat and project, against how many people hold the seat today. */
  @Get('workload')
  async workload() {
    const today = vnDay(new Date());
    const until = addDays(today, WORKLOAD_DAYS);
    const [projects, positions, holders, tasks] = await Promise.all([
      this.activeProjects(),
      this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } }),
      this.currentHolders(today),
      this.prisma.scheduleTask.findMany({
        where: { project: { active: true }, ownerPosition: { not: null }, milestone: false, children: { none: {} }, actualFinish: null, progress: { lt: 100 } },
        select: { projectCode: true, ownerPosition: true, endsOn: true },
      }),
    ]);
    const rows = positions.map((p) => {
      const mine = tasks.filter((t) => t.ownerPosition === p.code);
      const people = holders.filter((h) => h.positionCode === p.code);
      const soon = mine.filter((t) => t.endsOn && day(t.endsOn)! <= until).length;
      const perPerson = people.length ? Math.ceil(soon / people.length) : soon;
      const rating = !mine.length ? 'none' : !people.length ? 'vacant' : perPerson > WORKLOAD_LIMIT ? 'over' : perPerson >= WORKLOAD_LIMIT * 0.8 ? 'near' : 'ok';
      return {
        code: p.code, title: p.title, people: [...new Set(people.map((h) => h.user.fullName))],
        byProject: Object.fromEntries(projects.map((pr) => [pr.code, mine.filter((t) => t.projectCode === pr.code).length])),
        open: mine.length, soon, overdue: mine.filter((t) => t.endsOn && day(t.endsOn)! < today).length, perPerson, rating,
      };
    }).filter((r) => r.open || r.people.length);
    return { today, days: WORKLOAD_DAYS, limit: WORKLOAD_LIMIT, projects: projects.map((p) => ({ code: p.code, name: projectName(p) })), rows };
  }

  /** Mock-up «Phân công theo dự án»: which seats cover which project or lots, from the holdings of DA-05. */
  @Get('assignments')
  async assignments() {
    const today = vnDay(new Date());
    const [projects, positions, holders, owned] = await Promise.all([
      this.activeProjects(),
      this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } }),
      this.currentHolders(today),
      this.prisma.scheduleTask.groupBy({ by: ['ownerPosition', 'projectCode'], where: { ownerPosition: { not: null }, project: { active: true } }, _count: true }),
    ]);
    const hasWork = (seat: string, project: string) => owned.some((o) => o.ownerPosition === seat && o.projectCode === project);
    const rows = positions.map((p) => {
      const mine = holders.filter((h) => h.positionCode === p.code);
      const cells = Object.fromEntries(projects.map((pr) => {
        const cover = mine.filter((h) => !h.projectCode || h.projectCode === pr.code);
        const whole = cover.filter((h) => !h.lotCode);
        const lots = [...new Set(cover.filter((h) => h.lotCode).map((h) => h.lotCode!))].sort();
        const state = whole.length ? 'all' : lots.length ? 'lots' : hasWork(p.code, pr.code) ? 'missing' : 'none';
        return [pr.code, { state, lots, people: [...new Set(cover.map((h) => h.user.fullName))] }];
      }));
      return { code: p.code, title: p.title, people: [...new Set(mine.map((h) => h.user.fullName))], cells };
    }).filter((r) => r.people.length || Object.values(r.cells).some((c) => c.state !== 'none'));
    // People outside the Khối see only the lots they work on: hired supervisors by lot, contractors by contract.
    const codes = projects.map((p) => p.code);
    const [lots, contracts] = await Promise.all([
      this.prisma.lot.findMany({ where: { projectCode: { in: codes }, supervisor: { not: null } }, select: { projectCode: true, code: true, supervisor: true } }),
      this.prisma.contract.findMany({ where: { projectCode: { in: codes }, kind: 'CONSTRUCTION', status: 'ACTIVE', lotCode: { not: null } }, select: { projectCode: true, lotCode: true, contractor: true } }),
    ]);
    const outside = (code: string, title: string, list: { projectCode: string; lot: string; who: string }[]) => ({
      code, title, external: true, people: [],
      cells: Object.fromEntries(projects.map((pr) => {
        const mine = list.filter((x) => x.projectCode === pr.code);
        return [pr.code, { state: mine.length ? 'lots' : 'none', lots: [...new Set(mine.map((x) => x.lot))].sort(), people: [...new Set(mine.map((x) => x.who))] }];
      })),
    });
    // «Phân công» of their QLDA app: one row per person, seat and project, with its validity, past and future included.
    const all = await this.prisma.positionHolder.findMany({
      where: { position: { active: true } }, orderBy: [{ startsOn: 'desc' }],
      select: { id: true, positionCode: true, projectCode: true, lotCode: true, startsOn: true, endsOn: true, position: { select: { title: true } }, user: { select: { username: true, fullName: true } } },
    });
    const name = new Map(projects.map((p) => [p.code, projectName(p)]));
    const holdings = all.map((h) => ({
      id: h.id, username: h.user.username, fullName: h.user.fullName, seat: h.positionCode, seatTitle: h.position.title,
      project: h.projectCode, projectName: h.projectCode ? name.get(h.projectCode) ?? h.projectCode : null, lot: h.lotCode,
      startsOn: vnDay(h.startsOn), endsOn: h.endsOn ? vnDay(h.endsOn) : null,
      state: vnDay(h.startsOn) > today ? 'future' : h.endsOn && vnDay(h.endsOn) < today ? 'ended' : 'active',
    }));
    return {
      projects: projects.map((p) => ({ code: p.code, name: projectName(p) })),
      holdings,
      rows: [
        ...rows,
        outside('Thuê ngoài', 'Giám sát viên thuê ngoài', lots.map((l) => ({ projectCode: l.projectCode, lot: l.code, who: l.supervisor! }))),
        outside('Nhà thầu', 'Nhà thầu thi công', contracts.map((c) => ({ projectCode: c.projectCode, lot: c.lotCode!, who: c.contractor }))),
      ],
    };
  }

  private activeProjects() {
    return this.prisma.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true, shortName: true }, orderBy: { code: 'asc' } });
  }

  private currentHolders(today: string) {
    const on = new Date(today);
    return this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: on }, OR: [{ endsOn: null }, { endsOn: { gte: on } }], user: { status: 'ACTIVE' } },
      select: { positionCode: true, projectCode: true, lotCode: true, user: { select: { fullName: true } } },
    });
  }

  /** Spec 15.2: what every project inherits; each row opens the screen where that library is kept. */
  @Get('library')
  async library(@Req() req: AuthedRequest) {
    const overrides = await this.prisma.libraryOverride.findMany({ where: { status: 'APPROVED' }, select: { projectCode: true } });
    const [templates, used, items, groups, machines, procedures, holidays, entities, rules, projects] = await Promise.all([
      this.prisma.projectTemplate.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.project.findMany({ where: { active: true, templateCode: { not: null } }, select: { code: true, templateCode: true } }),
      this.prisma.standardItem.count({ where: { active: true } }),
      this.prisma.costGroup.count({ where: { active: true } }),
      this.prisma.siteMachine.count({ where: { active: true } }),
      this.prisma.legalProcedure.count({ where: { active: true } }),
      this.prisma.holiday.count(),
      this.prisma.legalEntity.count(),
      this.prisma.approvalRule.count(),
      this.prisma.project.findMany({ where: { active: true }, select: { code: true }, orderBy: { code: 'asc' } }),
    ]);
    const all = projects.map((p) => p.code);
    return [
      { key: 'templates', name: 'Khuôn dự án', content: `${templates.length} khuôn: ${templates.map((t) => t.name).join('; ')}`, projects: used.map((p) => p.code), href: '/khuon-du-an' },
      { key: 'items', name: 'Hạng mục chuẩn', content: `${items} hạng mục, phần HM của mã chi phí`, projects: all, href: '/hang-muc' },
      { key: 'cost-groups', name: 'Nhóm chi phí', content: `${groups} nhóm chi phí`, projects: all, href: '/nhom-chi-phi' },
      { key: 'machines', name: 'Máy thi công', content: `${machines} loại máy, thiết bị nhật ký công trường chọn từ đây`, projects: all, href: '/may-thi-cong' },
      { key: 'procedures', name: 'Thủ tục pháp lý', content: `${procedures} thủ tục kèm cơ quan và thời hạn luật định${overrides.length ? ` · ${overrides.length} ghi đè theo dự án (${[...new Set(overrides.map((o) => o.projectCode))].join(', ')})` : ''}`, projects: all, href: '/thu-tuc-phap-ly' },
      { key: 'holidays', name: 'Ngày nghỉ lễ', content: holidays ? `${holidays} ngày nghỉ, kế hoạch mọi dự án tính theo` : 'Chưa khai báo ngày nghỉ, kế hoạch mọi dự án đang tính cả ngày lễ là ngày làm', projects: all, href: '/ngay-nghi', warn: !holidays },
      { key: 'rules', name: 'Hạn mức và ma trận phê duyệt', content: `${rules} luồng duyệt`, projects: all, href: '/ma-tran-duyet' },
      { key: 'entities', name: 'Pháp nhân, đối tác', content: `${entities} pháp nhân`, projects: all, href: can(req.auth, 'system.entities', 'system.entities.view') ? '/phap-nhan' : null },
    ];
  }
}
