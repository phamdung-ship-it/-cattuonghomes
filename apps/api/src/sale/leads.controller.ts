import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma, SaleLead, SaleLeadSource, SaleLeadStatus } from '../generated/prisma/client';
import { ApprovalsService } from '../approvals/approvals.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { agentOf, findDuplicate, nextCode, opened, phoneKey } from './common';
import { BAN_HEAD, GROUPS, isBan } from './ban';
import { assertUnit, banAssignee, banLead, contactDue, leadLink, leadScore, leadSeat, namesOf, nextAssignee } from './leads';

export const SOURCES: SaleLeadSource[] = ['ADS', 'FACEBOOK', 'ZALO', 'WEBSITE', 'AGENT', 'REFERRAL', 'EVENT', 'WALK_IN', 'OTHER'];
const STATUSES: SaleLeadStatus[] = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'];
/** CONVERTED is set by the booking deposit, never by hand. */
const SETTABLE: SaleLeadStatus[] = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'LOST'];
export const INTERACTION_KINDS = ['CALL', 'MEETING', 'MESSAGE', 'EMAIL', 'NOTE', 'VISIT'] as const;

class LeadDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @Transform(trim) @IsString() @Length(9, 20, { message: 'Số điện thoại không hợp lệ.' }) phone!: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: LeadDto) => !!o.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @IsIn(SOURCES) source?: SaleLeadSource;
  @IsOptional() @IsString() @Length(1, 20) projectCode?: string | null;
  @IsOptional() @IsUUID() campaignId?: string | null;
  @IsOptional() @IsUUID() agentId?: string | null;
  @IsOptional() @IsUUID() assignedToId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) budget?: number | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) interest?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsBoolean() consent!: boolean;
  @IsOptional() @IsIn(SETTABLE) status?: SaleLeadStatus;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) lostReason?: string;
  @IsOptional() @IsIn([...GROUPS, null]) group?: string | null;
}

class ScreenDto {
  @IsBoolean() qualified!: boolean;
  @IsOptional() @IsIn([...GROUPS, null]) group?: string | null;
  @Transform(lines) @IsString() @Length(2, 1000) note!: string;
}
class SourceDto {
  @IsIn(SOURCES) source!: SaleLeadSource;
  @Transform(lines) @IsString() @Length(5, 1000) reason!: string;
}
class DoNotContactDto {
  @IsBoolean() on!: boolean;
}

class InteractionDto {
  @IsIn(INTERACTION_KINDS) kind!: (typeof INTERACTION_KINDS)[number];
  @Transform(lines) @IsString() @Length(2, 2000) content!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) outcome?: string;
  @IsOptional() @IsDateString({ strict: false }) at?: string;
  @IsOptional() @IsDateString({ strict: false }) nextAt?: string | null;
  @IsOptional() @IsUUID() unitId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) commitment?: string;
}

const num = (v: { toString(): string } | null) => (v === null ? null : Number(v));
export const LEAD_SOURCE_RULE = 'SALE_LEAD_SOURCE_BAN';
/** QT-03 (c): with the flag set only a note may be logged, no call, message or visit. */
const MARKETING_KINDS = ['CALL', 'MEETING', 'MESSAGE', 'EMAIL', 'VISIT'];

/**
 * SL-03 / QT-KD-01: leads from every source in one funnel, checked for duplicates, scored, shared out round robin
 * within the hour and taken back from whoever has not called within 24 hours. A sàn account sees only its own leads.
 */
