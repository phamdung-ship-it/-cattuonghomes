import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { AccessTokenGuard } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { ContractTemplate } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { templates as saleTemplates } from '../sale/contracts.controller';
import { PLACEHOLDERS } from '../sale/deal';
import { CONTRACT_PLACEHOLDERS, GROUP_KEYS, GROUPS, KINDS, type Group } from './common';
import { RELATION_KINDS } from './laws';

export const TEMPLATE_RULE = 'LEGAL_TEMPLATE';
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Đang soạn', IN_APPROVAL: 'Chờ ban hành', ACTIVE: 'Đang áp dụng', RETIRED: 'Hết hiệu lực', REJECTED: 'Từ chối' };
/** CTG One template_origin. */
export const TEMPLATE_ORIGINS: Record<string, string> = { CTG: 'Mẫu CTG', LAW: 'Mẫu pháp luật', USER: 'Người dùng đăng ký', PARTNER: 'Mẫu đối tác' };
/** CTG One template_form: contracts, and the appendices, minutes and rules kept in «Phụ lục & biên bản». */
export const TEMPLATE_FORMS: Record<string, string> = { CONTRACT: 'Hợp đồng', APPENDIX: 'Phụ lục', MINUTES: 'Biên bản', RULES: 'Quy chế / quy tắc' };
/** CTG One legal_form_kind of a template a legal text issues. */
export const LAW_FORM_KINDS: Record<string, string> = { MANDATORY: 'Mẫu bắt buộc', MINIMUM: 'Nội dung tối thiểu', REFERENCE: 'Tham khảo' };
/** CTG One kho mẫu tabs; FRAME (Khung thể thức) is the entities' letterheads, read on their own screen. */
export const STORES = ['', 'OFFICIAL', 'PENDING', 'LAW', 'USER', 'UPDATE', 'APPENDIX'] as const;
type Store = (typeof STORES)[number];
const CHANGING = ['AMENDS', 'REPLACES', 'PARTLY_REPLACES', 'REPEALS', 'PARTLY_REPEALS', 'SUSPENDS'];

export interface StoreFacts { status: string; origin: string; form: string; needsUpdate: boolean }
/** Which tab a template's head version shows under; «Tất cả» shows every contract template, never the appendices. */
export function inStore(t: StoreFacts, store: Store): boolean {
  const appendix = t.form !== 'CONTRACT';
  if (store === 'APPENDIX') return appendix;
  if (appendix) return false;
  if (store === 'OFFICIAL') return t.status === 'ACTIVE';
  if (store === 'PENDING') return t.status === 'DRAFT' || t.status === 'IN_APPROVAL';
  if (store === 'LAW') return t.origin === 'LAW';
  if (store === 'USER') return t.origin === 'USER';
  if (store === 'UPDATE') return t.status === 'ACTIVE' && t.needsUpdate;
  return true;
}

class TemplateDto {
  @IsIn(GROUP_KEYS) group!: Group;
  @IsString() @Length(1, 40) kind!: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsString() @Length(20, 200_000) body!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) seats?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  /** A new version of this template; empty starts a new one. */
  @IsOptional() @IsString() @Length(1, 60) code?: string;
  @IsOptional() @IsIn(['CTG', 'LAW', 'PARTNER']) origin?: string;
  @IsOptional() @IsIn(Object.keys(TEMPLATE_FORMS)) form?: string;
  @IsOptional() @IsIn(Object.keys(LAW_FORM_KINDS)) legalFormKind?: string | null;
  @IsOptional() @IsUUID() basisLawId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) basisArticle?: string;
}

/** «Đăng ký mẫu»: anyone offers a template they use; Pháp chế takes it in or turns it down. */
class RegisterDto {
  @IsIn(GROUP_KEYS) group!: Group;
  @IsString() @Length(1, 40) kind!: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsString() @Length(20, 200_000) body!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class NoteDto {
  @Transform(lines) @IsString() @Length(0, 1000) note!: string;
}

class TemplateEdit {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 200) name?: string;
  @IsOptional() @IsIn(['CTG', 'LAW', 'PARTNER', 'USER']) origin?: string;
  @IsOptional() @IsIn(Object.keys(TEMPLATE_FORMS)) form?: string;
  @IsOptional() @IsIn(Object.keys(LAW_FORM_KINDS)) legalFormKind?: string | null;
  @IsOptional() @IsUUID() basisLawId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) basisArticle?: string;
  @IsOptional() @IsString() @Length(20, 200_000) body?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) seats?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class ClauseDto {
  @Transform(trim) @IsString() @Length(2, 200) title!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) riskNote?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) topic?: string;
  @IsString() @Length(5, 20_000) body!: string;
  @IsOptional() @IsArray() @IsIn(GROUP_KEYS, { each: true }) groups?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

