import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, Length, Min, ValidateNested } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { boolParam, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { Prisma, type ProjectDocument, type RegisterApproval } from '../generated/prisma/client';
import { PHASE_CODES } from '../legal-plan/rules';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { COPY_KINDS, DOC_STATUSES, FIELD_LABELS, LINK_KINDS, LINK_ROLES, nextRegisterCode, RELIABILITY } from './register';

export const REGISTER_OWNER = 'register';

const APPROVALS: RegisterApproval[] = ['DRAFT', 'PENDING', 'APPROVED', 'RETURNED', 'CANCELLED'];
// Values that hold commas themselves come encoded one by one.
const many = (v: string) => v.split(',').map((x) => decodeURIComponent(x));
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);

class DocFields {
  // free text: checked against the document_type table in mustType.
  @IsOptional() @IsString() @Length(1, 40) docType?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) number?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) receivedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) issuer?: string;
  @IsOptional() @IsBoolean() issuerTemp?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) signerTitle?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 2000) summary?: string;
  @IsOptional() @IsIn(DOC_STATUSES) docStatus?: string;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
  @IsOptional() @IsIn(PHASE_CODES) phase?: string | null;
  @IsOptional() @IsString() @Length(0, 40) procedureCode?: string | null;
  @IsOptional() @IsNumber() @Min(0) faceValue?: number | null;
  @IsOptional() @IsIn(Object.keys(COPY_KINDS)) copyKind?: string;
  @IsOptional() @IsBoolean() unsigned?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) paperLocation?: string;
  @IsOptional() @IsBoolean() legalRegister?: boolean;
  @IsOptional() @IsIn(Object.keys(RELIABILITY)) reliability?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
  // free text: where the record came from, in the source's words.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) source?: string;
}
class NewDoc extends DocFields {
  // free text: checked against the document_type table in mustType.
  @IsString() @Length(1, 40) declare docType: string;
  @Transform(trim) @IsString() @Length(1, 2000) declare summary: string;
}
class NoteDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class BasisLine {
  @Transform(trim) @IsString() @Length(1, 100) lawNumber!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) article?: string;
  @IsOptional() @IsBoolean() exception?: boolean;
}
class BasesDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => BasisLine) bases!: BasisLine[];
}
class LinkDto {
  @IsIn(Object.keys(LINK_KINDS)) targetKind!: string;
  @Transform(trim) @IsString() @Length(1, 500) label!: string;
  @IsIn(Object.keys(LINK_ROLES)) role!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

type Row = ProjectDocument & { type: { name: string } };

/** SCR-CM-11 «Sổ văn bản dự án»: every document of the project, its scan, the laws it cites and what it stands behind. */
@Controller('projects/:project/register')
export class RegisterController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Param('project') project: string, @Query() q: ListQuery, @Req() req: AuthedRequest) {
    const withFile = await this.withFile(project);
    const today = vnDay(new Date());
    const expired = await this.expiredIds(project);
    const hasFile = boolParam(q.hasFile);
    const approval = listParam(q.approval, APPROVALS);
    const indexed = await this.indexed(project);
    // «Cờ»: what the row's badges say, each a condition on the record.
    const flagWhere: Record<string, Prisma.ProjectDocumentWhereInput> = {
      EXPIRED_BASIS: { id: { in: [...expired] } }, UNSIGNED: { unsigned: true }, ISSUER_TEMP: { issuerTemp: true }, NO_COPY: { copyKind: 'CHUA_CO' },
      LOW_RELIABILITY: { reliability: { in: Object.entries(RELIABILITY).filter(([, r]) => r.warn).map(([k]) => k) } },
    };
    const flags = q.flag?.split(',').filter((f) => f in flagWhere);
    const indexWanted = q.indexed?.split(',');
    const where: Prisma.ProjectDocumentWhereInput = {
      AND: [
        ...(flags?.length ? [{ OR: flags.map((f) => flagWhere[f]!) }] : []),
        ...(q.copyKind ? [{ copyKind: { in: q.copyKind.split(',') } }] : []),
        ...(indexWanted?.length === 1 ? [{ id: { [indexWanted[0] === 'true' ? 'in' : 'notIn']: [...indexed].filter(([, st]) => st === 'LOADED').map(([id]) => id) } }] : []),
      ],
      projectCode: project, current: true, ...searchWhere(q.q),
      ...(q.docType ? { docType: { in: q.docType.split(',') } } : {}),
      ...(q.docStatus ? { docStatus: { in: many(q.docStatus) } } : {}),
      ...(q.issuer ? { issuer: { in: many(q.issuer) } } : {}),
      ...(q.phase ? { phase: { in: q.phase.split(',') } } : {}),
      approval: approval ? { in: approval } : { not: 'CANCELLED' },
      ...(q.reliability ? { reliability: { in: q.reliability.split(',') } } : {}),
      ...(hasFile === undefined ? {} : hasFile ? { id: { in: [...withFile] } } : { id: { notIn: [...withFile] } }),
      ...(boolParam(q.unsigned) ? { unsigned: true } : {}),
      ...(boolParam(q.legalRegister) === undefined ? {} : { legalRegister: boolParam(q.legalRegister) }),
      ...(q.addedFrom && /^\d{4}-\d{2}-\d{2}$/.test(q.addedFrom) ? { createdAt: { gte: new Date(`${q.addedFrom}T00:00:00+07:00`) } } : {}),
    };
    const sortable = ['issuedOn?', 'createdAt', 'number', 'code'];
    const all = q.all === '1';
    const [page, counted] = await Promise.all([
      paged(this.prisma.projectDocument.findMany({ where, include: { type: { select: { name: true } }, links: { where: { targetKind: 'REQUIRED_DOC' }, select: { label: true } } }, ...pageArgs(q, sortable, 'issuedOn:asc', 'code'), ...(all ? { skip: 0, take: 10_000 } : {}) }), this.prisma.projectDocument.count({ where })),
      // The legal register's cards count that register only.
      this.prisma.projectDocument.findMany({ where: { projectCode: project, current: true, approval: { not: 'CANCELLED' }, ...(boolParam(q.legalRegister) && { legalRegister: true }) }, select: { id: true, approval: true, unsigned: true, issuer: true, copyKind: true } }),
    ]);
    const canSeeValue = can(req.auth, 'pm.contracts.view', 'pm.legal', 'pm.legal.view', 'fin.view');
    return {
      ...page,
      items: (page.items as (Row & { links: { label: string }[] })[]).map((d) => ({
        ...this.row(d, withFile.has(d.id), expired.has(d.id), canSeeValue),
        validFrom: day(d.validFrom), validTo: day(d.validTo), copyKind: d.copyKind, paperLocation: d.paperLocation, requiredLines: d.links.map((l) => l.label), indexStatus: indexed.get(d.id) ?? null,
      })),
      cards: {
        total: counted.length,
        approved: counted.filter((d) => d.approval === 'APPROVED').length,
        withFile: counted.filter((d) => withFile.has(d.id)).length,
        unsignedWithFile: counted.filter((d) => d.unsigned && withFile.has(d.id)).length,
        expiredBasis: counted.filter((d) => expired.has(d.id)).length,
        noCopy: counted.filter((d) => d.copyKind === 'CHUA_CO').length,
      },
      options: {
        docTypes: (await this.prisma.documentType.findMany({ orderBy: { sortOrder: 'asc' } })).map((t) => ({ value: t.code, label: t.name })),
        issuers: [...new Set(counted.map((d) => d.issuer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')),
      },
      today,
      canEdit: can(req.auth, 'pm.dossier', 'pm.legal'),
      canApprove: can(req.auth, 'pm.legal.approve'),
    };
  }

  @Get(':id')
  @UseGuards(AccessTokenGuard)
  async get(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.projectDocument.findFirst({ where: { id, projectCode: project }, include: { type: { select: { name: true } }, bases: true, links: true, changes: { orderBy: { at: 'desc' } } } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    const [versions, laws, withFile] = await Promise.all([
      this.prisma.projectDocument.findMany({ where: { rootId: d.rootId }, orderBy: { version: 'desc' }, select: { id: true, version: true, current: true, approval: true, number: true, issuedOn: true, docStatus: true, createdAt: true, decidedAt: true } }),
      this.prisma.lawDocument.findMany({ where: { number: { in: d.bases.map((b) => b.lawNumber) } }, select: { number: true, title: true, validTo: true } }),
      this.withFile(project),
    ]);
    const people = await this.names([d.createdById, d.submittedById, d.decidedById, ...d.changes.map((c) => c.byId)]);
    const law = new Map(laws.map((l) => [l.number, l]));
    const ref = day(d.issuedOn) ?? vnDay(new Date());
    const canEdit = can(req.auth, 'pm.dossier', 'pm.legal');
    const canApprove = can(req.auth, 'pm.legal.approve');
    const mine = d.createdById === req.auth.sub || d.submittedById === req.auth.sub;
    return {
      ...this.row(d, withFile.has(d.id), false, can(req.auth, 'pm.contracts.view', 'pm.legal', 'pm.legal.view', 'fin.view')),
      receivedOn: day(d.receivedOn), signerTitle: d.signerTitle, validFrom: day(d.validFrom), validTo: day(d.validTo), procedureCode: d.procedureCode,
      copyKind: d.copyKind, paperLocation: d.paperLocation, note: d.note, source: d.source, sourceFile: d.sourceFile, decisionNote: d.decisionNote,
      createdBy: d.createdById ? people.get(d.createdById) ?? null : null, submittedBy: d.submittedById ? people.get(d.submittedById) ?? null : null,
      decidedBy: d.decidedById ? people.get(d.decidedById) ?? null : null, decidedAt: d.decidedAt, updatedAt: d.updatedAt,
      bases: d.bases.map((b) => {
        const l = law.get(b.lawNumber);
        const validTo = day(l?.validTo ?? null);
        return { id: b.id, lawNumber: b.lawNumber, article: b.article, exception: b.exception, title: l?.title ?? null, valid: !validTo || validTo > ref, known: !!l };
      }),
      links: d.links.map((l) => ({ id: l.id, targetKind: l.targetKind, label: l.label, role: l.role, note: l.note })),
      changes: d.changes.map((c) => ({ id: c.id, field: FIELD_LABELS[c.field] ?? c.field, before: c.before, after: c.after, by: c.byId ? people.get(c.byId) ?? null : null, at: c.at })),
      versions: versions.map((v) => ({ ...v, issuedOn: day(v.issuedOn) })),
      canEdit: canEdit && (d.approval === 'DRAFT' || d.approval === 'RETURNED'),
      canSubmit: canEdit && (d.approval === 'DRAFT' || d.approval === 'RETURNED'),
      canDecide: canApprove && d.approval === 'PENDING' && !mine,
      canRevise: canEdit && d.approval === 'APPROVED' && d.current && !versions.some((v) => v.version > d.version),
      canCancel: (canApprove || (canEdit && d.approval !== 'APPROVED')) && d.approval !== 'CANCELLED',
      canDelete: canEdit && d.approval === 'DRAFT' && d.version === 1,
    };
  }

  @Post()
  @Need('pm.dossier', 'pm.legal')
  async create(@Param('project') project: string, @Body(body(NewDoc)) dto: NewDoc, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: project }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    await this.mustType(dto.docType);
    const id = randomUUID();
    const code = await this.nextCode(project);
    const data = this.data(dto);
    await this.prisma.projectDocument.create({ data: { ...data, id, rootId: id, projectCode: project, code, docType: dto.docType, summary: dto.summary, createdById: req.auth.sub, search: this.search({ code, ...dto }) } as never });
    return { id, code };
  }

  @Patch(':id')
  @Need('pm.dossier', 'pm.legal')
  async update(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(DocFields)) dto: DocFields, @Req() req: AuthedRequest) {
    const d = await this.must(project, id);
    if (d.approval !== 'DRAFT' && d.approval !== 'RETURNED') throw new ConflictException('Văn bản đã gửi kiểm tra hoặc đã duyệt. Bấm «Điều chỉnh» để lập phiên bản mới.');
    if (dto.docType) await this.mustType(dto.docType);
    const data = this.data(dto);
    const show = (v: unknown) => (v === null || v === undefined || v === '' ? null : v instanceof Date ? day(v) : typeof v === 'boolean' ? (v ? 'Có' : 'Không') : String(v));
    const changes = Object.entries(data).filter(([k, v]) => v !== undefined && show(v) !== show((d as Record<string, unknown>)[k])).map(([k, v]) => ({ documentId: id, field: k, before: show((d as Record<string, unknown>)[k]), after: show(v), byId: req.auth.sub }));
    await this.prisma.$transaction([
      this.prisma.projectDocument.update({ where: { id }, data: { ...data, search: this.search({ ...d, ...dto }) } as never }),
      this.prisma.projectDocumentChange.createMany({ data: changes }),
    ]);
    return { changed: changes.length };
  }

  @Delete(':id')
  @Need('pm.dossier', 'pm.legal')
  async remove(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string) {
    const d = await this.must(project, id);
    if (d.approval !== 'DRAFT' || d.version !== 1) throw new ConflictException('Chỉ xoá được văn bản còn nháp. Văn bản đã gửi hoặc đã duyệt thì bấm «Hủy».');
    if (await this.prisma.storedFile.count({ where: { ownerType: REGISTER_OWNER, ownerId: id, deletedAt: null } })) throw new ConflictException('Văn bản đã có tệp. Gỡ tệp trước khi xoá.');
    await this.prisma.projectDocument.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.dossier', 'pm.legal')
  async submit(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.must(project, id);
    if (d.approval !== 'DRAFT' && d.approval !== 'RETURNED') throw new ConflictException('Văn bản không ở trạng thái nháp hoặc trả lại.');
    await this.prisma.projectDocument.update({ where: { id }, data: { approval: 'PENDING', submittedById: req.auth.sub } });
    return { approval: 'PENDING' };
  }

  /** Approving a later version makes it the current one; the earlier version stays in the history. */
  @Post(':id/approve')
  @Need('pm.legal.approve')
  async approve(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const d = await this.must(project, id);
    if (d.approval !== 'PENDING') throw new ConflictException('Văn bản không chờ duyệt.');
    if (d.createdById === req.auth.sub || d.submittedById === req.auth.sub) throw new ForbiddenException('Người lập, người gửi không tự duyệt văn bản của mình.');
    await this.prisma.$transaction([
      this.prisma.projectDocument.updateMany({ where: { rootId: d.rootId, id: { not: id } }, data: { current: false } }),
      this.prisma.projectDocument.update({ where: { id }, data: { approval: 'APPROVED', current: true, decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note ?? '' } }),
    ]);
    return { approval: 'APPROVED' };
  }

  @Post(':id/return')
  @Need('pm.legal.approve')
  async giveBack(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const d = await this.must(project, id);
    if (d.approval !== 'PENDING') throw new ConflictException('Văn bản không chờ duyệt.');
    if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do trả lại.');
    await this.prisma.projectDocument.update({ where: { id }, data: { approval: 'RETURNED', decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note } });
    return { approval: 'RETURNED' };
  }

  @Post(':id/cancel')
  @Need('pm.dossier', 'pm.legal', 'pm.legal.approve')
  async cancel(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const d = await this.must(project, id);
    if (d.approval === 'CANCELLED') throw new ConflictException('Văn bản đã hủy.');
    if (d.approval === 'APPROVED' && !can(req.auth, 'pm.legal.approve')) throw new ForbiddenException('Văn bản đã duyệt chỉ người duyệt được hủy.');
    if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do hủy.');
    await this.prisma.projectDocument.update({ where: { id }, data: { approval: 'CANCELLED', decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: dto.note } });
    return { approval: 'CANCELLED' };
  }

  /** «Điều chỉnh»: a new draft version of an approved document; the approved one stays current until the new one is approved. */
  @Post(':id/revise')
  @Need('pm.dossier', 'pm.legal')
  async revise(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.projectDocument.findFirst({ where: { id, projectCode: project }, include: { bases: true, links: true } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    if (d.approval !== 'APPROVED' || !d.current) throw new ConflictException('Chỉ điều chỉnh phiên bản đang hiệu lực đã duyệt.');
    const last = await this.prisma.projectDocument.aggregate({ where: { rootId: d.rootId }, _max: { version: true } });
    if ((last._max.version ?? 0) > d.version) throw new ConflictException('Văn bản đã có phiên bản điều chỉnh đang soạn.');
    const { id: _id, createdAt: _c, updatedAt: _u, sourceId: _s, bases, links, ...rest } = d;
    const next = await this.prisma.projectDocument.create({
      data: {
        ...rest, version: d.version + 1, current: false, approval: 'DRAFT', submittedById: null, decidedById: null, decidedAt: null, decisionNote: '', createdById: req.auth.sub,
        bases: { create: bases.map((b) => ({ lawNumber: b.lawNumber, article: b.article, exception: b.exception })) },
        links: { create: links.map((l) => ({ targetKind: l.targetKind, label: l.label, role: l.role, note: l.note })) },
      } as never,
    });
    return { id: next.id, version: next.version };
  }

  @Put(':id/bases')
  @Need('pm.dossier', 'pm.legal')
  async setBases(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(BasesDto)) dto: BasesDto) {
    const d = await this.must(project, id);
    if (d.approval !== 'DRAFT' && d.approval !== 'RETURNED') throw new ConflictException('Văn bản đã gửi hoặc đã duyệt. Bấm «Điều chỉnh» để sửa căn cứ.');
    await this.prisma.$transaction([
      this.prisma.projectDocumentBasis.deleteMany({ where: { documentId: id } }),
      this.prisma.projectDocumentBasis.createMany({ data: dto.bases.map((b) => ({ documentId: id, lawNumber: b.lawNumber, article: b.article ?? '', exception: b.exception ?? false })) }),
    ]);
    return { ok: true };
  }

  @Post(':id/links')
  @Need('pm.dossier', 'pm.legal')
  async addLink(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Body(body(LinkDto)) dto: LinkDto) {
    await this.must(project, id);
    const l = await this.prisma.projectDocumentLink.create({ data: { documentId: id, targetKind: dto.targetKind, label: dto.label, role: dto.role, note: dto.note ?? '' } });
    return { id: l.id };
  }

  @Delete(':id/links/:linkId')
  @Need('pm.dossier', 'pm.legal')
  async removeLink(@Param('project') project: string, @Param('id', ParseUUIDPipe) id: string, @Param('linkId', ParseUUIDPipe) linkId: string) {
    await this.must(project, id);
    await this.prisma.projectDocumentLink.deleteMany({ where: { id: linkId, documentId: id } });
    return { ok: true };
  }

  private row(d: Row, hasFile: boolean, expiredBasis: boolean, canSeeValue: boolean) {
    return {
      id: d.id, code: d.code, version: d.version, current: d.current, number: d.number, issuedOn: day(d.issuedOn), createdAt: d.createdAt,
      docType: d.docType, docTypeName: d.type.name, issuer: d.issuer, issuerTemp: d.issuerTemp, summary: d.summary,
      faceValue: canSeeValue ? (d.faceValue === null ? null : Number(d.faceValue)) : undefined, docStatus: d.docStatus, phase: d.phase,
      hasFile, sourceFile: d.sourceFile, unsigned: d.unsigned, legalRegister: d.legalRegister, expiredBasis,
      reliability: d.reliability, approval: d.approval,
    };
  }

  private data(d: DocFields) {
    const { issuedOn, receivedOn, validFrom, validTo, faceValue, ...rest } = d;
    return { ...rest, issuedOn: date(issuedOn), receivedOn: date(receivedOn), validFrom: date(validFrom), validTo: date(validTo), faceValue: faceValue === undefined ? undefined : faceValue === null ? null : new Prisma.Decimal(faceValue) };
  }

  private search(d: { code?: string; number?: string; summary?: string; issuer?: string; signerTitle?: string; note?: string }) {
    return searchText(d.code, d.number, d.summary, d.issuer, d.signerTitle, d.note);
  }

  private async withFile(project: string) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`SELECT DISTINCT f.owner_id AS id FROM stored_file f JOIN project_document d ON d.id::text = f.owner_id WHERE f.owner_type = ${REGISTER_OWNER} AND f.latest AND f.deleted_at IS NULL AND d.project_code = ${project}`;
    return new Set(rows.map((r) => r.id));
  }

  /** «Chỉ mục Trợ lý»: how each document stands in the assistant's knowledge index (LOADED, INELIGIBLE, …), by document id. */
  private async indexed(project: string) {
    const rows = await this.prisma.aiKnowledgeSource.findMany({ where: { kind: 'PROJECT_DOC', projectCode: project }, select: { ref: true, status: true } });
    return new Map(rows.map((r) => [r.ref.replace(/^doc:/, ''), r.status]));
  }

  /** Documents citing a law no longer in force on the document's date, unless kept on purpose. */
  private async expiredIds(project: string) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT d.id::text AS id FROM project_document d JOIN project_document_basis b ON b.document_id = d.id JOIN law_document l ON l.number = b.law_number
       WHERE d.project_code = ${project} AND d.current AND NOT b.exception AND l.valid_to IS NOT NULL AND l.valid_to <= coalesce(d.issued_on, CURRENT_DATE)`;
    return new Set(rows.map((r) => r.id));
  }

  private nextCode(project: string) {
    return nextRegisterCode(this.prisma, project);
  }

  private async mustType(code: string) {
    if (!(await this.prisma.documentType.findUnique({ where: { code } }))) throw new BadRequestException('Không có loại văn bản này.');
  }

  private async must(project: string, id: string) {
    const d = await this.prisma.projectDocument.findFirst({ where: { id, projectCode: project } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    return d;
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
