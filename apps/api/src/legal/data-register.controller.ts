import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { AI_LEVEL, ASSESSMENT_KINDS, CHECK_RESULT, DATA_KINDS, DATA_REQUIREMENTS, INCIDENT_STATUS } from './data-register';
import { DocumentReader } from '../intake/reader';

class ActivityDto {
  @IsIn(Object.keys(DATA_KINDS)) kind!: string;
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) systemName?: string;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string | null;
  @IsOptional() @IsString() @Length(1, 30) ownerSeat?: string | null;
  @Transform(lines) @IsString() @Length(3, 2000) purpose!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @Length(1, 100, { each: true }) dataCategories?: string[];
  @IsOptional() @IsBoolean() sensitive?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) legalBasis?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) processor?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) retention?: string;
  @IsOptional() @IsDateString({ strict: true }) licenceUntil?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) obligations?: string;
}

class DataCheckDto {
  @IsUUID() activityId!: string;
  @IsIn(Object.keys(DATA_REQUIREMENTS)) requirement!: string;
  @IsIn(Object.keys(CHECK_RESULT)) result!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class RetireDto {
  @IsBoolean() retired!: boolean;
}

class AssessmentDto {
  @IsUUID() activityId!: string;
  @IsIn(Object.keys(ASSESSMENT_KINDS)) kind!: string;
  @IsOptional() @IsDateString({ strict: true }) submittedOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) findings?: string;
}

class IncidentDto {
  @IsOptional() @IsUUID() activityId?: string | null;
  @IsOptional() @IsString() @Length(1, 20) entityCode?: string | null;
  @IsOptional() @IsISO8601() occurredAt?: string | null;
  @IsISO8601() detectedAt!: string;
  @Transform(lines) @IsString() @Length(5, 4000) description!: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) affected?: number | null;
  @IsOptional() @IsIn(Object.keys(INCIDENT_STATUS)) status?: string;
  @IsOptional() @IsISO8601() agencyNotifiedAt?: string | null;
  @IsOptional() @IsISO8601() subjectsNotifiedAt?: string | null;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

/**
 * Spec v3 SCR-P05-08 «Dữ liệu cá nhân, phần mềm, AI»: what personal data the Khối processes and which software and AI it
 * runs, the impact assessments filed for them and the breaches. Pháp chế keeps it; a second person verifies each
 * activity, as with the law library, and an edit asks for it again.
 */
