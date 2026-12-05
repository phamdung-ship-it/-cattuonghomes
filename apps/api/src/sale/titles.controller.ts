import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, PrismaClient, SaleTitle, SaleTitleBatch } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { BAN_CARE, isBan } from './ban';
import { big, filesOn, holdersOf, nextCode, vnToday } from './common';
import { money, vnDate } from './deal';
import { CARE_RULES, rulesOf, TITLE_CATEGORY, TITLE_PAPERS, TITLE_STEPS, titleStep, type CareRules } from './lease';
import { settingOf } from './products.controller';
import { khoiScope, asSource, type Source } from './khoi-scope';

const CATEGORIES = Object.keys(TITLE_CATEGORY);
export const RETURN_KINDS: Record<string, string> = { PAPERS: 'Thiếu giấy tờ', INFO: 'Sai thông tin', AREA: 'Lệch diện tích', PROJECT: 'Pháp lý dự án', OTHER: 'Khác' };
/** Pink-book states in the Khối's debt workbook; a book already in the owner's hands is not on the Ban's list. */
const LEDGER_STATE: Record<string, 'IN_STOCK' | 'SUBMITTED'> = { 'Đã có sổ - chưa bàn giao': 'IN_STOCK', 'Đã nộp HCC': 'SUBMITTED', 'Đã nộp hồ sơ': 'SUBMITTED' };
const DONE_IN_LEDGER = 'Đã có sổ - đã bàn giao';

/** SH-01 of the Khối: seven steps, reached by the furthest date entered (BR-KD-102). */
export const KHOI_STEPS = ['1. Tiếp nhận hồ sơ', '2. Đã bàn giao bộ phận cấp sổ', '3. Đã chuyển hành chính công', '4. Đã có kết quả', '5. Đã nhận sổ từ bộ phận cấp sổ', '6. Thông báo thu tiền & trả sổ', '7. Đã bàn giao khách hàng'];
type StepDates = Pick<SaleTitle, 'deliveredOn' | 'noticeOn' | 'backOn' | 'issuedOn' | 'issueNo' | 'submittedOn' | 'deptOn'>;
export const khoiStep = (t: StepDates) => (t.deliveredOn ? 7 : t.noticeOn ? 6 : t.backOn ? 5 : t.issuedOn || t.issueNo ? 4 : t.submittedOn ? 3 : t.deptOn ? 2 : 1);
/** The where of one step: its own date set, every later one empty. */
function khoiStepWhere(n: number): Prisma.SaleTitleWhereInput {
  const later: Prisma.SaleTitleWhereInput[] = [{ deliveredOn: null }, { noticeOn: null }, { backOn: null }, { issuedOn: null, issueNo: '' }, { submittedOn: null }, { deptOn: null }];
  const own: Record<number, Prisma.SaleTitleWhereInput> = { 7: { deliveredOn: { not: null } }, 6: { noticeOn: { not: null } }, 5: { backOn: { not: null } }, 4: { OR: [{ issuedOn: { not: null } }, { issueNo: { not: '' } }] }, 3: { submittedOn: { not: null } }, 2: { deptOn: { not: null } }, 1: {} };
  return { AND: [...later.slice(0, 7 - n), own[n] ?? {}] };
}
export const FEE_STATUS: Record<string, string> = { NOT_PAID: 'Chưa nộp', FILED: 'Đã nộp tờ khai', NOTICED: 'Đã có thông báo nộp', PAID: 'Đã nộp', EXEMPT: 'Được miễn' };
const FEE_ORDER = ['NOT_PAID', 'FILED', 'NOTICED', 'PAID'];
export const CASE_KINDS: Record<string, string> = {
  COUPLE_BOTH: 'TH1a · Đã lập gia đình — xét duyệt 2 vợ chồng (sổ 02 người)', COUPLE_ONE: 'TH1b · Đã lập gia đình — xét duyệt 1 người / vợ chồng người nước ngoài',
  SINGLE: 'TH2 · Độc thân — chưa kết hôn lần nào', DIVORCED: 'TH2 · Độc thân — đã ly hôn', WIDOWED: 'TH2 · Độc thân — vợ / chồng đã qua đời',
};
const DOC = {
  id2: 'Căn cước / CCCD của chủ sở hữu và vợ / chồng (bản sao công chứng)', id1: 'Căn cước / CCCD của chủ sở hữu (bản sao công chứng)',
  res2: 'Xác nhận thông tin cư trú của vợ và chồng — mẫu CT07', res1: 'Xác nhận thông tin cư trú của chủ sở hữu — mẫu CT07', marriage: 'Giấy đăng ký kết hôn của hai vợ chồng (bản sao công chứng)',
  singleAtMarriage: 'Giấy xác nhận tình trạng hôn nhân của chủ sở hữu đến thời điểm kết hôn', refuse: 'Văn bản từ chối tài sản của vợ / chồng (đứng tên 1 người)', merge: 'Văn bản nhập tài sản của vợ / chồng thành tài sản chung (đứng tên 2 người)',
  single: 'Giấy xác nhận tình trạng hôn nhân của chủ sở hữu', divorce: 'Quyết định ly hôn của Tòa án (bản sao công chứng)', split: 'Giấy tờ xác minh phân chia tài sản liên quan căn hộ',
  death: 'Giấy chứng tử của vợ / chồng đã qua đời (bản sao công chứng)', invoice: 'Hóa đơn GTGT liên 2 (hóa đơn đỏ)', contract: 'Hợp đồng mua bán (bản gốc)',
};
const CASE_DOCS: Record<string, string[]> = {
  COUPLE_BOTH: [DOC.id2, DOC.res2, DOC.marriage], COUPLE_ONE: [DOC.id1, DOC.res1, DOC.marriage, DOC.singleAtMarriage, DOC.refuse, DOC.merge],
  SINGLE: [DOC.id1, DOC.res1, DOC.single], DIVORCED: [DOC.id1, DOC.res1, DOC.single, DOC.divorce, DOC.split], WIDOWED: [DOC.id1, DOC.res1, DOC.single, DOC.death, DOC.split],
};
/** BR-KD-103: two owners are always TH1a; one owner with a spouse TH1b; otherwise TH2. */
export const caseOf = (ownersKind: string, spouse: boolean, chosen: string) => (ownersKind === '2c' || ownersKind === '2k' ? 'COUPLE_BOTH' : chosen && chosen !== 'COUPLE_BOTH' ? chosen : spouse ? 'COUPLE_ONE' : 'SINGLE');
/** The papers of a case; a borrower's original HĐMB stays with the bank. Ticks of papers with the same name and hand-added lines are kept. */
export function casePapers(kind: string, bankLoan: boolean, had: { item: string; received: boolean }[]) {
  const names = [...(CASE_DOCS[kind] ?? []), DOC.invoice, ...(bankLoan ? [] : [DOC.contract])];
  const known = new Set(Object.values(DOC));
  return [...names.map((item) => ({ item, received: had.find((p) => p.item === item)?.received ?? false })), ...had.filter((p) => !known.has(p.item))];
}
/** BR-KD-104: fee = taxable value × rate unless entered; the value defaults to the contract price after tax. */
export function titleFees(t: { feeBase: bigint | null; feeRate: number; feeAmount: bigint | null; certFee: bigint | null; appraisalFee: bigint | null }, contractTotal: bigint | null) {
  const base = t.feeBase ?? contractTotal;
  const amount = t.feeAmount ?? (base === null ? null : BigInt(Math.round((Number(base) * t.feeRate) / 100)));
  return { base, amount, total: (amount ?? 0n) + (t.certFee ?? 0n) + (t.appraisalFee ?? 0n) };
}
const feeStatusOf = (chosen: string, paidOn: string | null) => (chosen === 'EXEMPT' ? 'EXEMPT' : paidOn && FEE_ORDER.indexOf(chosen) < FEE_ORDER.indexOf('PAID') ? 'PAID' : chosen);

