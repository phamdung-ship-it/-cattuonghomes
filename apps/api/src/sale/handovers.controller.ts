import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, Matches, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma, SaleUnitStatus } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { isBan } from './ban';
import { big, holdersOf, nextCode, vnToday } from './common';
import { vnDate } from './deal';
import { CARE_RULES, rulesOf } from './lease';
import { settingOf } from './products.controller';
import { BAN_TICKET_SEAT, TICKET_SEAT } from './tickets.controller';
import { namesOf } from './leads';
import { NotificationsService } from '../notifications/notifications.service';
import { contractIn, khoiScope, asSource } from './khoi-scope';

/** The pink-book (sổ hồng) file of each buyer, in order. */
export const TITLE_STEPS = ['SUBMITTED', 'TAX', 'ISSUED', 'DELIVERED'] as const;
type TitleStep = (typeof TITLE_STEPS)[number];
const LIVE = ['SIGNED', 'LIQUIDATING'] as const;

/** B2–B5 of the Khối's «Theo dõi bàn giao», ticked by CSKH in this order. */
export const HANDOVER_TICKS = ['PRINTED', 'NOTIFIED', 'ZALO', 'DEBT', 'ELIGIBLE'] as const;
class StepDto {
  @IsIn(TITLE_STEPS) step!: TitleStep;
  @IsDateString({ strict: true }) on!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}
class HandoverDto {
  @IsOptional() @IsDateString({ strict: true }) plannedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) handedOn?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number | null;
  @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => StepDto) titleSteps!: StepDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) recordNo?: string;
  @IsOptional() @IsInt() @Min(0) @Max(50) keys?: number | null;
  @IsOptional() @IsArray() @IsIn(HANDOVER_TICKS, { each: true }) ticks?: string[];
  @IsOptional() @IsUUID() handedById?: string | null;
  @IsOptional() @IsUUID() operatorId?: string | null;
  @IsOptional() @IsNumber() @Min(0) electricity?: number | null;
  @IsOptional() @IsNumber() @Min(0) water?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) postponeReason?: string;
  @IsOptional() @IsIn(['UNCHECKED', 'OK', 'FIX']) condState?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) docs?: string[];
  @IsOptional() @IsBoolean() confirmed?: boolean;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsBoolean() guided?: boolean;
  @IsOptional() @IsBoolean() cardGiven?: boolean;
  @IsOptional() @IsIn(['', 'HANDING', 'POSTPONED', 'NOT_RECEIVED']) holdState?: string;
}

/** Their «Hồ sơ bàn giao» checklist; the first and last are required before the unit counts as handed over. */
export const HANDOVER_DOCS = ['Biên bản bàn giao (bắt buộc)', 'Tài liệu hướng dẫn sử dụng', 'Chìa khóa', 'Thẻ từ / thẻ cư dân', 'Khách ký xác nhận hoàn tất (bắt buộc)'];

/** BM-09 rows checked with the buyer. */
export const HANDOVER_ITEMS = ['Cửa chính, khóa, chìa khóa', 'Tường, trần, sàn', 'Cửa sổ, ban công', 'Hệ thống điện, ổ cắm, đèn', 'Cấp thoát nước, thiết bị vệ sinh', 'Thiết bị kèm theo hợp đồng', 'Vệ sinh'];

class DebtDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class CheckItemDto {
  @Transform(trim) @IsString() @Length(1, 200) item!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) state?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) note?: string;
}
class ChecklistDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => CheckItemDto) items!: CheckItemDto[];
}
class NoticeDto {
  @IsDateString({ strict: true }) noticeOn!: string;
  @IsDateString({ strict: true }) plannedOn!: string;
}
class RescheduleDto {
  @IsDateString({ strict: true }) plannedOn!: string;
}
class DefectDto {
  @Transform(trim) @IsString() @Length(3, 500) text!: string;
  @IsDateString({ strict: true }) dueOn!: string;
}
class RecordDto {
  @IsDateString({ strict: true }) handedOn!: string;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => CheckItemDto) items!: CheckItemDto[];
  @IsNumber() @Min(0) electricity!: number;
  @IsNumber() @Min(0) water!: number;
  @IsInt() @Min(0) @Max(100) keys!: number;
  @Transform(trim) @IsString() @Length(2, 200) recipient!: string;
  @IsBoolean() proxy!: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => DefectDto) defects?: DefectDto[];
}

class MarkDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) contractIds!: string[];
  @IsIn(['PRINTED', 'NOTIFIED', 'READY', 'UNREADY']) step!: 'PRINTED' | 'NOTIFIED' | 'READY' | 'UNREADY';
}
class ScheduleDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) contractIds!: string[];
  @IsDateString({ strict: true }) from!: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) start?: string;
  @IsOptional() @IsInt() @Min(10) @Max(240) minutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) perDay?: number;
}

type Step = { step: TitleStep; on: string; note?: string };
type Defect = { text: string; dueOn: string; ticketId: string; code: string };
const lastStep = (steps: Step[]) => TITLE_STEPS.filter((s) => steps.some((x) => x.step === s)).at(-1) ?? null;

/** Their «handover_pay_pct» and «ho_recon_pct» (20/11 and 26/11/2026). */
export const HANDOVER_PAY_PCT = 70;
export const RECON_PCT = 95;
const isMaint = (title: string) => /bảo trì/i.test(title);

/** BR-KD-93 / AC-KD-25: a Khối contract may be handed over once 70 % of its schedule is paid, compared unrounded. */
export const payReached = (total: bigint, paid: bigint) => total > 0n && paid * 100n >= total * BigInt(HANDOVER_PAY_PCT);

/**
 * BR-KD-95 / AC-KD-26, step B5: the house money paid reaches 95 % of its value (rounded up to the đồng) and the
 * maintenance fee is paid in full. Maintenance is the schedule row named «bảo trì», as the Khối's schedules write it.
 */
export function recon(rows: { title: string; amount: unknown; paidAmount: unknown; waived: unknown }[]) {
  const sum = (xs: typeof rows, f: 'amount' | 'paid') => xs.reduce((t, r) => t + (f === 'amount' ? big(r.amount as never) : big(r.paidAmount as never) + big(r.waived as never)), 0n);
  const house = rows.filter((r) => !isMaint(r.title)), maint = rows.filter((r) => isMaint(r.title));
  const houseValue = sum(house, 'amount'), housePaid = sum(house, 'paid'), maintDue = sum(maint, 'amount'), maintPaid = sum(maint, 'paid');
  const needHouse = (houseValue * BigInt(RECON_PCT) + 99n) / 100n - housePaid, needMaint = maintDue - maintPaid;
  const need = (needHouse > 0n ? needHouse : 0n) + (needMaint > 0n ? needMaint : 0n);
  return { pct: RECON_PCT, houseValue: houseValue.toString(), housePaid: housePaid.toString(), maintDue: maintDue.toString(), maintPaid: maintPaid.toString(), need: need.toString(), ok: houseValue > 0n && need === 0n };
}
export const reconOf = async (db: PrismaService, contractId: string) => recon(await db.saleInstallment.findMany({ where: { contractId }, select: { title: true, amount: true, paidAmount: true, waived: true } }));

