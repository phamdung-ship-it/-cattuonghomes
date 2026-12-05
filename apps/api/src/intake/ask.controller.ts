import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { AssistantService, QUICK } from '../assistant/assistant.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';

export { projectFacts, type Fact } from '../assistant/facts';

class AskDto {
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @Transform(lines) @IsString() @Length(3, 1000, { message: 'Câu hỏi từ 3 đến 1 000 ký tự.' }) question!: string;
  @IsOptional() @IsDateString({}, { message: 'Ngày tham chiếu không hợp lệ.' }) referenceOn?: string;
}

export const FEEDBACK_KINDS = ['WRONG_CONTENT', 'WRONG_SOURCE', 'EXPIRED_SOURCE', 'MISSING_SOURCE', 'LEAK', 'OTHER'] as const;
class FeedbackDto {
  @IsIn(FEEDBACK_KINDS) kind!: string;
  @Transform(trim) @IsString() @Length(10, 1000, { message: 'Mô tả ít nhất 10 ký tự.' }) description!: string;
}

/** SCR-AI-01 Trợ lý AI: ask with a reference date, my history, and «Báo sai». */
@Controller('ask')
@UseGuards(AccessTokenGuard)
export class AskController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AssistantService) private readonly assistant: AssistantService) {}

  @Get('quick')
  async quick(@Req() req: AuthedRequest) {
    return { questions: QUICK, ...(await this.assistant.usedToday(req.auth.sub)) };
  }

  @Post()
  async ask(@Body(body(AskDto)) dto: AskDto, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const referenceOn = dto.referenceOn?.slice(0, 10) ?? today;
    if (referenceOn < '2000-01-01' || referenceOn > today) throw new BadRequestException('Ngày tham chiếu từ 01/01/2000 đến hôm nay.');
    return this.assistant.ask({ question: dto.question, projectCode: dto.projectCode || null, referenceOn, userId: req.auth.sub, seat: req.auth.positions[0] ?? null });
  }

  @Get('history')
  async history(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const where: Prisma.AiCallWhereInput = {
      userId: req.auth.sub, task: 'ASK', ...searchWhere(q.q),
      ...(listParam(q.status, ['OK', 'REFUSED', 'FALLBACK', 'ERROR']) && { status: { in: listParam(q.status, ['OK', 'REFUSED', 'FALLBACK', 'ERROR']) } }),
      ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: new Date(`${q.from}T00:00:00+07:00`) }), ...(q.to && { lt: new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 86_400_000) }) } }),
    };
    const page = await paged(this.prisma.aiCall.findMany({ where, select: { id: true, code: true, createdAt: true, question: true, answer: true, status: true, refusal: true, projectCode: true, referenceOn: true, sources: true }, ...pageArgs(q, ['createdAt'], 'createdAt:desc') }), this.prisma.aiCall.count({ where }));
    return { ...page, items: page.items.map((c) => ({ ...c, sourceCount: (c.sources as unknown[]).length })) };
  }

  @Post(':id/feedback')
  async feedback(@Param('id', ParseUUIDPipe) id: string, @Body(body(FeedbackDto)) dto: FeedbackDto, @Req() req: AuthedRequest) {
    const call = await this.prisma.aiCall.findFirst({ where: { id, userId: req.auth.sub } });
    if (!call) throw new NotFoundException('Không tìm thấy lượt hỏi.');
    return this.prisma.aiFeedback.create({ data: { callId: id, kind: dto.kind, description: dto.description, userId: req.auth.sub } });
  }
}