@Controller('legal')
@Need('legal.view')
export class LegalDataRegisterController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  /** «Checklist Luật 91/2025/QH15»: every requirement against every system in use, with the person's and the AI's answer. */
  @Get('data-checklist')
  async checklist(@Req() req: AuthedRequest) {
    const [activities, checks] = await Promise.all([
      this.prisma.dataActivity.findMany({ where: { retiredAt: null }, select: { id: true, code: true, title: true, kind: true, aiLevel: true, aiFindings: true, aiAt: true }, orderBy: { code: 'asc' } }),
      this.prisma.dataCheck.findMany(),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: checks.flatMap((c) => (c.checkedById ? [c.checkedById] : [])) } }, select: { id: true, fullName: true } });
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    return {
      canEdit: can(req.auth, 'legal.records'), ai: this.reader.configured(), requirements: DATA_REQUIREMENTS, results: CHECK_RESULT, aiLevels: AI_LEVEL,
      activities: activities.map((a) => ({ ...a, kindLabel: DATA_KINDS[a.kind] ?? a.kind, aiLevelLabel: a.aiLevel ? AI_LEVEL[a.aiLevel] : null })),
      checks: checks.map((c) => ({ ...c, checkedBy: c.checkedById ? name.get(c.checkedById) ?? '' : null })),
    };
  }

  @Post('data-checks')
  @HttpCode(200)
  @Need('legal.records')
  async saveCheck(@Body(body(DataCheckDto)) dto: DataCheckDto, @Req() req: AuthedRequest) {
    const a = await this.prisma.dataActivity.findUnique({ where: { id: dto.activityId }, select: { kind: true } });
    if (!a) throw new NotFoundException('Không tìm thấy hoạt động xử lý dữ liệu.');
    if (!DATA_REQUIREMENTS[dto.requirement]!.kinds.includes(a.kind)) throw new ConflictException('Yêu cầu này không áp dụng cho loại hoạt động này.');
    const data = { result: dto.result, note: dto.note ?? '', checkedById: req.auth.sub, checkedAt: new Date() };
    await this.prisma.dataCheck.upsert({ where: { activityId_requirement: { activityId: dto.activityId, requirement: dto.requirement } }, create: { ...data, activityId: dto.activityId, requirement: dto.requirement }, update: data });
    return { ok: true };
  }

  /** «AI phát hiện»: the AI reads the activity against the checklist; its answers stay unverified beside the person's. */
  @Post('data-activities/:id/ai-check')
  @HttpCode(200)
  @Need('legal.records')
  async aiCheck(@Param('id', ParseUUIDPipe) id: string) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI.');
    const a = await this.prisma.dataActivity.findUnique({ where: { id }, include: { _count: { select: { assessments: true } } } });
    if (!a) throw new NotFoundException('Không tìm thấy hoạt động xử lý dữ liệu.');
    const reqs = Object.entries(DATA_REQUIREMENTS).filter(([, r]) => r.kinds.includes(a.kind));
    const answer = await this.reader.brief({
      job: 'You check one processing of personal data, software or AI system against Vietnam\'s Law on Personal Data Protection 91/2025/QH15. Judge only from the facts; when a fact is missing answer UNKNOWN, never assume compliance.',
      facts: [
        `Loại: ${DATA_KINDS[a.kind]}`, `Tên: ${a.title}`, `Hệ thống: ${a.systemName}`, `Mục đích: ${a.purpose}`, `Loại dữ liệu: ${a.dataCategories.join(', ')}`, `Dữ liệu nhạy cảm: ${a.sensitive ? 'có' : 'không'}`,
        `Cơ sở xử lý: ${a.legalBasis}`, `Bên xử lý: ${a.processor}`, `Thời hạn lưu: ${a.retention}`, `Bản quyền đến: ${day(a.licenceUntil) ?? ''}`, `Nghĩa vụ đã ghi: ${a.obligations}`, `Số hồ sơ đánh giá tác động: ${a._count.assessments}`,
      ].join('\n'),
      sections: [
        ...reqs.map(([k, r]) => ({ key: k, ask: `«${r.label}»: answer YES, NO or UNKNOWN, then « — » and a short Vietnamese reason` })),
        { key: 'level', ask: 'overall risk LOW, MEDIUM or HIGH, one word' },
        { key: 'findings', ask: 'the gaps found, Vietnamese, short lines' },
      ],
    });
    const parse = (v: string | undefined) => { const m = /\b(YES|NO|UNKNOWN)\b/.exec(v ?? ''); return { result: m?.[1] ?? 'UNKNOWN', note: (v ?? '').replace(/^-\s*/, '').replace(/\b(YES|NO|UNKNOWN)\b\s*(—|-)?\s*/, '').slice(0, 500) }; };
    const level = /\b(LOW|MEDIUM|HIGH)\b/.exec(answer.level ?? '')?.[1] ?? null;
    await this.prisma.$transaction([
      ...reqs.map(([k]) => {
        const p = parse(answer[k]);
        return this.prisma.dataCheck.upsert({ where: { activityId_requirement: { activityId: id, requirement: k } }, create: { activityId: id, requirement: k, aiResult: p.result, aiNote: p.note }, update: { aiResult: p.result, aiNote: p.note } });
      }),
      this.prisma.dataActivity.update({ where: { id }, data: { aiFindings: (answer.findings ?? '').slice(0, 4000), aiLevel: level, aiAt: new Date() } }),
    ]);
    return { ok: true };
  }

  @Get('data-register')
  async list(@Req() req: AuthedRequest) {
    const [activities, assessments, incidents, seats, entities] = await Promise.all([
      this.prisma.dataActivity.findMany({ include: { _count: { select: { assessments: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.dataAssessment.findMany({ include: { activity: { select: { code: true, title: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.dataIncident.findMany({ include: { activity: { select: { code: true, title: true } } }, orderBy: { detectedAt: 'desc' } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
    ]);
    const people = await this.prisma.user.findMany({ where: { id: { in: activities.flatMap((a) => (a.verifiedById ? [a.verifiedById] : [])) } }, select: { id: true, fullName: true } });
    const seat = new Map(seats.map((s) => [s.code, s.title]));
    const entity = new Map(entities.map((e) => [e.code, e.name]));
    const editor = can(req.auth, 'legal.records');
    return {
      canEdit: editor, kinds: DATA_KINDS, assessmentKinds: ASSESSMENT_KINDS, incidentStatus: INCIDENT_STATUS,
      activities: activities.map(({ _count, ...a }) => ({
        ...a, licenceUntil: day(a.licenceUntil), kindLabel: DATA_KINDS[a.kind] ?? a.kind, entity: a.entityCode ? entity.get(a.entityCode) ?? a.entityCode : null,
        owner: a.ownerSeat ? seat.get(a.ownerSeat) ?? a.ownerSeat : null, assessments: _count.assessments, verified: !!a.verifiedAt,
        verifiedBy: people.find((p) => p.id === a.verifiedById)?.fullName ?? null, canVerify: editor && !a.verifiedAt && a.createdById !== req.auth.sub,
      })),
      assessments: assessments.map((x) => ({ ...x, submittedOn: day(x.submittedOn), kindLabel: ASSESSMENT_KINDS[x.kind] ?? x.kind })),
      incidents: incidents.map((x) => ({ ...x, statusLabel: INCIDENT_STATUS[x.status] ?? x.status, entity: x.entityCode ? entity.get(x.entityCode) ?? x.entityCode : null })),
    };
  }

  @Post('data-activities')
  @Need('legal.records')
  async createActivity(@Body(body(ActivityDto)) dto: ActivityDto, @Req() req: AuthedRequest) {
    return this.prisma.dataActivity.create({ data: { ...this.activity(dto), code: await nextCode(this.prisma.dataActivity, 'DL'), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e, { unique: 'Mã đã dùng, hãy lưu lại.' }));
  }

  @Patch('data-activities/:id')
  @Need('legal.records')
  async updateActivity(@Param('id', ParseUUIDPipe) id: string, @Body(body(ActivityDto)) dto: ActivityDto) {
    return this.prisma.dataActivity.update({ where: { id }, data: { ...this.activity(dto), verifiedAt: null, verifiedById: null } }).catch((e) => friendlyWriteError(e));
  }

  /** «Ngưng sử dụng»: the record stays for the incidents and assessments that name it; verification is kept. */
  @Post('data-activities/:id/retire')
  @HttpCode(200)
  @Need('legal.records')
  async retire(@Param('id', ParseUUIDPipe) id: string, @Body(body(RetireDto)) dto: RetireDto) {
    await this.prisma.dataActivity.update({ where: { id }, data: { retiredAt: dto.retired ? new Date() : null } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Delete('data-activities/:id')
  @Need('legal.records')
  async removeActivity(@Param('id', ParseUUIDPipe) id: string) {
    if (await this.prisma.dataIncident.count({ where: { activityId: id } })) throw new ConflictException('Hoạt động đã có sự cố ghi nhận nên không xoá được, hãy chọn «Ngưng sử dụng».');
    await this.prisma.dataActivity.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Post('data-activities/:id/verify')
  @HttpCode(200)
  @Need('legal.records')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.prisma.dataActivity.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy hoạt động.');
    if (a.verifiedAt) throw new ConflictException('Hoạt động này đã được xác minh.');
    if (a.createdById === req.auth.sub) throw new ForbiddenException('Người nhập không tự xác minh; cần một người khác của Pháp chế.');
    await this.prisma.dataActivity.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: req.auth.sub } });
    return { ok: true };
  }

  @Post('data-assessments')
  @Need('legal.records')
  async createAssessment(@Body(body(AssessmentDto)) dto: AssessmentDto, @Req() req: AuthedRequest) {
    return this.prisma.dataAssessment.create({ data: { ...this.assessment(dto), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e, { inUse: 'Không tìm thấy hoạt động.' }));
  }

  @Patch('data-assessments/:id')
  @Need('legal.records')
  async updateAssessment(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssessmentDto)) dto: AssessmentDto) {
    return this.prisma.dataAssessment.update({ where: { id }, data: this.assessment(dto) }).catch((e) => friendlyWriteError(e));
  }

  @Delete('data-assessments/:id')
  @Need('legal.records')
  async removeAssessment(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.dataAssessment.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  @Post('data-incidents')
  @Need('legal.records')
  async createIncident(@Body(body(IncidentDto)) dto: IncidentDto, @Req() req: AuthedRequest) {
    return this.prisma.dataIncident.create({ data: { ...this.incident(dto), code: await nextCode(this.prisma.dataIncident, 'SC'), createdById: req.auth.sub } }).catch((e) => friendlyWriteError(e, { unique: 'Mã đã dùng, hãy lưu lại.' }));
  }

  @Patch('data-incidents/:id')
  @Need('legal.records')
  async updateIncident(@Param('id', ParseUUIDPipe) id: string, @Body(body(IncidentDto)) dto: IncidentDto) {
    return this.prisma.dataIncident.update({ where: { id }, data: this.incident(dto) }).catch((e) => friendlyWriteError(e));
  }

  @Delete('data-incidents/:id')
  @Need('legal.records')
  async removeIncident(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.dataIncident.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private activity(d: ActivityDto) {
    return {
      kind: d.kind, title: d.title, systemName: d.systemName ?? '', entityCode: d.entityCode || null, ownerSeat: d.ownerSeat || null, purpose: d.purpose,
      dataCategories: [...new Set((d.dataCategories ?? []).map((c) => c.trim()).filter(Boolean))], sensitive: !!d.sensitive, legalBasis: d.legalBasis ?? '',
      processor: d.processor ?? '', retention: d.retention ?? '', licenceUntil: date(d.licenceUntil) ?? null, obligations: d.obligations ?? '',
    };
  }

  private assessment(d: AssessmentDto) {
    return { activityId: d.activityId, kind: d.kind, submittedOn: date(d.submittedOn) ?? null, findings: d.findings ?? '' };
  }

  private incident(d: IncidentDto) {
    return {
      activityId: d.activityId || null, entityCode: d.entityCode || null, occurredAt: date(d.occurredAt) ?? null, detectedAt: new Date(d.detectedAt), description: d.description,
      affected: d.affected ?? null, status: d.status ?? 'NEW', agencyNotifiedAt: date(d.agencyNotifiedAt) ?? null, subjectsNotifiedAt: date(d.subjectsNotifiedAt) ?? null,
    };
  }
}