/** SL-08: the hand-over date of every signed unit and the buyer's pink-book file; both move the unit on the sales board. */
@Controller('sale/handovers')
export class SaleHandoversController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery) {
    const today = new Date(vnDay(new Date()));
    const steps = listParam(q.step, [...TITLE_STEPS, 'NONE'] as const);
    const text = q.q?.trim();
    // The stages of «Theo dõi bàn giao» in the Khối's app: not yet entitled (an installment due and unpaid), waiting for a
    // date, booked, handed over but missing the record number or the keys, handed over in full.
    // Ban: an installment due and unpaid holds the handover back. Khối: less than 70 % of the schedule paid (their rule, 20/11/2026).
    const dueUnpaid = new Set((await this.prisma.$queryRaw<{ id: string }[]>`SELECT DISTINCT contract_id AS id FROM sale_installment WHERE due_on <= ${today} AND amount > paid_amount`).map((r) => r.id));
    const banProjects = new Set((await this.prisma.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode));
    const paidSums = await this.prisma.saleInstallment.groupBy({ by: ['contractId'], _sum: { amount: true, paidAmount: true, waived: true } });
    const paidOf = new Map(paidSums.map((x) => [x.contractId, { total: big(x._sum.amount), paid: big(x._sum.paidAmount) + big(x._sum.waived) }]));
    const live = await this.prisma.saleContract.findMany({ where: { status: { in: [...LIVE] } }, select: { id: true, projectCode: true } });
    const owing = live.filter((k) => (banProjects.has(k.projectCode) ? dueUnpaid.has(k.id) : !payReached(paidOf.get(k.id)?.total ?? 0n, paidOf.get(k.id)?.paid ?? 0n))).map((k) => k.id);
    const undated: Prisma.SaleContractWhereInput = { OR: [{ handover: null }, { handover: { handedOn: null, plannedOn: null } }] };
    const STAGE: Record<string, Prisma.SaleContractWhereInput> = {
      TERMS: { AND: [undated, { id: { in: owing } }] },
      DATE: { AND: [undated, { id: { notIn: owing } }] },
      BOOKED: { handover: { plannedOn: { not: null }, handedOn: null } },
      MISSING: { handover: { handedOn: { not: null }, OR: [{ recordNo: '' }, { keys: null }] } },
      DONE: { handover: { handedOn: { not: null }, recordNo: { not: '' }, keys: { not: null } } },
    };
    // The Khối's screen (`source`): its projects, the app's contracts or the debt-workbook history.
    const scope = q.source ? contractIn(await khoiScope(this.prisma, q.project?.includes(',') ? undefined : q.project, asSource(q.source))) : {};
    const base: Prisma.SaleContractWhereInput = { AND: [{ status: { in: [...LIVE] } }, q.project ? { projectCode: { in: q.project.split(',') } } : {}, scope] };
    const stage = q.stage && STAGE[q.stage];
    const where: Prisma.SaleContractWhereInput = {
      AND: [
        { status: { in: [...LIVE] } },
        stage || {},
        text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { contractNo: { contains: text, mode: 'insensitive' } }, { unit: { code: { contains: text, mode: 'insensitive' } } }, { customer: { search: { contains: fold(text) } } }] } : {},
        q.project ? { projectCode: { in: q.project.split(',') } } : {},
        scope,
        q.late === 'true' ? { handover: { plannedOn: { lt: today }, handedOn: null } } : {},
        // The current step is the last one recorded: a row for DELIVERED holds all four.
        steps ? { OR: steps.map((s) => (s === 'NONE' ? { OR: [{ handover: null }, { handover: { titleSteps: { equals: [] } } }] } : this.atStep(s))) } : {},
      ],
    };
    const page = await paged(
      this.prisma.saleContract.findMany({ where, include: { handover: true, customer: { select: { name: true, phone: true } }, unit: { select: { code: true, status: true } } }, ...pageArgs(q, ['code', 'signedOn?', 'projectCode'], 'signedOn:desc', 'code') }),
      this.prisma.saleContract.count({ where }),
    );
    const names = await namesOf(this.prisma, page.items.flatMap((k) => [k.handover?.handedById, k.handover?.operatorId, k.handover?.ownerId]));
    const ban = new Set((await this.prisma.saleSetting.findMany({ where: { owner: 'BAN', projectCode: { in: [...new Set(page.items.map((k) => k.projectCode))] } }, select: { projectCode: true } })).map((x) => x.projectCode));
    const stages = Object.fromEntries(await Promise.all(Object.entries(STAGE).map(async ([k, w]) => [k, await this.prisma.saleContract.count({ where: { AND: [base, w] } })] as const)));
    // «Tiến độ từng tòa» and «Việc cần làm» of the Khối's screen, over the project picked (or all).
    const all = await this.prisma.saleContract.findMany({ where: base, select: { id: true, projectCode: true, unit: { select: { block: true } }, handover: { select: { plannedOn: true, handedOn: true, recordNo: true, keys: true } } } });
    const owes = new Set(owing);
    const stageOf = (k: (typeof all)[number]) => { const h = k.handover; return h?.handedOn ? (h.recordNo && h.keys !== null ? 'DONE' : 'MISSING') : h?.plannedOn ? 'BOOKED' : owes.has(k.id) ? 'TERMS' : 'DATE'; };
    const blockMap = new Map<string, { project: string; block: string; stages: Record<string, number> }>();
    for (const k of all) {
      const key = `${k.projectCode}|${k.unit.block}`;
      const b = blockMap.get(key) ?? { project: k.projectCode, block: k.unit.block, stages: { TERMS: 0, DATE: 0, BOOKED: 0, MISSING: 0, DONE: 0 } };
      b.stages[stageOf(k)] = (b.stages[stageOf(k)] ?? 0) + 1;
      blockMap.set(key, b);
    }
    const todo = {
      lateBooked: all.filter((k) => k.handover?.plannedOn && !k.handover.handedOn && k.handover.plannedOn < today).length,
      missing: all.filter((k) => stageOf(k) === 'MISSING').length,
      waitingDate: all.filter((k) => stageOf(k) === 'DATE').length,
    };
    return {
      ...page,
      stages, todo, blocks: [...blockMap.values()].sort((a, b) => a.project.localeCompare(b.project) || a.block.localeCompare(b.block)),
      items: page.items.map((k) => {
        const h = k.handover;
        const titleSteps = (h?.titleSteps ?? []) as Step[];
        return {
          contractId: k.id, code: k.contractNo ?? k.code, projectCode: k.projectCode, unit: k.unit.code, unitStatus: k.unit.status, customer: k.customer.name, phone: k.customer.phone, signedOn: day(k.signedOn),
          plannedOn: day(h?.plannedOn ?? null), handedOn: day(h?.handedOn ?? null), rating: h?.rating ?? null, note: h?.note ?? '', titleSteps, step: lastStep(titleSteps),
          late: !!h?.plannedOn && !h.handedOn && h.plannedOn < today, debtAt: h?.debtAt ?? null, noticeOn: day(h?.noticeOn ?? null), rescheduled: h?.rescheduled ?? false, recordNo: h?.recordNo ?? '', keys: h?.keys ?? null, ban: ban.has(k.projectCode),
          ticks: h?.ticks ?? [], handedById: h?.handedById ?? null, handedBy: h?.handedById ? names.get(h.handedById) ?? null : null, operatorId: h?.operatorId ?? null,
          paidPct: (() => { const x = paidOf.get(k.id); return x && x.total > 0n ? Number((x.paid * 10000n) / x.total) / 100 : 0; })(), eligible: !owes.has(k.id), readyAt: h?.readyAt ?? null, plannedTime: h?.plannedTime ?? '',
          operator: h?.operatorId ? names.get(h.operatorId) ?? null : null, electricity: h?.electricity == null ? null : Number(h.electricity), water: h?.water == null ? null : Number(h.water), postponeReason: h?.postponeReason ?? '',
          condState: h?.condState ?? 'UNCHECKED', docs: h?.docs ?? [], confirmed: h?.confirmed ?? false, ownerId: h?.ownerId ?? null, owner: h?.ownerId ? names.get(h.ownerId) ?? null : null, guided: h?.guided ?? false, cardGiven: h?.cardGiven ?? false, holdState: h?.holdState ?? '',
        };
      }),
    };
  }

  @Put(':contractId')
  @Need('sale.care')
  async save(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(HandoverDto)) dto: HandoverDto) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: contractId }, include: { unit: { select: { status: true } } } });
    if (!k || !(LIVE as readonly string[]).includes(k.status)) throw new NotFoundException('Không tìm thấy hợp đồng đã ký.');
    const steps = TITLE_STEPS.flatMap((s) => dto.titleSteps.filter((x) => x.step === s).slice(0, 1));
    if (steps.length !== dto.titleSteps.length) throw new BadRequestException('Mỗi bước làm sổ chỉ ghi một lần.');
    if (steps.some((x, i) => x.step !== TITLE_STEPS[i])) throw new BadRequestException('Ghi các bước làm sổ theo thứ tự: nộp hồ sơ, nộp thuế, cấp sổ, giao sổ.');
    if (steps.some((x, i) => i && x.on < steps[i - 1]!.on)) throw new BadRequestException('Ngày của bước sau không được trước bước trước.');
    if (dto.rating && !dto.handedOn) throw new BadRequestException('Chỉ chấm điểm hài lòng sau khi đã bàn giao.');
    const today = vnDay(new Date());
    if ((dto.handedOn && dto.handedOn > today) || steps.some((x) => x.on > today)) throw new BadRequestException('Ngày đã làm không được ở tương lai.');
    if (await isBan(this.prisma, k.projectCode)) {
      const h = await this.prisma.saleHandover.findUnique({ where: { contractId } });
      if ((dto.handedOn ?? null) !== day(h?.handedOn ?? null)) throw new ConflictException('Dự án của Ban bàn giao bằng biên bản BM-09, sau khi Kế toán Ban xác nhận công nợ.');
    }
    const data = {
      plannedOn: dto.plannedOn ? new Date(dto.plannedOn) : null, handedOn: dto.handedOn ? new Date(dto.handedOn) : null, rating: dto.rating ?? null, note: dto.note ?? '', titleSteps: steps as unknown as Prisma.InputJsonValue,
      ...(dto.recordNo !== undefined && { recordNo: dto.recordNo }), ...(dto.keys !== undefined && { keys: dto.keys }),
      ...(dto.ticks !== undefined && { ticks: HANDOVER_TICKS.filter((t) => dto.ticks!.includes(t)) }), ...(dto.handedById !== undefined && { handedById: dto.handedById }),
      ...(dto.operatorId !== undefined && { operatorId: dto.operatorId }), ...(dto.electricity !== undefined && { electricity: dto.electricity }),
      ...(dto.water !== undefined && { water: dto.water }), ...(dto.postponeReason !== undefined && { postponeReason: dto.postponeReason }),
      ...(dto.condState !== undefined && { condState: dto.condState }), ...(dto.docs !== undefined && { docs: HANDOVER_DOCS.filter((d) => dto.docs!.includes(d)) }), ...(dto.confirmed !== undefined && { confirmed: dto.confirmed }),
      ...(dto.ownerId !== undefined && { ownerId: dto.ownerId }), ...(dto.guided !== undefined && { guided: dto.guided }), ...(dto.cardGiven !== undefined && { cardGiven: dto.cardGiven }), ...(dto.holdState !== undefined && { holdState: dto.holdState }),
    };
    const people = [dto.handedById, dto.operatorId, dto.ownerId].filter((x): x is string => !!x);
    if (people.length && (await this.prisma.user.count({ where: { id: { in: people } } })) !== new Set(people).size) throw new BadRequestException('Người bàn giao hoặc QLVH không có trong danh sách nhân sự.');
    // The sales board follows the paperwork forward only; it never moves a unit back.
    const next: SaleUnitStatus | null = steps.some((x) => x.step === 'DELIVERED') && ['CONTRACTED', 'HANDED_OVER'].includes(k.unit.status) ? 'TITLED'
      : dto.handedOn && k.unit.status === 'CONTRACTED' ? 'HANDED_OVER' : null;
    await this.prisma.$transaction([
      this.prisma.saleHandover.upsert({ where: { contractId }, create: { contractId, ...data }, update: data }),
      ...(next ? [this.prisma.saleUnit.update({ where: { id: k.unitId }, data: { status: next } })] : []),
    ]);
    return { ok: true, unitStatus: next ?? k.unit.status };
  }

  /** QT-07 for a Ban project: debt, checklist, notice and BM-09 of one signed contract. */
  @Get(':contractId')
  @Need('sale.view')
  async get(@Param('contractId', ParseUUIDPipe) contractId: string, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    const h = k.handover;
    const sums = await this.prisma.saleInstallment.aggregate({ where: { contractId }, _sum: { amount: true, paidAmount: true } });
    const people = await this.prisma.user.findMany({ where: { id: { in: [h?.debtById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const rules = rulesOf((await settingOf(this.prisma, k.projectCode)).careRules, CARE_RULES);
    const done = !!h?.handedOn;
    return {
      contractId, code: k.contractNo ?? k.code, projectCode: k.projectCode, unit: k.unit.code, customer: k.customer.name, phone: k.customer.phone, ban: await isBan(this.prisma, k.projectCode),
      paid: big(sums._sum.paidAmount).toString(), remaining: (big(sums._sum.amount) - big(sums._sum.paidAmount)).toString(),
      plannedOn: day(h?.plannedOn ?? null), handedOn: day(h?.handedOn ?? null), noticeOn: day(h?.noticeOn ?? null), rescheduled: h?.rescheduled ?? false,
      debtAt: h?.debtAt ?? null, debtBy: people[0]?.fullName ?? null, debtNote: h?.debtNote ?? '', checklist: (h?.checklist as unknown[] | undefined)?.length ? h!.checklist : HANDOVER_ITEMS.map((item) => ({ item, state: '', note: '' })),
      electricity: h?.electricity ? Number(h.electricity) : null, water: h?.water ? Number(h.water) : null, keys: h?.keys ?? null, recipient: h?.recipient ?? '', proxy: h?.proxy ?? false, recordNo: h?.recordNo ?? '', defects: h?.defects ?? [],
      rules: { noticeDays: rules.handoverNoticeDays, rescheduleDays: rules.rescheduleDays },
      recon: await reconOf(this.prisma, contractId), readyAt: h?.readyAt ?? null, plannedTime: h?.plannedTime ?? '',
      can: {
        debt: !done && can(req.auth, 'sale.confirm'), care: !done && can(req.auth, 'sale.care'), checklist: !done && can(req.auth, 'sale.care', 'sale.lease'),
        record: !done && !!h?.debtAt && can(req.auth, 'sale.care'), reschedule: !done && !!h?.noticeOn && !h.rescheduled && can(req.auth, 'sale.care'),
      },
    };
  }

  /** Step 1, Kế toán Ban: paid what the contract asks before handover; the keys wait for this. */
  @Post(':contractId/debt')
  @Need('sale.confirm')
  async debt(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(DebtDto)) dto: DebtDto, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    if (k.handover?.handedOn) throw new ConflictException('Đã bàn giao.');
    await this.upsert(contractId, { debtAt: new Date(), debtById: req.auth.sub, debtNote: dto.note ?? '' });
    return this.get(contractId, req);
  }

  /** Step 2: the condition checklist, prepared before the day and completed with the buyer. */
  @Post(':contractId/checklist')
  @Need('sale.care', 'sale.lease')
  async checklist(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(ChecklistDto)) dto: ChecklistDto, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    if (k.handover?.handedOn) throw new ConflictException('Đã bàn giao.');
    await this.upsert(contractId, { checklist: dto.items as unknown as Prisma.InputJsonValue });
    return this.get(contractId, req);
  }

  /** Step 3: the notice goes out at least the notice days before the date. */
  @Post(':contractId/notice')
  @Need('sale.care')
  async notice(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    if (k.handover?.handedOn) throw new ConflictException('Đã bàn giao.');
    const rules = rulesOf((await settingOf(this.prisma, k.projectCode)).careRules, CARE_RULES);
    if (dto.noticeOn > vnToday()) throw new BadRequestException('Ngày gửi thông báo không được sau hôm nay.');
    if (addDays(dto.noticeOn, rules.handoverNoticeDays) > dto.plannedOn) throw new BadRequestException(`Thông báo bàn giao trước tối thiểu ${rules.handoverNoticeDays} ngày.`);
    await this.upsert(contractId, { noticeOn: new Date(dto.noticeOn), plannedOn: new Date(dto.plannedOn), rescheduled: false });
    return this.get(contractId, req);
  }

  /** Step 3: the buyer may move the date once, to no later than the reschedule days after the first date. */
  @Post(':contractId/reschedule')
  @Need('sale.care')
  async reschedule(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(RescheduleDto)) dto: RescheduleDto, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    const h = k.handover;
    if (!h?.noticeOn || !h.plannedOn) throw new ConflictException('Chưa gửi thông báo bàn giao.');
    if (h.rescheduled) throw new ConflictException('Khách đã đổi lịch một lần.');
    const rules = rulesOf((await settingOf(this.prisma, k.projectCode)).careRules, CARE_RULES);
    const old = day(h.plannedOn)!;
    if (dto.plannedOn === old || dto.plannedOn < vnToday() || dto.plannedOn > addDays(old, rules.rescheduleDays)) throw new BadRequestException(`Ngày mới trong ${rules.rescheduleDays} ngày kể từ lịch cũ.`);
    await this.upsert(contractId, { plannedOn: new Date(dto.plannedOn), rescheduled: true });
    return this.get(contractId, req);
  }

  /**
   * Steps 4–6 (BM-09): handed over with meter readings and keys, only after Kế toán Ban's debt confirmation; each defect the buyer
   * raises opens a care ticket with its deadline, and the unit joins the pink-book list.
   */
  @Post(':contractId/record')
  @Need('sale.care')
  async record(@Param('contractId', ParseUUIDPipe) contractId: string, @Body(body(RecordDto)) dto: RecordDto, @Req() req: AuthedRequest) {
    const k = await this.contract(contractId);
    const h = k.handover;
    if (h?.handedOn) throw new ConflictException('Đã bàn giao.');
    if (!h?.debtAt) throw new ConflictException('Kế toán Ban chưa xác nhận công nợ: chưa giao chìa khóa.');
    if (dto.handedOn > vnToday()) throw new BadRequestException('Ngày bàn giao không được sau hôm nay.');
    const now = new Date();
    const defects: Defect[] = [];
    // A Ban unit's defects go to the Ban's lease manager, not the Khối's technical seat.
    const seat = (await isBan(this.prisma, k.projectCode)) ? BAN_TICKET_SEAT.QUALITY : TICKET_SEAT.QUALITY;
    for (const d of dto.defects ?? []) {
      const t = await this.prisma.saleTicket.create({
        data: {
          code: await nextCode(this.prisma.saleTicket, 'YC', now), customerId: k.customerId, contractId, kind: 'WARRANTY', category: 'QUALITY', channel: 'HANDOVER', department: 'TECH', title: `Lỗi khi bàn giao căn ${k.unit.code}: ${d.text}`.slice(0, 300), projectCode: k.projectCode,
          assignedSeat: seat, respondBy: new Date(now.getTime() + 86_400_000), resolveBy: new Date(`${d.dueOn}T17:00:00+07:00`), createdById: req.auth.sub,
        },
      });
      defects.push({ text: d.text, dueOn: d.dueOn, ticketId: t.id, code: t.code });
    }
    if (defects.length) await this.notifications.notify(await holdersOf(this.prisma, seat), { title: `${defects.length} lỗi khách nêu khi bàn giao căn ${k.unit.code}`, link: `/cham-soc-khach-hang?id=${defects[0]!.ticketId}` });
    const recordNo = await this.nextRecord();
    await this.prisma.$transaction([
      this.prisma.saleHandover.update({
        where: { contractId },
        data: { handedOn: new Date(dto.handedOn), checklist: dto.items as unknown as Prisma.InputJsonValue, electricity: dto.electricity, water: dto.water, keys: dto.keys, recipient: dto.recipient, proxy: dto.proxy, defects, recordNo },
      }),
      this.prisma.saleUnit.updateMany({ where: { id: k.unitId, status: 'CONTRACTED' }, data: { status: 'HANDED_OVER' } }),
      this.prisma.saleTitle.upsert({
        where: { projectCode_unitCode: { projectCode: k.projectCode, unitCode: k.unit.code } },
        create: { projectCode: k.projectCode, unitCode: k.unit.code, unitId: k.unitId, contractId, customerName: k.customer.name, customerPhone: k.customer.phone, source: 'APP', category: 'MISSING', search: searchText(k.unit.code, k.customer.name, k.customer.phone) },
        update: { unitId: k.unitId, contractId },
      }),
    ]);
    return this.get(contractId, req);
  }

  /** BM-09 for printing. */
  @Get(':contractId/print')
  @Need('sale.view')
  async print(@Param('contractId', ParseUUIDPipe) contractId: string) {
    const k = await this.contract(contractId);
    const h = k.handover;
    if (!h?.handedOn) throw new ConflictException('Chưa lập biên bản bàn giao.');
    const debtBy = h.debtById ? (await this.prisma.user.findUnique({ where: { id: h.debtById }, select: { fullName: true } }))?.fullName : '';
    const items = h.checklist as { item: string; state?: string; note?: string }[];
    return {
      title: `Biên bản bàn giao ${h.recordNo}`,
      body: [
        'BIÊN BẢN BÀN GIAO SẢN PHẨM ĐÃ BÁN (BM-09)', '', `Số biên bản: ${h.recordNo}    Ngày bàn giao: ${vnDate(day(h.handedOn))}`, `Dự án: ${k.projectCode}    Mã sản phẩm: ${k.unit.code}`, `Hợp đồng mua bán số: ${k.contractNo ?? k.code}`,
        `Bên nhận: ${h.recipient}${h.proxy ? ' (người được ủy quyền)' : ''} · chủ sở hữu ${k.customer.name}`, `Xác nhận công nợ của Kế toán Ban: ${debtBy ?? ''} ngày ${vnDate(day(h.debtAt))}`, '',
        ...items.map((x, i) => `${i + 1}. ${x.item}: ${x.state || '—'}${x.note ? ` (${x.note})` : ''}`), `Chìa khóa: ${h.keys ?? '—'}`, `Chỉ số điện: ${h.electricity ?? '—'}`, `Chỉ số nước: ${h.water ?? '—'}`, '',
        'Lỗi khách hàng nêu:', ...((h.defects as Defect[]).length ? (h.defects as Defect[]).map((d, i) => `${i + 1}. ${d.text} · hạn khắc phục ${vnDate(d.dueOn)} · phiếu ${d.code}`) : ['Không có']),
        '', 'BÊN NHẬN                    BÊN GIAO – CHĂM SÓC KHÁCH HÀNG                    BỘ PHẬN KỸ THUẬT',
      ].join('\n'),
    };
  }

  /**
   * The Khối's five-step handover (their «Quy trình bàn giao», 27/11/2026), on ticked units: print the minutes (the number
   * is `<tòa>-<căn>/BBBG/<dự án>` as printed on their form), send the payment and handover notice, then after the debt
   * check mark the unit ready, refused with the shortfall when the house money or maintenance is short.
   */
  @Post('mark')
  @Need('sale.care')
  async mark(@Body(body(MarkDto)) dto: MarkDto, @Req() req: AuthedRequest) {
    const ks = await this.prisma.saleContract.findMany({ where: { id: { in: dto.contractIds }, status: { in: [...LIVE] } }, include: { handover: true, unit: { select: { code: true, block: true } } } });
    if (ks.length !== new Set(dto.contractIds).size) throw new NotFoundException('Có căn không còn hợp đồng đã ký.');
    const out: { contractId: string; unit: string; ok: boolean; why?: string }[] = [];
    for (const k of ks) {
      if (await isBan(this.prisma, k.projectCode)) { out.push({ contractId: k.id, unit: k.unit.code, ok: false, why: 'dự án của Ban bàn giao theo QT-07' }); continue; }
      const h = k.handover;
      if (h?.handedOn && dto.step !== 'PRINTED') { out.push({ contractId: k.id, unit: k.unit.code, ok: false, why: 'đã bàn giao' }); continue; }
      const ticks = new Set(h?.ticks ?? []);
      let data: Omit<Prisma.SaleHandoverUncheckedCreateInput, 'contractId'>;
      if (dto.step === 'PRINTED') {
        const no = k.unit.code.split('-').pop();
        data = { ticks: HANDOVER_TICKS.filter((t) => t === 'PRINTED' || ticks.has(t)), ...(!h?.recordNo && no && { recordNo: `${k.unit.block || k.unit.code.split('-').slice(-2, -1)[0] || ''}-${no}/BBBG/${k.projectCode}` }) };
      } else if (dto.step === 'NOTIFIED') {
        data = { ticks: HANDOVER_TICKS.filter((t) => t === 'NOTIFIED' || ticks.has(t)), noticeOn: h?.noticeOn ?? new Date(vnToday()) };
      } else if (dto.step === 'READY') {
        const r = await reconOf(this.prisma, k.id);
        if (!r.ok) { out.push({ contractId: k.id, unit: k.unit.code, ok: false, why: `chưa đủ điều kiện đối chiếu (còn thiếu ${Number(r.need).toLocaleString('vi-VN')} đ)` }); continue; }
        data = { ticks: HANDOVER_TICKS.filter((t) => t === 'DEBT' || t === 'ELIGIBLE' || ticks.has(t)), readyAt: new Date(), readyById: req.auth.sub };
      } else {
        data = { ticks: HANDOVER_TICKS.filter((t) => t !== 'ELIGIBLE' && ticks.has(t)), readyAt: null, readyById: null };
      }
      await this.upsert(k.id, data);
      out.push({ contractId: k.id, unit: k.unit.code, ok: true });
    }
    return { ok: out.filter((x) => x.ok).length, list: out };
  }

  /** B4 «Lập kế hoạch»: ticked units booked one after another from the start time, so many per day (their ho_plan_def). */
  @Post('schedule')
  @Need('sale.care')
  async schedule(@Body(body(ScheduleDto)) dto: ScheduleDto) {
    const ks = await this.prisma.saleContract.findMany({ where: { id: { in: dto.contractIds }, status: { in: [...LIVE] } }, include: { handover: { select: { handedOn: true } }, unit: { select: { code: true } } }, orderBy: { unit: { code: 'asc' } } });
    if (ks.length !== new Set(dto.contractIds).size) throw new NotFoundException('Có căn không còn hợp đồng đã ký.');
    if (dto.from < vnToday()) throw new BadRequestException('Ngày bắt đầu bàn giao không được trước hôm nay.');
    const [hh, mm] = (dto.start ?? '08:30').split(':').map(Number) as [number, number];
    const minutes = dto.minutes ?? 45, perDay = dto.perDay ?? 10;
    const todo = ks.filter((k) => !k.handover?.handedOn);
    const plan = todo.map((k, i) => {
      const at = hh * 60 + mm + (i % perDay) * minutes;
      return { contractId: k.id, unit: k.unit.code, plannedOn: addDays(dto.from, Math.floor(i / perDay)), plannedTime: `${String(Math.floor(at / 60) % 24).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}` };
    });
    await this.prisma.$transaction(plan.map((p) => this.upsert(p.contractId, { plannedOn: new Date(p.plannedOn), plannedTime: p.plannedTime })));
    return { planned: plan, skipped: ks.length - todo.length };
  }

  private async contract(contractId: string) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: contractId }, include: { handover: true, unit: { select: { code: true } }, customer: { select: { name: true, phone: true } } } });
    if (!k || !(LIVE as readonly string[]).includes(k.status)) throw new NotFoundException('Không tìm thấy hợp đồng đã ký.');
    return k;
  }

  private upsert(contractId: string, data: Omit<Prisma.SaleHandoverUncheckedCreateInput, 'contractId'>) {
    return this.prisma.saleHandover.upsert({ where: { contractId }, create: { contractId, ...data }, update: data });
  }

  private async nextRecord() {
    const head = `BBBG-${vnToday().slice(0, 4)}-`;
    const last = await this.prisma.saleHandover.findFirst({ where: { recordNo: { startsWith: head } }, orderBy: { recordNo: 'desc' }, select: { recordNo: true } });
    return `${head}${String((last ? Number(last.recordNo.slice(head.length)) : 0) + 1).padStart(4, '0')}`;
  }

  private atStep(s: TitleStep): Prisma.SaleContractWhereInput {
    const later = TITLE_STEPS.slice(TITLE_STEPS.indexOf(s) + 1);
    return { handover: { AND: [{ titleSteps: { array_contains: [{ step: s }] } }, ...later.map((l) => ({ NOT: { titleSteps: { array_contains: [{ step: l }] } } }))] } };
  }
}
