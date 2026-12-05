import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { docxText } from '../common/docx';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { fetchBytes } from './collect/fetch';
import { DETECTED, FEED } from './collect/gazette';
import { LegalCollector } from './collect/collector';
import { today } from './common';
import { ISSUERS, LAW_TYPES } from './laws';
import { saveArticles } from './laws.controller';

export const REVIEW_TABS: Record<string, string> = { PENDING: 'Chờ kiểm duyệt', ACCEPTED: 'Đã xác minh', REJECTED: 'Đã loại', DUPLICATE: 'Trùng' };

class AcceptDto {
  @Transform(trim) @IsString() @Length(2, 80) number!: string;
  @Transform(trim) @IsString() @Length(3, 1000) title!: string;
  @IsIn(Object.keys(LAW_TYPES)) docType!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) sourceUrl?: string;
  // free text: the screen suggests Công báo, vbpl.vn and the sealed original, any other source may be named.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) checkedSource?: string;
  @IsOptional() @IsDateString({ strict: true }) checkedOn?: string | null;
}

class RejectDto {
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
  @IsBoolean() duplicate!: boolean;
}

const date = (v: string | null | undefined) => (v ? new Date(v) : null);

/**
 * SCR-P01-01 «Văn bản mới phát hiện»: the queue of texts the Công báo feed brought in. Pháp chế checks number, title and
 * dates against the original, then accepts (a library text in draft, still to be verified by a second person) or rejects it
 * as unrelated or a duplicate, with the reason. A text Pháp chế typed in by hand is accepted from the start.
 */