@Controller('sale/leads')
export class SaleLeadsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(LEAD_SOURCE_RULE, async (r) => {
      const { leadId, source } = r.payload as { leadId: string; source: SaleLeadSource };
      const l = await this.prisma.saleLead.findUnique({ where: { id: leadId } });
      if (!l) return;
      const note = `${new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}: nguồn sửa từ ${l.source} sang ${source} theo đề nghị đã duyệt`;
      await this.prisma.saleLead.update({ where: { id: leadId }, data: { source, note: [l.note, note].filter(Boolean).join('\n').slice(-2000) } });
    });
  }

  @Get()
  @Need('sale.view', 'sale.agent')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const agent = await this.scope(req);
    const status = listParam(q.status, STATUSES);
    const source = listParam(q.source, SOURCES);
    const base: Prisma.SaleLeadWhereInput = agent ? { agentId: agent } : {};
    const where: Prisma.SaleLeadWhereInput = {
      ...base,
      ...searchWhere(q.q),
      ...(status && { status: { in: status } }),
      ...(source && { source: { in: source } }),
      ...(q.assignee && { assignedToId: { in: q.assignee.split(',') } }),
      ...(q.project && { projectCode: { in: q.project.split(',') } }),
      ...(q.campaign && { campaignId: { in: q.campaign.split(',') } }),
      ...(!agent && q.agent && { agentId: { in: q.agent.split(',') } }),
      ...(q.screen === 'pending' && { status: 'NEW', qualifyBy: { not: null }, screenedAt: null }),
    };
    const [page, counts] = await Promise.all([
      paged(this.prisma.saleLead.findMany({ where, include: { agent: { select: { name: true } }, campaign: { select: { name: true } } }, ...pageArgs(q, ['code', 'name', 'score', 'createdAt', 'status'], 'createdAt:desc', 'code') }), this.prisma.saleLead.count({ where })),
      this.prisma.saleLead.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    const names = await namesOf(this.prisma, page.items.map((l) => l.assignedToId));
    const n = (s: SaleLeadStatus) => counts.find((c) => c.status === s)?._count ?? 0;
    const due = await contactDue(this.prisma);
    return {
      ...page,
      items: page.items.map((l) => this.row(l, names, due)),
      kpi: { total: counts.reduce((s, c) => s + c._count, 0), assigned: n('ASSIGNED'), qualified: n('QUALIFIED'), converted: n('CONVERTED') },
    };
  }

  /** The pick lists of the lead form and filters. */
  @Get('meta')
  @Need('sale.view', 'sale.agent')
  async meta(@Req() req: AuthedRequest) {
    const agent = await this.scope(req);
    const ban = (await this.prisma.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((x) => x.projectCode);
    const [projects, campaigns, agents, staff] = await Promise.all([
      // The Ban's projects are finished ones, inactive, and still take leads.
      this.prisma.project.findMany({ where: { OR: [{ active: true }, { code: { in: ban } }] }, select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } }),
      this.prisma.saleCampaign.findMany({ where: { status: { not: 'DRAFT' } }, select: { id: true, code: true, name: true }, orderBy: { fromOn: 'desc' }, take: 200 }),
      this.prisma.saleAgent.findMany({ where: agent ? { id: agent } : { active: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
      agent ? [] : this.staff(),
    ]);
    return {
      projects: projects.map((p) => ({ value: p.code, label: `${p.code} · ${p.displayName ?? p.name}` })),
      campaigns: campaigns.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
      agents: agents.map((a) => ({ value: a.id, label: a.name })),
      staff,
      agentId: agent,
      ban,
    };
  }

  @Get(':id')
  @Need('sale.view', 'sale.agent')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    const full = await this.prisma.saleLead.findUniqueOrThrow({ where: { id }, include: { agent: { select: { name: true } }, campaign: { select: { name: true } }, interactions: { orderBy: { at: 'desc' } }, customer: { select: { code: true, name: true } } } });
    const names = await namesOf(this.prisma, [l.assignedToId, ...full.interactions.map((i) => i.userId)]);
    return {
      ...this.row(full, names, await contactDue(this.prisma)),
      customer: full.customer,
      interactions: full.interactions.map((i) => ({ id: i.id, kind: i.kind, content: i.content, outcome: i.outcome, at: i.at, nextAt: i.nextAt, by: names.get(i.userId) ?? '' })),
    };
  }

  @Post()
  @Need('sale.crm', 'sale.agent')
  async create(@Body(body(LeadDto)) dto: LeadDto, @Req() req: AuthedRequest) {
    const agent = await this.scope(req);
    if (dto.projectCode && (await isBan(this.prisma, dto.projectCode))) {
      if (agent) {
        const open = await opened(this.prisma, req.auth.sub);
        if (open?.projects.length && !open.projects.includes(dto.projectCode)) throw new ForbiddenException('Dự án chưa mở cho đại lý.');
      }
      const { lead, merged } = await banLead(this.prisma, this.notifications, { ...this.fields(dto, agent), projectCode: dto.projectCode, group: dto.group ?? null, phone: dto.phone, assignedToId: agent ? null : dto.assignedToId ?? null }, { userId: req.auth.sub, agent });
      return { ...lead, merged, duplicate: null };
    }
    const phone = phoneKey(dto.phone);
    const dup = await findDuplicate(this.prisma, phone);
    // A sàn must not learn whose customer it is; staff see the earlier record to sort it out.
    if (dup && agent) throw new ConflictException('Khách đã có trong hệ thống.');
    const now = new Date();
    const assignedToId = agent ? req.auth.sub : dto.assignedToId ?? (await nextAssignee(this.prisma, this.notifications, null, await leadSeat(this.prisma, dto.projectCode)));
    const data = {
      ...this.fields(dto, agent),
      code: await nextCode(this.prisma.saleLead, 'LD', now),
      phone,
      status: (assignedToId ? 'ASSIGNED' : 'NEW') as SaleLeadStatus,
      assignedToId, assignedAt: assignedToId ? now : null,
      consentAt: dto.consent ? now : null,
      duplicateOf: dup?.code ?? null,
      createdById: req.auth.sub,
    };
    const lead = await this.prisma.saleLead.create({ data: { ...data, score: leadScore(data, [], now), search: searchText(data.code, data.name, phone, data.email) } }).catch((e) => friendlyWriteError(e));
    if (assignedToId && assignedToId !== req.auth.sub) await this.tellAssignee(lead);
    return { ...lead, duplicate: dup ? { kind: dup.kind, code: dup.code, name: dup.name } : null };
  }

  @Patch(':id')
  @Need('sale.crm', 'sale.agent')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LeadDto)) dto: LeadDto, @Req() req: AuthedRequest) {
    const agent = await this.scope(req);
    const l = await this.find(id, req);
    // QT-03 step 4: the source of a Ban lead is fixed when it comes in; a correction goes to the Giám đốc Ban.
    if (dto.source && dto.source !== l.source && (await isBan(this.prisma, l.projectCode))) throw new ConflictException('Nguồn khách đã khóa từ khi tạo; gửi đề nghị sửa nguồn cho Giám đốc Ban.');
    if (l.status === 'CONVERTED' && dto.status && dto.status !== 'CONVERTED') throw new ConflictException('Khách tiềm năng đã đặt cọc, không đổi trạng thái được.');
    if (dto.status === 'LOST' && !dto.lostReason) throw new BadRequestException('Ghi lý do thất bại.');
    const phone = phoneKey(dto.phone);
    const dup = phone !== l.phone ? await findDuplicate(this.prisma, phone, '', id) : null;
    if (dup && agent) throw new ConflictException('Khách đã có trong hệ thống.');
    const reassigned = !agent && dto.assignedToId !== undefined && dto.assignedToId !== l.assignedToId;
    const now = new Date();
    const data = {
      ...this.fields(dto, agent),
      phone,
      status: dto.status ?? (reassigned && dto.assignedToId && l.status === 'NEW' ? 'ASSIGNED' : l.status),
      lostReason: dto.status === 'LOST' ? dto.lostReason ?? '' : '',
      consentAt: dto.consent ? l.consentAt ?? now : null,
      ...(dup && { duplicateOf: dup.code }),
      ...(reassigned && { assignedToId: dto.assignedToId ?? null, assignedAt: dto.assignedToId ? now : null }),
    };
    if (agent) delete (data as { agentId?: unknown }).agentId;
    if (await isBan(this.prisma, l.projectCode)) Object.assign(data, { source: l.source, group: dto.group ?? l.group });
    const interactions = await this.prisma.saleInteraction.findMany({ where: { leadId: id }, select: { at: true } });
    const saved = await this.prisma.saleLead.update({
      where: { id },
      data: { ...data, score: leadScore({ ...l, ...data }, interactions, now), search: searchText(l.code, data.name, phone, data.email) },
    }).catch((e) => friendlyWriteError(e));
    if (reassigned && saved.assignedToId && saved.assignedToId !== req.auth.sub) await this.tellAssignee(saved);
    return saved;
  }

  @Delete(':id')
  @Need('sale.crm', 'sale.agent')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (l.customerId || l.contactedAt) throw new ConflictException('Khách tiềm năng đã chăm sóc nên không xoá được, hãy chuyển sang «Thất bại».');
    await this.prisma.saleLead.delete({ where: { id } });
    return { ok: true };
  }

  /** The first contact closes the clock of QT-KD-01 (QT-04 step 1 for the Ban). */
  @Post(':id/interactions')
  @Need('sale.crm', 'sale.agent')
  async interact(@Param('id', ParseUUIDPipe) id: string, @Body(body(InteractionDto)) dto: InteractionDto, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (l.doNotContact && MARKETING_KINDS.includes(dto.kind)) throw new ConflictException('Khách đã yêu cầu không liên hệ; chỉ ghi chú được.');
    const now = new Date();
    const at = dto.at ? new Date(dto.at) : now;
    if (at > now) throw new BadRequestException('Thời điểm tương tác không được ở tương lai.');
    if (dto.nextAt && new Date(dto.nextAt) <= at) throw new BadRequestException('Lịch hẹn tiếp theo phải sau lần tương tác này.');
    await assertUnit(this.prisma, dto.unitId);
    await this.prisma.saleInteraction.create({ data: { leadId: id, customerId: l.customerId, userId: req.auth.sub, kind: dto.kind, content: dto.content, outcome: dto.outcome ?? '', at, nextAt: dto.nextAt ? new Date(dto.nextAt) : null, unitId: dto.unitId ?? null, commitment: dto.commitment ?? '' } });
    const status: SaleLeadStatus = l.status === 'NEW' || l.status === 'ASSIGNED' ? 'CONTACTED' : l.status;
    const interactions = await this.prisma.saleInteraction.findMany({ where: { leadId: id }, select: { at: true } });
    return this.prisma.saleLead.update({ where: { id }, data: { status, contactedAt: l.contactedAt ?? at, score: leadScore({ ...l, status }, interactions, now) } });
  }

  /** The lead becomes a customer record (or joins the one with the same phone); CONVERTED waits for the deposit. */
  @Post(':id/convert')
  @HttpCode(200)
  @Need('sale.crm', 'sale.agent')
  async convert(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (l.status === 'LOST') throw new ConflictException('Khách tiềm năng đã thất bại, mở lại trước khi chuyển thành khách hàng.');
    let customerId = l.customerId ?? (await this.prisma.saleCustomer.findFirst({ where: { phone: l.phone }, select: { id: true } }))?.id;
    if (!customerId) {
      const code = await nextCode(this.prisma.saleCustomer, 'KH');
      customerId = (await this.prisma.saleCustomer.create({
        data: {
          code, name: l.name, phone: l.phone, email: l.email, source: l.source, agentId: l.agentId,
          consent: l.consent, consentAt: l.consentAt, createdById: req.auth.sub, search: searchText(code, l.name, l.phone, l.email),
        },
      })).id;
    }
    await this.prisma.saleInteraction.updateMany({ where: { leadId: id, customerId: null }, data: { customerId } });
    const status: SaleLeadStatus = l.status === 'CONVERTED' ? 'CONVERTED' : 'QUALIFIED';
    const interactions = await this.prisma.saleInteraction.findMany({ where: { leadId: id }, select: { at: true } });
    await this.prisma.saleLead.update({ where: { id }, data: { customerId, status, score: leadScore({ ...l, status }, interactions) } });
    return { customerId };
  }

  /** QT-03 step 5: marketing screens a Ban lead (need, means, timing); a qualified one goes to a consultant by product list. */
  @Post(':id/screen')
  @HttpCode(200)
  @Need('sale.marketing')
  async screen(@Param('id', ParseUUIDPipe) id: string, @Body(body(ScreenDto)) dto: ScreenDto, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (!l.projectCode || !(await isBan(this.prisma, l.projectCode))) throw new ConflictException('Chỉ sàng lọc khách của dự án do Ban phụ trách.');
    if (l.screenedAt || l.status !== 'NEW') throw new ConflictException('Khách đã được sàng lọc hoặc đã phân.');
    const now = new Date();
    const group = dto.group === undefined ? l.group : dto.group;
    if (!dto.qualified) return this.prisma.saleLead.update({ where: { id }, data: { group, screenedAt: now, screenedById: req.auth.sub, screenNote: dto.note, status: 'LOST', lostReason: `Không đạt chuẩn: ${dto.note}`.slice(0, 500) } });
    const to = await banAssignee(this.prisma, this.notifications, l.projectCode, group);
    const saved = await this.prisma.saleLead.update({ where: { id }, data: { group, screenedAt: now, screenedById: req.auth.sub, screenNote: dto.note, ...(to && { status: 'ASSIGNED', assignedToId: to, assignedAt: now }) } });
    if (to) await this.tellAssignee(saved);
    else await this.notifications.notify(await this.notifications.holdersOf(BAN_HEAD), { title: `Khách đạt chuẩn chưa có người nhận: ${l.name}`, body: l.code, link: leadLink(id) });
    return saved;
  }

  /** The only way to correct a Ban lead's source: a request the Giám đốc Ban decides, kept with the approvals. */
  @Post(':id/source')
  @Need('sale.crm')
  async source(@Param('id', ParseUUIDPipe) id: string, @Body(body(SourceDto)) dto: SourceDto, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (!(await isBan(this.prisma, l.projectCode))) throw new ConflictException('Nguồn khách của dự án Khối sửa trực tiếp trên phiếu.');
    if (dto.source === l.source) throw new BadRequestException('Nguồn đề nghị trùng nguồn hiện tại.');
    const n = await this.prisma.approvalRequest.count({ where: { ruleCode: LEAD_SOURCE_RULE, docRef: { startsWith: `SALE_LEAD_SOURCE/${l.code}/` } } });
    return this.approvals.submit({
      ruleCode: LEAD_SOURCE_RULE, docRef: `SALE_LEAD_SOURCE/${l.code}/${n + 1}`, title: `Sửa nguồn khách ${l.code} · ${l.name}: ${l.source} → ${dto.source} · ${dto.reason}`.slice(0, 300),
      link: leadLink(id), amount: 0, projectCode: l.projectCode, createdById: req.auth.sub, payload: { leadId: id, source: dto.source },
    });
  }

  /** QT-03 (c): the customer asked not to be contacted; the flag follows the phone onto the customer record. Only the Giám đốc Ban lifts it. */
  @Post(':id/do-not-contact')
  @HttpCode(200)
  @Need('sale.crm')
  async doNotContact(@Param('id', ParseUUIDPipe) id: string, @Body(body(DoNotContactDto)) dto: DoNotContactDto, @Req() req: AuthedRequest) {
    const l = await this.find(id, req);
    if (!dto.on && !can(req.auth, 'sale.ban')) throw new ForbiddenException('Chỉ Giám đốc Ban bỏ đánh dấu không liên hệ.');
    await this.prisma.saleCustomer.updateMany({ where: { phone: l.phone }, data: { doNotContact: dto.on } });
    return this.prisma.saleLead.updateMany({ where: { phone: l.phone }, data: { doNotContact: dto.on } });
  }

  private fields(dto: LeadDto, agent: string | null) {
    return {
      name: dto.name, email: dto.email ?? '', source: agent ? 'AGENT' as const : dto.source ?? 'OTHER',
      projectCode: dto.projectCode ?? null, campaignId: dto.campaignId ?? null, agentId: agent ?? dto.agentId ?? null,
      budget: dto.budget ?? null, interest: dto.interest ?? '', note: dto.note ?? '', consent: dto.consent,
    };
  }

  private row(l: SaleLead & { agent: { name: string } | null; campaign: { name: string } | null }, names: Map<string, string>, due: (l: SaleLead) => Date | null) {
    const { search: _, budget, ...rest } = l;
    const contactBy = !l.contactedAt && ['NEW', 'ASSIGNED'].includes(l.status) ? due(l) : null;
    // Shown in red on the list: QT-KD-01 step 4 is about to take it back.
    const late = !!contactBy && contactBy.getTime() < Date.now();
    const qualifyLate = !!l.qualifyBy && !l.screenedAt && l.status === 'NEW' && l.qualifyBy.getTime() < Date.now();
    return { ...rest, qualifyLate, budget: num(budget), agent: l.agent?.name ?? null, campaign: l.campaign?.name ?? null, assignee: l.assignedToId ? names.get(l.assignedToId) ?? null : null, contactBy, late };
  }

  private async staff() {
    const ids = [...new Set((await Promise.all(['HOME-SAL-01', 'HOME-SAL-02', 'HOME-SAL-03', 'HOME-BKD-01', 'HOME-BKD-02', 'HOME-BKD-05'].map((s) => this.notifications.holdersOf(s)))).flat())];
    const names = await namesOf(this.prisma, ids);
    return ids.map((id) => ({ value: id, label: names.get(id) ?? '' })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }

  /** A sàn account works only inside its own agent; staff with a sàn link too are treated as the sàn. */
  private async scope(req: AuthedRequest): Promise<string | null> {
    if (can(req.auth, 'sale.view')) return null;
    const agent = await agentOf(this.prisma, req.auth.sub);
    if (!agent) throw new ForbiddenException('Tài khoản chưa gắn với đại lý.');
    return agent;
  }

  private async find(id: string, req: AuthedRequest) {
    const agent = await this.scope(req);
    const l = await this.prisma.saleLead.findUnique({ where: { id } });
    if (!l || (agent && l.agentId !== agent)) throw new NotFoundException('Không tìm thấy khách tiềm năng.');
    return l;
  }

  private async tellAssignee(l: SaleLead) {
    const by = (await contactDue(this.prisma))(l);
    return this.notifications.notify([l.assignedToId!], { title: `Khách tiềm năng mới: ${l.name}`, body: `${l.code} · liên hệ trước ${by ? by.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''}`, link: leadLink(l.id) });
  }
}
