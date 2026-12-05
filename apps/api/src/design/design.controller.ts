import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { changeStage, DESIGN_STEPS, DISCIPLINES, disciplineOf, LEGAL_QUESTIONS, REVISION_KINDS } from './design';

export const REV_OWNER = 'designrev';
const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null);

class DossierDto {
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @IsIn(Object.keys(DISCIPLINES)) discipline?: string | null;
  @IsOptional() @IsIn(Object.keys(DESIGN_STEPS)) step?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) item?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) preparer?: string;
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsBoolean() group?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}
class RevDto {
  @Transform(trim) @IsString() @Length(1, 60) label!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) changeDescription?: string;
  @IsOptional() @IsIn(['NEW', 'ADJUST']) kind?: string;
}
class RevStatusDto {
  @IsIn(['DRAFTING', 'SUBMITTED', 'APPROVED', 'STOPPED']) status!: string;
  @IsOptional() @IsBoolean() forConstruction?: boolean;
}
class ReasonDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) reason?: string;
}
class PasteDto {
  @IsString() @Length(1, 20) project!: string;
  /** Tab-separated, as Excel copies: Số hiệu, Tên bản vẽ, Bộ môn, Rev, Ngày, Ghi chú. */
  @IsString() @Length(1, 500_000) text!: string;
  @IsOptional() @IsUUID() dossierId?: string | null;
  @IsOptional() @IsBoolean() apply?: boolean;
}
class DrawingRevDto {
  @Transform(trim) @IsString() @Length(1, 10) revision!: string;
  @IsIn(REVISION_KINDS) kind!: (typeof REVISION_KINDS)[number];
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) preparedBy?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) changeNote?: string;
  @IsOptional() @IsUUID() changeId?: string | null;
  // free text: the MG-125 level of finish as the consultant states it.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) completeness?: string;
}
class AnswerDto {
  @IsBoolean() yes!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}
class RecordDto {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) location?: string;
  @IsOptional() @IsDateString({ strict: true }) foundOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) proposer?: string;
  // free text: a description of the site as found, not a state code.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) currentState?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) scopeChange?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => AnswerDto) legalAnswers?: AnswerDto[];
}
class ClassifyDto {
  @IsIn(['MINOR', 'MAJOR']) kind!: 'MINOR' | 'MAJOR';
  @IsOptional() @IsBoolean() rereview?: boolean;
}
class RereviewDto {
  @IsDateString({ strict: true }) on!: string;
  @Transform(trim) @IsString() @Length(1, 300) doc!: string;
  @Transform(trim) @IsString() @Length(1, 2000) result!: string;
}
class DesignerDto {
  @Transform(trim) @IsString() @Length(1, 300) consultant!: string;
  @IsDateString({ strict: true }) fixDueOn!: string;
}
class NoticeDto {
  @IsDateString({ strict: true }) on!: string;
}
class BriefDto {
  @IsIn(Object.keys(DESIGN_STEPS)) step!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 8000) overview?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) scale?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) special?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) budgetText?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) deadlineText?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 4000) questions?: string;
}
class SentDto {
  @IsDateString({ strict: true }) sentOn!: string;
  @Transform(trim) @IsString() @Length(1, 300) sentTo!: string;
}
class HandoverDto {
  @IsOptional() @IsUUID() dossierId?: string | null;
  @IsOptional() @IsBoolean() excluded?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) excludeReason?: string;
}

