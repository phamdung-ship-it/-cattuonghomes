import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, fold, searchText, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import { blockers, moneyOf, remaining } from '../contracts/money';
import type { Contract, Prisma, SpendKind, SpendRequest, SpendStatus } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { LIVE_SPEND, usageOf } from './budgets';
import { isLoanOut, MONTH_LINE, OUT_GROUP } from './plans';
import { cashGroups, checkCashGroup, payRuleOf, STRAIGHT_RULES } from './cash-groups';
import { addMonths, BUDGET_WARN, fiscalYearOf, SETTLE_DAYS, slaDue } from './rules';
import { amountOf, dateOf, readRows } from './sheets';
import { assertOpen } from './close';
import { banWide } from '../sale/ban-rules';
import { nextNumber } from '../common/codes';

const KINDS: SpendKind[] = ['CONTRACT_PAYMENT', 'ADVANCE', 'SETTLEMENT', 'EXPENSE'];
const STATUSES: SpendStatus[] = ['DRAFT', 'IN_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPORTED', 'PAID_PART', 'PAID'];
/** Approved and not yet fully paid: what finance still has to pay. */
export const PAYABLE: SpendStatus[] = ['APPROVED', 'EXPORTED', 'PAID_PART'];
/** Approval matrix rules (Quy chế tài chính Điều 4) a spend request goes through; the engine picks the levels by amount. */
export const SPEND_RULES = ['PAYMENT', 'ADVANCE', 'ADMIN_EXPENSE', 'MARKETING', 'OVER_BUDGET', 'SPEND_BAN', 'SPEND_BAN_OVER'] as const;
const SPEND_REF = 'SPEND/';
/** Columns of the spend sheet, in the order the export writes them. */
export const IMPORT_COLUMNS = ['Mã phiếu', 'Loại', 'Dự án', 'Dòng ngân sách', 'Người nhận', 'Tài khoản nhận', 'Nội dung', 'Số tiền', 'Ngày cần chi'];
/** Optional, so sheets made before it still load: the legal entity of a row the project does not decide (its code, e.g. CT). */
export const ENTITY_COLUMN = 'Pháp nhân';
/** The status cards over the list, as the old «Đề xuất chi» screen had them. */
type Chip = 'draft' | 'control' | 'approval' | 'payable' | 'rejected';
// The cards of the Khối's «Đề xuất chi»: «Chờ kiểm soát» and «Chờ duyệt» split the requests in approval by the step they wait on.
const CHIPS: Record<Chip, SpendStatus[]> = { draft: ['DRAFT'], control: ['IN_APPROVAL'], approval: ['IN_APPROVAL'], payable: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'], rejected: ['REJECTED', 'CANCELLED'] };

class SpendFields {
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  @IsOptional() @IsUUID() budgetLineId?: string | null;
  @IsOptional() @IsUUID() planLineId?: string | null;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) payee?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) bankAccount?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(1, 2000) purpose?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string;
  /** «Nhóm chi»; a request on a plan line takes the line's. */
  // free text: a name from the cash-flow group catalogue, checked against it by checkCashGroup.
  @IsOptional() @Transform(trim) @IsString() @Length(1, 120) category?: string | null;
  @IsOptional() @IsIn(['', 'P1', 'P2', 'P3']) priority?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) invoiceNo?: string;
}

class CreateSpend extends SpendFields {
  @IsIn(KINDS) kind!: SpendKind;
  @IsOptional() @IsUUID() contractId?: string;
  @IsOptional() @IsUUID() paymentClaimId?: string;
  @IsOptional() @IsUUID() advanceId?: string;
}

class BulkDto {
  @IsIn(['SUBMIT', 'CONTROL', 'APPROVE']) action!: 'SUBMIT' | 'CONTROL' | 'APPROVE';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids!: string[];
}

class DecideDto {
  /** HTQT's three answers at control and approval: pass (optionally for less), send back to fix, turn down. */
  @IsIn(['APPROVE', 'RETURN', 'REJECT']) action!: 'APPROVE' | 'RETURN' | 'REJECT';
  @IsOptional() @IsNumberString({ no_symbols: true }) approvedAmount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

class IdsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @IsUUID('all', { each: true }) ids!: string[];
}

class FromPlanDto {
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
}

class EditPaymentDto {
  @IsOptional() @IsDateString({ strict: true }) paidOn?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 100) account?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) counterparty?: string;
}

class SubmitDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) overReason?: string;
  /** QT-13 (a), Ban lines: approved by the Giám đốc Ban by phone that day; the papers may follow. */
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsOptional() @IsDateString({ strict: true }) phoneApprovedOn?: string;
  /** L24 02/12: some costs get their invoice only after payment (LPTB, utilities), so missing papers warn, not block. */
  @IsOptional() @IsBoolean() withoutPapers?: boolean;
}

class PayDto {
  @IsDateString({ strict: true }) paidOn!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) voucherNo?: string;
  /** «Tài khoản chi», required as in the Khối's app; a bank order fills it from the order. */
  @Transform(trim) @IsString() @Length(1, 100, { message: 'Chọn tài khoản chi.' }) account!: string;
  @IsOptional() @IsUUID() creditLimitId?: string;
  @IsOptional() @IsUUID() termLoanId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) drawdownNo?: string;
  /** Who the money went to when it is not the request's payee (HTQT paid one request to several people). */
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) counterparty?: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
/** Sent and not yet paid in full past the time limit of QT-TC-02/03. */
export const slaLate = (s: Pick<SpendRequest, 'kind' | 'submittedAt' | 'status'>, today: string) => ['IN_APPROVAL', ...PAYABLE].includes(s.status) && (slaDue(s.kind, s.submittedAt) ?? '9999') < today;
const SETTLED: SpendStatus[] = ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'];
/** What a request may be paid up to: the approved amount when control or the approver lowered it. */
export const targetOf = (s: Pick<SpendRequest, 'amount' | 'approvedAmount'>) => big(s.approvedAmount ?? s.amount);

export async function nextSpendCode(prisma: PrismaService) {
  const year = vnDay(new Date()).slice(0, 4);
  const last = await prisma.spendRequest.findFirst({ where: { code: { startsWith: `DNC-${year}-` } }, orderBy: { code: 'desc' }, select: { code: true } });
  return `DNC-${year}-${String(nextNumber(last, `DNC-${year}-`)).padStart(4, '0')}`;
}

/** One payment out of a request, inside the caller's transaction; the bank order writes its lines through here too. */
export async function payOut(tx: Prisma.TransactionClient, s: SpendRequest, dto: { paidOn: string; amount: string; voucherNo?: string; account?: string; creditLimitId?: string; termLoanId?: string; drawdownNo?: string; counterparty?: string }, userId: string) {
  const rule = await payRuleOf(tx, s.category);
  // HTQT: a «Công việc» request is paid while it still waits on control or approval.
  if (!PAYABLE.includes(s.status) && !(rule === 'WORK' && s.status === 'IN_APPROVAL')) throw new ConflictException(`${s.code}: chỉ ghi chi cho đề nghị đã duyệt và chưa chi đủ.`);
  const amount = BigInt(dto.amount);
  const left = await payRoom(tx, s, rule);
  if (amount <= 0n || amount > left) throw new BadRequestException(`${s.code}: số chi phải lớn hơn 0 và không quá ${left.toLocaleString('vi-VN')} đ còn được chi.`);
  if (dto.paidOn > vnDay(new Date())) throw new BadRequestException('Ngày chi không được sau hôm nay.');
  await assertOpen(tx, dto.paidOn);
  if (s.contractId) {
    const c = await tx.contract.update({ where: { id: s.contractId }, data: { paid: { increment: dto.amount } } });
    const errors = blockers(moneyOf(c));
    if (errors.length) throw new ConflictException(errors.join(' '));
  }
  const loan = await loanRepayment(tx, s, dto);
  await tx.spendPayment.create({ data: { requestId: s.id, paidOn: new Date(dto.paidOn), amount: dto.amount, voucherNo: dto.voucherNo ?? '', account: dto.account ?? '', counterparty: dto.counterparty ?? '', ...loan, createdById: userId } });
  const paid = big(s.paidAmount) + amount;
  if (s.status === 'IN_APPROVAL') return tx.spendRequest.update({ where: { id: s.id }, data: { paidAmount: paid.toString() } });
  return tx.spendRequest.update({ where: { id: s.id }, data: { paidAmount: paid.toString(), status: paid >= targetOf(s) ? 'PAID' : 'PAID_PART' } });
}

