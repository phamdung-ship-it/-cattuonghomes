import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { DRAFT_SLOTS, GAZETTE_SLOTS, LegalCollector } from './collect/collector';
import { FEED } from './collect/gazette';
import { PORTALS } from './collect/portals';
import { daysLeft, DRAFT_KINDS, DRAFT_SOURCES, DRAFT_STATUS, draftStatus, IMPORTANCE, matchFields } from './bulletin';

class DraftDto {
  @Transform(trim) @IsString() @Length(5, 500) title!: string;
  @IsIn(Object.keys(DRAFT_KINDS)) kind!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) agency?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) fields?: string[];
  @IsOptional() @Transform(trim) @IsString() @Length(0, 80) session?: string;
  @IsOptional() @IsDateString({ strict: true }) postedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) commentDue?: string | null;
  @IsOptional() @IsIn(Object.keys(DRAFT_STATUS)) status?: string;
  @IsIn(Object.keys(DRAFT_SOURCES)) source!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) sourceUrl?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 8000) summary?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsUUID() lawId?: string | null;
}

class BulletinFlagDto {
  @IsBoolean() on!: boolean;
}

class FieldDto {
  @IsBoolean() watched!: boolean;
  @IsIn(Object.keys(IMPORTANCE)) importance!: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) departments!: string[];
  @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) keywords!: string[];
}