/** SCR-T2-01/02/04/06/07/10/11: design dossiers and their Revs, the drawing catalogue, the change workflow, as-built, briefs. */
@Controller()
export class DesignController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('projects/:project/design-dossiers')
  @UseGuards(AccessTokenGuard)
  async dossiers(@Param('project') project: string, @Query('all') all: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.designDossier.findMany({ where: { projectCode: project, ...(all === 'true' ? {} : { active: true }) }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], include: { revs: { where: { voidedAt: null }, orderBy: { seq: 'desc' }, take: 1 } } });
    const drawings = await this.prisma.drawing.groupBy({ by: ['dossierId'], where: { projectCode: project, dossierId: { not: null }, status: { not: 'SUPERSEDED' } }, _count: { _all: true } });
    const count = new Map(drawings.map((d) => [d.dossierId, d._count._all]));
    const group = new Map(rows.filter((r) => r.group).map((r) => [r.id, r.name]));
    return {
      items: rows.filter((r) => !r.group).map((r) => ({ id: r.id, code: r.code, name: r.name, group: r.parentId ? group.get(r.parentId) ?? null : null, discipline: r.discipline, step: r.step, item: r.item, active: r.active, rev: r.revs[0] ? { label: r.revs[0].label, status: r.revs[0].status, forConstruction: r.revs[0].forConstruction } : null, drawings: count.get(r.id) ?? 0, updatedAt: r.updatedAt })),
      groups: rows.filter((r) => r.group).map((r) => ({ id: r.id, name: r.name })),
      canEdit: can(req.auth, 'pm.design'),
    };
  }

  @Post('projects/:project/design-dossiers')
  @Need('pm.design')
  async addDossier(@Param('project') project: string, @Body(body(DossierDto)) dto: DossierDto) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { shortName: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const n = await this.prisma.designDossier.count({ where: { projectCode: project } });
    const code = `TKH-${(p.shortName || project).toUpperCase().replace(/[^A-Z0-9]/g, '')}-${String(n + 1).padStart(4, '0')}`;
    const d = await this.prisma.designDossier.create({ data: { ...dto, projectCode: project, code, group: dto.group ?? false, sortOrder: (n + 1) * 10 } });
    return { id: d.id, code };
  }

  @Get('design-dossiers/:id')
  @UseGuards(AccessTokenGuard)
  async dossier(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.designDossier.findUnique({ where: { id }, include: { revs: { orderBy: { seq: 'desc' } } } });
    if (!d) throw new NotFoundException('Không tìm thấy hồ sơ.');
    const files = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: REV_OWNER, ownerId: { in: d.revs.map((r) => r.id) }, latest: true, deletedAt: null }, _count: { _all: true } });
    const count = new Map(files.map((f) => [f.ownerId, f._count._all]));
    const last = d.revs.find((r) => !r.voidedAt);
    return {
      ...d, revs: d.revs.map((r) => ({ ...r, preparedOn: day(r.preparedOn), files: count.get(r.id) ?? 0 })),
      nextLabel: nextLabel(last?.label ?? null),
      drawings: await this.prisma.drawing.count({ where: { dossierId: id, status: { not: 'SUPERSEDED' } } }),
      canEdit: can(req.auth, 'pm.design'),
    };
  }

  @Patch('design-dossiers/:id')
  @Need('pm.design')
  async editDossier(@Param('id', ParseUUIDPipe) id: string, @Body(body(DossierDto)) dto: DossierDto) {
    await this.prisma.designDossier.update({ where: { id }, data: dto }).catch(() => { throw new NotFoundException('Không tìm thấy hồ sơ.'); });
    return { ok: true };
  }

  /** What would break if the dossier went: its Revs' files, drawings and estimates. Nothing depends on it → it can go for good. */
  @Get('design-dossiers/:id/removal-check')
  @UseGuards(AccessTokenGuard)
  async removalCheck(@Param('id', ParseUUIDPipe) id: string) {
    return this.dependencies(id);
  }

  @Delete('design-dossiers/:id')
  @Need('pm.design')
  async removeDossier(@Param('id', ParseUUIDPipe) id: string, @Query('reason') reason?: string) {
    const deps = await this.dependencies(id);
    if (!deps.blocking.length) {
      await this.prisma.designDossier.delete({ where: { id } });
      return { removed: true };
    }
    if (!reason || reason.trim().length < 10) throw new BadRequestException(`Hồ sơ còn ${deps.blocking.join(', ')}; ghi lý do dừng hồ sơ (ít nhất 10 ký tự).`);
    await this.prisma.designDossier.update({ where: { id }, data: { active: false, inactiveReason: reason.trim() } });
    return { removed: false, stopped: true };
  }

  /** «Rev mới»: the next label is proposed; the Rev starts as drafting and carries its files. */
  @Post('design-dossiers/:id/revs')
  @Need('pm.design')
  async addRev(@Param('id', ParseUUIDPipe) id: string, @Body(body(RevDto)) dto: RevDto, @Req() req: AuthedRequest) {
    const d = await this.prisma.designDossier.findUnique({ where: { id }, include: { revs: true } });
    if (!d) throw new NotFoundException('Không tìm thấy hồ sơ.');
    if (d.revs.some((r) => r.label === dto.label && !r.voidedAt)) throw new ConflictException('Ký hiệu Rev này đã có.');
    const seq = Math.max(0, ...d.revs.map((r) => r.seq)) + 1;
    const r = await this.prisma.designRev.create({ data: { dossierId: id, seq, label: dto.label, kind: dto.kind ?? (seq > 1 ? 'ADJUST' : 'NEW'), changeDescription: dto.changeDescription ?? '', preparedOn: new Date(vnDay(new Date())), createdById: req.auth.sub } });
    return { id: r.id };
  }

  /** A Rev with no files goes for good; one with files is cancelled as entered by mistake, with a reason. */
  @Delete('design-revs/:revId')
  @Need('pm.design')
  async removeRev(@Param('revId', ParseUUIDPipe) revId: string, @Query('reason') reason?: string) {
    const r = await this.prisma.designRev.findUnique({ where: { id: revId } });
    if (!r) throw new NotFoundException('Không tìm thấy Rev.');
    const files = await this.prisma.storedFile.count({ where: { ownerType: REV_OWNER, ownerId: revId, deletedAt: null } });
    const estimates = await this.prisma.estimate.count({ where: { dossierId: r.dossierId } });
    if (!files && !estimates && !r.sourceFiles.length) {
      await this.prisma.designRev.delete({ where: { id: revId } });
      return { removed: true };
    }
    if (!reason || reason.trim().length < 10) throw new BadRequestException('Rev đã có tệp hoặc dự toán dùng; ghi lý do hủy (ít nhất 10 ký tự).');
    await this.prisma.designRev.update({ where: { id: revId }, data: { voidedAt: new Date(), voidReason: reason.trim() } });
    return { removed: false, voided: true };
  }

  @Post('design-revs/:revId/status')
  @Need('pm.design')
  async revStatus(@Param('revId', ParseUUIDPipe) revId: string, @Body(body(RevStatusDto)) dto: RevStatusDto) {
    await this.prisma.designRev.update({ where: { id: revId }, data: { status: dto.status, ...(dto.forConstruction !== undefined ? { forConstruction: dto.forConstruction } : {}) } });
    return { ok: true };
  }

  @Get('projects/:project/design-handover-items')
  @UseGuards(AccessTokenGuard)
  async handover(@Param('project') project: string) {
    const rows = await this.prisma.designHandoverItem.findMany({ where: { projectCode: project }, orderBy: { seq: 'asc' } });
    const dossiers = new Map((await this.prisma.designDossier.findMany({ where: { projectCode: project }, select: { id: true, code: true, name: true } })).map((d) => [d.id, d]));
    return rows.map((r) => ({ ...r, itemOn: day(r.itemOn), dossier: r.dossierId ? dossiers.get(r.dossierId) ?? null : null }));
  }

  @Patch('design-handover-items/:id')
  @Need('pm.design')
  async editHandover(@Param('id', ParseUUIDPipe) id: string, @Body(body(HandoverDto)) dto: HandoverDto) {
    if (dto.excluded && !dto.excludeReason?.trim()) throw new BadRequestException('Ghi lý do loại khỏi danh mục.');
    await this.prisma.designHandoverItem.update({ where: { id }, data: dto });
    return { ok: true };
  }

  // ---- drawing catalogue (SCR-T2-10) and as-built (SCR-T2-11)

  @Get('projects/:project/drawing-catalogue')
  @UseGuards(AccessTokenGuard)
  async catalogue(@Param('project') project: string) {
    const [rows, changes, dossiers] = await Promise.all([
      this.prisma.drawing.findMany({ where: { projectCode: project }, orderBy: [{ code: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.designChange.findMany({ where: { projectCode: project }, select: { id: true, number: true, title: true, status: true, drawingIds: true, halted: true, closedAt: true } }),
      this.prisma.designDossier.findMany({ where: { projectCode: project }, select: { id: true, code: true, name: true } }),
    ]);
    const dossier = new Map(dossiers.map((d) => [d.id, d]));
    const byCode = new Map<string, typeof rows>();
    for (const r of rows) byCode.set(r.code, [...(byCode.get(r.code) ?? []), r]);
    return [...byCode.entries()].map(([code, revs]) => {
      const latest = revs.at(-1)!;
      const ids = new Set(revs.map((r) => r.id));
      const mine = changes.filter((c) => c.drawingIds.some((d) => ids.has(d)));
      const approved = mine.filter((c) => c.status === 'APPROVED');
      const shown = approved.filter((c) => revs.some((r) => r.changeId === c.id));
      const asBuilt = revs.filter((r) => r.revisionKind === 'ASBUILT').at(-1) ?? null;
      return {
        code, id: latest.id, name: latest.name, discipline: latest.discipline, lotCode: latest.lotCode, dossier: latest.dossierId ? dossier.get(latest.dossierId) ?? null : null,
        origin: latest.origin, revision: latest.revision, revisionKind: latest.revisionKind, status: latest.status, completeness: latest.completeness, issuedOn: day(latest.issuedOn),
        revisions: revs.map((r) => ({ id: r.id, revision: r.revision, kind: r.revisionKind, status: r.status, issuedOn: day(r.issuedOn), changeId: r.changeId, preparedBy: r.preparedBy, changeNote: r.changeNote })),
        openChanges: mine.filter((c) => !c.closedAt && c.status !== 'REJECTED').length, halted: mine.some((c) => c.halted),
        asBuilt: asBuilt ? asBuilt.revision : null, asBuiltState: asBuilt ? 'DONE' : approved.length > shown.length ? 'MISSING' : approved.length ? 'WAITING' : 'NONE',
        changes: { total: approved.length, shown: shown.length, missing: approved.length - shown.length, list: approved.map((c) => ({ id: c.id, number: c.number, title: c.title, shown: shown.includes(c) })) },
      };
    });
  }

  /** «Dán danh mục từ Excel»: a preview lists every row and its error; only a paste without errors is written. */
  @Post('drawings/paste')
  @Need('pm.design')
  async paste(@Body(body(PasteDto)) dto: PasteDto) {
    const existing = new Set((await this.prisma.drawing.findMany({ where: { projectCode: dto.project }, select: { code: true, revision: true } })).map((d) => `${d.code}|${d.revision}`));
    const rows = dto.text.split(/\r?\n/).map((l) => l.split('\t').map((c) => c.trim())).filter((c) => c.some(Boolean));
    if (rows[0] && /số hiệu|so hieu|code/i.test(rows[0][0] ?? '')) rows.shift();
    const out = rows.map((c, i) => {
      const [code = '', name = '', disc = '', revision = '0', on = '', note = ''] = c;
      const errors: string[] = [];
      if (!code) errors.push('Thiếu số hiệu');
      if (!name) errors.push('Thiếu tên bản vẽ');
      const discipline = DISCIPLINES[disc] ? DISCIPLINES[disc]! : Object.values(DISCIPLINES).find((v) => v.toLowerCase() === disc.toLowerCase());
      if (!discipline) errors.push(`Bộ môn «${disc}» không có trong danh mục`);
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(on);
      const issuedOn = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
      if (on && !issuedOn) errors.push('Ngày phải dạng dd/mm/yyyy');
      if (existing.has(`${code}|${revision}`)) errors.push('Bản vẽ và Rev này đã có');
      return { line: i + 1, code, name, discipline: discipline ?? disc, revision, issuedOn, note, errors };
    });
    if (!dto.apply) return { rows: out, errors: out.filter((r) => r.errors.length).length };
    if (out.some((r) => r.errors.length)) throw new BadRequestException('Còn dòng lỗi, sửa rồi dán lại.');
    await this.prisma.drawing.createMany({ data: out.map((r) => ({ projectCode: dto.project, code: r.code, name: r.name, discipline: r.discipline, revision: r.revision, issuedOn: date(r.issuedOn), note: r.note, origin: 'PASTE', dossierId: dto.dossierId ?? null })) });
    return { rows: out, errors: 0, written: out.length };
  }

  /** «Thêm Rev» of a drawing; an adjusting Rev names the approved change it carries out (BR-237), and may lift that change's halt. */
  @Post('drawings/:id/revisions')
  @Need('pm.design')
  async drawingRev(@Param('id', ParseUUIDPipe) id: string, @Body(body(DrawingRevDto)) dto: DrawingRevDto) {
    const cur = await this.prisma.drawing.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy bản vẽ.');
    if (dto.kind === 'ADJUST') {
      if (!dto.changeId) throw new BadRequestException('Rev điều chỉnh phải chọn thay đổi thiết kế nó thực hiện.');
      const c = await this.prisma.designChange.findFirst({ where: { id: dto.changeId, projectCode: cur.projectCode } });
      if (!c) throw new BadRequestException('Không tìm thấy thay đổi thiết kế.');
      if (c.kind === 'MAJOR' && c.status !== 'APPROVED') throw new ConflictException('Thay đổi lớn phải được duyệt trước khi phát hành Rev điều chỉnh.');
    }
    const r = await this.prisma.drawing.create({ data: { projectCode: cur.projectCode, lotCode: cur.lotCode, code: cur.code, name: cur.name, discipline: cur.discipline, revision: dto.revision, revisionKind: dto.kind, changeId: dto.kind === 'ADJUST' ? dto.changeId! : null, issuedOn: date(dto.issuedOn) ?? null, preparedBy: dto.preparedBy ?? '', changeNote: dto.changeNote ?? '', completeness: dto.completeness ?? cur.completeness, dossierId: cur.dossierId, origin: 'MANUAL' } })
      .catch(() => { throw new ConflictException('Bản vẽ này đã có Rev đó.'); });
    if (dto.changeId) await this.liftIfDone(dto.changeId);
    return { id: r.id };
  }

  // ---- design change workflow (SCR-T2-04)

  @Get('projects/:project/design-change-board')
  @UseGuards(AccessTokenGuard)
  async board(@Param('project') project: string) {
    const [changes, drawings] = await Promise.all([this.prisma.designChange.findMany({ where: { projectCode: project } }), this.prisma.drawing.findMany({ where: { projectCode: project }, select: { id: true, code: true, changeId: true } })]);
    const code = new Map(drawings.map((d) => [d.id, d.code]));
    return Object.fromEntries(changes.map((c) => {
      const needed = [...new Set(c.drawingIds.map((d) => code.get(d)).filter(Boolean))];
      const adjusted = needed.filter((k) => drawings.some((d) => d.code === k && d.changeId === c.id));
      return [c.id, { needed: needed.length, adjusted: adjusted.length, stage: changeStage(c, needed.length === adjusted.length), questions: LEGAL_QUESTIONS }];
    }));
  }

  @Patch('design-changes/:id/record')
  @Need('pm.design')
  async record(@Param('id', ParseUUIDPipe) id: string, @Body(body(RecordDto)) dto: RecordDto) {
    const c = await this.change(id);
    if (c.closedAt) throw new ConflictException('Thay đổi đã đóng.');
    const { foundOn, legalAnswers, ...rest } = dto;
    await this.prisma.designChange.update({ where: { id }, data: { ...rest, foundOn: date(foundOn), ...(legalAnswers ? { legalAnswers: legalAnswers.map((a, i) => ({ q: LEGAL_QUESTIONS[i], ...a })) as never } : {}) } });
    return { ok: true };
  }

  /** «Xác nhận phân loại» by the GDDA: any «yes» of the four questions makes it major, and a major one is always re-reviewed. */
  @Post('design-changes/:id/classify')
  @Need('pm.plan.baseline')
  async classify(@Param('id', ParseUUIDPipe) id: string, @Body(body(ClassifyDto)) dto: ClassifyDto, @Req() req: AuthedRequest) {
    const c = await this.change(id);
    const answers = c.legalAnswers as { yes: boolean }[];
    if (answers.length < LEGAL_QUESTIONS.length) throw new BadRequestException('Trả lời đủ 4 câu hỏi pháp lý trước khi phân loại.');
    if (dto.kind === 'MINOR' && answers.some((a) => a.yes)) throw new BadRequestException('Có câu trả lời «Có» nên đây là thay đổi lớn.');
    await this.prisma.designChange.update({ where: { id }, data: { kind: dto.kind, rereview: dto.kind === 'MAJOR' ? true : !!dto.rereview, classifiedById: req.auth.sub, classifiedAt: new Date() } });
    return { kind: dto.kind };
  }

  @Post('design-changes/:id/halt')
  @Need('pm.plan.baseline')
  async halt(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.change(id);
    if (c.kind !== 'MAJOR') throw new ConflictException('Chỉ thay đổi lớn mới dừng thi công.');
    if (c.halted) throw new ConflictException('Đang dừng thi công.');
    await this.prisma.designChange.update({ where: { id }, data: { halted: true, haltedAt: new Date(), haltLiftedAt: null, haltLift: null } });
    return { halted: true };
  }

  @Post('design-changes/:id/lift')
  @Need('pm.plan.baseline')
  async lift(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReasonDto)) dto: ReasonDto) {
    const c = await this.change(id);
    if (!c.halted) throw new ConflictException('Thay đổi không dừng thi công.');
    if (!dto.reason?.trim()) throw new BadRequestException('Ghi lý do gỡ dừng thi công.');
    await this.prisma.designChange.update({ where: { id }, data: { halted: false, haltLiftedAt: new Date(), haltLift: 'MANUAL' } });
    return { halted: false };
  }

  @Post('design-changes/:id/rereview')
  @Need('pm.design')
  async rereview(@Param('id', ParseUUIDPipe) id: string, @Body(body(RereviewDto)) dto: RereviewDto) {
    const c = await this.change(id);
    if (!c.rereview) throw new ConflictException('Thay đổi không cần thẩm tra lại.');
    await this.prisma.designChange.update({ where: { id }, data: { rereviewOn: date(dto.on), rereviewDoc: dto.doc, rereviewResult: dto.result } });
    return { ok: true };
  }

  @Post('design-changes/:id/designer')
  @Need('pm.design')
  async designer(@Param('id', ParseUUIDPipe) id: string, @Body(body(DesignerDto)) dto: DesignerDto) {
    const c = await this.change(id);
    if (c.kind === 'MAJOR' && c.status !== 'APPROVED') throw new ConflictException('Thay đổi lớn phải được duyệt trước khi giao tư vấn sửa.');
    await this.prisma.designChange.update({ where: { id }, data: { consultant: dto.consultant, fixDueOn: date(dto.fixDueOn) } });
    return { ok: true };
  }

  @Post('design-changes/:id/notice')
  @Need('pm.design')
  async notice(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto) {
    await this.change(id);
    await this.prisma.designChange.update({ where: { id }, data: { investorNoticeOn: date(dto.on) } });
    return { ok: true };
  }

  @Post('design-changes/:id/close')
  @Need('pm.design')
  async close(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.change(id);
    if (c.status !== 'APPROVED') throw new ConflictException('Chỉ đóng thay đổi đã duyệt.');
    if (c.halted) throw new ConflictException('Thay đổi còn dừng thi công.');
    const { needed, adjusted } = await this.progress(c);
    if (adjusted < needed) throw new ConflictException(`Còn ${needed - adjusted} bản vẽ chưa có Rev điều chỉnh.`);
    await this.prisma.designChange.update({ where: { id }, data: { closedAt: new Date() } });
    return { closed: true };
  }

  // ---- briefs (SCR-T2-07) and the overview (SCR-T2-06)

  @Get('projects/:project/design-briefs')
  @UseGuards(AccessTokenGuard)
  async briefs(@Param('project') project: string, @Req() req: AuthedRequest) {
    const rows = await this.prisma.designBrief.findMany({ where: { projectCode: project }, orderBy: { updatedAt: 'desc' } });
    return { items: rows.map((b) => ({ ...b, sentOn: day(b.sentOn), mine: b.createdById === req.auth.sub })), canEdit: can(req.auth, 'pm.design'), canApprove: can(req.auth, 'pm.plan.baseline') };
  }

  @Post('projects/:project/design-briefs')
  @Need('pm.design')
  async addBrief(@Param('project') project: string, @Body(body(BriefDto)) dto: BriefDto, @Req() req: AuthedRequest) {
    const b = await this.prisma.designBrief.create({ data: { ...dto, projectCode: project, createdById: req.auth.sub } });
    return { id: b.id };
  }

  @Patch('design-briefs/:id')
  @Need('pm.design')
  async editBrief(@Param('id', ParseUUIDPipe) id: string, @Body(body(BriefDto)) dto: BriefDto) {
    const b = await this.prisma.designBrief.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy nhiệm vụ.');
    if (b.status !== 'DRAFT' && b.status !== 'RETURNED') throw new ConflictException('Nhiệm vụ đã gửi duyệt.');
    await this.prisma.designBrief.update({ where: { id }, data: dto });
    return { ok: true };
  }

  @Post('design-briefs/:id/:action')
  @UseGuards(AccessTokenGuard)
  async briefAction(@Param('id', ParseUUIDPipe) id: string, @Param('action') action: string, @Body() raw: Record<string, unknown>, @Req() req: AuthedRequest) {
    const b = await this.prisma.designBrief.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Không tìm thấy nhiệm vụ.');
    if (action === 'submit') {
      if (!can(req.auth, 'pm.design')) throw new ForbiddenException('Bạn không gửi được nhiệm vụ.');
      if (b.status !== 'DRAFT' && b.status !== 'RETURNED') throw new ConflictException('Nhiệm vụ đã gửi duyệt.');
      await this.prisma.designBrief.update({ where: { id }, data: { status: 'PENDING' } });
    } else if (action === 'approve' || action === 'return') {
      if (!can(req.auth, 'pm.plan.baseline')) throw new ForbiddenException('Chỉ Giám đốc dự án duyệt nhiệm vụ.');
      if (b.status !== 'PENDING') throw new ConflictException('Nhiệm vụ không chờ duyệt.');
      if (b.createdById === req.auth.sub) throw new ForbiddenException('Người lập không tự duyệt nhiệm vụ.');
      const note = String(raw.note ?? '').trim();
      if (action === 'return' && !note) throw new BadRequestException('Ghi lý do trả lại.');
      await this.prisma.designBrief.update({ where: { id }, data: { status: action === 'approve' ? 'APPROVED' : 'RETURNED', decidedById: req.auth.sub, decidedAt: new Date(), decisionNote: note } });
    } else if (action === 'sent') {
      if (!can(req.auth, 'pm.design')) throw new ForbiddenException('Bạn không cập nhật được nhiệm vụ.');
      if (b.status !== 'APPROVED') throw new ConflictException('Chỉ gửi tư vấn nhiệm vụ đã duyệt.');
      const dto = (await body(SentDto).transform(raw, { type: 'body', metatype: SentDto })) as SentDto;
      await this.prisma.designBrief.update({ where: { id }, data: { sentOn: date(dto.sentOn), sentTo: dto.sentTo } });
    } else throw new NotFoundException('Không có thao tác này.');
    return { ok: true };
  }

  @Get('projects/:project/design-overview')
  @UseGuards(AccessTokenGuard)
  async overview(@Param('project') project: string) {
    const [briefs, halted, catalogue] = await Promise.all([
      this.prisma.designBrief.groupBy({ by: ['status'], where: { projectCode: project }, _count: { _all: true } }),
      this.prisma.designChange.findMany({ where: { projectCode: project, halted: true }, select: { id: true, number: true, title: true, haltedAt: true } }),
      this.catalogue(project),
    ]);
    const sent = await this.prisma.designBrief.count({ where: { projectCode: project, sentOn: { not: null } } });
    const revs = await this.prisma.designRev.groupBy({ by: ['status'], where: { dossier: { projectCode: project }, voidedAt: null }, _count: { _all: true } });
    return {
      briefs: { ...Object.fromEntries(briefs.map((b) => [b.status, b._count._all])), SENT: sent },
      revs: Object.fromEntries(revs.map((r) => [r.status, r._count._all])),
      halted, asBuilt: catalogue.filter((d) => d.asBuiltState === 'MISSING' || d.asBuiltState === 'WAITING').slice(0, 10),
      aiChecks: 0,
    };
  }

  private async dependencies(id: string) {
    const revs = await this.prisma.designRev.findMany({ where: { dossierId: id }, select: { id: true, sourceFiles: true } });
    const [files, drawings, estimates] = await Promise.all([
      this.prisma.storedFile.count({ where: { ownerType: REV_OWNER, ownerId: { in: revs.map((r) => r.id) }, deletedAt: null } }),
      this.prisma.drawing.count({ where: { dossierId: id } }),
      this.prisma.estimate.count({ where: { dossierId: id } }),
    ]);
    const blocking = [files + revs.reduce((n, r) => n + r.sourceFiles.length, 0) ? `${files + revs.reduce((n, r) => n + r.sourceFiles.length, 0)} tệp` : null, drawings ? `${drawings} bản vẽ` : null, estimates ? `${estimates} dự toán` : null].filter((x): x is string => !!x);
    return { revs: revs.length, files, drawings, estimates, blocking };
  }
  private async change(id: string) {
    const c = await this.prisma.designChange.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy thay đổi thiết kế.');
    return c;
  }
  private async progress(c: { id: string; drawingIds: string[]; projectCode: string }) {
    const drawings = await this.prisma.drawing.findMany({ where: { projectCode: c.projectCode }, select: { id: true, code: true, changeId: true } });
    const code = new Map(drawings.map((d) => [d.id, d.code]));
    const needed = [...new Set(c.drawingIds.map((d) => code.get(d)).filter(Boolean))];
    return { needed: needed.length, adjusted: needed.filter((k) => drawings.some((d) => d.code === k && d.changeId === c.id)).length };
  }
  /** BR-240: the halt lifts by itself once every drawing of the change has its adjusting Rev. */
  private async liftIfDone(changeId: string) {
    const c = await this.prisma.designChange.findUnique({ where: { id: changeId } });
    if (!c?.halted) return;
    const { needed, adjusted } = await this.progress(c);
    if (needed > 0 && adjusted === needed) await this.prisma.designChange.update({ where: { id: changeId }, data: { halted: false, haltLiftedAt: new Date(), haltLift: 'AUTO' } });
  }
}

/** «Rev 2» → «Rev 3», «L1» → «L2», «C» → «D»; anything else gets «-1». */
export function nextLabel(last: string | null) {
  if (!last) return 'Rev 0';
  const m = /^(.*?)(\d+)$/.exec(last);
  if (m) return `${m[1]}${Number(m[2]) + 1}`;
  if (/^[A-Y]$/.test(last)) return String.fromCharCode(last.charCodeAt(0) + 1);
  return `${last}-1`;
}

export { disciplineOf };