/**
 * How much more may go out on a request. Operating, tax and loan-principal requests on a plan line may pass their own
 * amount as long as the plan line's approved amount is not passed (HTQT canExceedPaymentTarget); others stop at it.
 */
export async function payRoom(tx: Prisma.TransactionClient, s: SpendRequest, rule: string | null) {
  const own = targetOf(s) - big(s.paidAmount);
  if (!s.planLineId || !rule || !STRAIGHT_RULES.includes(rule)) return own;
  const line = await tx.cashPlanLine.findUnique({ where: { id: s.planLineId }, select: { amount: true, approvedAmount: true } });
  if (!line) return own;
  const paid = await tx.spendPayment.aggregate({ where: { request: { planLineId: s.planLineId } }, _sum: { amount: true } });
  const lineLeft = big(line.approvedAmount ?? line.amount) - big(paid._sum.amount);
  return lineLeft > own ? lineLeft : own;
}

/**
 * A payment of the plan's loan repayment group names the loan, as in the Khối's app: a credit line and its receipt
 * («khế ước»), whose repayment is written on the line, or a term loan contract.
 */
async function loanRepayment(tx: Prisma.TransactionClient, s: SpendRequest, dto: { paidOn: string; amount: string; creditLimitId?: string; termLoanId?: string; drawdownNo?: string }) {
  const line = s.planLineId ? await tx.cashPlanLine.findUnique({ where: { id: s.planLineId }, select: { category: true } }) : null;
  if (!isLoanOut(line?.category)) return {};
  if (dto.creditLimitId) {
    if (!dto.drawdownNo) throw new BadRequestException('Khoản trả nợ vay theo hạn mức bắt buộc chọn số khế ước.');
    const limit = await tx.creditLimit.findUnique({ where: { id: dto.creditLimitId }, include: { loans: true } });
    if (!limit) throw new NotFoundException('Không tìm thấy hợp đồng hạn mức.');
    const left = limit.loans.filter((t) => t.receiptNo === dto.drawdownNo).reduce((v, t) => (t.kind === 'DRAW' ? v + big(t.amount) : v - big(t.amount)), 0n);
    if (!limit.loans.some((t) => t.kind === 'DRAW' && t.receiptNo === dto.drawdownNo)) throw new BadRequestException(`Không có khế ước ${dto.drawdownNo} trong hạn mức này.`);
    if (BigInt(dto.amount) > left) throw new BadRequestException(`Khế ước ${dto.drawdownNo} chỉ còn nợ ${left.toLocaleString('vi-VN')} đ.`);
    const repay = await tx.loanTransaction.create({ data: { limitId: limit.id, kind: 'REPAY', on: new Date(dto.paidOn), receiptNo: dto.drawdownNo, amount: dto.amount, projectCode: s.projectCode, note: `${s.code} · ${s.purpose}`.slice(0, 1000) } });
    return { creditLimitId: limit.id, drawdownNo: dto.drawdownNo, loanTransactionId: repay.id };
  }
  if (!dto.termLoanId) throw new BadRequestException('Khoản trả nợ vay bắt buộc chọn hợp đồng hạn mức và khế ước, hoặc hợp đồng vay trung dài hạn.');
  if (!(await tx.termLoan.count({ where: { id: dto.termLoanId } }))) throw new NotFoundException('Không tìm thấy hợp đồng vay.');
  return { termLoanId: dto.termLoanId, drawdownNo: dto.drawdownNo ?? '' };
}

/** The preparer, finance, and whoever holds a step of its approval («Mở hồ sơ gốc») read a request; nobody else. */
export async function mayReadSpend(prisma: PrismaService, s: Pick<SpendRequest, 'createdById' | 'approvalRequestId'>, auth: AuthedRequest['auth']) {
  if (s.createdById === auth.sub || can(auth, 'fin.view', 'fin.pay')) return;
  const approver = !!s.approvalRequestId && (await prisma.approvalStep.count({ where: { requestId: s.approvalRequestId, OR: [{ positionCode: { in: auth.positions } }, { decidedById: auth.sub }] } })) > 0;
  if (!approver) throw new ForbiddenException('Bạn chỉ xem được đề nghị của mình.');
}

/** Điều 18: an advance still open blocks the next one; it closes once its settlement is approved. */
export async function openAdvanceOf(prisma: PrismaService, userId: string, except?: string): Promise<SpendRequest | null> {
  const advances = await prisma.spendRequest.findMany({ where: { createdById: userId, kind: 'ADVANCE', status: { in: LIVE_SPEND }, ...(except && { id: { not: except } }) }, orderBy: { createdAt: 'asc' } });
  for (const a of advances) {
    if (!(await prisma.spendRequest.count({ where: { advanceId: a.id, kind: 'SETTLEMENT', status: { in: SETTLED } } }))) return a;
  }
  return null;
}

/** FI-02: one flow for every outgoing payment: drafted with its papers, checked against budget, approved by the matrix, paid, sent to MISA. */
type PlanAsk = { id?: string; planLineId: string | null; amount: string | { toFixed(n: number): string } };

