import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays, weekOf } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { draftExecReport, EXEC_READER, EXEC_WRITERS, execFacts, execFigures, type ExecFigures } from './exec-report';
import { execLink } from './meetings.controller';

const READ = 'ops.meetings' as const;

class TextDto {
  @Transform(lines) @IsString() @Length(0, 5000) decisions!: string;
  @Transform(lines) @IsString() @Length(0, 5000) risks!: string;
}

const vn = (d: string) => d.split('-').reverse().join('/');

/** BC-W-01: the Monday one-page executive report; ADM-03 drafts it with AI, «Gửi Giám đốc» freezes it for BOD-01. */
@Controller('ops/exec-reports')
export class ExecReportsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get()
  @Need(READ, 'ops.meetings.view')
  async list() {
    const rows = await this.prisma.execReport.findMany({ orderBy: { weekOf: 'desc' }, take: 26, select: { weekOf: true, sentAt: true } });
    return rows.map((r) => ({ week: day(r.weekOf)!, sentAt: r.sentAt }));
  }

  /** A week not yet drafted reads live figures; the draft row appears on the first write or on Monday's run. */
  @Get(':week')
  @Need(READ, 'ops.meetings.view')
  async get(@Param('week') w: string, @Req() req: AuthedRequest) {
    const week = this.week(w);
    const r = await this.prisma.execReport.findUnique({ where: { weekOf: new Date(week) } });
    const by = r?.sentById ? (await this.prisma.user.findUnique({ where: { id: r.sentById }, select: { fullName: true } }))?.fullName ?? '' : null;
    const figures = !r || (!r.sentAt && week === weekOf(vnDay(new Date()))) ? await execFigures(this.prisma, week) : (r.figures as unknown as ExecFigures);
    return {
      week, figures, decisions: r?.decisions ?? '', risks: r?.risks ?? '', sentAt: r?.sentAt ?? null, sentBy: by,
      canWrite: this.writer(req) && !r?.sentAt, aiReady: this.reader.configured(),
      prev: addDays(week, -7), next: week < weekOf(vnDay(new Date())) ? addDays(week, 7) : null,
    };
  }

  @Patch(':week')
  @Need(READ)
  async save(@Param('week') w: string, @Body(body(TextDto)) dto: TextDto, @Req() req: AuthedRequest) {
    const r = await this.open(this.week(w), req);
    return this.prisma.execReport.update({ where: { id: r.id }, data: { decisions: dto.decisions, risks: dto.risks } });
  }

  /** AI-06: parts 3 and 4 drafted from the report's own figures; the text only fills the form until ADM-03 saves it. */
  @Post(':week/ai')
  @HttpCode(200)
  @Need(READ)
  async ai(@Param('week') w: string, @Req() req: AuthedRequest) {
    const week = this.week(w);
    await this.open(week, req);
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI soạn báo cáo.');
    const a = await this.reader.brief({
      job: 'Draft parts 3 and 4 of the one-page weekly executive report (BC-W-01) that HOME-ADM-03 edits and HOME-BOD-01 reads at the Monday meeting.',
      facts: execFacts(await execFigures(this.prisma, week)),
      sections: [
        { key: 'decisions', ask: 'part 3: at most three matters the Giám đốc Khối must decide this week, the most urgent first; each with what is to be decided, the proposed option and who brings it (a seat or department from the facts).' },
        { key: 'risks', ask: 'part 4: risks that are new or changed level, and last week\'s incidents with how they are being handled.' },
      ],
    });
    return { decisions: a.decisions ?? '', risks: a.risks ?? '' };
  }

  /** Figures taken again at sending, so BOD-01 reads the data as it stood that morning. */
  @Post(':week/send')
  @HttpCode(200)
  @Need(READ)
  async send(@Param('week') w: string, @Req() req: AuthedRequest) {
    const week = this.week(w);
    const r = await this.open(week, req);
    if (!r.decisions.trim()) throw new BadRequestException('Soạn mục «Việc cần Giám đốc Khối quyết» trước khi gửi.');
    const figures = (await execFigures(this.prisma, week)) as unknown as Prisma.InputJsonValue;
    await this.prisma.execReport.update({ where: { id: r.id }, data: { figures, sentAt: new Date(), sentById: req.auth.sub } });
    await this.notifications.notify(await this.notifications.holdersOf(EXEC_READER), { title: `Báo cáo điều hành tuần ${vn(week)}`, body: 'Đọc trước họp điều hành tuần.', link: execLink(week) });
    return { ok: true };
  }

  private writer(req: AuthedRequest) {
    return (req.auth.positions ?? []).some((p) => EXEC_WRITERS.includes(p));
  }

  private async open(week: string, req: AuthedRequest) {
    if (!this.writer(req)) throw new ForbiddenException('Hành chính – Tổng hợp soạn và gửi báo cáo điều hành tuần.');
    if (week > weekOf(vnDay(new Date()))) throw new ConflictException('Tuần này chưa đến.');
    const r = await draftExecReport(this.prisma, week);
    if (r.sentAt) throw new ConflictException('Báo cáo đã gửi Giám đốc Khối.');
    return r;
  }

  private week(w: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(w) || Number.isNaN(Date.parse(w))) throw new NotFoundException('Không tìm thấy báo cáo tuần.');
    return weekOf(w);
  }
}
