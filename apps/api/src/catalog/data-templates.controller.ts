import { BadRequestException, ForbiddenException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { zipSync } from 'fflate';
import { can } from '@home/auth';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, textWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { ScheduleService } from '../schedule/schedule.service';
import { dynamicLists, LOADERS, planRows, type Plan } from './data-loaders';
import { fileName, readTemplate, TEMPLATES, templateWorkbook, TemplateError, type TemplateSpec } from './data-templates';

/** The same note on many rows is said once, with how many rows it is about. */
function grouped(issues: { row: number; message: string }[]) {
  const by = new Map<string, number[]>();
  for (const i of issues) for (const m of i.message.split('; ')) by.set(m, [...(by.get(m) ?? []), i.row]);
  return [...by].map(([message, rows]) => ({ row: rows[0]!, message: rows.length > 1 ? `${message} (${rows.length} dòng)` : message }));
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_ROWS = 5000;
export const BATCH_RULE = 'IMPORT_BATCH';
const BATCH_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'DRAFT'] as const;

/**
 * «Nạp dữ liệu từ Excel»: the 19 templates the Khối fills for every project. Anyone signed in may download a blank
 * one to pass on; loading a file, or downloading one filled with what the app holds, needs the right of that table.
 */
@Controller('data-templates')
@UseGuards(AccessTokenGuard)
export class DataTemplatesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    // SCR-CM-17: a batch writes only once approved, and writes what was checked, as its preparer.
    approvals.onApproved(BATCH_RULE, async (r) => {
      const b = await this.prisma.importBatch.findFirst({ where: { requestId: r.id, status: 'PENDING' } });
      if (!b?.file) return;
      const t = this.spec(b.template);
      const { plan } = await this.planFile(t, Buffer.from(b.file), b.createdById ?? r.createdById);
      if (plan.errors.length && !b.skipErrors) throw new BadRequestException(`Lô ${b.code}: dữ liệu đã thay đổi từ lúc kiểm tra, ${plan.errors.length} dòng không còn hợp lệ. Trả lại để lập lô mới.`);
      await this.prisma.$transaction(async (tx) => { for (const w of plan.writes) await w(tx); }, { timeout: 120_000, maxWait: 10_000 });
      for (const p of plan.projects) await this.plans.recalc(p);
      await this.prisma.importBatch.update({ where: { id: b.id }, data: { status: 'APPROVED', writtenAt: new Date(), created: plan.created, updated: plan.updated, file: null } });
    });
  }

  /** «Tạo lô»: the checked file becomes a batch that waits for approval before anything is written. */
  @Post(':key/batches')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async batch(@Param('key') key: string, @Query('skipErrors') skipErrors: string | undefined, @Query('project') project: string | undefined, @UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    const { plan, rows } = await this.plan(key, upload, req);
    const valid = plan.created + plan.updated + plan.unchanged;
    if (plan.errors.length && !skipErrors) throw new BadRequestException(`${plan.errors.length} dòng có lỗi: sửa tệp, hoặc chọn chỉ nạp các dòng đúng.`);
    if (!plan.created && !plan.updated) throw new BadRequestException('Tệp không có dòng nào mới hay cần cập nhật.');
    const t = this.spec(key);
    const year = new Date().getFullYear();
    const n = (await this.prisma.importBatch.count({ where: { code: { startsWith: `LO-${year}-` } } })) + 1;
    const code = `LO-${year}-${String(n).padStart(4, '0')}`;
    const b = await this.prisma.importBatch.create({
      data: { code, template: t.key, title: t.title, projectCode: project || null, fileName: upload!.originalname, sha256: createHash('sha256').update(upload!.buffer).digest('hex'), file: new Uint8Array(upload!.buffer),
        rowsRead: rows, rowsValid: valid, rowsError: plan.errors.length, rowsExcluded: skipErrors ? plan.errors.length : 0, created: plan.created, updated: plan.updated,
        report: plan.errors.slice(0, 500) as unknown as Prisma.InputJsonValue, skipErrors: !!skipErrors, createdById: req.auth.sub },
    });
    const r = await this.approvals.submit({ ruleCode: BATCH_RULE, docRef: code, title: `Lô nhập ${code} · ${t.key} ${t.title}`, amount: 0, link: `/nap-du-lieu?tab=lo&id=${b.id}`, projectCode: project || null, createdById: req.auth.sub });
    await this.prisma.importBatch.update({ where: { id: b.id }, data: { requestId: r.id } });
    return { id: b.id, code, requestId: r.id };
  }

  @Get()
  async list(@Req() req: AuthedRequest) {
    return Promise.all(TEMPLATES.map(async (t) => {
      const loader = LOADERS[t.key]!;
      const allowed = loader.perm.every((p) => can(req.auth, p));
      return { key: t.key, title: t.title, owner: t.owner, when: t.when, file: fileName(t), canLoad: allowed, count: allowed ? await loader.count(this.prisma) : null };
    }));
  }

  /** Every blank template in one zip, the set to send a new project's team. */
  @Get('all.zip')
  async all(@Res() res: Response) {
    const lists = await dynamicLists(this.prisma);
    const files = Object.fromEntries(await Promise.all(TEMPLATES.map(async (t) => [fileName(t), new Uint8Array(await templateWorkbook(t, [], lists))] as const)));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('Bộ mẫu nhập liệu ERP Khối Home.zip')}`);
    res.send(Buffer.from(zipSync(files, { level: 0 })));
  }

  @Get(':key/file')
  async file(@Param('key') key: string, @Query('filled') filled: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const t = this.spec(key);
    if (filled) this.allow(t, req);
    const rows = filled ? await LOADERS[t.key]!.dump(this.prisma) : [];
    res.setHeader('Content-Type', XLSX);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName(t))}`);
    res.send(await templateWorkbook(t, rows, await dynamicLists(this.prisma)));
  }

  /** What loading the file would do, row by row; nothing is written. */
  @Post(':key/check')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async check(@Param('key') key: string, @UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    const { plan, rows } = await this.plan(key, upload, req);
    return this.summary(plan, rows);
  }

  /** Loads the file in one transaction: only when every row is right, or with `skipErrors` the right rows only. */
  @Post(':key/load')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async load(@Param('key') key: string, @Query('skipErrors') skipErrors: string | undefined, @UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    const { plan, rows } = await this.plan(key, upload, req);
    // Rows with a problem never reach `writes`, so loading «the right rows only» is the same plan without the stop.
    if (plan.errors.length && !skipErrors) return { ...this.summary(plan, rows), loaded: false };
    await this.prisma.$transaction(async (tx) => { for (const w of plan.writes) await w(tx); }, { timeout: 120_000, maxWait: 10_000 });
    // Milestones and finished legal steps move the plan; the scheduler recomputes the dates after them.
    for (const p of plan.projects) await this.plans.recalc(p);
    return { ...this.summary(plan, rows), loaded: true };
  }

  private spec(key: string): TemplateSpec {
    const t = TEMPLATES.find((x) => x.key === key);
    if (!t) throw new NotFoundException('Không có mẫu này.');
    return t;
  }

  private allow(t: TemplateSpec, req: AuthedRequest) {
    if (!LOADERS[t.key]!.perm.every((p) => can(req.auth, p))) throw new ForbiddenException(`Bạn chưa có quyền nạp «${t.key} ${t.title}». Gửi tệp cho ${t.owner}.`);
  }

  private async plan(key: string, upload: Express.Multer.File | undefined, req: AuthedRequest) {
    const t = this.spec(key);
    this.allow(t, req);
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException(`Chọn tệp .xlsx theo mẫu «${t.key} ${t.title}».`);
    return this.planFile(t, upload.buffer, req.auth.sub);
  }

  private async planFile(t: TemplateSpec, buffer: Buffer, by: string) {
    const loader = LOADERS[t.key]!;
    let raw;
    try { raw = await readTemplate(t, buffer); } catch (e) { throw new BadRequestException(e instanceof TemplateError ? e.message : 'Không đọc được tệp Excel.'); }
    raw = raw.filter((r) => !loader.skip?.(r));
    if (!raw.length) throw new BadRequestException('Tệp chưa có dòng nào ở sheet «Dữ liệu».');
    if (raw.length > MAX_ROWS) throw new BadRequestException(`Tệp có ${raw.length} dòng; mỗi lần nạp tối đa ${MAX_ROWS} dòng, hãy chia tệp.`);
    const plan = await planRows(t, raw, { prisma: this.prisma, plans: this.plans, by });
    return { plan, rows: raw.length };
  }

  private summary(plan: Plan, rows: number) {
    const byRow = (a: { row: number }, b: { row: number }) => a.row - b.row;
    return { rows, created: plan.created, updated: plan.updated, unchanged: plan.unchanged, errors: plan.errors.sort(byRow), warnings: grouped(plan.warnings.sort(byRow)) };
  }
}

