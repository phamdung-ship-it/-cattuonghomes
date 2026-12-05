import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsObject, IsOptional, IsString, Length } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { sendDocx, writeDocx, type DocxBlock } from '../common/docx';
import type { LegalReport, Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { holdersOf, nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { executiveData, FIGURE_ROWS, REPORT_KIND, REPORT_SECTIONS, REPORT_STATUS, type Figures } from './executive';

export const REPORT_RULE = 'LEGAL_REPORT';
const ymd = /^\d{4}-\d{2}-\d{2}$/;

class ReportDto {
  @IsIn(Object.keys(REPORT_KIND)) kind!: string;
  @Transform(trim) @IsString() @Length(3, 300) title!: string;
  @IsDateString({ strict: true }) periodFrom!: string;
  @IsDateString({ strict: true }) periodTo!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) summary?: string;
  @IsObject() content!: Record<string, unknown>;
}

const monthOf = (t: string): [string, string] => {
  const [y, m] = t.split('-').map(Number);
  return [`${y}-${String(m).padStart(2, '0')}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
};
const cleanContent = (c: Record<string, unknown>) => Object.fromEntries(REPORT_SECTIONS.map(([k]) => [k, typeof c[k] === 'string' ? (c[k] as string).slice(0, 20_000) : '']));

/**
 * SCR-P06-01 «Bảng điều hành» and SCR-P06-03 «Báo cáo điều hành»: every count is split into verified and still waiting, each
 * number links to its list; a report freezes the period's figures when saved, goes to the head of Pháp chế (`LEGAL_REPORT`)
 * and is published once approved. Editing an approved report makes the next version.
 */
@Controller('legal/executive')
@UseGuards(AccessTokenGuard)
export class LegalExecutiveController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(REPORT_RULE, async (r) => {
      const rep = await this.prisma.legalReport.findFirst({ where: { approvalId: r.id, status: 'PENDING' } });
      if (!rep) return;
      const last = await this.prisma.approvalStep.findFirst({ where: { requestId: r.id, status: 'APPROVED' }, orderBy: { order: 'desc' }, select: { decidedById: true } });
      await this.prisma.legalReport.update({ where: { id: rep.id }, data: { status: 'APPROVED', approvedAt: new Date(), approvedById: last?.decidedById ?? null, returnNote: '' } });
    });
  }

  @Get('dashboard')
  @Need('legal.view')
  async dashboard(@Query('entity') entity?: string, @Query('from') fromQ?: string, @Query('to') toQ?: string) {
    const t = today();
    const [mf, mt] = monthOf(t);
    const from = fromQ && ymd.test(fromQ) ? fromQ : mf, to = toQ && ymd.test(toQ) ? toQ : mt;
    if (to < from) throw new BadRequestException('Đến ngày phải sau từ ngày.');
    const d = await executiveData(this.prisma, entity || null, from, to, t);
    return { at: new Date(), from, to, entity: entity || null, ...d };
  }

  @Get('figures')
  @Need('legal.view')
  async figures(@Query('from') from: string, @Query('to') to: string) {
    if (!ymd.test(from ?? '') || !ymd.test(to ?? '') || to < from) throw new BadRequestException('Chọn kỳ báo cáo.');
    return (await executiveData(this.prisma, null, from, to, today())).figures;
  }

  @Get('reports')
  @Need('legal.view')
  async list(@Req() req: AuthedRequest) {
    await this.catchUp();
    const leader = !can(req.auth, 'legal.records');
    const rows = await this.prisma.legalReport.findMany({ where: leader ? { status: 'APPROVED', publishedAt: { not: null } } : {}, orderBy: [{ periodTo: 'desc' }, { version: 'desc' }], take: 500 });
    const names = await this.names(rows.flatMap((r) => [r.createdById, r.approvedById]));
    return {
      canWrite: can(req.auth, 'legal.records'), kinds: REPORT_KIND, statuses: REPORT_STATUS, sections: REPORT_SECTIONS, figureRows: FIGURE_ROWS,
      items: rows.map((r) => ({ id: r.id, code: r.code, version: r.version, current: r.current, kind: r.kind, kindLabel: REPORT_KIND[r.kind], title: r.title, periodFrom: day(r.periodFrom), periodTo: day(r.periodTo), status: r.status, statusLabel: REPORT_STATUS[r.status], publishedAt: r.publishedAt, createdBy: names.get(r.createdById) ?? '', approvedBy: r.approvedById ? names.get(r.approvedById) ?? '' : '' })),
    };
  }

  @Get('reports/:id')
  @Need('legal.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const r = await this.report(id, req);
    const previous = await this.prisma.legalReport.findFirst({ where: { current: true, status: 'APPROVED', kind: r.kind, periodTo: { lt: r.periodFrom } }, orderBy: { periodTo: 'desc' } });
    const names = await this.names([r.createdById, r.approvedById]);
    const steps = r.approvalId ? await this.prisma.approvalStep.findMany({ where: { requestId: r.approvalId }, orderBy: { order: 'asc' }, select: { label: true, status: true, decidedAt: true, note: true } }) : [];
    const writer = can(req.auth, 'legal.records');
    return {
      ...this.view(r), createdBy: names.get(r.createdById) ?? '', approvedBy: r.approvedById ? names.get(r.approvedById) ?? '' : '', steps,
      previous: previous ? { id: previous.id, code: previous.code, figures: previous.figures } : null,
      kinds: REPORT_KIND, sections: REPORT_SECTIONS, figureRows: FIGURE_ROWS,
      can: { edit: writer && r.current, submit: writer && r.current && ['DRAFT', 'RETURNED'].includes(r.status), publish: writer && r.status === 'APPROVED' && !r.publishedAt },
    };
  }

  @Post('reports')
  @Need('legal.records')
  async create(@Body(body(ReportDto)) dto: ReportDto, @Req() req: AuthedRequest) {
    if (dto.periodTo < dto.periodFrom) throw new BadRequestException('Đến ngày phải sau từ ngày.');
    const code = await nextCode(this.prisma.legalReport, 'BCDH');
    const r = await this.prisma.legalReport.create({ data: { code, ...(await this.data(dto)), createdById: req.auth.sub } });
    return { id: r.id };
  }

  /** An approved report is kept as it was; the edit becomes the next version and goes for approval again. */
  @Put('reports/:id')
  @Need('legal.records')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReportDto)) dto: ReportDto, @Req() req: AuthedRequest) {
    const r = await this.report(id, req);
    if (!r.current) throw new ConflictException('Đây là phiên bản cũ.');
    if (r.status === 'PENDING') throw new ConflictException('Báo cáo đang chờ duyệt.');
    if (dto.periodTo < dto.periodFrom) throw new BadRequestException('Đến ngày phải sau từ ngày.');
    const data = await this.data({ ...dto, kind: r.kind });
    if (r.status !== 'APPROVED') {
      await this.prisma.legalReport.update({ where: { id }, data });
      return { id, newVersion: false };
    }
    const [, next] = await this.prisma.$transaction([
      this.prisma.legalReport.update({ where: { id }, data: { current: false } }),
      this.prisma.legalReport.create({ data: { code: r.code, version: r.version + 1, ...data, createdById: req.auth.sub } }),
    ]);
    return { id: next.id, newVersion: true };
  }

  @Post('reports/:id/submit')
  @HttpCode(200)
  @Need('legal.records')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.report(id, req);
    if (!r.current || !['DRAFT', 'RETURNED'].includes(r.status)) throw new ConflictException('Báo cáo không ở bước gửi duyệt.');
    const request = await this.approvals.submit({ ruleCode: REPORT_RULE, docRef: `LEGAL_REPORT/${r.code}/${r.version}`, title: `${r.code} · ${r.title}`.slice(0, 300), link: `/bao-cao-phap-che/${id}`, amount: 0, createdById: req.auth.sub, payload: { reportId: id } });
    await this.prisma.legalReport.update({ where: { id }, data: { status: 'PENDING', approvalId: request.id } });
    return { ok: true };
  }

  @Post('reports/:id/publish')
  @HttpCode(200)
  @Need('legal.records')
  async publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.report(id, req);
    if (r.status !== 'APPROVED' || r.publishedAt) throw new ConflictException('Chỉ phát hành báo cáo đã duyệt.');
    await this.prisma.legalReport.update({ where: { id }, data: { publishedAt: new Date() } });
    await this.notifications.notify(await holdersOf(this.prisma, 'HOME-BOD-01', 'HOME-ADM-01'), { title: `Báo cáo điều hành: ${r.title}`, link: `/bao-cao-phap-che/${id}` });
    return { ok: true };
  }

  /** «Tải Word» of the report: sections, then the frozen figures beside the previous approved period. */
  @Get('reports/:id/docx')
  @Need('legal.view')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const r = await this.report(id, req);
    const prev = await this.prisma.legalReport.findFirst({ where: { current: true, status: 'APPROVED', kind: r.kind, periodTo: { lt: r.periodFrom } }, orderBy: { periodTo: 'desc' } });
    const vn = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
    const content = r.content as Record<string, string>;
    const f = r.figures as unknown as Partial<Figures>;
    const p = (prev?.figures ?? {}) as unknown as Partial<Figures>;
    const blocks: DocxBlock[] = [
      { kind: 'p', text: 'BÁO CÁO ĐIỀU HÀNH PHÁP CHẾ', bold: true, align: 'center', size: 15 },
      { kind: 'p', text: `${r.title} · ${REPORT_KIND[r.kind]} · kỳ ${vn(r.periodFrom)} – ${vn(r.periodTo)}${r.version > 1 ? ` · phiên bản ${r.version}` : ''}`, italic: true, align: 'center' },
      ...(r.summary ? [{ kind: 'p' as const, text: r.summary }] : []),
      ...REPORT_SECTIONS.flatMap(([k, label]): DocxBlock[] => [{ kind: 'p', text: label, bold: true, indent: false }, { kind: 'p', text: content[k] || '—' }]),
      { kind: 'p', text: 'SỐ LIỆU KỲ', bold: true, indent: false },
      { kind: 'table', header: true, widths: [4, 2, 2, 3], rows: [['Chỉ số', 'Đã xác minh', 'Chờ xác minh', prev ? `Kỳ trước ${prev.code} (đã / chờ)` : 'Kỳ trước'], ...FIGURE_ROWS.map(([k, label]) => [label, String(f[k]?.da ?? '—'), String(f[k]?.cho ?? '—'), p[k] ? `${p[k]!.da} / ${p[k]!.cho}` : '—'])] },
      { kind: 'p', text: `Số liệu chụp lúc ${r.figuresAt?.toLocaleString('vi-VN') ?? '—'}; «chờ xác minh» chưa phải kết luận.`, italic: true },
    ];
    sendDocx(res, `${r.code}-${r.title}`, writeDocx({ blocks, foot: 'Phòng Pháp chế' }));
  }

  private async data(dto: ReportDto) {
    const figures = (await executiveData(this.prisma, null, dto.periodFrom, dto.periodTo, today())).figures;
    return {
      kind: dto.kind, title: dto.title, periodFrom: new Date(dto.periodFrom), periodTo: new Date(dto.periodTo), summary: dto.summary ?? '',
      content: cleanContent(dto.content), figures: figures as unknown as Prisma.InputJsonValue, figuresAt: new Date(),
    };
  }

  private view(r: LegalReport) {
    return {
      id: r.id, code: r.code, version: r.version, current: r.current, kind: r.kind, kindLabel: REPORT_KIND[r.kind], title: r.title, periodFrom: day(r.periodFrom), periodTo: day(r.periodTo),
      summary: r.summary, content: r.content, figures: r.figures, figuresAt: r.figuresAt, status: r.status, statusLabel: REPORT_STATUS[r.status], returnNote: r.returnNote, approvedAt: r.approvedAt, publishedAt: r.publishedAt,
    };
  }

  /** People outside Pháp chế (the leadership) read only approved, published reports. */
  private async report(id: string, req: AuthedRequest) {
    const r = await this.prisma.legalReport.findUnique({ where: { id } });
    if (!r || (!can(req.auth, 'legal.records') && !(r.status === 'APPROVED' && r.publishedAt))) throw new NotFoundException('Không tìm thấy báo cáo.');
    return r;
  }

  private async catchUp() {
    const waiting = await this.prisma.legalReport.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) {
      if (!w.approvalId || !gone.has(w.approvalId)) continue;
      const refused = await this.prisma.approvalStep.findFirst({ where: { requestId: w.approvalId, status: 'REJECTED' }, select: { note: true } });
      await this.prisma.legalReport.update({ where: { id: w.id }, data: { status: 'RETURNED', approvalId: null, returnNote: refused?.note ?? 'Đã rút về để sửa.' } });
    }
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
