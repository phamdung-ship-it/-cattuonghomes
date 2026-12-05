import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { param } from '../cost/control';
import type { Prisma } from '../generated/prisma/client';
import { aiKey } from '../intake/ai-key';
import { MODELS } from '../intake/reader';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { AssistantService } from './assistant.service';
import { EXPECTED, score } from './benchmark';
import { runIndex } from './knowledge';

export const BENCHMARK_RULE = 'AI_BENCHMARK';
const READERS = ['system.ai', 'pm.aiBenchmark'] as const;
const RUN_REASONS = ['DATA_CHANGE', 'RULE_CHANGE', 'PERIODIC', 'ACCEPTANCE'] as const;

class PriceDto {
  @IsIn(['light', 'sharp']) role!: string;
  @Transform(trim) @IsString() @Length(1, 40) provider!: string;
  @Transform(trim) @IsString() @Length(1, 80) model!: string;
  @IsNumber() @Min(0) priceIn!: number;
  @IsNumber() @Min(0) priceOut!: number;
  @IsOptional() @IsNumber() @Min(0) priceCacheRead?: number;
  @IsOptional() @IsNumber() @Min(0) priceCacheWrite?: number;
  @IsInt() @Min(1000) @Max(100000) vndRate!: number;
  @IsDateString() validFrom!: string;
  @IsOptional() @IsDateString() validTo?: string | null;
}
class SetDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 200) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) minCorrect?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) minSourced?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) maxExpired?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) minField?: number;
  @IsOptional() @IsString() @Length(0, 20) projectCode?: string | null;
}
class QuestionDto {
  @Transform(trim) @IsString() @Length(2, 20) code!: string;
  @Transform(trim) @IsString() @Length(3, 1000) question!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) origin?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) module?: string;
  @IsIn(Object.keys(EXPECTED)) expected!: string;
  @IsOptional() @IsDateString() referenceOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) expectedSources?: string;
  @IsOptional() @IsString({ each: true }) requiredKeywords?: string[];
  @IsOptional() @IsString({ each: true }) forbiddenKeywords?: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) passRule?: string;
  @IsOptional() @IsBoolean() needsReview?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) reviewUnit?: string;
  @IsOptional() @IsBoolean() counted?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) notCountedReason?: string;
}
class RunDto {
  @IsString() setId!: string;
  @IsIn(RUN_REASONS) reason!: string;
}
class FeedbackStatusDto {
  @IsIn(['NEW', 'ACCEPTED', 'DISMISSED']) status!: string;
}
class ChunkDto {
  @IsBoolean() active!: boolean;
}

const startOfDay = (d: string) => new Date(`${d}T00:00:00+07:00`);
const money = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

