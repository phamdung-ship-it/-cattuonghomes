import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Logger, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { departmentsOf, flagHigh } from '../control/common';
import type { LegalRiskCard, RiskLevel } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { AREAS } from './duties';

/** What a legal risk card can point back to. */
export const RISK_SOURCES: Record<string, string> = { CASE: 'Vụ việc', PERIOD: 'Kỳ tuân thủ', DUTY: 'Nghĩa vụ tuân thủ', REVIEW: 'Thẩm định hợp đồng', RECORD: 'Giấy phép', DATA: 'Dữ liệu cá nhân, phần mềm, AI' };
export const CARD_LEVELS: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng' };
export const CARD_STATUS: Record<string, string> = { PROPOSED: 'Đề xuất — chưa xác nhận', CONFIRMED: 'Đã xác nhận', IN_PROGRESS: 'Đang xử lý', CLOSED: 'Đã đóng', REJECTED: 'Bác bỏ' };
const NEXT: Record<string, string[]> = { PROPOSED: ['REJECTED'], CONFIRMED: ['IN_PROGRESS', 'CLOSED'], IN_PROGRESS: ['CLOSED'] };

/** CTG One: likelihood × impact suggests the level (≥ 16 Nghiêm trọng, ≥ 10 Cao, ≥ 5 Trung bình); the confirmer may pick another. */
export const levelOf = (score: number) => (score >= 16 ? 'CRITICAL' : score >= 10 ? 'HIGH' : score >= 5 ? 'MEDIUM' : 'LOW');
/** The Khối register has three levels; a critical legal risk is a high one there. */
const registerLevel = (level: string): RiskLevel => (level === 'CRITICAL' || level === 'HIGH' ? 'HIGH' : level === 'MEDIUM' ? 'MEDIUM' : 'LOW');

class CardDto {
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  @IsIn(Object.keys(AREAS)) category!: string;
  @Transform(lines) @IsString() @Length(2, 4000) description!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) rootCause?: string;
  @IsOptional() @IsString() @Length(0, 40) entityCode?: string | null;
  @IsOptional() @IsIn(Object.keys(RISK_SOURCES)) sourceKind?: string | null;
  @IsOptional() @IsUUID() sourceId?: string | null;
}

class ConfirmDto {
  @IsOptional() @IsInt() @Min(1) @Max(5) likelihood?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(5) impact?: number | null;
  @IsIn(Object.keys(CARD_LEVELS)) level!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) mitigation?: string;
  @IsOptional() @IsString() @Length(1, 30) ownerPosition?: string | null;
  @IsOptional() @IsDateString({ strict: true }) dueOn?: string | null;
}

class StateDto {
  @IsIn(['IN_PROGRESS', 'CLOSED', 'REJECTED']) status!: string;
}

/**
 * CTG One SCR-P05-09 «Thẻ rủi ro pháp lý»: a card is raised from a period, a case, a licence… as a proposal, the AI's
 * suggested level beside it, and becomes a risk only when Pháp chế confirms the level — stored apart, never over the
 * suggestion. Confirming puts it in the Khối register (`/so-rui-ro`), One's «chuyển sang App Quản trị rủi ro». Readers
 * outside Pháp chế see confirmed cards only and never the AI block.
 */
