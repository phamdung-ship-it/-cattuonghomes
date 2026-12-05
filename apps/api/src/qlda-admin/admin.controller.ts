import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { can } from '@home/auth';
import { body, fold, searchText, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { boolParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import { Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { dateOf, readRows, writeSheet } from '../finance/sheets';

export const FLOW_RULE_CODE = 'RECORD_FLOW';
const UNITS = ['NGAY_LAM_VIEC', 'NGAY_LICH'];
const ITEM_COLUMNS = ['Mã bảng', 'Mã', 'Tên', 'Tên ngắn', 'Mô tả', 'Hiệu lực từ', 'Hiệu lực đến', 'Nguồn'];
const vn = (d: Date | null) => (d ? day(d)!.split('-').reverse().join('/') : '');
/** The customer's role codes in an escalation order, as the seats that hold them here. */
const ROLE_SEAT: Record<string, string> = { LD: 'HOME-BOD-01', GDDA: 'HOME-PMO-01', PLDA: 'HOME-PMO-02', QLCL: 'HOME-PMO-03', KTKH: 'HOME-PMO-04', KTDA: 'HOME-FIN-02', PCKS: 'HOME-ADM-02', QTHT: 'HOME-ADM-04' };

class StepDto {
  @Transform(trim) @IsString() @Length(1, 100) name!: string;
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) roles!: string[];
  @IsOptional() @IsInt() @Min(1) @Max(60) deadline?: number | null;
  @IsOptional() @IsIn(UNITS) unit?: string | null;
}
class FlowProposalDto {
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) entryRoles!: string[];
  @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => StepDto) steps!: StepDto[];
  // free text: a seat code, checked against the positions in the handler.
  @IsOptional() @IsString() @Length(0, 40) approverRole?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(60) deadline?: number | null;
  @IsOptional() @IsIn(UNITS) deadlineUnit?: string | null;
  @IsOptional() @Transform(trim) @Matches(/^([A-Z]+(>[A-Z]+)*)?$/, { message: 'Thứ tự chuyển cấp dạng «GDDA>LD».' }) escalation?: string;
  @Transform(trim) @IsString() @Length(5, 2000) reason!: string;
}

/** Where each of the Khối's catalogues is kept and counted here; null when ours has no screen for it. */
const OURS: Record<string, { href: string; count?: (p: PrismaService) => Promise<number> }> = {
  'MD-01': { href: '/phap-nhan', count: (p) => p.legalEntity.count() },
  'MD-02': { href: '/du-an', count: (p) => p.project.count() },
  'MD-04': { href: '/moc', count: (p) => p.milestoneDef.count() },
  'MD-05': { href: '/thu-tuc-phap-ly', count: (p) => p.legalProcedure.count() },
  'MD-07': { href: '/van-ban', count: (p) => p.documentType.count() },
  'MD-08': { href: '/tra-cuu-phap-luat', count: (p) => p.lawDocument.count() },
  'MD-09': { href: '/ma-chi-phi', count: (p) => p.costCode.count() },
  'MD-10': { href: '/goi-thau', count: (p) => p.procPackage.count() },
  'MD-11': { href: '/so-hop-dong' },
  'MD-12': { href: '/chung-tu-hop-dong', count: (p) => p.voucherSetItem.count() },
  'MD-13': { href: '/mau-bieu', count: (p) => p.formTemplate.count({ where: { status: 'APPROVED' } }) },
  'MD-14': { href: '/ma-tran-phan-quyen', count: (p) => p.position.count({ where: { active: true } }) },
};