class SyncDto {
  @IsString() @Length(1, 20) projectCode!: string;
}
class CategoryDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID('all', { each: true }) ids!: string[];
  @IsIn(CATEGORIES) category!: string;
}
class BatchDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) titleIds!: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) service?: string;
  @IsOptional() @IsDateString({ strict: true }) collectOn?: string | null;
}
class BatchEditDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) service?: string;
  @IsOptional() @IsDateString({ strict: true }) collectOn?: string | null;
}
class NoteDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}
class NoticeDto {
  @IsDateString({ strict: true }) noticeOn!: string;
}
class PaperDto {
  @Transform(trim) @IsString() @Length(2, 300) item!: string;
  @IsBoolean() received!: boolean;
}
class PapersDto {
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PaperDto) papers!: PaperDto[];
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
}
class DebtDto {
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) taxAmount?: number | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) taxNote?: string;
}
class SubmitDto {
  @IsDateString({ strict: true }) submittedOn!: string;
  @Transform(trim) @IsString() @Length(1, 100) receiptNo!: string;
  @IsDateString({ strict: true }) appointmentOn!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) titleIds?: string[];
}
class ReturnDto {
  @IsIn(Object.keys(RETURN_KINDS)) kind!: string;
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
  @IsDateString({ strict: true }) returnedOn!: string;
}
class IssuedDto {
  @IsDateString({ strict: true }) issuedOn!: string;
  @Transform(trim) @IsString() @Length(2, 50) issueNo!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) bookNo?: string;
}
class DeliverDto {
  @IsDateString({ strict: true }) deliveredOn!: string;
  @Transform(trim) @IsString() @Length(2, 200) recipient!: string;
  @Transform(trim) @IsString() @Length(4, 50) recipientIdNo!: string;
  @IsBoolean() proxy!: boolean;
}
class CountDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsDateString({ strict: true }) countedOn!: string;
  @IsInt() @Min(0) @Max(100_000) found!: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) missing?: string;
}

class OwnerDto {
  @IsOptional() @IsIn(['', 'MR', 'MS']) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) name?: string;
  @IsOptional() @IsDateString({ strict: true }) birth?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) idNo?: string;
  @IsOptional() @IsDateString({ strict: true }) idDate?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) idPlace?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) address?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @IsIn(['', 'HUSBAND', 'WIFE', 'OTHER']) relation?: string;
}
const DATE_KEYS = ['receivedOn', 'deptOn', 'submittedOn', 'appointmentOn', 'issuedOn', 'certDate', 'feePaidOn', 'backOn', 'noticeOn', 'pickupFrom', 'pickupTo', 'feeGotOn', 'deliveredOn'] as const;
const MONEY_KEYS = ['feeBase', 'feeAmount', 'certFee', 'appraisalFee', 'feeGot'] as const;
const TEXT_KEYS = ['supplementNote', 'deptTo', 'deptNote', 'agency', 'issueNo', 'bookNo', 'feeNote', 'backFrom', 'backNote', 'noticeNo', 'noticeNote', 'recipient', 'deliveredNote'] as const;
/** The Khối's form: every field optional, a date sent as null clears it. */
class KhoiTitleDto {
  @IsOptional() @IsDateString({ strict: true }) receivedOn?: string | null;
  @IsOptional() @IsUUID() receivedById?: string | null;
  @IsOptional() @IsIn(['', '1', '2c', '2k']) ownersKind?: string;
  @IsOptional() @ValidateNested() @Type(() => OwnerDto) owner1?: OwnerDto;
  @IsOptional() @ValidateNested() @Type(() => OwnerDto) owner2?: OwnerDto;
  @IsOptional() @IsBoolean() bankLoan?: boolean;
  @IsOptional() @IsIn(['', ...Object.keys(CASE_KINDS)]) caseKind?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PaperDto) papers?: PaperDto[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) supplementNote?: string;
  @IsOptional() @IsDateString({ strict: true }) deptOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) deptTo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) deptNote?: string;
  @IsOptional() @IsDateString({ strict: true }) submittedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) agency?: string;
  @IsOptional() @IsDateString({ strict: true }) appointmentOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) issueNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) bookNo?: string;
  @IsOptional() @IsDateString({ strict: true }) certDate?: string | null;
  @IsOptional() @IsIn(Object.keys(FEE_STATUS)) feeStatus?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) feeBase?: number | null;
  @IsOptional() @Min(0) @Max(100) feeRate?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) feeAmount?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) certFee?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) appraisalFee?: number | null;
  @IsOptional() @IsDateString({ strict: true }) feePaidOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) feeNote?: string;
  @IsOptional() @IsDateString({ strict: true }) backOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) backFrom?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) backNote?: string;
  @IsOptional() @IsDateString({ strict: true }) noticeOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 50) noticeNo?: string;
  @IsOptional() @IsDateString({ strict: true }) pickupFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) pickupTo?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) feeGot?: number | null;
  @IsOptional() @IsDateString({ strict: true }) feeGotOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) noticeNote?: string;
  @IsOptional() @IsDateString({ strict: true }) deliveredOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) recipient?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) deliveredNote?: string;
}
class CreateTitleDto {
  @IsUUID() unitId!: string;
}

