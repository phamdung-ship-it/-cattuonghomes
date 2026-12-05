import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { Prisma, type LegalRecord } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { plusDays } from './calendar';
import { legalSetting, today } from './common';
import { CONDITION_STATUS, conditionState, EVIDENCE_RESULT, evidenceFacts, EXPIRY, expiryOf, LICENCE_TYPES, liveEvidence, statusBlock } from './licences';
import { RECORD_KINDS } from './records.controller';

const HEAD = 'HOME-ADM-01';
const date = (v: string | null | undefined) => (v ? new Date(v) : null);

class LicenceDto {
  @IsIn(Object.keys(RECORD_KINDS)) kind!: string;
  @IsOptional() @IsIn(Object.keys(LICENCE_TYPES)) licenceType?: string | null;
  @Transform(trim) @IsString() @Length(2, 300) name!: string;
  @IsOptional() @IsString() entityCode?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) number?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) expiresOn?: string | null;
  @IsOptional() @IsString() @Length(1, 40) ownerSeat?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) keeper?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) conditionsText?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class RevokeDto {
  @IsDateString({ strict: true }) revokedOn!: string;
}

class ConditionDto {
  /** Taken from the shared catalogue: its title, kind, evidence and basis are copied, the fields below may be left out. */
  @IsOptional() @IsUUID() defId?: string | null;
  @ValidateIf((o: ConditionDto) => !o.defId) @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @ValidateIf((o: ConditionDto) => !o.defId) @IsIn(['MANDATORY', 'INTERNAL']) kind!: string;
  @ValidateIf((o: ConditionDto) => !o.defId) @Transform(lines) @IsString() @Length(2, 1000) evidenceRequired!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsOptional() @IsDateString({ strict: true }) nextReviewOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

class ConditionDefDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsIn(['MANDATORY', 'INTERNAL']) kind!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsIn(Object.keys(LICENCE_TYPES), { each: true }) licenceTypes?: string[];
  @Transform(lines) @IsString() @Length(2, 1000) evidenceRequired!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) basis?: string;
  @IsOptional() @IsInt() @Min(1) @Max(120) reviewMonths?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class StatusDto {
  @IsIn(Object.keys(CONDITION_STATUS)) status!: string;
}

class EvidenceDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) description?: string;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
  /** A personal certificate of the register; its own validity then applies. */
  @IsOptional() @IsUUID() certificateId?: string | null;
}

class CheckDto {
  @IsIn(['VALID', 'INVALID']) result!: 'VALID' | 'INVALID';
}

const CERT = { validTo: true, verifiedAt: true } as const;
const facts = (e: { result: string; validTo: Date | null; certificate: { validTo: Date | null; verifiedAt: Date | null } | null }) =>
  evidenceFacts(e.result, day(e.validTo), e.certificate && { validTo: day(e.certificate.validTo), verified: !!e.certificate.verifiedAt });

/**
 * CTG One SCR-P04-04 «Giấy phép & điều kiện»: the licences with their type, validity and the conditions they must keep
 * meeting. A condition is «Đáp ứng» only with evidence a person checked valid and still in force (KT10); a licence is
 * relied on once the head of Pháp chế has verified it against the original.
 */
