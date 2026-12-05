import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, fold, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumberString, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import type { CashPlanLine } from '../generated/prisma/client';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { cashGroups, checkCashGroup } from './cash-groups';
import { execution, inGroup, MONTH_LINE, OUT_GROUP, planStatus, type PlanStatus } from './plans';
import { CASH_IN_ROWS, CASH_OUT_ROWS, cashRow } from './annual-plans';
import { addMonths, fiscalMonths, fiscalYearOf } from './rules';
import { amountOf, dateOf, readRows, writeSheet } from './sheets';

export const CASH_PLAN_RULE = 'CASH_PLAN';
const MONTH = /^\d{4}-\d{2}$/;
const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
/** The columns of the Khối's old plan file; «Khả năng thu/Ưu tiên» is a percent for receipts, a word for spending. */
const IMPORT_COLUMNS = ['Pháp nhân', 'Phòng ban', 'Nhóm dòng tiền', 'Khách hàng/Đối tượng', 'Năm', 'Tháng', 'Ngày dự kiến', 'Nội dung', 'Giá trị', 'Khả năng thu/Ưu tiên', 'Ghi chú'];
const STATUSES: PlanStatus[] = ['DRAFT', 'CONTROL', 'APPROVAL', 'APPROVED', 'REJECTED'];

class LineFields {
  @IsOptional() @IsString() @Length(0, 20) entityCode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
  // free text: a name from the cash-flow group catalogue (cash-groups.ts), checked against it on write.
  @IsOptional() @IsString() @Length(1, 120) category?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) counterparty?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @IsDateString({ strict: true }) expectedOn?: string | null;
  /** «Số tiền phê duyệt»: only the person the line waits on sets it, at control or approval. */
  @IsOptional() @IsNumberString({ no_symbols: true }) approvedAmount?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 120) department?: string;
  // free text: the old app kept any word here; the screen offers Cao / Trung bình / Thấp.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) priority?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) collectionProb?: number | null;
}

class CreateLine extends LineFields {
  @IsIn(['IN', 'OUT']) direction!: 'IN' | 'OUT';
  @Matches(MONTH) month!: string;
  @IsOptional() @IsInt() @Min(1) @Max(9) round?: number;
  @IsString() @Length(1, 120) declare category: string;
  @IsNumberString({ no_symbols: true }) declare amount: string;
}

class BatchDto {
  @IsIn(['IN', 'OUT']) direction!: 'IN' | 'OUT';
  @Matches(MONTH) month!: string;
  @IsOptional() @IsInt() @Min(1) @Max(9) round?: number;
  @IsOptional() @IsString() @Length(0, 20) entityCode?: string;
}

class OpeningFields {
  @IsOptional() @IsString() @Length(0, 20) entityCode?: string;
  @IsOptional() @IsNumberString() amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class OpeningDto extends OpeningFields {
  @Matches(MONTH) month!: string;
  @IsOptional() @IsInt() @Min(1) @Max(9) round?: number;
  @IsNumberString() declare amount: string;
}

class AdjustDto {
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @IsDateString({ strict: true }) expectedOn?: string;
  @Transform(trim) @IsString() @Length(3, 500) reason!: string;
}

class DecideDto extends BatchDto {
  /** RETURN: «Trả lại kiểm soát hàng loạt», every plan of the month waiting on this person goes back to the planner. */
  @IsIn(['CONTROL', 'APPROVE', 'RETURN']) action!: 'CONTROL' | 'APPROVE' | 'RETURN';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class IdsDto {
  @IsArray() @ArrayMinSize(1, { message: 'Chưa chọn dòng nào.' }) @ArrayMaxSize(300, { message: 'Mỗi lần xử lý tối đa 300 dòng.' }) @IsUUID('all', { each: true }) ids!: string[];
}

class WorkflowDto extends IdsDto {
  /** RETURN sends the lines back to draft for the planner to edit; REJECT stops them with the reason. */
  @IsIn(['SUBMIT', 'CONTROL', 'APPROVE', 'REJECT', 'RETURN']) action!: 'SUBMIT' | 'CONTROL' | 'APPROVE' | 'REJECT' | 'RETURN';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
  /** Line id → «Số tiền phê duyệt», set as the lines pass control or approval. */
  @IsOptional() @IsObject() approvedAmounts?: Record<string, string>;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

/**
 * FIN-03 «Kế hoạch thu tháng», FIN-05 «Kế hoạch chi tháng», FIN-15 «Tổng hợp KH ngân sách», FIN-16 «Báo cáo thực hiện
 * ngân sách» of the Khối's Tài chính – Kế toán app, on the cash plan lines Rolling Cash already reads. A month's lines go
 * to control and approval together, through the matrix (CASH_PLAN: FIN-01 controls, BOD-01 approves).
 */
@Controller('finance/plans')
export class CashPlansController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(CASH_PLAN_RULE, async (r) => {
      const ids = (r.payload as { lineIds?: string[] }).lineIds ?? [];
      const lines = await this.prisma.cashPlanLine.findMany({ where: { id: { in: ids }, approvalRequestId: r.id } });
      const now = new Date();
      await this.prisma.$transaction([
        ...lines.map((l) => this.prisma.cashPlanLine.update({ where: { id: l.id }, data: { approvedAt: now, approvedAmount: l.approvedAmount ?? l.amount } })),
        // FIN-11: an approved adjustment takes over from the line it adjusts.
        this.prisma.cashPlanLine.updateMany({ where: { id: { in: lines.map((l) => l.parentId).filter((x): x is string => !!x) } }, data: { supersededAt: now } }),
      ]);
    });
  }

