import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { BondKind } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { TKBVTC } from './template';
import { GATE_BLOCKS, PHASE_A_CODE } from './concept';
import { monthStart } from './plan';
import { PapersService } from './papers.service';
import { ProgressService } from './progress.service';
import { day } from './schedule.service';

export type GateKey = 'legal' | 'site' | 'contract' | 'bonds' | 'drawings' | 'supervisor';
export interface GateCheck { key: GateKey; label: string; ok: boolean; detail: string; owner: string; href: string | null }

interface Line { code: string | null; name: string; done: string | null; ownerPosition: string | null }
export interface GateInput {
  /** Bonds must still be valid on this day: the order date, or the planned start while it is ahead. */
  on: string;
  /** The gate blocks of phase A (spec 14.2); a block with no step means the map is not loaded yet. */
  legalBlocks: { code: string; total: number; open: number }[];
  /** LEGAL lines of the lot itself that the plan wants done by its start. */
  legal: Line[];
  drawings: Line[];
  contract: { id?: string; number: string; contractor: string; bonds: { kind: BondKind; expiresOn: string }[] } | null;
  siteHandedOn: string | null;
  siteHandoverRef: string | null;
  supervisor: string | null;
  supervisorCert: string | null;
}

const dmy = (d: string) => d.split('-').reverse().join('/');
const names = (lines: Line[]) => lines.slice(0, 3).map((l) => l.code ?? l.name).join(', ') + (lines.length > 3 ? '…' : '');
/** Spec 8.2 asks for both the performance guarantee and the works insurance, not just «some bond». */
const NEEDED: [BondKind, string][] = [['PERFORMANCE', 'bảo lãnh thực hiện hợp đồng'], ['INSURANCE', 'bảo hiểm công trình']];

/** Gate C-01 (spec 8.2): the six conditions for a lot's start order, each with who fixes it and where. */
export function startGate(g: GateInput): GateCheck[] {
  const legalOpen = g.legal.filter((l) => !l.done);
  const unloaded = g.legalBlocks.filter((b) => !b.total);
  const blocksOpen = g.legalBlocks.filter((b) => b.open);
  const bonds = g.contract?.bonds ?? [];
  const missing = NEEDED.filter(([k]) => !bonds.some((b) => b.kind === k)).map(([, label]) => label);
  const expired = bonds.filter((b) => b.expiresOn < g.on);
  const drawing = g.drawings[0];
  return [
    {
      key: 'legal', label: 'Thủ tục pháp lý của công trình đạt', owner: 'HOME-PMO-02', href: '/ban-do',
      ok: !unloaded.length && !blocksOpen.length && !legalOpen.length,
      detail: unloaded.length ? `Chưa nạp bước của khối ${unloaded.map((b) => b.code).join(', ')} (bản đồ pháp lý giai đoạn A)`
        : blocksOpen.length || legalOpen.length ? `Còn mở: ${[...blocksOpen.map((b) => `${b.code} (${b.open}/${b.total} bước)`), ...(legalOpen.length ? [names(legalOpen)] : [])].join(', ')}`
        : `Khối ${g.legalBlocks.map((b) => b.code).join(', ')} đã hoàn thành`,
    },
    {
      key: 'site', label: 'Mặt bằng đã bàn giao', owner: 'HOME-PMO-05', href: null,
      ok: !!g.siteHandedOn && !!g.siteHandoverRef,
      detail: g.siteHandedOn && g.siteHandoverRef ? `Biên bản ${g.siteHandoverRef} ngày ${dmy(g.siteHandedOn)}` : 'Chưa ghi số và ngày biên bản bàn giao mặt bằng',
    },
    {
      key: 'contract', label: 'Hợp đồng thi công có hiệu lực', owner: 'HOME-PMO-04', href: g.contract?.id ? `/so-hop-dong?contract=${g.contract.id}` : '/so-hop-dong',
      ok: !!g.contract,
      detail: g.contract ? `${g.contract.number} – ${g.contract.contractor}` : 'Chưa có hợp đồng thi công ở trạng thái Hiệu lực',
    },
    {
      key: 'bonds', label: 'Bảo lãnh và bảo hiểm còn hạn', owner: 'HOME-PMO-04', href: g.contract?.id ? `/so-hop-dong?contract=${g.contract.id}` : '/so-hop-dong',
      ok: !!g.contract && !missing.length && !expired.length,
      detail: !g.contract ? 'Chờ hợp đồng có hiệu lực'
        : missing.length ? `Thiếu ${missing.join(' và ')}`
        : expired.length ? `${expired.length} khoản hết hạn trước ngày ${dmy(g.on)}`
        : `Còn hạn tới ${dmy(bonds.map((b) => b.expiresOn).sort()[0]!)}`,
    },
    {
      key: 'drawings', label: 'Bản vẽ thi công đã phát hành', owner: drawing?.ownerPosition ?? 'HOME-PMO-03', href: '/nhiem-vu',
      ok: !!drawing?.done,
      detail: !drawing ? 'Kế hoạch gói chưa có việc phát hành bản vẽ thi công' : drawing.done ? `${drawing.code ?? drawing.name} xong ngày ${dmy(drawing.done)}` : `${drawing.code ?? drawing.name} chưa xong`,
    },
    {
      key: 'supervisor', label: 'Có giám sát đủ chứng chỉ được phân công', owner: 'HOME-PMO-05', href: null,
      ok: !!g.supervisor && !!g.supervisorCert,
      detail: g.supervisor && g.supervisorCert ? `${g.supervisor} – chứng chỉ ${g.supervisorCert}` : 'Chưa phân công giám sát kèm số chứng chỉ',
    },
  ];
}