/**
 * LG-01 / QC-05 Điều 2: Pháp chế (ADM-02) drafts the templates of groups A–D, ADM-01 issues them through LEGAL_TEMPLATE.
 * A new version of a code replaces the one in force on issue; contracts keep the version they were drawn from.
 */
@Controller('legal')
export class LegalTemplatesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(TEMPLATE_RULE, async (r) => {
      const t = await this.prisma.contractTemplate.findFirst({ where: { approvalId: r.id, status: 'IN_APPROVAL' } });
      if (!t) return;
      await this.prisma.$transaction([
        this.prisma.contractTemplate.updateMany({ where: { code: t.code, status: 'ACTIVE' }, data: { status: 'RETIRED', active: false } }),
        this.prisma.contractTemplate.update({ where: { id: t.id }, data: { status: 'ACTIVE', active: true } }),
      ]);
    });
  }

  @Get('templates')
  @UseGuards(AccessTokenGuard)
  async list(@Req() req: AuthedRequest, @Query('group') group?: string, @Query('q') q?: string, @Query('store') storeQ?: string) {
    await saleTemplates(this.prisma);
    await this.catchUp();
    const editor = can(req.auth, 'legal.templates');
    const store = (STORES as readonly string[]).includes(storeQ ?? '') ? (storeQ as Store) : '';
    // CTG One: outside Pháp chế only the templates in force and one's own registrations are listed.
    const rows = await this.prisma.contractTemplate.findMany({
      where: { ...(group && GROUP_KEYS.includes(group as Group) && { group }), ...(!editor && { OR: [{ status: 'ACTIVE' }, { createdById: req.auth.sub }] }) },
      orderBy: [{ group: 'asc' }, { code: 'asc' }, { version: 'desc' }],
    });
    const stale = await this.staleBasis(rows);
    const byCode = new Map<string, ContractTemplate[]>();
    for (const r of rows) byCode.set(r.code, [...(byCode.get(r.code) ?? []), r]);
    const seats = req.auth.positions;
    const term = q?.trim() ? fold(q.trim()) : '';
    const items = [...byCode.values()].map((versions) => {
      const current = versions.find((v) => v.status === 'ACTIVE') ?? null;
      const working = versions.find((v) => v.status === 'DRAFT' || v.status === 'IN_APPROVAL') ?? null;
      const head = current ?? working ?? versions[0]!;
      const updateReasons = current ? [current.updateNote, ...(stale.get(current.id) ?? [])].filter(Boolean) : [];
      return {
        code: head.code, group: head.group, kind: head.kind, kindLabel: KINDS[head.group as Group]?.[head.kind] ?? head.kind, name: head.name,
        origin: head.origin, originLabel: TEMPLATE_ORIGINS[head.origin] ?? head.origin, form: head.form, formLabel: TEMPLATE_FORMS[head.form] ?? head.form,
        legalFormKind: head.legalFormKind, legalFormLabel: head.legalFormKind ? LAW_FORM_KINDS[head.legalFormKind] ?? '' : '', basisLawId: head.basisLawId, basisArticle: head.basisArticle,
        status: head.status, needsUpdate: updateReasons.length > 0, updateReasons, rejectNote: head.rejectNote, mine: head.createdById === req.auth.sub,
        // «Số điều» of the Khối's list: the lines of the text that open an article.
        articles: (head.body.match(/^\s*Điều\s+\d+/gim) ?? []).length,
        current: current && this.brief(current), working: working && this.brief(working),
        versions: versions.map((v) => this.brief(v)),
        seats: head.seats, usable: !!current && (!head.seats.length || head.seats.some((s) => seats.includes(s))),
      };
    }).filter((t) => !term || fold(`${t.name} ${t.kindLabel} ${t.code}`).includes(term));
    const counts = Object.fromEntries(STORES.map((k) => [k || 'ALL', items.filter((t) => inStore(t, k)).length]));
    const laws = await this.prisma.lawDocument.findMany({ where: { id: { in: items.map((t) => t.basisLawId).filter((x): x is string => !!x) } }, select: { id: true, number: true } });
    const lawNo = new Map(laws.map((l) => [l.id, l.number]));
    return {
      canEdit: editor, groups: GROUPS, kinds: KINDS, origins: TEMPLATE_ORIGINS, forms: TEMPLATE_FORMS, lawFormKinds: LAW_FORM_KINDS, counts,
      placeholders: { A: PLACEHOLDERS.map(([key, label]) => ({ key, label })), other: CONTRACT_PLACEHOLDERS.map(([key, label]) => ({ key, label })) },
      items: items.filter((t) => inStore(t, store) && (editor || t.status === 'ACTIVE' || t.mine)).map((t) => ({ ...t, basisLaw: t.basisLawId ? lawNo.get(t.basisLawId) ?? '' : '' })),
    };
  }

  /** «Đăng ký mẫu»: a draft from anyone, listed under «Người dùng đăng ký» and «Chờ xử lý» for Pháp chế. */
  @Post('templates/register')
  @UseGuards(AccessTokenGuard)
  async register(@Body(body(RegisterDto)) dto: RegisterDto, @Req() req: AuthedRequest) {
    if (!KINDS[dto.group][dto.kind]) throw new BadRequestException('Loại hợp đồng không thuộc nhóm đã chọn.');
    const code = await this.newCode(dto.group, dto.kind);
    const t = await this.prisma.contractTemplate.create({
      data: { code, group: dto.group, kind: dto.kind, name: dto.name, body: dto.body, note: dto.note ?? '', version: 1, status: 'DRAFT', active: false, origin: 'USER', createdById: req.auth.sub, updatedById: req.auth.sub },
    });
    return { id: t.id, code: t.code };
  }

  /** «Từ chối»: a registration Pháp chế will not take in, with the reason the registrant reads. */
  @Post('templates/:id/reject')
  @HttpCode(200)
  @Need('legal.templates')
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    const t = await this.draft(id);
    if (t.origin !== 'USER' || t.version !== 1) throw new ConflictException('Chỉ từ chối mẫu người dùng đăng ký chưa trình ban hành.');
    if (dto.note.length < 5) throw new BadRequestException('Ghi lý do từ chối.');
    return this.prisma.contractTemplate.update({ where: { id }, data: { status: 'REJECTED', rejectNote: dto.note } });
  }

  /** «Cần cập nhật»: Pháp chế marks the template in force as needing a new version (empty note clears the mark). */
  @Post('templates/:id/flag')
  @HttpCode(200)
  @Need('legal.templates')
  async flag(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t || t.status !== 'ACTIVE') throw new ConflictException('Chỉ đánh dấu mẫu đang áp dụng.');
    return this.prisma.contractTemplate.update({ where: { id }, data: { updateNote: dto.note } });
  }

  /** Templates in force the caller's seats may draw from, for the contract forms (PM-14, SL-04). */
  @Get('templates/usable')
  @UseGuards(AccessTokenGuard)
  async usable(@Req() req: AuthedRequest, @Query('group') group?: string, @Query('kind') kind?: string) {
    const seats = req.auth.positions;
    const rows = await this.prisma.contractTemplate.findMany({ where: { status: 'ACTIVE', ...(group && { group }), ...(kind && { kind }) }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] });
    return rows.filter((t) => !t.seats.length || t.seats.some((s) => seats.includes(s)) || req.auth.admin).map((t) => ({ value: t.id, label: `${t.name} · phiên bản ${t.version}`, kind: t.kind, group: t.group }));
  }

  @Get('templates/:id')
  @UseGuards(AccessTokenGuard)
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu.');
    return { ...this.brief(t), group: t.group, kind: t.kind, body: t.body, seats: t.seats, note: t.note, origin: t.origin, form: t.form, legalFormKind: t.legalFormKind, basisLawId: t.basisLawId, basisArticle: t.basisArticle, rejectNote: t.rejectNote };
  }

  @Post('templates')
  @Need('legal.templates')
  async create(@Body(body(TemplateDto)) dto: TemplateDto, @Req() req: AuthedRequest) {
    if (!KINDS[dto.group][dto.kind]) throw new BadRequestException('Loại hợp đồng không thuộc nhóm đã chọn.');
    await this.checkSeats(dto.seats);
    let code = dto.code;
    if (code) {
      const head = await this.prisma.contractTemplate.findFirst({ where: { code }, orderBy: { version: 'desc' } });
      if (!head) throw new NotFoundException('Không tìm thấy mẫu cần lập phiên bản mới.');
      if (await this.prisma.contractTemplate.count({ where: { code, status: { in: ['DRAFT', 'IN_APPROVAL'] } } })) throw new ConflictException('Mẫu này đang có một phiên bản soạn dở.');
      if (head.group !== dto.group || head.kind !== dto.kind) throw new BadRequestException('Phiên bản mới giữ nguyên nhóm và loại của mẫu.');
    } else {
      // Group A keeps the kind as code: SL-04 looks its templates up by kind.
      if (dto.group === 'A' && (await this.prisma.contractTemplate.count({ where: { code: dto.kind } }))) throw new ConflictException('Loại này đã có mẫu; hãy lập phiên bản mới của mẫu đó.');
      code = dto.group === 'A' ? dto.kind : await this.newCode(dto.group, dto.kind);
    }
    const last = await this.prisma.contractTemplate.findFirst({ where: { code }, orderBy: { version: 'desc' } });
    return this.prisma.contractTemplate.create({
      data: {
        code, group: dto.group, kind: dto.kind, name: dto.name, body: dto.body, seats: dto.seats ?? [], note: dto.note ?? '', version: (last?.version ?? 0) + 1, status: 'DRAFT', active: false, updatedById: req.auth.sub, createdById: req.auth.sub,
        // A new version keeps where the template came from and what issues it.
        origin: dto.origin ?? last?.origin ?? 'CTG', form: dto.form ?? last?.form ?? 'CONTRACT', legalFormKind: dto.legalFormKind ?? last?.legalFormKind ?? null,
        basisLawId: dto.basisLawId ?? last?.basisLawId ?? null, basisArticle: dto.basisArticle ?? last?.basisArticle ?? '',
      },
    });
  }

  @Patch('templates/:id')
  @Need('legal.templates')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(TemplateEdit)) dto: TemplateEdit, @Req() req: AuthedRequest) {
    const t = await this.draft(id);
    await this.checkSeats(dto.seats);
    return this.prisma.contractTemplate.update({ where: { id: t.id }, data: { ...dto, updatedById: req.auth.sub } });
  }

  @Delete('templates/:id')
  @Need('legal.templates')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.draft(id);
    await this.prisma.contractTemplate.delete({ where: { id: t.id } });
    return { ok: true };
  }

  @Post('templates/:id/submit')
  @HttpCode(200)
  @Need('legal.templates')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.draft(id);
    if (t.origin === 'LAW' && (!t.legalFormKind || !t.basisLawId)) throw new BadRequestException('Mẫu pháp luật phải có phân loại và văn bản ban hành mẫu.');
    const request = await this.approvals.submit({
      ruleCode: TEMPLATE_RULE, docRef: `LEGAL_TEMPLATE/${t.code}/${t.version}`, title: `${t.name} · phiên bản ${t.version}`.slice(0, 300), link: `/thu-vien-mau?code=${encodeURIComponent(t.code)}`,
      amount: 0, createdById: req.auth.sub, payload: { templateId: t.id },
    });
    return this.prisma.contractTemplate.update({ where: { id }, data: { status: 'IN_APPROVAL', approvalId: request.id } });
  }

  @Post('templates/:id/withdraw')
  @HttpCode(200)
  @Need('legal.templates')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t || t.status !== 'IN_APPROVAL' || !t.approvalId) throw new ConflictException('Mẫu không ở bước chờ ban hành.');
    await this.approvals.cancel(t.approvalId, req.auth.sub);
    return this.prisma.contractTemplate.update({ where: { id }, data: { status: 'DRAFT', approvalId: null } });
  }

  @Get('clauses')
  @UseGuards(AccessTokenGuard)
  async clauses(@Req() req: AuthedRequest, @Query('group') group?: string) {
    const items = await this.prisma.legalClause.findMany({ where: { ...(group && { OR: [{ groups: { has: group } }, { groups: { isEmpty: true } }] }) }, orderBy: [{ topic: 'asc' }, { title: 'asc' }] });
    return { canEdit: can(req.auth, 'legal.templates'), items };
  }

  @Post('clauses')
  @Need('legal.templates')
  createClause(@Body(body(ClauseDto)) dto: ClauseDto) {
    return this.prisma.legalClause.create({ data: { title: dto.title, topic: dto.topic ?? '', body: dto.body, riskNote: dto.riskNote ?? '', groups: dto.groups ?? [], active: dto.active ?? true } });
  }

  /** CTG One template_clause versions: a change of wording or risk note keeps the old text as a numbered version. */
  @Patch('clauses/:id')
  @Need('legal.templates')
  async updateClause(@Param('id', ParseUUIDPipe) id: string, @Body(body(ClauseDto)) dto: ClauseDto, @Req() req: AuthedRequest) {
    const cur = await this.prisma.legalClause.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy điều khoản.');
    const reworded = cur.title !== dto.title || cur.body !== dto.body || cur.riskNote !== (dto.riskNote ?? cur.riskNote);
    const history = reworded ? [...((cur.history as unknown as object[]) ?? []), { version: cur.version, title: cur.title, body: cur.body, riskNote: cur.riskNote, at: cur.updatedAt.toISOString(), by: req.auth.sub }] : (cur.history as unknown as object[]);
    return this.prisma.legalClause.update({
      where: { id },
      data: { title: dto.title, topic: dto.topic ?? '', body: dto.body, riskNote: dto.riskNote ?? cur.riskNote, groups: dto.groups ?? [], ...(dto.active !== undefined && { active: dto.active }), ...(reworded && { version: cur.version + 1, history: history as never }) },
    }).catch((e) => friendlyWriteError(e));
  }

  @Delete('clauses/:id')
  @Need('legal.templates')
  async removeClause(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.legalClause.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** Why a template in force may be out of date: its issuing text was changed, replaced or repealed after the version, or ended. */
  private async staleBasis(rows: ContractTemplate[]) {
    const live = rows.filter((t) => t.status === 'ACTIVE' && t.basisLawId);
    const out = new Map<string, string[]>();
    if (!live.length) return out;
    const laws = await this.prisma.lawDocument.findMany({
      where: { id: { in: live.map((t) => t.basisLawId!) } },
      select: { id: true, number: true, validTo: true, affected: { where: { kind: { in: CHANGING } }, select: { kind: true, appliesFrom: true, from: { select: { number: true, issuedOn: true } } } } },
    });
    const today = new Date();
    for (const t of live) {
      const law = laws.find((l) => l.id === t.basisLawId);
      if (!law) continue;
      const why = [
        ...(law.validTo && law.validTo <= today ? [`${law.number} hết hiệu lực`] : []),
        ...law.affected.filter((r) => (r.from.issuedOn ?? r.appliesFrom ?? today) > t.updatedAt).map((r) => `${law.number} bị ${(RELATION_KINDS[r.kind] ?? r.kind).toLowerCase()} bởi ${r.from.number}`),
      ];
      if (why.length) out.set(t.id, why);
    }
    return out;
  }

  private brief(t: ContractTemplate) {
    return { id: t.id, version: t.version, status: t.status, statusLabel: STATUS_LABEL[t.status] ?? t.status, updatedAt: t.updatedAt };
  }

  private async draft(id: string) {
    const t = await this.prisma.contractTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu.');
    if (t.status !== 'DRAFT') throw new ConflictException('Chỉ sửa được phiên bản đang soạn; hãy lập phiên bản mới.');
    return t;
  }

  private async newCode(group: Group, kind: string) {
    const head = `${group}-${kind}-`;
    const n = await this.prisma.contractTemplate.findMany({ where: { code: { startsWith: head } }, select: { code: true }, distinct: ['code'] });
    return `${head}${String(n.length + 1).padStart(2, '0')}`;
  }

  private async checkSeats(seats?: string[]) {
    if (!seats?.length) return;
    const found = await this.prisma.position.count({ where: { code: { in: seats } } });
    if (found !== new Set(seats).size) throw new BadRequestException('Có vị trí không tồn tại trong danh sách được dùng mẫu.');
  }

  private async catchUp() {
    const waiting = await this.prisma.contractTemplate.findMany({ where: { status: 'IN_APPROVAL' }, select: { id: true, approvalId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalId));
    for (const w of waiting) if (w.approvalId && gone.has(w.approvalId)) await this.prisma.contractTemplate.update({ where: { id: w.id }, data: { status: 'DRAFT', approvalId: null } });
  }
}

export function assertCanDraw(t: ContractTemplate, seats: string[], admin: boolean) {
  if (t.status !== 'ACTIVE') throw new ConflictException('Mẫu này không còn hiệu lực.');
  if (t.seats.length && !admin && !t.seats.some((s) => seats.includes(s))) throw new ForbiddenException('Vị trí của bạn không được dùng mẫu này.');
}

/**
 * CTG One «Mẫu pháp luật đã duyệt» for the middle column of «So sánh 3 nguồn»: in force, issued by that legal text, of
 * the kind asked when one is, the mandatory forms first.
 */
export async function lawTemplate(db: PrismaService, basisLawId: string | null, kind?: string) {
  if (!basisLawId) return null;
  const rows = await db.contractTemplate.findMany({ where: { origin: 'LAW', status: 'ACTIVE', basisLawId }, orderBy: { updatedAt: 'desc' } });
  const rank = (t: ContractTemplate) => (t.legalFormKind === 'MANDATORY' ? 0 : t.legalFormKind === 'MINIMUM' ? 1 : 2) + (kind && t.kind === kind ? 0 : 3);
  return rows.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
