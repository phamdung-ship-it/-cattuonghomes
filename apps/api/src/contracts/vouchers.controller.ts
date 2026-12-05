import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines as multiline, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, type ListQuery } from '../common/list';
import type { CheckStep, OriginalCheck, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { ensureChecks, isLate, LINE_LABEL, lineInput, score, STEP_LABEL, TAB_LABEL, type LateRule, type Tab } from './vouchers';
import { stageOf } from './figures';
import { param } from '../cost/control';
import { WorkCalendar } from '../schedule/calendar';

const STEPS: CheckStep[] = ['BEFORE_SIGNING', 'ADVANCE', 'PAYMENT', 'ACCEPTANCE', 'SETTLEMENT', 'LIQUIDATION'];
const TABS = Object.keys(TAB_LABEL) as Tab[];
const RESULT_LABEL = { MET: 'Đạt', MISSING: 'Thiếu', COPY_FAILED: 'Bản lưu không đạt', AWAITING_CONFIRMATION: 'Chờ xác nhận điều kiện' } as const;
const HANDLING_LABEL = { BLOCK: 'Chặn', WARN: 'Cảnh báo', NONE: 'Không' } as const;

class AttachDto {
  @IsOptional() @IsUUID() fileId?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) documentRef?: string;
  @IsOptional() @IsDateString({ strict: true }) documentOn?: string;
}
class ConfirmDto {
  @IsBoolean() applies!: boolean;
  @Transform(multiline) @IsString() @Length(5, 1000, { message: 'Ghi lý do, ít nhất 5 ký tự.' }) reason!: string;
}
class OriginalDto {
  @IsIn(['MATCH', 'MISMATCH', 'NO_ORIGINAL']) result!: OriginalCheck;
  @IsOptional() @Transform(multiline) @IsString() @Length(0, 1000) note?: string;
}

const include = { lines: { orderBy: { sortOrder: 'asc' } }, contract: { select: { id: true, number: true, name: true, contractor: true, status: true, signedOn: true, settledValue: true, settlement: { select: { status: true } }, acceptances: { where: { kind: 'COMPLETION' }, select: { id: true }, take: 1 } } } } as const satisfies Prisma.DocumentCheckInclude;
type Check = Prisma.DocumentCheckGetPayload<{ include: typeof include }>;