type Batch = Pick<SaleTitleBatch, 'createdAt' | 'investorAt' | 'noticeOn'>;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Every sold unit that still waits for its book: handed over in the system, or sold before it (debt workbook). Adds what is missing only. */
export async function syncTitles(db: PrismaClient, projectCode: string) {
  const have = new Set((await db.saleTitle.findMany({ where: { projectCode }, select: { unitCode: true } })).map((t) => t.unitCode));
  const rows: Prisma.SaleTitleCreateManyInput[] = [];
  const lines = await db.saleLedgerLine.findMany({ where: { projectCode, section: 'SPA', customerName: { not: '' } }, include: { import: { select: { createdAt: true } } } });
  for (const l of lines) {
    if (have.has(l.unitCode) || l.titleStatus === DONE_IN_LEDGER) continue;
    have.add(l.unitCode);
    const state = LEDGER_STATE[l.titleStatus];
    const on = new Date(day(l.import.createdAt)!);
    rows.push({
      projectCode, unitCode: l.unitCode, customerName: l.customerName, source: 'LEDGER', category: big(l.remaining) > 0n ? 'OWING' : 'MISSING', search: searchText(l.unitCode, l.customerName),
      // The workbook gives the state, not its date: the load day stands in for it.
      ...(state === 'IN_STOCK' && { issuedOn: on }), ...(state === 'SUBMITTED' && { submittedOn: on }),
    });
  }
  const sold = await db.saleContract.findMany({ where: { projectCode, status: 'SIGNED', unit: { status: 'HANDED_OVER' } }, include: { unit: { select: { id: true, code: true } }, customer: { select: { name: true, phone: true } } } });
  for (const k of sold) {
    if (have.has(k.unit.code)) continue;
    have.add(k.unit.code);
    rows.push({ projectCode, unitCode: k.unit.code, unitId: k.unit.id, contractId: k.id, customerName: k.customer.name, customerPhone: k.customer.phone, source: 'APP', category: 'MISSING', search: searchText(k.unit.code, k.customer.name, k.customer.phone) });
  }
  if (rows.length) await db.saleTitle.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

/**
 * QT-14 and QT-15 of the Ban: the list of units waiting for a pink book (sold in the system or before it), sorted into four
 * groups, filed in batches of 50–100 with Pháp chế's confirmation of the investor's part, the customer papers (BM-17), Kế toán
 * Ban's debt and tax check, a second person's cross-check, the land office's receipt number and date, returns fixed within the
 * deadline, the book into the safe, then handed over (BM-19) only after the final payment is confirmed, with the monthly count.
 * Every step names its seat and deadline (lease.ts titleStep).
 */
@Controller('sale/titles')
export class SaleTitlesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private async titleScope(project: string | undefined, source: Source): Promise<Prisma.SaleTitleWhereInput> {
    const s = await khoiScope(this.prisma, project, source);
    return { projectCode: s.projectCode, ...(s.legacy !== undefined && { source: s.legacy ? 'LEDGER' : 'APP' }) };
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    // Their list opens on every project; each row keeps its own project's deadlines.
    const rules = await this.rules(q.project ?? '');
    const perProject = new Map<string, Promise<CareRules>>();
    const ruleOf = (code: string) => perProject.get(code) ?? perProject.set(code, this.rules(code)).get(code)!;
    const today = vnToday();
    const step = q.step?.split(',').filter(Boolean) ?? [];
    const idle = new Date(addDays(today, -rules.idleDays));
    const stepWhere: Record<string, Prisma.SaleTitleWhereInput> = {
      LISTED: { batchId: null, submittedOn: null, issuedOn: null, deliveredOn: null, checkedAt: null }, BATCH: { batchId: { not: null }, papersDoneOn: null, checkedAt: null, submittedOn: null, issuedOn: null, OR: [{ batch: { noticeOn: null } }, { batch: { investorAt: null } }] },
      PAPERS: { batch: { noticeOn: { not: null }, investorAt: { not: null } }, papersDoneOn: null, checkedAt: null, submittedOn: null, issuedOn: null }, DEBT: { papersDoneOn: { not: null }, debtAt: null, checkedAt: null, submittedOn: null, issuedOn: null },
      CHECK: { debtAt: { not: null }, checkedAt: null, submittedOn: null, issuedOn: null }, CHECKED: { checkedAt: { not: null }, submittedOn: null, issuedOn: null },
      SUBMITTED: { submittedOn: { not: null }, returnedOn: null, issuedOn: null }, RETURNED: { returnedOn: { not: null }, issuedOn: null }, IN_STOCK: { issuedOn: { not: null }, deliveredOn: null }, DELIVERED: { deliveredOn: { not: null } },
    };
    const text = q.q?.trim();
    // The Khối's screen (`source`): its projects, the files handed over in the app or the debt-workbook ones.
    const scope = q.source ? await this.titleScope(q.project, asSource(q.source)) : {};
    const where: Prisma.SaleTitleWhereInput = {
      AND: [
        q.project ? { projectCode: q.project } : {},
        scope,
        text ? { search: { contains: fold(text) } } : {},
        q.category ? { category: { in: q.category.split(',') } } : {},
        q.batch ? { batchId: q.batch } : {},
        q.kstep ? { OR: q.kstep.split(',').map((n) => khoiStepWhere(Number(n))) } : {},
        step.length ? { OR: step.map((s) => stepWhere[s] ?? {}) } : {},
        q.idle === 'true' ? { issuedOn: { not: null }, deliveredOn: null, OR: [{ noticeOn: { lt: idle } }, { noticeOn: null, issuedOn: { lt: idle } }] } : {},
        q.late === 'true' ? { deliveredOn: null, OR: [{ fixBy: { lt: new Date(today) }, returnedOn: { not: null } }, { papersDueOn: { lt: new Date(today) }, papersDoneOn: null }] } : {},
      ],
    };
    const page = await paged(this.prisma.saleTitle.findMany({ where, include: { batch: { select: { code: true, createdAt: true, investorAt: true, noticeOn: true } } }, ...pageArgs(q, ['unitCode', 'customerName', 'submittedOn?', 'issuedOn?'], 'unitCode:asc') }), this.prisma.saleTitle.count({ where }));
    const seats = await this.seatNames();
    const [owed, totals] = await Promise.all([this.owed(page.items), this.totals(page.items)]);
    const year = today.slice(0, 4);
    const [counts, delivered, byCategory] = await Promise.all([
      this.prisma.saleTitle.count({ where: { ...(q.project && { projectCode: q.project }), ...scope, deliveredOn: null } }),
      this.prisma.saleTitle.count({ where: { ...scope, deliveredOn: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) }, recordNo: { not: '' } } }),
      this.prisma.saleTitle.groupBy({ by: ['category'], where: { ...(q.project && { projectCode: q.project }), ...scope, deliveredOn: null, issuedOn: null }, _count: true }),
    ]);
    const ledgerCount = 'source' in scope && scope.source === 'APP' ? await this.prisma.saleTitle.count({ where: { ...(q.project && { projectCode: q.project }), ...scope, source: 'LEDGER' } }) : 0;
    return {
      ...page, ledgerCount,
      items: await Promise.all(page.items.map(async (t) => this.view(t, t.batch, q.project ? rules : await ruleOf(t.projectCode), seats, today, { total: totals.get(t.id) ?? null, owed: owed.get(t.id) ?? 0n }))),
      summary: { open: counts, deliveredThisYear: delivered, target: rules.target, byCategory: byCategory.map((c) => ({ category: c.category, label: TITLE_CATEGORY[c.category], count: c._count })) },
      steps: TITLE_STEPS.map(([value, label]) => ({ value, label })),
      khoiSteps: KHOI_STEPS.map((label, i) => ({ value: String(i + 1), label })),
      can: { title: can(req.auth, 'sale.title'), care: can(req.auth, 'sale.care'), confirm: can(req.auth, 'sale.confirm') },
    };
  }

  /** Builds the project's list: units handed over in the system and units the debt workbook shows sold and without a book. */
  @Post('sync')
  @HttpCode(200)
  @Need('sale.title')
  async sync(@Body(body(SyncDto)) dto: SyncDto) {
    return { added: await syncTitles(this.prisma, dto.projectCode) };
  }

  /** Step 1, monthly: the four groups, in bulk. */
  @Post('category')
  @HttpCode(200)
  @Need('sale.title')
  async category(@Body(body(CategoryDto)) dto: CategoryDto) {
    const r = await this.prisma.saleTitle.updateMany({ where: { id: { in: dto.ids }, submittedOn: null, issuedOn: null }, data: { category: dto.category } });
    return { changed: r.count };
  }

  @Get('batches')
  @Need('sale.view')
  async batches(@Query() q: ListQuery) {
    const where: Prisma.SaleTitleBatchWhereInput = { ...(q.project && { projectCode: q.project }), ...(q.q?.trim() && { code: { contains: q.q.trim(), mode: 'insensitive' } }) };
    const page = await paged(this.prisma.saleTitleBatch.findMany({ where, include: { titles: { select: { submittedOn: true, returnedOn: true, issuedOn: true, deliveredOn: true, papersDoneOn: true } } }, ...pageArgs(q, ['code', 'createdAt'], 'createdAt:desc') }), this.prisma.saleTitleBatch.count({ where }));
    return {
      ...page,
      items: page.items.map(({ titles, ...b }) => ({
        ...b, collectOn: day(b.collectOn), noticeOn: day(b.noticeOn), units: titles.length, papers: titles.filter((t) => t.papersDoneOn).length, submitted: titles.filter((t) => t.submittedOn).length,
        returned: titles.filter((t) => t.returnedOn).length, issued: titles.filter((t) => t.issuedOn).length, delivered: titles.filter((t) => t.deliveredOn).length,
        step: !b.investorAt ? 'Chờ Pháp chế xác nhận hồ sơ chủ đầu tư' : !b.noticeOn ? 'Chờ thông báo khách' : titles.some((t) => !t.submittedOn) ? 'Đang thu, kiểm tra hồ sơ' : titles.some((t) => !t.issuedOn) ? 'Đã nộp, chờ kết quả' : 'Đã có sổ',
      })),
    };
  }

  @Get('batches/:id')
  @Need('sale.view')
  async batch(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const b = await this.findBatch(id);
    const rules = await this.rules(b.projectCode);
    const titles = await this.prisma.saleTitle.findMany({ where: { batchId: id }, orderBy: { unitCode: 'asc' } });
    const seats = await this.seatNames();
    const today = vnToday();
    const people = await this.prisma.user.findMany({ where: { id: { in: [b.investorById, b.createdById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return {
      ...b, collectOn: day(b.collectOn), noticeOn: day(b.noticeOn), investorBy: people.find((p) => p.id === b.investorById)?.fullName ?? null,
      titles: titles.map((t) => this.view(t, b, rules, seats, today, { total: null, owed: 0n })), returnKinds: Object.entries(RETURN_KINDS).map(([value, label]) => ({ value, label })), papers: TITLE_PAPERS,
      can: { edit: can(req.auth, 'sale.title'), investor: !b.investorAt && can(req.auth, 'sale.launch'), notice: !!b.investorAt && !b.noticeOn && can(req.auth, 'sale.care'), care: can(req.auth, 'sale.care'), confirm: can(req.auth, 'sale.confirm') },
    };
  }

  /** Step 2: one project, 50 to 100 units by default, none already in a batch, none held up by the project's own legal file. */
  @Post('batches')
  @Need('sale.title')
  async addBatch(@Body(body(BatchDto)) dto: BatchDto, @Req() req: AuthedRequest) {
    const rules = await this.rules(dto.projectCode);
    const ids = [...new Set(dto.titleIds)];
    if (ids.length < rules.batchMin || ids.length > rules.batchMax) throw new BadRequestException(`Mỗi lô từ ${rules.batchMin} đến ${rules.batchMax} căn; đang chọn ${ids.length}.`);
    const titles = await this.prisma.saleTitle.findMany({ where: { id: { in: ids } } });
    if (titles.length !== ids.length || titles.some((t) => t.projectCode !== dto.projectCode)) throw new BadRequestException('Có căn không thuộc dự án.');
    const bad = titles.find((t) => t.batchId || t.submittedOn || t.issuedOn || t.deliveredOn || t.category === 'PROJECT');
    if (bad) throw new ConflictException(bad.category === 'PROJECT' ? `Căn ${bad.unitCode} vướng pháp lý dự án: không đưa vào lô.` : `Căn ${bad.unitCode} đã có trong lô hoặc đã nộp.`);
    const code = await nextCode(this.prisma.saleTitleBatch, 'LSD');
    const b = await this.prisma.saleTitleBatch.create({ data: { code, projectCode: dto.projectCode, service: dto.service ?? '', collectOn: dto.collectOn ? new Date(dto.collectOn) : null, createdById: req.auth.sub } });
    await this.prisma.saleTitle.updateMany({ where: { id: { in: ids } }, data: { batchId: b.id } });
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-ADM-02'), { title: `Lô sổ đỏ ${code}: xác nhận hồ sơ chủ đầu tư`, body: `Dự án ${dto.projectCode} · ${ids.length} căn · trong ${rules.investorDays} ngày`, link: this.link(b.id) });
    return this.batch(b.id, req);
  }

  @Patch('batches/:id')
  @Need('sale.title')
  async editBatch(@Param('id', ParseUUIDPipe) id: string, @Body(body(BatchEditDto)) dto: BatchEditDto, @Req() req: AuthedRequest) {
    await this.findBatch(id);
    await this.prisma.saleTitleBatch.update({ where: { id }, data: { service: dto.service ?? '', collectOn: dto.collectOn ? new Date(dto.collectOn) : null } });
    return this.batch(id, req);
  }

  @Delete('batches/:id')
  @Need('sale.title')
  async dropBatch(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.findBatch(id);
    if (b.noticeOn || (await this.prisma.saleTitle.count({ where: { batchId: id, OR: [{ papersDoneOn: { not: null } }, { submittedOn: { not: null } }] } }))) throw new ConflictException('Lô đã thông báo khách hoặc đã thu hồ sơ; không xoá được.');
    await this.prisma.$transaction([this.prisma.saleTitle.updateMany({ where: { batchId: id }, data: { batchId: null } }), this.prisma.saleTitleBatch.delete({ where: { id } })]);
    return { ok: true };
  }

  /** A unit taken out of a batch before its papers are in (moved, transferred, inherited: QT-14 exception b). */
  @Post(':id/unbatch')
  @HttpCode(200)
  @Need('sale.title')
  async unbatch(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.find(id);
    if (t.submittedOn) throw new ConflictException('Hồ sơ đã nộp.');
    await this.prisma.saleTitle.update({ where: { id }, data: { batchId: null, papersDueOn: null } });
    return { ok: true };
  }

  /** Step 2, Pháp chế: the investor's part of the file is complete for this project. */
  @Post('batches/:id/investor')
  @Need('sale.launch')
  async investor(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const b = await this.findBatch(id);
    if (b.investorAt) throw new ConflictException('Pháp chế đã xác nhận.');
    await this.prisma.saleTitleBatch.update({ where: { id }, data: { investorAt: new Date(), investorById: req.auth.sub, investorNote: dto.note ?? '' } });
    // The Khối's own projects: their «Nhân viên hồ sơ» seat and the head of sales take the step, as in their app.
    const care = (await isBan(this.prisma, b.projectCode)) ? await holdersOf(this.prisma, BAN_CARE) : await holdersOf(this.prisma, 'HOME-SAL-05', 'HOME-SAL-01');
    await this.notifications.notify(care, { title: `Lô sổ đỏ ${b.code}: gửi thông báo và danh mục hồ sơ cho khách`, link: this.link(id) });
    return this.batch(id, req);
  }

  /** Step 3: the notice and BM-17 went out; each customer's papers are due within the collecting days. */
  @Post('batches/:id/notice')
  @Need('sale.care')
  async notice(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    const b = await this.findBatch(id);
    if (!b.investorAt) throw new ConflictException('Chờ Pháp chế xác nhận hồ sơ chủ đầu tư trước khi thông báo khách.');
    if (dto.noticeOn > vnToday()) throw new BadRequestException('Ngày gửi không được sau hôm nay.');
    const rules = await this.rules(b.projectCode);
    const papers = TITLE_PAPERS.map((item) => ({ item, received: false }));
    await this.prisma.$transaction([
      this.prisma.saleTitleBatch.update({ where: { id }, data: { noticeOn: new Date(dto.noticeOn) } }),
      this.prisma.saleTitle.updateMany({ where: { batchId: id, papersDoneOn: null }, data: { papersDueOn: new Date(addDays(dto.noticeOn, rules.collectDays)) } }),
      this.prisma.saleTitle.updateMany({ where: { batchId: id, papers: { equals: [] } }, data: { papers } }),
    ]);
    return this.batch(id, req);
  }

  /** BM-17 for every customer of the batch, for printing. */
  @Get('batches/:id/papers')
  @Need('sale.view')
  async paperList(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.findBatch(id);
    const titles = await this.prisma.saleTitle.findMany({ where: { batchId: id }, orderBy: { unitCode: 'asc' } });
    const owed = await this.owed(titles);
    return {
      title: `Danh mục hồ sơ sổ đỏ lô ${b.code}`,
      body: titles.map((t) => [
        'DANH MỤC HỒ SƠ SỔ ĐỎ CỦA KHÁCH HÀNG (BM-17)', '', `Dự án: ${b.projectCode}    Mã sản phẩm: ${t.unitCode}`, `Lô hồ sơ số: ${b.code}    Khách hàng: ${t.customerName}`, `Số điện thoại: ${t.customerPhone || '—'}`,
        `Ngày thu hồ sơ tập trung: ${vnDate(day(b.collectOn)) || '—'}`, '', ...((t.papers as { item: string }[]).length ? (t.papers as { item: string }[]) : TITLE_PAPERS.map((item) => ({ item }))).map((p, i) => `${i + 1}. ${p.item}    ☐ Đã nhận`),
        '', `Số tiền khách còn phải thanh toán theo hợp đồng: ${money(owed.get(t.id) ?? 0n)}`, '', 'KHÁCH HÀNG GIAO                    CHĂM SÓC KHÁCH HÀNG NHẬN',
      ].join('\n')).join('\n\n\f\n'),
    };
  }

  /** Step 4: papers received from the customer, ticked one by one; a short set goes back with a new due date. */
  @Post(':id/papers')
  @Need('sale.care')
  async papers(@Param('id', ParseUUIDPipe) id: string, @Body(body(PapersDto)) dto: PapersDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!t.batchId) throw new ConflictException('Căn chưa vào lô.');
    if (t.submittedOn || t.checkedAt) throw new ConflictException('Hồ sơ đã kiểm tra chéo hoặc đã nộp.');
    const done = dto.papers.length > 0 && dto.papers.every((p) => p.received);
    await this.prisma.saleTitle.update({
      where: { id },
      data: { papers: dto.papers as unknown as Prisma.InputJsonValue, papersById: req.auth.sub, papersDoneOn: done ? new Date(vnToday()) : null, ...(dto.dueOn && !done && { papersDueOn: new Date(dto.dueOn) }), ...(done && t.category === 'MISSING' && { category: 'READY' }) },
    });
    return this.one(id);
  }

  /** Step 5, Kế toán Ban: paid as far as the contract asks before the book, and the taxes and fees the customer owes. */
  @Post(':id/debt')
  @Need('sale.confirm')
  async debt(@Param('id', ParseUUIDPipe) id: string, @Body(body(DebtDto)) dto: DebtDto, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!t.papersDoneOn) throw new ConflictException('Chưa đủ hồ sơ khách.');
    await this.prisma.saleTitle.update({ where: { id }, data: { debtAt: new Date(), debtById: req.auth.sub, taxAmount: dto.taxAmount ?? null, taxNote: dto.taxNote ?? '', ...(t.category === 'OWING' && { category: 'READY' }) } });
    return this.one(id);
  }

  /** Step 6: the second person checks the file against the list before it goes in. */
  @Post(':id/check')
  @Need('sale.title')
  async check(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!t.debtAt) throw new ConflictException('Kế toán Ban chưa xác nhận công nợ, thuế phí.');
    if (t.papersById === req.auth.sub) throw new ConflictException('Người thu hồ sơ không tự kiểm tra chéo; cần người thứ hai.');
    await this.prisma.saleTitle.update({ where: { id }, data: { checkedAt: new Date(), checkedById: req.auth.sub } });
    return this.one(id);
  }

  /** Step 7: the batch filed at the land office; the receipt number and appointment go on each checked unit. */
  @Post('batches/:id/submit')
  @Need('sale.title')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Body(body(SubmitDto)) dto: SubmitDto, @Req() req: AuthedRequest) {
    await this.findBatch(id);
    if (dto.submittedOn > vnToday()) throw new BadRequestException('Ngày nộp không được sau hôm nay.');
    if (dto.appointmentOn < dto.submittedOn) throw new BadRequestException('Ngày hẹn phải từ ngày nộp.');
    const where: Prisma.SaleTitleWhereInput = { batchId: id, checkedAt: { not: null }, submittedOn: null, ...(dto.titleIds && { id: { in: dto.titleIds } }) };
    const r = await this.prisma.saleTitle.updateMany({ where, data: { submittedOn: new Date(dto.submittedOn), receiptNo: dto.receiptNo, appointmentOn: new Date(dto.appointmentOn) } });
    if (!r.count) throw new ConflictException('Không có căn nào đã kiểm tra chéo để nộp.');
    return { submitted: r.count, batch: await this.batch(id, req) };
  }

  /** Step 7, one unit: its own receipt number or appointment when the office gave separate ones. */
  @Patch(':id/receipt')
  @Need('sale.title')
  async receipt(@Param('id', ParseUUIDPipe) id: string, @Body(body(SubmitDto)) dto: SubmitDto) {
    const t = await this.find(id);
    if (!t.submittedOn) throw new ConflictException('Hồ sơ chưa nộp.');
    if (dto.appointmentOn < dto.submittedOn) throw new BadRequestException('Ngày hẹn phải từ ngày nộp.');
    await this.prisma.saleTitle.update({ where: { id }, data: { submittedOn: new Date(dto.submittedOn), receiptNo: dto.receiptNo, appointmentOn: new Date(dto.appointmentOn), returnedOn: null } });
    return this.one(id);
  }

  /** Step 8: sent back by the office, with the reason sorted so the sample file can be fixed; to be fixed within the fix days. */
  @Post(':id/return')
  @Need('sale.title')
  async returned(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReturnDto)) dto: ReturnDto) {
    const t = await this.find(id);
    if (!t.submittedOn || t.issuedOn) throw new ConflictException('Chỉ ghi trả lại cho hồ sơ đã nộp, chưa có sổ.');
    const rules = await this.rules(t.projectCode);
    await this.prisma.saleTitle.update({ where: { id }, data: { returnedOn: new Date(dto.returnedOn), returnKind: dto.kind, returnReason: dto.reason, fixBy: new Date(addDays(dto.returnedOn, rules.fixDays)), returns: { increment: 1 } } });
    return this.one(id);
  }

  /** Step 10: the book is checked against the contract and locked in the safe. */
  @Post(':id/issued')
  @Need('sale.title')
  async issued(@Param('id', ParseUUIDPipe) id: string, @Body(body(IssuedDto)) dto: IssuedDto) {
    const t = await this.find(id);
    if (!t.submittedOn || t.returnedOn) throw new ConflictException('Hồ sơ chưa nộp hoặc đang bị trả lại.');
    if (t.deliveredOn) throw new ConflictException('Sổ đã trả khách.');
    await this.prisma.saleTitle.update({ where: { id }, data: { issuedOn: new Date(dto.issuedOn), issueNo: dto.issueNo, bookNo: dto.bookNo ?? '' } });
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-BKD-04'), { title: `Sổ căn ${t.unitCode} đã nhập kho: xác nhận công nợ cuối`, link: `/so-do?step=IN_STOCK` });
    return this.one(id);
  }

  /** QT-15 step 1, Kế toán Ban: the final installment and related sums are paid. */
  @Post(':id/final-debt')
  @Need('sale.confirm')
  async finalDebt(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.find(id);
    if (!t.issuedOn || t.deliveredOn) throw new ConflictException('Chỉ xác nhận cho sổ đang trong kho.');
    const owed = (await this.owed([t])).get(t.id) ?? 0n;
    if (owed > 0n) throw new ConflictException(`Căn ${t.unitCode} còn nợ ${owed.toLocaleString('vi-VN')} đồng: chưa xác nhận thanh toán đợt cuối được.`);
    await this.prisma.saleTitle.update({ where: { id }, data: { finalDebtAt: new Date(), finalDebtById: req.auth.sub } });
    return this.one(id);
  }

  /** QT-15 step 2 (and the second notice after the idle days). */
  @Post(':id/notice')
  @Need('sale.care')
  async collectNotice(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto) {
    const t = await this.find(id);
    if (!t.issuedOn || t.deliveredOn) throw new ConflictException('Chỉ thông báo cho sổ đang trong kho.');
    if (dto.noticeOn > vnToday()) throw new BadRequestException('Ngày gửi không được sau hôm nay.');
    await this.prisma.saleTitle.update({ where: { id }, data: { noticeOn: new Date(dto.noticeOn) } });
    return this.one(id);
  }

  /**
   * QT-15 steps 3–6 (BM-19): no book leaves the safe before Kế toán Ban confirms the final payment; the recipient's papers are
   * checked, and someone collecting for the owner needs the power of attorney on file. Counts toward the target only with the record.
   */
  @Post(':id/deliver')
  @Need('sale.care')
  async deliver(@Param('id', ParseUUIDPipe) id: string, @Body(body(DeliverDto)) dto: DeliverDto) {
    const t = await this.find(id);
    if (!t.issuedOn) throw new ConflictException('Sổ chưa nhập kho.');
    if (t.deliveredOn) throw new ConflictException('Sổ đã trả khách.');
    if (!t.finalDebtAt) throw new ConflictException('Kế toán Ban chưa xác nhận khách đã thanh toán đợt cuối: chưa xuất sổ khỏi kho.');
    if (dto.deliveredOn > vnToday() || dto.deliveredOn < day(t.issuedOn)!) throw new BadRequestException('Ngày trả sổ từ ngày nhập kho đến hôm nay.');
    if (dto.proxy && !(await filesOn(this.prisma, 'saletitle', id))) throw new ConflictException('Người nhận thay: đính kèm văn bản ủy quyền trước khi giao sổ.');
    const recordNo = await this.nextRecord();
    await this.prisma.$transaction([
      this.prisma.saleTitle.update({ where: { id }, data: { deliveredOn: new Date(dto.deliveredOn), recipient: dto.recipient, recipientIdNo: dto.recipientIdNo, proxy: dto.proxy, recordNo } }),
      ...(t.unitId ? [this.prisma.saleUnit.updateMany({ where: { id: t.unitId, status: { in: ['CONTRACTED', 'HANDED_OVER'] } }, data: { status: 'TITLED' } })] : []),
    ]);
    return this.one(id);
  }

  /** BM-19, for printing. */
  @Get(':id/record')
  @Need('sale.view')
  async record(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.find(id);
    if (!t.deliveredOn) throw new ConflictException('Sổ chưa trả khách.');
    return {
      title: `Biên bản giao nhận sổ ${t.recordNo}`,
      body: [
        'BIÊN BẢN GIAO NHẬN SỔ (BM-19)', '', `Số biên bản: ${t.recordNo}    Ngày: ${vnDate(day(t.deliveredOn))}`, `Dự án: ${t.projectCode}    Mã sản phẩm: ${t.unitCode}`,
        `Số phát hành của giấy chứng nhận: ${t.issueNo}    Số vào sổ cấp giấy chứng nhận: ${t.bookNo || '—'}`, `Chủ sở hữu: ${t.customerName}`,
        `Người nhận: ${t.recipient} · giấy tờ nhân thân ${t.recipientIdNo}${t.proxy ? ' · nhận thay theo văn bản ủy quyền' : ''}`, '',
        '☑ Kế toán Ban đã xác nhận khách hoàn thành nghĩa vụ thanh toán', '☑ Đã đối chiếu giấy tờ nhân thân bản chính', '☐ Người nhận đã kiểm tra thông tin trên sổ và xác nhận đúng',
        '', 'NGƯỜI NHẬN                    CHUYÊN VIÊN SỔ ĐỎ                    CHĂM SÓC KHÁCH HÀNG',
      ].join('\n'),
    };
  }

  @Get('counts')
  @Need('sale.view')
  async counts(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const page = await paged(this.prisma.saleTitleCount.findMany({ ...pageArgs(q, ['month'], 'month:desc') }), this.prisma.saleTitleCount.count());
    const people = await this.prisma.user.findMany({ where: { id: { in: page.items.flatMap((c) => [c.countedById, c.witnessId]).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = (u: string | null) => people.find((p) => p.id === u)?.fullName ?? null;
    return {
      ...page, items: page.items.map((c) => ({ ...c, countedOn: day(c.countedOn), countedBy: name(c.countedById), witness: name(c.witnessId), short: c.expected - c.found })),
      inStock: await this.prisma.saleTitle.count({ where: { issuedOn: { not: null }, deliveredOn: null } }), can: { count: can(req.auth, 'sale.title'), witness: can(req.auth, 'sale.confirm') },
    };
  }

  /** QT-15 control point: the monthly count of books in the safe against the system, witnessed by Kế toán Ban. */
  @Post('counts')
  @Need('sale.title')
  async addCount(@Body(body(CountDto)) dto: CountDto, @Req() req: AuthedRequest) {
    const expected = await this.prisma.saleTitle.count({ where: { issuedOn: { not: null, lte: new Date(dto.countedOn) }, OR: [{ deliveredOn: null }, { deliveredOn: { gt: new Date(dto.countedOn) } }] } });
    if (dto.found !== expected && !dto.missing) throw new BadRequestException(`Hệ thống ghi ${expected} sổ trong kho; ghi rõ sổ chênh lệch.`);
    const row = await this.prisma.saleTitleCount.upsert({ where: { month: dto.month }, create: { ...dto, countedOn: new Date(dto.countedOn), expected, missing: dto.missing ?? '', countedById: req.auth.sub }, update: { countedOn: new Date(dto.countedOn), found: dto.found, expected, missing: dto.missing ?? '', countedById: req.auth.sub, witnessId: null, witnessAt: null } });
    return { ...row, countedOn: day(row.countedOn) };
  }

  @Post('counts/:id/witness')
  @Need('sale.confirm')
  async witness(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.saleTitleCount.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy biên bản kiểm kê.');
    if (c.countedById === req.auth.sub) throw new ConflictException('Người kiểm kê không tự chứng kiến.');
    await this.prisma.saleTitleCount.update({ where: { id }, data: { witnessId: req.auth.sub, witnessAt: new Date() } });
    return { ok: true };
  }

  @Delete('counts/:id')
  @Need('sale.title')
  async dropCount(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.saleTitleCount.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy biên bản kiểm kê.');
    if (c.witnessAt) throw new ConflictException('Kế toán Ban đã chứng kiến; không xoá được.');
    await this.prisma.saleTitleCount.delete({ where: { id } });
    return { ok: true };
  }

  /** Units with a signed contract and no pink-book file yet: the picker of «Tạo hồ sơ». */
  @Get('signed-options')
  @Need('sale.view')
  async signedOptions() {
    const have = await this.prisma.saleTitle.findMany({ where: { unitId: { not: null } }, select: { unitId: true } });
    const rows = await this.prisma.saleContract.findMany({ where: { status: 'SIGNED', unitId: { notIn: have.map((t) => t.unitId!) } }, select: { unitId: true, code: true, contractNo: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { signedOn: 'desc' }, take: 500 });
    return rows.map((k) => ({ value: k.unitId, label: `${k.unit.code} · ${k.customer.name} · ${k.contractNo ?? k.code}` }));
  }

  /** SH-01 of the Khối: a file opens only for a unit with a signed contract, filled from the customer and the contract (BR-KD-101). */
  @Post()
  @Need('sale.title')
  async create(@Body(body(CreateTitleDto)) dto: CreateTitleDto, @Req() req: AuthedRequest) {
    const k = await this.signedOf(dto.unitId);
    if (await this.prisma.saleTitle.findUnique({ where: { projectCode_unitCode: { projectCode: k.projectCode, unitCode: k.unit.code } } })) throw new ConflictException(`Căn ${k.unit.code} đã có hồ sơ sổ hồng.`);
    const t = await this.prisma.saleTitle.create({
      data: {
        projectCode: k.projectCode, unitCode: k.unit.code, unitId: dto.unitId, contractId: k.id, customerName: k.customer.name, customerPhone: k.customer.phone, source: 'APP',
        receivedOn: new Date(vnToday()), receivedById: req.auth.sub, search: searchText(k.unit.code, k.customer.name, k.customer.phone), ...this.prefill(k, []),
      },
    });
    return this.one(t.id);
  }

  /** «Lấy lại từ khách hàng / HĐ»: owner, loan and taxable value again from the customer and the latest signed contract. */
  @Post(':id/refill')
  @HttpCode(200)
  @Need('sale.title')
  async refill(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.find(id);
    if (!t.unitId) throw new ConflictException('Hồ sơ lấy từ sổ công nợ, chưa gắn căn trong hệ thống: khai tay.');
    const k = await this.signedOf(t.unitId);
    const fill = this.prefill(k, t.papers as { item: string; received: boolean }[]);
    const fees = titleFees({ ...this.feeInput(t), feeBase: null }, big(k.total));
    await this.prisma.saleTitle.update({ where: { id }, data: { ...fill, contractId: k.id, customerName: k.customer.name, customerPhone: k.customer.phone, feeBase: null, totalFee: fees.total.toString() } });
    return this.one(id);
  }

  /** The Khối's form and step buttons: each step is its date; the step shown is the furthest one entered (BR-KD-102, 104). */
  @Patch(':id')
  @Need('sale.title')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(KhoiTitleDto)) dto: KhoiTitleDto) {
    const t = await this.find(id);
    if (dto.deliveredOn && !t.deliveredOn && !t.finalDebtAt && (await isBan(this.prisma, t.projectCode))) throw new ConflictException('Kế toán Ban chưa xác nhận khách đã thanh toán đợt cuối: chưa xuất sổ khỏi kho.');
    const data: Record<string, unknown> = {};
    for (const k of DATE_KEYS) if (dto[k] !== undefined) data[k] = dto[k] ? new Date(dto[k]) : null;
    for (const k of MONEY_KEYS) if (dto[k] !== undefined) data[k] = dto[k] === null ? null : BigInt(dto[k]);
    for (const k of TEXT_KEYS) if (dto[k] !== undefined) data[k] = dto[k];
    if (dto.receivedById !== undefined) data.receivedById = dto.receivedById;
    if (dto.ownersKind !== undefined) data.ownersKind = dto.ownersKind;
    if (dto.bankLoan !== undefined) data.bankLoan = dto.bankLoan;
    if (dto.feeRate !== undefined) data.feeRate = dto.feeRate;
    if (dto.owner1) data.owner1 = { ...(t.owner1 as object), ...dto.owner1 };
    if (dto.owner2) data.owner2 = { ...(t.owner2 as object), ...dto.owner2 };
    const next = { ...t, ...data } as SaleTitle;
    const kind = caseOf(next.ownersKind, !!(next.owner2 as { name?: string }).name, dto.caseKind ?? t.caseKind);
    const papers = (dto.papers ?? t.papers) as { item: string; received: boolean }[];
    data.caseKind = kind;
    data.papers = kind !== t.caseKind || next.bankLoan !== t.bankLoan ? casePapers(kind, next.bankLoan, papers) : papers;
    if (!next.receivedOn && papers.some((p) => p.received)) data.receivedOn = new Date(vnToday());
    const total = next.contractId ? (await this.prisma.saleContract.findUnique({ where: { id: next.contractId }, select: { total: true } }))?.total : null;
    const fees = titleFees(this.feeInput(next), total ? big(total) : null);
    data.totalFee = fees.total;
    data.feeStatus = feeStatusOf(dto.feeStatus ?? t.feeStatus, next.feePaidOn ? day(next.feePaidOn) : null);
    // Money was kept as bigint to work the fees out; Prisma takes a Decimal column as a string.
    const stored = Object.fromEntries(Object.entries(data).map(([k, x]) => [k, typeof x === 'bigint' ? x.toString() : x]));
    await this.prisma.saleTitle.update({ where: { id }, data: stored as Prisma.SaleTitleUpdateInput });
    return this.one(id);
  }

  /** «Thông báo nộp tiền và nhận sổ hồng»: what is left on the contract plus the registration fee still owed (BR-KD-105). */
  @Get(':id/pay-notice')
  @Need('sale.view')
  async payNotice(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.one(id);
    const d = (v: string | null) => (v ? vnDate(v) : '…');
    const o1 = r.owner1 as { name?: string; title?: string };
    return {
      title: `Thông báo nộp tiền và nhận sổ hồng căn ${r.unitCode}`,
      body: [
        'THÔNG BÁO NỘP TIỀN VÀ NHẬN SỔ HỒNG', '', `Số: ${r.noticeNo || `${r.unitCode}/TBNT`}    Ngày: ${d(r.noticeOn)}`, '',
        `Kính gửi: ${o1.title === 'MS' ? 'Bà' : 'Ông'} ${o1.name || r.customerName}    Căn hộ: ${r.unitCode} · Dự án ${r.projectCode}`, '',
        `Giấy chứng nhận số ${r.issueNo || '…'} của căn hộ đã được cấp. Đề nghị Quý khách nộp các khoản còn phải thu và đến nhận sổ:`,
        `  1. Công nợ hợp đồng mua bán còn phải thu: ${money(BigInt(r.debtLeft))}`, `  2. Lệ phí trước bạ còn phải thu: ${money(BigInt(r.feeLeft))}`, `  Tổng cộng: ${money(BigInt(r.dueLeft))}`, '',
        `Thời gian nhận sổ: từ ngày ${d(r.pickupFrom)} đến ngày ${d(r.pickupTo)}.`, '', 'PHÒNG KINH DOANH',
      ].join('\n'),
    };
  }

  @Get(':id')
  @Need('sale.view')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.saleTitle.findUnique({ where: { id }, include: { batch: { select: { code: true, createdAt: true, investorAt: true, noticeOn: true } } } });
    if (!t) throw new NotFoundException('Không tìm thấy hồ sơ sổ.');
    const owed = await this.owed([t]);
    const totals = await this.totals([t]);
    return { ...this.view(t, t.batch, await this.rules(t.projectCode), await this.seatNames(), vnToday(), { total: totals.get(t.id) ?? null, owed: owed.get(t.id) ?? 0n }), owed: (owed.get(t.id) ?? 0n).toString(), files: await filesOn(this.prisma, 'saletitle', id) };
  }

  /** The contract price after tax, the default taxable value of the registration fee. */
  private async totals(titles: SaleTitle[]) {
    const ids = titles.map((t) => t.contractId).filter((x): x is string => !!x);
    const rows = ids.length ? await this.prisma.saleContract.findMany({ where: { id: { in: ids } }, select: { id: true, total: true } }) : [];
    return new Map(titles.map((t) => [t.id, rows.find((r) => r.id === t.contractId) ? big(rows.find((r) => r.id === t.contractId)!.total) : null]));
  }

  /** What each customer still owes: the app's schedule for a contract signed here, the workbook's balance otherwise. */
  private async owed(titles: SaleTitle[]) {
    const out = new Map<string, bigint>();
    const contracts = titles.filter((t) => t.contractId).map((t) => t.contractId!);
    const sched = contracts.length ? await this.prisma.saleInstallment.groupBy({ by: ['contractId'], where: { contractId: { in: contracts } }, _sum: { amount: true, paidAmount: true } }) : [];
    const ledger = await this.prisma.saleLedgerLine.findMany({ where: { OR: titles.filter((t) => !t.contractId).map((t) => ({ projectCode: t.projectCode, unitCode: t.unitCode, section: 'SPA' })) }, select: { projectCode: true, unitCode: true, remaining: true } });
    for (const t of titles) {
      const s = sched.find((x) => x.contractId === t.contractId);
      out.set(t.id, s ? big(s._sum.amount) - big(s._sum.paidAmount) : big(ledger.find((l) => l.projectCode === t.projectCode && l.unitCode === t.unitCode)?.remaining));
    }
    return out;
  }

  private feeInput(t: SaleTitle) {
    // A just-edited field is still a bigint here, a stored one a Decimal.
    const n = (v: Prisma.Decimal | bigint | null) => (v === null ? null : typeof v === 'bigint' ? v : big(v));
    return { feeBase: n(t.feeBase), feeRate: Number(t.feeRate), feeAmount: n(t.feeAmount), certFee: n(t.certFee), appraisalFee: n(t.appraisalFee) };
  }

  private async signedOf(unitId: string) {
    const k = await this.prisma.saleContract.findFirst({ where: { unitId, status: 'SIGNED' }, orderBy: { signedOn: 'desc' }, include: { unit: { select: { code: true } }, customer: true } });
    if (!k) throw new ConflictException('Căn chưa có hợp đồng mua bán đã ký: chưa lập hồ sơ sổ hồng được.');
    return k;
  }

  private prefill(k: { loanStatus: string | null; customer: { name: string; phone: string; idNo: string; idIssuedOn: Date | null; idIssuedBy: string; birthDate: Date | null; address: string } }, papers: { item: string; received: boolean }[]) {
    const c = k.customer;
    const bankLoan = k.loanStatus === 'YES';
    const caseKind = caseOf('1', false, '');
    return {
      ownersKind: '1', owner1: { name: c.name, birth: day(c.birthDate), idNo: c.idNo, idDate: day(c.idIssuedOn), idPlace: c.idIssuedBy, address: c.address, phone: c.phone }, owner2: {},
      bankLoan, caseKind, papers: casePapers(caseKind, bankLoan, papers),
    };
  }

  private async nextRecord() {
    const head = `BBGS-${vnToday().slice(0, 4)}-`;
    const last = await this.prisma.saleTitle.findFirst({ where: { recordNo: { startsWith: head } }, orderBy: { recordNo: 'desc' }, select: { recordNo: true } });
    return `${head}${String((last ? Number(last.recordNo.slice(head.length)) : 0) + 1).padStart(4, '0')}`;
  }

  private async seatNames() {
    const rows = await this.prisma.position.findMany({ where: { code: { in: ['HOME-BKD-04', 'HOME-BKD-06', 'HOME-BKD-07', 'HOME-ADM-02'] } }, select: { code: true, title: true } });
    return new Map(rows.map((r) => [r.code, r.title]));
  }

  private async rules(projectCode: string): Promise<CareRules> {
    return rulesOf((await settingOf(this.prisma, projectCode)).careRules, CARE_RULES);
  }

  private link = (id: string) => `/so-do/lo/${id}`;

  private async find(id: string) {
    const t = await this.prisma.saleTitle.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy hồ sơ sổ.');
    return t;
  }

  private async findBatch(id: string) {
    const b = await this.prisma.saleTitleBatch.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy lô hồ sơ.');
    return b;
  }

  private view(t: SaleTitle, b: Batch | null, rules: CareRules, seats: Map<string, string>, today: string, sums: { total: bigint | null; owed: bigint }) {
    const fees = titleFees(this.feeInput(t), sums.total);
    const feeLeft = t.feeStatus === 'EXEMPT' ? 0n : (fees.amount ?? 0n) - (t.feeGot === null ? 0n : big(t.feeGot));
    const k = khoiStep(t);
    const s2 = (v: Prisma.Decimal | bigint | null) => (v === null ? null : v.toString());
    const s = titleStep({
      category: t.category, batchId: t.batchId, papersDueOn: day(t.papersDueOn), papersDoneOn: day(t.papersDoneOn), debtAt: iso(t.debtAt), checkedAt: iso(t.checkedAt), submittedOn: day(t.submittedOn),
      appointmentOn: day(t.appointmentOn), returnedOn: day(t.returnedOn), fixBy: day(t.fixBy), issuedOn: day(t.issuedOn), finalDebtAt: iso(t.finalDebtAt), noticeOn: day(t.noticeOn), deliveredOn: day(t.deliveredOn),
    }, b && { createdAt: b.createdAt.toISOString(), investorAt: iso(b.investorAt), noticeOn: day(b.noticeOn) }, rules);
    return {
      id: t.id, projectCode: t.projectCode, unitCode: t.unitCode, unitId: t.unitId, contractId: t.contractId, customerName: t.customerName, customerPhone: t.customerPhone, source: t.source,
      category: t.category, categoryLabel: TITLE_CATEGORY[t.category], batchId: t.batchId, batchCode: (b as { code?: string } | null)?.code ?? null, papers: t.papers, papersDueOn: day(t.papersDueOn), papersDoneOn: day(t.papersDoneOn),
      papersById: t.papersById, debtAt: t.debtAt, taxAmount: t.taxAmount?.toString() ?? null, taxNote: t.taxNote, checkedAt: t.checkedAt, submittedOn: day(t.submittedOn), receiptNo: t.receiptNo, appointmentOn: day(t.appointmentOn),
      returnedOn: day(t.returnedOn), returnKind: t.returnKind, returnKindLabel: RETURN_KINDS[t.returnKind] ?? '', returnReason: t.returnReason, fixBy: day(t.fixBy), returns: t.returns, issuedOn: day(t.issuedOn), issueNo: t.issueNo, bookNo: t.bookNo,
      finalDebtAt: t.finalDebtAt, noticeOn: day(t.noticeOn), deliveredOn: day(t.deliveredOn), recipient: t.recipient, proxy: t.proxy, recordNo: t.recordNo,
      step: s.step, stepLabel: s.label, seat: s.seat ? seats.get(s.seat) ?? '' : '', dueOn: s.dueOn, late: !!s.dueOn && s.dueOn < today,
      khoiStep: k, khoiStepLabel: KHOI_STEPS[k - 1]!, receivedOn: day(t.receivedOn), receivedById: t.receivedById, ownersKind: t.ownersKind, owner1: t.owner1, owner2: t.owner2, bankLoan: t.bankLoan,
      caseKind: t.caseKind, caseLabel: CASE_KINDS[t.caseKind] ?? '', supplementNote: t.supplementNote, deptOn: day(t.deptOn), deptTo: t.deptTo, deptNote: t.deptNote, agency: t.agency, certDate: day(t.certDate),
      feeStatus: t.feeStatus, feeStatusLabel: FEE_STATUS[t.feeStatus] ?? t.feeStatus, feeBase: s2(t.feeBase), feeBaseShown: s2(fees.base), feeRate: Number(t.feeRate), feeAmount: s2(t.feeAmount), feeAmountShown: s2(fees.amount),
      certFee: s2(t.certFee), appraisalFee: s2(t.appraisalFee), totalFee: fees.total.toString(), feePaidOn: day(t.feePaidOn), feeNote: t.feeNote, backOn: day(t.backOn), backFrom: t.backFrom, backNote: t.backNote,
      noticeNo: t.noticeNo, pickupFrom: day(t.pickupFrom), pickupTo: day(t.pickupTo), feeGot: s2(t.feeGot), feeGotOn: day(t.feeGotOn), noticeNote: t.noticeNote, deliveredNote: t.deliveredNote,
      debtLeft: sums.owed.toString(), feeLeft: feeLeft.toString(), dueLeft: (sums.owed + feeLeft).toString(),
    };
  }
}