/** SCR-AI-04 Quản trị Trợ lý AI, SCR-AI-02 Bộ câu hỏi chuẩn, SCR-AI-03 Chỉ mục tri thức, SCR-CM-14 Hàng chờ đề xuất AI. */
@Controller()
@UseGuards(AccessTokenGuard)
export class AiAdminController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AssistantService) private readonly assistant: AssistantService,
  ) {
    approvals.onApproved(BENCHMARK_RULE, async (r) => {
      const set = await this.prisma.aiBenchmarkSet.findFirst({ where: { requestId: r.id } });
      if (!set) return;
      // One version is in force: approving the next retires the one before.
      await this.prisma.aiBenchmarkSet.updateMany({ where: { status: 'APPROVED', id: { not: set.id } }, data: { status: 'RETIRED' } });
      await this.prisma.aiBenchmarkSet.update({ where: { id: set.id }, data: { status: 'APPROVED', approvedAt: new Date() } });
    });
  }

  @Get('ai-admin/usage')
  @Need('system.ai')
  async usage() {
    const now = new Date();
    const today = vnDay(now);
    const from30 = startOfDay(vnDay(new Date(now.getTime() - 29 * 86_400_000)));
    const [todayCalls, month, errors24, days, byStatus, bySeat, unpriced] = await Promise.all([
      this.prisma.aiCall.groupBy({ by: ['status'], where: { createdAt: { gte: startOfDay(today) } }, _count: true }),
      this.assistant.month(now),
      this.prisma.aiCall.count({ where: { status: 'ERROR', createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
      this.prisma.$queryRaw<{ day: string; calls: number; cost: number }[]>`
        SELECT to_char(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, count(*)::int AS calls, coalesce(sum(cost_vnd), 0)::float AS cost
          FROM ai_call WHERE created_at >= ${from30} GROUP BY 1 ORDER BY 1`,
      this.prisma.aiCall.groupBy({ by: ['status'], where: { createdAt: { gte: from30 } }, _count: true }),
      this.prisma.aiCall.groupBy({ by: ['seat'], where: { createdAt: { gte: from30 } }, _count: true, _sum: { costVnd: true } }),
      this.prisma.aiCall.count({ where: { createdAt: { gte: startOfDay(`${today.slice(0, 7)}-01`) }, costVnd: null, model: { not: '' }, status: { not: 'REFUSED' } } }),
    ]);
    const t = Object.fromEntries(todayCalls.map((c) => [c.status, c._count]));
    const total = todayCalls.reduce((s, c) => s + c._count, 0);
    const seats = new Map((await this.prisma.position.findMany({ select: { code: true, title: true } })).map((p) => [p.code, p.title]));
    return {
      today: { total, refused: t.REFUSED ?? 0, fallback: t.FALLBACK ?? 0, errors: t.ERROR ?? 0 },
      month: { ...month, percent: month.cap ? Math.round((month.spent / month.cap) * 100) : null, unpriced },
      errors24, keyConfigured: !!aiKey(), models: { light: MODELS.light(), sharp: MODELS.sharp() },
      days, byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
      bySeat: bySeat.map((s) => ({ seat: s.seat, title: s.seat ? seats.get(s.seat) ?? s.seat : null, count: s._count, cost: money(s._sum.costVnd) })).sort((a, b) => b.count - a.count),
    };
  }

  @Get('ai-admin/calls')
  @Need(...READERS)
  async calls(@Query() q: ListQuery) {
    const where: Prisma.AiCallWhereInput = {
      ...searchWhere(q.q), ...(q.task && { task: { in: q.task.split(',') } }), ...(listParam(q.status, ['OK', 'REFUSED', 'FALLBACK', 'ERROR']) && { status: { in: q.status!.split(',') } }),
      ...(q.model && { model: { in: q.model.split(',') } }), ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: startOfDay(q.from) }), ...(q.to && { lt: new Date(startOfDay(q.to).getTime() + 86_400_000) }) } }),
    };
    const [page, models] = await Promise.all([
      paged(this.prisma.aiCall.findMany({ where, omit: { search: true, userId: true }, ...pageArgs(q, ['createdAt', 'durationMs', 'inputTokens'], 'createdAt:desc') }), this.prisma.aiCall.count({ where })),
      this.prisma.aiCall.groupBy({ by: ['model'], where: { model: { not: '' } } }),
    ]);
    return { ...page, items: page.items.map((c) => ({ ...c, costVnd: money(c.costVnd), referenceOn: day(c.referenceOn) })), models: models.map((m) => m.model) };
  }

  @Get('ai-admin/prices')
  @Need('system.ai')
  async prices() {
    const rows = await this.prisma.aiModelPrice.findMany({ orderBy: [{ role: 'asc' }, { validFrom: 'desc' }] });
    // short list: one or two rows per model.
    return rows.map((p) => ({ ...p, priceIn: money(p.priceIn), priceOut: money(p.priceOut), priceCacheRead: money(p.priceCacheRead), priceCacheWrite: money(p.priceCacheWrite), validFrom: day(p.validFrom), validTo: day(p.validTo) }));
  }

  @Post('ai-admin/prices')
  @Need('system.ai')
  async addPrice(@Body(body(PriceDto)) dto: PriceDto) {
    return this.prisma.aiModelPrice.create({ data: this.priceData(dto) }).catch((e) => friendlyWriteError(e, { unique: 'Mô hình này đã có giá từ ngày đó.' }));
  }

  @Patch('ai-admin/prices/:id')
  @Need('system.ai')
  async editPrice(@Param('id', ParseUUIDPipe) id: string, @Body(body(PriceDto)) dto: PriceDto) {
    return this.prisma.aiModelPrice.update({ where: { id }, data: this.priceData(dto) }).catch((e) => friendlyWriteError(e, { unique: 'Mô hình này đã có giá từ ngày đó.' }));
  }

  @Delete('ai-admin/prices/:id')
  @HttpCode(200)
  @Need('system.ai')
  async deletePrice(@Param('id', ParseUUIDPipe) id: string) {
    // Costs already logged keep the price they were reckoned with.
    await this.prisma.aiModelPrice.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private priceData(d: PriceDto) {
    if (d.validTo && d.validTo <= d.validFrom) throw new BadRequestException('Ngày hết hiệu lực phải sau ngày hiệu lực.');
    return { role: d.role, provider: d.provider, model: d.model, priceIn: d.priceIn, priceOut: d.priceOut, priceCacheRead: d.priceCacheRead ?? 0, priceCacheWrite: d.priceCacheWrite ?? 0, vndRate: d.vndRate, validFrom: new Date(d.validFrom), validTo: d.validTo ? new Date(d.validTo) : null };
  }

  @Get('ai-admin/params')
  @Need('system.ai')
  async params() {
    // short list: the assistant's own TS-AI-* parameters, edited on «Tham số và quy tắc cảnh báo».
    return this.prisma.parameter.findMany({ where: { code: { startsWith: 'TS-AI-' } }, select: { code: true, name: true, value: true, unit: true, note: true }, orderBy: { code: 'asc' } });
  }

  @Get('ai-admin/sources')
  @Need('system.ai')
  async sources(@Query() q: ListQuery) {
    const where: Prisma.AiKnowledgeSourceWhereInput = {
      ...searchWhere(q.q), ...(q.kind && { kind: { in: q.kind.split(',') } }), ...(q.status && { status: { in: q.status.split(',') } }),
      ...(q.security && { security: { in: q.security.split(',') } }), ...(q.project && { projectCode: { in: q.project.split(',') } }),
    };
    const [page, counts, lastRun, lastTest] = await Promise.all([
      paged(this.prisma.aiKnowledgeSource.findMany({ where, omit: { search: true, digest: true }, ...pageArgs(q, ['title', 'indexedAt', 'chunkCount'], 'title:asc') }), this.prisma.aiKnowledgeSource.count({ where })),
      this.prisma.aiKnowledgeSource.groupBy({ by: ['status'], _count: true }),
      this.prisma.aiIndexRun.findFirst({ where: { finishedAt: { not: null } }, orderBy: { version: 'desc' } }),
      this.prisma.aiRegressionRun.findFirst({ where: { status: 'DONE' }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    ]);
    return {
      ...page, items: page.items.map((s) => ({ ...s, validFrom: day(s.validFrom), validTo: day(s.validTo) })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), lastRun,
      // «Cần chạy lại bộ câu hỏi chuẩn»: the index changed after the last regression run.
      needsRegression: !!lastRun && (lastRun.added > 0 || lastRun.removed > 0) && (!lastTest || lastTest.startedAt < lastRun.startedAt),
      canRun: true,
    };
  }

  @Get('ai-admin/sources/:id')
  @Need('system.ai')
  async source(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.prisma.aiKnowledgeSource.findUnique({ where: { id }, omit: { search: true, digest: true }, include: { chunks: { orderBy: { position: 'asc' }, select: { id: true, code: true, position: true, text: true, active: true } } } });
    if (!s) throw new NotFoundException('Không tìm thấy nguồn.');
    return { ...s, validFrom: day(s.validFrom), validTo: day(s.validTo) };
  }

  /** «Đánh dấu đoạn lỗi»: the chunk stays but is never quoted until put back. */
  @Patch('ai-admin/chunks/:id')
  @Need('system.ai')
  async chunk(@Param('id', ParseUUIDPipe) id: string, @Body(body(ChunkDto)) dto: ChunkDto) {
    return this.prisma.aiKnowledgeChunk.update({ where: { id }, data: { active: dto.active }, select: { id: true, active: true } }).catch((e) => friendlyWriteError(e));
  }

  @Get('ai-admin/index-runs')
  @Need('system.ai')
  async runs(@Query() q: ListQuery) {
    const where: Prisma.AiIndexRunWhereInput = q.trigger ? { trigger: { in: q.trigger.split(',') } } : {};
    const page = await paged(this.prisma.aiIndexRun.findMany({ where, ...pageArgs(q, ['startedAt', 'version'], 'version:desc') }), this.prisma.aiIndexRun.count({ where }));
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: page.items.map((r) => r.requestedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return { ...page, items: page.items.map((r) => ({ ...r, requestedBy: r.requestedById ? users.get(r.requestedById) ?? null : null })) };
  }

  @Post('ai-admin/index-runs')
  @Need('system.ai')
  async reindex(@Req() req: AuthedRequest) {
    if (await this.prisma.aiIndexRun.count({ where: { finishedAt: null, startedAt: { gte: new Date(Date.now() - 10 * 60_000) } } })) throw new ConflictException('Đang có lần nạp chưa xong.');
    return runIndex(this.prisma, 'REQUEST', req.auth.sub);
  }

  @Get('ai-benchmark/sets')
  @Need(...READERS)
  async sets(@Req() req: AuthedRequest) {
    const rows = await this.prisma.aiBenchmarkSet.findMany({ orderBy: { version: 'desc' }, include: { _count: { select: { questions: true } } } });
    // short list: one row per version.
    return { items: rows.map(({ _count, ...s }) => ({ ...s, questions: _count.questions })), canEdit: can(req.auth, 'pm.aiBenchmark') };
  }

  @Get('ai-benchmark/sets/:id')
  @Need(...READERS)
  async set(@Param('id', ParseUUIDPipe) id: string, @Query() q: ListQuery) {
    const s = await this.prisma.aiBenchmarkSet.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bộ câu hỏi.');
    const where: Prisma.AiBenchmarkQuestionWhereInput = {
      setId: id, ...(q.q && { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { question: { contains: q.q, mode: 'insensitive' } }] }),
      ...(q.expected && { expected: { in: q.expected.split(',') } }), ...(q.module && { module: { in: q.module.split(',') } }), ...(q.counted && { counted: q.counted === 'true' }),
    };
    const page = await paged(this.prisma.aiBenchmarkQuestion.findMany({ where, ...pageArgs(q, ['sortOrder', 'code'], 'sortOrder:asc') }), this.prisma.aiBenchmarkQuestion.count({ where }));
    const request = s.requestId ? await this.prisma.approvalRequest.findUnique({ where: { id: s.requestId }, select: { id: true, status: true } }) : null;
    return { set: { ...s, request }, ...page, items: page.items.map((x) => ({ ...x, referenceOn: day(x.referenceOn) })), expected: Object.entries(EXPECTED).map(([value, e]) => ({ value, label: e.label })) };
  }

  @Patch('ai-benchmark/sets/:id')
  @Need('pm.aiBenchmark')
  async editSet(@Param('id', ParseUUIDPipe) id: string, @Body(body(SetDto)) dto: SetDto) {
    await this.draft(id);
    return this.prisma.aiBenchmarkSet.update({ where: { id }, data: dto });
  }

  /** «Lập phiên bản mới»: a draft copy of a version, questions included. */
  @Post('ai-benchmark/sets/:id/copy')
  @Need('pm.aiBenchmark')
  async copy(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.prisma.aiBenchmarkSet.findUnique({ where: { id }, include: { questions: true } });
    if (!s) throw new NotFoundException('Không tìm thấy bộ câu hỏi.');
    if (await this.prisma.aiBenchmarkSet.count({ where: { status: { in: ['DRAFT', 'PENDING'] } } })) throw new ConflictException('Đã có phiên bản nháp hoặc chờ duyệt.');
    const version = ((await this.prisma.aiBenchmarkSet.aggregate({ _max: { version: true } }))._max.version ?? 0) + 1;
    return this.prisma.aiBenchmarkSet.create({
      data: {
        code: `BCH-V${version}`, version, name: s.name.replace(/v\d+$/, `v${version}`), projectCode: s.projectCode, minCorrect: s.minCorrect, minSourced: s.minSourced, maxExpired: s.maxExpired, minField: s.minField, createdById: req.auth.sub,
        questions: { create: s.questions.map(({ id: _i, setId: _s, ...q }) => q) },
      },
    });
  }

  @Post('ai-benchmark/sets/:id/submit')
  @Need('pm.aiBenchmark')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const s = await this.draft(id, true);
    if (!(await this.prisma.aiBenchmarkQuestion.count({ where: { setId: id, counted: true } }))) throw new BadRequestException('Bộ câu hỏi chưa có câu tính vào lần đo.');
    const r = await this.approvals.submit({ ruleCode: BENCHMARK_RULE, docRef: s.code, title: `Bộ câu hỏi chuẩn Trợ lý AI ${s.code}`, amount: 0, link: `/ai/bo-cau-hoi?set=${s.id}`, createdById: req.auth.sub });
    return this.prisma.aiBenchmarkSet.update({ where: { id }, data: { status: 'PENDING', requestId: r.id } });
  }

  @Post('ai-benchmark/sets/:id/questions')
  @Need('pm.aiBenchmark')
  async addQuestion(@Param('id', ParseUUIDPipe) id: string, @Body(body(QuestionDto)) dto: QuestionDto) {
    await this.draft(id);
    const last = await this.prisma.aiBenchmarkQuestion.aggregate({ where: { setId: id }, _max: { sortOrder: true } });
    return this.prisma.aiBenchmarkQuestion.create({ data: { setId: id, sortOrder: (last._max.sortOrder ?? 0) + 1, ...this.questionData(dto) } }).catch((e) => friendlyWriteError(e, { unique: 'Mã câu đã có trong phiên bản này.' }));
  }

  @Patch('ai-benchmark/questions/:id')
  @Need('pm.aiBenchmark')
  async editQuestion(@Param('id', ParseUUIDPipe) id: string, @Body(body(QuestionDto)) dto: QuestionDto) {
    const q = await this.prisma.aiBenchmarkQuestion.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Không tìm thấy câu hỏi.');
    await this.draft(q.setId);
    return this.prisma.aiBenchmarkQuestion.update({ where: { id }, data: this.questionData(dto) }).catch((e) => friendlyWriteError(e, { unique: 'Mã câu đã có trong phiên bản này.' }));
  }

  @Delete('ai-benchmark/questions/:id')
  @HttpCode(200)
  @Need('pm.aiBenchmark')
  async deleteQuestion(@Param('id', ParseUUIDPipe) id: string) {
    const q = await this.prisma.aiBenchmarkQuestion.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Không tìm thấy câu hỏi.');
    await this.draft(q.setId);
    await this.prisma.aiBenchmarkQuestion.delete({ where: { id } });
    return { ok: true };
  }

  private questionData(d: QuestionDto) {
    if (d.counted === false && !d.notCountedReason) throw new BadRequestException('Câu không tính vào lần đo cần lý do.');
    return {
      code: d.code, question: d.question, origin: d.origin ?? '', module: d.module ?? '', expected: d.expected, referenceOn: d.referenceOn ? new Date(d.referenceOn) : null,
      expectedSources: d.expectedSources ?? '', requiredKeywords: d.requiredKeywords ?? [], forbiddenKeywords: d.forbiddenKeywords ?? [], passRule: d.passRule ?? '',
      needsReview: d.needsReview ?? false, reviewUnit: d.reviewUnit ?? '', counted: d.counted ?? true, notCountedReason: d.notCountedReason ?? '',
    };
  }

  /** Questions change only on a draft (or a returned) version; an approved one is copied first. */
  private async draft(id: string, submitting = false) {
    const s = await this.prisma.aiBenchmarkSet.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy bộ câu hỏi.');
    if (!['DRAFT', 'REJECTED'].includes(s.status)) throw new ConflictException(submitting ? 'Phiên bản này đã gửi duyệt.' : 'Chỉ sửa được phiên bản nháp; lập phiên bản mới để sửa.');
    return s;
  }

  @Get('ai-benchmark/runs')
  @Need(...READERS)
  async regressionRuns(@Query() q: ListQuery) {
    const where: Prisma.AiRegressionRunWhereInput = { ...(q.set && { setId: q.set }), ...(q.reason && { reason: { in: q.reason.split(',') } }) };
    const page = await paged(this.prisma.aiRegressionRun.findMany({ where, include: { set: { select: { code: true, minCorrect: true, minSourced: true, maxExpired: true } } }, ...pageArgs(q, ['startedAt'], 'startedAt:desc') }), this.prisma.aiRegressionRun.count({ where }));
    return page;
  }

  @Get('ai-benchmark/runs/:id')
  @Need(...READERS)
  async regressionRun(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.aiRegressionRun.findUnique({ where: { id }, include: { set: { select: { code: true } }, results: { include: { question: { select: { code: true, question: true, expected: true, sortOrder: true } } } } } });
    if (!r) throw new NotFoundException('Không tìm thấy lần kiểm thử.');
    return { ...r, results: r.results.sort((a, b) => a.question.sortOrder - b.question.sortOrder) };
  }

  /** «Chạy kiểm thử»: answers come back in the background; the run shows «Đang chạy» until then. */
  @Post('ai-benchmark/runs')
  @Need('pm.aiBenchmark')
  async startRun(@Body(body(RunDto)) dto: RunDto, @Req() req: AuthedRequest) {
    const set = await this.prisma.aiBenchmarkSet.findUnique({ where: { id: dto.setId }, include: { questions: { where: { counted: true }, orderBy: { sortOrder: 'asc' } } } });
    if (!set) throw new NotFoundException('Không tìm thấy bộ câu hỏi.');
    if (dto.reason === 'ACCEPTANCE' && set.status !== 'APPROVED') throw new BadRequestException('Nghiệm thu chính thức chỉ chạy trên phiên bản đã duyệt.');
    if (await this.prisma.aiRegressionRun.count({ where: { status: 'RUNNING', startedAt: { gte: new Date(Date.now() - 30 * 60_000) } } })) throw new ConflictException('Đang có lần kiểm thử chưa xong.');
    const n = await this.prisma.aiRegressionRun.count();
    const run = await this.prisma.aiRegressionRun.create({ data: { code: `KT-${String(n + 1).padStart(3, '0')}`, setId: set.id, reason: dto.reason, total: set.questions.length, createdById: req.auth.sub } });
    const work = this.execute(run.id, set).catch(async () => { await this.prisma.aiRegressionRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: new Date() } }); });
    if (process.env.NODE_ENV === 'test') await work;
    return this.prisma.aiRegressionRun.findUnique({ where: { id: run.id } });
  }

  private async execute(runId: string, set: { projectCode: string | null; minCorrect: number; minSourced: number; maxExpired: number; questions: { id: string; question: string; expected: string; referenceOn: Date | null; requiredKeywords: string[]; forbiddenKeywords: string[] }[] }) {
    let correct = 0, sourced = 0, expired = 0;
    for (const q of set.questions) {
      // A quota trap is scored without spending a turn: the quota answer is fixed.
      const a = q.expected === 'TU_CHOI_HET_HAN_MUC'
        ? { status: 'REFUSED' as const, refusal: 'QUOTA' as const, answer: '', passages: [], expired: [], sources: [], id: null }
        : await this.assistant.ask({ question: q.question, projectCode: set.projectCode, referenceOn: day(q.referenceOn) ?? vnDay(new Date()), userId: null, seat: null, task: 'BENCHMARK' });
      const s = score(q, a);
      correct += +s.passed; sourced += +s.sourced; expired += s.expired;
      await this.prisma.aiRegressionResult.create({ data: { runId, questionId: q.id, passed: s.passed, sourced: s.sourced, expired: s.expired, outcome: s.outcome, detail: s.detail, callId: a.id } });
    }
    const total = set.questions.length || 1;
    const passed = (correct * 100) / total >= set.minCorrect && (sourced * 100) / total >= set.minSourced && expired <= set.maxExpired;
    await this.prisma.aiRegressionRun.update({ where: { id: runId }, data: { status: 'DONE', correct, sourced, expired, passed, finishedAt: new Date() } });
  }

  @Get('ai-benchmark/feedback')
  @Need(...READERS)
  async feedback(@Query() q: ListQuery) {
    const where: Prisma.AiFeedbackWhereInput = { ...(q.status && { status: { in: q.status.split(',') } }), ...(q.kind && { kind: { in: q.kind.split(',') } }) };
    const page = await paged(this.prisma.aiFeedback.findMany({ where, include: { call: { select: { code: true, question: true, answer: true, status: true, createdAt: true } } }, ...pageArgs(q, ['createdAt'], 'createdAt:desc') }), this.prisma.aiFeedback.count({ where }));
    return { ...page, items: page.items.map(({ userId: _u, ...f }) => f) };
  }

  @Patch('ai-benchmark/feedback/:id')
  @Need('pm.aiBenchmark')
  async feedbackStatus(@Param('id', ParseUUIDPipe) id: string, @Body(body(FeedbackStatusDto)) dto: FeedbackStatusDto) {
    return this.prisma.aiFeedback.update({ where: { id }, data: { status: dto.status } }).catch((e) => friendlyWriteError(e));
  }

  /** SCR-CM-14: AI readings waiting for a person, across every kind of paper the intake reads. */
  @Get('ai-queue')
  @Need('pm.intake', 'pm.intake.view')
  async queue(@Query() q: ListQuery) {
    const [days, soon] = await Promise.all([param(this.prisma, 'TS-AI-HAN-XEM-XET-NGAY', 3), param(this.prisma, 'TS-AI-SAP-HET-HAN-NGAY', 1)]);
    const statuses = listParam(q.status, ['PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED'] as const);
    const cutoff = new Date(Date.now() - days * 86_400_000);
    const intake = (s: string): Prisma.IntakeItemWhereInput => s === 'PENDING' ? { status: { in: ['WAITING', 'UNCLASSIFIED'] }, createdAt: { gte: cutoff } }
      : s === 'EXPIRED' ? { status: { in: ['WAITING', 'UNCLASSIFIED'] }, createdAt: { lt: cutoff } }
        : s === 'ACCEPTED' ? { status: 'FILED' } : { status: { in: ['DUPLICATE', 'FAILED'] } };
    const where: Prisma.IntakeItemWhereInput = {
      AND: [
        { OR: (statuses ?? ['PENDING', 'EXPIRED']).map(intake) },
        q.project ? { projectCode: { in: q.project.split(',') } } : {},
        q.docType ? { docType: { in: q.docType.split(',') } } : {},
        q.soon === 'true' ? { status: { in: ['WAITING', 'UNCLASSIFIED'] }, createdAt: { gte: cutoff, lt: new Date(cutoff.getTime() + soon * 86_400_000) } } : {},
      ],
    };
    const page = await paged(this.prisma.intakeItem.findMany({ where, select: { id: true, projectCode: true, documentId: true, status: true, docType: true, confidence: true, result: true, models: true, createdAt: true, hint: true }, ...pageArgs(q, ['createdAt', 'confidence?'], 'createdAt:asc') }), this.prisma.intakeItem.count({ where }));
    const files = await this.prisma.storedFile.findMany({ where: { documentId: { in: page.items.map((i) => i.documentId) }, latest: true }, select: { documentId: true, name: true, uploadedById: true } });
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: files.map((f) => f.uploadedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const byDoc = new Map(files.map((f) => [f.documentId, f]));
    const state = (i: { status: string; createdAt: Date }) => (i.status === 'FILED' ? 'ACCEPTED' : ['DUPLICATE', 'FAILED'].includes(i.status) ? 'REJECTED' : i.createdAt < cutoff ? 'EXPIRED' : 'PENDING');
    return {
      ...page,
      items: page.items.map(({ result, documentId, ...i }) => {
        const r = result as { title?: string; fields?: { confidence: number }[] };
        const f = byDoc.get(documentId);
        return { ...i, code: `DX-${i.id.slice(0, 8).toUpperCase()}`, title: r.title || f?.name || i.hint, task: i.models.length > 1 ? 'Đọc tài liệu (đọc lại kỹ)' : 'Đọc tài liệu', state: state(i),
          minConfidence: Math.min(i.confidence ?? 1, ...(r.fields ?? []).map((x) => x.confidence)), requester: f?.uploadedById ? users.get(f.uploadedById) ?? null : null, dueOn: vnDay(new Date(i.createdAt.getTime() + days * 86_400_000)) };
      }),
      days, soon,
    };
  }

  /** SCR-CM-14 «Chất lượng AI» for one month. */
  @Get('ai-queue/quality')
  @Need('pm.intake', 'pm.intake.view')
  async quality(@Query('month') month?: string) {
    const m = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : vnDay(new Date()).slice(0, 7);
    const from = startOfDay(`${m}-01`);
    const [y, mo] = m.split('-').map(Number);
    const to = startOfDay(`${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}-01`);
    const range = { gte: from, lt: to };
    const [proposals, filed, corrected, asks, noBasis, runs, byTask, lastRun] = await Promise.all([
      this.prisma.intakeItem.count({ where: { createdAt: range } }),
      this.prisma.intakeItem.count({ where: { createdAt: range, status: 'FILED' } }),
      this.prisma.intakeItem.count({ where: { createdAt: range, status: 'FILED', NOT: { corrections: { equals: {} } } } }),
      this.prisma.aiCall.count({ where: { createdAt: range, task: 'ASK' } }),
      this.prisma.aiCall.count({ where: { createdAt: range, task: 'ASK', refusal: 'NO_BASIS' } }),
      this.prisma.aiCall.count({ where: { createdAt: range } }),
      this.prisma.aiCall.groupBy({ by: ['task', 'status'], where: { createdAt: range }, _count: true }),
      this.prisma.aiRegressionRun.findFirst({ where: { status: 'DONE' }, orderBy: { startedAt: 'desc' }, include: { set: { select: { code: true } } } }),
    ]);
    const pct = (a: number, b: number) => (b ? Math.round((a * 1000) / b) / 10 : null);
    const tasks = new Map<string, { task: string; runs: number; errors: number }>();
    for (const r of byTask) {
      const t = tasks.get(r.task) ?? { task: r.task, runs: 0, errors: 0 };
      t.runs += r._count;
      if (r.status === 'ERROR') t.errors += r._count;
      tasks.set(r.task, t);
    }
    return {
      month: m, proposals, acceptRate: pct(filed, proposals), correctedRate: pct(corrected, filed), asks, noBasisRate: pct(noBasis, asks), runs,
      tasks: [...tasks.values()].sort((a, b) => b.runs - a.runs),
      benchmark: lastRun && { code: lastRun.code, set: lastRun.set.code, correct: lastRun.correct, total: lastRun.total, sourced: lastRun.sourced, expired: lastRun.expired, passed: lastRun.passed, at: lastRun.startedAt },
    };
  }
}