@Controller('legal/new-laws')
@UseGuards(AccessTokenGuard)
export class LegalNewLawsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LegalCollector) private readonly collector: LegalCollector,
  ) {}

  @Get()
  @Need('legal.view')
  async list(@Req() req: AuthedRequest, @Query('review') review?: string) {
    const tab = review && REVIEW_TABS[review] ? review : 'PENDING';
    const [rows, counts, last] = await Promise.all([
      this.prisma.lawChange.findMany({ where: { review: tab }, orderBy: [{ fetchedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 1000 }),
      this.prisma.lawChange.groupBy({ by: ['review'], _count: true }),
      this.prisma.lawScan.findFirst({ where: { kind: 'GAZETTE', finishedAt: { not: null } }, orderBy: { startedAt: 'desc' } }),
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.reviewedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const affected = new Map((await this.prisma.lawDocument.findMany({ where: { number: { in: rows.map((r) => r.affects).filter(Boolean) } }, select: { id: true, number: true } })).map((d) => [d.number, d.id]));
    return {
      tab, tabs: REVIEW_TABS, canEdit: can(req.auth, 'legal.records'), types: LAW_TYPES, issuers: ISSUERS, detected: DETECTED,
      counts: Object.fromEntries(Object.keys(REVIEW_TABS).map((k) => [k, counts.find((c) => c.review === k)?._count ?? 0])),
      lastScan: last ? { at: last.finishedAt, result: last.result } : null, running: this.collector.running.gazette, feed: FEED,
      items: rows.map((r) => ({
        id: r.id, number: r.number, title: r.title, summary: r.summary, issuer: r.issuer, issuedOn: day(r.issuedOn), effectiveOn: day(r.effectiveOn), docType: r.docType,
        detected: r.detected, detectedLabel: DETECTED[r.detected] ?? r.detected, affects: r.affects, affectsId: affected.get(r.affects) ?? null,
        fetchedAt: r.fetchedAt, source: r.source, sourceLabel: r.source === 'GAZETTE' ? 'Công báo' : 'Pháp chế nhập', detailUrl: r.detailUrl, pdfUrl: r.pdfUrl, docxUrl: r.docxUrl,
        official: r.source === 'GAZETTE', review: r.review, reviewNote: r.reviewNote, reviewedBy: r.reviewedById ? people.get(r.reviewedById) ?? '' : '', reviewedAt: r.reviewedAt, lawId: r.lawId,
      })),
    };
  }

  /** «Thu thập ngay»: runs the Công báo collection now; the screen then shows what this run brought. */
  @Post('collect')
  @HttpCode(200)
  @Need('legal.records')
  collect(@Req() req: AuthedRequest) {
    return this.collector.collectGazette('MANUAL', req.auth.sub);
  }

  /** «Tiếp nhận»: a library text from the checked facts, with the Word original split into articles when Công báo has one. */
  @Post(':id/accept')
  @HttpCode(200)
  @Need('legal.records')
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body(body(AcceptDto)) dto: AcceptDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.lawChange.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy văn bản.');
    if (c.review !== 'PENDING') throw new ConflictException('Văn bản này đã được kiểm duyệt.');
    if (c.source !== 'GAZETTE' && (!dto.checkedSource || !dto.checkedOn)) throw new ConflictException('Ghi nguồn chính thức đã đối chiếu và ngày đối chiếu.');
    if (dto.validFrom && dto.issuedOn && dto.validFrom < dto.issuedOn) throw new ConflictException('Ngày hiệu lực không được trước ngày ban hành.');
    const old = await this.prisma.lawDocument.findUnique({ where: { number: dto.number }, select: { id: true } });
    if (old) throw new ConflictException('Số hiệu này đã có trong kho tra cứu. Đánh dấu «Trùng» thay vì tiếp nhận.');
    const doc = await this.prisma.lawDocument
      .create({
        data: {
          number: dto.number, title: dto.title.slice(0, 500), docType: dto.docType, issuer: dto.issuer ?? '', issuedOn: date(dto.issuedOn), validFrom: date(dto.validFrom),
          sourceUrl: dto.sourceUrl ?? c.detailUrl, note: c.summary.slice(0, 2000), reliability: c.source === 'GAZETTE' ? 'ORIGINAL' : 'CHECKED',
          checkedSource: dto.checkedSource ?? (c.source === 'GAZETTE' ? 'Công báo (congbao.chinhphu.vn)' : ''), checkedOn: dto.checkedOn ? new Date(dto.checkedOn) : c.source === 'GAZETTE' ? new Date(today()) : null,
          createdById: req.auth.sub,
        },
      })
      .catch((e) => friendlyWriteError(e, { unique: 'Số hiệu này đã có trong kho tra cứu.' }));
    await this.prisma.lawChange.update({ where: { id }, data: { review: 'ACCEPTED', reviewedById: req.auth.sub, reviewedAt: new Date(), lawId: doc.id, number: dto.number, title: dto.title, issuer: dto.issuer ?? c.issuer, issuedOn: date(dto.issuedOn), effectiveOn: date(dto.validFrom) } });
    let articles = 0;
    if (c.docxUrl) {
      try {
        articles = await saveArticles(this.prisma, doc.id, docxText(await fetchBytes(c.docxUrl)));
      } catch {
        // The original stays a link; Pháp chế can fetch it again from the text's page.
      }
    }
    return { id: doc.id, articles, pdf: !!c.pdfUrl };
  }

  /** «Loại» or «Trùng», with the reason, so the same text is never looked at twice. */
  @Post(':id/reject')
  @HttpCode(200)
  @Need('legal.records')
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body(body(RejectDto)) dto: RejectDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.lawChange.findUnique({ where: { id }, select: { review: true } });
    if (!c) throw new NotFoundException('Không tìm thấy văn bản.');
    if (c.review !== 'PENDING') throw new ConflictException('Văn bản này đã được kiểm duyệt.');
    await this.prisma.lawChange.update({ where: { id }, data: { review: dto.duplicate ? 'DUPLICATE' : 'REJECTED', reviewNote: dto.reason, reviewedById: req.auth.sub, reviewedAt: new Date() } });
    return { ok: true };
  }
}
