import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { plainToInstance, Transform, Type } from 'class-transformer';
import { validateSync, ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { Response } from 'express';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { ControlCheck, ControlCheckStatus, Prisma } from '../generated/prisma/client';
import { readRows, writeSheet } from '../finance/sheets';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { addDays, daysBetween } from '../schedule/plan';
import { METHODS, planNames } from './check-plan';
import { actionLate, CONCLUDE_DAYS, FEEDBACK_DAYS, headSeats, NOTICE_DAYS, seatTitles } from './common';

const STATUSES: ControlCheckStatus[] = ['PLANNED', 'NOTIFIED', 'FIELDWORK', 'DRAFT_REPORT', 'CONCLUDED', 'CANCELLED'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
const RESULTS = ['PASS', 'FAIL', 'NA', ''] as const;
const RESULT_WORDS: Record<string, string> = { PASS: 'Đạt', FAIL: 'Không đạt', NA: 'Không áp dụng', '': '' };
const COLUMNS = ['Nhóm', 'Nội dung kiểm tra', 'Kết quả', 'Ghi chú'];
const fold = (v: string) => v.normalize('NFC').trim().toLowerCase();

export class CheckDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @IsBoolean() adHoc?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) area?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) scope?: string;
  @IsOptional() @IsString() @Length(1, 30) unitSeat?: string | null;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsDateString({ strict: true }) startOn!: string;
  @IsDateString({ strict: true }) endOn!: string;
  @IsOptional() @IsUUID() templateId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) purpose?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) basis?: string;
  @IsOptional() @IsIn(METHODS) method?: (typeof METHODS)[number];
  @IsOptional() @IsDateString({ strict: true }) dataFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) dataTo?: string | null;
  @IsOptional() @IsUUID() leaderId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsUUID('all', { each: true }) memberIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) relatedSeats?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) requestedDocs?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsUUID('all', { each: true }) riskIds?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) note?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 30000) planText?: string;
}
export class ChecklistRow {
  @Transform(trim) @IsString() @Length(0, 100) group!: string;
  @Transform(trim) @IsString() @Length(1, 500) item!: string;
  @IsIn(RESULTS) result!: (typeof RESULTS)[number];
  @Transform(trim) @IsString() @Length(0, 1000) note!: string;
}
class WorkDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => ChecklistRow) checklist!: ChecklistRow[];
  @Transform(lines) @IsString() @Length(0, 20000) workNotes!: string;
}
class TextDto {
  @Transform(lines) @IsString() @Length(2, 20000) text!: string;
}
class ConcludeDto {
  @Transform(lines) @IsString() @Length(2, 20000) conclusion!: string;
  @IsOptional() @IsBoolean() material?: boolean;
}
class FindingDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) detail?: string;
  @IsIn(SEVERITIES) severity!: (typeof SEVERITIES)[number];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) evidence?: string;
}
class ActionDto {
  @Transform(lines) @IsString() @Length(2, 2000) content!: string;
  @IsString() @Length(1, 30) ownerSeat!: string;
  @IsDateString({ strict: true }) dueOn!: string;
  @IsOptional() @IsUUID() findingId?: string | null;
}

export const checkLink = (id: string) => `/kiem-tra-noi-bo/${id}`;
/** QT-KS-01 step 4: the official conclusion is due 15 days after fieldwork ends. */
export const concludeBy = (c: Pick<ControlCheck, 'endOn'>) => (c.endOn ? addDays(day(c.endOn)!, CONCLUDE_DAYS) : null);
const concludeLate = (c: Pick<ControlCheck, 'endOn' | 'status'>, today: string) => !['CONCLUDED', 'CANCELLED'].includes(c.status) && !!concludeBy(c) && concludeBy(c)! < today;

/**
 * IC-03 / QT-KS-01: one control check from notice to conclusion. IC-01 runs it; the unit checked reads the draft and
 * answers within 5 days; recommendations go to their owner seats once the check is concluded.
 */
