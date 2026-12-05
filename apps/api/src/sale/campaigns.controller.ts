import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { Prisma, SaleCampaign } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { big, nextCode } from './common';

export const MARKETING_RULE = 'MARKETING';
/** Điều 14: each programme reports its results within 15 days of its end. */
export const REPORT_DAYS = 15;
export const CHANNELS = ['FACEBOOK', 'GOOGLE', 'ZALO', 'TIKTOK', 'WEBSITE', 'EVENT', 'PRESS', 'OTHER'] as const;
const STATUSES = ['DRAFT', 'IN_APPROVAL', 'APPROVED'] as const;

class CampaignDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsIn(CHANNELS) channel!: (typeof CHANNELS)[number];
  @IsInt() @Min(0) @Max(1_000_000_000_000) budget!: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) spent?: number;
  @IsDateString({ strict: true }) fromOn!: string;
  @IsDateString({ strict: true }) toOn!: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) goalLeads?: number;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) result?: string;
}

class ContentDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @IsUUID() campaignId?: string | null;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
  @Transform(lines) @IsString() @Length(1, 20_000) body!: string;
}

class AiContentDto {
  @IsOptional() @IsUUID() campaignId?: string | null;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
  @Transform(lines) @IsString() @Length(5, 3000) brief!: string;
}

const CHANNEL_LABEL: Record<string, string> = { FACEBOOK: 'Facebook', GOOGLE: 'Google', ZALO: 'Zalo', TIKTOK: 'TikTok', WEBSITE: 'Website', EVENT: 'Sự kiện', PRESS: 'Báo chí', OTHER: 'Khác' };

/**
 * SL-07 / QT-KD-01 steps 1–2 and 5: campaign plan and budget through the «Chi marketing» line of the matrix, results
 * measured from the leads that carry the campaign, and a content library Pháp chế clears before anything is published.
 */