class ReadinessDto {
  @IsOptional() @IsDateString({ strict: true }) siteHandedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) siteHandoverRef?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) supervisor?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) supervisorCert?: string;
}

class OrderDto {
  @IsDateString({ strict: true }) on!: string;
  @Transform(trim) @IsString() @Length(1, 100) ref!: string;
  /** Required, and only accepted, when the gate is not met. */
  @IsOptional() @Transform(trim) @IsString() @Length(10, 1000) override?: string;
}

const blank = (v: string | undefined) => (v === undefined ? undefined : v || null);

const OVERRIDE_RULE = 'START_OVERRIDE';
/** Spec 8.1: an exception to gate C-01 is approved by Giám đốc Khối. */
const OVERRIDE_APPROVER = 'HOME-BOD-01';
interface Order { project: string; lot: string; on: string; ref: string; override: string | null }

/** C-01 / PL-03: what each lot still lacks before its start order, and the order itself. */
@Controller('schedule/:project/start')
@UseGuards(AccessTokenGuard)
export class StartController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ProgressService) private readonly progress: ProgressService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(PapersService) private readonly papers: PapersService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(OVERRIDE_RULE, (r) => this.issue(r.payload as unknown as Order, r.createdById));
  }

  @Get()
  list(@Param('project') code: string) {
    return this.lots(code);
  }

  @Patch(':lot')
  @Need('pm.start')
  async prepare(@Param('project') code: string, @Param('lot') lot: string, @Body(body(ReadinessDto)) dto: ReadinessDto) {
    const cur = await this.lot(code, lot);
    if (cur.startOrderedOn) throw new ConflictException('Gói đã có lệnh khởi công; hồ sơ điều kiện giữ nguyên như lúc phát lệnh.');
    await this.prisma.lot.update({
      where: { projectCode_code: { projectCode: code, code: lot } },
      data: { siteHandedOn: dto.siteHandedOn === undefined ? undefined : dto.siteHandedOn ? new Date(dto.siteHandedOn) : null, siteHandoverRef: blank(dto.siteHandoverRef), supervisor: blank(dto.supervisor), supervisorCert: blank(dto.supervisorCert) },
    });
    return this.one(code, lot);
  }

  /**
   * The order marks the lot's «Khởi công» milestone reached, so the overview and the plan move with it.
   * With the gate not met it becomes a request to Giám đốc Khối (spec 8.1), unless she is the one asking.
   */
  @Post(':lot/order')
  @HttpCode(200)
  @Need('pm.start.order')
  async order(@Param('project') code: string, @Param('lot') lot: string, @Body(body(OrderDto)) dto: OrderDto, @Req() req: AuthedRequest) {
    const cur = await this.lot(code, lot);
    if (cur.startOrderedOn) throw new ConflictException('Gói này đã có lệnh khởi công.');
    if (dto.on > vnDay(new Date())) throw new ConflictException('Ngày phát lệnh chưa tới.');
    const before = await this.one(code, lot, dto.on);
    if (!before.ready && !dto.override) throw new ConflictException(`Chưa đủ điều kiện khởi công: ${before.checks.filter((c) => !c.ok).map((c) => c.label.toLowerCase()).join('; ')}.`);
    if (before.ready && dto.override) throw new ConflictException('Gói đã đủ điều kiện, không cần lý do vượt cổng.');
    if (before.pending) throw new ConflictException('Gói đã có đề nghị phát lệnh đang chờ Giám đốc Khối duyệt.');
    const order: Order = { project: code, lot, on: dto.on, ref: dto.ref, override: dto.override ?? null };
    if (!dto.override || req.auth.admin || req.auth.positions.includes(OVERRIDE_APPROVER)) {
      await this.issue(order, req.auth.sub);
      return this.one(code, lot);
    }
    await this.approvals.submit({
      ruleCode: OVERRIDE_RULE, docRef: `${code}/${lot}`, title: `Phát lệnh khởi công ${lot} khi chưa đủ điều kiện`, link: `/khoi-cong?project=${code}`,
      amount: 0, projectCode: code, createdById: req.auth.sub, payload: { ...order },
    });
    return this.one(code, lot);
  }

  private async issue(o: Order, userId: string) {
    if ((await this.lot(o.project, o.lot)).startOrderedOn) throw new ConflictException(`Gói ${o.lot} đã có lệnh khởi công.`);
    // The milestone goes first: it is the step that can refuse (a week already sent for approval).
    const m = await this.prisma.scheduleTask.findFirst({ where: { projectCode: o.project, lotCode: o.lot, milestone: true, name: { startsWith: 'Khởi công' }, children: { none: {} } }, select: { id: true } });
    if (m) await this.progress.record(m.id, { week: o.on, percent: 100, actualFinish: o.on, note: `Lệnh khởi công ${o.ref}` }, userId, `Lệnh khởi công ${o.ref}`);
    await this.prisma.lot.update({
      where: { projectCode_code: { projectCode: o.project, code: o.lot } },
      data: { startOrderedOn: new Date(o.on), startOrderRef: o.ref, startOrderedById: userId, startOverride: o.override },
    });
    await this.papers.sync(o.project, userId);
    await this.notifications.notify([...(await this.notifications.holdersWith('pm.site')), ...(await this.notifications.holdersOf('HOME-PMO-04'))].filter((u) => u !== userId), { title: `Đã phát lệnh khởi công ${o.lot} (${o.ref})`, body: `Dự án ${o.project}, ngày ${o.on.split('-').reverse().join('/')}`, link: `/van-ban-phap-ly?tab=khoi-cong&project=${o.project}` });
  }

  private async lot(project: string, code: string) {
    const l = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code } } });
    if (!l) throw new NotFoundException('Không tìm thấy gói.');
    return l;
  }

  private async one(project: string, code: string, on?: string) {
    return (await this.lots(project, code, on)).lots[0]!;
  }

  private lots(code: string, only?: string, on?: string) {
    return readiness(this.prisma, code, only, on);
  }
}