@Controller('legal/licences')
@Need('legal.view')
export class LegalLicencesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const t = today();
    const s = await legalSetting(this.prisma);
    const [rows, files, entities, seats] = await Promise.all([
      this.prisma.legalRecord.findMany({ include: { conditions: { include: { evidence: { select: { result: true, validTo: true, certificate: { select: CERT } } } } } }, orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }] }),
      this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'legalrecord', latest: true }, _count: { _all: true } }),
      this.prisma.legalEntity.findMany({ select: { code: true, name: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
    ]);
    const fileCount = new Map(files.map((f) => [f.ownerId, f._count._all]));
    const entity = new Map(entities.map((e) => [e.code, e.name]));
    const seat = new Map(seats.map((p) => [p.code, p.title]));
    return {
      canEdit: can(req.auth, 'legal.records'), canVerify: req.auth.positions.includes(HEAD) || !!req.auth.admin,
      kinds: RECORD_KINDS, types: LICENCE_TYPES, expiry: EXPIRY, conditionStatus: CONDITION_STATUS, entities: entities.map((e) => ({ value: e.code, label: `${e.code} – ${e.name}` })),
      items: rows.map(({ conditions, ...r }) => {
        const states = conditions.map((c) => conditionState(c.status, c.evidence.map(facts), t));
        return {
          ...r, issuedOn: day(r.issuedOn), validFrom: day(r.validFrom), expiresOn: day(r.expiresOn), revokedOn: day(r.revokedOn),
          kindLabel: RECORD_KINDS[r.kind] ?? r.kind, typeLabel: r.licenceType ? LICENCE_TYPES[r.licenceType] : null, entity: r.entityCode ? entity.get(r.entityCode) ?? r.entityCode : null, owner: seat.get(r.ownerSeat) ?? r.ownerSeat,
          expiry: expiryOf(day(r.expiresOn), r.revoked, t, s.noticeDays, plusDays), files: fileCount.get(r.id) ?? 0, verified: !!r.verifiedAt,
          conditions: conditions.length, notMet: states.filter((x) => x === 'NOT_MET' || x === 'EVIDENCE_EXPIRED').length, unassessed: states.filter((x) => x === 'UNASSESSED').length,
        };
      }),
    };
  }

  /** The licence with its conditions and their evidence. */
  @Get(':id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.legalRecord.findUnique({ where: { id }, include: { conditions: { orderBy: { createdAt: 'asc' }, include: { def: { select: { code: true } }, evidence: { orderBy: { createdAt: 'desc' }, include: { certificate: { select: { ...CERT, code: true, holderName: true, certType: true, certNo: true } } } } } } } });
    if (!r) throw new NotFoundException('Không tìm thấy giấy phép.');
    const t = today();
    const s = await legalSetting(this.prisma);
    const evidenceIds = r.conditions.flatMap((c) => c.evidence.map((e) => e.id));
    const [files, users] = await Promise.all([
      this.prisma.storedFile.findMany({ where: { ownerType: 'legalevidence', latest: true, ownerId: { in: evidenceIds } }, select: { id: true, name: true, ownerId: true } }),
      this.prisma.user.findMany({ where: { id: { in: [r.verifiedById, ...r.conditions.flatMap((c) => c.evidence.flatMap((e) => [e.checkedById, e.createdById]))].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    const legal = can(req.auth, 'legal.records');
    return {
      ...r, issuedOn: day(r.issuedOn), validFrom: day(r.validFrom), expiresOn: day(r.expiresOn), revokedOn: day(r.revokedOn),
      kindLabel: RECORD_KINDS[r.kind] ?? r.kind, typeLabel: r.licenceType ? LICENCE_TYPES[r.licenceType] : null, expiry: expiryOf(day(r.expiresOn), r.revoked, t, s.noticeDays, plusDays), verifiedBy: r.verifiedById ? name.get(r.verifiedById) ?? '' : null,
      conditions: r.conditions.map((c) => {
        const ev = c.evidence.map((e) => ({ ...e, ...facts(e), certificate: e.certificate && { ...e.certificate, validTo: day(e.certificate.validTo), verified: !!e.certificate.verifiedAt }, resultLabel: EVIDENCE_RESULT[facts(e).result], live: liveEvidence([facts(e)], t), by: name.get(e.createdById) ?? '', checkedBy: e.checkedById ? name.get(e.checkedById) ?? '' : null, files: files.filter((f) => f.ownerId === e.id) }));
        const state = conditionState(c.status, ev, t);
        return { ...c, nextReviewOn: day(c.nextReviewOn), state, stateLabel: CONDITION_STATUS[state], evidence: ev };
      }),
      pending: r.pendingVersion, history: ((r.history as { versionNo: number; at: string }[]) ?? []).map((h) => ({ versionNo: h.versionNo, at: h.at })),
      can: { edit: legal && !r.revoked, verify: (req.auth.positions.includes(HEAD) || !!req.auth.admin) && (!r.verifiedAt || !!r.pendingVersion) && !r.revoked, discard: legal && !!r.pendingVersion, revoke: legal && !r.revoked, conditions: legal && !r.revoked },
    };
  }

  @Post()
  @Need('legal.records')
  async create(@Body(body(LicenceDto)) dto: LicenceDto, @Req() req: AuthedRequest) {
    const head = req.auth.positions.includes(HEAD);
    const r = await this.prisma.legalRecord
      .create({ data: { ...this.data(dto), code: await nextCode(this.prisma.legalRecord as never, 'GP'), ...(head && { verifiedAt: new Date(), verifiedById: req.auth.sub }) } })
      .catch((e) => friendlyWriteError(e));
    return { id: r.id };
  }

  /** A change to a verified licence is checked again, unless the head of Pháp chế made it. */
  @Patch(':id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LicenceDto)) dto: LicenceDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.revoked) throw new ConflictException('Giấy phép đã thu hồi, không sửa được.');
    const head = req.auth.positions.includes(HEAD) || !!req.auth.admin;
    // CTG One versions: a verified licence stays as verified; the change is the next version, verified on its own.
    if (cur.verifiedAt && !head) {
      await this.prisma.legalRecord.update({ where: { id }, data: { pendingVersion: { ...dto, by: req.auth.sub, at: new Date().toISOString() } as never } });
      return { id, pending: true };
    }
    await this.apply(cur, dto, head ? req.auth.sub : null);
    return { id };
  }

  /** «Xác minh»: a first verification, or the waiting version applied over the verified one. */
  @Post(':id/verify')
  @HttpCode(200)
  @Need('legal.records')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    if (!req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Chỉ Trưởng phòng Hành chính – Tổng hợp xác minh giấy phép.');
    const cur = await this.find(id);
    if (cur.pendingVersion) {
      const { by, at: _at, ...dto } = cur.pendingVersion as unknown as LicenceDto & { by: string; at: string };
      if (by === req.auth.sub) throw new ForbiddenException('Người soạn phiên bản không tự xác minh.');
      await this.apply(cur, (await body(LicenceDto).transform(dto, { type: 'body', metatype: LicenceDto })) as LicenceDto, req.auth.sub);
      return { ok: true };
    }
    if (cur.verifiedAt) throw new ConflictException('Giấy phép đã được xác minh.');
    await this.prisma.legalRecord.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: req.auth.sub } });
    return { ok: true };
  }

  @Post(':id/version/discard')
  @HttpCode(200)
  @Need('legal.records')
  async discard(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.legalRecord.update({ where: { id }, data: { pendingVersion: Prisma.DbNull } });
    return { ok: true };
  }

  /** Writes a version; when it replaces a verified one, the old content goes to the history and the new one is verified by `by`. */
  private async apply(cur: LegalRecord, dto: LicenceDto, by: string | null) {
    const { history, pendingVersion: _p, ...snapshot } = cur;
    const replaces = !!cur.verifiedAt;
    await this.prisma.legalRecord.update({
      where: { id: cur.id },
      data: {
        ...this.data(dto), pendingVersion: Prisma.DbNull,
        ...(replaces ? { versionNo: cur.versionNo + 1, history: [...(history as unknown[]), { versionNo: cur.versionNo, at: new Date().toISOString(), by, content: snapshot }] as never } : {}),
        ...(by ? { verifiedAt: new Date(), verifiedById: by } : { verifiedAt: null, verifiedById: null }),
      },
    }).catch((e) => friendlyWriteError(e));
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Need('legal.records')
  async revoke(@Param('id', ParseUUIDPipe) id: string, @Body(body(RevokeDto)) dto: RevokeDto) {
    const cur = await this.find(id);
    if (cur.revoked) throw new ConflictException('Giấy phép đã thu hồi.');
    await this.prisma.legalRecord.update({ where: { id }, data: { revoked: true, revokedOn: new Date(dto.revokedOn) } });
    return { ok: true };
  }

  @Post(':id/conditions')
  @Need('legal.records')
  async addCondition(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConditionDto)) dto: ConditionDto) {
    const r = await this.find(id);
    const def = dto.defId ? await this.prisma.legalConditionDef.findUnique({ where: { id: dto.defId } }) : null;
    if (dto.defId && (!def || !def.active)) throw new BadRequestException('Không tìm thấy điều kiện trong danh mục, hoặc điều kiện đã ngưng dùng.');
    if (def?.licenceTypes.length && (!r.licenceType || !def.licenceTypes.includes(r.licenceType))) throw new BadRequestException('Điều kiện trong danh mục không dùng cho loại giấy phép này.');
    if (def && (await this.prisma.legalCondition.count({ where: { recordId: id, defId: def.id } }))) throw new ConflictException('Giấy phép đã có điều kiện này.');
    const review = dto.nextReviewOn ?? (def?.reviewMonths ? addMonths(today(), def.reviewMonths) : null);
    const c = await this.prisma.legalCondition.create({
      data: def
        ? { recordId: id, defId: def.id, title: def.title, kind: def.kind, evidenceRequired: def.evidenceRequired, basis: def.basis, note: dto.note ?? '', nextReviewOn: date(review) }
        : { recordId: id, title: dto.title, kind: dto.kind, evidenceRequired: dto.evidenceRequired, basis: dto.basis ?? '', note: dto.note ?? '', nextReviewOn: date(review) },
    });
    return { id: c.id };
  }

  @Delete('conditions/:cid')
  @Need('legal.records')
  async removeCondition(@Param('cid', ParseUUIDPipe) cid: string) {
    if (await this.prisma.legalConditionEvidence.count({ where: { conditionId: cid } })) throw new ConflictException('Điều kiện đã có bằng chứng, không xoá được; đặt «Không áp dụng».');
    await this.prisma.legalCondition.delete({ where: { id: cid } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** «Đặt trạng thái»: «Đáp ứng» only with valid, checked, unexpired evidence. */
  @Post('conditions/:cid/status')
  @HttpCode(200)
  @Need('legal.records')
  async setStatus(@Param('cid', ParseUUIDPipe) cid: string, @Body(body(StatusDto)) dto: StatusDto) {
    const c = await this.prisma.legalCondition.findUnique({ where: { id: cid }, include: { evidence: { select: { result: true, validTo: true, certificate: { select: CERT } } } } });
    if (!c) throw new NotFoundException('Không tìm thấy điều kiện.');
    const block = statusBlock(dto.status, c.evidence.map(facts), today());
    if (block) throw new BadRequestException(block);
    await this.prisma.legalCondition.update({ where: { id: cid }, data: { status: dto.status } });
    return { ok: true };
  }

  /** «Nộp bằng chứng»: waits for a check; it does not make the condition «Đáp ứng» by itself. */
  @Post('conditions/:cid/evidence')
  @Need('legal.records')
  async addEvidence(@Param('cid', ParseUUIDPipe) cid: string, @Body(body(EvidenceDto)) dto: EvidenceDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.legalCondition.count({ where: { id: cid } }))) throw new NotFoundException('Không tìm thấy điều kiện.');
    const cert = dto.certificateId ? await this.prisma.personalCertificate.findUnique({ where: { id: dto.certificateId } }) : null;
    if (dto.certificateId && !cert) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    if (cert?.validTo && day(cert.validTo)! < today()) throw new BadRequestException('Chứng chỉ đã hết hạn, không dùng làm bằng chứng được.');
    const description = dto.description?.trim() || (cert ? `${cert.certType}${cert.certNo ? ` số ${cert.certNo}` : ''} — ${cert.holderName}` : '');
    if (description.length < 2) throw new BadRequestException('Ghi mô tả bằng chứng.');
    const e = await this.prisma.legalConditionEvidence.create({ data: { conditionId: cid, description, validTo: cert ? cert.validTo : date(dto.validTo), certificateId: cert?.id ?? null, createdById: req.auth.sub } });
    return { id: e.id };
  }

  /** «Hợp lệ» / «Không hợp lệ», by someone other than the person who filed it. */
  @Post('evidence/:eid/check')
  @HttpCode(200)
  @Need('legal.records')
  async check(@Param('eid', ParseUUIDPipe) eid: string, @Body(body(CheckDto)) dto: CheckDto, @Req() req: AuthedRequest) {
    const e = await this.prisma.legalConditionEvidence.findUnique({ where: { id: eid } });
    if (!e) throw new NotFoundException('Không tìm thấy bằng chứng.');
    if (e.result !== 'UNCHECKED') throw new ConflictException('Bằng chứng đã được kiểm.');
    if (dto.result === 'VALID' && e.certificateId && !(await this.prisma.personalCertificate.count({ where: { id: e.certificateId, verifiedAt: { not: null } } }))) throw new ConflictException('Chứng chỉ chưa được xác minh ở sổ Chứng chỉ cá nhân.');
    if (e.createdById === req.auth.sub && !req.auth.positions.includes(HEAD) && !req.auth.admin) throw new ForbiddenException('Người nộp bằng chứng không tự kiểm.');
    await this.prisma.legalConditionEvidence.update({ where: { id: eid }, data: { result: dto.result, checkedById: req.auth.sub, checkedAt: new Date() } });
    return { ok: true };
  }

  private data(dto: LicenceDto) {
    return {
      ...dto, licenceType: dto.licenceType || null, entityCode: dto.entityCode || null, issuedOn: date(dto.issuedOn), validFrom: date(dto.validFrom), expiresOn: date(dto.expiresOn), conditionsText: dto.conditionsText ?? '',
    };
  }

  private async find(id: string) {
    const r = await this.prisma.legalRecord.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy giấy phép.');
    return r;
  }
}


/** yyyy-mm-dd plus whole months, clamped to the month's last day. */
export function addMonths(d: string, months: number): string {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(dd, last))).toISOString().slice(0, 10);
}