  @Get()
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async list(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest) {
    if (q.direction !== 'IN' && q.direction !== 'OUT') throw new BadRequestException('Chọn thu hoặc chi.');
    const month = q.month && MONTH.test(q.month) ? q.month : undefined;
    const lines = await this.prisma.cashPlanLine.findMany({
      where: { planned: true, ...MONTH_LINE, direction: q.direction, ...(month && { month }), ...(Number(q.round) && { round: Number(q.round) }), ...(q.entity && { entityCode: q.entity }), ...(q.approval && /^[0-9a-f-]{36}$/i.test(q.approval) && { approvalRequestId: q.approval }) },
      orderBy: [{ month: 'asc' }, { round: 'asc' }, { category: 'asc' }, { createdAt: 'asc' }],
      take: 3000,
    });
    const rows = await this.withStatus(lines, req);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));
    const status = STATUSES.find((s) => s === q.status);
    const text = q.q?.trim() ? fold(q.q.trim()) : '';
    const shown = rows.filter((r) => (!status || r.status === status) && (!text || fold(`${r.category} ${r.counterparty} ${r.note} ${r.entityName ?? ''}`).includes(text)));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    const sum = (k: 'amount' | 'approvedAmount') => shown.reduce((s, r) => s + BigInt(r[k] ?? '0'), 0n).toString();
    return {
      items: await this.withDone(shown.slice(page * size, page * size + size), rows), total: shown.length, counts, totals: { amount: sum('amount'), approvedAmount: sum('approvedAmount') },
      groups: await cashGroups(this.prisma, q.direction), canEdit: can(req.auth, 'fin.cash', 'fin.budget'), canControl: can(req.auth, 'fin.budget'),
    };
  }

  @Post()
  @Need('fin.cash', 'fin.budget')
  async create(@Body(body(CreateLine)) dto: CreateLine, @Req() req: AuthedRequest) {
    await checkCashGroup(this.prisma, dto.direction, dto.category);
    await this.checkEntity(dto.entityCode);
    return this.prisma.cashPlanLine.create({
      data: {
        planned: true, direction: dto.direction, month: dto.month, round: dto.round ?? 1, entityCode: dto.entityCode || null, projectCode: dto.projectCode || null, category: dto.category,
        counterparty: dto.counterparty ?? '', note: dto.note ?? '', amount: dto.amount, expectedOn: dto.expectedOn ? new Date(dto.expectedOn) : null, createdById: req.auth.sub,
        department: dto.department ?? '', priority: dto.priority ?? '', collectionProb: dto.collectionProb ?? null,
      },
    });
  }

  @Patch(':id')
  @Need('fin.view', 'fin.cash', 'fin.budget', 'fin.pay')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LineFields)) dto: LineFields, @Req() req: AuthedRequest) {
    const cur = await this.line(id);
    const [line] = await this.withStatus([cur], req);
    const { approvedAmount, ...rest } = dto;
    const fields = Object.values(rest).some((v) => v !== undefined);
    if (line!.status === 'CONTROL' || line!.status === 'APPROVAL') {
      // Only the person the line waits on touches it: the controller may still correct it, the approver only sets the approved amount.
      if (!line!.waitingOn?.mine) throw new ConflictException('Kế hoạch đang chờ duyệt: chỉ người đang kiểm soát hoặc phê duyệt được sửa.');
      if (fields && line!.status !== 'CONTROL') throw new ConflictException('Ở bước phê duyệt chỉ ghi được số tiền phê duyệt.');
    } else {
      if (!can(req.auth, 'fin.cash', 'fin.budget')) throw new ForbiddenException('Bạn không có quyền sửa kế hoạch.');
      if (line!.status === 'APPROVED') throw new ConflictException('Dòng kế hoạch đã duyệt không sửa được; lập lần kế hoạch mới để điều chỉnh.');
      if (approvedAmount !== undefined) throw new ConflictException('Số tiền phê duyệt ghi ở bước kiểm soát hoặc phê duyệt.');
    }
    if (rest.category) await checkCashGroup(this.prisma, cur.direction, rest.category);
    await this.checkEntity(rest.entityCode);
    const saved = await this.prisma.cashPlanLine.update({
      where: { id },
      data: {
        ...rest, ...(approvedAmount !== undefined && { approvedAmount: approvedAmount ?? null }), ...(rest.entityCode !== undefined && { entityCode: rest.entityCode || null }),
        ...(rest.projectCode !== undefined && { projectCode: rest.projectCode || null }), ...(rest.expectedOn !== undefined && { expectedOn: rest.expectedOn ? new Date(rest.expectedOn) : null }),
      },
    });
    if (rest.amount !== undefined && cur.approvalRequestId) await this.refresh(cur.approvalRequestId);
    return saved;
  }

  @Delete(':id')
  @Need('fin.view', 'fin.cash', 'fin.budget', 'fin.pay')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.bulkDelete({ ids: [id] }, req);
    if (r.failed.length) throw new ConflictException(r.failed[0]!.reason);
    return { ok: true };
  }

  /**
   * «Xoá hàng loạt», up to 300 lines: a draft, returned or rejected line by the planners; one waiting for control or approval
   * by the person it waits on, as in the Khối's app. An approved line stays.
   */
  @Post('bulk-delete')
  @HttpCode(200)
  @Need('fin.view', 'fin.cash', 'fin.budget', 'fin.pay')
  async bulkDelete(@Body(body(IdsDto)) dto: IdsDto, @Req() req: AuthedRequest) {
    const lines = await this.withStatus(await this.prisma.cashPlanLine.findMany({ where: { id: { in: dto.ids }, planned: true, ...MONTH_LINE } }), req);
    const failed: { id: string; reason: string }[] = dto.ids.filter((id) => !lines.some((l) => l.id === id)).map((id) => ({ id, reason: 'Không tìm thấy dòng kế hoạch.' }));
    const gone: typeof lines = [];
    for (const l of lines) {
      const reason = l.status === 'APPROVED' ? 'Dòng đã duyệt không xoá được; dùng điều chỉnh kế hoạch.'
        : l.status === 'DRAFT' || l.status === 'REJECTED' ? (can(req.auth, 'fin.cash', 'fin.budget') ? null : 'Bạn không có quyền xoá kế hoạch.')
          : l.waitingOn?.mine ? null : `Dòng đang chờ ${l.waitingOn?.label ?? 'duyệt'}: chỉ người đó xoá được.`;
      if (reason) failed.push({ id: l.id, reason }); else gone.push(l);
    }
    await this.prisma.cashPlanLine.deleteMany({ where: { id: { in: gone.map((l) => l.id) } } });
    for (const requestId of new Set(gone.map((l) => l.approvalRequestId).filter((x): x is string => !!x))) await this.refresh(requestId);
    return { deleted: gone.length, failed };
  }

  /**
   * «Trình / Kiểm soát / Phê duyệt / Từ chối / Trả lại» the lines ticked, as the bulk workflow of the Khối's app. The lines of one
   * request decided apart from the rest move to a copy of that request at the same step, so the engine still checks who decides.
   */
  @Post('workflow')
  @HttpCode(200)
  @Need('fin.view', 'fin.cash', 'fin.budget', 'fin.pay')
  async workflow(@Body(body(WorkflowDto)) dto: WorkflowDto, @Req() req: AuthedRequest) {
    const back = dto.action === 'REJECT' || dto.action === 'RETURN';
    if (back && !dto.note) throw new BadRequestException(dto.action === 'REJECT' ? 'Hãy ghi lý do từ chối.' : 'Hãy ghi lý do trả lại.');
    const amounts = dto.approvedAmounts ?? {};
    if (Object.values(amounts).some((v) => !/^\d+$/.test(String(v)))) throw new BadRequestException('Số tiền phê duyệt không hợp lệ.');
    const lines = await this.withStatus(await this.prisma.cashPlanLine.findMany({ where: { id: { in: dto.ids }, planned: true, ...MONTH_LINE } }), req);
    const failed: { id: string; reason: string }[] = dto.ids.filter((id) => !lines.some((l) => l.id === id)).map((id) => ({ id, reason: 'Không tìm thấy dòng kế hoạch.' }));
    let done = 0;
    if (dto.action === 'SUBMIT') {
      if (!can(req.auth, 'fin.cash', 'fin.budget')) throw new ForbiddenException('Bạn không có quyền trình kế hoạch.');
      const ok = lines.filter((l) => l.status === 'DRAFT' || l.status === 'REJECTED');
      failed.push(...lines.filter((l) => !ok.includes(l)).map((l) => ({ id: l.id, reason: 'Dòng không ở trạng thái nháp.' })));
      for (const key of new Set(ok.map((l) => `${l.direction}|${l.month}|${l.round}`))) {
        const [direction, month, round] = key.split('|') as ['IN' | 'OUT', string, string];
        const group = ok.filter((l) => `${l.direction}|${l.month}|${l.round}` === key);
        try { await this.send(group, { direction, month, round: Number(round) }, req); done += group.length; } catch (e) { failed.push(...group.map((l) => ({ id: l.id, reason: (e as Error).message }))); }
      }
      return { done, failed };
    }
    const step = dto.action === 'CONTROL' ? 'CONTROL' : dto.action === 'APPROVE' ? 'APPROVAL' : null;
    const ok = lines.filter((l) => (l.status === 'CONTROL' || l.status === 'APPROVAL') && (!step || l.status === step));
    failed.push(...lines.filter((l) => !ok.includes(l)).map((l) => ({ id: l.id, reason: step === 'CONTROL' ? 'Dòng không chờ kiểm soát.' : step ? 'Dòng không chờ phê duyệt.' : 'Dòng không đang chờ duyệt.' })));
    for (const requestId of new Set(ok.map((l) => l.approvalRequestId!))) {
      const group = ok.filter((l) => l.approvalRequestId === requestId);
      try {
        if (!group[0]!.waitingOn?.mine) throw new ForbiddenException(`Bước này cần ${group[0]!.waitingOn?.label ?? 'người khác'} duyệt.`);
        const id = await this.split(requestId, new Set(group.map((l) => l.id)));
        if (!back) for (const l of group.filter((x) => amounts[x.id] !== undefined)) await this.prisma.cashPlanLine.update({ where: { id: l.id }, data: { approvedAmount: amounts[l.id] } });
        await this.approvals.decide(id, req.auth.sub, !back, dto.note);
        if (back) await this.prisma.cashPlanLine.updateMany({ where: { id: { in: group.map((l) => l.id) } }, data: { rejectReason: dto.note!, ...(dto.action === 'RETURN' && { approvalRequestId: null }) } });
        done += group.length;
      } catch (e) { failed.push(...group.map((l) => ({ id: l.id, reason: (e as Error).message }))); }
    }
    return { done, failed };
  }

  /** «Trình»: the month's draft and returned lines (of one legal entity, if picked) go to control and approval together. */
  @Post('submit')
  @Need('fin.cash', 'fin.budget')
  async submit(@Body(body(BatchDto)) dto: BatchDto, @Req() req: AuthedRequest) {
    const lines = (await this.withStatus(await this.batch(dto), req)).filter((l) => l.status === 'DRAFT' || l.status === 'REJECTED');
    if (!lines.length) throw new BadRequestException('Không có dòng nháp nào để trình.');
    return { approvalId: await this.send(lines, dto, req), lines: lines.length };
  }

  /** One approval request for the lines of one month and round. */
  private async send(lines: { id: string; amount: string }[], dto: BatchDto, req: AuthedRequest) {
    const total = lines.reduce((s, l) => s + BigInt(l.amount), 0n);
    const what = `${dto.direction === 'IN' ? 'Kế hoạch thu' : 'Kế hoạch chi'} tháng ${monthLabel(dto.month)} lần ${dto.round ?? 1}`;
    const request = await this.approvals.submit({
      ruleCode: CASH_PLAN_RULE, docRef: `CASH_PLAN/${dto.direction}/${dto.month}/${dto.round ?? 1}/${dto.entityCode ?? 'ALL'}/${Date.now()}`,
      title: `${what}${dto.entityCode ? ` · ${dto.entityCode}` : ''}: ${lines.length} dòng`, link: `/${dto.direction === 'IN' ? 'ke-hoach-thu-thang' : 'ke-hoach-chi-thang'}?month=${dto.month}`,
      amount: Number(total), projectCode: null, createdById: req.auth.sub, payload: { lineIds: lines.map((l) => l.id) },
    });
    await this.prisma.cashPlanLine.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { approvalRequestId: request.id, rejectReason: '' } });
    // «Mở hồ sơ gốc» opens just the lines sent in this batch, not page 1 of the whole month (QA 02/12).
    await this.prisma.approvalRequest.update({ where: { id: request.id }, data: { link: `${request.link ?? ''}&round=${dto.round ?? 1}&approval=${request.id}` } });
    return request.id;
  }

  /** Moves some lines of a pending request to a copy of it, same steps and decisions so far; all of them keeps the request. */
  private async split(requestId: string, ids: Set<string>) {
    const all = await this.prisma.cashPlanLine.findMany({ where: { approvalRequestId: requestId }, select: { id: true, amount: true } });
    const picked = all.filter((l) => ids.has(l.id)), rest = all.filter((l) => !ids.has(l.id));
    if (!rest.length) return requestId;
    const r = await this.prisma.approvalRequest.findUniqueOrThrow({ where: { id: requestId }, include: { steps: true } });
    const sum = (xs: typeof all) => xs.reduce((s, l) => s + big(l.amount), 0n).toString();
    const title = (n: number) => r.title.replace(/: \d+ dòng$/, `: ${n} dòng`);
    const { id: _id, steps, createdAt: _at, search: _s, payload: _p, ...keep } = r;
    return this.prisma.$transaction(async (tx) => {
      const docRef = `${r.docRef}/${Date.now()}`;
      const copy = await tx.approvalRequest.create({
        data: {
          ...keep, percent: keep.percent ?? undefined, docRef, title: title(picked.length), amount: sum(picked), payload: { lineIds: picked.map((l) => l.id) }, search: searchText(title(picked.length), docRef),
          steps: { create: steps.map(({ id: _i, requestId: _r, ...st }) => st) },
        },
      });
      await tx.approvalRequest.update({ where: { id: r.id }, data: { title: title(rest.length), amount: sum(rest), payload: { lineIds: rest.map((l) => l.id) } } });
      await tx.cashPlanLine.updateMany({ where: { id: { in: picked.map((l) => l.id) } }, data: { approvalRequestId: copy.id } });
      return copy.id;
    });
  }

  /** After lines left or changed a pending request: its amount and list follow them, and with none left it is withdrawn. */
  private async refresh(requestId: string) {
    const lines = await this.prisma.cashPlanLine.findMany({ where: { approvalRequestId: requestId }, select: { id: true, amount: true } });
    const r = await this.prisma.approvalRequest.findUnique({ where: { id: requestId } });
    if (!r || r.status !== 'PENDING') return;
    await this.prisma.approvalRequest.update({
      where: { id: requestId },
      data: lines.length
        ? { title: r.title.replace(/: \d+ dòng$/, `: ${lines.length} dòng`), amount: lines.reduce((s, l) => s + big(l.amount), 0n).toString(), payload: { lineIds: lines.map((l) => l.id) } }
        : { status: 'CANCELLED', decidedAt: new Date() },
    });
  }

  /** «Kiểm soát toàn bộ» / «Phê duyệt toàn bộ»: each plan request of the month at the matching step, by the approval engine. */
  @Post('decide')
  @HttpCode(200)
  @Need('fin.view', 'fin.cash', 'fin.budget', 'fin.pay')
  async decide(@Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const ids = [...new Set((await this.batch(dto)).map((l) => l.approvalRequestId).filter((x): x is string => !!x))];
    const requests = await this.prisma.approvalRequest.findMany({ where: { id: { in: ids }, status: 'PENDING' }, select: { id: true, title: true, currentStep: true, steps: { orderBy: { order: 'asc' }, select: { check: true } } } });
    const done: string[] = [];
    const skipped: { title: string; reason: string }[] = [];
    for (const r of requests) {
      if (dto.action !== 'RETURN' && (r.steps[r.currentStep]?.check ?? false) !== (dto.action === 'CONTROL')) continue;
      try {
        await this.approvals.decide(r.id, req.auth.sub, dto.action !== 'RETURN', dto.action === 'RETURN' ? dto.note || 'Trả lại để lập lại' : undefined);
        if (dto.action === 'RETURN') await this.prisma.cashPlanLine.updateMany({ where: { approvalRequestId: r.id }, data: { rejectReason: dto.note || 'Trả lại để lập lại' } });
        done.push(r.title);
      } catch (e) { skipped.push({ title: r.title, reason: (e as Error).message }); }
    }
    if (!done.length && !skipped.length) throw new ConflictException(dto.action === 'CONTROL' ? 'Không có kế hoạch nào chờ kiểm soát.' : dto.action === 'RETURN' ? 'Không có kế hoạch nào đang chờ duyệt để trả lại.' : 'Không có kế hoạch nào chờ phê duyệt.');
    return { done, skipped };
  }

  /** FIN-15A «Số dư kế hoạch»: the opening balances months are planned from; without one, the summary uses the actual balance. */
  @Get('openings')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async openings(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.cashPlanOpening.findMany({ where: month && MONTH.test(month) ? { month } : {}, orderBy: [{ month: 'desc' }, { entityCode: 'asc' }, { round: 'asc' }], take: 500 });
    const names = new Map((await this.prisma.legalEntity.findMany({ where: { code: { in: rows.map((r) => r.entityCode).filter(Boolean) } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return { items: rows.map((r) => ({ ...r, amount: r.amount.toFixed(0), entityName: r.entityCode ? names.get(r.entityCode) ?? r.entityCode : null })), canEdit: can(req.auth, 'fin.cash', 'fin.budget') };
  }

  @Post('openings')
  @Need('fin.cash', 'fin.budget')
  async addOpening(@Body(body(OpeningDto)) dto: OpeningDto, @Req() req: AuthedRequest) {
    await this.checkEntity(dto.entityCode);
    return this.prisma.cashPlanOpening.create({ data: { entityCode: dto.entityCode ?? '', month: dto.month, round: dto.round ?? 1, amount: dto.amount, note: dto.note ?? '', createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { unique: 'Pháp nhân này đã có số dư kế hoạch của tháng và lần đó.' }));
  }

  @Patch('openings/:id')
  @Need('fin.cash', 'fin.budget')
  async editOpening(@Param('id', ParseUUIDPipe) id: string, @Body(body(OpeningFields)) dto: OpeningFields) {
    await this.checkEntity(dto.entityCode);
    return this.prisma.cashPlanOpening.update({ where: { id }, data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Pháp nhân này đã có số dư kế hoạch của tháng và lần đó.' }));
  }

  @Delete('openings/:id')
  @Need('fin.cash', 'fin.budget')
  async removeOpening(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.cashPlanOpening.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /**
   * FIN-12 «Kế hoạch dòng tiền năm»: the cash sheets of each legal entity's latest approved annual plan of the fiscal year
   * (FIN-AN01), by group and month, with the net running total. The plan's own approval counts: plans approved before
   * their lines carried a stamp have lines without one.
   */
  @Get('year')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async year(@Query('year') year: string | undefined, @Query('entity') entity: string | undefined) {
    const fy = Number(year) || fiscalYearOf(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const months = fiscalMonths(fy);
    const plans = await this.prisma.annualPlan.findMany({ where: { fiscalYear: fy, approvedAt: { not: null }, ...(entity && { entityCode: entity }) }, select: { id: true, entityCode: true }, orderBy: { version: 'desc' } });
    const latest = [...new Map(plans.reverse().map((p) => [p.entityCode, p.id])).values()];
    const lines = await this.prisma.cashPlanLine.findMany({ where: { annualPlanId: { in: latest }, month: { in: months } } });
    // Annual lines carry the fixed row keys of the annual cash sheets, not the cash-flow group names of the monthly plan.
    const rows = { IN: CASH_IN_ROWS as Record<string, string>, OUT: CASH_OUT_ROWS as Record<string, string> };
    const grid = (dir: 'IN' | 'OUT') => Object.entries(rows[dir]).map(([key, group]) => {
      const cells = months.map((m) => lines.filter((l) => l.direction === dir && cashRow(dir, l.category) === key && l.month === m).reduce((s, l) => s + big(l.amount), 0n));
      return { group, cells: cells.map(String), total: cells.reduce((s, v) => s + v, 0n).toString() };
    }).filter((r) => r.total !== '0');
    const sumCol = (rows: { cells: string[] }[], i: number) => rows.reduce((s, r) => s + BigInt(r.cells[i]!), 0n);
    const inflow = grid('IN'), outflow = grid('OUT');
    let running = 0n;
    const net = months.map((_, i) => { const v = sumCol(inflow, i) - sumCol(outflow, i); running += v; return { net: v.toString(), cumulative: running.toString() }; });
    return { year: fy, months, inflow, outflow, net };
  }

  /** FIN-15 «Tổng hợp KH ngân sách»: the month's opening, approved plan in and out by group, and the planned closing. */
  @Get('summary')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async summary(@Query('month') month: string | undefined, @Query('entity') entity: string | undefined) {
    const m = month && MONTH.test(month) ? month : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    const lines = await this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, month: m, approvedAt: { not: null }, ...(entity && { entityCode: entity }) } });
    const names = { IN: await cashGroups(this.prisma, 'IN', true), OUT: await cashGroups(this.prisma, 'OUT', true) };
    const by = (dir: 'IN' | 'OUT') => names[dir].map((g) => {
      const xs = lines.filter((l) => l.direction === dir && l.category === g);
      return { group: g, count: xs.length, amount: xs.reduce((s, l) => s + big(l.approvedAmount ?? l.amount), 0n).toString() };
    }).filter((r) => r.count);
    const inflow = by('IN'), outflow = by('OUT');
    const total = (xs: { amount: string }[]) => xs.reduce((s, r) => s + BigInt(r.amount), 0n);
    const planned = await this.prisma.cashPlanOpening.findMany({ where: { month: m, ...(entity ? { entityCode: entity } : {}) }, orderBy: { round: 'asc' } });
    // The latest round of each legal entity's planned opening; without any, the actual balance before the 1st.
    const latest = new Map(planned.map((p) => [p.entityCode, big(p.amount)]));
    let opening = latest.size ? [...latest.values()].reduce((s, v) => s + v, 0n) : await this.openingOf(m, entity);
    // Toàn Khối with only some entities planned: the others count with their actual balance, not as zero.
    // shortcut: a balance typed against no registered account, or an account with neither entity nor project, drops out here.
    if (!entity && latest.size && !latest.has('')) {
      for (const e of await this.prisma.legalEntity.findMany({ where: { active: true, code: { notIn: [...latest.keys()] } }, select: { code: true } })) opening! += (await this.openingOf(m, e.code)) ?? 0n;
    }
    // None of our spend requests name a plan line yet, so every approved request due in the month is outside the plan.
    const outside = await this.prisma.spendRequest.aggregate({ where: { status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] }, dueOn: { gte: new Date(`${m}-01`), lt: new Date(`${addMonths(m, 1)}-01`) }, ...(entity && { projectCode: { in: await this.projectsOf(entity) } }) }, _count: true, _sum: { amount: true } });
    return {
      month: m, opening: opening?.toString() ?? null, inflow, outflow, totalIn: total(inflow).toString(), totalOut: total(outflow).toString(),
      closing: ((opening ?? 0n) + total(inflow) - total(outflow)).toString(), outside: { count: outside._count, amount: big(outside._sum.amount).toString() },
    };
  }

  /** FIN-16 «Báo cáo thực hiện ngân sách»: approved plan against what was received and paid in the month, by group. */
  @Get('execution')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async execution(@Query('month') month: string | undefined, @Query('entity') entity: string | undefined) {
    const m = month && MONTH.test(month) ? month : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    const lines = await this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, month: m, approvedAt: { not: null }, ...(entity && { entityCode: entity }) } });
    const add = (map: Map<string, bigint>, g: string, v: bigint) => map.set(g, (map.get(g) ?? 0n) + v);
    const plan = { IN: new Map<string, bigint>(), OUT: new Map<string, bigint>() };
    for (const l of lines) add(plan[l.direction], l.category, big(l.approvedAmount ?? l.amount));
    const actual = await this.actuals(m, entity || null);
    const inRows = execution(await cashGroups(this.prisma, 'IN', true), plan.IN, actual.IN), outRows = execution(await cashGroups(this.prisma, 'OUT', true), plan.OUT, actual.OUT);
    const tot = (xs: { plan: string; actual: string }[]) => { const p = xs.reduce((s, r) => s + BigInt(r.plan), 0n), a = xs.reduce((s, r) => s + BigInt(r.actual), 0n); return { plan: p.toString(), actual: a.toString(), left: (p - a).toString(), done: p > 0n ? Number((a * 1000n) / p) / 10 : null }; };
    return { month: m, inflow: inRows, outflow: outRows, totalIn: tot(inRows), totalOut: tot(outRows) };
  }

  /** Receipts, payments and loan moves of a month by cash-flow group, for the whole Khối or one legal entity's projects. */
  private async actuals(m: string, entity: string | null) {
    const on = { gte: new Date(`${m}-01`), lt: new Date(`${addMonths(m, 1)}-01`) };
    const projects = entity ? await this.projectsOf(entity) : null;
    // A receipt or payment on a credit line wrote its drawdown or repayment there, which counts below; it is not counted twice.
    const [receipts, cash, payments, draws, repays, installments] = await Promise.all([
      this.prisma.saleReceipt.findMany({ where: { paidOn: on, ...(projects && { contract: { projectCode: { in: projects } } }) }, select: { kind: true, amount: true } }),
      this.prisma.cashReceipt.findMany({ where: { receivedOn: on, creditLimitId: null, ...(entity && { entityCode: entity }) }, select: { category: true, amount: true } }),
      // A request names its legal entity; older ones only through their project's investor.
      this.prisma.spendPayment.findMany({ where: { paidOn: on, creditLimitId: null, ...(entity && { request: { OR: [{ entityCode: entity }, { entityCode: null, projectCode: { in: projects! } }] } }) }, select: { amount: true, request: { select: { kind: true, planLineId: true, category: true } } } }),
      this.prisma.loanTransaction.findMany({ where: { on, kind: 'DRAW', ...(entity && { limit: { entityCode: entity } }) }, select: { amount: true } }),
      this.prisma.loanTransaction.findMany({ where: { on, kind: 'REPAY', ...(entity && { limit: { entityCode: entity } }) }, select: { amount: true } }),
      this.prisma.termInstallment.findMany({ where: { paidOn: on, ...(entity && { loan: { entityCode: entity } }) }, select: { paidPrincipal: true } }),
    ]);
    const add = (map: Map<string, bigint>, g: string, v: bigint) => map.set(g, (map.get(g) ?? 0n) + v);
    const actual = { IN: new Map<string, bigint>(), OUT: new Map<string, bigint>() };
    const planned = new Map((await this.prisma.cashPlanLine.findMany({ where: { id: { in: payments.map((p) => p.request.planLineId).filter((x): x is string => !!x) } }, select: { id: true, category: true } })).map((l) => [l.id, l.category]));
    for (const r of receipts) add(actual.IN, inGroup(r.kind), big(r.amount));
    for (const r of cash) add(actual.IN, r.category, big(r.amount));
    for (const d of draws) add(actual.IN, 'Giải ngân vay', big(d.amount));
    for (const p of payments) add(actual.OUT, p.request.category || (p.request.planLineId && planned.get(p.request.planLineId)) || OUT_GROUP[p.request.kind], big(p.amount));
    for (const r of repays) add(actual.OUT, 'Trả nợ vay', big(r.amount));
    for (const i of installments) add(actual.OUT, 'Trả nợ vay', big(i.paidPrincipal));
    return actual;
  }

  /**
   * «Đã thu / Đã chi, % HT» per approved line, as HTQT counts it: the receipts and payments written against the line. A group
   * where nothing is tied to a line yet (records typed before lines were linked) shares its month's actual among its lines
   * in proportion to their approved amounts; a fresh line never picks up money that belongs to no line.
   */
  private async withDone<T extends { id: string; month: string; entityCode: string | null; direction: 'IN' | 'OUT'; category: string; status: string; amount: string; approvedAmount: string | null }>(rows: T[], all: T[]) {
    const approved = all.filter((r) => r.status === 'APPROVED');
    const keys = [...new Set(rows.filter((r) => r.status === 'APPROVED').map((r) => `${r.month}|${r.entityCode ?? ''}`))];
    if (!keys.length || keys.length > 24) return rows.map((r) => ({ ...r, done: null as string | null, donePct: null as number | null }));
    const acts = new Map(await Promise.all(keys.map(async (k) => [k, await this.actuals(k.split('|')[0]!, k.split('|')[1] || null)] as const)));
    const ids = approved.map((r) => r.id);
    const [linkedIn, linkedOut] = await Promise.all([
      this.prisma.cashReceipt.groupBy({ by: ['planLineId'], where: { planLineId: { in: ids } }, _sum: { amount: true } }),
      this.prisma.spendRequest.groupBy({ by: ['planLineId'], where: { planLineId: { in: ids } }, _sum: { paidAmount: true } }),
    ]);
    const direct = new Map<string, bigint>([...linkedIn.map((x) => [x.planLineId!, big(x._sum.amount)] as const), ...linkedOut.map((x) => [x.planLineId!, big(x._sum.paidAmount)] as const)]);
    const share = new Map<string, bigint>(), tied = new Set<string>();
    for (const r of approved) {
      const k = `${r.month}|${r.entityCode ?? ''}|${r.direction}|${r.category}`;
      share.set(k, (share.get(k) ?? 0n) + BigInt(r.approvedAmount ?? r.amount));
      if (direct.get(r.id)) tied.add(k);
    }
    return rows.map((r) => {
      if (r.status !== 'APPROVED') return { ...r, done: null, donePct: null };
      const k = `${r.month}|${r.entityCode ?? ''}|${r.direction}|${r.category}`;
      const planned = BigInt(r.approvedAmount ?? r.amount), group = share.get(k) ?? 0n;
      const act = acts.get(`${r.month}|${r.entityCode ?? ''}`)![r.direction].get(r.category) ?? 0n;
      const done = tied.has(k) ? direct.get(r.id) ?? 0n : group > 0n ? (act * planned) / group : 0n;
      return { ...r, done: done.toString(), donePct: planned > 0n ? Number((done * 1000n) / planned) / 10 : null };
    });
  }

  /** FIN-11 «Điều chỉnh kế hoạch»: approved month lines, each with the adjustment waiting on it, if any. */
  @Get('adjustments')
  @Need('fin.view', 'fin.cash', 'fin.budget')
  async adjustments(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest) {
    const month = q.month && MONTH.test(q.month) ? q.month : undefined;
    const where = { planned: true, ...MONTH_LINE, approvedAt: { not: null }, ...(month && { month }), ...((q.direction === 'IN' || q.direction === 'OUT') && { direction: q.direction as 'IN' | 'OUT' }), ...(q.entity && { entityCode: q.entity }) };
    const lines = await this.prisma.cashPlanLine.findMany({ where, orderBy: [{ month: 'desc' }, { direction: 'asc' }, { category: 'asc' }], take: 3000 });
    const children = await this.prisma.cashPlanLine.findMany({ where: { parentId: { in: lines.map((l) => l.id) }, approvedAt: null, ...MONTH_LINE }, orderBy: { createdAt: 'asc' } });
    const parentOf = new Map(children.map((c) => [c.id, c.parentId!]));
    // The latest unapproved adjustment of each line, rejected ones included so the planner sees why.
    const byParent = new Map((await this.withStatus(children, req)).map((c) => [parentOf.get(c.id)!, c]));
    const versions = new Map(lines.map((l) => [l.id, l.version]));
    const text = q.q?.trim() ? fold(q.q.trim()) : '';
    const rows = (await this.withStatus(lines, req)).filter((r) => !text || fold(`${r.category} ${r.counterparty} ${r.note} ${r.entityName ?? ''}`).includes(text)).map((r) => ({ ...r, version: versions.get(r.id)! }));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return { items: rows.slice(page * size, page * size + size).map((r) => ({ ...r, adjustment: byParent.get(r.id) ?? null })), total: rows.length, canEdit: can(req.auth, 'fin.cash', 'fin.budget') };
  }

  /** Adjusting an approved line makes a new version that goes to control and approval at once; the old one counts until then. */
  @Post(':id/adjust')
  @Need('fin.cash', 'fin.budget')
  async adjust(@Param('id', ParseUUIDPipe) id: string, @Body(body(AdjustDto)) dto: AdjustDto, @Req() req: AuthedRequest) {
    const cur = await this.line(id);
    const problem = await this.unadjustable(cur, req);
    if (problem) throw new ConflictException(problem);
    const line = await this.newVersion(cur, dto, req.auth.sub);
    const word = cur.direction === 'IN' ? 'thu' : 'chi';
    const request = await this.approvals.submit({
      ruleCode: CASH_PLAN_RULE, docRef: `CASH_PLAN/ADJUST/${line.id}`, title: `Điều chỉnh kế hoạch ${word} tháng ${monthLabel(cur.month)} · ${cur.category}: ${Number(cur.amount.toFixed(0)).toLocaleString('vi-VN')} → ${Number(dto.amount).toLocaleString('vi-VN')}`,
      link: '/dieu-chinh-ke-hoach', amount: Number(dto.amount), projectCode: null, createdById: req.auth.sub, payload: { lineIds: [line.id] },
    });
    await this.prisma.cashPlanLine.update({ where: { id: line.id }, data: { approvalRequestId: request.id } });
    return { id: line.id, version: line.version, approvalId: request.id };
  }

  /**
   * Customer log 02/12: adjusting line by line is slow. «Tải mẫu» lists the approved lines (this month on, or the screen's filter)
   * with «Giá trị mới» and «Lý do» to fill; the filled sheet is checked row by row and the ticked rows go up as one request.
   */
  @Get('adjustments/import/template')
  @Need('fin.cash', 'fin.budget')
  async adjustTemplate(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest, @Res() res: Response) {
    const from = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    const rows: Record<string, string | number | null>[] = [];
    for (let page = 0; ; page++) {
      const p = await this.adjustments({ ...q, page: String(page), size: '100' }, req);
      for (const l of p.items) {
        if ((l.adjustment && l.adjustment.status !== 'REJECTED') || (!q.month && l.month < from)) continue;
        rows.push({ 'Mã dòng': l.id, 'Loại': l.direction === 'IN' ? 'Thu' : 'Chi', 'Pháp nhân': l.entityCode ?? '', 'Kỳ': monthLabel(l.month), 'Nhóm dòng tiền': l.category, 'Đối tượng': l.counterparty, 'Nội dung': l.note, 'Giá trị hiện tại': Number(l.amount), 'Giá trị mới': null, 'Ngày dự kiến': '', 'Lý do': '' });
      }
      if ((page + 1) * 100 >= p.total) break;
    }
    const cols = ['Mã dòng', 'Loại', 'Pháp nhân', 'Kỳ', 'Nhóm dòng tiền', 'Đối tượng', 'Nội dung', 'Giá trị hiện tại', 'Giá trị mới', 'Ngày dự kiến', 'Lý do'];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-dieu-chinh-ke-hoach.xlsx')}`);
    res.send(await writeSheet('Điều chỉnh', cols.map((c) => ({ header: c, key: c, width: c === 'Mã dòng' ? 38 : 20 })), rows));
  }

  @Post('adjustments/import/preview')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async adjustPreview(@UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    return { rows: (await this.adjustRows(upload, req)).map(({ todo: _, ...r }) => r) };
  }

  @Post('adjustments/import/commit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async adjustCommit(@UploadedFile() upload: Express.Multer.File | undefined, @Body() b: Record<string, string>, @Req() req: AuthedRequest) {
    const wanted = new Set((b.rows ?? '').split(',').map(Number));
    const rows = (await this.adjustRows(upload, req)).filter((r) => wanted.has(r.row));
    const failed = rows.filter((r) => r.status === 'error').map((r) => ({ row: r.row, message: r.errors.join(' · ') }));
    const todo = rows.flatMap((r) => (r.todo ? [r.todo] : []));
    if (!todo.length) return { created: 0, failed };
    const lines = await this.prisma.$transaction(async (tx) => Promise.all(todo.map((t) => this.newVersion(t.cur, t.dto, req.auth.sub, tx))));
    const request = await this.approvals.submit({
      ruleCode: CASH_PLAN_RULE, docRef: `CASH_PLAN/ADJUST/${lines[0]!.id}`, title: `Điều chỉnh ${lines.length} dòng kế hoạch từ Excel`,
      link: '/dieu-chinh-ke-hoach', amount: todo.reduce((s, t) => s + Number(t.dto.amount), 0), projectCode: null, createdById: req.auth.sub, payload: { lineIds: lines.map((l) => l.id) },
    });
    await this.prisma.cashPlanLine.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { approvalRequestId: request.id } });
    return { created: lines.length, failed };
  }

  /** Rows of the filled sheet that carry a new value, each checked by the same rules as «Điều chỉnh» on one line. */
  private async adjustRows(upload: Express.Multer.File | undefined, req: AuthedRequest) {
    if (!upload) throw new BadRequestException('Chọn file Excel.');
    const raw = await readRows(upload.buffer).catch(() => { throw new BadRequestException('File không đọc được; dùng file mẫu .xlsx.'); });
    const seen = new Set<string>();
    const out: { row: number; status: 'ok' | 'error'; errors: string[]; labels: Record<string, string | number | null>; todo?: { cur: CashPlanLine; dto: AdjustDto } }[] = [];
    for (const [i, r] of raw.entries()) {
      const value = (r['giá trị mới'] ?? '').trim();
      if (!value) continue;
      const amount = amountOf(value);
      const reason = (r['lý do'] ?? '').trim();
      const when = (r['ngày dự kiến'] ?? '').trim();
      const expectedOn = when ? dateOf(when) : null;
      const id = (r['mã dòng'] ?? '').trim();
      const cur = /^[0-9a-f-]{36}$/i.test(id) ? await this.prisma.cashPlanLine.findFirst({ where: { id, planned: true, ...MONTH_LINE } }) : null;
      const errors = [
        !cur && 'Không tìm thấy mã dòng (dùng file mẫu điều chỉnh)', (!amount || BigInt(amount) < 0n) && 'Giá trị mới không hợp lệ', reason.length < 3 && 'Ghi lý do điều chỉnh',
        when && !expectedOn && 'Ngày dự kiến ghi dd/mm/yyyy', cur && seen.has(cur.id) && 'Dòng kế hoạch bị lặp', cur && (await this.unadjustable(cur, req)),
      ].filter((e): e is string => !!e);
      if (cur) seen.add(cur.id);
      const labels = { entity: cur?.entityCode ?? r['pháp nhân'] ?? '', item: cur?.category ?? r['nhóm dòng tiền'] ?? '', month: cur ? monthLabel(cur.month) : r['kỳ'] ?? '', content: reason, amount: amount ? Number(amount) : null };
      out.push({ row: i + 2, status: errors.length ? 'error' : 'ok', errors, labels, ...(!errors.length && { todo: { cur: cur!, dto: { amount: amount!, reason, ...(expectedOn && { expectedOn }) } } }) });
    }
    if (!out.length) throw new BadRequestException('Không có dòng nào ghi «Giá trị mới».');
    return out;
  }

  private async unadjustable(cur: CashPlanLine, req: AuthedRequest) {
    if (!cur.approvedAt) return 'Chỉ điều chỉnh được dòng kế hoạch đã duyệt.';
    const open = await this.withStatus(await this.prisma.cashPlanLine.findMany({ where: { parentId: cur.id, approvedAt: null, ...MONTH_LINE } }), req);
    return open.some((x) => x.status !== 'REJECTED') ? 'Dòng này đang có một điều chỉnh chờ duyệt.' : null;
  }

  private newVersion(cur: CashPlanLine, dto: AdjustDto, userId: string, db: Pick<PrismaService, 'cashPlanLine'> = this.prisma) {
    return db.cashPlanLine.create({
      data: {
        planned: true, direction: cur.direction, month: cur.month, round: cur.round, entityCode: cur.entityCode, projectCode: cur.projectCode, category: cur.category, counterparty: cur.counterparty,
        note: `[ĐC] ${dto.reason}`, amount: dto.amount, expectedOn: dto.expectedOn ? new Date(dto.expectedOn) : cur.expectedOn, parentId: cur.id, version: cur.version + 1, createdById: userId,
      },
    });
  }

  @Get('import/template')
  async importTemplate(@Res() res: Response) {
    const m = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    const sample = {
      'Pháp nhân': 'Mã hoặc tên pháp nhân', 'Phòng ban': '', 'Nhóm dòng tiền': (await cashGroups(this.prisma, 'IN'))[0] ?? '', 'Khách hàng/Đối tượng': '', 'Năm': Number(m.slice(0, 4)), 'Tháng': Number(m.slice(5, 7)),
      'Ngày dự kiến': '', 'Nội dung': '', 'Giá trị': 0, 'Khả năng thu/Ưu tiên': 90, 'Ghi chú': '',
    };
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Mau-ke-hoach-thang.xlsx')}`);
    res.send(await writeSheet('Kế hoạch tháng', IMPORT_COLUMNS.map((c) => ({ header: c, key: c, width: 22 })), [sample]));
  }

  /** «Tải Excel lên» on Kế hoạch thu / chi tháng: rows become draft lines of the month and round on screen. */
  @Post('import/preview')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importPreview(@UploadedFile() upload: Express.Multer.File | undefined, @Body() b: Record<string, string>) {
    const rows = await this.readImport(upload, b);
    return { rows: rows.map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { entity: r.entityCode ?? undefined, item: r.category, month: monthLabel(r.month), content: r.note || r.counterparty, amount: r.amount ? Number(r.amount) : null } })) };
  }

  @Post('import/commit')
  @HttpCode(200)
  @Need('fin.cash', 'fin.budget')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importCommit(@UploadedFile() upload: Express.Multer.File | undefined, @Body() b: Record<string, string>, @Req() req: AuthedRequest) {
    const wanted = new Set(String(b.rows ?? '').split(',').map(Number).filter(Boolean));
    const failed: { row: number; message: string }[] = [];
    let created = 0;
    for (const r of (await this.readImport(upload, b)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      await this.prisma.cashPlanLine.create({
        data: {
          planned: true, direction: r.direction, month: r.month, round: r.round, entityCode: r.entityCode, category: r.category, counterparty: r.counterparty, note: r.note, amount: r.amount!,
          expectedOn: r.expectedOn ? new Date(r.expectedOn) : null, department: r.department, priority: r.priority, collectionProb: r.collectionProb, source: 'IMPORT', createdById: req.auth.sub,
        },
      });
      created++;
    }
    return { created, failed };
  }

  private async readImport(upload: Express.Multer.File | undefined, b: Record<string, string>) {
    if (!upload) throw new BadRequestException('Chọn file Excel.');
    const direction = b.direction === 'IN' ? 'IN' as const : b.direction === 'OUT' ? 'OUT' as const : null;
    if (!direction || !MONTH.test(b.month ?? '')) throw new BadRequestException('Chọn thu hoặc chi và tháng kế hoạch.');
    const round = Math.min(9, Math.max(1, Number(b.round) || 1));
    const [groups, entities] = await Promise.all([
      this.prisma.cashFlowGroup.findMany({ where: { direction, active: true }, select: { code: true, name: true } }), this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
    ]);
    const raw = await readRows(upload.buffer).catch(() => { throw new BadRequestException('File không đọc được; dùng file mẫu .xlsx.'); });
    // Both this app's earlier template and the Khối's old file are read: the first column found of each list wins.
    const cell = (r: Record<string, string>, ...names: string[]) => (names.map((n) => r[n]).find((v) => v !== undefined && v !== '') ?? '').trim();
    const match = <T extends { code: string; name: string }>(xs: T[], v: string) => xs.find((x) => x.code.toLowerCase() === v.toLowerCase() || fold(x.name) === fold(v));
    return raw.map((r, i) => {
      const errors: string[] = [];
      const entityText = cell(r, 'pháp nhân');
      const entity = entityText ? match(entities, entityText) : null;
      if (entityText && !entity) errors.push(`Không tìm thấy pháp nhân «${entityText}»`);
      const groupText = cell(r, 'nhóm dòng tiền', 'nhóm');
      const category = match(groups, groupText)?.name ?? groupText;
      if (!groups.some((g) => g.name === category)) errors.push(`Nhóm «${category}» không có trong danh mục ${direction === 'IN' ? 'thu' : 'chi'}`);
      const amount = amountOf(cell(r, 'giá trị', 'số tiền'));
      if (!amount || BigInt(amount) <= 0n) errors.push('Giá trị phải lớn hơn 0');
      const expectedText = cell(r, 'ngày dự kiến');
      const expectedOn = expectedText ? dateOf(expectedText) : null;
      if (expectedText && !expectedOn) errors.push('Ngày dự kiến ghi dd/mm/yyyy');
      const year = cell(r, 'năm'), mon = cell(r, 'tháng');
      const month = year || mon ? `${year || b.month!.slice(0, 4)}-${(mon || b.month!.slice(5, 7)).padStart(2, '0')}` : b.month!;
      if (!MONTH.test(month) || Number(month.slice(5, 7)) < 1 || Number(month.slice(5, 7)) > 12) errors.push('Năm / Tháng không hợp lệ');
      const probText = direction === 'OUT' ? '' : cell(r, 'khả năng thu', 'khả năng thu (%)', 'khả năng thu/ưu tiên').replace('%', '').replace(',', '.');
      // The old file kept a share (0.9); a person types a percent (90).
      const prob = probText ? Math.round(Number(probText) <= 1 ? Number(probText) * 100 : Number(probText)) : null;
      if (prob !== null && !(prob >= 0 && prob <= 100)) errors.push('Khả năng thu ghi từ 0 đến 100%');
      const remark = cell(r, 'ghi chú');
      return {
        row: i + 2, errors, direction, month, round, entityCode: entity?.code ?? null, category, counterparty: cell(r, 'khách hàng/đối tượng', 'đối tượng', 'đối tác').slice(0, 200),
        // shortcut: «Ghi chú» joins «Nội dung», the line has one text field; give it a column of its own if they need it apart.
        note: [cell(r, 'nội dung'), remark].filter(Boolean).join(' · ').slice(0, 1000), amount, expectedOn,
        department: cell(r, 'phòng ban').slice(0, 120), priority: direction === 'OUT' ? cell(r, 'ưu tiên', 'khả năng thu/ưu tiên').slice(0, 60) : '', collectionProb: direction === 'IN' ? prob : null,
      };
    });
  }

  private async withStatus(lines: CashPlanLine[], req: AuthedRequest) {
    const ids = [...new Set(lines.map((l) => l.approvalRequestId).filter((x): x is string => !!x))];
    const requests = new Map((await this.prisma.approvalRequest.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, currentStep: true, steps: { orderBy: { order: 'asc' }, select: { check: true, label: true, positionCode: true } } } })).map((r) => [r.id, r]));
    const entities = new Map((await this.prisma.legalEntity.findMany({ where: { code: { in: [...new Set(lines.map((l) => l.entityCode).filter((x): x is string => !!x))] } }, select: { code: true, name: true } })).map((e) => [e.code, e.name]));
    return lines.map((l) => {
      const r = l.approvalRequestId ? requests.get(l.approvalRequestId) : undefined;
      const step = r?.status === 'PENDING' ? r.steps[r.currentStep] : undefined;
      return {
        id: l.id, month: l.month, round: l.round, direction: l.direction, entityCode: l.entityCode, entityName: l.entityCode ? entities.get(l.entityCode) ?? null : null, projectCode: l.projectCode,
        category: l.category, counterparty: l.counterparty, note: l.note, amount: l.amount.toFixed(0), approvedAmount: l.approvedAmount?.toFixed(0) ?? null, expectedOn: day(l.expectedOn),
        department: l.department, priority: l.priority, collectionProb: l.collectionProb, rejectReason: l.rejectReason, source: l.source, approvalRequestId: l.approvalRequestId,
        status: planStatus(l, r ? { status: r.status, check: step?.check ?? false } : null), waitingOn: step ? { label: step.label, mine: req.auth.positions.includes(step.positionCode) } : null,
      };
    });
  }

  private batch(dto: BatchDto) {
    return this.prisma.cashPlanLine.findMany({ where: { planned: true, ...MONTH_LINE, direction: dto.direction, month: dto.month, round: dto.round ?? 1, ...(dto.entityCode && { entityCode: dto.entityCode }) } });
  }

  private async line(id: string) {
    const l = await this.prisma.cashPlanLine.findFirst({ where: { id, planned: true, ...MONTH_LINE } });
    if (!l) throw new NotFoundException('Không tìm thấy dòng kế hoạch.');
    return l;
  }

  private async checkEntity(code: string | null | undefined) {
    if (code && !(await this.prisma.legalEntity.findUnique({ where: { code } }))) throw new BadRequestException('Không tìm thấy pháp nhân.');
  }

  private async projectsOf(entity: string) {
    return (await this.prisma.project.findMany({ where: { investorCode: entity }, select: { code: true } })).map((p) => p.code);
  }

  /** The month's opening: the last balance of each account before the 1st; with a legal entity, its own and its projects' accounts. */
  private async openingOf(month: string, entity?: string) {
    const projects = entity ? await this.projectsOf(entity) : null;
    const balances = await this.prisma.cashBalance.findMany({ where: { on: { lt: new Date(`${month}-01`) }, ...(projects && { bankAccount: { OR: [{ entityCode: entity }, { projectCode: { in: projects } }] } }) }, orderBy: { on: 'asc' } });
    if (!balances.length) return null;
    const last = new Map<string, bigint>();
    for (const b of balances) last.set(b.account, big(b.amount));
    return [...last.values()].reduce((s, v) => s + v, 0n);
  }
}