/** SCR-CM-17 batch list: «Lô nhập của tôi» or every batch, newest first; the file itself never leaves the server. */
@Controller('import-batches')
@UseGuards(AccessTokenGuard)
export class ImportBatchesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const statuses = listParam(q.status, BATCH_STATUSES);
    const where: Prisma.ImportBatchWhereInput = {
      ...(q.mine === 'true' && { createdById: req.auth.sub }), ...(statuses && { status: { in: statuses } }), ...(q.template && { template: { in: q.template.split(',') } }),
      ...(q.project && { projectCode: { in: q.project.split(',') } }), ...textWhere(q.q, ['code', 'title', 'fileName', 'template']),
    };
    const page = await paged(this.prisma.importBatch.findMany({ where, omit: { file: true, report: true }, ...pageArgs(q, ['createdAt', 'code', 'writtenAt?'], 'createdAt:desc') }), this.prisma.importBatch.count({ where }));
    const ids = [...new Set(page.items.map((b) => b.createdById).filter((x): x is string => !!x))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return { ...page, items: page.items.map((b) => ({ ...b, createdBy: b.createdById ? names.get(b.createdById) ?? null : null })), templates: TEMPLATES.map((t) => ({ value: t.key, label: `${t.key} ${t.title}` })) };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.prisma.importBatch.findUnique({ where: { id }, omit: { file: true } });
    if (!b) throw new NotFoundException('Không tìm thấy lô nhập.');
    const request = b.requestId ? await this.prisma.approvalRequest.findUnique({ where: { id: b.requestId }, select: { id: true, status: true, currentStep: true } }) : null;
    return { ...b, request };
  }
}
