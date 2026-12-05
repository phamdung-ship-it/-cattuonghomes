import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { Need } from '../access/need';
import { PASSWORD_RULE } from '../auth/auth.controller';
import { boolParam, friendlyWriteError, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { GROUPS, isBan } from './ban';
import { banRules } from './ban-rules';
import { filesOn, maskId, nextCode, seesPii, unmasked, vnToday } from './common';
import { quarterOf } from './lease';
import { namesOf } from './leads';

/** QT-05 step 1: the file on a new Ban agent. */
class AppraisalDto {
  @IsIn(['COMPANY', 'EXCHANGE', 'PERSON']) kind!: 'COMPANY' | 'EXCHANGE' | 'PERSON';
  @Transform(trim) @IsString() @Length(0, 300) legal!: string;
  @Transform(trim) @IsString() @Length(0, 300) license!: string;
  @Transform(trim) @IsString() @Length(0, 300) area!: string;
  @IsInt() @Min(0) @Max(100_000) staff!: number;
  @Transform(lines) @IsString() @Length(0, 2000) results!: string;
}

class AgentDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) taxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) contractNo?: string;
  @IsOptional() @IsDateString({ strict: true }) contractFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) contractTo?: string | null;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(20) commissionRate!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) contact?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) phone?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsIn(['BLOCK', 'BAN']) owner?: 'BLOCK' | 'BAN';
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) projects?: string[];
  @IsOptional() @IsArray() @IsIn(GROUPS, { each: true }) groups?: string[];
  @IsOptional() @ValidateNested() @Type(() => AppraisalDto) appraisal?: AppraisalDto;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) idNo?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) bankAccount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) bankName?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) bankHolder?: string;
  @IsOptional() @IsUUID() staffId?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(35) pitRate?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) address?: string;
}

class EndDto {
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
class PortalAccountDto {
  @Transform(lower) @Matches(/^[a-z0-9._-]{3,50}$/, { message: 'Tên đăng nhập 3–50 ký tự: chữ thường, số, dấu chấm, gạch.' }) username!: string;
  @Transform(trim) @IsString() @Length(1, 200) fullName!: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: PortalAccountDto) => !!o.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 30) phone?: string;
  @Matches(PASSWORD_RULE, { message: 'Mật khẩu từ 8 ký tự, có cả chữ và số.' }) password!: string;
}
class AccountStatusDto {
  @IsIn(['ACTIVE', 'DISABLED']) status!: 'ACTIVE' | 'DISABLED';
}