@Controller('sale')
export class SaleCampaignsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {
    approvals.onApproved(MARKETING_RULE, async (r) => {
      const c = await this.prisma.saleCampaign.findFirst({ where: { approvalRequestId: r.id, status: 'IN_APPROVAL' } });
      if (!c) return;
      await this.prisma.saleCampaign.update({ where: { id: c.id }, data: { status: 'APPROVED' } });
      await this.notifications.notify([c.createdById], { title: `Ngân sách chiến dịch ${c.code} đã duyệt`, body: c.name, link: '/marketing' });
    });
  }

  @Get('campaigns')
  @Need('sale.view')
  async list(@Query() q: ListQuery) {
    await this.release();
    const status = listParam(q.status, STATUSES);
    const channel = listParam(q.channel, CHANNELS);
    const text = q.q?.trim();
    const where: Prisma.SaleCampaignWhereInput = {
      ...(text && { OR: [{ name: { contains: text, mode: 'insensitive' } }, { code: { contains: text, mode: 'insensitive' } }] }),
      ...(status && { status: { in: status } }),
      ...(channel && { channel: { in: channel } }),
      ...(q.project && { projectCode: { in: q.project.split(',') } }),
    };
    const page = await paged(this.prisma.saleCampaign.findMany({ where, ...pageArgs(q, ['code', 'name', 'fromOn', 'toOn', 'budget'], 'fromOn:desc', 'code') }), this.prisma.saleCampaign.count({ where }));
    const results = await this.results(page.items.map((c) => c.id));
    return { ...page, items: page.items.map((c) => this.view(c, results.get(c.id))) };
  }

  @Post('campaigns')
  @Need('sale.marketing')
  async create(@Body(body(CampaignDto)) dto: CampaignDto, @Req() req: AuthedRequest) {
    this.check(dto);
    return this.prisma.saleCampaign.create({ data: { ...this.data(dto), code: await nextCode(this.prisma.saleCampaign, 'MKT'), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e));
  }

  /** The plan is fixed once sent for approval; spending and the result report stay open. */
  @Patch('campaigns/:id')
  @Need('sale.marketing')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(CampaignDto)) dto: CampaignDto) {
    const c = await this.find(id);
    this.check(dto);
    const data = c.status === 'DRAFT' ? this.data(dto) : { spent: dto.spent ?? 0, result: dto.result ?? '' };
    if (c.status !== 'DRAFT' && (dto.budget !== Number(c.budget) || dto.fromOn !== day(c.fromOn) || dto.toOn !== day(c.toOn))) throw new ConflictException('Chiến dịch đã trình duyệt, không đổi ngân sách và thời gian được.');
    return this.prisma.saleCampaign.update({ where: { id }, data });
  }

  @Delete('campaigns/:id')
  @Need('sale.marketing')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được chiến dịch chưa trình duyệt.');
    if (await this.prisma.saleLead.count({ where: { campaignId: id } })) throw new ConflictException('Chiến dịch đã có khách tiềm năng nên không xoá được.');
    await this.prisma.saleCampaign.delete({ where: { id } });
    return { ok: true };
  }

  @Post('campaigns/:id/submit')
  @HttpCode(200)
  @Need('sale.marketing')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Chiến dịch đã trình duyệt.');
    if (!big(c.budget)) throw new BadRequestException('Ghi ngân sách trước khi trình duyệt.');
    const request = await this.approvals.submit({
      ruleCode: MARKETING_RULE, docRef: `CAMPAIGN/${c.code}`, title: `${c.code} · ${c.name}`.slice(0, 300), link: '/marketing',
      amount: Number(c.budget), projectCode: c.projectCode, createdById: req.auth.sub, payload: { campaignId: c.id },
    });
    return this.prisma.saleCampaign.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalRequestId: request.id } });
  }

  @Post('campaigns/:id/withdraw')
  @HttpCode(200)
  @Need('sale.marketing')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'IN_APPROVAL' || !c.approvalRequestId) throw new ConflictException('Chiến dịch không ở bước chờ duyệt.');
    await this.approvals.cancel(c.approvalRequestId, req.auth.sub);
    return this.prisma.saleCampaign.update({ where: { id }, data: { status: 'DRAFT', approvalRequestId: null } });
  }

  @Get('contents')
  @Need('sale.view', 'sale.launch')
  async contents(@Query() q: ListQuery) {
    const text = q.q?.trim();
    const status = listParam(q.status, ['DRAFT', 'CHECKED'] as const);
    const where: Prisma.SaleContentWhereInput = {
      ...(text && { title: { contains: text, mode: 'insensitive' } }),
      ...(status && { status: { in: status } }),
      ...(q.campaign && { campaignId: { in: q.campaign.split(',') } }),
    };
    return paged(
      this.prisma.saleContent.findMany({ where, include: { campaign: { select: { code: true, name: true } } }, ...pageArgs(q, ['title', 'createdAt', 'status'], 'createdAt:desc') }),
      this.prisma.saleContent.count({ where }),
    );
  }

  @Post('contents')
  @Need('sale.marketing')
  createContent(@Body(body(ContentDto)) dto: ContentDto, @Req() req: AuthedRequest) {
    return this.prisma.saleContent.create({ data: { title: dto.title, campaignId: dto.campaignId ?? null, channel: dto.channel ?? '', body: dto.body, createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e));
  }

  /** Any change sends the text back to Pháp chế. */
  @Patch('contents/:id')
  @Need('sale.marketing')
  updateContent(@Param('id', ParseUUIDPipe) id: string, @Body(body(ContentDto)) dto: ContentDto) {
    return this.prisma.saleContent.update({ where: { id }, data: { title: dto.title, campaignId: dto.campaignId ?? null, channel: dto.channel ?? '', body: dto.body, status: 'DRAFT', checkedById: null, checkedAt: null } }).catch((e) => friendlyWriteError(e));
  }

  @Delete('contents/:id')
  @Need('sale.marketing')
  async removeContent(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.saleContent.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** QT-KD-01 step 2: Pháp chế clears the sales text before it goes out. */
  @Post('contents/:id/check')
  @HttpCode(200)
  @Need('sale.launch')
  clearContent(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.prisma.saleContent.update({ where: { id }, data: { status: 'CHECKED', checkedById: req.auth.sub, checkedAt: new Date() } }).catch((e) => friendlyWriteError(e));
  }

  /** SL-07 «AI tạo nội dung nháp»: fills the form only; nothing is saved here. */
  @Post('contents/ai-draft')
  @HttpCode(200)
  @Need('sale.marketing')
  async aiDraft(@Body(body(AiContentDto)) dto: AiContentDto) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI soạn nội dung.');
    const c = dto.campaignId ? await this.prisma.saleCampaign.findUnique({ where: { id: dto.campaignId } }) : null;
    const project = c?.projectCode ? await this.prisma.project.findUnique({ where: { code: c.projectCode }, select: { name: true, displayName: true, location: true } }) : null;
    const facts = [
      project && `Dự án: ${project.displayName ?? project.name}${project.location ? `, ${project.location}` : ''}`,
      c && `Chiến dịch: ${c.name}`,
      dto.channel && `Kênh: ${CHANNEL_LABEL[dto.channel]}`,
      `Yêu cầu: ${dto.brief}`,
    ].filter(Boolean).join('\n');
    const a = await this.reader.brief({
      job: 'Draft one sales post for a Vietnamese housing developer that the marketing officer edits and Pháp chế checks. Promise nothing the facts do not state: no prices, discounts, legal status or hand-over dates unless given.',
      facts,
      sections: [{ key: 'title', ask: 'a headline under 15 words, no leading «- ».' }, { key: 'body', ask: 'the post body for the channel, 80–200 words, plain paragraphs.' }],
    });
    return { title: (a.title ?? '').replace(/^- /, ''), body: a.body ?? '' };
  }

  /** Leads carrying each campaign: all of them, the qualified ones and those that reached a deposit. */
  private async results(ids: string[]) {
    const rows = await this.prisma.saleLead.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: true });
    const out = new Map<string, { leads: number; qualified: number; converted: number }>();
    for (const r of rows) {
      const x = out.get(r.campaignId!) ?? { leads: 0, qualified: 0, converted: 0 };
      x.leads += r._count;
      if (r.status === 'QUALIFIED' || r.status === 'CONVERTED') x.qualified += r._count;
      if (r.status === 'CONVERTED') x.converted += r._count;
      out.set(r.campaignId!, x);
    }
    return out;
  }

  private view(c: SaleCampaign, r = { leads: 0, qualified: 0, converted: 0 }) {
    const reportDue = addDays(day(c.toOn)!, REPORT_DAYS);
    const spent = Number(c.spent);
    return {
      ...c, budget: Number(c.budget), spent, fromOn: day(c.fromOn), toOn: day(c.toOn), ...r,
      costPerLead: r.leads ? Math.round(spent / r.leads) : null, reportDue,
      reportLate: c.status === 'APPROVED' && !c.result.trim() && vnDay(new Date()) > reportDue,
    };
  }

  private check(dto: CampaignDto) {
    if (dto.toOn < dto.fromOn) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu.');
  }

  private data(dto: CampaignDto) {
    return {
      name: dto.name, projectCode: dto.projectCode ?? null, channel: dto.channel, budget: dto.budget, spent: dto.spent ?? 0,
      fromOn: new Date(dto.fromOn), toOn: new Date(dto.toOn), goalLeads: dto.goalLeads ?? 0, result: dto.result ?? '',
    };
  }

  private async release() {
    const held = await this.prisma.saleCampaign.findMany({ where: { status: 'IN_APPROVAL' }, select: { approvalRequestId: true } });
    for (const [requestId] of await lapsed(this.prisma, held.map((h) => h.approvalRequestId))) {
      await this.prisma.saleCampaign.updateMany({ where: { approvalRequestId: requestId, status: 'IN_APPROVAL' }, data: { status: 'DRAFT', approvalRequestId: null } });
    }
  }

  private async find(id: string) {
    const c = await this.prisma.saleCampaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy chiến dịch.');
    return c;
  }
}