@Controller('finance/spends')
export class SpendsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    for (const rule of SPEND_RULES) {
      approvals.onApproved(rule, async (r) => {
        if (!r.docRef.startsWith(SPEND_REF)) return;
        await this.prisma.spendRequest.updateMany({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' }, data: { status: 'APPROVED' } });
        const s = await this.prisma.spendRequest.findFirst({ where: { approvalRequestId: r.id } });
        if (s) await this.tell(s, await this.notifications.holdersWith('fin.pay'), 'đã duyệt, chờ chi');
      });
    }
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    await this.release();
    const all = can(req.auth, 'fin.view', 'fin.pay');
    const month = typeof q.month === 'string' && /^\d{4}-\d{2}$/.test(q.month) ? q.month : null;
    // Without the finance right a person still sees what waits on their seat or what they decided (QA 02/12: a head
    // in the chain saw an empty list and could only reach the request through the approval box).
    const asked = all ? [] : (await this.prisma.approvalStep.findMany({
      where: { OR: [{ status: 'PENDING', positionCode: { in: req.auth.positions } }, { decidedById: req.auth.sub }] }, select: { requestId: true },
    })).map((x) => x.requestId);
    const base: Prisma.SpendRequestWhereInput = {
      ...(q.mine === 'true' ? { createdById: req.auth.sub } : !all ? { AND: [{ OR: [{ createdById: req.auth.sub }, { approvalRequestId: { in: asked } }] }] } : {}),
      ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }),
      ...(listParam(q.kind, KINDS) && { kind: { in: listParam(q.kind, KINDS) } }),
      ...(q.project && { projectCode: q.project === '-' ? null : q.project }),
      ...(q.entity && { entityCode: q.entity === '-' ? null : q.entity }),
      ...(month && { dueOn: { gte: new Date(`${month}-01`), lt: new Date(`${addMonths(month, 1)}-01`) } }),
    };
    const chip = typeof q.chip === 'string' && q.chip in CHIPS ? (q.chip as Chip) : null;
    const atControl = await this.atControl();
    const stage = (c: Chip): Prisma.SpendRequestWhereInput => (c === 'control' ? { approvalRequestId: { in: atControl } } : c === 'approval' ? { OR: [{ approvalRequestId: null }, { approvalRequestId: { notIn: atControl } }] } : {});
    const where: Prisma.SpendRequestWhereInput = { ...base, ...(chip ? { status: { in: CHIPS[chip] }, ...stage(chip) } : listParam(q.status, STATUSES) && { status: { in: listParam(q.status, STATUSES) } }) };
    const [page, groups, sums] = await Promise.all([
      paged(this.prisma.spendRequest.findMany({ where, ...pageArgs(q, ['code', 'dueOn', 'amount', 'createdAt'], 'createdAt:desc') }), this.prisma.spendRequest.count({ where })),
      this.prisma.spendRequest.groupBy({ by: ['status'], where: base, _count: true, _sum: { amount: true } }),
      this.prisma.spendRequest.aggregate({ where, _sum: { amount: true, paidAmount: true } }),
    ]);
    const people = await this.names(page.items.map((s) => s.createdById));
    const settled = await this.settled(page.items);
    const waiting = await Promise.all(page.items.map((s) => (s.status === 'IN_APPROVAL' ? this.approvals.waitingOn(s.approvalRequestId, req.auth.sub, req.auth.positions) : null)));
    const open = await this.prisma.spendRequest.findMany({ where: { ...base, status: { in: ['IN_APPROVAL', ...PAYABLE] } }, select: { kind: true, submittedAt: true, status: true } });
    const lineIds = [...new Set(page.items.map((s) => s.budgetLineId).filter((x): x is string => !!x))];
    const lineName = new Map((await this.prisma.budgetLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
    const inApproval = await this.prisma.spendRequest.findMany({ where: { ...base, status: 'IN_APPROVAL' }, select: { approvalRequestId: true, amount: true } });
    const control = inApproval.filter((s) => s.approvalRequestId && atControl.includes(s.approvalRequestId));
    const chips = Object.fromEntries((Object.keys(CHIPS) as Chip[]).map((c) => {
      if (c === 'control' || c === 'approval') {
        const xs = c === 'control' ? control : inApproval.filter((s) => !control.includes(s));
        return [c, { count: xs.length, amount: xs.reduce((n, s) => n + big(s.amount), 0n).toString() }];
      }
      const gs = groups.filter((g) => CHIPS[c].includes(g.status));
      return [c, { count: gs.reduce((n, g) => n + g._count, 0), amount: gs.reduce((n, g) => n + big(g._sum.amount), 0n).toString() }];
    }));
    const entityOf = new Map((await this.prisma.legalEntity.findMany({ where: { code: { in: [...new Set(page.items.map((s) => s.entityCode).filter((x): x is string => !!x))] } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return {
      ...page, items: page.items.map((s, i) => ({ ...this.view(s, people, settled, req.auth.sub), entity: s.entityCode ? entityOf.get(s.entityCode) ?? s.entityCode : null, budgetLine: s.budgetLineId ? lineName.get(s.budgetLineId) ?? '' : '', waiting: waiting[i] })), canPay: can(req.auth, 'fin.pay'), chips, slaLate: open.filter((s) => slaLate(s, vnDay(new Date()))).length,
      totals: { amount: big(sums._sum.amount).toString(), paid: big(sums._sum.paidAmount).toString() },
    };
  }

  /** The sheet people fill offline: same columns as the export, so a downloaded list can be fixed and loaded back. */
  @Get('template.xlsx')
  @UseGuards(AccessTokenGuard)
  async template(@Res() res: Response) {
    const [projects, lines] = await Promise.all([
      this.prisma.project.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } }),
      this.prisma.budgetLine.findMany({ where: { approvedAt: { not: null } }, orderBy: [{ projectCode: 'asc' }, { name: 'asc' }], select: { projectCode: true, name: true } }),
    ]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Đề nghị chi');
    ws.columns = [...IMPORT_COLUMNS, ENTITY_COLUMN].map((header) => ({ header, width: header === 'Nội dung' ? 50 : 22 }));
    ws.getRow(1).font = { bold: true };
    ws.addRow(['', 'Chi phí', projects[0]?.code ?? 'Chung', lines[0]?.name ?? '', 'Công ty TNHH Ví dụ', '0451 0006 7788 · Vietcombank', 'In ấn hồ sơ nghiệm thu', 8500000, vnDay(new Date()).split('-').reverse().join('/')]);
    const list = wb.addWorksheet('Danh mục');
    list.addRow(['Loại', 'Dự án', 'Tên dự án', 'Dòng ngân sách (dự án)']).font = { bold: true };
    const kinds = ['Chi phí', 'Tạm ứng'];
    for (let i = 0; i < Math.max(kinds.length, projects.length, lines.length); i++) list.addRow([kinds[i] ?? '', projects[i]?.code ?? (i === projects.length ? 'Chung' : ''), projects[i]?.name ?? '', lines[i] ? `${lines[i]!.name} (${lines[i]!.projectCode ?? 'Chung'})` : '']);
    list.columns.forEach((c) => (c.width = 30));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-de-nghi-chi.xlsx')}`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /**
   * HTQT's daily way of raising spend requests: a sheet of rows. Every row is checked first and nothing is written
   * while one is wrong; a row with «Mã phiếu» updates the person's own draft, a blank one makes a new draft.
   */
  @Post('import')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async import(@UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp .xlsx theo mẫu.');
    let rows: Record<string, string>[];
    try { rows = await readRows(upload.buffer); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    rows = rows.filter((r) => Object.values(r).some((v) => v.trim()));
    if (!rows.length) throw new BadRequestException('Tệp chưa có dòng nào.');
    const missing = IMPORT_COLUMNS.filter((c) => !(c.toLowerCase() in rows[0]!));
    if (missing.length) throw new BadRequestException(`Tệp thiếu cột: ${missing.join(', ')}. Hãy tải mẫu.`);
    const projects = new Set((await this.prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
    const lines = await this.prisma.budgetLine.findMany({ where: { approvedAt: { not: null } }, select: { id: true, name: true, projectCode: true } });
    const errors: { row: number; message: string }[] = [];
    const plans: { row: number; id: string | null; dto: CreateSpend }[] = [];
    for (const [i, r] of rows.entries()) {
      const at = i + 2;
      const get = (c: string) => (r[c.toLowerCase()] ?? '').trim();
      const kind = ({ 'chi phí': 'EXPENSE', 'tạm ứng': 'ADVANCE' } as Record<string, SpendKind>)[get('Loại').toLowerCase()];
      const projectRaw = get('Dự án');
      const projectCode = !projectRaw || /^chung$/i.test(projectRaw) ? null : projectRaw.split(' ')[0]!;
      const amount = amountOf(get('Số tiền'));
      const dueOn = dateOf(get('Ngày cần chi'));
      const lineName = get('Dòng ngân sách').replace(/\s*\([^)]*\)\s*$/, '');
      const line = lineName ? lines.find((l) => l.name.toLowerCase() === lineName.toLowerCase() && (l.projectCode ?? null) === projectCode) : null;
      const problems = [
        !kind && 'Loại phải là «Chi phí» hoặc «Tạm ứng»',
        projectCode && !projects.has(projectCode) && `không có dự án ${projectCode}`,
        lineName && !line && `không thấy dòng ngân sách đã duyệt «${lineName}» của ${projectCode ?? 'chi phí chung'}`,
        !get('Người nhận') && 'thiếu người nhận',
        !get('Nội dung') && 'thiếu nội dung',
        (!amount || BigInt(amount) <= 0n) && 'số tiền không hợp lệ',
        !dueOn && 'ngày cần chi phải là dd/mm/yyyy',
      ].filter(Boolean) as string[];
      let id: string | null = null;
      const code = get('Mã phiếu');
      if (code) {
        const cur = await this.prisma.spendRequest.findUnique({ where: { code }, select: { id: true, status: true, createdById: true } });
        if (!cur) problems.push(`không có phiếu ${code}`);
        else if (cur.createdById !== req.auth.sub || cur.status !== 'DRAFT') problems.push(`phiếu ${code} không phải nháp của bạn, không sửa từ tệp được`);
        else id = cur.id;
      }
      if (problems.length) errors.push({ row: at, message: problems.join('; ') });
      else plans.push({ row: at, id, dto: { kind: kind!, projectCode, entityCode: get(ENTITY_COLUMN) || null, budgetLineId: line?.id ?? null, payee: get('Người nhận'), bankAccount: get('Tài khoản nhận'), purpose: get('Nội dung'), amount: amount!, dueOn: dueOn! } });
    }
    if (errors.length) return { created: 0, updated: 0, errors };
    let created = 0;
    let updated = 0;
    for (const p of plans) {
      try {
        if (p.id) { await this.update(p.id, p.dto, req); updated++; } else { await this.create(p.dto, req); created++; }
      } catch (e) {
        errors.push({ row: p.row, message: (e as Error).message });
      }
    }
    return { created, updated, errors };
  }

  /** The budget panel of the form: where the line stands before and after this request (Điều 6). */
  @Get('budget-check')
  @UseGuards(AccessTokenGuard)
  async budgetCheck(@Query('line') lineId: string | undefined, @Query('amount') amount: string | undefined, @Query('except') except: string | undefined) {
    if (!lineId || !/^[0-9a-f-]{36}$/i.test(lineId)) throw new BadRequestException('Chọn dòng ngân sách.');
    const line = await this.prisma.budgetLine.findUnique({ where: { id: lineId } });
    if (!line) throw new NotFoundException('Không tìm thấy dòng ngân sách.');
    const u = (await usageOf(this.prisma, [line], except && /^[0-9a-f-]{36}$/i.test(except) ? except : undefined)).get(line.id)!;
    const add = amount && /^\d+$/.test(amount) ? BigInt(amount) : 0n;
    const total = big(line.amount), after = u.committed + add;
    return {
      name: line.name, amount: total.toString(), used: u.committed.toString(), left: (total - u.committed).toString(), request: add.toString(), after: (total - after).toString(),
      ratio: total ? Number(after) / Number(total) : null, state: after > total ? 'over' : total && Number(after) / Number(total) >= BUDGET_WARN ? 'warn' : 'ok',
    };
  }

  /** What the form can link to: budget lines, contracts and approved claims of the project, the person's open advances. */
  @Get('options')
  @UseGuards(AccessTokenGuard)
  async options(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const year = fiscalYearOf(vnDay(new Date()));
    const month = vnDay(new Date()).slice(0, 7);
    const [planLines, lines, contracts, claims, advances, partners, past] = await Promise.all([
      this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, direction: 'OUT', approvedAt: { not: null }, month: { gte: addMonths(month, -1), lte: addMonths(month, 1) } }, orderBy: [{ month: 'asc' }, { category: 'asc' }] }),
      this.prisma.budgetLine.findMany({
        where: { OR: [...(project ? [{ scope: 'PROJECT' as const, projectCode: project }] : []), { scope: 'OPERATING', fiscalYear: year }, ...(can(req.auth, 'sale.view') ? [{ scope: 'BAN' as const, fiscalYear: Number(vnDay(new Date()).slice(0, 4)) }] : [])], approvedAt: { not: null } },
        orderBy: [{ scope: 'asc' }, { sortOrder: 'asc' }],
      }),
      project ? this.prisma.contract.findMany({ where: { projectCode: project, status: { in: ['ACTIVE', 'SUSPENDED'] }, number: { not: null } }, select: { id: true, number: true, name: true, contractor: true, lotCode: true }, orderBy: { number: 'asc' } }) : [],
      project ? this.prisma.paymentClaim.findMany({ where: { status: 'APPROVED', contract: { projectCode: project } }, include: { contract: { select: { number: true, contractor: true } } } }) : [],
      this.prisma.spendRequest.findMany({ where: { createdById: req.auth.sub, kind: 'ADVANCE', status: { in: SETTLED } }, select: { id: true, code: true, amount: true, purpose: true } }),
      this.prisma.partner.findMany({ select: { name: true, bank: true, accountNo: true, branch: true }, orderBy: { name: 'asc' } }),
      this.prisma.spendRequest.findMany({ where: { payee: { not: '' } }, select: { payee: true, bankAccount: true }, orderBy: { createdAt: 'desc' }, take: 500 }),
    ]);
    const taken = new Set((await this.prisma.spendRequest.findMany({ where: { paymentClaimId: { in: claims.map((c) => c.id) }, status: { notIn: ['REJECTED', 'CANCELLED'] } }, select: { paymentClaimId: true } })).map((s) => s.paymentClaimId));
    const used = await this.planUsed(planLines.map((l) => l.id));
    const projectEntity = project ? (await this.prisma.project.findUnique({ where: { code: project }, select: { investorCode: true } }))?.investorCode ?? null : null;
    return {
      projectEntity, groups: await cashGroups(this.prisma, 'OUT'),
      planLines: planLines.map((l) => ({ id: l.id, month: l.month, category: l.category, counterparty: l.counterparty, note: l.note, projectCode: l.projectCode, entityCode: l.entityCode, expectedOn: day(l.expectedOn), total: big(l.approvedAmount ?? l.amount).toString(), used: (used.get(l.id) ?? 0n).toString(), left: (big(l.approvedAmount ?? l.amount) - (used.get(l.id) ?? 0n)).toString() })),
      lines: lines.map((l) => ({ id: l.id, label: l.scope === 'PROJECT' ? `${l.lotCode ? `${l.lotCode} · ` : ''}${l.name}` : l.scope === 'BAN' ? `Ban Dự án Kinh doanh · ${l.category} · ${l.name}` : `${l.departmentCode} · ${l.category} · ${l.name}`, scope: l.scope })),
      contracts: contracts.map((c) => ({ id: c.id, label: `${c.lotCode ? `${c.lotCode} · ` : ''}${c.number} · ${c.contractor}`, contractor: c.contractor })),
      claims: claims.filter((c) => !taken.has(c.id)).map((c) => ({ id: c.id, contractId: c.contractId, label: `Đợt ${c.number} · ${c.contract.number} · ${c.contract.contractor}`, amount: c.requested.toFixed(0), payee: c.contract.contractor })),
      advances: advances.map((a) => ({ id: a.id, label: `${a.code} · ${a.purpose}`, amount: a.amount.toFixed(0) })),
      // Partners with their account, then people paid before with the account used last; picked, not typed again.
      payees: [...new Map([
        ...past.reverse().map((p) => [p.payee, p.bankAccount] as const),
        ...partners.map((p) => [p.name, [p.accountNo, p.bank, p.branch].filter(Boolean).join(' · ')] as const),
      ]).entries()].map(([name, account]) => ({ name, account })),
    };
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.release();
    const s = await this.find(id, req);
    const planLine = s.planLineId ? await this.prisma.cashPlanLine.findUnique({ where: { id: s.planLineId }, select: { id: true, month: true, category: true, note: true } }) : null;
    const [payments, line, advance, approval, files] = await Promise.all([
      this.prisma.spendPayment.findMany({ where: { requestId: id }, orderBy: { paidOn: 'asc' } }),
      s.budgetLineId ? this.prisma.budgetLine.findUnique({ where: { id: s.budgetLineId } }) : null,
      s.advanceId ? this.prisma.spendRequest.findUnique({ where: { id: s.advanceId }, select: { code: true, amount: true, paidAmount: true } }) : null,
      s.approvalRequestId ? this.prisma.approvalRequest.findUnique({ where: { id: s.approvalRequestId }, include: { steps: { orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } } } }) : null,
      this.prisma.storedFile.count({ where: { ownerType: 'spend', ownerId: id, deletedAt: null, latest: true } }),
    ]);
    const usage = line ? (await usageOf(this.prisma, [line])).get(line.id)! : null;
    const mine = s.createdById === req.auth.sub;
    const deciding = s.status === 'IN_APPROVAL' && (await this.approvals.waitingOn(s.approvalRequestId, req.auth.sub, req.auth.positions))?.canDecide;
    return {
      ...this.view(s, await this.names([s.createdById]), await this.settled([s])),
      files, planLine, loanRepay: isLoanOut(planLine?.category), entityName: s.entityCode ? (await this.prisma.legalEntity.findUnique({ where: { code: s.entityCode }, select: { name: true } }))?.name ?? s.entityCode : null,
      line: line && usage ? { id: line.id, name: line.name, scope: line.scope, amount: line.amount.toFixed(0), committed: usage.committed.toString(), spent: usage.spent.toString(), used: usage.used, state: usage.state } : null,
      advance: advance && { code: advance.code, amount: advance.amount.toFixed(0), paid: advance.paidAmount.toFixed(0) },
      approval: approval && { id: approval.id, status: approval.status, steps: approval.steps },
      payments: payments.map((p) => ({ id: p.id, paidOn: day(p.paidOn), amount: p.amount.toFixed(0), voucherNo: p.voucherNo, account: p.account, counterparty: p.counterparty })),
      canDecide: !!deciding, canEdit: (mine && s.status === 'DRAFT') || !!deciding,
      canDelete: big(s.paidAmount) === 0n && ((['DRAFT', 'REJECTED', 'CANCELLED'].includes(s.status) && (mine || can(req.auth, 'fin.pay'))) || !!deciding),
      // A «Công việc» request paid while in approval: nothing left to pay, and money out cannot be withdrawn.
      canCancel: mine && (s.status === 'DRAFT' || s.status === 'IN_APPROVAL') && big(s.paidAmount) === 0n,
      canPay: can(req.auth, 'fin.pay') && big(s.paidAmount) < targetOf(s) && (PAYABLE.includes(s.status) || (s.status === 'IN_APPROVAL' && (await payRuleOf(this.prisma, s.category)) === 'WORK')),
      canEditPayments: can(req.auth, 'fin.pay'),
    };
  }

  @Post()
  @UseGuards(AccessTokenGuard)
  async create(@Body(body(CreateSpend)) dto: CreateSpend, @Req() req: AuthedRequest) {
    const data = await this.fill(dto, req);
    await this.withinPlan(data);
    const code = await nextSpendCode(this.prisma);
    return this.prisma.spendRequest.create({ data: { ...data, code, kind: dto.kind, createdById: req.auth.sub, search: searchText(code, data.payee, data.purpose) } });
  }

  @Patch(':id')
  @UseGuards(AccessTokenGuard)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(SpendFields)) dto: SpendFields, @Req() req: AuthedRequest) {
    const cur = await this.find(id, req);
    // HTQT: whoever holds the current control or approval step may correct the request on the way; the amount they
    // change through «Số duyệt», so the matrix tier it was sent at still holds.
    const deciding = cur.status === 'IN_APPROVAL' && !!(await this.approvals.waitingOn(cur.approvalRequestId, req.auth.sub, req.auth.positions))?.canDecide;
    if (!deciding) await this.mineDraft(id, req);
    if (deciding && dto.amount !== undefined && dto.amount !== cur.amount.toFixed(0)) throw new BadRequestException('Đang duyệt: đổi số tiền ở ô «Số duyệt» khi kiểm soát hoặc phê duyệt.');
    // Only the fields sent change: a DTO instance carries the others as undefined.
    const sent = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as SpendFields;
    const data = await this.fill({ ...cur, ...sent, kind: cur.kind, contractId: cur.contractId ?? undefined, paymentClaimId: cur.paymentClaimId ?? undefined, advanceId: cur.advanceId ?? undefined, amount: dto.amount ?? cur.amount.toFixed(0), dueOn: dto.dueOn ?? day(cur.dueOn)!, invoiceNo: dto.invoiceNo ?? cur.invoiceNo, priority: dto.priority ?? cur.priority }, req, id);
    await this.withinPlan({ ...data, id });
    return this.prisma.spendRequest.update({ where: { id }, data: { ...data, search: searchText(cur.code, data.payee, data.purpose) } });
  }

  @Delete(':id')
  @UseGuards(AccessTokenGuard)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.deletable(await this.find(id, req), req);
    await this.prisma.spendRequest.delete({ where: { id } });
    return { ok: true };
  }

  /** HTQT «Xoá đã chọn»: up to 300; what may not go is reported, the rest is deleted. */
  @Post('bulk-delete')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async bulkDelete(@Body(body(IdsDto)) dto: IdsDto, @Req() req: AuthedRequest) {
    const rows = await this.prisma.spendRequest.findMany({ where: { id: { in: dto.ids } }, orderBy: { code: 'asc' } });
    const done: string[] = [];
    const skipped: { code: string; reason: string }[] = [];
    for (const s of rows) {
      try {
        await mayReadSpend(this.prisma, s, req.auth);
        await this.deletable(s, req);
        await this.prisma.spendRequest.delete({ where: { id: s.id } });
        done.push(s.code);
      } catch (e) {
        skipped.push({ code: s.code, reason: (e as Error).message });
      }
    }
    return { done, skipped };
  }

  /**
   * The preparer deletes a draft or a request turned down; whoever holds the step it waits on deletes it there (HTQT let
   * control and the approver clear requests at their own step). Nothing with money already paid goes.
   */
  private async deletable(s: SpendRequest, req: AuthedRequest) {
    if (big(s.paidAmount) > 0n || (await this.prisma.spendPayment.count({ where: { requestId: s.id } }))) throw new ConflictException('Đề xuất đã có phiếu chi, không xoá được.');
    if (['DRAFT', 'REJECTED', 'CANCELLED'].includes(s.status)) {
      if (s.createdById !== req.auth.sub && !can(req.auth, 'fin.pay')) throw new ForbiddenException('Chỉ người lập xoá được đề xuất.');
      return;
    }
    if (s.status === 'IN_APPROVAL' && (await this.approvals.waitingOn(s.approvalRequestId, req.auth.sub, req.auth.positions))?.canDecide) {
      await this.prisma.approvalRequest.updateMany({ where: { id: s.approvalRequestId!, status: 'PENDING' }, data: { status: 'CANCELLED', decidedAt: new Date() } });
      return;
    }
    if (s.status === 'APPROVED' && s.autoApproved && can(req.auth, 'fin.pay')) return;
    throw new ConflictException('Chỉ xoá được đề xuất nháp, bị từ chối, hoặc đang chờ chính bạn duyệt.');
  }

  /**
   * Control and approval of one request from its own page, as HTQT had them: pass with the amount allowed (not more
   * than asked), send back to the preparer to fix, or turn down. A return ends this approval; the fixed request is sent again.
   */
  @Post(':id/decide')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const s = await this.find(id, req);
    if (s.status !== 'IN_APPROVAL' || !s.approvalRequestId) throw new ConflictException('Đề xuất không đang chờ duyệt.');
    if (dto.action !== 'APPROVE' && !dto.note) throw new BadRequestException(dto.action === 'RETURN' ? 'Ghi lý do trả lại để người lập sửa.' : 'Ghi lý do từ chối.');
    if (dto.action === 'APPROVE' && dto.approvedAmount !== undefined) {
      const allowed = BigInt(dto.approvedAmount);
      if (allowed <= 0n || allowed > big(s.amount)) throw new BadRequestException(`Số duyệt phải lớn hơn 0 và không quá ${Number(s.amount).toLocaleString('vi-VN')} đ đề xuất.`);
      if (allowed < big(s.paidAmount)) throw new BadRequestException('Số duyệt không được thấp hơn số đã chi.');
    }
    await this.approvals.decide(s.approvalRequestId, req.auth.sub, dto.action === 'APPROVE', dto.note);
    if (dto.action === 'APPROVE') {
      if (dto.approvedAmount !== undefined) await this.prisma.spendRequest.update({ where: { id }, data: { approvedAmount: dto.approvedAmount } });
      const after = await this.prisma.spendRequest.findUniqueOrThrow({ where: { id } });
      // A «Công việc» request paid while in approval settles its status once approved.
      if (after.status === 'APPROVED' && big(after.paidAmount) > 0n) await this.prisma.spendRequest.update({ where: { id }, data: { status: big(after.paidAmount) >= targetOf(after) ? 'PAID' : 'PAID_PART' } });
      return this.prisma.spendRequest.findUniqueOrThrow({ where: { id } });
    }
    if (dto.action === 'RETURN') {
      const back = await this.prisma.spendRequest.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null, submittedAt: null, returnReason: dto.note! } });
      await this.tell(back, [s.createdById], `bị trả lại để sửa: ${dto.note}`);
      return back;
    }
    return this.prisma.spendRequest.update({ where: { id }, data: { status: 'REJECTED' } });
  }

  /**
   * HTQT «Thanh toán» on an approved operating, tax or loan-principal plan line: the request is made already approved
   * (the plan line was the approval), so the payer pays it at once. An open one on the same line is reused.
   */
  @Post('from-plan/:lineId')
  @HttpCode(200)
  @Need('fin.pay')
  async fromPlan(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(FromPlanDto)) dto: FromPlanDto, @Req() req: AuthedRequest) {
    const line = await this.prisma.cashPlanLine.findFirst({ where: { id: lineId, planned: true, ...MONTH_LINE, direction: 'OUT', approvedAt: { not: null } } });
    if (!line) throw new NotFoundException('Không tìm thấy khoản kế hoạch chi đã duyệt.');
    const rule = await payRuleOf(this.prisma, line.category);
    if (!rule || !STRAIGHT_RULES.includes(rule)) throw new BadRequestException(`Nhóm «${line.category}» phải lập đề xuất chi và trình duyệt.`);
    const open = await this.prisma.spendRequest.findFirst({ where: { planLineId: lineId, status: { in: ['APPROVED', 'PAID_PART'] } }, orderBy: { createdAt: 'desc' } });
    if (open) return open;
    const paid = await this.prisma.spendPayment.aggregate({ where: { request: { planLineId: lineId } }, _sum: { amount: true } });
    const total = big(line.approvedAmount ?? line.amount), left = total - big(paid._sum.amount);
    const amount = dto.amount ? BigInt(dto.amount) : left > 0n ? left : total;
    if (amount <= 0n) throw new BadRequestException('Khoản kế hoạch chưa có số tiền để chi.');
    if (!line.entityCode) throw new BadRequestException('Khoản kế hoạch chưa có pháp nhân.');
    const code = await nextSpendCode(this.prisma);
    const purpose = line.note || line.category;
    return this.prisma.spendRequest.create({
      data: {
        code, kind: 'EXPENSE', planLineId: lineId, entityCode: line.entityCode, projectCode: line.projectCode, category: line.category, payee: line.counterparty || line.category, purpose,
        amount: amount.toString(), approvedAmount: amount.toString(), dueOn: line.expectedOn ?? new Date(`${line.month}-01`), status: 'APPROVED', autoApproved: true, submittedAt: new Date(),
        createdById: req.auth.sub, search: searchText(code, line.counterparty, purpose),
      },
    });
  }

  /** Corrects a payment written wrongly (date, amount, voucher, account) while its month is open; the request follows. */
  @Patch('payments/:paymentId')
  @Need('fin.pay')
  async editPayment(@Param('paymentId', ParseUUIDPipe) paymentId: string, @Body(body(EditPaymentDto)) dto: EditPaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.spendPayment.findUnique({ where: { id: paymentId }, include: { request: true } });
      if (!p) throw new NotFoundException('Không tìm thấy phiếu chi.');
      await assertOpen(tx, day(p.paidOn)!);
      if (dto.paidOn) {
        if (dto.paidOn > vnDay(new Date())) throw new BadRequestException('Ngày chi không được sau hôm nay.');
        await assertOpen(tx, dto.paidOn);
      }
      const s = p.request;
      const diff = dto.amount !== undefined ? BigInt(dto.amount) - big(p.amount) : 0n;
      if (dto.amount !== undefined && BigInt(dto.amount) <= 0n) throw new BadRequestException('Số chi phải lớn hơn 0.');
      if (diff > 0n && diff > (await payRoom(tx, s, await payRuleOf(tx, s.category)))) throw new BadRequestException('Số chi vượt số còn được chi của đề xuất.');
      if (diff !== 0n && p.loanTransactionId) await tx.loanTransaction.update({ where: { id: p.loanTransactionId }, data: { amount: dto.amount } });
      if (diff !== 0n && s.contractId) {
        const c = await tx.contract.update({ where: { id: s.contractId }, data: { paid: { increment: diff.toString() } } });
        const errors = blockers(moneyOf(c));
        if (errors.length) throw new ConflictException(errors.join(' '));
      }
      const saved = await tx.spendPayment.update({ where: { id: paymentId }, data: { ...(dto.paidOn && { paidOn: new Date(dto.paidOn) }), ...(dto.amount !== undefined && { amount: dto.amount }), ...(dto.voucherNo !== undefined && { voucherNo: dto.voucherNo }), ...(dto.account && { account: dto.account }), ...(dto.counterparty !== undefined && { counterparty: dto.counterparty }) } });
      if (diff !== 0n) {
        const paid = big(s.paidAmount) + diff;
        await tx.spendRequest.update({ where: { id: s.id }, data: { paidAmount: paid.toString(), ...(s.status !== 'IN_APPROVAL' && { status: paid >= targetOf(s) ? 'PAID' : paid > 0n ? 'PAID_PART' : s.exportedAt ? 'EXPORTED' : 'APPROVED' }) } });
      }
      return { ...saved, amount: saved.amount.toFixed(0) };
    });
  }

  /** Checked against the approved budget (Điều 6: past it needs the over-budget approval and a reason), then sent to the matrix. */
  @Post(':id/submit')
  @UseGuards(AccessTokenGuard)
  async submit(@Param('id', ParseUUIDPipe) id: string, @Body(body(SubmitDto)) dto: SubmitDto, @Req() req: AuthedRequest) {
    const s = await this.mineDraft(id, req);
    const line = s.budgetLineId ? await this.prisma.budgetLine.findUnique({ where: { id: s.budgetLineId }, select: { category: true, scope: true } }) : null;
    const ban = line?.scope === 'BAN';
    if (dto.urgent && !ban) throw new BadRequestException('Chỉ khoản chi của Ban Dự án Kinh doanh được duyệt khẩn qua điện thoại.');
    if (dto.urgent && (!dto.phoneApprovedOn || dto.phoneApprovedOn > vnDay(new Date()))) throw new BadRequestException('Ghi ngày Giám đốc Ban duyệt qua điện thoại.');
    if (!dto.urgent && !dto.withoutPapers && (s.kind === 'EXPENSE' || s.kind === 'SETTLEMENT') && !(await this.prisma.storedFile.count({ where: { ownerType: 'spend', ownerId: id, deletedAt: null } }))) {
      throw new ConflictException({ message: 'Chưa đính kèm chứng từ (hóa đơn, bảng kê). Vẫn trình duyệt và bổ sung sau?', noPapers: true });
    }
    if (s.kind === 'ADVANCE') {
      const open = await openAdvanceOf(this.prisma, req.auth.sub, id);
      if (open) throw new ConflictException(`Chưa hoàn ứng khoản ${open.code}; hoàn ứng xong mới tạm ứng tiếp (Quy chế tài chính Điều 18).`);
    }
    if (s.contractId) await this.withinContract((await this.prisma.contract.findUnique({ where: { id: s.contractId } }))!, big(s.amount));
    await this.withinPlan(s);
    const over = await this.overBudget(s);
    const percent = over ? await this.overrunPercent(s) : undefined;
    if (over && !dto.overReason) throw new ConflictException({ message: `${over}. Ghi lý do để trình duyệt ngoài ngân sách.`, overBudget: true });
    // Ban QT-13 step 5: its own matrix lines (≤ 20 million in budget the Giám đốc Ban, else the CEO) instead of the Khối's.
    const ruleCode = ban ? (over ? 'SPEND_BAN_OVER' : 'SPEND_BAN') : over ? 'OVER_BUDGET' : s.kind === 'CONTRACT_PAYMENT' ? 'PAYMENT' : s.kind === 'ADVANCE' ? 'ADVANCE' : line?.category === 'Marketing và bán hàng' ? 'MARKETING' : 'ADMIN_EXPENSE';
    const request = await this.approvals.submit({
      ruleCode, docRef: `${SPEND_REF}${s.code}`, title: `${dto.urgent ? `Khẩn, đã duyệt qua điện thoại ${dto.phoneApprovedOn!.split('-').reverse().join('/')} · ` : ''}${s.code} · ${s.purpose}`.slice(0, 300), link: `/de-nghi-chi/${s.id}`,
      amount: Number(s.amount), percent, projectCode: s.projectCode, partnerKey: s.payee, createdById: req.auth.sub, payload: { spendId: s.id },
    });
    const paperDays = dto.urgent ? (await banWide(this.prisma)).ops.urgentPaperDays : 0;
    return this.prisma.spendRequest.update({
      where: { id },
      data: {
        status: 'IN_APPROVAL', submittedAt: new Date(), approvalRequestId: request.id, returnReason: null, overBudget: !!over, overReason: over ? dto.overReason! : null,
        urgent: !!dto.urgent, phoneApprovedOn: dto.urgent ? new Date(dto.phoneApprovedOn!) : null, papersDue: dto.urgent ? new Date(addDays(dto.phoneApprovedOn!, paperDays)) : null,
      },
    });
  }

  /**
   * FIN-06 «Trình / Kiểm soát / Phê duyệt toàn bộ»: each request goes through the same submit or approval step as one at a
   * time, so every rule (papers, budget, separation of duties) still holds; what cannot go is reported, not forced.
   * Kiểm soát takes the check steps of the matrix, Phê duyệt the signing ones.
   */
  @Post('bulk')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async bulk(@Body(body(BulkDto)) dto: BulkDto, @Req() req: AuthedRequest) {
    const rows = await this.prisma.spendRequest.findMany({ where: { id: { in: dto.ids } }, select: { id: true, code: true, status: true, approvalRequestId: true }, orderBy: { code: 'asc' } });
    const done: string[] = [];
    const skipped: { code: string; reason: string }[] = [];
    for (const r of rows) {
      try {
        if (dto.action === 'SUBMIT') {
          if (r.status !== 'DRAFT') throw new ConflictException('Không phải phiếu nháp.');
          await this.submit(r.id, {}, req);
        } else {
          if (r.status !== 'IN_APPROVAL' || !r.approvalRequestId) throw new ConflictException('Không đang chờ duyệt.');
          const request = await this.prisma.approvalRequest.findUnique({ where: { id: r.approvalRequestId }, select: { currentStep: true, steps: { orderBy: { order: 'asc' }, select: { check: true } } } });
          const check = request?.steps[request.currentStep]?.check ?? false;
          if (check !== (dto.action === 'CONTROL')) throw new ConflictException(check ? 'Bước hiện tại là kiểm soát.' : 'Bước hiện tại là phê duyệt.');
          await this.approvals.decide(r.approvalRequestId, req.auth.sub, true);
        }
        done.push(r.code);
      } catch (e) {
        const res = (e as { getResponse?: () => unknown }).getResponse?.();
        const reason = typeof res === 'object' && res && 'message' in res ? String((res as { message: unknown }).message) : (e as Error).message;
        skipped.push({ code: r.code, reason });
      }
    }
    return { done, skipped };
  }

  @Post(':id/cancel')
  @UseGuards(AccessTokenGuard)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.find(id, req);
    if (s.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập rút được đề nghị.');
    if (s.status === 'IN_APPROVAL' && s.approvalRequestId) await this.approvals.cancel(s.approvalRequestId, req.auth.sub);
    else if (s.status !== 'DRAFT') throw new ConflictException('Đề nghị đã duyệt không rút được.');
    return this.prisma.spendRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  /** FIN-02 records what left the bank; a contract payment also moves the contract book, which refuses a payment past what is settled. */
  @Post(':id/pay')
  @Need('fin.pay')
  async pay(@Param('id', ParseUUIDPipe) id: string, @Body(body(PayDto)) dto: PayDto, @Req() req: AuthedRequest) {
    const s = await this.find(id, req);
    const saved = await this.prisma.$transaction((tx) => payOut(tx, s, dto, req.auth.sub));
    await this.tell(saved, [saved.createdById].filter((u) => u !== req.auth.sub), saved.status === 'PAID' ? 'đã chi đủ' : `đã chi ${Number(dto.amount).toLocaleString('vi-VN')} đ`);
    return saved;
  }

  /** The bell names the request, its amount and payee, and opens it. */
  private async tell(s: { id: string; code: string; purpose: string; payee: string; amount: { toFixed(n: number): string } }, users: string[], what: string) {
    await this.notifications.notify(users, { title: `Đề nghị chi ${s.code} ${what}`, body: `${Number(s.amount.toFixed(0)).toLocaleString('vi-VN')} đ · ${s.payee} · ${s.purpose}`, link: `/de-nghi-chi/${s.id}` });
  }

  /** What makes the request go past its line, or null; a contract payment is within what the contract already committed. */
  private async overBudget(s: SpendRequest): Promise<string | null> {
    const plan = await this.planRoom(s);
    if (plan) return plan.after < 0n ? `Vượt kế hoạch chi «${plan.name}»: còn ${plan.left.toString()} đ, đề xuất ${s.amount.toFixed(0)} đ` : null;
    if (s.kind === 'CONTRACT_PAYMENT' || s.kind === 'SETTLEMENT') return null;
    if (!s.budgetLineId) return 'Khoản chi không thuộc dòng ngân sách nào';
    const line = (await this.prisma.budgetLine.findUnique({ where: { id: s.budgetLineId } }))!;
    const u = (await usageOf(this.prisma, [line], s.id)).get(line.id)!;
    const after = u.committed + big(s.amount);
    return after > big(line.amount) ? `Vượt ngân sách «${line.name}»: đã cam kết ${u.committed.toString()} đ, thêm ${s.amount.toFixed(0)} đ, ngân sách ${line.amount.toFixed(0)} đ` : null;
  }

  /** Quy chế tài chính Điều 4: the over-budget tiers also cap the overrun as a share of the line; none when spent outside any line. */
  private async overrunPercent(s: SpendRequest): Promise<number | undefined> {
    const plan = await this.planRoom(s);
    if (plan) return plan.total > 0n ? Number((-plan.after * 10000n) / plan.total) / 100 : undefined;
    const line = s.budgetLineId ? await this.prisma.budgetLine.findUnique({ where: { id: s.budgetLineId } }) : null;
    if (!line || big(line.amount) <= 0n) return undefined;
    const u = (await usageOf(this.prisma, [line], s.id)).get(line.id)!;
    return Number(((u.committed + big(s.amount) - big(line.amount)) * 10000n) / big(line.amount)) / 100;
  }

  /** Phụ lục J UAT-01: a contract is never asked for more than it still owes, counting requests already sent; drafts are checked again on sending. */
  private async withinContract(c: Contract, amount: bigint) {
    const owed = remaining(moneyOf(c));
    if (owed === null) return;
    const sent = await this.prisma.spendRequest.findMany({ where: { contractId: c.id, kind: 'CONTRACT_PAYMENT', status: { in: ['IN_APPROVAL', ...PAYABLE] } }, select: { amount: true, paidAmount: true } });
    const room = owed - sent.reduce((t, x) => t + big(x.amount) - big(x.paidAmount), 0n);
    if (amount > room) throw new BadRequestException(`Vượt giá trị hợp đồng ${c.number}: còn được đề nghị ${(room > 0n ? room : 0n).toLocaleString('vi-VN')} đ, khoản này ${amount.toLocaleString('vi-VN')} đ.`);
  }

  /** Builds the stored fields from the kind: a claim or contract fixes payee and amount, an advance fixes its settle-by date. */
  private async fill(dto: CreateSpend, req: AuthedRequest, except?: string) {
    let { payee, amount, projectCode, budgetLineId } = dto;
    let contractId = dto.contractId ?? null;
    if (dto.kind === 'CONTRACT_PAYMENT') {
      if (!can(req.auth, 'fin.pay')) throw new ForbiddenException('Lệnh chi hợp đồng do Kế toán thanh toán lập.');
      if (dto.paymentClaimId) {
        const claim = await this.prisma.paymentClaim.findUnique({ where: { id: dto.paymentClaimId }, include: { contract: true } });
        if (!claim || claim.status !== 'APPROVED') throw new BadRequestException('Chỉ lập từ hồ sơ thanh toán đã duyệt giá trị.');
        contractId = claim.contractId;
        amount = claim.requested.toFixed(0);
      }
      if (!contractId) throw new BadRequestException('Chọn hợp đồng.');
      const c = await this.prisma.contract.findUnique({ where: { id: contractId } });
      if (!c || !c.number || !['ACTIVE', 'SUSPENDED'].includes(c.status)) throw new BadRequestException('Chỉ thanh toán hợp đồng đã ký, còn hiệu lực.');
      await this.withinContract(c, BigInt(amount ?? '0'));
      payee = c.contractor;
      projectCode = c.projectCode;
      budgetLineId = c.budgetLineId ?? budgetLineId ?? null;
    }
    if (dto.kind === 'SETTLEMENT') {
      const adv = dto.advanceId ? await this.prisma.spendRequest.findUnique({ where: { id: dto.advanceId } }) : null;
      if (!adv || adv.kind !== 'ADVANCE' || adv.createdById !== req.auth.sub) throw new BadRequestException('Chọn khoản tạm ứng của bạn cần hoàn ứng.');
      projectCode = adv.projectCode;
      budgetLineId = null;
      payee = payee || adv.payee;
    }
    if (!payee || !dto.purpose || !amount || BigInt(amount) <= 0n || !dto.dueOn) throw new BadRequestException('Cần người nhận, nội dung, số tiền và ngày cần chi.');
    if (budgetLineId && !(await this.prisma.budgetLine.findFirst({ where: { id: budgetLineId, approvedAt: { not: null } } }))) throw new BadRequestException('Dòng ngân sách chưa được duyệt.');
    const planLine = dto.planLineId ? await this.prisma.cashPlanLine.findFirst({ where: { id: dto.planLineId, planned: true, ...MONTH_LINE, direction: 'OUT', approvedAt: { not: null } } }) : null;
    if (dto.planLineId && !planLine) throw new BadRequestException('Chọn khoản kế hoạch chi tháng đã duyệt.');
    const category = planLine?.category || dto.category || OUT_GROUP[dto.kind];
    if (!planLine && dto.category) await checkCashGroup(this.prisma, 'OUT', dto.category);
    if (dto.invoiceNo && (await this.prisma.spendRequest.count({ where: { invoiceNo: dto.invoiceNo, payee, status: { notIn: ['REJECTED', 'CANCELLED'] }, ...(except && { id: { not: except } }) } }))) {
      throw new ConflictException(`Hóa đơn ${dto.invoiceNo} của ${payee} đã có trong đề xuất khác.`);
    }
    // The legal entity follows the plan line, then the project's investor; only a Khối-wide cost has it picked.
    const investor = projectCode ? (await this.prisma.project.findUnique({ where: { code: projectCode }, select: { investorCode: true } }))?.investorCode : null;
    const advance = dto.kind === 'SETTLEMENT' && dto.advanceId ? await this.prisma.spendRequest.findUnique({ where: { id: dto.advanceId }, select: { entityCode: true } }) : null;
    const entityCode = planLine?.entityCode || investor || advance?.entityCode || dto.entityCode || null;
    if (!entityCode) throw new BadRequestException('Chọn pháp nhân.');
    if (!(await this.prisma.legalEntity.count({ where: { code: entityCode, active: true } }))) throw new BadRequestException('Pháp nhân không có hoặc đã ngừng dùng.');
    return {
      projectCode: projectCode || null, budgetLineId: budgetLineId || null, planLineId: dto.planLineId || null, entityCode, contractId, paymentClaimId: dto.paymentClaimId ?? null, advanceId: dto.kind === 'SETTLEMENT' ? dto.advanceId! : null,
      payee, bankAccount: dto.bankAccount ?? '', purpose: dto.purpose, amount, dueOn: new Date(dto.dueOn), category, priority: dto.priority ?? '', invoiceNo: dto.invoiceNo ?? '',
      settleBy: dto.kind === 'ADVANCE' ? new Date(addDays(dto.dueOn, SETTLE_DAYS)) : null,
    };
  }

  /** What the request's monthly plan line still allows once the other live requests on it are counted. */
  /** HTQT PLAN-REMAINING, checked on save as well as on submit: a request on a plan line never asks for more than the
   *  line has left once every other request on it (drafts included) is counted; past it, raise the plan. */
  private async withinPlan(s: PlanAsk) {
    const room = await this.planRoom(s);
    if (room && room.after < 0n) throw new BadRequestException(`Vượt khoản kế hoạch «${room.name}»: còn ${room.left.toLocaleString('vi-VN')} đ, đề xuất ${Number(s.amount).toLocaleString('vi-VN')} đ. Điều chỉnh kế hoạch hoặc giảm số tiền.`);
  }

  private async planRoom(s: PlanAsk) {
    if (!s.planLineId) return null;
    const line = await this.prisma.cashPlanLine.findUnique({ where: { id: s.planLineId } });
    if (!line) return null;
    const total = big(line.approvedAmount ?? line.amount), left = total - ((await this.planUsed([line.id], s.id)).get(line.id) ?? 0n);
    return { name: `${line.category}${line.note ? ` · ${line.note}` : ''}`, total, left, after: left - (typeof s.amount === 'string' ? BigInt(s.amount) : big(s.amount)) };
  }

  /** Asked on each plan line: every request not turned down or withdrawn, drafts included (HTQT counts them too). */
  private async planUsed(ids: string[], except?: string) {
    const rows = ids.length ? await this.prisma.spendRequest.groupBy({ by: ['planLineId'], where: { planLineId: { in: ids }, status: { notIn: ['REJECTED', 'CANCELLED'] }, ...(except && { id: { not: except } }) }, _sum: { amount: true } }) : [];
    return new Map(rows.map((r) => [r.planLineId!, big(r._sum.amount)]));
  }

  /** A request turned down or withdrawn in the approval box shows so here. */
  private async release() {
    const held = await this.prisma.spendRequest.findMany({ where: { status: 'IN_APPROVAL' }, select: { id: true, approvalRequestId: true } });
    if (!held.length) return;
    const closed = await this.prisma.approvalRequest.findMany({ where: { id: { in: held.map((h) => h.approvalRequestId!).filter(Boolean) }, status: { in: ['REJECTED', 'CANCELLED'] } }, select: { id: true, status: true } });
    for (const c of closed) await this.prisma.spendRequest.updateMany({ where: { approvalRequestId: c.id, status: 'IN_APPROVAL' }, data: { status: c.status === 'REJECTED' ? 'REJECTED' : 'CANCELLED' } });
  }

  /** Spend approval requests waiting at a check step of the matrix («Chờ kiểm soát»). */
  private async atControl() {
    const pending = await this.prisma.approvalRequest.findMany({ where: { status: 'PENDING', docRef: { startsWith: SPEND_REF } }, select: { id: true, currentStep: true, steps: { orderBy: { order: 'asc' }, select: { check: true } } } });
    return pending.filter((r) => r.steps[r.currentStep]?.check).map((r) => r.id);
  }

  private async find(id: string, req: AuthedRequest) {
    const s = await this.prisma.spendRequest.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy đề nghị chi.');
    await mayReadSpend(this.prisma, s, req.auth);
    return s;
  }

  private async mineDraft(id: string, req: AuthedRequest) {
    const s = await this.find(id, req);
    if (s.createdById !== req.auth.sub) throw new ForbiddenException('Chỉ người lập sửa được đề nghị.');
    if (s.status !== 'DRAFT') throw new ConflictException('Đề nghị đã trình không sửa được; rút về rồi lập lại.');
    return s;
  }

  private async names(ids: string[]) {
    return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }

  /** Advances among these whose settlement is approved. */
  private async settled(rows: SpendRequest[]): Promise<Set<string>> {
    const ids = rows.filter((r) => r.kind === 'ADVANCE').map((r) => r.id);
    if (!ids.length) return new Set();
    return new Set((await this.prisma.spendRequest.findMany({ where: { advanceId: { in: ids }, kind: 'SETTLEMENT', status: { in: SETTLED } }, select: { advanceId: true } })).map((r) => r.advanceId!));
  }

  private view(s: SpendRequest, people: Map<string, string>, settled: Set<string>, me?: string) {
    const today = vnDay(new Date());
    return {
      ...s, amount: s.amount.toFixed(0), approvedAmount: s.approvedAmount?.toFixed(0) ?? null, paidAmount: s.paidAmount.toFixed(0), dueOn: day(s.dueOn), settleBy: day(s.settleBy), phoneApprovedOn: day(s.phoneApprovedOn), papersDue: day(s.papersDue), createdBy: people.get(s.createdById) ?? '',
      settled: settled.has(s.id), mine: s.createdById === me,
      settleLate: s.kind === 'ADVANCE' && !settled.has(s.id) && !!s.settleBy && day(s.settleBy)! < today && SETTLED.includes(s.status),
      slaDue: slaDue(s.kind, s.submittedAt), slaLate: slaLate(s, today),
    };
  }
}