/** SCR-T5-06 «Kiểm tra bộ chứng từ hợp đồng», with A3 (step ACCEPTANCE) and A4 (step SETTLEMENT) as its views. */
@Controller('document-checks')
export class VouchersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0, tabs: [], stats: null };
    await ensureChecks(this.prisma, q.project);
    const rule = await this.lateRule();
    const steps = listParam(q.step, STEPS);
    const all = (await this.prisma.documentCheck.findMany({
      where: { projectCode: q.project, ...(steps && { step: { in: steps } }), ...(q.q?.trim() && { contract: { search: { contains: fold(q.q.trim()) } } }) },
      include,
    })).map((c) => ({ c, s: this.score(c, rule) }));
    const contracts = [...new Map(all.map((x) => [x.c.contractId, { id: x.c.contractId, number: x.c.contract.number, name: x.c.contract.name }])).values()].sort((a, b) => (a.number ?? a.name).localeCompare(b.number ?? b.name));
    const ids = q.contract?.split(',');
    const picked = all.filter((x) => (!ids || ids.includes(x.c.contractId)) && (q.incomplete !== 'true' || x.s.unmetCount > 0));
    // Results are worked out per check, so a project's checks (tens, a few hundred) are scored whole and paged here.
    const tab = listParam(q.tab, TABS)?.[0];
    const shown = (tab ? picked.filter((x) => x.s.tabs.includes(tab)) : picked)
      .sort((a, b) => ['BLOCK', 'WARN', 'NONE'].indexOf(a.s.handling) - ['BLOCK', 'WARN', 'NONE'].indexOf(b.s.handling) || a.c.code.localeCompare(b.c.code));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    const active = await this.prisma.contract.count({ where: { projectCode: q.project, status: 'ACTIVE' } });
    const blocked = new Set(all.filter((x) => x.s.handling === 'BLOCK' && x.c.contract.status === 'ACTIVE').map((x) => x.c.contractId));
    return {
      total: shown.length,
      items: shown.slice(page * size, page * size + size).map((x) => this.row(x.c, x.s)),
      tabs: TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: picked.filter((x) => x.s.tabs.includes(t)).length })), contracts,
      stats: {
        checks: all.length, complete: all.filter((x) => x.s.unmetCount === 0).length, incomplete: all.filter((x) => x.s.unmetCount > 0).length,
        missingRequired: all.reduce((n, x) => n + x.c.lines.filter((l, i) => l.level === 'REQUIRED' && x.s.results[i] === 'MISSING').length, 0),
        contracts: new Set(all.map((x) => x.c.contractId)).size, activeContracts: active, blockedContracts: blocked.size,
        settlementRecords: steps?.includes('SETTLEMENT') ? all.filter((x) => x.c.objectKind === 'settlement').length : null,
      },
    };
  }

  /** «Pháp lý, chứng từ» mode of the contract list: each contract with its five steps. */
  @Get('by-contract')
  @Need('pm.contracts.view')
  async byContract(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0 };
    await ensureChecks(this.prisma, q.project);
    const where: Prisma.ContractWhereInput = { projectCode: q.project, ...(q.q?.trim() && { search: { contains: fold(q.q.trim()) } }), ...(q.kind && { kind: { in: q.kind.split(',') as never } }) };
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    const [contracts, total] = await Promise.all([
      this.prisma.contract.findMany({ where, orderBy: [{ number: 'asc' }, { id: 'asc' }], skip: page * size, take: size, include: { documentChecks: { include: { lines: true } } } }),
      this.prisma.contract.count({ where }),
    ]);
    return {
      total,
      items: contracts.map((c) => ({
        id: c.id, number: c.number, name: c.name, contractor: c.contractor, status: c.status, signedOn: day(c.signedOn), costCode: c.costCode, partyA: c.partyA,
        steps: Object.fromEntries(STEPS.map((st) => {
          const checks = c.documentChecks.filter((d) => d.step === st).map((d) => ({ id: d.id, s: score(d.lines.map((l) => lineInput(l)), d.historical) }));
          if (!checks.length) return [st, null];
          const worst = checks.find((x) => x.s.handling === 'BLOCK') ?? checks.find((x) => x.s.handling === 'WARN') ?? checks[0]!;
          return [st, { checks: checks.length, open: checks.filter((x) => x.s.unmetCount).length, handling: worst.s.handling, id: worst.id }];
        })),
      })),
    };
  }

  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.documentCheck.findUnique({ where: { id }, include });
    if (!c) throw new NotFoundException('Không tìm thấy phiếu kiểm tra.');
    return this.detail(c, req);
  }

  @Post('lines/:lineId/attach')
  @Need('pm.contracts')
  async attach(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(AttachDto)) dto: AttachDto, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    if (!dto.fileId && !dto.documentRef) throw new BadRequestException('Chọn tệp hoặc ghi số, ngày văn bản đáp ứng.');
    if (dto.fileId && !(await this.prisma.storedFile.findFirst({ where: { id: dto.fileId, ownerType: 'contract', ownerId: l.check.contractId } }))) throw new BadRequestException('Tệp phải thuộc thẻ Văn bản của chính hợp đồng này.');
    if (l.level === 'CONDITIONAL' && l.applicability === 'NOT_APPLICABLE') throw new ConflictException('Dòng không áp dụng.');
    await this.prisma.documentCheckLine.update({
      where: { id: lineId },
      data: { fileId: dto.fileId ?? null, documentRef: dto.documentRef ?? null, documentOn: dto.documentOn ? new Date(dto.documentOn) : null, attachedById: req.auth.sub, attachedAt: new Date(), originalCheck: null, originalById: null, originalAt: null, originalNote: '' },
    });
    return this.detail(await this.prisma.documentCheck.findUniqueOrThrow({ where: { id: l.checkId }, include }), req);
  }

  @Post('lines/:lineId/detach')
  @Need('pm.contracts')
  async detach(@Param('lineId', ParseUUIDPipe) lineId: string, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    await this.prisma.documentCheckLine.update({ where: { id: lineId }, data: { fileId: null, documentRef: null, documentOn: null, attachedById: null, attachedAt: null, originalCheck: null, originalById: null, originalAt: null, originalNote: '' } });
    return this.detail(await this.prisma.documentCheck.findUniqueOrThrow({ where: { id: l.checkId }, include }), req);
  }

  /** PCKS: whether a conditional line applies to this contract. */
  @Post('lines/:lineId/confirm')
  @Need('pm.vouchers.confirm')
  async confirm(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    if (l.level !== 'CONDITIONAL') throw new ConflictException('Chỉ dòng có điều kiện mới cần xác nhận.');
    await this.prisma.documentCheckLine.update({ where: { id: lineId }, data: { applicability: dto.applies ? 'APPLIES' : 'NOT_APPLICABLE', applicabilityReason: dto.reason, confirmedById: req.auth.sub, confirmedAt: new Date() } });
    return this.detail(await this.prisma.documentCheck.findUniqueOrThrow({ where: { id: l.checkId }, include }), req);
  }

  /** The copy against the original; whoever attached the paper does not check it. */
  @Post('lines/:lineId/original')
  @Need('pm.vouchers.original')
  async original(@Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(OriginalDto)) dto: OriginalDto, @Req() req: AuthedRequest) {
    const l = await this.line(lineId);
    if (!l.fileId && !l.documentRef) throw new ConflictException('Dòng chưa có văn bản đáp ứng.');
    if (l.attachedById === req.auth.sub) throw new ForbiddenException('Người gắn chứng từ không đối chiếu bản gốc của chính chứng từ đó.');
    await this.prisma.documentCheckLine.update({ where: { id: lineId }, data: { originalCheck: dto.result, originalNote: dto.note ?? '', originalById: req.auth.sub, originalAt: new Date() } });
    return this.detail(await this.prisma.documentCheck.findUniqueOrThrow({ where: { id: l.checkId }, include }), req);
  }

  private async line(id: string) {
    const l = await this.prisma.documentCheckLine.findUnique({ where: { id }, include: { check: true } });
    if (!l) throw new NotFoundException('Không tìm thấy dòng chứng từ.');
    return l;
  }

  private async lateRule(): Promise<LateRule> {
    const [start, maxDays, holidays] = await Promise.all([
      this.prisma.parameter.findUnique({ where: { code: 'TS-T3-NGAY-BAT-DAU-KIEM-SOAT' } }), param(this.prisma, 'TS-T4-LAP-BO-SUNG-NGAY-LV', 5), this.prisma.holiday.findMany({ select: { day: true } }),
    ]);
    const cal = new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
    return { start: start?.value ?? null, maxDays, workdays: (a, b) => cal.diff(a, b) };
  }

  private score(c: Check, rule: LateRule) {
    return score(c.lines.map((l) => lineInput(l, isLate(l, c.step, day(c.contract.signedOn), rule))), c.historical);
  }

  private row(c: Check, s: ReturnType<typeof score>) {
    return {
      id: c.id, code: c.code, step: c.step, stepLabel: STEP_LABEL[c.step], objectKind: c.objectKind, setCode: c.setCode, historical: c.historical,
      contract: { id: c.contract.id, number: c.contract.number, name: c.contract.name, contractor: c.contract.contractor, status: c.contract.status, signedOn: c.contract.signedOn },
      stage: stageOf(c.contract, c.contract.acceptances.length > 0), settlement: c.contract.settlement?.status ?? null,
      result: s.result, resultLabel: RESULT_LABEL[s.result], handling: s.handling, handlingLabel: HANDLING_LABEL[s.handling], lineCount: s.lineCount, unmetCount: s.unmetCount,
      missingCount: s.missingCount, percent: s.percent, tabs: s.tabs,
      missing: c.lines.filter((l, i) => l.level === 'REQUIRED' && s.results[i] === 'MISSING').map((l) => l.voucherCode),
    };
  }

  private async detail(c: Check, req: AuthedRequest) {
    const rule = await this.lateRule();
    const s = this.score(c, rule);
    const [types, files, people] = await Promise.all([
      this.prisma.voucherType.findMany({ where: { code: { in: c.lines.map((l) => l.voucherCode) } } }),
      this.prisma.storedFile.findMany({ where: { id: { in: c.lines.map((l) => l.fileId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: c.lines.flatMap((l) => [l.attachedById, l.confirmedById, l.originalById]).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    ]);
    const who = (id: string | null) => (id ? people.find((p) => p.id === id)?.fullName ?? '' : null);
    const mayAttach = can(req.auth, 'pm.contracts'), mayConfirm = can(req.auth, 'pm.vouchers.confirm'), mayCheck = can(req.auth, 'pm.vouchers.original');
    return {
      ...this.row(c, s),
      lines: c.lines.map((l, i) => {
        const answered = !!(l.fileId || l.documentRef);
        return {
          id: l.id, voucherCode: l.voucherCode, voucherName: types.find((t) => t.code === l.voucherCode)?.name ?? l.voucherCode, level: l.level, onMissing: l.onMissing, condition: l.condition,
          applicability: l.applicability, applicabilityReason: l.applicabilityReason, confirmedBy: who(l.confirmedById), confirmedAt: l.confirmedAt,
          file: l.fileId ? files.find((f) => f.id === l.fileId) ?? null : null, documentRef: l.documentRef, documentOn: day(l.documentOn), attachedBy: who(l.attachedById), attachedAt: l.attachedAt,
          originalCheck: l.originalCheck, originalNote: l.originalNote, originalBy: who(l.originalById), originalAt: l.originalAt,
          result: s.results[i], resultLabel: LINE_LABEL[s.results[i]!], late: answered && isLate(l, c.step, day(c.contract.signedOn), rule),
          can: {
            attach: mayAttach && !answered && s.results[i] !== 'NOT_APPLICABLE', detach: mayAttach && answered,
            confirm: mayConfirm && l.level === 'CONDITIONAL',
            original: mayCheck && answered && l.attachedById !== req.auth.sub,
          },
        };
      }),
    };
  }
}