const DOC_KINDS: Record<string, string> = { DRAFT: 'Dự thảo', COMMENTS: 'Tổng hợp ý kiến', DOSSIER: 'Hồ sơ' };

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/**
 * Legal spec v3 §1 «Dự thảo văn bản» and «Cấu hình theo dõi»: Pháp chế (`legal.records`) enters the drafts open for comment that
 * touch the Khối, marks those worth a line in the newsletter and links each to the law it became; the field list says what is
 * watched, how much it matters and who must hear of it. Fields are guessed from the keywords when none is picked.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalLawDraftsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LegalCollector) private readonly collector: LegalCollector,
  ) {}

  /** «Quét ngay»: reads the comment portals now (the schedule does it at 07:15 every day). */
  @Post('drafts/scan')
  @HttpCode(200)
  @Need('legal.records')
  scan(@Req() req: AuthedRequest) {
    return this.collector.scanDrafts('MANUAL', req.auth.sub);
  }

  /** The sources watched and how each fared on its last run, for «Cấu hình theo dõi» and «Dự thảo văn bản». */
  @Get('scan-status')
  @Need('legal.view')
  async scanStatus() {
    const [gazette, drafts] = await Promise.all(['GAZETTE', 'DRAFTS'].map((kind) => this.prisma.lawScan.findMany({ where: { kind, finishedAt: { not: null } }, orderBy: { startedAt: 'desc' }, take: 10 })));
    return {
      running: this.collector.running,
      schedule: { gazette: GAZETTE_SLOTS, drafts: DRAFT_SLOTS },
      sources: [{ code: 'GAZETTE', name: 'Công báo Chính phủ (congbao.chinhphu.vn)', url: FEED, kind: 'Văn bản mới ban hành' }, ...PORTALS.map((p) => ({ code: p.code, name: p.name, url: p.url, kind: 'Dự thảo lấy ý kiến' }))],
      runs: [...gazette, ...drafts].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime()).slice(0, 15).map((r) => ({ id: r.id, kind: r.kind, trigger: r.trigger, startedAt: r.startedAt, finishedAt: r.finishedAt, result: r.result })),
    };
  }

  @Get('drafts')
  @Need('legal.view')
  async list(@Req() req: AuthedRequest) {
    const [rows, fields] = await Promise.all([
      this.prisma.lawDraft.findMany({ include: { law: { select: { id: true, number: true } } }, orderBy: [{ commentDue: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 1000 }),
      this.fields(),
    ]);
    const t = today();
    const name = new Map(fields.map((f) => [f.code, f.name]));
    const watched = new Set(fields.filter((f) => f.watched).map((f) => f.code));
    return {
      canEdit: can(req.auth, 'legal.records'), kinds: DRAFT_KINDS, statuses: DRAFT_STATUS, sources: DRAFT_SOURCES,
      fields: fields.map((f) => ({ code: f.code, name: f.name, watched: f.watched })),
      items: rows.map((d) => {
        const due = day(d.commentDue);
        const status = draftStatus(d.status, due, t);
        return {
          id: d.id, title: d.title, kind: d.kind, kindLabel: DRAFT_KINDS[d.kind] ?? d.kind, agency: d.agency, fields: d.fields, fieldLabel: d.fields.map((c) => name.get(c) ?? c).join(', '),
          watched: !d.fields.length || d.fields.some((c) => watched.has(c)), session: d.session, postedOn: day(d.postedOn), commentDue: due, daysLeft: status === 'OPEN' ? daysLeft(due, t) : null,
          status, statusLabel: DRAFT_STATUS[status] ?? status, source: d.source, sourceLabel: DRAFT_SOURCES[d.source] ?? d.source, sourceUrl: d.sourceUrl,
          summary: d.summary, note: d.note, law: d.law, inBulletin: d.inBulletin, storedStatus: d.status,
          docKind: d.docKind, docKindLabel: DOC_KINDS[d.docKind] ?? d.docKind, files: d.files, auto: !!d.externalId, createdAt: d.createdAt,
        };
      }),
    };
  }

  @Post('drafts')
  @Need('legal.records')
  async create(@Body(body(DraftDto)) dto: DraftDto, @Req() req: AuthedRequest) {
    const d = await this.prisma.lawDraft.create({ data: { ...(await this.data(dto)), createdById: req.auth.sub } });
    return { id: d.id };
  }

  @Patch('drafts/:id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(DraftDto)) dto: DraftDto) {
    const cur = await this.prisma.lawDraft.findUnique({ where: { id }, select: { lawId: true, status: true } });
    if (!cur) throw new NotFoundException('Không tìm thấy dự thảo.');
    const data = await this.data(dto);
    // Linking the law it became settles the status unless Pháp chế chose one in the same save.
    if (dto.lawId && dto.lawId !== cur.lawId && (!dto.status || ['OPEN', 'CLOSED', 'SUBMITTED'].includes(dto.status))) data.status = 'PASSED';
    // A status set by hand is Pháp chế's; the scanner stops moving it.
    if (dto.status && dto.status !== cur.status) Object.assign(data, { autoStatus: false });
    await this.prisma.lawDraft.update({ where: { id }, data }).catch((e) => friendlyWriteError(e));
    return { id };
  }

  @Put('drafts/:id/bulletin')
  @Need('legal.records')
  async flag(@Param('id', ParseUUIDPipe) id: string, @Body(body(BulletinFlagDto)) dto: BulletinFlagDto) {
    await this.prisma.lawDraft.update({ where: { id }, data: { inBulletin: dto.on } }).catch((e) => friendlyWriteError(e));
    return { inBulletin: dto.on };
  }

  @Delete('drafts/:id')
  @Need('legal.records')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.lawDraft.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Get('fields')
  @Need('legal.records')
  async listFields() {
    const [fields, drafts, changes, departments] = await Promise.all([
      this.fields(),
      this.prisma.lawDraft.findMany({ select: { fields: true } }),
      this.prisma.lawChange.findMany({ where: { createdAt: { gte: new Date(Date.now() - 365 * 86_400_000) } }, select: { title: true, summary: true } }),
      this.prisma.department.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const matched = changes.map((c) => matchFields(`${c.title} ${c.summary}`, fields));
    return {
      importance: IMPORTANCE,
      departments: departments.map((d) => ({ value: d.code, label: d.name })),
      items: fields.map((f) => ({
        code: f.code, name: f.name, watched: f.watched, importance: f.importance, departments: f.departments, keywords: f.keywords,
        drafts: drafts.filter((d) => d.fields.includes(f.code)).length, changes: matched.filter((m) => m.includes(f.code)).length,
      })),
    };
  }

  @Put('fields/:code')
  @HttpCode(200)
  @Need('legal.records')
  async saveField(@Param('code') code: string, @Body(body(FieldDto)) dto: FieldDto, @Req() req: AuthedRequest) {
    const keywords = [...new Set(dto.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2))];
    await this.prisma.legalField.update({ where: { code }, data: { ...dto, keywords, updatedById: req.auth.sub } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private fields() {
    return this.prisma.legalField.findMany({ orderBy: { ord: 'asc' } });
  }

  private async data(dto: DraftDto) {
    const known = await this.fields();
    const picked = (dto.fields ?? []).filter((c) => known.some((f) => f.code === c));
    if ((dto.fields ?? []).length !== picked.length) throw new BadRequestException('Lĩnh vực không có trong danh mục theo dõi.');
    if (dto.postedOn && dto.commentDue && dto.commentDue < dto.postedOn) throw new BadRequestException('Hạn góp ý không sớm hơn ngày đăng.');
    return {
      title: dto.title, kind: dto.kind, agency: dto.agency ?? '', fields: picked.length ? picked : matchFields(`${dto.title} ${dto.summary ?? ''}`, known),
      session: dto.session ?? '', postedOn: date(dto.postedOn), commentDue: date(dto.commentDue), status: dto.status ?? 'OPEN', source: dto.source,
      sourceUrl: dto.sourceUrl ?? '', summary: dto.summary ?? '', note: dto.note ?? '', lawId: dto.lawId ?? null,
    };
  }
}
