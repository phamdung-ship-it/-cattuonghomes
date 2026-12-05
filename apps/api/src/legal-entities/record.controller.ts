import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can, type AccessClaims } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { randomUUID } from 'crypto';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { Prisma, type EntityChangeStatus, type LegalEntityChange, type LegalEntityVersion } from '../generated/prisma/client';
import { today } from '../legal/common';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { vnDate } from '../sale/deal';
import { day } from '../schedule/schedule.service';
import { asOf, authorityState, badProfileValue, CHANGE_STATUS, CHANGE_TYPES, ENTITY_STATUS, FORMS, MEMBER_KINDS, PRIVATE_FIELDS, PROFILE_FIELDS, PROFILE_STATE, profileState, PROOF, ROLES } from './record';

export const ENTITY_CHANGE_RULE = 'LEGAL_ENTITY_CHANGE';
const VIEW = ['system.entities', 'legal.view'] as const;
const HEAD = 'HOME-ADM-01';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACTIONS = ['SET', 'ADD', 'EDIT', 'END'] as const;
const KINDS = ['PROFILE', 'OFFICER', 'MEMBER'] as const;
/** States in which Pháp chế still shapes the request; once sent for confirmation it waits for the head. */
const OPEN: EntityChangeStatus[] = ['DRAFT', 'FILED', 'NEEDS_INFO', 'RESULT'];
const link = (c: { id: string; entityCode: string }) => `/phap-nhan/${c.entityCode}/thay-doi/${c.id}`;

class ChangeDto {
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsArray() @ArrayMaxSize(10) @IsIn(Object.keys(CHANGE_TYPES), { each: true }) types!: string[];
  @IsBoolean() filing!: boolean;
}

class ChangeEditDto extends ChangeDto {
  @IsOptional() @IsDateString({ strict: true }) filedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) receiptNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) authority?: string;
  @IsOptional() @IsDateString({ strict: true }) resultOn?: string | null;
}

class StatusDto {
  @IsIn(['FILED', 'NEEDS_INFO', 'RESULT', 'CANCELLED']) to!: 'FILED' | 'NEEDS_INFO' | 'RESULT' | 'CANCELLED';
  @IsOptional() @IsDateString({ strict: true }) on?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) receiptNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) authority?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}

class SubmitDto {
  @IsDateString({ strict: true }) effectiveOn!: string;
}

/** One line of a change: a company field set, or an officer or member added, edited or ended. */
class LineDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsIn(ACTIONS) action!: (typeof ACTIONS)[number];
  /** The officer or member being edited or ended. */
  @IsOptional() @IsString() @Length(1, 60) key?: string;
  @IsOptional() @IsIn(Object.keys(PROFILE_FIELDS)) field?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) value?: string;
  @IsOptional() @IsIn(Object.keys(ROLES)) role?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) name?: string;
  @IsOptional() @IsUUID() userId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) title?: string;
  @IsOptional() @Transform(trim) @Matches(/^(\d{9,13})?$/, { message: 'Số CCCD hoặc mã số doanh nghiệp gồm 9 đến 13 chữ số.' }) idNumber?: string;
  @IsOptional() @IsDateString({ strict: true }) termTo?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) decision?: string;
  @IsOptional() @IsDateString({ strict: true }) decisionOn?: string | null;
  @IsOptional() @IsIn(Object.keys(MEMBER_KINDS)) memberKind?: string;
  @IsOptional() @Matches(/^\d{0,18}$/, { message: 'Vốn góp phải là số.' }) capital?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(100) pct?: number | null;
  @IsOptional() @Matches(/^\d{0,18}$/, { message: 'Số cổ phần phải là số.' }) shares?: string;
  @IsIn(Object.keys(PROOF)) proofSource!: string;
  @IsOptional() @IsUUID() proofFileId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) proofNote?: string;
}

type Data = Record<string, unknown>;
interface V { id: string; entityCode: string; kind: string; key: string; data: Data; ended: boolean; validFrom: string; createdAt: Date; changeId: string | null; proofSource: string | null; proofFileId: string | null; proofNote: string }
const asV = (v: LegalEntityVersion): V => ({ ...v, data: v.data as Data, validFrom: day(v.validFrom)! });
const strip = (d: Data | null, owners: boolean) => (d && !owners ? Object.fromEntries(Object.entries(d).filter(([k]) => !PRIVATE_FIELDS.includes(k))) : d);