/** SCR-CM-18 «Luồng duyệt và cấu hình» and SCR-CM-09 «Danh mục dùng chung». */
@Controller()
@UseGuards(AccessTokenGuard)
export class QldaAdminController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(ApprovalsService) private readonly approvals: ApprovalsService) {
    approvals.onApproved(FLOW_RULE_CODE, async (r) => {
      const f = await this.prisma.recordFlow.findFirst({ where: { requestId: r.id } });
      if (!f?.proposal) return;
      const p = f.proposal as unknown as FlowProposalDto;
      const history = [...(f.history as Prisma.JsonArray), { version: f.version, at: new Date().toISOString(), steps: f.steps, approverRole: f.approverRole, entryRoles: f.entryRoles, escalation: f.escalation, deadline: f.deadline, deadlineUnit: f.deadlineUnit, reason: p.reason }];
      // Records already in a flow keep the version they started with: the engine plans steps at submit.
      await this.prisma.recordFlow.update({
        where: { code: f.code },
        data: { version: f.version + 1, validFrom: new Date(vnDay(new Date())), steps: p.steps as unknown as Prisma.InputJsonValue, entryRoles: p.entryRoles, approverRole: p.approverRole ?? null,
          deadline: p.deadline ?? null, deadlineUnit: p.deadlineUnit ?? null, escalation: p.escalation ?? '', history: history as Prisma.InputJsonValue, proposal: Prisma.DbNull, requestId: null },
      });
    });
  }

  @Get('record-flows')
  async flows(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const money = boolParam(q.money), legal = boolParam(q.legal), mapped = boolParam(q.mapped);
    const where: Prisma.RecordFlowWhereInput = {
      ...searchWhere(q.q), ...(q.module && { module: { in: q.module.split(',') } }), ...(money !== undefined && { hasMoney: money }), ...(legal !== undefined && { legalEffect: legal }),
      ...(mapped !== undefined && { ruleCode: mapped ? { not: null } : null }), ...(q.pending === 'true' && { requestId: { not: null } }),
    };
    const [page, modules, seats] = await Promise.all([
      paged(this.prisma.recordFlow.findMany({ where, omit: { search: true, history: true }, ...pageArgs(q, ['code', 'module'], 'code:asc', 'code') }), this.prisma.recordFlow.count({ where })),
      this.prisma.recordFlow.groupBy({ by: ['module'], _count: true, orderBy: { module: 'asc' } }),
      this.seats(),
    ]);
    return { ...page, modules: modules.map((m) => ({ value: m.module, count: m._count })), seats, canPropose: can(req.auth, 'system.approvalRules') };
  }

  @Get('record-flows/:code')
  async flow(@Param('code') code: string) {
    const f = await this.prisma.recordFlow.findUnique({ where: { code }, omit: { search: true } });
    if (!f) throw new NotFoundException('Không tìm thấy loại hồ sơ.');
    const [rule, running, request] = await Promise.all([
      f.ruleCode ? this.prisma.approvalRule.findUnique({ where: { code: f.ruleCode }, include: { tiers: { orderBy: { sortOrder: 'asc' } } } }) : null,
      f.ruleCode ? this.prisma.approvalRequest.count({ where: { ruleCode: f.ruleCode, status: 'PENDING' } }) : 0,
      f.requestId ? this.prisma.approvalRequest.findUnique({ where: { id: f.requestId }, select: { id: true, status: true } }) : null,
    ]);
    return { ...f, validFrom: day(f.validFrom), rule: rule && { code: rule.code, name: rule.name, tiers: rule.tiers.map((t) => ({ maxAmount: t.maxAmount?.toString() ?? null, maxPercent: t.maxPercent?.toString() ?? null, either: t.eitherLimit, steps: t.steps })) }, running, request, seats: await this.seats() };
  }

  /** «Đề nghị thay đổi luồng»: takes effect once RECORD_FLOW is approved; records already running keep the old version. */
  @Post('record-flows/:code/proposals')
  @Need('system.approvalRules')
  async propose(@Param('code') code: string, @Body(body(FlowProposalDto)) dto: FlowProposalDto, @Req() req: AuthedRequest) {
    const f = await this.prisma.recordFlow.findUnique({ where: { code } });
    if (!f) throw new NotFoundException('Không tìm thấy loại hồ sơ.');
    if (f.requestId) {
      const open = await this.prisma.approvalRequest.findUnique({ where: { id: f.requestId }, select: { status: true } });
      if (open?.status === 'PENDING') throw new ConflictException('Loại hồ sơ này đang có đề nghị thay đổi chờ duyệt.');
    }
    const seats = new Set((await this.prisma.position.findMany({ select: { code: true } })).map((p) => p.code));
    const bad = [...dto.entryRoles, ...dto.steps.flatMap((s) => s.roles), ...(dto.approverRole ? [dto.approverRole] : [])].filter((s) => !seats.has(s) && s !== 'THEO_THAM_QUYEN');
    if (bad.length) throw new BadRequestException(`Không có vị trí ${bad.join(', ')}.`);
    if (!dto.steps.every((s) => s.roles.length)) throw new BadRequestException('Mỗi bước kiểm tra cần ít nhất một vị trí.');
    const r = await this.approvals.submit({ ruleCode: FLOW_RULE_CODE, docRef: `${code}-v${f.version + 1}`, title: `Đổi luồng duyệt ${code} · ${f.name}`, amount: 0, link: `/luong-duyet?ma=${code}`, createdById: req.auth.sub });
    await this.prisma.recordFlow.update({ where: { code }, data: { proposal: dto as unknown as Prisma.InputJsonValue, requestId: r.id } });
    return { requestId: r.id };
  }

  /** The 14 catalogues with their owner, how many values the Khối counts and how many we hold. */
  @Get('md-catalogs')
  async catalogs() {
    const rows = await this.prisma.mdCatalog.findMany({ orderBy: { code: 'asc' }, include: { lists: { select: { code: true, _count: { select: { items: true } } } } } });
    return Promise.all(rows.map(async (c) => {
      const ours = OURS[c.code];
      const items = c.lists.reduce((n, l) => n + l._count.items, 0);
      return { ...c, lists: c.lists.length, items, href: ours?.href ?? null, ours: ours?.count ? await ours.count(this.prisma) : null, empty: c.lists.filter((l) => !l._count.items).length };
    }));
  }

  /** One catalogue's code lists and the values valid on a day («Ngày tham chiếu»). */
  @Get('md-catalogs/:code')
  async catalog(@Param('code') code: string, @Query() q: ListQuery) {
    const c = await this.prisma.mdCatalog.findUnique({ where: { code } });
    if (!c) throw new NotFoundException('Không có danh mục này.');
    const on = q.on && /^\d{4}-\d{2}-\d{2}$/.test(q.on) ? new Date(q.on) : null;
    const lists = await this.prisma.codeList.findMany({ where: { mdCode: code }, orderBy: { code: 'asc' }, include: { _count: { select: { items: true } } } });
    const where: Prisma.CodeItemWhereInput = {
      list: { mdCode: code }, ...(q.list && { listCode: { in: q.list.split(',') } }), ...searchWhere(q.q),
      ...(on && { AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: on } }] }, { OR: [{ validTo: null }, { validTo: { gte: on } }] }] }),
    };
    const page = await paged(this.prisma.codeItem.findMany({ where, omit: { search: true }, ...pageArgs(q, ['code', 'listCode', 'sortOrder'], 'listCode:asc', 'sortOrder') }), this.prisma.codeItem.count({ where }));
    const ours = OURS[code];
    return {
      catalog: { ...c, href: ours?.href ?? null, ours: ours?.count ? await ours.count(this.prisma) : null },
      lists: lists.map(({ _count, ...l }) => ({ ...l, items: _count.items })),
      ...page, items: page.items.map((i) => ({ ...i, validFrom: day(i.validFrom), validTo: day(i.validTo) })),
    };
  }

  /** L46: every value of the catalogue, which is also the import template: edit a row and load it back. */
  @Get('md-catalogs/:code/import/template')
  async catalogFile(@Param('code') code: string, @Res() res: Response) {
    const c = await this.prisma.mdCatalog.findUnique({ where: { code } });
    if (!c) throw new NotFoundException('Không có danh mục này.');
    const items = await this.prisma.codeItem.findMany({ where: { list: { mdCode: code } }, orderBy: [{ listCode: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }] });
    const first = (await this.prisma.codeList.findFirst({ where: { mdCode: code }, orderBy: { code: 'asc' } }))?.code ?? '';
    const rows = items.length
      ? items.map((i) => ({ 'Mã bảng': i.listCode, 'Mã': i.code, 'Tên': i.name, 'Tên ngắn': i.shortName, 'Mô tả': i.description, 'Hiệu lực từ': vn(i.validFrom), 'Hiệu lực đến': vn(i.validTo), 'Nguồn': i.source }))
      : [{ 'Mã bảng': first, 'Mã': `${first}-01`, 'Tên': 'Tên giá trị', 'Tên ngắn': '', 'Mô tả': '', 'Hiệu lực từ': 'dd/mm/yyyy', 'Hiệu lực đến': '', 'Nguồn': '' }];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Danh-muc-${code}.xlsx`)}`);
    res.send(await writeSheet(code, ITEM_COLUMNS.map((h) => ({ header: h, key: h, width: h === 'Tên' || h === 'Mô tả' ? 40 : 16 })), rows));
  }

  @Post('md-catalogs/:code/import/preview')
  @HttpCode(200)
  @Need('catalog.shared')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async catalogPreview(@Param('code') code: string, @UploadedFile() upload: Express.Multer.File | undefined) {
    const rows = await this.readItems(code, upload);
    return { rows: rows.map((r) => ({ row: r.row, status: r.errors.length ? 'error' : 'ok', errors: r.errors, labels: { item: `${r.value.listCode} · ${r.value.code}`, content: [r.value.name, r.known ? 'cập nhật' : 'giá trị mới'].join(' · ') } })) };
  }

  @Post('md-catalogs/:code/import/commit')
  @HttpCode(200)
  @Need('catalog.shared')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async catalogCommit(@Param('code') code: string, @UploadedFile() upload: Express.Multer.File | undefined, @Body('rows') picked: string) {
    const wanted = new Set(String(picked ?? '').split(',').map(Number).filter(Boolean));
    const failed: { row: number; message: string }[] = [];
    let created = 0;
    const next = new Map<string, number>();
    for (const r of (await this.readItems(code, upload)).filter((x) => wanted.has(x.row))) {
      if (r.errors.length) { failed.push({ row: r.row, message: r.errors.join(' · ') }); continue; }
      const { listCode, code: itemCode, ...v } = r.value;
      const data = { ...v, validFrom: v.validFrom ? new Date(v.validFrom) : null, validTo: v.validTo ? new Date(v.validTo) : null, search: searchText(itemCode, v.name, v.shortName, v.description) };
      if (!next.has(listCode)) next.set(listCode, ((await this.prisma.codeItem.aggregate({ where: { listCode }, _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1);
      const sortOrder = next.get(listCode)!;
      await this.prisma.codeItem.upsert({ where: { listCode_code: { listCode, code: itemCode } }, create: { listCode, code: itemCode, ...data, sortOrder }, update: data });
      if (!r.known) next.set(listCode, sortOrder + 1);
      created++;
    }
    return { created, failed };
  }

  /** Rows checked against the catalogue's own code lists; a row with a known list and code updates that value. */
  private async readItems(code: string, upload: Express.Multer.File | undefined) {
    if (!(await this.prisma.mdCatalog.findUnique({ where: { code } }))) throw new NotFoundException('Không có danh mục này.');
    if (!upload) throw new BadRequestException('Chưa chọn file Excel.');
    const lists = new Map((await this.prisma.codeList.findMany({ where: { mdCode: code }, select: { code: true } })).map((l) => [fold(l.code), l.code]));
    const known = new Set((await this.prisma.codeItem.findMany({ where: { list: { mdCode: code } }, select: { listCode: true, code: true } })).map((i) => `${i.listCode}|${i.code}`));
    const seen = new Set<string>();
    const raw = await readRows(upload.buffer);
    if (raw.length > 2000) throw new BadRequestException('Mỗi lần nhập tối đa 2000 dòng, hãy chia file.');
    return raw.map((x, i) => {
      const listCode = lists.get(fold(x['mã bảng'] ?? '')) ?? '';
      const value = { listCode, code: (x['mã'] ?? '').trim(), name: (x['tên'] ?? '').trim(), shortName: (x['tên ngắn'] ?? '').trim(), description: (x['mô tả'] ?? '').trim(), source: (x['nguồn'] ?? '').trim(), validFrom: dateOf(x['hiệu lực từ'] ?? ''), validTo: dateOf(x['hiệu lực đến'] ?? '') };
      const key = `${listCode}|${value.code}`;
      const errors = [
        ...(!listCode ? [`Mã bảng «${x['mã bảng'] ?? ''}» không thuộc danh mục ${code}`] : []),
        ...(!value.code ? ['Thiếu mã'] : value.code.length > 40 ? ['Mã quá 40 ký tự'] : []),
        ...(!value.name ? ['Thiếu tên'] : value.name.length > 300 ? ['Tên quá 300 ký tự'] : []),
        ...(value.description.length > 2000 ? ['Mô tả quá 2000 ký tự'] : []),
        ...((x['hiệu lực từ'] ?? '').trim() && !value.validFrom ? ['Hiệu lực từ phải là ngày dd/mm/yyyy'] : []),
        ...((x['hiệu lực đến'] ?? '').trim() && !value.validTo ? ['Hiệu lực đến phải là ngày dd/mm/yyyy'] : []),
        ...(value.validFrom && value.validTo && value.validTo < value.validFrom ? ['Hiệu lực đến trước hiệu lực từ'] : []),
        ...(listCode && value.code && seen.has(key) ? ['Trùng mã với dòng trên'] : []),
      ];
      seen.add(key);
      return { row: i + 2, value, known: known.has(key), errors };
    });
  }

  /** SCR-CM-08 «Rà soát quyền»: people holding two or more seats, accounts idle over 30 days, holdings ending within 7 days. */
  @Get('access-review')
  @Need('system.positions', 'system.positions.view')
  async accessReview() {
    const now = new Date();
    const soon = new Date(now.getTime() + 7 * 86_400_000);
    const idle = new Date(now.getTime() - 30 * 86_400_000);
    const holders = await this.prisma.positionHolder.findMany({
      where: { startsOn: { lte: now }, OR: [{ endsOn: null }, { endsOn: { gte: now } }], user: { status: 'ACTIVE' } },
      select: { id: true, positionCode: true, projectCode: true, endsOn: true, userId: true, user: { select: { fullName: true, username: true } }, position: { select: { title: true } } },
    });
    const byUser = new Map<string, typeof holders>();
    for (const h of holders) byUser.set(h.userId, [...(byUser.get(h.userId) ?? []), h]);
    const multi = [...byUser.values()].filter((hs) => new Set(hs.map((h) => h.positionCode)).size >= 2).map((hs) => ({
      user: hs[0]!.user.fullName, username: hs[0]!.user.username, seats: [...new Set(hs.map((h) => h.position.title))],
      // The Giám đốc Khối and the head of QLDA in one person approve their own department's work.
      conflict: hs.some((h) => h.positionCode === 'HOME-BOD-01') && hs.some((h) => h.positionCode === 'HOME-PMO-01'),
    }));
    const users = await this.prisma.user.findMany({ where: { status: 'ACTIVE', OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: idle } }] }, select: { fullName: true, username: true, lastLoginAt: true }, orderBy: { lastLoginAt: { sort: 'asc', nulls: 'first' } } });
    const ending = holders.filter((h) => h.endsOn && h.endsOn <= soon).map((h) => ({ user: h.user.fullName, seat: h.position.title, project: h.projectCode, endsOn: day(h.endsOn) }));
    return { multi, idle: users, ending };
  }

  private async seats() {
    const rows = await this.prisma.position.findMany({ where: { active: true }, select: { code: true, title: true }, orderBy: { sortOrder: 'asc' } });
    return { titles: Object.fromEntries(rows.map((p) => [p.code, p.title])), roles: ROLE_SEAT };
  }
}

