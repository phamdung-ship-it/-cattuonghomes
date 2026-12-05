import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Unzip, UnzipInflate } from 'fflate';
import { diskStorage } from 'multer';
import { createReadStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import { INBOX } from '../dossier/tree';
import type { IntakeStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { DOC_TYPE_KEYS, DOC_TYPES, FIELDS, isDocType, type DocTypeKey, type FieldKey } from './doc-types';
import { enqueue, IntakeService, KHOI, type Choice } from './intake.service';
import { isStep, LIFE_STEPS, LOT_LIFE } from './lifecycle';
import { DocumentReader, type Reading } from './reader';

/** Spec TL-09: archives up to 2 GB are unpacked in the inbox; one file inside may be up to this size. */
const MAX_ARCHIVE = 2 * 1024 * 1024 * 1024;
const MAX_ENTRY = 300 * 1024 * 1024;
const STATUSES: IntakeStatus[] = ['QUEUED', 'READING', 'WAITING', 'FILED', 'UNCLASSIFIED', 'DUPLICATE', 'DRAFT', 'FAILED'];

class ManyDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[];
}

class ConfirmDto {
  @IsIn(DOC_TYPE_KEYS) docType!: DocTypeKey;
  @IsUUID() folderId!: string;
  @IsOptional() @IsString() @Length(0, 10) lotCode?: string | null;
  @IsOptional() @IsString() @Length(0, 5) stepCode?: string | null;
  @Transform(trim) @IsString() @Length(0, 500) title!: string;
  @Transform(trim) @IsString() @Length(0, 100) number!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày theo dạng năm-tháng-ngày.' }) issuedOn?: string | null;
  @Transform(trim) @IsString() @Length(0, 300) issuer!: string;
  @IsObject() fields!: Record<string, string>;
}

class AssignDto {
  @IsString() @Length(1, 10) projectCode!: string;
}

/** Names in zips made on Windows and macOS often carry UTF-8 bytes without the flag that says so. */
function entryName(name: string) {
  if (!/[\u0080-ÿ]/.test(name)) return name;
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('�') ? name : utf8;
}

async function* unzipEntries(path: string, skipped: string[]) {
  const done: { path: string; data: Buffer }[] = [];
  const unzip = new Unzip((f) => {
    const name = entryName(f.name);
    if (name.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(name)) return;
    if (f.originalSize && f.originalSize > MAX_ENTRY) return void skipped.push(name);
    const chunks: Uint8Array[] = [];
    let size = 0;
    f.ondata = (err, chunk, final) => {
      if (err) return void skipped.push(name);
      size += chunk.length;
      if (size > MAX_ENTRY) { f.terminate(); return void skipped.push(name); }
      chunks.push(chunk);
      if (final) done.push({ path: name, data: Buffer.concat(chunks) });
    };
    f.start();
  });
  unzip.register(UnzipInflate);
  for await (const chunk of createReadStream(path)) {
    unzip.push(chunk as Uint8Array);
    while (done.length) yield done.shift()!;
  }
  unzip.push(new Uint8Array(0), true);
  while (done.length) yield done.shift()!;
}

/** Spec 16: papers dropped in the inbox, what the reader made of them, and the queue a person confirms. */
@Controller()
export class IntakeController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(IntakeService) private readonly intake: IntakeService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get('intake/:project')
  @Need('pm.dossier.view', 'pm.dossier')
  async list(@Param('project') project: string, @Query('status') status: string | undefined, @Query('only') only: string | undefined, @Req() req: AuthedRequest) {
    const wanted = status?.split(',').filter((s): s is IntakeStatus => STATUSES.includes(s as IntakeStatus));
    // The Khối inbox lists every project's papers, and those still waiting for one.
    const scope = project === KHOI ? {} : { projectCode: project };
    const today = new Date(`${vnDay(new Date())}T00:00:00+07:00`);
    const auto = { status: 'FILED' as const, confirmedById: null };
    const extra = only === 'today' ? { createdAt: { gte: today } } : only === 'auto' ? auto : {};
    const [items, counts, filed, projects, received, autoFiled] = await Promise.all([
      this.prisma.intakeItem.findMany({ where: { ...scope, ...extra, ...(wanted?.length && { status: { in: wanted } }) }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.intakeItem.groupBy({ by: ['status'], where: scope, _count: true }),
      this.prisma.intakeItem.findMany({ where: { ...scope, status: 'FILED' }, select: { docType: true, corrections: true, confirmedById: true } }),
      this.prisma.project.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true, displayName: true } }),
      this.prisma.intakeItem.count({ where: { ...scope, createdAt: { gte: today } } }),
      this.prisma.intakeItem.count({ where: { ...scope, ...auto } }),
    ]);
    const leaves = new Map(await Promise.all([...new Set(items.flatMap((i) => (i.projectCode ? [i.projectCode] : [])))].map(async (p) => [p, await this.intake.leaves(p)] as const)));
    const files = new Map((await this.prisma.storedFile.findMany({ where: { documentId: { in: items.map((i) => i.documentId) }, latest: true }, select: { documentId: true, id: true, name: true, size: true } })).map((f) => [f.documentId, f]));
    // TL-08: how often a person had to change the reader's answer, by kind of paper.
    const accuracy = DOC_TYPE_KEYS.map((k) => {
      const rows = filed.filter((f) => f.docType === k);
      return { docType: k, label: DOC_TYPES[k].label, filed: rows.length, auto: rows.filter((r) => !r.confirmedById).length, corrected: rows.filter((r) => Object.keys(r.corrections as object).length).length };
    }).filter((a) => a.filed);
    return {
      configured: this.reader.configured(),
      canConfirm: can(req.auth, 'pm.intake'),
      canUpload: can(req.auth, 'pm.dossier'),
      projects: projects.map((p) => ({ code: p.code, name: p.displayName ?? p.name })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      received, autoFiled,
      // A project's own inbox folder, so a paper dropped while a project is chosen goes straight into it.
      inbox: project === KHOI ? null : (await this.prisma.dossierFolder.findFirst({ where: { projectCode: project, parentId: null, code: INBOX }, select: { id: true } }))?.id ?? null,
      accuracy,
      items: items.map((i) => {
        const f = files.get(i.documentId);
        // «Tệp gốc» is what the person dropped; filing renames the stored file under the naming rule.
        const r = i.result as Partial<Reading> & { filed?: Choice };
        const mine = leaves.get(i.projectCode ?? '') ?? [];
        // Once filed, what the person confirmed; before, what the reader proposes.
        const folder = r.filed ? mine.find((l) => l.id === r.filed!.folderId) : r.folderId !== undefined ? mine.find((l) => l.id === r.folderId) : r.folderIndex !== undefined ? mine[r.folderIndex] : undefined;
        const lotCode = r.filed ? r.filed.lotCode : r.lotCode || folder?.lotCode || null;
        const stepCode = r.filed ? r.filed.stepCode : r.stepCode || null;
        const fields = r.filed ? Object.keys(r.filed.fields) : (r.fields ?? []).filter((x) => x.value).map((x) => x.key);
        return {
          id: i.id, projectCode: i.projectCode, status: i.status, fileId: f?.id ?? null, name: (r as { originalName?: string }).originalName ?? f?.name ?? '', savedAs: f?.name ?? '', size: f?.size ?? 0, hint: i.hint,
          docType: i.docType, typeLabel: i.docType && i.docType in DOC_TYPES ? DOC_TYPES[i.docType as DocTypeKey].label : null,
          confidence: i.confidence, title: r.title ?? '', number: r.number ?? '', reasons: i.reasons, error: i.error, createdAt: i.createdAt,
          lotCode, stepCode: lotCode ? stepCode : null, read: fields.map((k) => FIELDS[k as FieldKey] ?? k), folder: folder?.path ?? null,
          auto: i.status === 'FILED' && !i.confirmedById,
        };
      }),
    };
  }

  @Get('intake/item/:id')
  @Need('pm.dossier.view', 'pm.dossier')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    const projectCode = item.projectCode ?? '';
    const [file, lots, leaves, projects, seats] = await Promise.all([
      this.prisma.storedFile.findFirst({ where: { documentId: item.documentId, latest: true }, select: { id: true, name: true, mime: true, size: true, ownerId: true } }),
      this.prisma.lot.findMany({ where: { projectCode }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      projectCode ? this.intake.leaves(projectCode) : [],
      this.prisma.project.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true, displayName: true } }),
      this.prisma.position.findMany({ select: { code: true, title: true } }),
    ]);
    const seatTitle = new Map(seats.map((x) => [x.code, x.title]));
    const r = item.result as Partial<Reading> & { filed?: Choice };
    const choice: Choice | null = r.filed ?? (r.docType && r.docType in DOC_TYPES ? this.intake.choiceOf(r as Reading, leaves, lots.map((l) => l.code)) : null);
    const number = choice && (choice.docType === 'CONTRACT' && !choice.fields.isAppendix ? choice.number : choice.fields.contractNumber);
    const contract = number && projectCode ? await this.prisma.contract.findFirst({ where: { projectCode, number }, select: { number: true, name: true, contractor: true, value: true, appendixValue: true, settledValue: true, paid: true, status: true } }) : null;
    const privateOk = can(req.auth, 'pm.dossier.private');
    return {
      id: item.id, projectCode: item.projectCode, status: item.status, hint: item.hint, reasons: item.reasons, error: item.error, models: item.models,
      file, reading: item.docType || r.docType ? r : null, choice,
      confidence: Object.fromEntries((r.fields ?? []).map((f) => [f.key, f.confidence])),
      typeConfidence: r.typeConfidence ?? null, folderConfidence: r.folderConfidence ?? null, signed: r.signed ?? null, summary: r.summary ?? '',
      contract: contract && { ...contract, value: contract.value.toFixed(0), appendixValue: contract.appendixValue?.toFixed(0) ?? null, settledValue: contract.settledValue?.toFixed(0) ?? null, paid: contract.paid.toFixed(0) },
      canConfirm: can(req.auth, 'pm.intake') && item.status !== 'FILED' && !!projectCode,
      canAssign: can(req.auth, 'pm.dossier') && item.status !== 'FILED',
      canUnfile: item.status === 'FILED' && !!(item.result as { undo?: unknown }).undo && can(req.auth, 'pm.intake') && (!item.docType || !isDocType(item.docType) || can(req.auth, DOC_TYPES[item.docType].confirm)),
      canDiscard: can(req.auth, 'pm.dossier') && item.status !== 'FILED' && item.status !== 'READING',
      options: {
        projects: projects.map((p) => ({ value: p.code, label: `${p.code} · ${p.displayName ?? p.name}` })),
        // Each kind is confirmed by the owner of the book it writes to: say so before the person tries.
        docTypes: DOC_TYPE_KEYS.map((k) => ({ key: k, label: DOC_TYPES[k].label, fields: DOC_TYPES[k].fields, steps: DOC_TYPES[k].steps, mustConfirm: DOC_TYPES[k].mustConfirm, allowed: can(req.auth, DOC_TYPES[k].confirm), owner: seatTitle.get(DOC_TYPES[k].owner) ?? DOC_TYPES[k].owner })),
        fields: FIELDS,
        folders: leaves.filter((l) => privateOk || !l.private).map((l) => ({ id: l.id, path: l.path })),
        lots,
        steps: LIFE_STEPS.map((x) => ({ code: x.code, name: x.name })),
      },
    };
  }

  /** TL-03: the person checks the paper beside what was read, corrects it and files it. */
  @Post('intake/item/:id/confirm')
  @HttpCode(200)
  @Need('pm.intake')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body(body(ConfirmDto)) dto: ConfirmDto, @Req() req: AuthedRequest) {
    const type = DOC_TYPES[dto.docType];
    if (!can(req.auth, type.confirm)) throw new ForbiddenException(`«${type.label}» do chủ dữ liệu của sổ đó xác nhận; bạn chưa có quyền này.`);
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    if (!item.projectCode) throw new BadRequestException('Chọn dự án cho tài liệu trước khi lưu.');
    const leaf = (await this.intake.leaves(item.projectCode)).find((l) => l.id === dto.folderId);
    if (leaf?.private && !can(req.auth, 'pm.dossier.private')) throw new ForbiddenException('Thư mục này chỉ người được phân quyền mới mở được.');
    const fields: Choice['fields'] = {};
    for (const [k, v] of Object.entries(dto.fields)) if (type.fields.includes(k as FieldKey) && typeof v === 'string' && v.trim()) fields[k as FieldKey] = v.trim().slice(0, 1000);
    await this.intake.apply(id, { docType: dto.docType, folderId: dto.folderId, lotCode: dto.lotCode || null, stepCode: dto.stepCode || null, title: dto.title, number: dto.number, issuedOn: dto.issuedOn || null, issuer: dto.issuer, fields }, req.auth.sub);
    return { ok: true };
  }

  /**
   * «Xác nhận đã chọn»: papers waiting only because their kind always needs a person (no doubt was raised) are filed as
   * read, in one go. Anything with a reason stays for the item pane (customer 02/12: 541 DHP papers waited one by one).
   */
  @Post('intake/confirm-many')
  @HttpCode(200)
  @Need('pm.intake')
  async confirmMany(@Body(body(ManyDto)) dto: ManyDto, @Req() req: AuthedRequest) {
    const items = await this.prisma.intakeItem.findMany({ where: { id: { in: dto.ids }, status: 'WAITING' } });
    const done: string[] = [], skipped: { id: string; reason: string }[] = [];
    const trees = new Map<string, { leaves: Awaited<ReturnType<IntakeService['leaves']>>; lots: string[] }>();
    for (const item of items) {
      const type = isDocType(item.docType ?? '') ? DOC_TYPES[item.docType as DocTypeKey] : null;
      const why = !item.projectCode ? 'Chưa có dự án' : !type ? 'Chưa có loại tài liệu' : item.reasons.length ? item.reasons[0]! : !can(req.auth, type.confirm) ? `«${type.label}» do chủ dữ liệu của sổ đó xác nhận` : null;
      if (why) { skipped.push({ id: item.id, reason: why }); continue; }
      if (!trees.has(item.projectCode!)) {
        const lots = await this.prisma.lot.findMany({ where: { projectCode: item.projectCode! }, select: { code: true } });
        trees.set(item.projectCode!, { leaves: await this.intake.leaves(item.projectCode!), lots: lots.map((l) => l.code) });
      }
      const { leaves, lots } = trees.get(item.projectCode!)!;
      const choice = this.intake.choiceOf(item.result as unknown as Reading, leaves, lots);
      const leaf = leaves.find((l) => l.id === choice.folderId);
      if (!leaf) { skipped.push({ id: item.id, reason: 'Chưa chọn được thư mục lưu' }); continue; }
      if (leaf.private && !can(req.auth, 'pm.dossier.private')) { skipped.push({ id: item.id, reason: 'Thư mục chỉ người được phân quyền mở' }); continue; }
      try {
        await this.intake.apply(item.id, choice, req.auth.sub);
        done.push(item.id);
      } catch (e) {
        skipped.push({ id: item.id, reason: (e as Error).message });
      }
    }
    for (const id of dto.ids) if (!items.some((i) => i.id === id)) skipped.push({ id, reason: 'Không còn chờ xác nhận' });
    return { done: done.length, skipped };
  }

  /** The owner of the book a paper wrote to takes it back out, to correct it or delete it. */
  @Post('intake/item/:id/unfile')
  @HttpCode(200)
  @Need('pm.intake')
  async unfile(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id }, select: { docType: true } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    const type = item.docType && isDocType(item.docType) ? DOC_TYPES[item.docType] : null;
    if (type && !can(req.auth, type.confirm)) throw new ForbiddenException(`«${type.label}» do chủ dữ liệu của sổ đó huỷ nạp; bạn chưa có quyền này.`);
    await this.intake.unfile(id, req.auth.sub);
    return { ok: true };
  }

  @Delete('intake/item/:id')
  @Need('pm.dossier')
  async discard(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.intake.discard(id, req.auth.sub);
    return { ok: true };
  }

  /** A paper from the Khối inbox goes to the project a person picks, and is read again there. */
  @Post('intake/item/:id/project')
  @HttpCode(200)
  @Need('pm.dossier')
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body(body(AssignDto)) dto: AssignDto) {
    await this.intake.assign(id, dto.projectCode);
    return { ok: true };
  }

  @Post('intake/item/:id/retry')
  @HttpCode(200)
  @Need('pm.dossier')
  async retry(@Param('id', ParseUUIDPipe) id: string) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    if (item.status === 'FILED') throw new BadRequestException('Tài liệu đã lưu thì không đọc lại.');
    await this.prisma.intakeItem.update({ where: { id }, data: { status: 'QUEUED', attempts: 0, error: null } });
    return { ok: true };
  }

  /** Papers put in the inbox before the reader was switched on are read too. */
  @Post('intake/:project/scan')
  @HttpCode(200)
  @Need('pm.dossier')
  async scan(@Param('project') project: string) {
    const inbox = await this.prisma.dossierFolder.findFirst({ where: { projectCode: project, parentId: null, code: INBOX } });
    if (!inbox) return { queued: 0 };
    const files = await this.prisma.storedFile.findMany({ where: { ownerType: DOSSIER_OWNER, ownerId: inbox.id, latest: true, deletedAt: null }, select: { documentId: true, ownerId: true } });
    const known = new Set((await this.prisma.intakeItem.findMany({ where: { documentId: { in: files.map((f) => f.documentId) } }, select: { documentId: true } })).map((i) => i.documentId));
    for (const f of files.filter((x) => !known.has(x.documentId))) await enqueue(this.prisma, f);
    return { queued: files.filter((x) => !known.has(x.documentId)).length };
  }

  @Post('intake/:project/archive')
  @Need('pm.dossier')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: MAX_ARCHIVE } }))
  async archive(@Param('project') project: string, @UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    if (!upload) throw new BadRequestException('Chưa chọn tệp nén.');
    try {
      const name = Buffer.from(upload.originalname, 'latin1').toString('utf8');
      if (!/\.zip$/i.test(name)) throw new BadRequestException('Hộp nạp nhận tệp .zip; tệp .rar, .7z hãy giải nén rồi kéo cả thư mục vào.');
      const skipped: string[] = [];
      const done = await this.intake.addToInbox(project, unzipEntries(upload.path, skipped), req.auth.sub);
      return { added: done.added, skipped: [...skipped, ...done.skipped] };
    } finally {
      await unlink(upload.path).catch(() => undefined);
    }
  }

  /** The lot's flow, step by step; a step lists every paper filed for it, so payment shows each claim. */
  @Get('projects/:project/lots/:code/life')
  @UseGuards(AccessTokenGuard)
  async life(@Param('project') project: string, @Param('code') code: string) {
    const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code } } });
    if (!lot) throw new NotFoundException('Không tìm thấy gói.');
    const closed = (await this.prisma.lotStep.findMany({ where: { projectCode: project, lotCode: code } })).filter((c) => isStep(c.code));
    const filed = (await this.prisma.intakeItem.findMany({ where: { projectCode: project, status: 'FILED' }, select: { documentId: true, result: true } }))
      .map((i) => ({ documentId: i.documentId, c: (i.result as { filed?: Choice }).filed }))
      .filter((i): i is { documentId: string; c: Choice } => i.c?.lotCode === code && !!i.c.stepCode);
    const ids = [...new Set([...closed.flatMap((c) => (c.documentId ? [c.documentId] : [])), ...filed.map((i) => i.documentId)])];
    const files = new Map((await this.prisma.storedFile.findMany({ where: { documentId: { in: ids }, latest: true, deletedAt: null }, select: { documentId: true, id: true, name: true } })).map((f) => [f.documentId, f]));
    const byCode = new Map(closed.map((c) => [c.code, c]));
    // The current stage is the first one not fully closed; later stages are «not yet».
    const current = LOT_LIFE.find((st) => st.steps.some((x) => !byCode.has(x.code)))?.no ?? null;
    const papers = (step: string, fallback?: string | null) => {
      const mine = filed.filter((i) => i.c.stepCode === step && files.has(i.documentId)).map((i) => ({
        id: files.get(i.documentId)!.id, name: files.get(i.documentId)!.name, title: i.c.title, number: i.c.number, issuedOn: i.c.issuedOn, period: i.c.fields.period ?? null,
      }));
      // Steps closed before papers carried their filing record still show their one paper.
      if (!mine.length && fallback && files.has(fallback)) mine.push({ id: files.get(fallback)!.id, name: files.get(fallback)!.name, title: '', number: '', issuedOn: null, period: null });
      return mine.sort((x, y) => (x.issuedOn ?? '').localeCompare(y.issuedOn ?? ''));
    };
    // A step counts as having its dossier only when a paper is on file: a step closed without one is still owed.
    const stages = LOT_LIFE.map((st) => ({
      no: st.no, name: st.name, repeats: st.repeats ?? null,
      steps: st.steps.map((x) => {
        const c = byCode.get(x.code);
        const p = papers(x.code, c?.documentId);
        return { ...x, state: c && p.length ? 'done' : current !== null && st.no <= current ? 'waiting' : 'later', closedOn: c ? day(c.closedOn) : null, missing: !!c && !p.length, papers: p };
      }),
    }));
    return {
      lot: { code: lot.code, name: lot.name, planDecisionRef: lot.planDecisionRef, planDecidedOn: day(lot.planDecidedOn) },
      done: stages.flatMap((st) => st.steps).filter((x) => x.state === 'done').length, total: LIFE_STEPS.length, current, stages,
    };
  }
}