@Controller('legal/risk-cards')
@Need('legal.view')
export class LegalRiskCardsController {
  private readonly log = new Logger(LegalRiskCardsController.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const legal = can(req.auth, 'legal.records');
    const cards = await this.prisma.legalRiskCard.findMany({ where: legal ? {} : { status: { in: ['CONFIRMED', 'IN_PROGRESS', 'CLOSED'] } }, orderBy: [{ createdAt: 'desc' }] });
    const [label, users, entities] = await Promise.all([
      this.labels(cards.filter((c) => c.sourceKind && c.sourceId).map((c) => ({ kind: c.sourceKind!, refId: c.sourceId! }))),
      this.prisma.user.findMany({ where: { id: { in: cards.map((c) => c.confirmedById).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    return {
      canEdit: legal, sources: RISK_SOURCES, categories: AREAS, levels: CARD_LEVELS, statuses: CARD_STATUS, entities: entities.map((e) => ({ value: e.code, label: `${e.code} – ${e.name}` })),
      items: cards.map((c) => ({
        ...this.view(c, legal), confirmedBy: c.confirmedById ? name.get(c.confirmedById) ?? '' : null,
        source: c.sourceKind && c.sourceId ? { kind: c.sourceKind, kindLabel: RISK_SOURCES[c.sourceKind], ...(label.get(`${c.sourceKind}:${c.sourceId}`) ?? { label: 'Hồ sơ đã xoá', link: null }) } : null,
      })),
    };
  }

  /** The records a card may be raised from, for the picker. */
  @Get('sources')
  async sources() {
    const [cases, periods, duties, reviews, records, data] = await Promise.all([
      this.prisma.legalCase.findMany({ select: { id: true, code: true, title: true }, orderBy: { receivedOn: 'desc' }, take: 300 }),
      this.prisma.compliancePeriod.findMany({ where: { status: { not: 'ACCEPTED' } }, select: { id: true, periodKey: true, task: { select: { title: true } } }, orderBy: { dueOn: 'asc' }, take: 300 }),
      this.prisma.complianceTask.findMany({ where: { closedAt: null }, select: { id: true, title: true }, orderBy: { dueOn: 'asc' } }),
      this.prisma.legalReview.findMany({ where: { status: { not: 'CANCELLED' } }, select: { id: true, code: true, subject: true }, orderBy: { createdAt: 'desc' }, take: 300 }),
      this.prisma.legalRecord.findMany({ where: { revoked: false }, select: { id: true, name: true } }),
      this.prisma.dataActivity.findMany({ where: { retiredAt: null }, select: { id: true, code: true, title: true } }),
    ]);
    return [
      ...cases.map((x) => ({ kind: 'CASE', refId: x.id, label: `${x.code} – ${x.title}` })),
      ...periods.map((x) => ({ kind: 'PERIOD', refId: x.id, label: `${x.task.title} – kỳ ${x.periodKey}` })),
      ...duties.map((x) => ({ kind: 'DUTY', refId: x.id, label: x.title })),
      ...reviews.map((x) => ({ kind: 'REVIEW', refId: x.id, label: `${x.code} – ${x.subject}` })),
      ...records.map((x) => ({ kind: 'RECORD', refId: x.id, label: x.name })),
      ...data.map((x) => ({ kind: 'DATA', refId: x.id, label: `${x.code} – ${x.title}` })),
    ];
  }

  /** «Lập thẻ rủi ro»: a proposal; the AI's level is asked for at once when a provider is set, and kept apart. */
  @Post()
  @Need('legal.records')
  async create(@Body(body(CardDto)) dto: CardDto, @Req() req: AuthedRequest) {
    if (!!dto.sourceKind !== !!dto.sourceId) throw new BadRequestException('Chọn đủ loại và hồ sơ nguồn.');
    const source = dto.sourceKind && dto.sourceId ? (await this.labels([{ kind: dto.sourceKind, refId: dto.sourceId }])).get(`${dto.sourceKind}:${dto.sourceId}`) : null;
    if (dto.sourceKind && !source) throw new BadRequestException('Không tìm thấy hồ sơ nguồn.');
    const ai = await this.suggest(dto, source?.label ?? '');
    const c = await this.prisma.legalRiskCard.create({
      data: { ...dto, rootCause: dto.rootCause ?? '', entityCode: dto.entityCode || null, sourceKind: dto.sourceKind || null, sourceId: dto.sourceId || null, code: await nextCode(this.prisma.legalRiskCard, 'TRR'), createdById: req.auth.sub, ...ai },
    });
    return { id: c.id, code: c.code };
  }

  @Patch(':id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(CardDto)) dto: CardDto) {
    const c = await this.find(id);
    if (c.status !== 'PROPOSED') throw new ConflictException('Thẻ đã xác nhận không sửa nội dung; đổi trạng thái hoặc lập thẻ mới.');
    await this.prisma.legalRiskCard.update({ where: { id }, data: { title: dto.title, category: dto.category, description: dto.description, rootCause: dto.rootCause ?? '', entityCode: dto.entityCode || null } });
    return { id };
  }

  /** «Xác nhận mức»: the person's level, stored apart from the AI's; the card enters the Khối register. */
  @Post(':id/confirm')
  @HttpCode(200)
  @Need('legal.records')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'PROPOSED') throw new ConflictException('Thẻ này đã được xác nhận hoặc bác bỏ.');
    if (c.createdById === req.auth.sub && !req.auth.positions.includes('HOME-ADM-01') && !req.auth.admin) throw new ForbiddenException('Người lập thẻ không tự xác nhận mức; Trưởng phòng hoặc chuyên viên khác xác nhận.');
    const [department] = await departmentsOf(this.prisma, req.auth.positions);
    const risk = await this.prisma.risk.create({
      data: {
        category: 'LEGAL', department: department ?? null, createdById: req.auth.sub, title: c.title, impact: c.description, likelihood: dto.likelihood ?? null, severity: dto.impact ?? null,
        level: registerLevel(dto.level), measure: dto.mitigation ?? '', ownerPosition: dto.ownerPosition || null, dueOn: dto.dueOn ? new Date(dto.dueOn) : null,
        ...(c.sourceKind && c.sourceId && { legalLinks: { create: [{ kind: c.sourceKind, refId: c.sourceId }] } }),
      },
    });
    await flagHigh(this.prisma, this.notifications, null, risk);
    await this.prisma.legalRiskCard.update({
      where: { id },
      data: { status: 'CONFIRMED', likelihood: dto.likelihood ?? null, impact: dto.impact ?? null, level: dto.level, mitigation: dto.mitigation ?? '', confirmedById: req.auth.sub, confirmedAt: new Date(), riskId: risk.id },
    });
    return { ok: true, riskId: risk.id };
  }

  /** Đang xử lý, Đóng thẻ, Bác bỏ (a proposal only); closing the card closes its register risk. */
  @Post(':id/state')
  @HttpCode(200)
  @Need('legal.records')
  async state(@Param('id', ParseUUIDPipe) id: string, @Body(body(StateDto)) dto: StateDto) {
    const c = await this.find(id);
    if (!NEXT[c.status]?.includes(dto.status)) throw new ConflictException(`Thẻ «${CARD_STATUS[c.status]}» không chuyển sang «${CARD_STATUS[dto.status]}» được.`);
    await this.prisma.$transaction([
      this.prisma.legalRiskCard.update({ where: { id }, data: { status: dto.status } }),
      ...(dto.status === 'CLOSED' && c.riskId ? [this.prisma.risk.update({ where: { id: c.riskId }, data: { status: 'CLOSED' } })] : []),
    ]);
    return { ok: true };
  }

  @Delete(':id')
  @Need('legal.records')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (c.status !== 'PROPOSED' && c.status !== 'REJECTED') throw new ConflictException('Thẻ đã xác nhận không xoá được, hãy đóng thẻ.');
    await this.prisma.legalRiskCard.delete({ where: { id } });
    return { ok: true };
  }

  private async find(id: string) {
    const c = await this.prisma.legalRiskCard.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy thẻ rủi ro.');
    return c;
  }

  /** The AI suggests likelihood and impact from the card and its source; any failure just leaves «Chưa có gợi ý». */
  private async suggest(dto: CardDto, source: string) {
    if (!this.reader.configured()) return {};
    try {
      const a = await this.reader.brief({
        job: 'You assess a legal risk for the legal department. Score it only from the facts; when they are too thin to judge, answer 0.',
        facts: `Rủi ro: ${dto.title}\nNhóm: ${AREAS[dto.category]}\nMô tả: ${dto.description}\nNguyên nhân: ${dto.rootCause ?? ''}\nNguồn: ${source}`,
        sections: [
          { key: 'likelihood', ask: 'likelihood from 1 (rare) to 5 (almost certain), digits only, 0 when unknown' },
          { key: 'impact', ask: 'impact from 1 (minor) to 5 (severe: licence loss, large fine, criminal liability), digits only, 0 when unknown' },
          { key: 'reason', ask: 'one Vietnamese sentence on why, naming the fact it rests on' },
        ],
      });
      const n = (v: string | undefined) => { const x = Number(/\d/.exec(v ?? '')?.[0] ?? 0); return x >= 1 && x <= 5 ? x : null; };
      const likelihood = n(a.likelihood);
      const impact = n(a.impact);
      return { aiLikelihood: likelihood, aiImpact: impact, aiLevel: likelihood && impact ? levelOf(likelihood * impact) : null, aiReason: (a.reason ?? '').replace(/^-\s*/, '').slice(0, 1000) };
    } catch (e) {
      this.log.warn(`AI risk suggestion failed: ${(e as Error).message}`);
      return {};
    }
  }

  private view(c: LegalRiskCard, legal: boolean) {
    return {
      id: c.id, code: c.code, title: c.title, category: c.category, categoryLabel: AREAS[c.category] ?? c.category, description: c.description, rootCause: c.rootCause, entityCode: c.entityCode, status: c.status, statusLabel: CARD_STATUS[c.status],
      likelihood: c.likelihood, impact: c.impact, level: c.level, levelLabel: c.level ? CARD_LEVELS[c.level] : null, mitigation: c.mitigation, confirmedAt: c.confirmedAt, riskId: c.riskId, createdAt: c.createdAt,
      ...(legal && { ai: { level: c.aiLevel, levelLabel: c.aiLevel ? CARD_LEVELS[c.aiLevel] : null, likelihood: c.aiLikelihood, impact: c.aiImpact, reason: c.aiReason } }),
    };
  }

  private async labels(links: { kind: string; refId: string }[]) {
    const ids = (k: string) => links.filter((l) => l.kind === k).map((l) => l.refId);
    const [cases, periods, duties, reviews, records, data] = await Promise.all([
      this.prisma.legalCase.findMany({ where: { id: { in: ids('CASE') } }, select: { id: true, code: true, title: true } }),
      this.prisma.compliancePeriod.findMany({ where: { id: { in: ids('PERIOD') } }, select: { id: true, periodKey: true, task: { select: { title: true } } } }),
      this.prisma.complianceTask.findMany({ where: { id: { in: ids('DUTY') } }, select: { id: true, title: true } }),
      this.prisma.legalReview.findMany({ where: { id: { in: ids('REVIEW') } }, select: { id: true, code: true, subject: true } }),
      this.prisma.legalRecord.findMany({ where: { id: { in: ids('RECORD') } }, select: { id: true, name: true } }),
      this.prisma.dataActivity.findMany({ where: { id: { in: ids('DATA') } }, select: { id: true, code: true, title: true } }),
    ]);
    return new Map<string, { label: string; link: string }>([
      ...cases.map((x) => [`CASE:${x.id}`, { label: `${x.code} – ${x.title}`, link: `/tranh-chap?id=${x.id}` }] as const),
      ...periods.map((x) => [`PERIOD:${x.id}`, { label: `${x.task.title} – kỳ ${x.periodKey}`, link: `/ky-tuan-thu?id=${x.id}` }] as const),
      ...duties.map((x) => [`DUTY:${x.id}`, { label: x.title, link: `/ho-so-phap-ly?duty=${x.id}` }] as const),
      ...reviews.map((x) => [`REVIEW:${x.id}`, { label: `${x.code} – ${x.subject}`, link: `/ra-soat-phap-ly?id=${x.id}` }] as const),
      ...records.map((x) => [`RECORD:${x.id}`, { label: x.name, link: '/giay-phep' }] as const),
      ...data.map((x) => [`DATA:${x.id}`, { label: `${x.code} – ${x.title}`, link: `/du-lieu-ca-nhan?id=${x.id}` }] as const),
    ]);
  }
}