const date = (v: string | null | undefined) => (v ? new Date(v) : null);
export const AGENT_RULE = { inBand: 'SALE_AGENT_BAN', overBand: 'SALE_AGENT_BAN_OVER', end: 'SALE_AGENT_END_BAN' } as const;
const quarterStart = (q: string) => `${q.slice(0, 4)}-${String((Number(q.slice(6)) - 1) * 3 + 1).padStart(2, '0')}-01`;
const quarterBack = (q: string, n: number) => {
  const i = Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1 - n;
  return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`;
};
const ACCOUNT = { id: true, username: true, fullName: true, phone: true, email: true, status: true, lastLoginAt: true } as const;

/** SL-06 / QT-KD-05: distribution contracts with the sàn, their commission rate, and the partner-portal accounts of their staff. */
@Controller('sale/agents')
export class SaleAgentsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    const approve = async (r: { id: string }) => {
      await this.prisma.saleAgent.updateMany({ where: { approvalRequestId: r.id }, data: { active: true, approvedAt: new Date() } });
    };
    approvals.onApproved(AGENT_RULE.inBand, approve);
    approvals.onApproved(AGENT_RULE.overBand, approve);
    approvals.onApproved(AGENT_RULE.end, async (r) => {
      const a = await this.prisma.saleAgent.findFirst({ where: { endRequestId: r.id } });
      if (a) await this.stop(a.id);
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const active = boolParam(q.active);
    const where: Prisma.SaleAgentWhereInput = {
      ...(q.q?.trim() && { OR: [{ name: { contains: q.q.trim(), mode: 'insensitive' } }, { code: { contains: q.q.trim(), mode: 'insensitive' } }, { taxCode: { contains: q.q.trim() } }] }),
      ...(active !== undefined && { active }),
    };
    const page = await paged(
      this.prisma.saleAgent.findMany({ where, include: { _count: { select: { leads: true, contracts: true } } }, ...pageArgs(q, ['code', 'name', 'contractTo?', 'commissionRate'], 'name:asc', 'code') }),
      this.prisma.saleAgent.count({ where }),
    );
    const staff = await namesOf(this.prisma, page.items.map((a) => a.staffId));
    const accounts = await this.prisma.user.groupBy({ by: ['saleAgentId'], where: { saleAgentId: { in: page.items.map((a) => a.id) } }, _count: true });
    const today = new Date();
    return {
      ...page,
      items: page.items.map(({ _count, ...a }) => ({
        ...a, commissionRate: Number(a.commissionRate), pitRate: Number(a.pitRate), ...(!seesPii(req) && { idNo: maskId(a.idNo), bankAccount: maskId(a.bankAccount) }), staff: a.staffId ? staff.get(a.staffId) ?? null : null, contractFrom: day(a.contractFrom), contractTo: day(a.contractTo),
        leads: _count.leads, contracts: _count.contracts, accounts: accounts.find((x) => x.saleAgentId === a.id)?._count ?? 0,
        expired: a.active && !!a.contractTo && a.contractTo < today,
      })),
    };
  }

  /** A consultant (sale.deal) may open a Ban agent's file only; a Ban agent starts inactive until approved (QT-05 step 2). */
  @Post()
  @Need('sale.agents', 'sale.deal')
  async create(@Body(body(AgentDto)) dto: AgentDto, @Req() req: AuthedRequest) {
    await this.check(dto);
    const ban = dto.owner === 'BAN' || !can(req.auth, 'sale.agents');
    if (ban) await this.checkBan(dto);
    return this.prisma.saleAgent.create({ data: { ...this.data(dto), ...(ban && { owner: 'BAN', active: false }), code: await nextCode(this.prisma.saleAgent, 'DL') } }).catch((e) => friendlyWriteError(e));
  }

  @Patch(':id')
  @Need('sale.agents', 'sale.deal')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(AgentDto)) dto: AgentDto, @Req() req: AuthedRequest) {
    const a = await this.find(id);
    dto.idNo = unmasked(dto.idNo, a.idNo);
    dto.bankAccount = unmasked(dto.bankAccount, a.bankAccount);
    await this.check(dto);
    if (a.owner !== 'BAN' && !can(req.auth, 'sale.agents')) throw new ForbiddenException('Bạn chỉ sửa được hồ sơ đại lý của Ban.');
    const data = { ...this.data(dto), owner: a.owner };
    if (a.owner === 'BAN') {
      await this.checkBan(dto);
      // A new fee, or switching on an agent nobody approved, needs the approval again.
      if (Number(a.commissionRate) !== dto.commissionRate) Object.assign(data, { active: false, approvedAt: null, approvalRequestId: null });
      else if (data.active && !a.approvedAt) data.active = false;
      if (data.active && !a.active && !can(req.auth, 'sale.agents')) data.active = false;
    }
    const saved = await this.prisma.saleAgent.update({ where: { id }, data }).catch((e) => friendlyWriteError(e));
    // A sàn no longer under contract loses the portal the same moment.
    if (!saved.active) await this.stop(id, false);
    return saved;
  }

  /** QT-05 step 2: the Giám đốc Ban approves a fee within every project's band; outside it goes on to the CEO. */
  @Post(':id/submit')
  @HttpCode(200)
  @Need('sale.agents', 'sale.deal')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.find(id);
    if (a.owner !== 'BAN') throw new ConflictException('Chỉ đại lý của Ban trình duyệt.');
    if (a.approvedAt) throw new ConflictException('Đại lý đã được duyệt.');
    if (a.approvalRequestId && (await this.prisma.approvalRequest.count({ where: { id: a.approvalRequestId, status: 'PENDING' } }))) throw new ConflictException('Hồ sơ đang chờ duyệt.');
    const ap = a.appraisal as Partial<AppraisalDto>;
    if (!ap.kind || !ap.legal || !ap.license || !ap.results) throw new BadRequestException('Hoàn thiện hồ sơ thẩm định: pháp nhân hoặc nhân thân, điều kiện hành nghề, kết quả bán hàng.');
    if (!a.projects.length) throw new BadRequestException('Chọn dự án mở cho đại lý.');
    if (!(await filesOn(this.prisma, 'saleagent', id))) throw new BadRequestException('Đính kèm giấy tờ của đại lý vào hồ sơ.');
    const rate = Number(a.commissionRate);
    const rules = await Promise.all(a.projects.map((p) => banRules(this.prisma, p)));
    const inBand = rules.every((r) => rate >= r.money.agentFeeMin && rate <= r.money.agentFeeMax);
    const request = await this.approvals.submit({
      ruleCode: inBand ? AGENT_RULE.inBand : AGENT_RULE.overBand, docRef: `SALE_AGENT/${a.code}/${Date.now()}`, link: `/dai-ly?id=${id}`, amount: 0, createdById: req.auth.sub,
      title: `Đại lý ${a.code} · ${a.name} · phí ${rate} % · dự án ${a.projects.join(', ')}${inBand ? '' : ' · ngoài khung phí'}`.slice(0, 300),
    });
    return this.prisma.saleAgent.update({ where: { id }, data: { approvalRequestId: request.id } });
  }

  /**
   * QT-05 step 8: each Ban agent's quarter: customers registered, deals signed, deals cancelled; an agent with no deal for the
   * quarters set is flagged for termination.
   */
  @Get('review')
  @Need('sale.view')
  async review(@Query('quarter') quarter?: string) {
    const q = quarter && /^\d{4}-Q[1-4]$/.test(quarter) ? quarter : quarterOf(vnToday());
    const from = new Date(quarterStart(q));
    const to = new Date(quarterStart(quarterBack(q, -1)));
    const agents = await this.prisma.saleAgent.findMany({ where: { owner: 'BAN', approvedAt: { not: null } }, orderBy: { name: 'asc' } });
    const rows = [];
    for (const a of agents) {
      const idleQ = Math.max(...(await Promise.all(a.projects.map((p) => banRules(this.prisma, p)))).map((r) => r.crm.agentIdleQuarters), 2);
      const since = new Date(quarterStart(quarterBack(q, idleQ - 1)));
      const [leads, deals, cancelled, recent, last] = await Promise.all([
        this.prisma.saleLead.count({ where: { agentId: a.id, createdAt: { gte: from, lt: to } } }),
        this.prisma.saleContract.count({ where: { agentId: a.id, signedOn: { gte: from, lt: to } } }),
        this.prisma.saleContract.count({ where: { agentId: a.id, liquidatedOn: { gte: from, lt: to } } }),
        this.prisma.saleContract.count({ where: { agentId: a.id, signedOn: { gte: since, lt: to } } }),
        this.prisma.saleContract.findFirst({ where: { agentId: a.id, signedOn: { not: null } }, orderBy: { signedOn: 'desc' }, select: { signedOn: true } }),
      ]);
      // An agent approved within the window has not had the full quarters yet.
      const flagged = a.active && !recent && a.approvedAt! < since;
      rows.push({ id: a.id, code: a.code, name: a.name, active: a.active, leads, deals, cancelled, lastDeal: day(last?.signedOn ?? null), idleQuarters: idleQ, flagged, ending: !!a.endRequestId });
    }
    return { quarter: q, items: rows };
  }

  /** Step 8: termination proposed to the Giám đốc Ban; on approval the agent and its accounts stop. */
  @Post(':id/end')
  @HttpCode(200)
  @Need('sale.agents', 'sale.deal')
  async end(@Param('id', ParseUUIDPipe) id: string, @Body(body(EndDto)) dto: EndDto, @Req() req: AuthedRequest) {
    const a = await this.find(id);
    if (a.owner !== 'BAN' || !a.active) throw new ConflictException('Chỉ đề xuất chấm dứt đại lý của Ban đang hoạt động.');
    if (a.endRequestId && (await this.prisma.approvalRequest.count({ where: { id: a.endRequestId, status: 'PENDING' } }))) throw new ConflictException('Đề xuất chấm dứt đang chờ duyệt.');
    const request = await this.approvals.submit({
      ruleCode: AGENT_RULE.end, docRef: `SALE_AGENT_END/${a.code}/${Date.now()}`, link: `/dai-ly?id=${id}`, amount: 0, createdById: req.auth.sub,
      title: `Chấm dứt đại lý ${a.code} · ${a.name} · ${dto.reason}`.slice(0, 300),
    });
    return this.prisma.saleAgent.update({ where: { id }, data: { endRequestId: request.id, endReason: dto.reason } });
  }

  @Delete(':id')
  @Need('sale.agents')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.prisma.saleAgent.findUnique({ where: { id }, include: { _count: { select: { leads: true, customers: true, bookings: true, contracts: true } } } });
    if (!a) throw new NotFoundException('Không tìm thấy đại lý.');
    const users = await this.prisma.user.count({ where: { saleAgentId: id } });
    if (users || Object.values(a._count).some(Boolean)) throw new ConflictException('Đại lý đã có khách, giao dịch hoặc tài khoản nên không xoá được, hãy chuyển sang «Ngưng hợp tác».');
    await this.prisma.saleAgent.delete({ where: { id } });
    return { ok: true };
  }

  @Get(':id/accounts')
  @Need('sale.agents')
  accounts(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.user.findMany({ where: { saleAgentId: id }, select: ACCOUNT, orderBy: { fullName: 'asc' } });
  }

  /** QT-KD-05 step 2: a portal account for one of the sàn's staff; the temporary password must be changed at first sign-in. */
  @Post(':id/accounts')
  @Need('sale.agents')
  async addAccount(@Param('id', ParseUUIDPipe) id: string, @Body(body(PortalAccountDto)) dto: PortalAccountDto) {
    const a = await this.prisma.saleAgent.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy đại lý.');
    if (!a.active) throw new ConflictException('Đại lý đã ngưng hợp tác.');
    const { password, ...data } = dto;
    return this.prisma.user.create({
      data: { ...data, email: data.email || null, phone: data.phone || null, contractor: a.name, saleAgentId: id, passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, search: searchText(data.username, data.fullName, a.name) },
      select: ACCOUNT,
    }).catch((e) => friendlyWriteError(e, { unique: 'Tên đăng nhập đã có.' }));
  }

  @Patch(':id/accounts/:userId')
  @Need('sale.agents')
  async setAccount(@Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string, @Body(body(AccountStatusDto)) dto: AccountStatusDto) {
    const moved = await this.prisma.user.updateMany({ where: { id: userId, saleAgentId: id }, data: { status: dto.status } });
    if (!moved.count) throw new NotFoundException('Không tìm thấy tài khoản của đại lý.');
    if (dto.status === 'DISABLED') await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { ok: true };
  }

  private async stop(id: string, flag = true) {
    if (flag) await this.prisma.saleAgent.update({ where: { id }, data: { active: false } });
    await this.prisma.user.updateMany({ where: { saleAgentId: id }, data: { status: 'DISABLED' } });
    await this.prisma.session.updateMany({ where: { user: { saleAgentId: id }, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async checkBan(dto: AgentDto) {
    for (const p of dto.projects ?? []) if (!(await isBan(this.prisma, p))) throw new BadRequestException(`Dự án ${p} không do Ban phụ trách.`);
  }

  private async find(id: string) {
    const a = await this.prisma.saleAgent.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy đại lý.');
    return a;
  }

  private async check(dto: AgentDto) {
    if (dto.staffId && !(await this.prisma.user.count({ where: { id: dto.staffId, saleAgentId: null } }))) throw new BadRequestException('Nhân viên phụ trách không có trong danh sách nhân sự.');
    if (dto.contractFrom && dto.contractTo && dto.contractTo < dto.contractFrom) throw new BadRequestException('Ngày hết hạn hợp đồng phải sau ngày bắt đầu.');
  }

  private data(dto: AgentDto) {
    return {
      name: dto.name, taxCode: dto.taxCode ?? '', contractNo: dto.contractNo ?? '', contractFrom: date(dto.contractFrom), contractTo: date(dto.contractTo),
      commissionRate: dto.commissionRate, contact: dto.contact ?? '', phone: dto.phone ?? '', active: dto.active ?? true, note: dto.note ?? '',
      projects: dto.projects ?? [], groups: dto.groups ?? [], ...(dto.appraisal && { appraisal: { ...dto.appraisal } }),
      idNo: dto.idNo ?? '', bankAccount: dto.bankAccount ?? '', bankName: dto.bankName ?? '', bankHolder: dto.bankHolder ?? '', staffId: dto.staffId ?? null, pitRate: dto.pitRate ?? 10, email: dto.email ?? '', address: dto.address ?? '',
    };
  }
}