/** Gate C-01 per lot. `on`: check the bonds on the day typed into the order instead of the planned start. */
export async function readiness(prisma: PrismaService, code: string, only?: string, on?: string) {
  const project = await prisma.project.findUnique({ where: { code }, select: { t1On: true } });
  if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  const today = vnDay(new Date());
  const t1 = day(project.t1On);
  const gate = await gateBlocks(prisma, code);
  const [lots, tasks, contracts, seats] = await Promise.all([
    prisma.lot.findMany({ where: { projectCode: code, ...(only && { code: only }) }, orderBy: { sortOrder: 'asc' } }),
    prisma.scheduleTask.findMany({
      where: { projectCode: code, children: { none: {} }, OR: [{ track: 'LEGAL', lotCode: { not: null } }, { milestone: true, name: { startsWith: 'Khởi công' } }, { name: { contains: 'phát hành bản vẽ thi công', mode: 'insensitive' } }, { name: TKBVTC, lotCode: null }] },
      select: { code: true, name: true, track: true, lotCode: true, milestone: true, ownerPosition: true, endsOn: true, actualFinish: true },
    }),
    prisma.contract.findMany({ where: { projectCode: code, kind: 'CONSTRUCTION', status: 'ACTIVE' }, include: { bonds: true } }),
    prisma.position.findMany({ select: { code: true, title: true } }),
  ]);
  const pending = await prisma.approvalRequest.findMany({ where: { ruleCode: OVERRIDE_RULE, status: 'PENDING', docRef: { startsWith: `${code}/` } }, select: { id: true, docRef: true, payload: true, createdAt: true } });
  const who = new Map((await prisma.user.findMany({ where: { id: { in: lots.flatMap((l) => (l.startOrderedById ? [l.startOrderedById] : [])) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const title = new Map(seats.map((s) => [s.code, s.title]));
  const line = (t: (typeof tasks)[number]): Line => ({ code: t.code, name: t.name, done: day(t.actualFinish), ownerPosition: t.ownerPosition });
  return {
    today,
    lots: lots.map((l) => {
      const startOn = t1 ? monthStart(t1, l.startMonth) : null;
      const contract = contracts.find((c) => c.lotCode === l.code);
      const milestone = tasks.find((t) => t.milestone && t.lotCode === l.code);
      const checks = startGate({
        on: on ?? day(l.startOrderedOn) ?? (startOn && startOn > today ? startOn : today),
        legalBlocks: gate,
        // Only what the plan wants finished by the lot's start; later procedures (sales, handover) do not block it.
        legal: tasks.filter((t) => t.track === 'LEGAL' && t.lotCode === l.code && !!startOn && !!t.endsOn && day(t.endsOn)! <= startOn).map(line),
        // A plan from the template has one shop-drawing line for the whole project instead of one per lot.
        drawings: (tasks.some((t) => !t.milestone && t.track !== 'LEGAL' && t.lotCode === l.code)
          ? tasks.filter((t) => !t.milestone && t.track !== 'LEGAL' && t.lotCode === l.code)
          : tasks.filter((t) => t.name === TKBVTC && !t.lotCode)).map(line),
        contract: contract ? { id: contract.id, number: contract.number ?? "", contractor: contract.contractor, bonds: contract.bonds.map((b) => ({ kind: b.kind, expiresOn: day(b.expiresOn)! })) } : null,
        siteHandedOn: day(l.siteHandedOn), siteHandoverRef: l.siteHandoverRef, supervisor: l.supervisor, supervisorCert: l.supervisorCert,
      });
      return {
        code: l.code, name: l.name, startMonth: l.startMonth, startOn,
        milestone: milestone ? { code: milestone.code, name: milestone.name } : null,
        siteHandedOn: day(l.siteHandedOn), siteHandoverRef: l.siteHandoverRef, supervisor: l.supervisor, supervisorCert: l.supervisorCert,
        pending: (() => {
          const p = pending.find((x) => x.docRef === `${code}/${l.code}`);
          return p ? { id: p.id, ...(p.payload as unknown as Pick<Order, 'on' | 'ref' | 'override'>), at: p.createdAt } : null;
        })(),
        order: l.startOrderedOn ? { on: day(l.startOrderedOn), ref: l.startOrderRef, by: who.get(l.startOrderedById ?? '') ?? null, override: l.startOverride } : null,
        checks: checks.map((c) => ({ ...c, ownerTitle: title.get(c.owner) ?? c.owner })),
        ready: checks.every((c) => c.ok),
      };
    }),
  };
}

async function gateBlocks(prisma: PrismaService, project: string) {
  const blocks = await prisma.scheduleTask.findMany({
    where: { projectCode: project, code: { in: GATE_BLOCKS }, parent: { code: PHASE_A_CODE, parentId: null } },
    select: { code: true, children: { select: { actualFinish: true, progress: true } } },
  });
  return GATE_BLOCKS.map((code) => {
    const steps = blocks.find((b) => b.code === code)?.children ?? [];
    return { code, total: steps.length, open: steps.filter((s) => !s.actualFinish && s.progress !== 100).length };
  });
}