/**
 * Spec v3 §5 «Quản lý pháp nhân»: the entity record kept by date (PN-05), the registration changes that alone may write it
 * once the head of Pháp chế approves (PN-02, PN-03), and the entity's signing authorities. Shareholders and ID numbers are
 * read with legal.owners only (§5.5).
 */
@Controller()
export class EntityRecordController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(ENTITY_CHANGE_RULE, async (r) => {
      const c = await this.prisma.legalEntityChange.findFirst({ where: { approvalId: r.id, status: 'CONFIRMING' } });
      const last = await this.prisma.approvalStep.findFirst({ where: { requestId: r.id, status: 'APPROVED' }, orderBy: { order: 'desc' }, select: { decidedById: true } });
      if (c) await this.apply(c, last?.decidedById ?? r.createdById);
    });
  }

  /** The register with each entity's facts today, loaded whole: the Khối has a few dozen entities. */
  @Get('legal-entities/overview')
  @Need(...VIEW, 'system.entities.view')
  async overview(@Req() req: AuthedRequest) {
    await this.catchUp();
    const t = today();
    const [entities, versions, changes, authorities, recorded] = await Promise.all([
      this.prisma.legalEntity.findMany({ orderBy: { code: 'asc' }, omit: { search: true } }),
      this.prisma.legalEntityVersion.findMany({ where: { kind: { in: ['PROFILE', 'OFFICER'] }, validFrom: { lte: new Date(t) } } }),
      this.prisma.legalEntityChange.groupBy({ by: ['entityCode'], where: { status: { in: [...OPEN, 'CONFIRMING'] } }, _count: true }),
      this.prisma.signingAuthority.findMany({ select: { entityCode: true, validFrom: true, validTo: true, revokedOn: true } }),
      this.prisma.legalEntityVersion.findMany({ select: { entityCode: true, kind: true, createdAt: true } }),
    ]);
    const now = entities.flatMap((e) => asOf(versions.filter((v) => v.entityCode === e.code).map(asV), t));
    const open = new Map(changes.map((c) => [c.entityCode, c._count]));
    const items = entities.map((e) => {
      const p = now.find((v) => v.entityCode === e.code && v.kind === 'PROFILE')?.data ?? {};
      const rep = now.find((v) => v.entityCode === e.code && v.kind === 'OFFICER' && v.data.role === 'LEGAL_REP');
      const states = authorities.filter((a) => a.entityCode === e.code).map((a) => authorityState({ validFrom: day(a.validFrom)!, validTo: day(a.validTo), revokedOn: day(a.revokedOn) }, t));
      return {
        ...e, form: (p.form as string) ?? null, formLabel: FORMS[p.form as string] ?? '', status: (p.status as string) ?? null, statusLabel: ENTITY_STATUS[p.status as string] ?? '',
        address: (p.address as string) ?? '', charterCapital: (p.charterCapital as string) ?? null, legalRep: (rep?.data.name as string) ?? '',
        profileState: profileState(recorded.filter((v) => v.entityCode === e.code), e.profileVerifiedAt),
        openChanges: open.get(e.code) ?? 0, authorities: states.filter((s) => s === 'active' || s === 'soon').length, authoritiesSoon: states.filter((s) => s === 'soon').length,
      };
    });
    return { canEdit: can(req.auth, 'legal.entities'), canAdmin: can(req.auth, 'system.entities'), canVerify: req.auth.positions.includes(HEAD) || !!req.auth.admin, forms: FORMS, statuses: ENTITY_STATUS, profileStates: PROFILE_STATE, items };
  }

  /** «Xác minh hồ sơ»: the head of Pháp chế confirms the record as it stands matches the papers on file. */
  @Post('legal-entities/:code/verify-profile')
  @HttpCode(200)
  @Need('legal.entities')
  async verifyProfile(@Param('code') code: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp xác minh hồ sơ pháp nhân.');
    const e = await this.prisma.legalEntity.findUnique({ where: { code } });
    if (!e) throw new NotFoundException('Không tìm thấy pháp nhân.');
    const versions = await this.prisma.legalEntityVersion.findMany({ where: { entityCode: code }, select: { kind: true, createdAt: true } });
    const state = profileState(versions, e.profileVerifiedAt);
    if (state === 'NONE') throw new ConflictException('Pháp nhân chưa có hồ sơ: lập hồ sơ thay đổi để ghi thông tin trước khi xác minh.');
    if (state === 'VERIFIED') throw new ConflictException('Hồ sơ đã được xác minh.');
    await this.prisma.legalEntity.update({ where: { code }, data: { profileVerifiedAt: new Date(), profileVerifiedById: req.auth.sub } });
    return { ok: true, profileState: 'VERIFIED' };
  }

  /** PN-05: the record as it stood on `on` (today by default), with its history, changes and signing authorities. */
  @Get('legal-entities/:code/record')
  @Need(...VIEW, 'system.entities.view')
  async record(@Param('code') code: string, @Req() req: AuthedRequest, @Query('on') on?: string) {
    if (on && !DAY.test(on)) throw new BadRequestException('Chọn ngày cần xem.');
    await this.catchUp();
    const entity = await this.prisma.legalEntity.findUnique({ where: { code }, omit: { search: true } });
    if (!entity) throw new NotFoundException('Không tìm thấy pháp nhân.');
    const t = today();
    const at = on ?? t;
    const owners = can(req.auth, 'legal.owners');
    const all = (await this.prisma.legalEntityVersion.findMany({ where: { entityCode: code }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] })).map(asV).filter((v) => owners || v.kind !== 'MEMBER');
    const held = asOf(all, at);
    const [changes, authorities, files] = await Promise.all([
      this.prisma.legalEntityChange.findMany({ where: { entityCode: code }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { lines: true } } } }),
      this.prisma.signingAuthority.findMany({ where: { entityCode: code }, orderBy: { validFrom: 'desc' } }),
      this.prisma.storedFile.findMany({ where: { id: { in: all.map((v) => v.proofFileId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    ]);
    const fileName = new Map(files.map((f) => [f.id, f.name]));
    const codes = new Map(changes.map((c) => [c.id, c.code]));
    const names = await this.names(changes.map((c) => c.createdById));
    const out = (v: V) => ({
      id: v.id, kind: v.kind, key: v.key, data: strip(v.data, owners), ended: v.ended, validFrom: v.validFrom, recordedAt: v.createdAt,
      proof: v.proofSource ? PROOF[v.proofSource] ?? v.proofSource : '', proofNote: v.proofNote, proofFile: v.proofFileId ? { id: v.proofFileId, name: fileName.get(v.proofFileId) ?? '' } : null,
      change: v.changeId ? { id: v.changeId, code: codes.get(v.changeId) ?? '' } : null,
    });
    const roleOrder = Object.keys(ROLES);
    return {
      entity, on: at, today: t, owners, canEdit: can(req.auth, 'legal.entities'), canAdmin: can(req.auth, 'system.entities'),
      profileState: profileState(all.map((v) => ({ kind: v.kind, createdAt: v.createdAt })), entity.profileVerifiedAt), canVerify: can(req.auth, 'legal.entities') && (req.auth.positions.includes(HEAD) || !!req.auth.admin),
      lists: { forms: FORMS, statuses: ENTITY_STATUS, roles: ROLES, memberKinds: MEMBER_KINDS, proof: PROOF, changeTypes: CHANGE_TYPES, changeStatus: CHANGE_STATUS, profileFields: PROFILE_FIELDS },
      profile: held.find((v) => v.kind === 'PROFILE') ? out(held.find((v) => v.kind === 'PROFILE')!) : null,
      officers: held.filter((v) => v.kind === 'OFFICER').sort((a, b) => roleOrder.indexOf(a.data.role as string) - roleOrder.indexOf(b.data.role as string)).map(out),
      members: owners ? held.filter((v) => v.kind === 'MEMBER').sort((a, b) => Number(b.data.pct ?? 0) - Number(a.data.pct ?? 0)).map(out) : null,
      history: all.map(out),
      changes: changes.map((c) => ({ ...this.changeRow(c), lines: c._count.lines, createdBy: names.get(c.createdById) ?? '' })),
      authorities: authorities.map((a) => ({ id: a.id, code: a.code, number: a.number, granteeName: a.granteeName, scope: a.scope, validFrom: day(a.validFrom), validTo: day(a.validTo), state: authorityState({ validFrom: day(a.validFrom)!, validTo: day(a.validTo), revokedOn: day(a.revokedOn) }, at) })),
    };
  }

  @Post('legal-entities/:code/changes')
  @Need('legal.entities')
  async createChange(@Param('code') code: string, @Body(body(ChangeDto)) dto: ChangeDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.legalEntity.findUnique({ where: { code } }))) throw new NotFoundException('Không tìm thấy pháp nhân.');
    const made = await this.prisma.legalEntityChange.create({
      data: { ...dto, code: await nextCode(this.prisma.legalEntityChange, 'DKDN'), entityCode: code, createdById: req.auth.sub, search: searchText(dto.title, code), log: [this.entry(null, 'DRAFT', '', req.auth.sub)] },
    });
    return this.changeRow(made);
  }

  @Get('legal-entity-changes/:id')
  @Need(...VIEW, 'system.entities.view')
  async change(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const c = await this.prisma.legalEntityChange.findUnique({ where: { id }, include: { lines: { orderBy: { createdAt: 'asc' } }, entity: { select: { name: true } } } });
    if (!c) throw new NotFoundException('Không tìm thấy hồ sơ thay đổi.');
    const owners = can(req.auth, 'legal.owners');
    const held = asOf((await this.prisma.legalEntityVersion.findMany({ where: { entityCode: c.entityCode } })).map(asV), today());
    const log = c.log as unknown as { from: string | null; to: string; note: string; at: string; by: string }[];
    const names = await this.names([c.createdById, ...log.map((l) => l.by)]);
    const steps = c.approvalId ? await this.prisma.approvalStep.findMany({ where: { requestId: c.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [];
    const editable = can(req.auth, 'legal.entities') && OPEN.includes(c.status);
    return {
      ...this.changeRow(c), entityName: c.entity.name, filedOn: day(c.filedOn), resultOn: day(c.resultOn), receiptNo: c.receiptNo, authority: c.authority, note: c.note, returnNote: c.returnNote,
      createdBy: names.get(c.createdById) ?? '', owners, canEdit: editable, steps,
      canSubmit: editable && (c.filing ? c.status === 'RESULT' : c.status === 'DRAFT') && c.lines.length > 0,
      log: log.map((l) => ({ ...l, fromLabel: l.from ? CHANGE_STATUS[l.from] : '', toLabel: CHANGE_STATUS[l.to], by: names.get(l.by) ?? '' })),
      lines: c.lines.map((l) => {
        const hidden = l.kind === 'MEMBER' && !owners;
        return {
          id: l.id, kind: l.kind, key: l.key, action: l.action, field: l.field, fieldLabel: l.field ? PROFILE_FIELDS[l.field]?.label ?? l.field : '',
          before: hidden ? null : strip(l.before as Data | null, owners), after: hidden ? null : strip(l.after as Data | null, owners), hidden,
          proofSource: l.proofSource, proof: PROOF[l.proofSource] ?? l.proofSource, proofFileId: l.proofFileId, proofNote: l.proofNote,
        };
      }),
      // What a line may edit or end: the officers and members on the record today.
      current: {
        profile: held.find((v) => v.kind === 'PROFILE')?.data ?? {},
        officers: held.filter((v) => v.kind === 'OFFICER').map((v) => ({ key: v.key, data: strip(v.data, owners) })),
        members: owners ? held.filter((v) => v.kind === 'MEMBER').map((v) => ({ key: v.key, data: v.data })) : [],
      },
    };
  }

  @Patch('legal-entity-changes/:id')
  @Need('legal.entities')
  async editChange(@Param('id', ParseUUIDPipe) id: string, @Body(body(ChangeEditDto)) dto: ChangeEditDto) {
    const c = await this.open(id);
    const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
    if (!dto.filing && c.status !== 'DRAFT') throw new ConflictException('Hồ sơ đã nộp cơ quan đăng ký, không đổi thành cập nhật không nộp.');
    const saved = await this.prisma.legalEntityChange.update({ where: { id }, data: { ...dto, filedOn: date(dto.filedOn), resultOn: date(dto.resultOn), search: searchText(dto.title, c.entityCode, dto.receiptNo ?? c.receiptNo) } });
    return this.changeRow(saved);
  }

  /** A draft goes; anything filed stays as the record of what was sent and is cancelled instead. */
  @Delete('legal-entity-changes/:id')
  @Need('legal.entities')
  async removeChange(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT') throw new ConflictException('Chỉ xoá được hồ sơ còn dự thảo. Hồ sơ đã nộp hãy chọn «Hủy hồ sơ».');
    await this.prisma.legalEntityChange.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Spec v3 §5.3 «Theo dõi nộp»: dự thảo → đã nộp → cần bổ sung → có kết quả; the record is untouched throughout. */
  @Post('legal-entity-changes/:id/status')
  @HttpCode(200)
  @Need('legal.entities')
  async status(@Param('id', ParseUUIDPipe) id: string, @Body(body(StatusDto)) dto: StatusDto, @Req() req: AuthedRequest) {
    const c = await this.open(id);
    const allowed: Record<string, EntityChangeStatus[]> = { FILED: ['DRAFT', 'NEEDS_INFO'], NEEDS_INFO: ['FILED'], RESULT: ['FILED'], CANCELLED: OPEN };
    if (!allowed[dto.to]!.includes(c.status)) throw new ConflictException(`Hồ sơ đang «${CHANGE_STATUS[c.status]}», không chuyển sang «${CHANGE_STATUS[dto.to]}» được.`);
    if (dto.to !== 'CANCELLED' && !c.filing) throw new ConflictException('Cập nhật không nộp cơ quan đăng ký: trình xác nhận thẳng từ dự thảo.');
    if ((dto.to === 'NEEDS_INFO' || dto.to === 'CANCELLED') && !dto.note) throw new BadRequestException(dto.to === 'NEEDS_INFO' ? 'Ghi nội dung cơ quan yêu cầu bổ sung.' : 'Ghi lý do hủy.');
    const on = dto.on ? new Date(dto.on) : new Date(today());
    const data: Prisma.LegalEntityChangeUpdateInput = {
      status: dto.to, log: [...(c.log as Prisma.JsonArray), this.entry(c.status, dto.to, dto.note ?? '', req.auth.sub)],
      ...(dto.to === 'FILED' && { filedOn: c.filedOn ?? on, receiptNo: dto.receiptNo ?? c.receiptNo, authority: dto.authority ?? c.authority }),
      ...(dto.to === 'RESULT' && { resultOn: on }),
      ...((dto.to === 'NEEDS_INFO' || dto.to === 'CANCELLED') && { note: dto.note }),
    };
    return this.changeRow(await this.prisma.legalEntityChange.update({ where: { id }, data }));
  }

  @Post('legal-entity-changes/:id/lines')
  @Need('legal.entities')
  async addLine(@Param('id', ParseUUIDPipe) id: string, @Body(body(LineDto)) dto: LineDto, @Req() req: AuthedRequest) {
    const c = await this.open(id);
    return this.prisma.legalEntityChangeLine.create({ data: { changeId: id, ...(await this.line(c, { ...dto, key: dto.action === 'ADD' ? undefined : dto.key }, req.auth)) } });
  }

  @Patch('legal-entity-changes/:id/lines/:lineId')
  @Need('legal.entities')
  async editLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(LineDto)) dto: LineDto, @Req() req: AuthedRequest) {
    const c = await this.open(id);
    const cur = await this.prisma.legalEntityChangeLine.findFirst({ where: { id: lineId, changeId: id } });
    if (!cur) throw new NotFoundException('Không tìm thấy dòng thay đổi.');
    // A new officer or member keeps the key it was given, so the line still names the same person.
    const data = await this.line(c, { ...dto, key: dto.action === 'ADD' ? cur.key : dto.key }, req.auth);
    return this.prisma.legalEntityChangeLine.update({ where: { id: lineId }, data });
  }

  @Delete('legal-entity-changes/:id/lines/:lineId')
  @Need('legal.entities')
  async removeLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string) {
    await this.open(id);
    const r = await this.prisma.legalEntityChangeLine.deleteMany({ where: { id: lineId, changeId: id } });
    if (!r.count) throw new NotFoundException('Không tìm thấy dòng thay đổi.');
    return { ok: true };
  }

  /** §5.3 «Xác nhận dữ liệu»: the head of Pháp chế approves the before/after and the effective date through the matrix. */
  @Post('legal-entity-changes/:id/submit')
  @HttpCode(200)
  @Need('legal.entities')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Body(body(SubmitDto)) dto: SubmitDto, @Req() req: AuthedRequest) {
    const c = await this.open(id);
    if (c.filing ? c.status !== 'RESULT' : c.status !== 'DRAFT') throw new ConflictException(c.filing ? 'Hồ sơ chưa có kết quả từ cơ quan đăng ký.' : 'Hồ sơ không còn ở dự thảo.');
    const lines = await this.prisma.legalEntityChangeLine.count({ where: { changeId: id } });
    if (!lines) throw new BadRequestException('Thêm ít nhất một thông tin thay đổi trước khi trình.');
    const approval = await this.approvals.submit({
      ruleCode: ENTITY_CHANGE_RULE, docRef: c.code, title: `${c.code} ${c.entityCode}: ${c.title} (hiệu lực ${vnDate(dto.effectiveOn)})`.slice(0, 300), amount: 0, link: link(c), createdById: req.auth.sub, payload: { id },
    });
    const saved = await this.prisma.legalEntityChange.update({
      where: { id }, data: { status: 'CONFIRMING', effectiveOn: new Date(dto.effectiveOn), approvalId: approval.id, returnNote: '', log: [...(c.log as Prisma.JsonArray), this.entry(c.status, 'CONFIRMING', '', req.auth.sub)] },
    });
    return { ...this.changeRow(saved), approvalId: approval.id };
  }

  /** Writes the approved lines as new versions from the effective date; nothing already on the record is changed. */
  private async apply(c: LegalEntityChange, byId: string) {
    const eff = day(c.effectiveOn)!;
    const lines = await this.prisma.legalEntityChangeLine.findMany({ where: { changeId: c.id }, orderBy: { createdAt: 'asc' } });
    const held = asOf((await this.prisma.legalEntityVersion.findMany({ where: { entityCode: c.entityCode, kind: 'PROFILE' } })).map(asV), eff);
    const rows: Prisma.LegalEntityVersionCreateManyInput[] = [];
    const base = { entityCode: c.entityCode, validFrom: new Date(eff), changeId: c.id, createdById: byId };
    const profile = lines.filter((l) => l.kind === 'PROFILE');
    if (profile.length) {
      const data = { ...(held[0]?.data ?? {}), ...Object.fromEntries(profile.map((l) => [l.field!, l.after])) };
      const proofs = [...new Set(profile.map((l) => l.proofSource))];
      rows.push({ ...base, kind: 'PROFILE', key: 'PROFILE', data: data as Prisma.InputJsonValue, proofSource: proofs.join(','), proofFileId: profile.find((l) => l.proofFileId)?.proofFileId ?? null, proofNote: profile.map((l) => l.proofNote).filter(Boolean).join('; ') });
    }
    for (const l of lines.filter((x) => x.kind !== 'PROFILE')) {
      rows.push({ ...base, kind: l.kind, key: l.key, data: (l.action === 'END' ? l.before : l.after) as Prisma.InputJsonValue, ended: l.action === 'END', proofSource: l.proofSource, proofFileId: l.proofFileId, proofNote: l.proofNote });
    }
    await this.prisma.$transaction([
      this.prisma.legalEntityVersion.createMany({ data: rows }),
      this.prisma.legalEntityChange.update({ where: { id: c.id }, data: { status: 'APPLIED', appliedAt: new Date(), log: [...(c.log as Prisma.JsonArray), this.entry('CONFIRMING', 'APPLIED', '', byId)] } }),
    ]);
    await this.notifications.notify([c.createdById], { title: `Đã cập nhật pháp nhân ${c.entityCode}: ${c.title}`.slice(0, 200), body: `Hiệu lực từ ${vnDate(eff)}.`, link: link(c) });
  }

  /** A confirmation refused or withdrawn sends the request back to where it was, with the head's reason. */
  private async catchUp() {
    const waiting = await this.prisma.legalEntityChange.findMany({ where: { status: 'CONFIRMING' } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) {
      if (!w.approvalId || !gone.has(w.approvalId)) continue;
      const refused = await this.prisma.approvalStep.findFirst({ where: { requestId: w.approvalId, status: 'REJECTED' }, select: { note: true, decidedById: true } });
      const back = w.filing ? 'RESULT' : 'DRAFT';
      await this.prisma.legalEntityChange.update({ where: { id: w.id }, data: { status: back, approvalId: null, effectiveOn: null, returnNote: refused?.note ?? '', log: [...(w.log as Prisma.JsonArray), this.entry('CONFIRMING', back, refused?.note ?? '', refused?.decidedById ?? w.createdById)] } });
      await this.notifications.notify([w.createdById], { title: `Thay đổi pháp nhân bị trả lại: ${w.code}`, body: refused?.note ?? '', link: link(w) });
    }
  }

  private async line(c: LegalEntityChange, dto: LineDto, auth: AccessClaims) {
    const proof = { proofSource: dto.proofSource, proofFileId: dto.proofFileId || null, proofNote: dto.proofNote ?? '' };
    if (proof.proofFileId && !(await this.prisma.storedFile.findFirst({ where: { id: proof.proofFileId, ownerType: 'legalentitychange', ownerId: c.id, deletedAt: null } }))) {
      throw new BadRequestException('Tệp chứng minh phải là tệp đính kèm của hồ sơ này.');
    }
    if (dto.kind === 'MEMBER' && !can(auth, 'legal.owners')) throw new BadRequestException('Bạn không được xem, sửa thông tin thành viên, cổ đông.');
    const held = asOf((await this.prisma.legalEntityVersion.findMany({ where: { entityCode: c.entityCode, kind: dto.kind } })).map(asV), today());
    if (dto.kind === 'PROFILE') {
      if (dto.action !== 'SET') throw new BadRequestException('Thông tin doanh nghiệp chỉ sửa từng trường.');
      const value = dto.value ?? '';
      const bad = badProfileValue(dto.field ?? '', value);
      if (bad) throw new BadRequestException(bad);
      return { kind: dto.kind, key: 'PROFILE', action: 'SET', field: dto.field!, before: (held[0]?.data[dto.field!] ?? null) as Prisma.InputJsonValue, after: value, ...proof };
    }
    if (dto.action === 'SET') throw new BadRequestException('Chọn thêm, sửa hoặc thôi.');
    const cur = dto.action === 'ADD' ? null : held.find((v) => v.key === dto.key);
    if (dto.action !== 'ADD' && !cur) throw new BadRequestException(dto.kind === 'OFFICER' ? 'Chọn người quản lý đang có trên hồ sơ.' : 'Chọn thành viên đang có trên hồ sơ.');
    if (dto.action === 'END') return { kind: dto.kind, key: cur!.key, action: 'END', field: null, before: cur!.data as Prisma.InputJsonValue, after: Prisma.DbNull, ...proof };
    if (!dto.name) throw new BadRequestException('Ghi họ tên.');
    const after: Data = dto.kind === 'OFFICER'
      ? { role: dto.role, name: dto.name, userId: dto.userId || null, title: dto.title ?? '', idNumber: dto.idNumber ?? '', termTo: dto.termTo || null, decision: dto.decision ?? '', decisionOn: dto.decisionOn || null }
      : { memberKind: dto.memberKind ?? 'PERSON', name: dto.name, idNumber: dto.idNumber ?? '', capital: dto.capital || null, pct: dto.pct ?? null, shares: dto.shares || null };
    if (dto.kind === 'OFFICER' && !dto.role) throw new BadRequestException('Chọn chức vụ.');
    if (dto.kind === 'OFFICER' && dto.userId && !(await this.prisma.user.findUnique({ where: { id: dto.userId } }))) throw new BadRequestException('Không tìm thấy tài khoản.');
    // Someone without legal.owners editing an officer keeps the ID number already on file.
    if (cur && !can(auth, 'legal.owners') && dto.idNumber === undefined) after.idNumber = cur.data.idNumber ?? '';
    return { kind: dto.kind, key: cur?.key ?? dto.key ?? randomUUID(), action: dto.action, field: null, before: cur ? (cur.data as Prisma.InputJsonValue) : Prisma.DbNull, after: after as Prisma.InputJsonValue, ...proof };
  }

  private changeRow(c: LegalEntityChange) {
    return {
      id: c.id, code: c.code, entityCode: c.entityCode, title: c.title, types: c.types, typeLabels: c.types.map((x) => CHANGE_TYPES[x] ?? x), filing: c.filing,
      status: c.status, statusLabel: CHANGE_STATUS[c.status], filedOn: day(c.filedOn), resultOn: day(c.resultOn), effectiveOn: day(c.effectiveOn), appliedAt: c.appliedAt, createdAt: c.createdAt, approvalId: c.approvalId,
    };
  }

  private entry(from: string | null, to: string, note: string, by: string) {
    return { from, to, note, at: new Date().toISOString(), by };
  }

  private async find(id: string) {
    const c = await this.prisma.legalEntityChange.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy hồ sơ thay đổi.');
    return c;
  }

  private async open(id: string) {
    const c = await this.find(id);
    if (!OPEN.includes(c.status)) throw new ConflictException(`Hồ sơ đang «${CHANGE_STATUS[c.status]}», không sửa được nữa.`);
    return c;
  }

  private async names(ids: (string | null)[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