@Controller('control/checks')
@UseGuards(AccessTokenGuard)
export class ControlChecksController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('ic.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const status = listParam(q.status, STATUSES);
    const text = q.q?.trim();
    const where: Prisma.ControlCheckWhereInput = {
      ...(status && { status: { in: status } }),
      ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { title: { contains: text, mode: 'insensitive' } }, { area: { contains: text, mode: 'insensitive' } }] }),
      ...(q.adHoc === 'true' && { adHoc: true }),
      ...(q.year && /^\d{4}$/.test(q.year) && { startOn: { gte: new Date(`${q.year}-01-01`), lte: new Date(`${q.year}-12-31`) } }),
    };
    const [page, titles] = await Promise.all([
      paged(this.prisma.controlCheck.findMany({ where, include: { item: { select: { title: true, year: true, quarter: true } }, _count: { select: { findings: true } }, actions: { select: { status: true, dueOn: true } } }, ...pageArgs(q, ['code', 'startOn?', 'createdAt'], 'createdAt:desc', 'code') }), this.prisma.controlCheck.count({ where })),
      seatTitles(this.prisma),
    ]);
    return {
      ...page,
      items: page.items.map(({ actions, ...c }) => ({ ...c, unitTitle: c.unitSeat ? titles.get(c.unitSeat) ?? c.unitSeat : null, concludeBy: concludeBy(c), concludeLate: concludeLate(c, today), openActions: actions.filter((a) => a.status !== 'VERIFIED').length, lateActions: actions.filter((a) => actionLate(a, today)).length })),
      canWork: can(req.auth, 'ic.work'),
    };
  }

  /** Checks still open, for concluding an alert as a violation. */
  @Get('options')
  @Need('ic.view')
  async options() {
    const rows = await this.prisma.controlCheck.findMany({ where: { status: { notIn: ['CONCLUDED', 'CANCELLED'] } }, select: { id: true, code: true, title: true }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }));
  }

  /** The unit checked opens its check to read the draft and answer; IC-01 and ic.view see every check. */
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    const unit = !!c.unitSeat && req.auth.positions.includes(c.unitSeat);
    if (!can(req.auth, 'ic.view') && !unit && !(await this.concerned(c, req))) throw new ForbiddenException('Bạn không có quyền xem cuộc kiểm tra này.');
    const today = vnDay(new Date());
    const [full, titles, names] = await Promise.all([
      this.prisma.controlCheck.findUniqueOrThrow({ where: { id }, include: { item: { select: { id: true, title: true, year: true, quarter: true } }, findings: { orderBy: { createdAt: 'asc' } }, actions: { orderBy: { createdAt: 'asc' } } } }),
      seatTitles(this.prisma),
      planNames(this.prisma, c),
    ]);
    const internal = can(req.auth, 'ic.view');
    return {
      ...full,
      // Working papers stay with internal control; the unit reads the draft, the conclusion and its recommendations.
      ...(!internal && { checklist: [], workNotes: '' }),
      unitTitle: full.unitSeat ? titles.get(full.unitSeat) ?? full.unitSeat : null,
      names,
      concludeBy: concludeBy(full), concludeLate: concludeLate(full, today),
      actions: full.actions.map((a) => ({ ...a, ownerTitle: titles.get(a.ownerSeat) ?? a.ownerSeat, late: actionLate(a, today) })),
      canWork: can(req.auth, 'ic.work'),
      canAnswer: unit && full.status === 'DRAFT_REPORT',
    };
  }

  @Post()
  @Need('ic.work')
  async create(@Body(body(CheckDto)) dto: CheckDto, @Req() req: AuthedRequest) {
    const data = await this.data(dto);
    const template = dto.templateId ? await this.prisma.checklistTemplate.findUnique({ where: { id: dto.templateId } }) : null;
    if (dto.templateId && !template) throw new NotFoundException('Không tìm thấy mẫu checklist.');
    const checklist = ((template?.items ?? []) as { group: string; item: string }[]).map((i) => ({ group: i.group, item: i.item, result: '', note: '' }));
    return this.prisma.controlCheck.create({ data: { ...data, code: await nextCode(this.prisma.controlCheck, 'KT'), checklist, createdById: req.auth.sub } });
  }

  @Patch(':id')
  @Need('ic.work')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(CheckDto)) dto: CheckDto) {
    const c = await this.open(id);
    if (c.status !== 'PLANNED' && (dto.startOn !== day(c.startOn) || !!dto.adHoc !== c.adHoc)) throw new ConflictException('Đã thông báo kiểm tra, không đổi ngày bắt đầu được.');
    return this.prisma.controlCheck.update({ where: { id }, data: await this.data(dto) });
  }

  @Delete(':id')
  @Need('ic.work')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.find(id);
    if (c.status !== 'PLANNED') throw new ConflictException('Cuộc kiểm tra đã thông báo nên không xoá được, hãy «Huỷ cuộc kiểm tra».');
    await this.prisma.controlCheck.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Need('ic.work')
  async cancel(@Param('id', ParseUUIDPipe) id: string) {
    await this.open(id);
    return this.prisma.controlCheck.update({ where: { id }, data: { status: 'CANCELLED' } });
  }

  /** Step 2: the unit hears 5 days before fieldwork, unless the check is ad hoc. */
  @Post(':id/notify')
  @HttpCode(200)
  @Need('ic.work')
  async notify(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'PLANNED') throw new ConflictException('Cuộc kiểm tra đã được thông báo.');
    const today = vnDay(new Date());
    if (!c.adHoc && daysBetween(today, day(c.startOn)!) < NOTICE_DAYS) throw new ConflictException(`Thông báo kiểm tra phải trước ngày bắt đầu ít nhất ${NOTICE_DAYS} ngày; đổi ngày bắt đầu hoặc đánh dấu kiểm tra đột xuất.`);
    const saved = await this.prisma.controlCheck.update({ where: { id }, data: { status: 'NOTIFIED', noticeOn: new Date(today) } });
    await this.announce(c, `Thông báo kiểm tra: ${c.title}`, req.auth.sub);
    return saved;
  }

  /** Step 3 begins; an ad hoc check may start without the notice. */
  @Post(':id/start')
  @HttpCode(200)
  @Need('ic.work')
  async start(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (c.status !== 'NOTIFIED' && !(c.adHoc && c.status === 'PLANNED')) throw new ConflictException('Cần thông báo kiểm tra trước khi bắt đầu.');
    const saved = await this.prisma.controlCheck.update({ where: { id }, data: { status: 'FIELDWORK' } });
    // An ad hoc check skips the notice, so its start is the moment everyone concerned hears of it.
    if (c.status === 'PLANNED') await this.announce(c, `Kiểm tra đột xuất: ${c.title}`, req.auth.sub);
    return saved;
  }

  /** Checklist results and working notes, kept while the check runs. */
  @Post(':id/work')
  @HttpCode(200)
  @Need('ic.work')
  async work(@Param('id', ParseUUIDPipe) id: string, @Body(body(WorkDto)) dto: WorkDto) {
    await this.open(id);
    return this.prisma.controlCheck.update({ where: { id }, data: { checklist: dto.checklist.map((r) => ({ ...r })), workNotes: dto.workNotes } });
  }

  /** L51: the checklist of this check as a file to fill in; a row matching an item by group and content updates it. */
  @Get(':id/import/template')
  @Need('ic.work')
  async importTemplate(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const c = await this.find(id);
    const rows = (c.checklist as unknown as ChecklistRow[]).map((r) => ({ 'Nhóm': r.group, 'Nội dung kiểm tra': r.item, 'Kết quả': RESULT_WORDS[r.result] ?? '', 'Ghi chú': r.note }));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Ket-qua-${c.code}.xlsx`)}`);
    res.send(await writeSheet('Kết quả kiểm tra', COLUMNS.map((h) => ({ header: h, key: h, width: h === 'Nội dung kiểm tra' || h === 'Ghi chú' ? 50 : 18 })), rows.length ? rows : [{ 'Nhóm': 'Hồ sơ', 'Nội dung kiểm tra': 'Nội dung kiểm tra', 'Kết quả': 'Đạt / Không đạt / Không áp dụng', 'Ghi chú': '' }]));
  }

  @Post(':id/import/preview')
  @HttpCode(200)
  @Need('ic.work')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importPreview(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() upload: Express.Multer.File | undefined) {
    const c = await this.open(id);
    const known = new Set((c.checklist as unknown as ChecklistRow[]).map((r) => `${fold(r.group)}|${fold(r.item)}`));
    return { rows: (await this.readResults(upload)).map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { item: r.value.group || undefined, content: [r.value.item, RESULT_WORDS[r.value.result as string] || 'Chưa kiểm', known.has(`${fold(r.value.group)}|${fold(r.value.item)}`) ? '' : 'mục mới'].filter(Boolean).join(' · ') } })) };
  }

  @Post(':id/import/commit')
  @HttpCode(200)
  @Need('ic.work')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importCommit(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() upload: Express.Multer.File | undefined, @Body('rows') rows: string) {
    const c = await this.open(id);
    const wanted = new Set(String(rows ?? '').split(',').map(Number).filter(Boolean));
    const checklist = (c.checklist as unknown as ChecklistRow[]).map((r) => ({ ...r }));
    const failed: { row: number; message: string }[] = [];
    let created = 0;
    for (const r of (await this.readResults(upload)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      const same = checklist.find((x) => fold(x.group) === fold(r.value.group) && fold(x.item) === fold(r.value.item));
      if (same) Object.assign(same, { result: r.value.result, note: r.value.note });
      else if (checklist.length >= 300) { failed.push({ row: r.row, message: 'Danh mục kiểm tra tối đa 300 mục.' }); continue; }
      else checklist.push({ group: r.value.group, item: r.value.item, result: r.value.result, note: r.value.note });
      created++;
    }
    if (created) await this.prisma.controlCheck.update({ where: { id }, data: { checklist: checklist.map((r) => ({ ...r })) } });
    return { created, failed };
  }

  /** Each row checked by the same rules as a checklist line saved from the screen. */
  private async readResults(upload: Express.Multer.File | undefined) {
    if (!upload) throw new BadRequestException('Chưa chọn file Excel.');
    const words = new Map(Object.entries(RESULT_WORDS).flatMap(([code, word]) => [[fold(word), code], [fold(code), code]]));
    return (await readRows(upload.buffer)).map((raw, i) => {
      const result = words.get(fold(raw['kết quả'] ?? ''));
      const value = plainToInstance(ChecklistRow, { group: raw['nhóm'] ?? '', item: raw['nội dung kiểm tra'] ?? '', result: result ?? raw['kết quả'], note: raw['ghi chú'] ?? '' });
      const errors = [...(!value.item ? ['Thiếu nội dung kiểm tra'] : []), ...(result === undefined ? ['Kết quả phải là Đạt, Không đạt, Không áp dụng hoặc để trống'] : []), ...(value.item.length > 500 ? ['Nội dung kiểm tra quá 500 ký tự'] : []), ...(value.group.length > 100 ? ['Nhóm quá 100 ký tự'] : []), ...(value.note.length > 1000 ? ['Ghi chú quá 1000 ký tự'] : [])];
      if (!errors.length && validateSync(value).length) errors.push('Dòng không hợp lệ');
      return { row: i + 2, value, errors };
    });
  }

  /** Step 4: the draft goes to the unit, which answers within 5 days. */
  @Post(':id/draft')
  @HttpCode(200)
  @Need('ic.work')
  async draft(@Param('id', ParseUUIDPipe) id: string, @Body(body(TextDto)) dto: TextDto) {
    const c = await this.find(id);
    if (c.status !== 'FIELDWORK' && c.status !== 'DRAFT_REPORT') throw new ConflictException('Chỉ gửi dự thảo khi đang kiểm tra.');
    const now = new Date();
    const saved = await this.prisma.controlCheck.update({ where: { id }, data: { status: 'DRAFT_REPORT', draftReport: dto.text, draftSentAt: now, feedbackDue: new Date(addDays(vnDay(now), FEEDBACK_DAYS)) } });
    await this.tellUnit(c, `Dự thảo kết luận kiểm tra: ${c.title}`, `Phản hồi trước ${vn(addDays(vnDay(now), FEEDBACK_DAYS))}`);
    return saved;
  }

  @Post(':id/feedback')
  @HttpCode(200)
  async feedback(@Param('id', ParseUUIDPipe) id: string, @Body(body(TextDto)) dto: TextDto, @Req() req: AuthedRequest) {
    const c = await this.find(id);
    if (!(c.unitSeat && req.auth.positions.includes(c.unitSeat))) throw new ForbiddenException('Chỉ đơn vị được kiểm tra phản hồi dự thảo.');
    if (c.status !== 'DRAFT_REPORT') throw new ConflictException('Không có dự thảo chờ phản hồi.');
    const saved = await this.prisma.controlCheck.update({ where: { id }, data: { feedback: dto.text } });
    await this.notifications.notify(await this.notifications.holdersOf('HOME-IC-01'), { title: `Đơn vị đã phản hồi dự thảo: ${c.title}`, link: checkLink(id) });
    return saved;
  }

  /** The official conclusion; its recommendations reach their owners now. */
  @Post(':id/conclude')
  @HttpCode(200)
  @Need('ic.work')
  async conclude(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConcludeDto)) dto: ConcludeDto) {
    const c = await this.find(id);
    if (c.status !== 'DRAFT_REPORT') throw new ConflictException('Cần gửi dự thảo cho đơn vị trước khi kết luận.');
    if (!c.feedback && c.feedbackDue && day(c.feedbackDue)! >= vnDay(new Date())) throw new ConflictException('Đơn vị còn trong hạn phản hồi dự thảo.');
    const saved = await this.prisma.controlCheck.update({ where: { id }, data: { status: 'CONCLUDED', conclusion: dto.conclusion, material: dto.material ?? false, concludedAt: new Date() } });
    const actions = await this.prisma.controlAction.findMany({ where: { checkId: id } });
    for (const a of actions) await this.tellOwner(a.ownerSeat, a.content, a.dueOn, c);
    await this.tellUnit(c, `Kết luận kiểm tra: ${c.title}`, `${actions.length} kiến nghị cần khắc phục`);
    return saved;
  }

  @Post(':id/findings')
  @Need('ic.work')
  async addFinding(@Param('id', ParseUUIDPipe) id: string, @Body(body(FindingDto)) dto: FindingDto) {
    await this.open(id);
    return this.prisma.controlFinding.create({ data: { checkId: id, title: dto.title, detail: dto.detail ?? '', severity: dto.severity, evidence: dto.evidence ?? '' } });
  }

  @Patch(':id/findings/:fid')
  @Need('ic.work')
  async updateFinding(@Param('id', ParseUUIDPipe) id: string, @Param('fid', ParseUUIDPipe) fid: string, @Body(body(FindingDto)) dto: FindingDto) {
    await this.open(id);
    const moved = await this.prisma.controlFinding.updateMany({ where: { id: fid, checkId: id }, data: { title: dto.title, detail: dto.detail ?? '', severity: dto.severity, evidence: dto.evidence ?? '' } });
    if (!moved.count) throw new NotFoundException('Không tìm thấy phát hiện.');
    return this.prisma.controlFinding.findUniqueOrThrow({ where: { id: fid } });
  }

  @Delete(':id/findings/:fid')
  @Need('ic.work')
  async removeFinding(@Param('id', ParseUUIDPipe) id: string, @Param('fid', ParseUUIDPipe) fid: string) {
    await this.open(id);
    const f = await this.prisma.controlFinding.findFirst({ where: { id: fid, checkId: id } });
    if (!f) throw new NotFoundException('Không tìm thấy phát hiện.');
    if (f.anomalyId) await this.prisma.controlAnomaly.update({ where: { id: f.anomalyId }, data: { status: 'CHECKING', concludedAt: null, concludedById: null } });
    await this.prisma.controlAction.updateMany({ where: { findingId: fid }, data: { findingId: null } });
    await this.prisma.controlFinding.delete({ where: { id: fid } });
    return { ok: true };
  }

  /** A recommendation added after the conclusion reaches its owner at once. */
  @Post(':id/actions')
  @Need('ic.work')
  async addAction(@Param('id', ParseUUIDPipe) id: string, @Body(body(ActionDto)) dto: ActionDto) {
    const c = await this.find(id);
    if (c.status === 'CANCELLED') throw new ConflictException('Cuộc kiểm tra đã huỷ.');
    await this.checkAction(id, dto);
    const a = await this.prisma.controlAction.create({ data: { checkId: id, content: dto.content, ownerSeat: dto.ownerSeat, dueOn: new Date(dto.dueOn), findingId: dto.findingId || null } });
    if (c.status === 'CONCLUDED') await this.tellOwner(a.ownerSeat, a.content, a.dueOn, c);
    return a;
  }

  @Patch(':id/actions/:aid')
  @Need('ic.work')
  async updateAction(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @Body(body(ActionDto)) dto: ActionDto) {
    const a = await this.action(id, aid);
    if (a.status !== 'OPEN') throw new ConflictException('Kiến nghị đã báo hoàn thành, không sửa được.');
    await this.checkAction(id, dto);
    return this.prisma.controlAction.update({ where: { id: aid }, data: { content: dto.content, ownerSeat: dto.ownerSeat, dueOn: new Date(dto.dueOn), findingId: dto.findingId || null } });
  }

  @Delete(':id/actions/:aid')
  @Need('ic.work')
  async removeAction(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string) {
    const a = await this.action(id, aid);
    if (a.status !== 'OPEN' || (a.updates as unknown[]).length) throw new ConflictException('Kiến nghị đã có cập nhật nên không xoá được.');
    await this.prisma.controlAction.delete({ where: { id: aid } });
    return { ok: true };
  }

  private async data(dto: CheckDto) {
    if (dto.endOn < dto.startOn) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu.');
    if (dto.unitSeat && !(await this.prisma.position.findUnique({ where: { code: dto.unitSeat } }))) throw new BadRequestException('Không tìm thấy vị trí đơn vị được kiểm tra.');
    if (dto.projectCode && !(await this.prisma.project.findUnique({ where: { code: dto.projectCode } }))) throw new BadRequestException('Không tìm thấy dự án.');
    const item = dto.itemId ? await this.prisma.controlItem.findUnique({ where: { id: dto.itemId } }) : null;
    if (dto.itemId && !item) throw new BadRequestException('Không tìm thấy nội dung kế hoạch.');
    if (!item && !dto.adHoc) throw new BadRequestException('Chọn nội dung trong kế hoạch, hoặc đánh dấu kiểm tra đột xuất.');
    if (dto.dataFrom && dto.dataTo && dto.dataTo < dto.dataFrom) throw new BadRequestException('Kỳ dữ liệu: ngày cuối phải sau ngày đầu.');
    const relatedSeats = [...new Set(dto.relatedSeats ?? [])].filter((s) => s !== dto.unitSeat);
    const leaderId = dto.leaderId || null;
    const memberIds = [...new Set(dto.memberIds ?? [])].filter((u) => u !== leaderId);
    const riskIds = [...new Set(dto.riskIds ?? [])];
    const people = [...memberIds, ...(leaderId ? [leaderId] : [])];
    if ((await this.prisma.position.count({ where: { code: { in: relatedSeats } } })) !== relatedSeats.length) throw new BadRequestException('Không tìm thấy vị trí liên quan.');
    if ((await this.prisma.user.count({ where: { id: { in: people } } })) !== people.length) throw new BadRequestException('Không tìm thấy người trong đoàn kiểm tra.');
    if ((await this.prisma.risk.count({ where: { id: { in: riskIds } } })) !== riskIds.length) throw new BadRequestException('Không tìm thấy rủi ro trọng tâm.');
    return {
      title: dto.title, itemId: item?.id ?? null, adHoc: dto.adHoc ?? false, area: dto.area || item?.area || '', scope: dto.scope ?? '', unitSeat: dto.unitSeat || null, projectCode: dto.projectCode || null,
      startOn: new Date(dto.startOn), endOn: new Date(dto.endOn),
      purpose: dto.purpose ?? '', basis: dto.basis ?? '', method: dto.method ?? 'ONSITE', dataFrom: dto.dataFrom ? new Date(dto.dataFrom) : null, dataTo: dto.dataTo ? new Date(dto.dataTo) : null,
      leaderId, memberIds, relatedSeats, requestedDocs: dto.requestedDocs ?? '', riskIds, note: dto.note ?? '', planText: dto.planText ?? '',
    };
  }

  private async checkAction(checkId: string, dto: ActionDto) {
    if (!(await this.prisma.position.findUnique({ where: { code: dto.ownerSeat } }))) throw new BadRequestException('Không tìm thấy vị trí chịu trách nhiệm.');
    if (dto.findingId && !(await this.prisma.controlFinding.findFirst({ where: { id: dto.findingId, checkId } }))) throw new BadRequestException('Phát hiện không thuộc cuộc kiểm tra này.');
  }

  private async tellUnit(c: ControlCheck, title: string, text: string) {
    if (c.unitSeat) await this.notifications.notify(await this.notifications.holdersOf(c.unitSeat), { title, body: text, link: checkLink(c.id) });
  }

  /** L29: the unit checked, the seats concerned, the heads of their departments and the team hear of the check. */
  private async announce(c: ControlCheck, title: string, actor: string) {
    const seats = [...(c.unitSeat ? [c.unitSeat] : []), ...c.relatedSeats];
    const all = [...new Set([...seats, ...(await headSeats(this.prisma, seats))])];
    const people = (await Promise.all(all.map((s) => this.notifications.holdersOf(s)))).flat();
    const team = [...(c.leaderId ? [c.leaderId] : []), ...c.memberIds];
    const body = `Từ ${vn(day(c.startOn))} đến ${vn(day(c.endOn))} · chuẩn bị hồ sơ theo yêu cầu`;
    await this.notifications.notify([...people, ...team].filter((u) => u !== actor), { title, body, link: checkLink(c.id) });
  }

  /** Those told of the check may open it: related seats, the heads of the departments concerned, the team. */
  private async concerned(c: ControlCheck, req: AuthedRequest) {
    if (c.leaderId === req.auth.sub || c.memberIds.includes(req.auth.sub)) return true;
    const seats = [...(c.unitSeat ? [c.unitSeat] : []), ...c.relatedSeats];
    return [...seats, ...(await headSeats(this.prisma, seats))].some((s) => req.auth.positions.includes(s));
  }

  private async tellOwner(seat: string, content: string, dueOn: Date, c: ControlCheck) {
    await this.notifications.notify(await this.notifications.holdersOf(seat), { title: `Kiến nghị cần khắc phục: ${content}`.slice(0, 300), body: `${c.code} · hạn ${vn(day(dueOn))}`, link: '/theo-doi-kien-nghi' });
  }

  private async find(id: string) {
    const c = await this.prisma.controlCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy cuộc kiểm tra.');
    return c;
  }

  private async open(id: string) {
    const c = await this.find(id);
    if (c.status === 'CONCLUDED' || c.status === 'CANCELLED') throw new ConflictException('Cuộc kiểm tra đã kết thúc.');
    return c;
  }

  private async action(checkId: string, id: string) {
    const a = await this.prisma.controlAction.findFirst({ where: { id, checkId } });
    if (!a) throw new NotFoundException('Không tìm thấy kiến nghị.');
    return a;
  }
}

const vn = (d: string | null) => (d ? d.split('-').reverse().join('/') : '');