/** CTG One business_condition: the shared catalogue of conditions, picked onto each licence that must meet them. */
@Controller('legal/condition-catalogue')
@Need('legal.view')
export class LegalConditionCatalogueController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Loaded whole: a catalogue of a few dozen conditions. */
  @Get()
  async list(@Req() req: AuthedRequest) {
    const rows = await this.prisma.legalConditionDef.findMany({ orderBy: [{ active: 'desc' }, { code: 'asc' }], include: { _count: { select: { conditions: true } } } });
    return { canEdit: can(req.auth, 'legal.records'), types: LICENCE_TYPES, items: rows.map(({ _count, ...d }) => ({ ...d, used: _count.conditions, typeLabels: d.licenceTypes.map((t) => LICENCE_TYPES[t] ?? t) })) };
  }

  @Post()
  @Need('legal.records')
  async create(@Body(body(ConditionDefDto)) dto: ConditionDefDto) {
    return this.prisma.legalConditionDef.create({ data: { ...this.data(dto), code: await nextCode(this.prisma.legalConditionDef, 'DK') } }).catch((e) => friendlyWriteError(e));
  }

  /** Licences already carrying the condition keep their copy; the edit applies to licences it is picked onto from now. */
  @Patch(':id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConditionDefDto)) dto: ConditionDefDto) {
    return this.prisma.legalConditionDef.update({ where: { id }, data: this.data(dto) }).catch((e) => friendlyWriteError(e));
  }

  @Delete(':id')
  @Need('legal.records')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    if (await this.prisma.legalCondition.count({ where: { defId: id } })) throw new ConflictException('Điều kiện đã gắn vào giấy phép, không xoá được; bỏ chọn «Đang dùng» để ngưng dùng.');
    await this.prisma.legalConditionDef.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private data(dto: ConditionDefDto) {
    return { title: dto.title, kind: dto.kind, licenceTypes: dto.licenceTypes ?? [], evidenceRequired: dto.evidenceRequired, basis: dto.basis ?? '', reviewMonths: dto.reviewMonths ?? null, ...(dto.active !== undefined && { active: dto.active }) };
  }
}
